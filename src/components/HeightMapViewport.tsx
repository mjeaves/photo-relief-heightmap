import { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Mountain, Eye } from 'lucide-react';
import type { PaletteMode, ReliefResult } from '../types/relief';

export interface HeightMapViewportProps {
  result: ReliefResult | null;
  palette: PaletteMode;
  onPaletteChange: (p: PaletteMode) => void;
}

interface ProbeState {
  px: number;
  py: number;
  clientRelX: number;
  clientRelY: number;
  zMm: number;
  pct: number;
  value16Bit: number;
}

interface ColorStop {
  t: number;
  rgb: readonly [number, number, number];
}

const TERRAIN_STOPS: readonly ColorStop[] = [
  { t: 0.0, rgb: [18, 42, 74] },
  { t: 0.22, rgb: [24, 108, 118] },
  { t: 0.45, rgb: [84, 152, 82] },
  { t: 0.68, rgb: [206, 174, 96] },
  { t: 0.85, rgb: [178, 102, 72] },
  { t: 1.0, rgb: [242, 246, 250] },
];

/**
 * Samples the hypsometric terrain color ramp at normalized height t in [0, 1].
 */
export function sampleTerrainRgb(t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < TERRAIN_STOPS.length - 1; i++) {
    const a = TERRAIN_STOPS[i];
    const b = TERRAIN_STOPS[i + 1];
    if (clamped <= b.t) {
      const span = b.t - a.t || 1;
      const f = (clamped - a.t) / span;
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * f),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * f),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * f),
      ];
    }
  }
  const last = TERRAIN_STOPS[TERRAIN_STOPS.length - 1].rgb;
  return [last[0], last[1], last[2]];
}

const PALETTE_OPTIONS: ReadonlyArray<{
  id: PaletteMode;
  label: string;
  shortDesc: string;
  icon: typeof Eye;
}> = [
  { id: 'grayscale', label: 'Grayscale', shortDesc: 'Pure Export View', icon: Eye },
  { id: 'terrain', label: 'Terrain', shortDesc: 'Hypsometric', icon: Mountain },
  { id: 'contours', label: 'Contours', shortDesc: '10% Isolines', icon: Layers },
];

