# Heart Segmentation (U-Net) — Google Colab Notebook

End-to-end training, evaluation, and ONNX export pipeline for cardiac CT image segmentation, contained in [`heart_segmentation_colab.ipynb`](./heart_segmentation_colab.ipynb).

---

## Overview

`heart_segmentation_colab.ipynb` is a self-contained Google Colab notebook designed to:
1. Download the `nikhilroxtomar/ct-heart-segmentation` dataset directly via `kagglehub`.
2. Filter out empty slices, perform patient-level train/validation splitting, and run multi-threaded preprocessing and augmentation.
3. Train a 2D **U-Net** (`512 × 512 × 3`) with `dice_loss`, `dice_coef`, and `iou_metric`.
4. Auto-tune mixed precision, batch size, learning rate, XLA JIT, and RAM caching for **NVIDIA A100 / L4 / T4** GPUs.
5. Export the best checkpoint to portable **FP32 ONNX** (`best_unet_heart.onnx`) and verify numerical parity against Keras.
6. Compute validation metrics (`Accuracy`, `Dice`, `IoU`, `Recall`, `Precision`, `Hausdorff`), plot curves/distributions, and run optional DICOM test inference—persisting all artifacts to Google Drive.

---

## Notebook Pipeline

| Section | Description |
| :--- | :--- |
| **1. Dependencies & GPU Setup** | Installs `kagglehub`, `albumentations`, `pydicom`, `scikit-image`, `opencv-python-headless`, `tf2onnx`, `onnxruntime`, and `psutil`. Enables TF32, GPU memory growth, auto-configures precision/batch size/LR, and mounts Google Drive. |
| **2. Paths & Hyperparameters** | Configures local Colab SSD paths (`/content/heart_work/processed_data`) and Google Drive output paths (`/content/drive/MyDrive/heart_segmentation/outputs`). |
| **3. Dataset & Preprocessing** | Discovers matched `(image, mask)` pairs, excludes empty black masks (`< 0.2%` foreground area), splits by patient (`80/20`, `SEED=42`), applies min-max normalization + `512×512` resize, and generates `3` Albumentations augmentations per training slice (`HorizontalFlip`, `Affine`, `RandomBrightnessContrast`). |
| **4. TensorFlow Data Pipeline** | Uses native `tf.io.read_file` + `tf.image.decode_png`, RAM `.cache()` (when system RAM ≥ 24 GB), shuffling, batching, and `AUTOTUNE` prefetching. |
| **5. Loss, Metrics & U-Net** | Defines `dice_coef`, `iou_metric`, `dice_loss`, NumPy `dice_score_np`, and `hausdorff_distance_np`. Builds a 4-stage U-Net (`64 → 128 → 256 → 512 → 1024`, `31,049,409` total parameters) with a `float32` sigmoid output layer. |
| **6. Training & Checkpoints** | Trains up to `50` epochs with `ModelCheckpoint` (`val_dice_coef`), `ReduceLROnPlateau`, `CSVLogger`, `TensorBoard`, and `EarlyStopping` (`patience=12`, `restore_best_weights=True`). |
| **7. FP32 ONNX Export** | Copies best weights into a clean `float32` U-Net, exports `best_unet_heart.onnx` (opset `17`), and verifies output parity with `onnxruntime`. |
| **8. Training Curves** | Plots and saves `Loss`, `Dice`, and `IoU` curves (`plots/training_curves.png`). |
| **9. Validation Evaluation** | Evaluates on all validation slices, saves per-slice metrics to `score.csv`, generates overlay images, and plots bar/box/Hausdorff charts (`plots/evaluation_scores.png`). |
| **10. Prediction Visualizations** | Plots the top 4 highest-Dice and bottom 4 lowest-Dice predictions (`Original | Ground Truth | Prediction | Overlay`). |
| **11. Optional DICOM Inference** | Recursively scans for `.dcm` files in the downloaded dataset and saves side-by-side predictions to `dicom_test_predictions/`. |

---

## Hardware Auto-Tuning

| Detected GPU | Precision Policy | Batch Size | Learning Rate | XLA JIT |
| :--- | :--- | :---: | :---: | :---: |
| **A100 / H100** | `mixed_bfloat16` | `32` | `3e-4` | Enabled |
| **L4 / G4 / V100** | `mixed_float16` | `16` | `2e-4` | Enabled |
| **T4 (or other GPU)** | `mixed_float16` | `8` | `1.5e-4` | Disabled |
| **CPU** | `float32` | `4` | `1e-4` | Disabled |

---

## Recorded Run Results

Observed execution on **NVIDIA L4** (`53.0 GB` System RAM, `mixed_float16`, `XLA JIT: True`):

- **Dataset filtering & split:** `2,532` total matched pairs → `952` valid heart slices (`1,580` empty masks excluded) → **15 train patients** (`771` raw → `3,084` augmented slices) and **4 unseen validation patients** (`181` slices).
- **Training:** Early stopping triggered at Epoch `14`, restoring best weights from **Epoch `11`** (`val_dice_coef = 0.92266`).
- **ONNX Export:** `best_unet_heart.onnx` (`118.39 MB`, max absolute difference vs. Keras FP32: `0.005403`).
- **Validation Metrics (`181` unseen slices):**

| Metric | Mean | Std | Min | Max |
| :--- | :---: | :---: | :---: | :---: |
| **Accuracy** | `0.9891` | `0.0083` | `0.9265` | `0.9983` |
| **Dice** | `0.9253` | `0.0573` | `0.4754` | `0.9779` |
| **IoU** | `0.8653` | `0.0831` | `0.3119` | `0.9567` |
| **Recall** | `0.9247` | `0.0579` | `0.6721` | `1.0000` |
| **Precision** | `0.9319` | `0.0822` | `0.3633` | `1.0000` |
| **Hausdorff (px)** | `66.3884` | `77.3106` | `4.2426` | `241.6154` |

---

## Saved Google Drive Outputs

All artifacts are written to `/content/drive/MyDrive/heart_segmentation/outputs/`:

```text
outputs/
├── best_unet_heart.keras
├── final_unet_heart.keras
├── best_unet_heart.h5
├── best_unet_heart.onnx
├── training_log.csv
├── score.csv
├── logs/
├── plots/
│   ├── sample_train_data.png
│   ├── training_curves.png
│   ├── evaluation_scores.png
│   ├── best_predictions.png
│   ├── worst_predictions.png
│   └── dicom_test_samples.png
├── results_overlays/
└── dicom_test_predictions/
```

---

## How to Run on Google Colab

1. Open `heart_segmentation_colab.ipynb` in [Google Colab](https://colab.research.google.com/).
2. Go to **Runtime → Change runtime type**, select **A100 GPU** (or **L4 / T4 GPU**) and enable **High-RAM**.
3. Run **Runtime → Run all** and authorize Google Drive access when prompted.

