"""Convert a trained Keras (.keras or .h5) U-Net heart segmentation model to ONNX.

Usage:
    python convert_to_onnx.py --input ../models/best_unet_heart.keras --output ../models/best_unet_heart.onnx
"""

import argparse
from pathlib import Path

import numpy as np
import onnxruntime as ort
import tensorflow as tf
import tf2onnx

SMOOTH = 1e-15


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


def convert_keras_to_onnx(
    input_path: Path,
    output_path: Path,
    height: int = 512,
    width: int = 512,
    opset: int = 17,
) -> None:
    if not input_path.is_file():
        raise FileNotFoundError(f"Input model not found: {input_path}")

    custom_objects = {
        "dice_coef": dice_coef,
        "dice_loss": dice_loss,
        "iou_metric": iou_metric,
        "iou": iou_metric,
    }

    print(f"Loading Keras model: {input_path}")
    with tf.keras.utils.CustomObjectScope(custom_objects):
        model = tf.keras.models.load_model(str(input_path), compile=False)

    if not hasattr(model, "output_names"):
        model.output_names = ["mask_output"]

    output_path.parent.mkdir(parents=True, exist_ok=True)
    input_signature = [tf.TensorSpec([None, height, width, 3], tf.float32, name="input_image")]

    print(f"Converting to ONNX (opset {opset}) -> {output_path}")
    tf2onnx.convert.from_keras(
        model,
        input_signature=input_signature,
        opset=opset,
        output_path=str(output_path),
    )

    # Verify numerical parity between Keras and ONNX Runtime
    dummy = np.random.rand(1, height, width, 3).astype(np.float32)
    keras_out = model.predict(dummy, verbose=0)

    session = ort.InferenceSession(str(output_path), providers=["CPUExecutionProvider"])
    in_name = session.get_inputs()[0].name
    onnx_out = session.run(None, {in_name: dummy})[0]

    max_diff = float(np.max(np.abs(keras_out - onnx_out)))
    size_mb = output_path.stat().st_size / (1024 * 1024)
    print(f"Done! Saved: {output_path} ({size_mb:.2f} MB) | Max abs diff vs Keras: {max_diff:.6f}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert Keras U-Net model to ONNX")
    parser.add_argument("--input", "-i", type=Path, required=True, help="Path to .keras or .h5 model")
    parser.add_argument("--output", "-o", type=Path, default=None, help="Output .onnx path")
    parser.add_argument("--height", type=int, default=512)
    parser.add_argument("--width", type=int, default=512)
    parser.add_argument("--opset", type=int, default=17)
    args = parser.parse_args()

    out_path = args.output or args.input.with_suffix(".onnx")
    convert_keras_to_onnx(args.input, out_path, args.height, args.width, args.opset)


if __name__ == "__main__":
    main()

