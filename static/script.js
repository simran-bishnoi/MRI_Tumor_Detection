const uploadView = document.getElementById("uploadView");
const loadingView = document.getElementById("loadingView");
const resultView = document.getElementById("resultView");

const cameraPlaceholder = document.getElementById("cameraPlaceholder");
const cameraVideo = document.getElementById("cameraVideo");
const capturedPreview = document.getElementById("capturedPreview");
const captureCanvas = document.getElementById("captureCanvas");
const captureBtn = document.getElementById("captureBtn");
const captureBtnText = document.getElementById("captureBtnText");
const retakeBtn = document.getElementById("retakeBtn");
const cameraStatus = document.getElementById("cameraStatus");

const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const browseBtn = document.getElementById("browseBtn");
const dropEmptyState = document.getElementById("dropEmptyState");
const filePreviewState = document.getElementById("filePreviewState");
const uploadedPreview = document.getElementById("uploadedPreview");
const fileNameLabel = document.getElementById("fileNameLabel");
const clearFileBtn = document.getElementById("clearFileBtn");

const analyzeBtn = document.getElementById("analyzeBtn");
const errorBanner = document.getElementById("errorBanner");
const loadingStageText = document.getElementById("loadingStageText");

const newScanBtn = document.getElementById("newScanBtn");
const processNextBtn = document.getElementById("processNextBtn");
const printBtn = document.getElementById("printBtn");

const reportIdEl = document.getElementById("reportId");
const findingTitleEl = document.getElementById("findingTitle");
const findingSubEl = document.getElementById("findingSub");
const findingMetaEl = document.getElementById("findingMeta");
const originalResultImg = document.getElementById("originalResultImg");
const gradcamResultImg = document.getElementById("gradcamResultImg");
const probabilitiesRow = document.getElementById("probabilitiesRow");

let mediaStream = null;
let isCameraLive = false;
let selectedFile = null;
let capturedBlob = null;

function showView(targetView) {
  [uploadView, loadingView, resultView].forEach((v) => v.classList.remove("active"));
  targetView.classList.add("active");
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.classList.remove("hidden");
}

function clearError() {
  errorBanner.textContent = "";
  errorBanner.classList.add("hidden");
}

function setCameraStatus(text) {
  if (!text) {
    cameraStatus.textContent = "";
    cameraStatus.classList.add("hidden");
  } else {
    cameraStatus.textContent = text;
    cameraStatus.classList.remove("hidden");
  }
}

function stopCameraStream() {
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
  isCameraLive = false;
  cameraVideo.classList.add("hidden");
}

// Camera is requested ONLY when Capture MRI Scan is clicked
async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showError("Camera API is not available in this browser context. Please upload an MRI image.");
    return;
  }

  try {
    clearError();
    capturedBlob = null;
    capturedPreview.classList.add("hidden");
    retakeBtn.classList.add("hidden");
    cameraPlaceholder.classList.add("hidden");

    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });

    cameraVideo.srcObject = mediaStream;
    cameraVideo.classList.remove("hidden");
    isCameraLive = true;
    captureBtnText.textContent = "Snap Frame";
    setCameraStatus("Live camera active. Align MRI scan and click Snap Frame.");
  } catch (err) {
    stopCameraStream();
    cameraPlaceholder.classList.remove("hidden");
    setCameraStatus("");
    showError("Could not access camera: " + (err.message || "Permission denied"));
  }
}

function captureCurrentFrame() {
  if (!isCameraLive || !cameraVideo.videoWidth) return;

  const w = cameraVideo.videoWidth;
  const h = cameraVideo.videoHeight;
  captureCanvas.width = w;
  captureCanvas.height = h;

  const ctx = captureCanvas.getContext("2d");
  ctx.drawImage(cameraVideo, 0, 0, w, h);

  captureCanvas.toBlob((blob) => {
    if (!blob) return;
    capturedBlob = blob;
    selectedFile = null;
    resetFileUploadUI();

    const previewUrl = URL.createObjectURL(blob);
    capturedPreview.src = previewUrl;
    capturedPreview.classList.remove("hidden");
    stopCameraStream();

    captureBtnText.textContent = "Capture MRI Scan";
    retakeBtn.classList.remove("hidden");
    setCameraStatus("Frame captured. Ready for classification & Grad-CAM.");
  }, "image/jpeg", 0.92);
}

captureBtn.addEventListener("click", () => {
  if (!isCameraLive) {
    startCamera();
  } else {
    captureCurrentFrame();
  }
});

retakeBtn.addEventListener("click", () => {
  capturedBlob = null;
  capturedPreview.classList.add("hidden");
  retakeBtn.classList.add("hidden");
  startCamera();
});

function resetFileUploadUI() {
  fileInput.value = "";
  filePreviewState.classList.add("hidden");
  dropEmptyState.classList.remove("hidden");
}

