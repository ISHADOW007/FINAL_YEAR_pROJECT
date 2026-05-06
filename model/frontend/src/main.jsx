import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ImageUp, Loader2, LogOut, ScanSearch, ShieldCheck } from "lucide-react";
import "./styles.css";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
const STORED_AUTH = "imagePredictionAuth";

function App() {
  const [auth, setAuth] = useState(() => {
    const savedAuth = localStorage.getItem(STORED_AUTH);
    if (!savedAuth) return null;

    try {
      return JSON.parse(savedAuth);
    } catch {
      localStorage.removeItem(STORED_AUTH);
      return null;
    }
  });
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [authMessage, setAuthMessage] = useState("");
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [predictionUrl, setPredictionUrl] = useState("");
  const [labels, setLabels] = useState([]);
  const [classification, setClassification] = useState("");
  const [boxCount, setBoxCount] = useState(0);
  const [showPopup, setShowPopup] = useState(false);
  const [message, setMessage] = useState("");
  const [isPredicting, setIsPredicting] = useState(false);

  const fileLabel = useMemo(() => {
    if (!file) return "JPG, PNG, BMP, or WEBP";
    return file.name;
  }, [file]);

  function updateAuthForm(event) {
    const { name, value } = event.target;
    setAuthForm((current) => ({ ...current, [name]: value }));
    setAuthMessage("");
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    setIsAuthenticating(true);
    setAuthMessage("");

    const endpoint = authMode === "login" ? "/auth/login" : "/auth/register";
    const payload =
      authMode === "login"
        ? { email: authForm.email, password: authForm.password }
        : authForm;

    try {
      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Authentication failed.");
      }

      const nextAuth = { token: data.token, user: data.user };
      localStorage.setItem(STORED_AUTH, JSON.stringify(nextAuth));
      setAuth(nextAuth);
      setAuthForm({ name: "", email: "", password: "" });
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      setIsAuthenticating(false);
    }
  }

  function logout() {
    localStorage.removeItem(STORED_AUTH);
    setAuth(null);
    setPredictionUrl("");
    setLabels([]);
    setClassification("");
    setBoxCount(0);
    setShowPopup(false);
    setMessage("");
  }

  function handleFileChange(event) {
    const selectedFile = event.target.files?.[0];
    setFile(selectedFile || null);
    setPredictionUrl("");
    setLabels([]);
    setClassification("");
    setBoxCount(0);
    setShowPopup(false);
    setMessage("");

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setPreviewUrl(selectedFile ? URL.createObjectURL(selectedFile) : "");
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (!file) {
      setMessage("Please choose an image first.");
      return;
    }

    const formData = new FormData();
    formData.append("image", file);

    setIsPredicting(true);
    setMessage("Running prediction.");
    setLabels([]);

    try {
      const response = await fetch(`${API_BASE_URL}/predict`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.token}`,
        },
        body: formData,
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || data.error || "Prediction failed.");
      }

      setPredictionUrl(data.image);
      setLabels(data.labels || []);
      setClassification(data.classification || "");
      setBoxCount(data.box_count || 0);
      setShowPopup(true);
      setMessage(
        data.box_count > 0
          ? `Garbage site detected. Number of garbage detections: ${data.box_count}.`
          : "Non garbage image. No garbage detections found."
      );
    } catch (error) {
      setPredictionUrl("");
      setLabels([]);
      setClassification("");
      setBoxCount(0);
      setShowPopup(false);
      setMessage(error.message);
    } finally {
      setIsPredicting(false);
    }
  }

  const displayedImage = predictionUrl || previewUrl;

  if (!auth) {
    return (
      <main className="authShell">
        <section className="authPanel">
          <div>
            <span className="authIcon" aria-hidden="true">
              <ShieldCheck size={30} />
            </span>
            <p className="eyebrow">Secure access</p>
            <h1>{authMode === "login" ? "Login to predict images" : "Create your account"}</h1>
          </div>

          <form className="authForm" onSubmit={handleAuthSubmit}>
            {authMode === "register" && (
              <label>
                <span>Name</span>
                <input
                  name="name"
                  type="text"
                  minLength="2"
                  value={authForm.name}
                  onChange={updateAuthForm}
                  placeholder="Your name"
                />
              </label>
            )}

            <label>
              <span>Email</span>
              <input
                name="email"
                type="email"
                value={authForm.email}
                onChange={updateAuthForm}
                placeholder="you@example.com"
                required
              />
            </label>

            <label>
              <span>Password</span>
              <input
                name="password"
                type="password"
                minLength="6"
                value={authForm.password}
                onChange={updateAuthForm}
                placeholder="Minimum 6 characters"
                required
              />
            </label>

            <button className="predictButton" type="submit" disabled={isAuthenticating}>
              {isAuthenticating ? <Loader2 className="spin" size={19} /> : <ShieldCheck size={19} />}
              <span>{authMode === "login" ? "Login" : "Register"}</span>
            </button>
          </form>

          {authMessage && <p className="authMessage">{authMessage}</p>}

          <button
            className="linkButton"
            type="button"
            onClick={() => {
              setAuthMode(authMode === "login" ? "register" : "login");
              setAuthMessage("");
            }}
          >
            {authMode === "login" ? "Create a new account" : "Already have an account? Login"}
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="appShell">
      <header className="topBar">
        <div>
          <p className="eyebrow">Signed in</p>
          <strong>{auth.user?.name || auth.user?.email}</strong>
        </div>
        <button className="logoutButton" type="button" onClick={logout}>
          <LogOut size={18} />
          <span>Logout</span>
        </button>
      </header>

      <section className="workspace">
        <aside className="uploadPanel">
          <div>
            <p className="eyebrow">YOLO inference</p>
            <h1>Upload image and view model prediction</h1>
          </div>

          <form className="uploadForm" onSubmit={handleSubmit}>
            <label className="dropZone">
              <input type="file" accept="image/*" onChange={handleFileChange} />
              <span className="dropIcon" aria-hidden="true">
                <ImageUp size={28} strokeWidth={2.4} />
              </span>
              <span className="dropTitle">Choose image</span>
              <span className="dropMeta">{fileLabel}</span>
            </label>

            <button className="predictButton" type="submit" disabled={isPredicting}>
              {isPredicting ? <Loader2 className="spin" size={19} /> : <ScanSearch size={19} />}
              <span>{isPredicting ? "Predicting" : "Predict image"}</span>
            </button>
          </form>

          <p className="message" role="status">{message}</p>
        </aside>

        <section className="resultPanel">
          <div className="imageStage">
            {displayedImage ? (
              <img src={displayedImage} alt={predictionUrl ? "Predicted result" : "Selected upload"} />
            ) : (
              <div className="placeholder">Prediction image will appear here</div>
            )}
          </div>

          <div className="summary">
            <h2>Detected labels</h2>
            <ul>
              {labels.length ? (
                labels.map((label, index) => (
                  <li key={`${label.name}-${index}`}>
                    <span>{label.name}</span>
                    <strong>{label.confidence}%</strong>
                  </li>
                ))
              ) : (
                <li>No prediction yet</li>
              )}
            </ul>
          </div>
        </section>
      </section>

      {showPopup && (
        <div className="modalBackdrop" role="presentation">
          <div className="resultModal" role="dialog" aria-modal="true" aria-labelledby="classificationTitle">
            <p className="modalEyebrow">Prediction result</p>
            <h2 id="classificationTitle">{classification}</h2>
            <p>
              {boxCount > 0
                ? `Number of garbage detections: ${boxCount}.`
                : "No bounding box detected, so this image is classified as non garbage."}
            </p>
            <button type="button" onClick={() => setShowPopup(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
