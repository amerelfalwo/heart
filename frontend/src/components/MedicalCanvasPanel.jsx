import React, { useEffect, useRef, useState } from "react";

/**
 * Helper to load a data URL / image URL into an HTMLImageElement.
 */
function loadImage(src) {
  return new Promise((resolve, reject) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Extracts raw binary boolean masks and computes:
 * - edge (contour) pixels for pred and gt
 * - pixel-level TP / FP / FN counts
 * Runs once per inference result so interactive opacity, layer toggles, and W/L stay 60fps.
 */
export async function buildClinicalLayers(result) {
  if (!result) return null;
  const w = result.width || 512;
  const h = result.height || 512;

  const [origImg, maskImg, gtImg, heatmapImg] = await Promise.all([
    loadImage(result.original_b64),
    loadImage(result.mask_b64),
    loadImage(result.gt_mask_b64),
    loadImage(result.heatmap_b64),
  ]);

  const extractBinary = (img) => {
    if (!img) return null;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      bin[i] = data[i * 4] > 127 ? 1 : 0;
    }
    return bin;
  };

  const predBin = extractBinary(maskImg);
  const gtBin = extractBinary(gtImg);

  // Build reusable offscreen RGBA canvases for instant compositing
  const makeRgbaCanvas = (filler) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    const imgData = ctx.createImageData(w, h);
    filler(imgData.data);
    ctx.putImageData(imgData, 0, 0);
    return c;
  };

  const isEdge = (bin, idx) => {
    if (!bin[idx]) return false;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return true;
    return (
      !bin[idx - 1] ||
      !bin[idx + 1] ||
      !bin[idx - w] ||
      !bin[idx + w]
    );
  };

  // 1. Predicted Mask Fill canvas (#2563EB full opacity — modulated via globalAlpha at draw time!)
  const predFillCanvas = predBin
    ? makeRgbaCanvas((d) => {
        for (let i = 0; i < w * h; i++) {
          if (predBin[i]) {
            const p = i * 4;
            d[p] = 37;
            d[p + 1] = 99;
            d[p + 2] = 235;
            d[p + 3] = 255;
          }
        }
      })
    : null;

  // 2. Predicted Contour canvas (2px thick teal #2DD4BF border for crisp visibility)
  const predContourCanvas = predBin
    ? makeRgbaCanvas((d) => {
        for (let i = 0; i < w * h; i++) {
          if (isEdge(predBin, i)) {
            const x = i % w;
            const y = (i - x) / w;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx;
                const ny = y + dy;
                if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
                  const p = (ny * w + nx) * 4;
                  d[p] = 45;
                  d[p + 1] = 212;
                  d[p + 2] = 191;
                  d[p + 3] = 255;
                }
              }
            }
          }
        }
      })
    : null;

  // 3. GT Contour canvas (crisp green #22C55E outline)
  const gtContourCanvas = gtBin
    ? makeRgbaCanvas((d) => {
        for (let i = 0; i < w * h; i++) {
          if (isEdge(gtBin, i)) {
            const p = i * 4;
            d[p] = 34;
            d[p + 1] = 197;
            d[p + 2] = 94;
            d[p + 3] = 255;
          }
        }
      })
    : null;

  // 4. Error Diff Map (TP = Green #16A34A, FP = Red #DC2626, FN = Amber #D97706)
  let diffCanvas = null;
  let diffStats = null;

  if (predBin && gtBin) {
    let tp = 0;
    let fp = 0;
    let fn = 0;

    diffCanvas = makeRgbaCanvas((d) => {
      for (let i = 0; i < w * h; i++) {
        const pr = predBin[i];
        const gt = gtBin[i];
        const p = i * 4;
        if (pr && gt) {
          tp++;
          d[p] = 22;      // #16A34A True Positive
          d[p + 1] = 163;
          d[p + 2] = 74;
          d[p + 3] = 255;
        } else if (pr && !gt) {
          fp++;
          d[p] = 220;     // #DC2626 False Positive
          d[p + 1] = 38;
          d[p + 2] = 38;
          d[p + 3] = 255;
        } else if (!pr && gt) {
          fn++;
          d[p] = 217;     // #D97706 False Negative
          d[p + 1] = 119;
          d[p + 2] = 6;
          d[p + 3] = 255;
        }
      }
    });

    diffStats = { tp, fp, fn };
  }

  return {
    width: w,
    height: h,
    origImg,
    maskImg,
    gtImg,
    heatmapImg,
    predFillCanvas,
    predContourCanvas,
    gtContourCanvas,
    diffCanvas,
    diffStats,
  };
}

/**
 * Draws the requested clinical panel onto a target 2D canvas context.
 */