export function HeightMapViewport({
  result,
  palette,
  onPaletteChange,
}: HeightMapViewportProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [probe, setProbe] = useState<ProbeState | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !result) return;

    const { width, height, heightNormalized } = result;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imageData = ctx.createImageData(width, height);
    const out = imageData.data;

    if (palette === 'grayscale') {
      for (let i = 0; i < width * height; i++) {
        const v = Math.round(Math.max(0, Math.min(1, heightNormalized[i])) * 255);
        const o = i * 4;
        out[o] = v;
        out[o + 1] = v;
        out[o + 2] = v;
        out[o + 3] = 255;
      }
    } else if (palette === 'terrain') {
      for (let i = 0; i < width * height; i++) {
        const [r, g, b] = sampleTerrainRgb(heightNormalized[i]);
        const o = i * 4;
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = 255;
      }
    } else {
      // 'contours': grayscale base with crisp isoline boundaries every 10% (0.1 step)
      const LEVELS = 10;
      for (let y = 0; y < height; y++) {
        const rowOffset = y * width;
        for (let x = 0; x < width; x++) {
          const i = rowOffset + x;
          const t = Math.max(0, Math.min(1, heightNormalized[i]));
          const bin = Math.min(LEVELS - 1, Math.floor(t * LEVELS));

          let isContour = false;
          if (x + 1 < width) {
            const tR = Math.max(0, Math.min(1, heightNormalized[i + 1]));
            const binR = Math.min(LEVELS - 1, Math.floor(tR * LEVELS));
            if (binR !== bin) isContour = true;
          }
          if (!isContour && y + 1 < height) {
            const tD = Math.max(0, Math.min(1, heightNormalized[i + width]));
            const binD = Math.min(LEVELS - 1, Math.floor(tD * LEVELS));
            if (binD !== bin) isContour = true;
          }

          const o = i * 4;
          if (isContour) {
            const isMajor = Math.round(t * LEVELS) % 2 === 0;
            // Crisp cyan isolines (brighter at major 20% intervals)
            out[o] = isMajor ? 56 : 34;
            out[o + 1] = isMajor ? 236 : 196;
            out[o + 2] = isMajor ? 255 : 224;
            out[o + 3] = 255;
          } else {
            const v = Math.round(t * 220);
            out[o] = v;
            out[o + 1] = v;
            out[o + 2] = v;
            out[o + 3] = 255;
          }
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);
  }, [result, palette]);

  const scaleBarGradient = useMemo(() => {
    if (palette === 'terrain') {
      const stops = [...TERRAIN_STOPS]
        .reverse()
        .map((s) => {
          const pct = Math.round((1 - s.t) * 100);
          return `rgb(${s.rgb[0]}, ${s.rgb[1]}, ${s.rgb[2]}) ${pct}%`;
        })
        .join(', ');
      return `linear-gradient(to bottom, ${stops})`;
    }
    return 'linear-gradient(to bottom, #ffffff 0%, #000000 100%)';
  }, [palette]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || !result) return;

    const canvasRect = canvas.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    if (canvasRect.width <= 0 || canvasRect.height <= 0) return;

    const normX = (e.clientX - canvasRect.left) / canvasRect.width;
    const normY = (e.clientY - canvasRect.top) / canvasRect.height;

    const px = Math.max(0, Math.min(result.width - 1, Math.floor(normX * result.width)));
    const py = Math.max(0, Math.min(result.height - 1, Math.floor(normY * result.height)));
    const idx = py * result.width + px;

    const t = Math.max(0, Math.min(1, result.heightNormalized[idx]));
    const zMm = result.heightMm[idx];

    setProbe({
      px,
      py,
      clientRelX: e.clientX - stageRect.left,
      clientRelY: e.clientY - stageRect.top,
      zMm,
      pct: Math.round(t * 100),
      value16Bit: Math.round(t * 65535),
    });
  };

  const handleMouseLeave = () => {
    setProbe(null);
  };

  if (!result) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0d1117] text-slate-400">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-6 py-5 text-center">
          <p className="text-sm font-medium text-slate-200">No Height Map Loaded</p>
          <p className="mt-1 text-xs text-slate-400">
            Upload a photo or load a sample relief to inspect the height map.
          </p>
        </div>
      </div>
    );
  }

  const maxMm = result.stats.effectiveMaxHeightMm;
  const contourStepMm = maxMm / 10;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#0d1117]">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-950/75 px-3 py-2 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Display Palette
          </span>
          <div
            className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5"
            role="group"
            aria-label="Height map display palette"
          >
            {PALETTE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = palette === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onPaletteChange(opt.id)}
                  title={opt.shortDesc}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                      : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{opt.label}</span>
                  {opt.id === 'grayscale' && (
                    <span className="hidden text-[10px] text-slate-400 sm:inline">
                      — Pure Export View
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          Preview display only — PNG export is always pure grayscale
          {palette === 'contours' && (
            <span className="ml-2 text-cyan-400/90 font-mono-num">
              (Isoline step: {contourStepMm.toFixed(2)} mm)
            </span>
          )}
        </p>
      </div>

      {/* Main viewport + right elevation scale bar */}
      <div className="relative flex min-h-0 flex-1 items-center gap-3 p-4">
        {/* Centered canvas stage */}
        <div
          ref={stageRef}
          className="relative flex h-full min-w-0 flex-1 items-center justify-center overflow-hidden"
        >
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            className="max-h-full max-w-full cursor-crosshair rounded border border-slate-700/90 bg-black shadow-[0_12px_40px_rgba(0,0,0,0.65)]"
            style={{
              aspectRatio: `${result.width} / ${result.height}`,
              imageRendering: 'auto',
            }}
          />

          {/* Interactive crosshair */}
          {probe && (
            <div
              className="pointer-events-none absolute inset-0 overflow-hidden"
              aria-hidden="true"
            >
              <div
                className="absolute top-0 bottom-0 w-px bg-cyan-400/45"
                style={{ left: `${probe.clientRelX}px` }}
              />
              <div
                className="absolute left-0 right-0 h-px bg-cyan-400/45"
                style={{ top: `${probe.clientRelY}px` }}
              />
              <div
                className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-300 bg-cyan-400/25 shadow"
                style={{ left: `${probe.clientRelX}px`, top: `${probe.clientRelY}px` }}
              />
            </div>
          )}

          {/* Floating probe readout pill */}
          <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg border border-slate-700/80 bg-slate-950/90 px-3 py-1.5 text-xs text-slate-200 shadow-lg backdrop-blur-md">
            {probe ? (
              <span className="font-mono-num">
                <span className="text-slate-400">
                  {probe.px}, {probe.py} px
                </span>
                <span className="mx-1.5 text-slate-600">·</span>
                <span className="text-cyan-300 font-medium">
                  Z: {probe.zMm.toFixed(2)} mm
                </span>{' '}
                <span className="text-slate-300">({probe.pct}%)</span>
                <span className="mx-1.5 text-slate-600">·</span>
                <span className="text-slate-300">16-bit: {probe.value16Bit}</span>
              </span>
            ) : (
              <span className="text-slate-400 font-mono-num">
                {result.width} × {result.height} px · Hover canvas to probe elevation
              </span>
            )}
          </div>
        </div>

        {/* Elevation Scale Bar on the right */}
        <aside
          className="flex h-[min(340px,82%)] shrink-0 items-stretch gap-2 rounded-xl border border-slate-800/90 bg-slate-950/80 px-2.5 py-3 backdrop-blur-md"
          aria-label="Elevation scale bar"
        >
          <div className="relative w-3.5 overflow-hidden rounded-sm border border-slate-700">
            <div className="h-full w-full" style={{ background: scaleBarGradient }} />
            {palette === 'contours' && (
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between py-[9%]">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <div key={idx} className="h-px w-full bg-cyan-300/80" />
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col justify-between text-[11px] font-mono-num text-slate-300">
            <div>
              <div className="font-semibold text-cyan-300">{maxMm.toFixed(2)} mm</div>
              <div className="text-[10px] text-slate-500">100%</div>
            </div>
            <div className="text-slate-400">{(maxMm * 0.5).toFixed(2)} mm</div>
            <div>
              <div className="font-semibold text-slate-200">0.00 mm</div>
              <div className="text-[10px] text-slate-500">0%</div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
