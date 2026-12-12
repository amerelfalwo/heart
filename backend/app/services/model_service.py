import base64
import io
import logging
import time
from pathlib import Path

import cv2
import numpy as np
import pydicom
from PIL import Image

from app.core.config import IMAGE_SIZE, MODELS_DIR, discover_model_path

logger = logging.getLogger("heart_api.model_service")

SMOOTH = 1e-15


class HeartSegmentationService:
    """Manages U-Net model loading (ONNX Runtime preferred, Keras/TF fallback), preprocessing, and visualization."""

    def __init__(self) -> None:
        self.model = None
        self.ort_session = None
        self.ort_input_name: str | None = None
        self.backend_engine: str | None = None
        self.model_path: Path | None = None
        self.ort_available: bool = False
        self.tf_available: bool = False
        self._ort = None
        self._tf = None
        self._load_error: str | None = None
        self._try_import_ort()
        self.reload_model()

    def _try_import_ort(self) -> bool:
        if self._ort is not None:
            return True
        try:
            import onnxruntime as ort
            self._ort = ort
            self.ort_available = True
            return True
        except Exception:
            self.ort_available = False
            return False

    def _try_import_tf(self) -> bool:
        if self._tf is not None:
            return True
        try:
            import tensorflow as tf
            self._tf = tf
            self.tf_available = True
            return True
        except Exception as exc:
            self.tf_available = False
            self._load_error = f"TensorFlow not installed: {exc}"
            logger.warning(self._load_error)
            return False

    def reload_model(self) -> dict:
        """Discover and load a trained .onnx (preferred) or .keras / .h5 U-Net model from models/."""
        self.model = None
        self.ort_session = None
        self.ort_input_name = None
        self.backend_engine = None
        self.model_path = discover_model_path()
        self._load_error = None

        if self.model_path is None:
            logger.info("No model found in %s — running in demo mode.", MODELS_DIR)
            return self.get_status()

        # 1. ONNX Runtime path (preferred: lightweight, fast, no TensorFlow required)
        if self.model_path.suffix.lower() == ".onnx":
            if not self._try_import_ort():
                self._load_error = "onnxruntime is not installed. Run: uv sync --extra onnx"
                logger.warning(self._load_error)
                return self.get_status()
            try:
                ort = self._ort
                available = ort.get_available_providers()
                providers = (
                    ["CUDAExecutionProvider", "CPUExecutionProvider"]
                    if "CUDAExecutionProvider" in available
                    else ["CPUExecutionProvider"]
                )
                self.ort_session = ort.InferenceSession(str(self.model_path), providers=providers)
                self.ort_input_name = self.ort_session.get_inputs()[0].name
                self.backend_engine = "onnxruntime"
                logger.info("Successfully loaded ONNX model from %s (%s)", self.model_path, providers[0])
            except Exception as exc:
                self.ort_session = None
                self._load_error = f"Failed to load ONNX model {self.model_path.name}: {exc}"
                logger.exception(self._load_error)
            return self.get_status()

        # 2. Keras / TensorFlow fallback path (.keras or .h5)
        if not self._try_import_tf():
            return self.get_status()

        tf = self._tf

        def dice_coef(y_true, y_pred):
            y_true = tf.cast(y_true, tf.float32)
            y_pred = tf.cast(y_pred, tf.float32)
            y_true_f = tf.reshape(y_true, [-1])
            y_pred_f = tf.reshape(y_pred, [-1])
            intersection = tf.reduce_sum(y_true_f * y_pred_f)
            return (2.0 * intersection + SMOOTH) / (
                tf.reduce_sum(y_true_f) + tf.reduce_sum(y_pred_f) + SMOOTH
            )

        def iou_metric(y_true, y_pred):
            y_true = tf.cast(y_true, tf.float32)
            y_pred = tf.cast(y_pred, tf.float32)
            y_true_f = tf.reshape(y_true, [-1])
            y_pred_f = tf.reshape(y_pred, [-1])
            intersection = tf.reduce_sum(y_true_f * y_pred_f)
            union = tf.reduce_sum(y_true_f) + tf.reduce_sum(y_pred_f) - intersection
            return (intersection + SMOOTH) / (union + SMOOTH)

        def dice_loss(y_true, y_pred):
            return 1.0 - dice_coef(y_true, y_pred)

        custom_objects = {
            "dice_coef": dice_coef,
            "dice_loss": dice_loss,
            "iou_metric": iou_metric,
            "iou": iou_metric,
        }

        try:
            with tf.keras.utils.CustomObjectScope(custom_objects):
                self.model = tf.keras.models.load_model(str(self.model_path), compile=False)
            self.backend_engine = "tensorflow"
            logger.info("Successfully loaded Keras model from %s", self.model_path)
        except Exception as exc:
            self.model = None
            self._load_error = f"Failed to load model {self.model_path.name}: {exc}"
            logger.exception(self._load_error)

        return self.get_status()

    def get_status(self) -> dict:
        loaded = (self.ort_session is not None) or (self.model is not None)
        return {
            "status": "ok",
            "model_loaded": loaded,
            "mode": "inference" if loaded else "demo",
            "backend_engine": self.backend_engine,
            "model_path": str(self.model_path) if self.model_path else None,
            "models_dir": str(MODELS_DIR),
            "onnxruntime_available": self.ort_available,
            "tensorflow_available": self.tf_available,
            "input_size": [IMAGE_SIZE[0], IMAGE_SIZE[1]],
        }

    @staticmethod
    def decode_input_bytes(file_bytes: bytes, filename: str) -> np.ndarray:
        """Decode PNG/JPG/BMP/TIFF or DICOM (.dcm) into RGB uint8 numpy array."""
        lower = filename.lower()
        if lower.endswith(".dcm"):
            ds = pydicom.dcmread(io.BytesIO(file_bytes))
            arr = ds.pixel_array.astype(np.float32)
            if arr.ndim == 3:
                arr = arr[0]
            arr = (arr - arr.min()) / (arr.max() - arr.min() + 1e-8)
            gray_u8 = (arr * 255.0).clip(0, 255).astype(np.uint8)
            return cv2.cvtColor(gray_u8, cv2.COLOR_GRAY2RGB)

        arr = np.frombuffer(file_bytes, dtype=np.uint8)
        img_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img_bgr is not None:
            return cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)

        pil_img = Image.open(io.BytesIO(file_bytes)).convert("RGB")
        return np.array(pil_img)

    @staticmethod
    def _encode_png_b64(img_rgb: np.ndarray) -> str:
        pil_img = Image.fromarray(img_rgb)
        buf = io.BytesIO()
        pil_img.save(buf, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

    @staticmethod
    def _postprocess_mask(mask_bin: np.ndarray) -> np.ndarray:
        """Keep the largest connected cardiac component and fill internal holes to remove stray false positives."""
        if not np.any(mask_bin):
            return mask_bin

        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(mask_bin, connectivity=8)
        if num_labels <= 1:
            return mask_bin

        # Ignore label 0 (background); pick the foreground component with maximum area
        areas = stats[1:, cv2.CC_STAT_AREA]
        largest_label = int(np.argmax(areas)) + 1
        cleaned = (labels == largest_label).astype(np.uint8)

        # Fill small internal holes inside the heart contour cleanly
        contours, _ = cv2.findContours(cleaned * 255, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        filled = np.zeros_like(cleaned)
        cv2.drawContours(filled, contours, -1, 1, thickness=cv2.FILLED)
        return filled

    @staticmethod
    def _demo_predict_prob(img_rgb_resized: np.ndarray) -> np.ndarray:
        """Lightweight heuristic preview mask used ONLY when no trained model is present in models/."""
        gray = cv2.cvtColor(img_rgb_resized, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
        h, w = gray.shape
        yy, xx = np.ogrid[:h, :w]
        cy, cx = h * 0.50, w * 0.52
        rx, ry = w * 0.20, h * 0.22
        ellipse = (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2) <= 1.0
        soft_prior = np.exp(-0.5 * (((xx - cx) / (rx * 0.95)) ** 2 + ((yy - cy) / (ry * 0.95)) ** 2))
        intensity_term = np.clip((gray - 0.12) / 0.55, 0.0, 1.0)
        prob = np.clip(soft_prior * (0.45 + 0.55 * intensity_term), 0.0, 1.0)
        prob = cv2.GaussianBlur(prob.astype(np.float32), (15, 15), 0)
        if not np.any(prob > 0.5):
            prob = np.where(ellipse, 0.85, 0.05).astype(np.float32)
        return prob

    def predict(
        self,
        file_bytes: bytes,
        filename: str,
        threshold: float = 0.5,
        overlay_alpha: float = 0.45,
        gt_mask_bytes: bytes | None = None,
    ) -> dict:
        t0 = time.perf_counter()

        orig_rgb = self.decode_input_bytes(file_bytes, filename)
        h_in, w_in = IMAGE_SIZE
        resized_rgb = cv2.resize(orig_rgb, (w_in, h_in), interpolation=cv2.INTER_AREA)

        notice: str | None = None
        if self.ort_session is not None and self.ort_input_name is not None:
            x_bgr = cv2.cvtColor(resized_rgb, cv2.COLOR_RGB2BGR).astype(np.float32) / 255.0
            x_batch = np.expand_dims(x_bgr, axis=0)
            pred = self.ort_session.run(None, {self.ort_input_name: x_batch})[0][0]
            prob_map = np.squeeze(pred, axis=-1).astype(np.float32)
            mode = "inference"
        elif self.model is not None:
            x_bgr = cv2.cvtColor(resized_rgb, cv2.COLOR_RGB2BGR).astype(np.float32) / 255.0
            x_batch = np.expand_dims(x_bgr, axis=0)
            pred = self.model.predict(x_batch, verbose=0)[0]
            prob_map = np.squeeze(pred, axis=-1).astype(np.float32)
            mode = "inference"
        else:
            prob_map = self._demo_predict_prob(resized_rgb)
            mode = "demo"
            notice = (
                self._load_error
                or f"Running in Demo Preview Mode. Place your trained .onnx (recommended) or .keras/.h5 model in '{MODELS_DIR}' and click Reload Model."
            )

        elapsed_ms = (time.perf_counter() - t0) * 1000.0

        mask_bin = (prob_map >= threshold).astype(np.uint8)
        if mode == "inference":
            mask_bin = self._postprocess_mask(mask_bin)
        mask_u8 = mask_bin * 255
        mask_rgb = np.stack([mask_u8, mask_u8, mask_u8], axis=-1)

        # Medical crimson/cyan contour overlay
        color_layer = resized_rgb.copy()
        color_layer[mask_bin == 1] = [244, 63, 94]
        overlay = cv2.addWeighted(resized_rgb, 1.0 - overlay_alpha, color_layer, overlay_alpha, 0)

        contours, _ = cv2.findContours(mask_u8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(overlay, contours, -1, (56, 189, 248), 2)

        # Probability heatmap
        prob_u8 = (np.clip(prob_map, 0.0, 1.0) * 255).astype(np.uint8)
        heatmap_bgr = cv2.applyColorMap(prob_u8, cv2.COLORMAP_INFERNO)
        heatmap_rgb = cv2.cvtColor(heatmap_bgr, cv2.COLOR_BGR2RGB)
        heatmap_blend = cv2.addWeighted(resized_rgb, 0.45, heatmap_rgb, 0.55, 0)

        # Optional Ground Truth comparison (for validation samples)
        gt_b64: str | None = None
        dice_vs_gt: float | None = None
        iou_vs_gt: float | None = None

        if gt_mask_bytes is not None:
            gt_arr = np.frombuffer(gt_mask_bytes, dtype=np.uint8)
            gt_gray = cv2.imdecode(gt_arr, cv2.IMREAD_GRAYSCALE)
            if gt_gray is not None:
                gt_resized = cv2.resize(gt_gray, (w_in, h_in), interpolation=cv2.INTER_NEAREST)
                gt_bin = (gt_resized > 127).astype(np.uint8)
                gt_u8 = gt_bin * 255
                gt_b64 = self._encode_png_b64(np.stack([gt_u8, gt_u8, gt_u8], axis=-1))

                inter = float(np.sum(gt_bin * mask_bin))
                union = float(np.sum(gt_bin) + np.sum(mask_bin) - inter)
                dice_vs_gt = round(
                    (2.0 * inter + 1e-6) / (float(np.sum(gt_bin) + np.sum(mask_bin)) + 1e-6), 4
                )
                iou_vs_gt = round((inter + 1e-6) / (union + 1e-6), 4)

        mask_pixels = int(np.sum(mask_bin))
        total_pixels = int(h_in * w_in)
        area_pct = round((mask_pixels / total_pixels) * 100.0, 2)
        mean_conf = round(float(np.mean(prob_map[mask_bin == 1])) if mask_pixels > 0 else 0.0, 4)

        return {
            "filename": filename,
            "mode": mode,
            "threshold": threshold,
            "width": w_in,
            "height": h_in,
            "original_b64": self._encode_png_b64(resized_rgb),
            "mask_b64": self._encode_png_b64(mask_rgb),
            "overlay_b64": self._encode_png_b64(overlay),
            "heatmap_b64": self._encode_png_b64(heatmap_blend),
            "gt_mask_b64": gt_b64,
            "metrics": {
                "heart_area_percent": area_pct,
                "mask_pixel_count": mask_pixels,
                "total_pixels": total_pixels,
                "mean_confidence": mean_conf,
                "inference_time_ms": round(elapsed_ms, 1),
                "dice_vs_gt": dice_vs_gt,
                "iou_vs_gt": iou_vs_gt,
            },
            "notice": notice,
        }


segmentation_service = HeartSegmentationService()
