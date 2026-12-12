import os
import uuid
import gdown
import cv2
import numpy as np
from PIL import Image
from flask import Flask, render_template, request, jsonify

import torch
import torch.nn.functional as F
from torchvision import transforms
import timm

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "best_resnet50_model.pth")
FILE_ID = "1aE-G-Qeuw3dB0vG8_TYCOiWHolOW04pN"
OUTPUT_DIR = os.path.join(BASE_DIR, "static", "outputs")
os.makedirs(OUTPUT_DIR, exist_ok=True)

if not os.path.exists(MODEL_PATH):
    print("Downloading model from Google Drive...")
    gdown.download(id=FILE_ID, output=MODEL_PATH, quiet=False)

CLASSES = ["glioma", "meningioma", "notumor", "pituitary"]
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

# Load ResNet50 model
model = timm.create_model("resnet50", pretrained=False, num_classes=len(CLASSES))
state_dict = torch.load(MODEL_PATH, map_location=DEVICE)
if isinstance(state_dict, dict) and "state_dict" in state_dict:
    state_dict = state_dict["state_dict"]
cleaned_state = {k.replace("module.", ""): v for k, v in state_dict.items()}
model.load_state_dict(cleaned_state, strict=False)
model.to(DEVICE)
model.eval()

# Standard preprocessing (224x224 + ImageNet normalization)
preprocess = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])


def generate_gradcam(img_tensor, class_idx, resized_rgb):
    activations = []
    gradients = []

    target_layer = model.layer4[-1]

    def forward_hook(_, __, output):
        activations.append(output.detach())

    def backward_hook(_, __, grad_output):
        gradients.append(grad_output[0].detach())

    fwd_handle = target_layer.register_forward_hook(forward_hook)
    bwd_handle = target_layer.register_full_backward_hook(backward_hook)

    model.zero_grad()
    output = model(img_tensor)
    score = output[0, class_idx]
    score.backward()

    fwd_handle.remove()
    bwd_handle.remove()

    act = activations[0][0]
    grad = gradients[0][0]
    weights = grad.mean(dim=(1, 2))

    cam = torch.zeros(act.shape[1:], dtype=torch.float32, device=DEVICE)
    for c, w in enumerate(weights):
        cam += w * act[c]

    cam = F.relu(cam)
    cam = cam - cam.min()
    if cam.max() > 0:
        cam = cam / cam.max()

    cam_np = cam.cpu().numpy()
    cam_resized = cv2.resize(cam_np, (224, 224))
    heatmap = cv2.applyColorMap(np.uint8(255 * cam_resized), cv2.COLORMAP_JET)
    heatmap_rgb = cv2.cvtColor(heatmap, cv2.COLOR_BGR2RGB)

    overlay = np.uint8(0.6 * resized_rgb.astype(np.float32) + 0.4 * heatmap_rgb.astype(np.float32))
    return overlay


@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")


@app.route("/predict", methods=["POST"])
def predict():
    if "mri_image" not in request.files:
        return jsonify({"error": "No image file received."}), 400

    file = request.files["mri_image"]
    if not file or file.filename == "":
        return jsonify({"error": "Empty image file."}), 400

    try:
        pil_img = Image.open(file.stream).convert("RGB")
    except Exception:
        return jsonify({"error": "Invalid or corrupted image file."}), 400

    resized_pil = pil_img.resize((224, 224))
    resized_rgb = np.array(resized_pil)
    input_tensor = preprocess(pil_img).unsqueeze(0).to(DEVICE)

    with torch.no_grad():
        logits = model(input_tensor)
        probs = F.softmax(logits, dim=1)[0]
        conf_val, pred_idx = torch.max(probs, dim=0)

    pred_label = CLASSES[pred_idx.item()]
    confidence_pct = round(conf_val.item() * 100, 2)

    overlay_rgb = generate_gradcam(input_tensor, pred_idx.item(), resized_rgb)

    uid = uuid.uuid4().hex[:8]
    orig_filename = f"orig_{uid}.png"
    cam_filename = f"cam_{uid}.png"

    Image.fromarray(resized_rgb).save(os.path.join(OUTPUT_DIR, orig_filename))
    Image.fromarray(overlay_rgb).save(os.path.join(OUTPUT_DIR, cam_filename))

    return jsonify({
        "prediction": pred_label,
        "confidence": confidence_pct,
        "orig_url": f"/static/outputs/{orig_filename}",
        "cam_url": f"/static/outputs/{cam_filename}",
    })


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=False)
