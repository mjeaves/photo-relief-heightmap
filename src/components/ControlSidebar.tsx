import { useEffect, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Cpu,
  Download,
  Info,
  Loader2,
  RotateCcw,
  Ruler,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_MAX_HEIGHT_MM,
  MIN_HEIGHT_MM,
  OVERRIDE_MAX_HEIGHT_MM,
  createDefaultReliefParams,
  getEffectiveMaxHeightMm,
  type DepthMode,
  type ExportBitDepth,
  type ExportResolution,
  type NeuralDepthStatus,
  type ReliefParams,
  type ReliefResult,
  type SourceImageData,
} from '../types/relief';
import { buildHeightmapFilename } from '../utils/pngExport';
import { ElevationHistogram } from './ElevationHistogram';

export interface ControlSidebarProps {
  params: ReliefParams;
  onParamsChange: (next: ReliefParams) => void;
  source: SourceImageData | null;
  result: ReliefResult | null;
  bitDepth: ExportBitDepth;
  onBitDepthChange: (depth: ExportBitDepth) => void;
  exportResolution: ExportResolution;
  onExportResolutionChange: (res: ExportResolution) => void;
  onDownloadPng: () => void;
  isExporting: boolean;
  neuralStatus: NeuralDepthStatus;
  neuralProgress: number;
  neuralMessage: string | null;
}

const DEPTH_MODES: ReadonlyArray<{
  id: DepthMode;
  label: string;
  hint: string;
}> = [
  {
    id: 'ai-depth',
    label: 'AI 3D Depth',
    hint: 'True 3D distance — closest features highest',
  },
  {
    id: 'sculptural',
    label: 'Sculptural',
    hint: 'Brightness-based (sinks dark areas)',
  },
  {
    id: 'luminance',
    label: 'Luminance',
    hint: 'Direct grayscale brightness',
  },
];

const EXPORT_RESOLUTIONS: ReadonlyArray<{
  id: ExportResolution;
  label: string;
}> = [
  { id: 'source', label: 'Match Source' },
  { id: 1024, label: '1024 px' },
  { id: 2048, label: '2048 px' },
];

function computeExportDimensions(
  source: SourceImageData | null,
  resolution: ExportResolution
): { width: number; height: number } | null {
  if (!source) return null;
  if (resolution === 'source') {
    return { width: source.width, height: source.height };
  }
  const longEdge = resolution;
  if (source.width >= source.height) {
    return {
      width: longEdge,
      height: Math.max(1, Math.round(longEdge * (source.height / source.width))),
    };
  }
  return {
    width: Math.max(1, Math.round(longEdge * (source.width / source.height))),
    height: longEdge,
  };
}

