import base64
import hashlib
import hmac
import os
import secrets
import shutil
from uuid import uuid4
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

import jwt
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr, Field
from pymongo import MongoClient
from pymongo.errors import DuplicateKeyError
from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

MODEL_PATH = BASE_DIR / "best.pt"
UPLOAD_FOLDER = BASE_DIR / "uploads"
OUTPUT_FOLDER = BASE_DIR / "single_pred_output"
ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "bmp", "webp"}
MONGODB_URI = os.environ.get("MONGODB_URI", "mongodb://localhost:27017")
MONGODB_DB = os.environ.get("MONGODB_DB", "image_prediction_auth")
JWT_SECRET = os.environ.get("JWT_SECRET", "change-this-secret-key")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.environ.get("JWT_EXPIRE_MINUTES", "1440"))

app = FastAPI(title="Image Prediction API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
UPLOAD_FOLDER.mkdir(exist_ok=True)
OUTPUT_FOLDER.mkdir(exist_ok=True)

mongo_client = MongoClient(MONGODB_URI)
db = mongo_client[MONGODB_DB]
users_collection = db["users"]

model = None
model_error = None


class AuthRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


@app.on_event("startup")
def setup_database():
    users_collection.create_index("email", unique=True)


def hash_password(password):
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        120000,
    ).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def verify_password(password, hashed_password):
    try:
        algorithm, salt, expected_digest = hashed_password.split("$", 2)
    except ValueError:
        return False

    if algorithm != "pbkdf2_sha256":
        return False

    actual_digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        120000,
    ).hex()
    return hmac.compare_digest(actual_digest, expected_digest)


def create_access_token(user):
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=JWT_EXPIRE_MINUTES)
    payload = {
        "sub": str(user["_id"]),
        "email": user["email"],
        "exp": expires_at,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def public_user(user):
    return {
        "id": str(user["_id"]),
        "name": user.get("name", ""),
        "email": user["email"],
    }


def get_current_user(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    token = authorization.split(" ", 1)[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please login again.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid session. Please login again.",
        ) from exc

    user = users_collection.find_one({"email": payload["email"]})
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
        )
    return user


def get_model():
    global model, model_error

    if model is not None:
        return model

    if model_error is not None:
        raise RuntimeError(model_error)

    try:
        from ultralytics import YOLO

        if not MODEL_PATH.exists():
            raise FileNotFoundError(f"Model file not found: {MODEL_PATH}")

        model = YOLO(str(MODEL_PATH))
        return model
    except Exception as exc:
        model_error = str(exc)
        raise RuntimeError(model_error) from exc


def is_allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


@app.get("/", response_class=HTMLResponse)
async def index():
    return (BASE_DIR / "templates" / "index.html").read_text(encoding="utf-8")


@app.post("/auth/register")
async def register(payload: AuthRequest):
    user = {
        "name": payload.name or payload.email.split("@")[0],
        "email": payload.email.lower(),
        "password_hash": hash_password(payload.password),
        "created_at": datetime.now(timezone.utc),
    }

    try:
        result = users_collection.insert_one(user)
        user["_id"] = result.inserted_id
    except DuplicateKeyError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    return {
        "token": create_access_token(user),
        "user": public_user(user),
    }


@app.post("/auth/login")
async def login(payload: LoginRequest):
    user = users_collection.find_one({"email": payload.email.lower()})
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    return {
        "token": create_access_token(user),
        "user": public_user(user),
    }


@app.get("/auth/me")
async def me(current_user=Depends(get_current_user)):
    return {"user": public_user(current_user)}


@app.post("/predict")
async def predict(image: UploadFile = File(...), current_user=Depends(get_current_user)):
    if not image.filename:
        return JSONResponse({"error": "Please choose an image before predicting."}, status_code=400)

    if not is_allowed_file(image.filename):
        return JSONResponse(
            {"error": "Supported image types: JPG, PNG, BMP, and WEBP."},
            status_code=400,
        )

    try:
        suffix = Path(image.filename).suffix.lower()
        input_path = UPLOAD_FOLDER / f"{uuid4().hex}{suffix}"
        output_path = OUTPUT_FOLDER / f"{input_path.stem}_predicted.jpg"

        with input_path.open("wb") as buffer:
            shutil.copyfileobj(image.file, buffer)

        predictor = get_model()
        results = predictor.predict(source=str(input_path), conf=0.25, save=False, verbose=False)

        if not results:
            return JSONResponse(
                {"error": "The model did not return a prediction."},
                status_code=500,
            )

        import cv2

        annotated_img = results[0].plot()
        cv2.imwrite(str(output_path), annotated_img)
        success, encoded_buffer = cv2.imencode(".jpg", annotated_img)

        if not success:
            return JSONResponse(
                {"error": "Prediction image could not be encoded."},
                status_code=500,
            )

        encoded_image = base64.b64encode(encoded_buffer).decode("utf-8")

        labels = []
        names = results[0].names
        boxes = getattr(results[0], "boxes", None)
        box_count = 0
        if boxes is not None:
            for box in boxes:
                box_count += 1
                class_id = int(box.cls[0])
                confidence = float(box.conf[0])
                labels.append(
                    {
                        "name": names.get(class_id, str(class_id)),
                        "confidence": round(confidence * 100, 2),
                    }
                )

        return {
            "image": f"data:image/jpeg;base64,{encoded_image}",
            "labels": labels,
            "box_count": box_count,
            "classification": "Garbage site detected" if box_count > 0 else "Non garbage",
            "saved_path": str(output_path),
        }
    except RuntimeError as exc:
        return JSONResponse({"error": f"Model could not run: {exc}"}, status_code=500)
    except Exception as exc:
        return JSONResponse({"error": f"Prediction failed: {exc}"}, status_code=500)


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "model_file": MODEL_PATH.exists(),
    }