export function drawClinicalPanel(ctx, layers, options) {
  const {
    kind, // 'original' | 'mask' | 'overlay' | 'diff' | 'gt' | 'heatmap'
    overlayAlpha = 0.45,
    showMaskFill = true,
    showContour = true,
    showGtOutline = false,
    brightness = 100, // percentage (50..150)
    contrast = 100,   // percentage (50..200)
    crosshair = null, // { x, y } in image pixels (0..w, 0..h)
    showCrosshair = true,
  } = options;

  const { width: w, height: h } = layers;
  ctx.clearRect(0, 0, w, h);

  const drawBaseWithWL = (img) => {
    if (!img) return;
    ctx.save();
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
    ctx.drawImage(img, 0, 0, w, h);
    ctx.restore();
  };

  if (kind === "original") {
    drawBaseWithWL(layers.origImg);
  } else if (kind === "mask") {
    if (layers.maskImg) ctx.drawImage(layers.maskImg, 0, 0, w, h);
  } else if (kind === "gt") {
    if (layers.gtImg) ctx.drawImage(layers.gtImg, 0, 0, w, h);
  } else if (kind === "heatmap") {
    if (layers.heatmapImg) {
      drawBaseWithWL(layers.heatmapImg);
    }
  } else if (kind === "overlay") {
    drawBaseWithWL(layers.origImg);
    if (showMaskFill && layers.predFillCanvas) {
      ctx.save();
      ctx.globalAlpha = overlayAlpha;
      ctx.drawImage(layers.predFillCanvas, 0, 0, w, h);
      ctx.restore();
    }
    if (showContour && layers.predContourCanvas) {
      ctx.drawImage(layers.predContourCanvas, 0, 0, w, h);
    }
    if (showGtOutline && layers.gtContourCanvas) {
      ctx.drawImage(layers.gtContourCanvas, 0, 0, w, h);
    }
  } else if (kind === "diff") {
    drawBaseWithWL(layers.origImg);
    if (layers.diffCanvas) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.25, Math.min(0.85, overlayAlpha + 0.1));
      ctx.drawImage(layers.diffCanvas, 0, 0, w, h);
      ctx.restore();
    }
  }

  // Synced anatomical crosshair
  if (showCrosshair && crosshair) {
    const { x, y } = crosshair;
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.75)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

export default function MedicalCanvasPanel({
  title,
  tag,
  headerRight,
  footerLegend,
  layers,
  kind,
  overlayAlpha,
  showMaskFill,
  showContour,
  showGtOutline,
  brightness,
  contrast,
  zoom,
  pan,
  crosshair,
  showCrosshair,
  onZoomChange,
  onPanChange,
  onCrosshairChange,
}) {
  const canvasRef = useRef(null);
  const viewportRef = useRef(null);
  const [isPanning, setIsPanning] = useState(false);
  const dragStartRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0 });

  // Redraw canvas instantaneously on any display parameter / crosshair change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layers) return;
    const ctx = canvas.getContext("2d");
    drawClinicalPanel(ctx, layers, {
      kind,
      overlayAlpha,
      showMaskFill,
      showContour,
      showGtOutline,
      brightness,
      contrast,
      crosshair,
      showCrosshair,
    });
  }, [
    layers,
    kind,
    overlayAlpha,
    showMaskFill,
    showContour,
    showGtOutline,
    brightness,
    contrast,
    crosshair,
    showCrosshair,
  ]);

  // Attach non-passive wheel listener for smooth zoom without scrolling the page
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !onZoomChange) return;
    const handleWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.2 : -0.2;
      onZoomChange(delta);
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [onZoomChange]);

  const computeImageCoords = (clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas || !layers) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = Math.round(((clientX - rect.left) / rect.width) * layers.width);
    const y = Math.round(((clientY - rect.top) / rect.height) * layers.height);
    if (x < 0 || y < 0 || x >= layers.width || y >= layers.height) return null;
    return { x, y };
  };

  const handlePointerDown = (e) => {
    if (zoom <= 1) return;
    setIsPanning(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (isPanning && onPanChange) {
      const dx = e.clientX - dragStartRef.current.clientX;
      const dy = e.clientY - dragStartRef.current.clientY;
      onPanChange({
        x: dragStartRef.current.panX + dx,
        y: dragStartRef.current.panY + dy,
      });
      return;
    }
    if (onCrosshairChange) {
      onCrosshairChange(computeImageCoords(e.clientX, e.clientY));
    }
  };

  const handlePointerUp = (e) => {
    if (isPanning) {
      setIsPanning(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handlePointerLeave = () => {
    setIsPanning(false);
    if (onCrosshairChange) onCrosshairChange(null);
  };

  return (
    <div className="rounded-xl overflow-hidden border border-[#E2E8F0] bg-[#0F172A] flex flex-col">
      <div className="px-3 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#0F172A] truncate">{title}</span>
        {headerRight ? (
          headerRight
        ) : (
          <span className="font-mono-num text-[10px] font-medium text-[#64748B] shrink-0">
            {tag}
          </span>
        )}
      </div>

      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        className={`relative aspect-square w-full overflow-hidden flex items-center justify-center bg-[#0F172A] select-none ${
          zoom > 1 ? (isPanning ? "cursor-grabbing" : "cursor-grab") : "cursor-crosshair"
        }`}
      >
        {layers && (
          <canvas
            ref={canvasRef}
            width={layers.width}
            height={layers.height}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "center center",
            }}
            className="h-full w-full object-contain will-change-transform"
          />
        )}

        {footerLegend && (
          <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex justify-center">
            {footerLegend}
          </div>
        )}
      </div>
    </div>
  );
}

