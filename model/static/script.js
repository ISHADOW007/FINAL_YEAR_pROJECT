const form = document.querySelector("#predictionForm");
const imageInput = document.querySelector("#imageInput");
const fileName = document.querySelector("#fileName");
const message = document.querySelector("#message");
const previewImage = document.querySelector("#previewImage");
const placeholder = document.querySelector("#placeholder");
const labelsList = document.querySelector("#labelsList");
const predictButton = document.querySelector("#predictButton");

imageInput.addEventListener("change", () => {
  const file = imageInput.files[0];
  fileName.textContent = file ? file.name : "JPG, PNG, BMP, or WEBP";
  message.textContent = "";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const file = imageInput.files[0];
  if (!file) {
    message.textContent = "Please choose an image first.";
    return;
  }

  const formData = new FormData();
  formData.append("image", file);

  predictButton.disabled = true;
  predictButton.textContent = "Predicting...";
  message.textContent = "Running model prediction.";
  labelsList.innerHTML = "<li>Waiting for results...</li>";

  try {
    const response = await fetch("/predict", {
      method: "POST",
      body: formData,
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Prediction failed.");
    }

    previewImage.src = data.image;
    previewImage.classList.add("is-visible");
    placeholder.classList.add("is-hidden");
    message.textContent = "Prediction complete.";

    if (data.labels && data.labels.length) {
      labelsList.innerHTML = data.labels
        .map((label) => `<li><span>${label.name}</span><strong>${label.confidence}%</strong></li>`)
        .join("");
    } else {
      labelsList.innerHTML = "<li>No objects detected</li>";
    }
  } catch (error) {
    message.textContent = error.message;
    labelsList.innerHTML = "<li>No prediction available</li>";
  } finally {
    predictButton.disabled = false;
    predictButton.textContent = "Predict image";
  }
});
