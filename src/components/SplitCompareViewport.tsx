import { useCallback, useEffect, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import type { ReliefResult } from '../types/relief';

export interface SplitCompareViewportProps {
  result: ReliefResult | null;
}

export function SplitCompareViewport({ result }: SplitCompareViewportProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const heightCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [splitPct, setSplitPct] = useState<number>(50);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // Track available stage area to compute exact aspect-matched frame dimensions
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const updateSize = () => {
      const rect = stage.getBoundingClientRect();
      setStageSize({ w: rect.width, h: rect.height });
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Draw Original Photo (left) and Grayscale Height Map (right)
  useEffect(() => {
    if (!result) return;
    const { width, height, sourceRgba, heightNormalized } = result;

    const origCanvas = originalCanvasRef.current;
    if (origCanvas) {
      if (origCanvas.width !== width || origCanvas.height !== height) {
        origCanvas.width = width;
        origCanvas.height = height;
      }
      const ctx = origCanvas.getContext('2d');
      if (ctx) {
        const imgData = ctx.createImageData(width, height);
        imgData.data.set(sourceRgba);
        ctx.putImageData(imgData, 0, 0);
      }
    }

    const heightCanvas = heightCanvasRef.current;
    if (heightCanvas) {
      if (heightCanvas.width !== width || heightCanvas.height !== height) {
        heightCanvas.width = width;
        heightCanvas.height = height;
      }
      const ctx = heightCanvas.getContext('2d');
      if (ctx) {
        const imgData = ctx.createImageData(width, height);
        const out = imgData.data;
        const total = width * height;
        for (let i = 0; i < total; i++) {
          const v = Math.round(Math.max(0, Math.min(1, heightNormalized[i])) * 255);
          const o = i * 4;
          out[o] = v;
          out[o + 1] = v;
          out[o + 2] = v;
          out[o + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
      }
    }
  }, [result]);

  const frameRef = useRef<HTMLDivElement | null>(null);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(0, Math.min(100, pct)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      setIsDragging(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 5 : 2;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPct((p) => Math.max(0, p - step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPct((p) => Math.min(100, p + step));
    }
  };

  if (!result) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0d1117] text-slate-400">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-6 py-5 text-center">
          <p className="text-sm font-medium text-slate-200">No Comparison Available</p>
          <p className="mt-1 text-xs text-slate-400">
            Load an image to compare the original photo against its height map.
          </p>
        </div>
      </div>
    );
  }

  // Fit image frame cleanly inside padded stage
  const availW = Math.max(120, stageSize.w - 32);
  const availH = Math.max(120, stageSize.h - 32);
  const scale = Math.min(availW / result.width, availH / result.height);
  const frameW = stageSize.w > 0 ? Math.max(80, Math.floor(result.width * scale)) : undefined;
  const frameH = stageSize.h > 0 ? Math.max(80, Math.floor(result.height * scale)) : undefined;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#0d1117]">
      {/* Subtle top info bar */}
      <div className="flex items-center justify-between border-b border-slate-800/90 bg-slate-950/75 px-3 py-2 text-xs text-slate-300 backdrop-blur-md">
        <span>Drag the curtain handle to compare source luminance & relief elevation</span>
        <span className="font-mono-num text-cyan-300">{Math.round(splitPct)}% Split</span>
      </div>

      {/* Stage */}
      <div
        ref={stageRef}
        className="relative flex min-h-0 flex-1 items-center justify-center p-4"
      >
        <div
          ref={frameRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative cursor-ew-resize select-none overflow-hidden rounded-lg border border-slate-700/90 bg-black shadow-[0_14px_44px_rgba(0,0,0,0.7)] touch-none"
          style={{
            width: frameW ? `${frameW}px` : '100%',
            height: frameH ? `${frameH}px` : '100%',
            aspectRatio: `${result.width} / ${result.height}`,
          }}
        >
          {/* Left layer: Original Photo */}
          <canvas
            ref={originalCanvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full object-fill"
          />

          {/* Right layer: Grayscale Height Map clipped from splitPct..100% */}
          <canvas
            ref={heightCanvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full object-fill"
            style={{
              clipPath: `inset(0 0 0 ${splitPct}%)`,
            }}
          />

          {/* Corner badges */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-md border border-slate-700/80 bg-slate-950/85 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-md">
            Original Photo
          </div>
          <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-md border border-cyan-500/40 bg-slate-950/85 px-2.5 py-1 text-[11px] font-medium text-cyan-200 backdrop-blur-md font-mono-num">
            Height Map (0–{result.stats.effectiveMaxHeightMm.toFixed(2)} mm)
          </div>

          {/* Vertical divider line & draggable handle */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Split comparison curtain"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(splitPct)}
            onKeyDown={handleKeyDown}
            className="absolute top-0 bottom-0 z-10 -translate-x-1/2 focus:outline-none"
            style={{ left: `${splitPct}%` }}
          >
            <div className="mx-auto h-full w-0.5 bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.85)]" />
            <div
              className={`absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 shadow-lg transition-transform ${
                isDragging
                  ? 'scale-110 border-cyan-300 bg-cyan-500 text-slate-950'
                  : 'border-cyan-400 bg-slate-950/95 text-cyan-300 hover:scale-105'
              }`}
            >
              <MoveHorizontal className="h-4 w-4" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
