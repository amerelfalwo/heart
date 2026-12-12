import cv2
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.core.config import (
    DEFAULT_OVERLAY_ALPHA,
    DEFAULT_THRESHOLD,
    SAMPLES_DIR,
    SAMPLES_MASK_DIR,
)
from app.schemas.segmentation import HealthResponse, SampleItem, SamplesResponse, SegmentResponse
from app.services.model_service import segmentation_service

router = APIRouter(prefix="/api/v1", tags=["Heart Segmentation"])

ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".dcm"}
_CACHED_ORDERED_SAMPLES: list[tuple[str, bool]] | None = None


def _get_ordered_samples() -> list[tuple[str, bool]]:
    """Return sample filenames prioritizing mid-cardiac slices that contain a visible heart mask."""
    global _CACHED_ORDERED_SAMPLES
    if _CACHED_ORDERED_SAMPLES is not None:
        return _CACHED_ORDERED_SAMPLES
    if not SAMPLES_DIR.exists():
        return []

    scored: list[tuple[float, str, bool]] = []
    for f in sorted(SAMPLES_DIR.glob("*.png")):
        gt_path = SAMPLES_MASK_DIR / f.name
        has_gt = gt_path.is_file()
        area = 0.0
        if has_gt:
            mask = cv2.imread(str(gt_path), cv2.IMREAD_GRAYSCALE)
            if mask is not None:
                area = float((mask > 127).mean())
        scored.append((area, f.name, has_gt))

    # Highest heart-area slices first so previews & quick samples show clear cardiac anatomy
    scored.sort(key=lambda item: (-item[0], item[1]))
    _CACHED_ORDERED_SAMPLES = [(name, has_gt) for _, name, has_gt in scored]
    return _CACHED_ORDERED_SAMPLES


@router.get("/health", response_model=HealthResponse)
def health_check():
    return segmentation_service.get_status()


@router.post("/model/reload", response_model=HealthResponse)
def reload_model():
    return segmentation_service.reload_model()


@router.get("/samples", response_model=SamplesResponse)
def list_samples(limit: int = 12):
    ordered = _get_ordered_samples()
    if not ordered:
        return SamplesResponse(samples=[], total=0)

    items = [
        SampleItem(
            name=name,
            has_ground_truth=has_gt,
            preview_url=f"/api/v1/samples/{name}/image",
        )
        for name, has_gt in ordered[: max(1, min(limit, 50))]
    ]
    return SamplesResponse(samples=items, total=len(ordered))


@router.get("/samples/{sample_name}/image")
def get_sample_image(sample_name: str):
    if "/" in sample_name or "\\" in sample_name or ".." in sample_name:
        raise HTTPException(status_code=400, detail="Invalid sample filename")
    path = SAMPLES_DIR / sample_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Sample not found")
    return FileResponse(path, media_type="image/png")


@router.post("/samples/{sample_name}/segment", response_model=SegmentResponse)
def segment_sample(
    sample_name: str,
    threshold: float = Form(DEFAULT_THRESHOLD),
    overlay_alpha: float = Form(DEFAULT_OVERLAY_ALPHA),
):
    if "/" in sample_name or "\\" in sample_name or ".." in sample_name:
        raise HTTPException(status_code=400, detail="Invalid sample filename")

    img_path = SAMPLES_DIR / sample_name
    if not img_path.is_file():
        raise HTTPException(status_code=404, detail="Sample not found")

    if not (0.05 <= threshold <= 0.95):
        raise HTTPException(status_code=422, detail="threshold must be between 0.05 and 0.95")

    gt_path = SAMPLES_MASK_DIR / sample_name
    gt_bytes = gt_path.read_bytes() if gt_path.is_file() else None

    return segmentation_service.predict(
        file_bytes=img_path.read_bytes(),
        filename=sample_name,
        threshold=threshold,
        overlay_alpha=overlay_alpha,
        gt_mask_bytes=gt_bytes,
    )


@router.post("/segment", response_model=SegmentResponse)
async def segment_image(
    file: UploadFile = File(...),
    threshold: float = Form(DEFAULT_THRESHOLD),
    overlay_alpha: float = Form(DEFAULT_OVERLAY_ALPHA),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Uploaded file must have a filename")

    ext = "." + file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported file format '{ext}'. Supported: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    if not (0.05 <= threshold <= 0.95):
        raise HTTPException(status_code=422, detail="threshold must be between 0.05 and 0.95")
    if not (0.0 <= overlay_alpha <= 1.0):
        raise HTTPException(status_code=422, detail="overlay_alpha must be between 0.0 and 1.0")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    try:
        return segmentation_service.predict(
            file_bytes=content,
            filename=file.filename,
            threshold=threshold,
            overlay_alpha=overlay_alpha,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to process image: {exc}") from exc