function handleFileSelection(file) {
  if (!file) return;
  clearError();
  capturedBlob = null;
  capturedPreview.classList.add("hidden");
  retakeBtn.classList.add("hidden");
  stopCameraStream();
  cameraPlaceholder.classList.remove("hidden");
  captureBtnText.textContent = "Capture MRI Scan";
  setCameraStatus("");

  selectedFile = file;
  fileNameLabel.textContent = file.name;

  const reader = new FileReader();
  reader.onload = (e) => {
    uploadedPreview.src = e.target.result;
    dropEmptyState.classList.add("hidden");
    filePreviewState.classList.remove("hidden");
  };
  reader.readAsDataURL(file);
}

browseBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  fileInput.click();
});

dropZone.addEventListener("click", () => {
  fileInput.click();
});

dropZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener("change", (e) => {
  if (e.target.files && e.target.files[0]) {
    handleFileSelection(e.target.files[0]);
  }
});

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("drag-over");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("drag-over");
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag-over");
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
    handleFileSelection(e.dataTransfer.files[0]);
  }
});

clearFileBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  selectedFile = null;
  resetFileUploadUI();
});

function renderResults(data, fallbackOriginalSrc) {
  const randomCode = Math.floor(10000 + Math.random() * 90000);
  reportIdEl.textContent = data.report_id || `#MRI-${randomCode}`;

  const label = (data.prediction || data.class_name || "Unknown").toUpperCase();
  const rawConf = data.confidence !== undefined ? Number(data.confidence) : 0;
  const confPct = rawConf <= 1 ? (rawConf * 100).toFixed(2) : rawConf.toFixed(2);

  findingTitleEl.textContent = `Diagnostic Finding: ${label} (Confidence: ${confPct}%)`;

  if (label.toLowerCase().includes("notumor") || label.toLowerCase().includes("no_tumor")) {
    findingSubEl.textContent = "No Tumor Mass Detected - Routine Clinical Review";
  } else {
    findingSubEl.textContent = "Pathological Mass Detected - Clinical Correlation Recommended";
  }

  const procTime = data.processing_time ? `${data.processing_time}s` : "Live Inference";
  findingMetaEl.textContent = `Model: Fine-Tuned ResNet50 | Processing Time: ${procTime} | Interpretability: Grad-CAM`;

  originalResultImg.src = data.orig_url || data.original_image || data.original_url || fallbackOriginalSrc;
  gradcamResultImg.src = data.cam_url || data.gradcam_image || data.heatmap_url || data.gradcam_url || "";

  probabilitiesRow.innerHTML = "";
  const probs = data.probabilities || data.all_probabilities;
  if (probs && typeof probs === "object") {
    Object.entries(probs).forEach(([cls, val]) => {
      const num = Number(val);
      const pct = num <= 1 ? (num * 100).toFixed(2) : num.toFixed(2);
      const pill = document.createElement("span");
      pill.className = "prob-pill";
      pill.textContent = `${cls}: ${pct}%`;
      probabilitiesRow.appendChild(pill);
    });
  } else {
    const pill = document.createElement("span");
    pill.className = "prob-pill";
    pill.textContent = `${label}: ${confPct}%`;
    probabilitiesRow.appendChild(pill);
  }
}

analyzeBtn.addEventListener("click", async () => {
  clearError();

  let uploadPayload = null;
  let fallbackPreview = "";

  if (selectedFile) {
    uploadPayload = selectedFile;
    fallbackPreview = uploadedPreview.src || "";
  } else if (capturedBlob) {
    uploadPayload = new File([capturedBlob], "captured_mri.jpg", { type: "image/jpeg" });
    fallbackPreview = capturedPreview.src || "";
  } else {
    showError("Please capture an MRI scan or upload an image file first.");
    return;
  }

  stopCameraStream();
  showView(loadingView);
  loadingStageText.textContent = "Acquiring MRI scan & running ResNet50 + Grad-CAM...";

  const formData = new FormData();
  formData.append("mri_image", uploadPayload);
  formData.append("file", uploadPayload);
  formData.append("image", uploadPayload);

  try {
    const response = await fetch("/predict", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`);
    }

    const data = await response.json();
    if (data.error) {
      throw new Error(data.error);
    }

    renderResults(data, fallbackPreview);
    showView(resultView);
  } catch (err) {
    showView(uploadView);
    showError("Analysis failed: " + (err.message || "Unexpected error"));
  }
});

function resetEntireApp() {
  clearError();
  stopCameraStream();
  selectedFile = null;
  capturedBlob = null;

  resetFileUploadUI();
  capturedPreview.classList.add("hidden");
  retakeBtn.classList.add("hidden");
  cameraPlaceholder.classList.remove("hidden");
  captureBtnText.textContent = "Capture MRI Scan";
  setCameraStatus("");

  showView(uploadView);
}

newScanBtn.addEventListener("click", resetEntireApp);
processNextBtn.addEventListener("click", resetEntireApp);

printBtn.addEventListener("click", () => {
  window.print();
});