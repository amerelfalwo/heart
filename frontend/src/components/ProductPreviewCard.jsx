import React, { useEffect, useRef, useState } from "react";
import { Activity, Eye, Layers, Pause, Play, RotateCcw, ScanLine } from "lucide-react";

/**
 * Traces the ordered outer boundary contour of a binary mask image
 * using Moore-Neighbor boundary tracing, then subsamples smoothly.
 */
function extractOrderedContour(maskData, width, height) {
  const isOn = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return maskData[(y * width + x) * 4] > 127;
  };

  // Find bounding box and top-leftmost foreground pixel
  let startX = -1;
  let startY = -1;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isOn(x, y)) {
        if (startX === -1) {
          startX = x;
          startY = y;
        }
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (startX === -1) {
    return { points: [], bbox: null };
  }

  // 8-connected clockwise neighbors starting from West
  const dirs = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];

  const rawPoints = [];
  let cx = startX;
  let cy = startY;
  let backtrackDir = 0; // entered from West
  const maxSteps = width * height;

  for (let step = 0; step < maxSteps; step++) {
    rawPoints.push([cx, cy]);
    let found = false;

    for (let i = 0; i < 8; i++) {
      const idx = (backtrackDir + i) % 8;
      const nx = cx + dirs[idx][0];
      const ny = cy + dirs[idx][1];
      if (isOn(nx, ny)) {
        cx = nx;
        cy = ny;
        // Next search starts counter-clockwise from where we came
        backtrackDir = (idx + 5) % 8;
        found = true;
        break;
      }
    }

    if (!found || (cx === startX && cy === startY && step > 10)) {
      break;
    }
  }

  // Subsample to ~220 smooth points for clean vector stroke drawing
  const targetCount = 220;
  const stride = Math.max(1, Math.floor(rawPoints.length / targetCount));
  const points = [];
  for (let i = 0; i < rawPoints.length; i += stride) {
    points.push(rawPoints[i]);
  }
  if (points.length > 2) {
    points.push(points[0]);
  }

  return {
    points,
    bbox: { minX, minY, maxX, maxY },
  };
}

/**
 * Creates a pre-tinted transparent mask canvas (medical blue fill)
 * so progressive reveal during the scan sweep runs at 60 FPS with zero per-frame pixel loops.
 */
function buildTintedMaskCanvas(maskImg, width, height) {
  const off = document.createElement("canvas");
  off.width = width;
  off.height = height;
  const ctx = off.getContext("2d");
  ctx.drawImage(maskImg, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  const contour = extractOrderedContour(d, width, height);

  // Recolor binary white pixels into translucent clinical medical blue (#2563EB)
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] > 127) {
      d[i] = 37;      // R
      d[i + 1] = 99;  // G
      d[i + 2] = 235; // B
      d[i + 3] = 88;  // Alpha (~34%)
    } else {
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  return { maskCanvas: off, contour };
}