export function ControlSidebar({
  params,
  onParamsChange,
  source,
  result,
  bitDepth,
  onBitDepthChange,
  exportResolution,
  onExportResolutionChange,
  onDownloadPng,
  isExporting,
  neuralStatus,
  neuralProgress,
  neuralMessage,
}: ControlSidebarProps) {
  const heightCeiling = params.allowHeightOverride
    ? OVERRIDE_MAX_HEIGHT_MM
    : DEFAULT_MAX_HEIGHT_MM;
  const effectiveMax = getEffectiveMaxHeightMm(params);
  const maxBaseFloor = Math.max(0, Number((effectiveMax - 0.1).toFixed(2)));

  const [heightInput, setHeightInput] = useState<string>(
    effectiveMax.toFixed(1)
  );
  const [widthInput, setWidthInput] = useState<string>(
    String(params.physicalWidthMm)
  );

  useEffect(() => {
    setHeightInput(effectiveMax.toFixed(1));
  }, [effectiveMax]);

  useEffect(() => {
    setWidthInput(String(params.physicalWidthMm));
  }, [params.physicalWidthMm]);

  const updateMaxHeight = (nextHeight: number) => {
    const clampedHeight = Math.max(
      MIN_HEIGHT_MM,
      Math.min(heightCeiling, Number(nextHeight.toFixed(2)))
    );
    const nextMaxFloor = Math.max(0, Number((clampedHeight - 0.1).toFixed(2)));
    onParamsChange({
      ...params,
      maxHeightMm: clampedHeight,
      baseFloorMm: Math.min(params.baseFloorMm, nextMaxFloor),
    });
  };

  const handleHeightInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setHeightInput(raw);
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed >= MIN_HEIGHT_MM) {
      updateMaxHeight(parsed);
    }
  };

  const handleHeightInputBlur = () => {
    const parsed = Number.parseFloat(heightInput);
    if (!Number.isFinite(parsed)) {
      setHeightInput(effectiveMax.toFixed(1));
      return;
    }
    const clamped = Math.max(MIN_HEIGHT_MM, Math.min(heightCeiling, parsed));
    updateMaxHeight(clamped);
    setHeightInput(clamped.toFixed(1));
  };

  const handleOverrideToggle = (checked: boolean) => {
    const nextMaxHeight = checked
      ? params.maxHeightMm
      : Math.min(DEFAULT_MAX_HEIGHT_MM, params.maxHeightMm);
    const nextEffective = getEffectiveMaxHeightMm({
      maxHeightMm: nextMaxHeight,
      allowHeightOverride: checked,
    });
    const nextMaxFloor = Math.max(0, Number((nextEffective - 0.1).toFixed(2)));
    onParamsChange({
      ...params,
      allowHeightOverride: checked,
      maxHeightMm: nextMaxHeight,
      baseFloorMm: Math.min(params.baseFloorMm, nextMaxFloor),
    });
  };

  const handleWidthInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setWidthInput(raw);
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed >= 20 && parsed <= 500) {
      onParamsChange({
        ...params,
        physicalWidthMm: Math.round(parsed),
      });
    }
  };

  const handleWidthInputBlur = () => {
    const parsed = Number.parseFloat(widthInput);
    if (!Number.isFinite(parsed)) {
      setWidthInput(String(params.physicalWidthMm));
      return;
    }
    const clamped = Math.max(20, Math.min(500, Math.round(parsed)));
    onParamsChange({
      ...params,
      physicalWidthMm: clamped,
    });
    setWidthInput(String(clamped));
  };

  const physicalHeightMm = result
    ? result.stats.physicalHeightMm
    : source
      ? params.physicalWidthMm * (source.height / Math.max(1, source.width))
      : params.physicalWidthMm * 0.6875;

  const exportDims = computeExportDimensions(source, exportResolution);
  const exportDpi = exportDims
    ? Math.round((exportDims.width / params.physicalWidthMm) * 25.4)
    : null;

  const step16BitMm = (effectiveMax / 65535).toFixed(5);
  const step8BitMm = (effectiveMax / 255).toFixed(4);
  const filenamePreview = buildHeightmapFilename(
    source?.name ?? 'relief-map',
    effectiveMax,
    bitDepth
  );

  return (
    <aside className="w-full lg:w-80 shrink-0 bg-[#161b22] border-t lg:border-t-0 lg:border-l border-slate-800 lg:overflow-y-auto flex flex-col pb-10 lg:pb-0">
      {/* Section 1 — Relief Height (mm) */}
      <section className="p-4 border-b border-slate-800 bg-gradient-to-b from-cyan-950/20 to-transparent">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5">
            <Ruler className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
              Relief Height (mm)
            </h2>
          </div>
          {params.allowHeightOverride ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/40">
              <AlertTriangle className="w-3 h-3" />
              Cap overridden
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
              <ShieldCheck className="w-3 h-3" />
              2.0 mm cap active
            </span>
          )}
        </div>

        {/* Max Relief Height */}
        <div className="space-y-2 mb-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="max-relief-height-num"
              className="text-xs font-medium text-slate-200"
            >
              Max Relief Height (mm)
            </label>
            <div className="flex items-center gap-1">
              <input
                id="max-relief-height-num"
                type="number"
                min={MIN_HEIGHT_MM}
                max={heightCeiling}
                step={0.1}
                value={heightInput}
                onChange={handleHeightInputChange}
                onBlur={handleHeightInputBlur}
                className="w-16 px-2 py-1 text-right text-xs font-mono-num rounded bg-[#0d1117] border border-slate-700 text-cyan-300 focus:outline-none focus:border-cyan-400"
              />
              <span className="text-[11px] text-slate-400">mm</span>
            </div>
          </div>

          <input
            type="range"
            aria-label="Max Relief Height (mm)"
            min={MIN_HEIGHT_MM}
            max={heightCeiling}
            step={0.1}
            value={effectiveMax}
            onChange={(e) => updateMaxHeight(Number.parseFloat(e.target.value))}
            className="w-full"
          />

          <div className="flex justify-between text-[10px] font-mono-num text-slate-500">
            <span>{MIN_HEIGHT_MM.toFixed(1)} mm</span>
            <span>{heightCeiling.toFixed(1)} mm</span>
          </div>
        </div>

        {/* Override 2 mm max height switch */}
        <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0d1117]/80 border border-slate-800 hover:border-slate-700 transition-colors cursor-pointer mb-3.5">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-200">
              Override 2 mm max height
            </div>
            <div className="text-[10px] text-slate-400">
              {params.allowHeightOverride
                ? `Unlocked up to ${OVERRIDE_MAX_HEIGHT_MM.toFixed(0)} mm`
                : 'Enforces 2.0 mm default bas-relief cap'}
            </div>
          </div>
          <span className="relative inline-flex items-center shrink-0">
            <input
              type="checkbox"
              checked={params.allowHeightOverride}
              onChange={(e) => handleOverrideToggle(e.target.checked)}
              className="sr-only peer"
            />
            <span className="w-9 h-5 rounded-full bg-slate-700 peer-checked:bg-amber-500 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4" />
          </span>
        </label>

        {/* Base Floor (mm) */}
        <div className="space-y-1.5 mb-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">Base Floor (mm)</span>
            <span className="font-mono-num text-slate-200">
              {params.baseFloorMm.toFixed(2)} mm
            </span>
          </div>
          <input
            type="range"
            aria-label="Base Floor (mm)"
            min={0}
            max={maxBaseFloor}
            step={0.05}
            disabled={maxBaseFloor <= 0}
            value={Math.min(params.baseFloorMm, maxBaseFloor)}
            onChange={(e) =>
              onParamsChange({
                ...params,
                baseFloorMm: Number.parseFloat(e.target.value),
              })
            }
            className="w-full disabled:opacity-40"
          />
        </div>

        {/* Physical Width (mm) */}
        <div className="space-y-1.5 mb-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="physical-width-num"
              className="text-xs text-slate-300"
            >
              Physical Width (mm)
            </label>
            <div className="flex items-center gap-1">
              <input
                id="physical-width-num"
                type="number"
                min={20}
                max={500}
                step={1}
                value={widthInput}
                onChange={handleWidthInputChange}
                onBlur={handleWidthInputBlur}
                className="w-16 px-2 py-0.5 text-right text-xs font-mono-num rounded bg-[#0d1117] border border-slate-700 text-slate-200 focus:outline-none focus:border-cyan-400"
              />
              <span className="text-[11px] text-slate-400">mm</span>
            </div>
          </div>
          <input
            type="range"
            aria-label="Physical Width (mm)"
            min={20}
            max={500}
            step={5}
            value={params.physicalWidthMm}
            onChange={(e) =>
              onParamsChange({
                ...params,
                physicalWidthMm: Number.parseInt(e.target.value, 10),
              })
            }
            className="w-full"
          />
          <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-400 bg-[#0d1117]/60 px-2 py-1 rounded border border-slate-800/80">
            <span>
              {params.physicalWidthMm.toFixed(1)} ×{' '}
              {physicalHeightMm.toFixed(1)} × {effectiveMax.toFixed(2)} mm
            </span>
            {exportDpi !== null && (
              <span className="text-cyan-400">{exportDpi} DPI</span>
            )}
          </div>
        </div>

        {/* Invert Relief toggle */}
        <label className="flex items-center justify-between gap-2 cursor-pointer pt-1">
          <div>
            <div className="text-xs font-medium text-slate-200">
              Invert Relief
            </div>
            <div className="text-[10px] text-slate-400">
              {params.invert
                ? 'Inverted (Dark = High / Raised)'
                : 'White = High / Raised'}
            </div>
          </div>
          <span className="relative inline-flex items-center shrink-0">
            <input
              type="checkbox"
              checked={params.invert}
              onChange={(e) =>
                onParamsChange({ ...params, invert: e.target.checked })
              }
              className="sr-only peer"
            />
            <span className="w-9 h-5 rounded-full bg-slate-700 peer-checked:bg-cyan-500 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4" />
          </span>
        </label>
      </section>

      {/* Section 2 — Relief Sculpting */}
      <section className="p-4 border-b border-slate-800 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Relief Sculpting
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onParamsChange(createDefaultReliefParams())}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800 border border-slate-700/80 transition-colors cursor-pointer"
            title="Reset sculpting and height parameters to defaults"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        {/* Depth Engine Segmented Selector */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400">
            Depth Engine
          </span>
          <div className="grid grid-cols-3 gap-1 bg-[#0d1117] p-1 rounded-lg border border-slate-800">
            {DEPTH_MODES.map((mode) => {
              const active = params.depthMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  title={mode.hint}
                  onClick={() =>
                    onParamsChange({ ...params, depthMode: mode.id })
                  }
                  className={`py-1.5 px-1 rounded text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {mode.id === 'ai-depth' && (
                    <Sparkles className="w-3 h-3 shrink-0" />
                  )}
                  <span className="truncate">{mode.label}</span>
                </button>
              );
            })}
          </div>

          {/* Neural Depth Status Banner */}
          {params.depthMode === 'ai-depth' ? (
            <div className="rounded-md bg-[#0d1117] border border-slate-800 p-2 text-[11px] space-y-1.5">
              {(neuralStatus === 'downloading' ||
                neuralStatus === 'inferring') && (
                <>
                  <div className="flex items-center justify-between text-cyan-300">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <span className="truncate">
                        {neuralMessage ??
                          (neuralStatus === 'downloading'
                            ? 'Downloading AI depth model…'
                            : 'Estimating depth…')}
                      </span>
                    </span>
                    <span className="font-mono-num shrink-0 ml-2">
                      {Math.round(neuralProgress)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 transition-all duration-200"
                      style={{
                        width: `${Math.max(4, Math.min(100, neuralProgress))}%`,
                      }}
                    />
                  </div>
                </>
              )}

              {neuralStatus === 'ready' && (
                <div className="flex items-center gap-1.5 text-emerald-400">
                  <Cpu className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {neuralMessage ?? 'AI Depth ready'}
                  </span>
                </div>
              )}

              {neuralStatus === 'idle' && (
                <div className="flex items-center gap-1.5 text-slate-400">
                  <Cpu className="w-3.5 h-3.5 shrink-0" />
                  <span>Preparing neural depth pipeline…</span>
                </div>
              )}

              {neuralStatus === 'error' && (
                <div className="flex items-start gap-1.5 text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    {neuralMessage ??
                      'AI Depth unavailable — using Sculptural fallback.'}
                  </span>
                </div>
              )}

              <p className="text-[10px] text-slate-400 leading-snug">
                Closest features (like a nose/snout) stay highest regardless of dark color.
              </p>
            </div>
          ) : (
            <p className="text-[10px] text-slate-400 leading-snug">
              Brightness mode: dark features sink inward. Use AI 3D Depth for photos.
            </p>
          )}
        </div>

        {/* Sculpting Sliders */}
        <div className="space-y-3">
          {params.depthMode === 'ai-depth' && (
            <>
              <SliderRow
                label="Foreground Focus"
                value={params.foregroundFocus}
                min={0}
                max={1}
                step={0.05}
                display={`${Math.round(params.foregroundFocus * 100)}%`}
                onChange={(v) =>
                  onParamsChange({ ...params, foregroundFocus: v })
                }
              />
              <SliderRow
                label="AI Depth Blend"
                value={params.aiBlendWeight}
                min={0}
                max={1}
                step={0.05}
                display={`${Math.round(params.aiBlendWeight * 100)}%`}
                onChange={(v) => onParamsChange({ ...params, aiBlendWeight: v })}
              />
            </>
          )}

          <SliderRow
            label="Surface Detail"
            value={params.detailStrength}
            min={0}
            max={1}
            step={0.01}
            display={params.detailStrength.toFixed(2)}
            onChange={(v) => onParamsChange({ ...params, detailStrength: v })}
          />

          <SliderRow
            label="Smoothing"
            value={params.smoothing}
            min={0}
            max={1}
            step={0.01}
            display={params.smoothing.toFixed(2)}
            onChange={(v) => onParamsChange({ ...params, smoothing: v })}
          />

          <SliderRow
            label="Contrast"
            value={params.contrast}
            min={0.5}
            max={2.5}
            step={0.05}
            display={params.contrast.toFixed(2)}
            onChange={(v) => onParamsChange({ ...params, contrast: v })}
          />

          <SliderRow
            label="Gamma"
            value={params.gamma}
            min={0.4}
            max={2.2}
            step={0.05}
            display={params.gamma.toFixed(2)}
            onChange={(v) => onParamsChange({ ...params, gamma: v })}
          />

          <SliderRow
            label="Edge Bevel"
            value={params.borderBevelPx}
            min={0}
            max={40}
            step={1}
            display={`${params.borderBevelPx} px`}
            onChange={(v) =>
              onParamsChange({ ...params, borderBevelPx: Math.round(v) })
            }
          />
        </div>

        {/* Embedded Elevation Histogram */}
        <ElevationHistogram result={result} />
      </section>

      {/* Section 3 — PNG Height Map Export */}
      <section className="p-4 space-y-3.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
          PNG Height Map Export
        </h2>

        {/* Bit Depth Toggle */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400">
            Bit Depth
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onBitDepthChange(16)}
              className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                bitDepth === 16
                  ? 'bg-cyan-500/15 border-cyan-500/50 text-slate-100'
                  : 'bg-[#0d1117] border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="text-xs font-semibold">16-bit PNG</div>
              <div className="text-[10px] font-mono-num text-cyan-300/90 mt-0.5">
                {step16BitMm} mm/step
              </div>
              <div className="text-[10px] text-slate-500">65,536 levels</div>
            </button>

            <button
              type="button"
              onClick={() => onBitDepthChange(8)}
              className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                bitDepth === 8
                  ? 'bg-cyan-500/15 border-cyan-500/50 text-slate-100'
                  : 'bg-[#0d1117] border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="text-xs font-semibold">8-bit PNG</div>
              <div className="text-[10px] font-mono-num text-slate-300 mt-0.5">
                {step8BitMm} mm/step
              </div>
              <div className="text-[10px] text-slate-500">256 levels</div>
            </button>
          </div>
        </div>

        {/* Export Resolution Selector */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-400">
              Export Resolution
            </span>
            {exportDims && (
              <span className="font-mono-num text-slate-300">
                {exportDims.width} × {exportDims.height} px
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1 bg-[#0d1117] p-1 rounded-lg border border-slate-800">
            {EXPORT_RESOLUTIONS.map((opt) => {
              const active = exportResolution === opt.id;
              return (
                <button
                  key={String(opt.id)}
                  type="button"
                  onClick={() => onExportResolutionChange(opt.id)}
                  className={`py-1 px-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-800 text-cyan-300 border border-slate-700'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Full-width Export Button + Filename Preview */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={onDownloadPng}
            disabled={!source || isExporting}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-sm"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {isExporting ? 'Encoding PNG…' : 'Download PNG Height Map'}
            </span>
          </button>

          <div
            className="text-[10px] font-mono-num text-slate-400 bg-[#0d1117] border border-slate-800 rounded px-2 py-1.5 truncate"
            title={filenamePreview}
          >
            {filenamePreview}
          </div>

          <p className="flex items-start gap-1.5 text-[10px] text-slate-500 leading-relaxed">
            <Info className="w-3 h-3 shrink-0 mt-0.5 text-slate-500" />
            <span>Grayscale PNG with embedded pHYs DPI &amp; mm metadata</span>
          </p>
        </div>
      </section>
    </aside>
  );
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: SliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono-num text-slate-200">{display}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        className="w-full"
      />
    </div>
  );
}
