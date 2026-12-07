import { describe, expect, it } from 'vitest';
import { computeReliefHeightmap } from '../depthPipeline';
import {
  createDefaultReliefParams,
  DEFAULT_MAX_HEIGHT_MM,
  OVERRIDE_MAX_HEIGHT_MM,
  type NeuralDepthBuffer,
  type ReliefParams,
} from '../../types/relief';

function makeTestGradientRgba(width: number, height: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const v = Math.round((x / Math.max(1, width - 1)) * 255);
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

function makeSplitRgba(width: number, height: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const v = x < width / 2 ? 255 : 0;
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

describe('computeReliefHeightmap', () => {
  it('strictly caps peakMm <= 2.0 when allowHeightOverride is false even if maxHeightMm is 10', () => {
    const width = 48;
    const height = 36;
    const rgba = makeTestGradientRgba(width, height);
    const params: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'luminance',
      maxHeightMm: 10,
      allowHeightOverride: false,
      smoothing: 0,
      detailStrength: 0,
      contrast: 1,
      gamma: 1,
    };

    const result = computeReliefHeightmap(rgba, width, height, params);

    expect(result.stats.effectiveMaxHeightMm).toBe(DEFAULT_MAX_HEIGHT_MM);
    expect(result.stats.peakMm).toBeLessThanOrEqual(DEFAULT_MAX_HEIGHT_MM);
    expect(result.stats.peakMm).toBeGreaterThan(1.9);
    for (let i = 0; i < result.heightMm.length; i++) {
      expect(result.heightMm[i]).toBeLessThanOrEqual(DEFAULT_MAX_HEIGHT_MM);
      expect(result.heightNormalized[i]).toBeGreaterThanOrEqual(0);
      expect(result.heightNormalized[i]).toBeLessThanOrEqual(1);
    }
  });

  it('unlocks maxHeightMm up to 8.5 mm when allowHeightOverride is true', () => {
    const width = 48;
    const height = 36;
    const rgba = makeTestGradientRgba(width, height);
    const params: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'luminance',
      maxHeightMm: 8.5,
      allowHeightOverride: true,
      smoothing: 0,
      detailStrength: 0,
      contrast: 1,
      gamma: 1,
    };

    const result = computeReliefHeightmap(rgba, width, height, params);

    expect(result.stats.effectiveMaxHeightMm).toBe(8.5);
    expect(result.stats.peakMm).toBeCloseTo(8.5, 3);
    expect(result.stats.minMm).toBeCloseTo(0, 3);
    expect(result.heightNormalized[width - 1]).toBeCloseTo(1, 3);
  });

  it('clamps overridden maxHeightMm to OVERRIDE_MAX_HEIGHT_MM (50.0 mm)', () => {
    const width = 24;
    const height = 24;
    const rgba = makeTestGradientRgba(width, height);
    const params: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'luminance',
      maxHeightMm: 120,
      allowHeightOverride: true,
      smoothing: 0,
      detailStrength: 0,
      contrast: 1,
      gamma: 1,
    };

    const result = computeReliefHeightmap(rgba, width, height, params);

    expect(result.stats.effectiveMaxHeightMm).toBe(OVERRIDE_MAX_HEIGHT_MM);
    expect(result.stats.peakMm).toBeLessThanOrEqual(OVERRIDE_MAX_HEIGHT_MM);
  });

  it('flips heights when invert is enabled', () => {
    const width = 32;
    const height = 32;
    const rgba = makeSplitRgba(width, height);
    const baseParams: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'luminance',
      smoothing: 0,
      detailStrength: 0,
      contrast: 1,
      gamma: 1,
      invert: false,
    };

    const normal = computeReliefHeightmap(rgba, width, height, baseParams);
    const inverted = computeReliefHeightmap(rgba, width, height, {
      ...baseParams,
      invert: true,
    });

    const leftIdx = Math.floor(height / 2) * width + 4;
    const rightIdx = Math.floor(height / 2) * width + (width - 4);

    expect(normal.heightMm[leftIdx]).toBeGreaterThan(1.9);
    expect(normal.heightMm[rightIdx]).toBeLessThan(0.1);

    expect(inverted.heightMm[leftIdx]).toBeLessThan(0.1);
    expect(inverted.heightMm[rightIdx]).toBeGreaterThan(1.9);
  });

  it('raises the minimum height when baseFloorMm is set', () => {
    const width = 32;
    const height = 32;
    const rgba = makeTestGradientRgba(width, height);
    const params: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'luminance',
      maxHeightMm: 2.0,
      baseFloorMm: 0.6,
      smoothing: 0,
      detailStrength: 0,
      contrast: 1,
      gamma: 1,
    };

    const result = computeReliefHeightmap(rgba, width, height, params);

    expect(result.stats.minMm).toBeCloseTo(0.6, 3);
    expect(result.stats.peakMm).toBeCloseTo(2.0, 3);
    expect(result.heightNormalized[0]).toBeCloseTo(0.3, 3);
    expect(result.heightNormalized[width - 1]).toBeCloseTo(1.0, 3);
  });

  it('applies borderBevelPx and populates a 32-bin histogram totaling pixel count', () => {
    const width = 40;
    const height = 30;
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    const params: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'luminance',
      borderBevelPx: 6,
      smoothing: 0,
      detailStrength: 0,
      contrast: 1,
      gamma: 1,
    };

    const result = computeReliefHeightmap(rgba, width, height, params);

    expect(result.heightMm[0]).toBeCloseTo(0, 4);
    const centerIdx = Math.floor(height / 2) * width + Math.floor(width / 2);
    expect(result.heightMm[centerIdx]).toBeCloseTo(2.0, 3);
    expect(result.histogram).toHaveLength(32);
    const totalBins = result.histogram.reduce((sum, count) => sum + count, 0);
    expect(totalBins).toBe(width * height);
    expect(result.stats.physicalHeightMm).toBeCloseTo(
      params.physicalWidthMm * (height / width),
      4
    );
  });

  it('supports sculptural mode and ai-depth blending with fallback when neuralDepth is null', () => {
    const width = 48;
    const height = 36;
    const rgba = makeTestGradientRgba(width, height);

    const sculpturalParams: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'sculptural',
    };
    const aiFallbackParams: ReliefParams = {
      ...createDefaultReliefParams(),
      depthMode: 'ai-depth',
    };

    const sculptural = computeReliefHeightmap(rgba, width, height, sculpturalParams);
    const aiFallback = computeReliefHeightmap(rgba, width, height, aiFallbackParams, null);

    expect(Array.from(aiFallback.heightMm)).toEqual(Array.from(sculptural.heightMm));

    const neuralBuffer: NeuralDepthBuffer = {
      width: 12,
      height: 9,
      backend: 'wasm',
      data: new Float32Array(12 * 9).map((_, idx) => (idx % 12) / 11),
    };
    const aiBlended = computeReliefHeightmap(
      rgba,
      width,
      height,
      { ...aiFallbackParams, aiBlendWeight: 1.0, detailStrength: 0, smoothing: 0, contrast: 1, gamma: 1 },
      neuralBuffer
    );

    expect(aiBlended.stats.peakMm).toBeLessThanOrEqual(DEFAULT_MAX_HEIGHT_MM);
    expect(aiBlended.heightMm[width - 1]).toBeGreaterThan(aiBlended.heightMm[0]);
  });

  it('keeps a dark closer nose/snout higher than a bright face and background in ai-depth mode', () => {
    const width = 64;
    const height = 64;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const neuralData = new Float32Array(width * height);
    const cx = 32;
    const cy = 32;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const p = idx * 4;
        const dist = Math.hypot(x - cx, y - cy);

        let rgb = 245; // bright background
        let depth = 0.15;
        if (dist <= 8) {
          rgb = 12; // pitch-black dog nose in foreground
          depth = 0.98;
        } else if (dist <= 22) {
          rgb = 235; // bright face surrounding the nose
          depth = 0.7;
        }

        rgba[p] = rgb;
        rgba[p + 1] = rgb;
        rgba[p + 2] = rgb;
        rgba[p + 3] = 255;
        neuralData[idx] = depth;
      }
    }

    const neuralBuffer: NeuralDepthBuffer = {
      width,
      height,
      backend: 'wasm',
      data: neuralData,
    };

    const result = computeReliefHeightmap(
      rgba,
      width,
      height,
      createDefaultReliefParams(),
      neuralBuffer
    );

    const noseCenter = result.heightMm[cy * width + cx];
    const facePixel = result.heightMm[cy * width + (cx + 15)];
    const backgroundPixel = result.heightMm[2 * width + 2];

    expect(result.stats.peakMm).toBeLessThanOrEqual(DEFAULT_MAX_HEIGHT_MM);
    expect(noseCenter).toBeGreaterThan(1.75);
    expect(noseCenter).toBeGreaterThan(facePixel + 0.3);
    expect(facePixel).toBeGreaterThan(backgroundPixel + 0.4);
  });
});
