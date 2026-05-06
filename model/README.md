# Image Prediction Website

React + FastAPI website for uploading an image, running `best.pt`, and showing the annotated prediction image in the browser.

## Backend Setup

```powershell
python -m pip install -r requirements.txt
```

If `python` is not available on PATH, use your local Python executable instead.

## MongoDB Setup

Option 1: start MongoDB with Docker:

```powershell
docker compose up -d mongodb
```

Option 2: use a local MongoDB install or MongoDB Atlas.

Create `.env` from `.env.example`:

```powershell
copy .env.example .env
```

For Atlas, edit `.env` and replace `MONGODB_URI` with your Atlas connection string.

## Run Backend

```powershell
uvicorn app:app --reload --host 127.0.0.1 --port 8000
```

## Frontend Setup

Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

## API

- `POST /auth/register` creates a user and returns a JWT token.
- `POST /auth/login` returns a JWT token.
- `GET /auth/me` returns the current logged-in user.
- `POST /predict` accepts form-data field `image`.
- `GET /health` confirms the API can see `best.pt`.

`POST /predict` requires:

```text
Authorization: Bearer <token>
```
