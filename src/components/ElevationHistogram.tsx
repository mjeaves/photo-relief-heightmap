import { BarChart3 } from 'lucide-react';
import type { ReliefResult } from '../types/relief';

export interface ElevationHistogramProps {
  result: ReliefResult | null;
}

const BIN_COUNT = 32;

export function ElevationHistogram({ result }: ElevationHistogramProps) {
  const bins: number[] =
    result && result.histogram.length === BIN_COUNT
      ? result.histogram
      : result && result.histogram.length > 0
        ? result.histogram.slice(0, BIN_COUNT)
        : Array.from({ length: BIN_COUNT }, () => 0);

  const maxBinValue = Math.max(1e-6, ...bins);
  const stats = result?.stats;
  const maxCap = stats?.effectiveMaxHeightMm ?? 2.0;

  const meanRatio =
    stats && maxCap > 0 ? Math.max(0, Math.min(1, stats.meanMm / maxCap)) : null;

  const svgWidth = 256;
  const svgHeight = 68;
  const padTop = 6;
  const padBottom = 4;
  const plotHeight = svgHeight - padTop - padBottom;
  const slotWidth = svgWidth / Math.max(1, bins.length);
  const barWidth = Math.max(2, slotWidth - 1.5);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/65 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
          <BarChart3 className="h-3.5 w-3.5 text-cyan-400" />
          <span>Elevation Histogram</span>
        </div>
        <span className="rounded border border-slate-700/80 bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-slate-300 font-mono-num">
          Max Cap {maxCap.toFixed(2)} mm
        </span>
      </div>

      {/* Compact SVG 32-bin chart */}
      <div className="relative rounded-lg border border-slate-800/80 bg-[#0d1117] px-1.5 pt-1.5 pb-1">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-16 w-full overflow-visible"
          role="img"
          aria-label="32-bin elevation histogram"
        >
          {/* Reference horizontal guide */}
          <line
            x1={0}
            y1={padTop + plotHeight * 0.5}
            x2={svgWidth}
            y2={padTop + plotHeight * 0.5}
            stroke="#1e293b"
            strokeDasharray="2 3"
            strokeWidth={1}
          />
          {/* Baseline */}
          <line
            x1={0}
            y1={svgHeight - padBottom}
            x2={svgWidth}
            y2={svgHeight - padBottom}
            stroke="#334155"
            strokeWidth={1}
          />

          {/* 32 elevation bins */}
          {bins.map((count, i) => {
            const norm = result ? count / maxBinValue : 0;
            const h = result ? Math.max(count > 0 ? 2 : 0, norm * plotHeight) : 4;
            const x = i * slotWidth + (slotWidth - barWidth) / 2;
            const y = svgHeight - padBottom - h;
            const binStartMm = ((i / bins.length) * maxCap).toFixed(2);
            const binEndMm = (((i + 1) / bins.length) * maxCap).toFixed(2);
            const t = i / Math.max(1, bins.length - 1);
            const fill = !result
              ? '#1e293b'
              : t > 0.8
                ? '#67e8f9'
                : t > 0.4
                  ? '#22d3ee'
                  : '#0891b2';

            return (
              <rect
                key={i}
                x={x}
                y={y}
                width={barWidth}
                height={h}
                rx={1}
                fill={fill}
                opacity={result ? 0.9 : 0.45}
              >
                {result && (
                  <title>{`${binStartMm}–${binEndMm} mm`}</title>
                )}
              </rect>
            );
          })}

          {/* Mean indicator line */}
          {meanRatio !== null && (
            <line
              x1={meanRatio * svgWidth}
              y1={2}
              x2={meanRatio * svgWidth}
              y2={svgHeight - padBottom}
              stroke="#fbbf24"
              strokeWidth={1.25}
              strokeDasharray="2 2"
            />
          )}

          {/* Max Cap right-edge reference line */}
          <line
            x1={svgWidth - 1}
            y1={2}
            x2={svgWidth - 1}
            y2={svgHeight - padBottom}
            stroke="#94a3b8"
            strokeWidth={1.25}
            strokeDasharray="3 2"
          />
        </svg>
      </div>

      {/* Min / Mean / Peak readout */}
      <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-md bg-slate-950/70 px-1.5 py-1">
          <div className="text-[10px] uppercase tracking-wide text-slate-500">Min</div>
          <div className="text-xs font-medium text-slate-200 font-mono-num">
            {stats ? `${stats.minMm.toFixed(2)} mm` : '—'}
          </div>
        </div>
        <div className="rounded-md bg-slate-950/70 px-1.5 py-1">
          <div className="text-[10px] uppercase tracking-wide text-amber-400/80">Mean</div>
          <div className="text-xs font-medium text-amber-300 font-mono-num">
            {stats ? `${stats.meanMm.toFixed(2)} mm` : '—'}
          </div>
        </div>
        <div className="rounded-md bg-slate-950/70 px-1.5 py-1">
          <div className="text-[10px] uppercase tracking-wide text-cyan-400/80">Peak</div>
          <div className="text-xs font-medium text-cyan-300 font-mono-num">
            {stats ? `${stats.peakMm.toFixed(2)} mm` : '—'}
          </div>
        </div>
      </div>
    </div>
  );
}
