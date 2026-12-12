from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    model_loaded: bool
    mode: str = Field(description="'inference' when model is loaded, 'demo' otherwise")
    backend_engine: str | None = Field(default=None, description="'onnxruntime' or 'tensorflow'")
    model_path: str | None = None
    models_dir: str
    onnxruntime_available: bool = False
    tensorflow_available: bool = False
    input_size: list[int]


class SampleItem(BaseModel):
    name: str
    has_ground_truth: bool
    preview_url: str


class SamplesResponse(BaseModel):
    samples: list[SampleItem]
    total: int


class SegmentationMetrics(BaseModel):
    heart_area_percent: float
    mask_pixel_count: int
    total_pixels: int
    mean_confidence: float
    inference_time_ms: float
    dice_vs_gt: float | None = None
    iou_vs_gt: float | None = None


class SegmentResponse(BaseModel):
    filename: str
    mode: str
    threshold: float
    width: int
    height: int
    original_b64: str
    mask_b64: str
    overlay_b64: str
    heatmap_b64: str
    gt_mask_b64: str | None = None
    metrics: SegmentationMetrics
    notice: str | None = None