export default function ProductPreviewCard({ onOpenStudio }) {
  const canvasRef = useRef(null);
  const animStateRef = useRef({
    origImg: null,
    maskCanvas: null,
    contour: { points: [], bbox: null },
    elapsed: 0,
    lastTime: 0,
  });
  const playingRef = useRef(true);

  const [preview, setPreview] = useState(null);
  const [samples, setSamples] = useState([]);
  const [sampleIndex, setSampleIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isPlaying, setIsPlaying] = useState(true);
  const [phaseLabel, setPhaseLabel] = useState("Scanning Slice");
  const [phaseProgress, setPhaseProgress] = useState(0);

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  // 1. Fetch available cardiac samples once
  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/samples?limit=6")
      .then((r) => (r.ok ? r.json() : { samples: [] }))
      .then((data) => {
        if (!cancelled) {
          const list = data.samples || [];
          setSamples(list);
          if (list.length === 0) setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Run real segmentation on the active sample slice
  useEffect(() => {
    if (samples.length === 0) return;
    let cancelled = false;
    const sample = samples[sampleIndex % samples.length];

    async function loadSlice() {
      setLoading(true);
      try {
        const form = new FormData();
        form.append("threshold", "0.5");
        form.append("overlay_alpha", "0.45");
        const res = await fetch(
          `/api/v1/samples/${encodeURIComponent(sample.name)}/segment`,
          { method: "POST", body: form }
        );
        if (!res.ok) throw new Error("Segment failed");
        const data = await res.json();
        if (!cancelled) {
          setPreview(data);
        }
      } catch {
        // Fallback handled in UI
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadSlice();
    return () => {
      cancelled = true;
    };
  }, [samples, sampleIndex]);

  // 3. Prepare offscreen images + contour path whenever preview updates, then run 60fps canvas animation
  useEffect(() => {
    if (!preview) return;
    let cancelled = false;
    let rafId = 0;

    const origImg = new Image();
    const maskImg = new Image();
    let loaded = 0;

    const onBothLoaded = () => {
      if (cancelled) return;
      const w = preview.width || 512;
      const h = preview.height || 512;

      const { maskCanvas, contour } = buildTintedMaskCanvas(maskImg, w, h);
      animStateRef.current = {
        origImg,
        maskCanvas,
        contour,
        elapsed: 0,
        lastTime: performance.now(),
      };

      const CYCLE_MS = 5600;
      let lastUiSync = 0;

      const render = (now) => {
        if (cancelled) return;
        rafId = requestAnimationFrame(render);

        const state = animStateRef.current;
        const dt = Math.min(50, now - state.lastTime);
        state.lastTime = now;

        if (playingRef.current) {
          state.elapsed = (state.elapsed + dt) % CYCLE_MS;
        }

        const t = state.elapsed / CYCLE_MS; // 0 .. 1
        const canvas = canvasRef.current;
        if (!canvas || !state.origImg || !state.maskCanvas) return;

        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);

        // Base layer: original cardiac slice
        ctx.drawImage(state.origImg, 0, 0, w, h);

        const { points, bbox } = state.contour;
        const scanTop = bbox ? Math.max(24, bbox.minY - 36) : 40;
        const scanBottom = bbox ? Math.min(h - 24, bbox.maxY + 36) : h - 40;

        // Animation timeline:
        // 0.00 -> 0.34 : Diagnostic scan sweep revealing the segmentation mask
        // 0.34 -> 0.72 : Model actively tracing/drawing the cardiac contour boundary
        // 0.72 -> 0.94 : Full ROI lock + bounding bracket inspection hold
        // 0.94 -> 1.00 : Clean fade out before next pass
        const fadeOut = t > 0.94 ? Math.max(0, 1 - (t - 0.94) / 0.06) : 1;

        let currentPhase = "Scanning Slice";

        // Phase 1: Progressive mask reveal clipped to scan line
        const scanProgress = Math.min(1, t / 0.34);
        const easedScan = 1 - Math.pow(1 - scanProgress, 2.2);
        const scanY = scanTop + (scanBottom - scanTop) * easedScan;

        ctx.save();
        ctx.globalAlpha = fadeOut;
        ctx.beginPath();
        ctx.rect(0, 0, w, scanProgress < 1 ? scanY : h);
        ctx.clip();
        ctx.drawImage(state.maskCanvas, 0, 0, w, h);
        ctx.restore();

        // Crisp diagnostic scan bar during Phase 1
        if (t < 0.34) {
          currentPhase = "Scanning Slice";
          const grad = ctx.createLinearGradient(0, scanY - 28, 0, scanY);
          grad.addColorStop(0, "rgba(37, 99, 235, 0)");
          grad.addColorStop(1, "rgba(37, 99, 235, 0.24)");
          ctx.fillStyle = grad;
          ctx.fillRect(0, scanY - 28, w, 28);

          ctx.beginPath();
          ctx.moveTo(0, scanY);
          ctx.lineTo(w, scanY);
          ctx.strokeStyle = "#3B82F6";
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        // Phase 2 & 3: Progressive live contour drawing by the model
        if (t >= 0.32 && points.length > 2) {
          const drawProgress = Math.min(1, (t - 0.32) / 0.40);
          const easedDraw =
            drawProgress < 0.5
              ? 2 * drawProgress * drawProgress
              : 1 - Math.pow(-2 * drawProgress + 2, 2) / 2;

          const count = Math.max(2, Math.floor(easedDraw * points.length));
          currentPhase = drawProgress < 1 ? "Tracing Cardiac Contour" : "Segmentation Locked";

          ctx.save();
          ctx.globalAlpha = fadeOut;

          // Crisp outer halo for contrast on dark/light tissue
          ctx.beginPath();
          ctx.moveTo(points[0][0], points[0][1]);
          for (let i = 1; i < count; i++) {
            ctx.lineTo(points[i][0], points[i][1]);
          }
          if (drawProgress >= 1) ctx.closePath();

          ctx.strokeStyle = "rgba(15, 23, 42, 0.65)";
          ctx.lineWidth = 4.5;
          ctx.lineJoin = "round";
          ctx.lineCap = "round";
          ctx.stroke();

          // Primary clinical teal contour line (#14B8A6 / #0D9488)
          ctx.strokeStyle = "#2DD4BF";
          ctx.lineWidth = 2.4;
          ctx.stroke();

          // Active drawing tip indicator while model is tracing the boundary
          if (drawProgress < 1) {
            const tip = points[count - 1];
            // Subtle crosshair ticks around active tip
            ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(tip[0] - 11, tip[1]);
            ctx.lineTo(tip[0] - 5, tip[1]);
            ctx.moveTo(tip[0] + 5, tip[1]);
            ctx.lineTo(tip[0] + 11, tip[1]);
            ctx.moveTo(tip[0], tip[1] - 11);
            ctx.lineTo(tip[0], tip[1] - 5);
            ctx.moveTo(tip[0], tip[1] + 5);
            ctx.lineTo(tip[0], tip[1] + 11);
            ctx.stroke();

            // Outer ring
            ctx.beginPath();
            ctx.arc(tip[0], tip[1], 5.5, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(37, 99, 235, 0.35)";
            ctx.fill();
            ctx.strokeStyle = "#FFFFFF";
            ctx.lineWidth = 1.6;
            ctx.stroke();

            // Center dot
            ctx.beginPath();
            ctx.arc(tip[0], tip[1], 2.2, 0, Math.PI * 2);
            ctx.fillStyle = "#2DD4BF";
            ctx.fill();
          }

          // Clean clinical ROI corner brackets when locked
          if (drawProgress >= 1 && bbox) {
            const pad = 12;
            const x1 = Math.max(8, bbox.minX - pad);
            const y1 = Math.max(8, bbox.minY - pad);
            const x2 = Math.min(w - 8, bbox.maxX + pad);
            const y2 = Math.min(h - 8, bbox.maxY + pad);
            const len = 14;

            ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            // Top-left
            ctx.moveTo(x1, y1 + len);
            ctx.lineTo(x1, y1);
            ctx.lineTo(x1 + len, y1);
            // Top-right
            ctx.moveTo(x2 - len, y1);
            ctx.lineTo(x2, y1);
            ctx.lineTo(x2, y1 + len);
            // Bottom-left
            ctx.moveTo(x1, y2 - len);
            ctx.lineTo(x1, y2);
            ctx.lineTo(x1 + len, y2);
            // Bottom-right
            ctx.moveTo(x2 - len, y2);
            ctx.lineTo(x2, y2);
            ctx.lineTo(x2, y2 - len);
            ctx.stroke();
          }

          ctx.restore();
        }

        // Throttle React HUD state updates (~10fps) while canvas runs at 60fps
        if (now - lastUiSync > 90) {
          lastUiSync = now;
          setPhaseLabel(currentPhase);
          setPhaseProgress(Math.min(100, Math.round(t * 100)));
        }
      };

      rafId = requestAnimationFrame(render);
    };

    const handleLoad = () => {
      loaded += 1;
      if (loaded === 2) onBothLoaded();
    };

    origImg.onload = handleLoad;
    maskImg.onload = handleLoad;
    origImg.src = preview.original_b64;
    maskImg.src = preview.mask_b64;

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [preview]);

  const handleReplay = () => {
    animStateRef.current.elapsed = 0;
    setIsPlaying(true);
  };

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-2xl shadow-[0_4px_20px_rgba(15,23,42,0.06)] overflow-hidden">
      {/* Window Chrome Header */}
      <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ScanLine className="h-4 w-4 text-[#2563EB] shrink-0" />
          <span className="text-xs font-semibold text-[#0F172A] truncate">
            {preview ? `Live Segmentation — ${preview.filename}` : "Cardiac Imaging Viewer"}
          </span>
        </div>
        <span className="font-mono-num text-[11px] text-[#64748B] shrink-0">
          512 × 512 px
        </span>
      </div>

      {/* Main Live Canvas Section */}
      <div className="p-4 space-y-3.5">
        {/* Live Phase Indicator + Playback Controls */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                isPlaying ? "bg-[#0D9488] animate-pulse" : "bg-[#94A3B8]"
              }`}
            />
            <span className="text-xs font-medium text-[#0F172A] truncate">
              {preview ? phaseLabel : "Initializing..."}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {samples.length > 1 && (
              <button
                type="button"
                onClick={() => setSampleIndex((i) => (i + 1) % samples.length)}
                className="px-2 py-1 rounded-md border border-[#E2E8F0] bg-white text-[11px] font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition cursor-pointer"
                title="Preview next cardiac slice"
              >
                Next Slice
              </button>
            )}
            <button
              type="button"
              onClick={handleReplay}
              disabled={!preview}
              title="Replay segmentation trace"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition cursor-pointer disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              disabled={!preview}
              title={isPlaying ? "Pause live trace" : "Play live trace"}
              className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition cursor-pointer disabled:opacity-40"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Live Animated Canvas Viewport */}
        <div className="relative aspect-[16/11] w-full rounded-xl overflow-hidden bg-[#0F172A] border border-[#E2E8F0] flex items-center justify-center">
          {loading && !preview ? (
            <div className="text-xs text-slate-400 flex items-center gap-2">
              <Activity className="h-4 w-4 animate-pulse text-[#2563EB]" />
              Loading live cardiac preview...
            </div>
          ) : preview ? (
            <>
              <canvas
                ref={canvasRef}
                width={preview.width || 512}
                height={preview.height || 512}
                className="h-full w-full object-contain"
              />
              {/* Clean clinical HUD tags */}
              <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] font-mono-num text-slate-200 border border-white/10">
                AXIAL · LIVE ROI TRACE
              </div>
              <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] font-mono-num text-slate-200 border border-white/10">
                512 × 512
              </div>
              <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-2 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] text-slate-200 border border-white/10">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-[#2563EB]" />
                  Mask
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-[#2DD4BF]" />
                  Contour
                </span>
              </div>
              <div className="pointer-events-none absolute bottom-2.5 right-2.5 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] font-mono-num text-slate-200 border border-white/10">
                THR {preview.threshold.toFixed(2)}
              </div>

              {/* Thin 2px clinical progress bar along bottom edge */}
              <div className="pointer-events-none absolute bottom-0 inset-x-0 h-[2px] bg-white/10">
                <div
                  className="h-full bg-[#2563EB] transition-[width] duration-100 ease-linear"
                  style={{ width: `${phaseProgress}%` }}
                />
              </div>
            </>
          ) : (
            <div className="p-6 text-center space-y-2">
              <Layers className="h-8 w-8 text-slate-500 mx-auto" />
              <p className="text-xs text-slate-300 font-medium">
                Start FastAPI server to inspect live cardiac segmentation
              </p>
              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA] hover:underline cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                Open Segmentation Studio
              </button>
            </div>
          )}
        </div>

        {/* Real Output Summary Strip */}
        <div className="grid grid-cols-3 gap-2.5 pt-1">
          <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
              Segmented Area
            </div>
            <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#0F172A]">
              {preview ? `${preview.metrics.heart_area_percent}%` : "—"}
            </div>
          </div>
          <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
              Confidence
            </div>
            <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#0D9488]">
              {preview ? `${(preview.metrics.mean_confidence * 100).toFixed(1)}%` : "—"}
            </div>
          </div>
          <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
              Inference Time
            </div>
            <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#2563EB]">
              {preview ? `${preview.metrics.inference_time_ms} ms` : "—"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
