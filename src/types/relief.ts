export const DEFAULT_MAX_HEIGHT_MM = 2.0;
export const MIN_HEIGHT_MM = 0.1;
export const OVERRIDE_MAX_HEIGHT_MM = 50.0;

export type DepthMode = 'sculptural' | 'luminance' | 'ai-depth';

export type ViewMode = '3d' | 'heightmap' | 'split' | 'original';

export type PaletteMode = 'grayscale' | 'terrain' | 'contours';

export type MaterialFinish = 'clay' | 'aluminum' | 'wood' | 'elevation';

export type ExportBitDepth = 16 | 8;

export type ExportResolution = 'source' | 1024 | 2048;

export type NeuralDepthStatus =
  | 'idle'
  | 'downloading'
  | 'inferring'
  | 'ready'
  | 'error';

export interface NeuralDepthBuffer {
  data: Float32Array;
  width: number;
  height: number;
  backend: 'webgpu' | 'wasm';
}

export interface ReliefParams {
  depthMode: DepthMode;
  maxHeightMm: number;
  allowHeightOverride: boolean;
  baseFloorMm: number;
  physicalWidthMm: number;
  detailStrength: number;
  smoothing: number;
  contrast: number;
  gamma: number;
  borderBevelPx: number;
  invert: boolean;
  aiBlendWeight: number;
  foregroundFocus: number;
}

export interface ReliefStats {
  minMm: number;
  meanMm: number;
  peakMm: number;
  effectiveMaxHeightMm: number;
  physicalWidthMm: number;
  physicalHeightMm: number;
  computeMs: number;
}

export interface ReliefResult {
  width: number;
  height: number;
  sourceRgba: Uint8ClampedArray;
  heightNormalized: Float32Array;
  heightMm: Float32Array;
  histogram: number[];
  stats: ReliefStats;
}

export interface SourceImageData {
  name: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  previewWidth: number;
  previewHeight: number;
  previewRgba: Uint8ClampedArray;
}

/**
 * Computes the effective maximum relief height in millimeters.
 * Enforces the 2.0 mm default ceiling unless `allowHeightOverride` is explicitly true.
 */
export function getEffectiveMaxHeightMm(
  params: Pick<ReliefParams, 'maxHeightMm' | 'allowHeightOverride'>
): number {
  const requested = Number.isFinite(params.maxHeightMm)
    ? params.maxHeightMm
    : DEFAULT_MAX_HEIGHT_MM;
  const ceiling = params.allowHeightOverride
    ? OVERRIDE_MAX_HEIGHT_MM
    : DEFAULT_MAX_HEIGHT_MM;
  return Math.max(MIN_HEIGHT_MM, Math.min(ceiling, requested));
}

export function createDefaultReliefParams(): ReliefParams {
  return {
    depthMode: 'ai-depth',
    maxHeightMm: DEFAULT_MAX_HEIGHT_MM,
    allowHeightOverride: false,
    baseFloorMm: 0.0,
    physicalWidthMm: 100,
    detailStrength: 0.35,
    smoothing: 0.15,
    contrast: 1.05,
    gamma: 1.0,
    borderBevelPx: 0,
    invert: false,
    aiBlendWeight: 1.0,
    foregroundFocus: 0.25,
  };
}
