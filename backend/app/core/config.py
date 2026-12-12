from pathlib import Path
import os

# Project root: /mnt/work/Ai_projects/segmentaions/heart
PROJECT_ROOT = Path(__file__).resolve().parents[3]
MODELS_DIR = Path(os.getenv("MODELS_DIR", str(PROJECT_ROOT / "models")))

# Prefer lightweight curated samples/ directory, fallback to new_data/val
_CURATED_SAMPLES = PROJECT_ROOT / "samples"
_LEGACY_VAL = PROJECT_ROOT / "new_data" / "val"
_ACTIVE_SAMPLES_ROOT = _CURATED_SAMPLES if (_CURATED_SAMPLES / "image").is_dir() else _LEGACY_VAL

SAMPLES_DIR = Path(os.getenv("SAMPLES_DIR", str(_ACTIVE_SAMPLES_ROOT / "image")))
SAMPLES_MASK_DIR = Path(os.getenv("SAMPLES_MASK_DIR", str(_ACTIVE_SAMPLES_ROOT / "mask")))
FRONTEND_DIST_DIR = PROJECT_ROOT / "frontend" / "dist"

IMAGE_SIZE = (512, 512)
DEFAULT_THRESHOLD = 0.5
DEFAULT_OVERLAY_ALPHA = 0.45

PREFERRED_MODEL_NAMES = [
    "best_unet_heart.onnx",
    "final_unet_heart.onnx",
    "model.onnx",
    "best_unet_heart.keras",
    "final_unet_heart.keras",
    "best_unet_heart.h5",
    "model.keras",
    "model.h5",
]


def discover_model_path() -> Path | None:
    """Find the trained U-Net model file (.onnx preferred, then .keras / .h5) inside MODELS_DIR."""
    if not MODELS_DIR.exists():
        return None
    for name in PREFERRED_MODEL_NAMES:
        candidate = MODELS_DIR / name
        if candidate.is_file():
            return candidate
    for ext in ("*.onnx", "*.keras", "*.h5"):
        matches = sorted(MODELS_DIR.glob(ext))
        if matches:
            return matches[0]
    return None

