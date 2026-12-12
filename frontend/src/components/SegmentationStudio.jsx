import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Download,
  Eye,
  FileImage,
  Grid2x2,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  SplitSquareHorizontal,
  SunMedium,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "./ui/Button.jsx";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/Card.jsx";
import { EmptyState } from "./ui/EmptyState.jsx";
import { Slider } from "./ui/Slider.jsx";
import { Tabs } from "./ui/Tabs.jsx";
import MedicalCanvasPanel, {
  buildClinicalLayers,
  drawClinicalPanel,
} from "./MedicalCanvasPanel.jsx";

const WL_PRESETS = [
  { id: "default", label: "Default", brightness: 100, contrast: 100 },
  { id: "mediastinum", label: "Mediastinum", brightness: 108, contrast: 135 },
  { id: "high", label: "High Contrast", brightness: 100, contrast: 165 },
];

export default function SegmentationStudio({ health, onReloadModel, reloading }) {
  const fileInputRef = useRef(null);
  const viewerContainerRef = useRef(null);
  const compareBoxRef = useRef(null);
  const compareOrigCanvasRef = useRef(null);
  const compareOverlayCanvasRef = useRef(null);

  const [samples, setSamples] = useState([]);
  const [samplesTotal, setSamplesTotal] = useState(0);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedSample, setSelectedSample] = useState(null);

  // Inference parameter (requires backend re-run)
  const [threshold, setThreshold] = useState(0.5);

  // Instant client-side display parameters (0ms update on canvas)
  const [overlayAlpha, setOverlayAlpha] = useState(0.42);
  const [showMaskFill, setShowMaskFill] = useState(true);
  const [showContour, setShowContour] = useState(true);
  const [showGtOutline, setShowGtOutline] = useState(false);
  const [showCrosshair, setShowCrosshair] = useState(true);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [fourthPanelMode, setFourthPanelMode] = useState("diff"); // 'diff' | 'gt'

  // Viewer navigation state (synchronized across all panels)
  const [viewMode, setViewMode] = useState("multi"); // 'multi' | 'compare'
  const [splitPos, setSplitPos] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [crosshair, setCrosshair] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Data state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [layers, setLayers] = useState(null);
  const [dragActive, setDragActive] = useState(false);

  // Fetch prioritized cardiac validation samples
  useEffect(() => {
    fetch("/api/v1/samples?limit=8")
      .then((r) => (r.ok ? r.json() : { samples: [], total: 0 }))
      .then((data) => {
        setSamples(data.samples || []);
        setSamplesTotal(data.total || 0);
      })
      .catch(() => {
        setSamples([]);
        setSamplesTotal(0);
      });
  }, []);

  // Build client-side clinical canvas layers + TP/FP/FN error map once per inference result
  useEffect(() => {
    let cancelled = false;
    if (!result) {
      setLayers(null);
      return;
    }
    buildClinicalLayers(result).then((built) => {
      if (!cancelled) {
        setLayers(built);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [result]);

  // Draw live canvases for Interactive Compare mode
  useEffect(() => {
    if (viewMode !== "compare" || !layers) return;
    if (compareOrigCanvasRef.current) {
      const ctx = compareOrigCanvasRef.current.getContext("2d");
      drawClinicalPanel(ctx, layers, {
        kind: "original",
        brightness,
        contrast,
        showCrosshair: false,
      });
    }
    if (compareOverlayCanvasRef.current) {
      const ctx = compareOverlayCanvasRef.current.getContext("2d");
      drawClinicalPanel(ctx, layers, {
        kind: "overlay",
        overlayAlpha,
        showMaskFill,
        showContour,
        showGtOutline,
        brightness,
        contrast,
        showCrosshair: false,
      });
    }
  }, [
    viewMode,
    layers,
    overlayAlpha,
    showMaskFill,
    showContour,
    showGtOutline,
    brightness,
    contrast,
  ]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const hasValidInput = Boolean(selectedFile || selectedSample);
  const thresholdDirty = result != null && Math.abs(result.threshold - threshold) > 0.001;

  const runUploadInference = async (file, thr = threshold) => {
    if (!file) return;
    setLoading(true);
    setError(null);
    setSelectedFile(file);
    setSelectedSample(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("threshold", String(thr));
      formData.append("overlay_alpha", String(overlayAlpha));

      const res = await fetch("/api/v1/segment", { method: "POST", body: formData });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Server error (${res.status})`);
      }
      const data = await res.json();
      setResult(data);
    } catch (err) {
      setError(err.message || "Failed to process the uploaded image.");
    } finally {
      setLoading(false);
    }
  };

  const runSampleInference = async (sampleName, thr = threshold) => {
    setLoading(true);
    setError(null);
    setSelectedSample(sampleName);
    setSelectedFile(null);

    try {
      const formData = new FormData();
      formData.append("threshold", String(thr));
      formData.append("overlay_alpha", String(overlayAlpha));

      const res = await fetch(
        `/api/v1/samples/${encodeURIComponent(sampleName)}/segment`,
        { method: "POST", body: formData }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Server error (${res.status})`);
      }
      const data = await res.json();
      setResult(data);
    } catch (err) {
      setError(err.message || "Failed to segment the selected sample.");
    } finally {
      setLoading(false);
    }
  };

  const handleRerunCurrent = () => {
    if (selectedFile) {
      runUploadInference(selectedFile, threshold);
    } else if (selectedSample) {
      runSampleInference(selectedSample, threshold);
    }
  };

  const handleClearImage = () => {
    setSelectedFile(null);
    setSelectedSample(null);
    setResult(null);
    setLayers(null);
    setError(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setCrosshair(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) runUploadInference(file);
  };

  const handleZoomDelta = useCallback((delta) => {
    setZoom((prev) => {
      const next = Math.max(0.5, Math.min(4, +(prev + delta).toFixed(2)));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSplitPos(50);
    setBrightness(100);
    setContrast(100);
  };

  const handleToggleFullscreen = async () => {
    const el = viewerContainerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unavailable
    }
  };

  const updateSplitFromPointer = (clientX) => {
    const box = compareBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPos(Math.max(0, Math.min(100, Math.round(pct))));
  };

  const downloadDataUrl = (url, filename) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  };

  // Export live composited overlay reflecting current opacity, layers, and W/L
  const handleDownloadLiveOverlay = () => {
    if (!layers || !result) return;
    const out = document.createElement("canvas");
    out.width = layers.width;
    out.height = layers.height;
    const ctx = out.getContext("2d");
    drawClinicalPanel(ctx, layers, {
      kind: "overlay",
      overlayAlpha,
      showMaskFill,
      showContour,
      showGtOutline,
      brightness,
      contrast,
      showCrosshair: false,
    });
    downloadDataUrl(out.toDataURL("image/png"), `overlay_${result.filename}.png`);
  };

  const activeFilename = selectedFile?.name || selectedSample || null;
  const hasGt = Boolean(layers?.diffCanvas);

  return (
    <div className="bg-[#F8FAFC] min-h-[calc(100vh-3.5rem)] py-6 sm:py-8">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Studio Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-[#0F172A] tracking-tight">
              Segmentation Studio
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#64748B]">
              Upload cardiac scans or select validation slices. Scroll to zoom, drag to pan,
              and adjust overlay opacity or Window/Level in real time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-[#64748B]">
              {health?.model_loaded
                ? `Model: ${health.model_path?.split("/").pop()}`
                : "No trained model in models/"}
            </span>

            <Button
              variant="secondary"
              size="sm"
              onClick={onReloadModel}
              disabled={reloading}
              title="Re-scan models/ directory and reload model without restarting"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reloading ? "animate-spin" : ""}`} />
              Reload Model
            </Button>
          </div>
        </div>

        {/* Main 2-Column Clinical Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT SIDEBAR — Controls & Upload */}
          <aside className="lg:col-span-4 xl:col-span-3 space-y-5">
            {/* A. Image Upload */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Upload className="h-4 w-4 text-[#2563EB]" />
                  <CardTitle>Image Upload</CardTitle>
                </div>
                {activeFilename && (
                  <button
                    type="button"
                    onClick={handleClearImage}
                    title="Remove current image"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#DC2626] hover:text-[#B91C1C] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
              </CardHeader>
              <CardContent className="space-y-3.5">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                    dragActive
                      ? "border-[#2563EB] bg-[#EFF6FF]"
                      : "border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#2563EB]/60"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.bmp,.tif,.tiff,.dcm"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) runUploadInference(file);
                    }}
                  />
                  <div className="mx-auto h-10 w-10 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center text-[#2563EB] shadow-xs">
                    <FileImage className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-xs font-medium text-[#0F172A]">
                    Drag & drop cardiac scan here
                  </p>
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    or select a file from your computer
                  </p>
                  <div className="mt-3.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={loading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {activeFilename ? "Replace File" : "Browse Files"}
                    </Button>
                  </div>
                </div>

                {activeFilename && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {loading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB] shrink-0" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A] shrink-0" />
                      )}
                      <span
                        className="text-xs font-medium text-[#0F172A] truncate font-mono-num"
                        title={activeFilename}
                      >
                        {activeFilename}
                      </span>
                    </div>
                    <span className="text-[10px] font-medium text-[#64748B] shrink-0">
                      {loading ? "Processing..." : selectedSample ? "Sample" : "Uploaded"}
                    </span>
                  </div>
                )}

                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  Supported formats:{" "}
                  <span className="font-medium text-[#0F172A]">
                    PNG, JPG, BMP, TIFF, DICOM (.dcm)
                  </span>
                </p>
              </CardContent>
            </Card>

            {/* B. Inference Parameters */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[#0D9488]" />
                  <CardTitle>Inference Parameters</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <Slider
                  id="threshold-slider"
                  label="Segmentation Threshold"
                  value={threshold}
                  displayValue={threshold.toFixed(2)}
                  min={0.1}
                  max={0.9}
                  step={0.05}
                  disabled={loading}
                  onChange={setThreshold}
                  helper={
                    thresholdDirty
                      ? "Click below to recompute mask & metrics"
                      : "Probability cutoff for binary heart mask"
                  }
                />

                <Button
                  variant="primary"
                  size="md"
                  className="w-full"
                  disabled={!hasValidInput || loading}
                  onClick={handleRerunCurrent}
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Processing Scan...
                    </>
                  ) : thresholdDirty ? (
                    "Apply New Threshold & Re-run"
                  ) : (
                    "Apply Parameters & Re-run"
                  )}
                </Button>
              </CardContent>
            </Card>

            {/* C. Real-Time Display & Window/Level (0ms Client-Side) */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <SunMedium className="h-4 w-4 text-[#2563EB]" />
                  <CardTitle>Display & Window / Level</CardTitle>
                </div>
                {(brightness !== 100 || contrast !== 100) && (
                  <button
                    type="button"
                    onClick={() => {
                      setBrightness(100);
                      setContrast(100);
                    }}
                    className="text-[11px] font-medium text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Instant Opacity Slider (0ms, no API call) */}
                <Slider
                  id="opacity-slider"
                  label="Overlay Opacity (Live)"
                  value={overlayAlpha}
                  displayValue={`${Math.round(overlayAlpha * 100)}%`}
                  min={0}
                  max={0.95}
                  step={0.05}
                  onChange={setOverlayAlpha}
                />

                {/* Window/Level Quick Presets */}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[#0F172A]">CT Window Presets</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {WL_PRESETS.map((p) => {
                      const active = brightness === p.brightness && contrast === p.contrast;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setBrightness(p.brightness);
                            setContrast(p.contrast);
                          }}
                          className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                            active
                              ? "border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]"
                              : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Slider
                  id="brightness-slider"
                  label="Brightness (Level)"
                  value={brightness}
                  displayValue={`${brightness}%`}
                  min={50}
                  max={150}
                  step={2}
                  onChange={setBrightness}
                />

                <Slider
                  id="contrast-slider"
                  label="Contrast (Window)"
                  value={contrast}
                  displayValue={`${contrast}%`}
                  min={50}
                  max={200}
                  step={5}
                  onChange={setContrast}
                />
              </CardContent>
            </Card>

            {/* D. Quick Validation Samples */}
            <Card>
              <CardHeader>
                <CardTitle>Quick Validation Samples</CardTitle>
                <span className="font-mono-num text-[11px] text-[#64748B]">
                  {samplesTotal > 0 ? `${samples.length} of ${samplesTotal}` : "0"}
                </span>
              </CardHeader>
              <CardContent>
                {samples.length > 0 ? (
                  <div className="grid grid-cols-4 gap-2">
                    {samples.map((s) => {
                      const isSelected = selectedSample === s.name;
                      const shortId = s.name.replace(/\.png$/i, "");
                      return (
                        <button
                          key={s.name}
                          type="button"
                          disabled={loading}
                          onClick={() => runSampleInference(s.name)}
                          title={`Load validation sample ${s.name}`}
                          className={`group flex flex-col rounded-lg overflow-hidden border bg-white text-left transition cursor-pointer disabled:opacity-50 ${
                            isSelected
                              ? "border-[#2563EB] ring-2 ring-[#2563EB]/25"
                              : "border-[#E2E8F0] hover:border-[#94A3B8]"
                          }`}
                        >
                          <div className="aspect-square w-full bg-[#0F172A] overflow-hidden">
                            <img
                              src={s.preview_url}
                              alt={s.name}
                              loading="lazy"
                              className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-150"
                            />
                          </div>
                          <div className="px-1.5 py-1 text-[10px] font-mono-num text-[#475569] truncate text-center bg-[#F8FAFC] border-t border-[#E2E8F0]">
                            {shortId}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">
                    No local validation samples found in{" "}
                    <code className="font-mono-num">new_data/val</code>.
                  </p>
                )}
              </CardContent>
            </Card>
          </aside>

          {/* RIGHT WORKSPACE — Image Viewer & Analysis Results */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-5">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <span>{error}</span>
              </div>
            )}

            {result?.notice && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
                <span>{result.notice}</span>
              </div>
            )}

            {/* Main Medical Image Viewer Card */}
            <div
              ref={viewerContainerRef}
              className={`bg-white border border-[#E2E8F0] rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col overflow-hidden ${
                isFullscreen ? "p-4 h-screen" : ""
              }`}
            >
              {/* Primary Viewer Toolbar */}
              <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
                <Tabs
                  activeId={viewMode}
                  onChange={setViewMode}
                  items={[
                    { id: "multi", label: "Multi-Panel View", icon: Grid2x2 },
                    { id: "compare", label: "Interactive Compare", icon: SplitSquareHorizontal },
                  ]}
                />

                {/* Zoom / Fit / Reset / Fullscreen / Download Controls */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-white p-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleZoomDelta(-0.25)}
                      disabled={!result || zoom <= 0.5}
                      title="Zoom out (or scroll down)"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </Button>
                    <span className="font-mono-num text-[11px] font-medium text-[#0F172A] px-2 min-w-[44px] text-center">
                      {Math.round(zoom * 100)}%
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleZoomDelta(0.25)}
                      disabled={!result || zoom >= 4}
                      title="Zoom in (or scroll up)"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!result}
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    title="Fit image to screen"
                  >
                    Fit
                  </Button>

                  <Button
                    variant="secondary"
                    size="icon"
                    disabled={!result}
                    onClick={handleResetView}
                    title="Reset zoom, pan, and Window/Level"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>

                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={handleToggleFullscreen}
                    title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </Button>

                  {result && (
                    <>
                      <div className="hidden sm:block h-5 w-px bg-[#E2E8F0] mx-1" />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          downloadDataUrl(result.mask_b64, `mask_${result.filename}.png`)
                        }
                        title="Download binary segmentation mask"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Mask
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={handleDownloadLiveOverlay}
                        title="Download current live overlay with opacity & Window/Level"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Overlay
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* Instant Layer Toggles + Live Coordinates Sub-Bar */}
              {result && (
                <div className="px-4 py-2 border-b border-[#E2E8F0] bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[#64748B] mr-1 inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5" />
                      Layers:
                    </span>
                    <LayerToggle
                      active={showMaskFill}
                      onClick={() => setShowMaskFill((v) => !v)}
                      label="Mask Fill"
                      dotColor="bg-[#2563EB]"
                    />
                    <LayerToggle
                      active={showContour}
                      onClick={() => setShowContour((v) => !v)}
                      label="Contour"
                      dotColor="bg-[#0D9488]"
                    />
                    {hasGt && (
                      <LayerToggle
                        active={showGtOutline}
                        onClick={() => setShowGtOutline((v) => !v)}
                        label="GT Outline"
                        dotColor="bg-[#16A34A]"
                      />
                    )}
                    {viewMode === "multi" && (
                      <LayerToggle
                        active={showCrosshair}
                        onClick={() => setShowCrosshair((v) => !v)}
                        label="Crosshair"
                        icon={Crosshair}
                      />
                    )}
                  </div>

                  {/* Live Synced Pixel Coordinates Readout */}
                  <div className="font-mono-num text-[11px] text-[#64748B] flex items-center gap-3">
                    <span>
                      {crosshair
                        ? `X: ${crosshair.x}  Y: ${crosshair.y}`
                        : zoom > 1
                        ? "Drag to pan · Scroll to zoom"
                        : "Hover for synced crosshair · Scroll to zoom"}
                    </span>
                  </div>
                </div>
              )}

              {/* Viewer Viewport Body */}
              <div className="p-4 sm:p-5 flex-1 min-h-[460px] flex flex-col justify-center overflow-auto">
                {loading ? (
                  <div className="flex flex-col items-center justify-center py-24 text-center">
                    <Loader2 className="h-8 w-8 animate-spin text-[#2563EB]" />
                    <p className="mt-3 text-sm font-medium text-[#0F172A]">
                      Running cardiac segmentation...
                    </p>
                    <p className="mt-1 text-xs text-[#64748B]">
                      Normalizing slice to 512 × 512 and computing contours
                    </p>
                  </div>
                ) : !result || !layers ? (
                  <EmptyState
                    icon={Scan}
                    title="No cardiac scan loaded"
                    description="Upload a PNG, JPG, or DICOM (.dcm) scan from the left sidebar, or select any validation sample to begin segmentation analysis."
                    action={
                      <Button
                        variant="primary"
                        size="md"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="h-4 w-4" />
                        Upload Medical Scan
                      </Button>
                    }
                  />
                ) : viewMode === "multi" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <MedicalCanvasPanel
                      title="Original Image"
                      tag={`INPUT · ${layers.width}×${layers.height}`}
                      layers={layers}
                      kind="original"
                      brightness={brightness}
                      contrast={contrast}
                      zoom={zoom}
                      pan={pan}
                      crosshair={crosshair}
                      showCrosshair={showCrosshair}
                      onZoomChange={handleZoomDelta}
                      onPanChange={setPan}
                      onCrosshairChange={setCrosshair}
                    />

                    <MedicalCanvasPanel
                      title="Segmentation Mask"
                      tag={`BINARY · THR ${result.threshold.toFixed(2)}`}
                      layers={layers}
                      kind="mask"
                      zoom={zoom}
                      pan={pan}
                      crosshair={crosshair}
                      showCrosshair={showCrosshair}
                      onZoomChange={handleZoomDelta}
                      onPanChange={setPan}
                      onCrosshairChange={setCrosshair}
                    />

                    <MedicalCanvasPanel
                      title="Contour Overlay"
                      tag={`OPACITY ${Math.round(overlayAlpha * 100)}%`}
                      layers={layers}
                      kind="overlay"
                      overlayAlpha={overlayAlpha}
                      showMaskFill={showMaskFill}
                      showContour={showContour}
                      showGtOutline={showGtOutline}
                      brightness={brightness}
                      contrast={contrast}
                      zoom={zoom}
                      pan={pan}
                      crosshair={crosshair}
                      showCrosshair={showCrosshair}
                      onZoomChange={handleZoomDelta}
                      onPanChange={setPan}
                      onCrosshairChange={setCrosshair}
                    />

                    {hasGt ? (
                      <MedicalCanvasPanel
                        title={
                          fourthPanelMode === "diff"
                            ? "Error Map (TP / FP / FN)"
                            : "Ground Truth Mask"
                        }
                        headerRight={
                          <div className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-white p-0.5 text-[10px] font-medium">
                            <button
                              type="button"
                              onClick={() => setFourthPanelMode("diff")}
                              className={`px-1.5 py-0.5 rounded cursor-pointer transition ${
                                fourthPanelMode === "diff"
                                  ? "bg-[#2563EB] text-white"
                                  : "text-[#64748B] hover:text-[#0F172A]"
                              }`}
                            >
                              Error Map
                            </button>
                            <button
                              type="button"
                              onClick={() => setFourthPanelMode("gt")}
                              className={`px-1.5 py-0.5 rounded cursor-pointer transition ${
                                fourthPanelMode === "gt"
                                  ? "bg-[#2563EB] text-white"
                                  : "text-[#64748B] hover:text-[#0F172A]"
                              }`}
                            >
                              GT Mask
                            </button>
                          </div>
                        }
                        footerLegend={
                          fourthPanelMode === "diff" && layers.diffStats ? (
                            <div className="inline-flex flex-wrap items-center gap-3 rounded-lg bg-slate-950/85 border border-white/10 px-2.5 py-1 text-[10px] text-slate-200 font-mono-num">
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-xs bg-[#16A34A]" />
                                TP {layers.diffStats.tp.toLocaleString()}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-xs bg-[#DC2626]" />
                                FP {layers.diffStats.fp.toLocaleString()}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-xs bg-[#D97706]" />
                                FN {layers.diffStats.fn.toLocaleString()}
                              </span>
                            </div>
                          ) : null
                        }
                        layers={layers}
                        kind={fourthPanelMode === "diff" ? "diff" : "gt"}
                        overlayAlpha={overlayAlpha}
                        brightness={brightness}
                        contrast={contrast}
                        zoom={zoom}
                        pan={pan}
                        crosshair={crosshair}
                        showCrosshair={showCrosshair}
                        onZoomChange={handleZoomDelta}
                        onPanChange={setPan}
                        onCrosshairChange={setCrosshair}
                      />
                    ) : (
                      <MedicalCanvasPanel
                        title="Confidence Heatmap"
                        tag="PROBABILITY"
                        layers={layers}
                        kind="heatmap"
                        brightness={brightness}
                        contrast={contrast}
                        zoom={zoom}
                        pan={pan}
                        crosshair={crosshair}
                        showCrosshair={showCrosshair}
                        onZoomChange={handleZoomDelta}
                        onPanChange={setPan}
                        onCrosshairChange={setCrosshair}
                      />
                    )}
                  </div>
                ) : (
                  /* Interactive Compare Mode (using live client canvases) */
                  <div className="space-y-4">
                    <div className="mx-auto w-full max-w-[560px] overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#0F172A]">
                      <div
                        ref={compareBoxRef}
                        onPointerDown={(e) => {
                          setDraggingSplit(true);
                          updateSplitFromPointer(e.clientX);
                        }}
                        onPointerMove={(e) => {
                          if (draggingSplit) updateSplitFromPointer(e.clientX);
                        }}
                        onPointerUp={() => setDraggingSplit(false)}
                        onPointerLeave={() => setDraggingSplit(false)}
                        className="relative aspect-square w-full cursor-ew-resize select-none overflow-hidden"
                      >
                        <canvas
                          ref={compareOverlayCanvasRef}
                          width={layers.width}
                          height={layers.height}
                          style={{
                            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                          }}
                          className="absolute inset-0 h-full w-full object-contain"
                        />
                        <div
                          className="absolute inset-0 overflow-hidden"
                          style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                        >
                          <canvas
                            ref={compareOrigCanvasRef}
                            width={layers.width}
                            height={layers.height}
                            style={{
                              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                            }}
                            className="h-full w-full object-contain"
                          />
                        </div>

                        {/* Divider line + handle */}
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.4)]"
                          style={{ left: `${splitPos}%` }}
                        >
                          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-white border border-[#CBD5E1] shadow-md flex items-center justify-center text-[#0F172A]">
                            <SplitSquareHorizontal className="h-4 w-4" />
                          </div>
                        </div>

                        <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-slate-950/75 px-2.5 py-1 text-[11px] font-medium text-white border border-white/10">
                          Original
                        </span>
                        <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-[#2563EB]/90 px-2.5 py-1 text-[11px] font-medium text-white">
                          Live Overlay
                        </span>
                      </div>
                    </div>

                    <div className="mx-auto max-w-[560px] flex items-center gap-3">
                      <span className="text-xs font-medium text-[#64748B] w-16">Original</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={splitPos}
                        onChange={(e) => setSplitPos(Number(e.target.value))}
                        aria-label="Comparison split position"
                        className="flex-1 clinical-slider"
                      />
                      <span className="text-xs font-medium text-[#2563EB] w-16 text-right">
                        Overlay
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Analysis Results Section (Real Computed Metrics Only) */}
            {result && (
              <Card>
                <CardHeader>
                  <CardTitle>Analysis Results</CardTitle>
                  <span className="font-mono-num text-xs text-[#64748B]">
                    {result.filename}
                  </span>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    <MetricTile
                      label="Dice Score"
                      value={
                        result.metrics.dice_vs_gt != null
                          ? result.metrics.dice_vs_gt.toFixed(4)
                          : "—"
                      }
                      helper={
                        result.metrics.dice_vs_gt != null
                          ? "vs Ground Truth"
                          : "Requires GT mask"
                      }
                      accent={result.metrics.dice_vs_gt != null ? "teal" : "neutral"}
                    />
                    <MetricTile
                      label="IoU Score"
                      value={
                        result.metrics.iou_vs_gt != null
                          ? result.metrics.iou_vs_gt.toFixed(4)
                          : "—"
                      }
                      helper={
                        result.metrics.iou_vs_gt != null
                          ? "Jaccard Index"
                          : "Requires GT mask"
                      }
                      accent={result.metrics.iou_vs_gt != null ? "teal" : "neutral"}
                    />
                    <MetricTile
                      label="Confidence"
                      value={`${(result.metrics.mean_confidence * 100).toFixed(1)}%`}
                      helper={`Threshold ${result.threshold.toFixed(2)}`}
                      accent="primary"
                    />
                    <MetricTile
                      label="Inference Time"
                      value={`${result.metrics.inference_time_ms} ms`}
                      helper={`${result.width} × ${result.height} px`}
                      accent="neutral"
                    />
                    <MetricTile
                      label="Segmented Area"
                      value={`${result.metrics.heart_area_percent}%`}
                      helper={`${result.metrics.mask_pixel_count.toLocaleString()} px`}
                      accent="neutral"
                    />
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function LayerToggle({ active, onClick, label, dotColor, icon: Icon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer ${
        active
          ? "border-[#2563EB]/40 bg-[#EFF6FF] text-[#1D4ED8]"
          : "border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A]"
      }`}
    >
      {dotColor && (
        <span className={`h-2 w-2 rounded-xs ${active ? dotColor : "bg-[#CBD5E1]"}`} />
      )}
      {Icon && <Icon className="h-3 w-3" />}
      {label}
    </button>
  );
}

function MetricTile({ label, value, helper, accent = "neutral" }) {
  const valueColor = {
    primary: "text-[#2563EB]",
    teal: "text-[#0D9488]",
    neutral: "text-[#0F172A]",
  }[accent];

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3">
      <div className="text-[11px] font-medium text-[#64748B]">{label}</div>
      <div className={`mt-1 font-mono-num text-lg font-semibold ${valueColor}`}>
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-[#64748B] truncate">{helper}</div>
    </div>
  );
}
