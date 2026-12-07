import {
  getEffectiveMaxHeightMm,
  type NeuralDepthBuffer,
  type ReliefParams,
  type ReliefResult,
} from '../types/relief';
import {
  clamp,
  clamp01,
  gaussianBlurFloat,
  normalizePercentile,
  resampleBilinear,
  smoothstep,
} from './mathUtils';

interface ImageFeatures {
  luminance: Float32Array;
  saturation: Float32Array;
  warmth: Float32Array;
  borderSalience: Float32Array;
}

function extractFeatures(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): ImageFeatures {
  const pixelCount = width * height;
  const luminance = new Float32Array(pixelCount);
  const saturation = new Float32Array(pixelCount);
  const warmth = new Float32Array(pixelCount);
  const borderSalience = new Float32Array(pixelCount);

  let borderR = 0;
  let borderG = 0;
  let borderB = 0;
  let borderCount = 0;
  const marginX = Math.max(1, Math.round(width * 0.04));
  const marginY = Math.max(1, Math.round(height * 0.04));

  for (let y = 0; y < height; y++) {
    const isBorderY = y < marginY || y >= height - marginY;
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      const a = rgba[p + 3] / 255;
      const r = (rgba[p] / 255) * a;
      const g = (rgba[p + 1] / 255) * a;
      const b = (rgba[p + 2] / 255) * a;

      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 1e-5 ? (maxC - minC) / maxC : 0;
      const warm = clamp01(0.5 + 0.5 * (r - b));

      luminance[idx] = luma;
      saturation[idx] = sat;
      warmth[idx] = warm;

      if (isBorderY || x < marginX || x >= width - marginX) {
        borderR += r;
        borderG += g;
        borderB += b;
        borderCount++;
      }
    }
  }

  const meanBgR = borderCount > 0 ? borderR / borderCount : 0;
  const meanBgG = borderCount > 0 ? borderG / borderCount : 0;
  const meanBgB = borderCount > 0 ? borderB / borderCount : 0;

  const edgeRamp = Math.max(4, Math.min(width, height) * 0.16);
  for (let y = 0; y < height; y++) {
    const dy = Math.min(y, height - 1 - y);
    const wy = smoothstep(0, edgeRamp, dy);
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      const a = rgba[p + 3] / 255;
      const r = (rgba[p] / 255) * a;
      const g = (rgba[p + 1] / 255) * a;
      const b = (rgba[p + 2] / 255) * a;

      const dr = r - meanBgR;
      const dg = g - meanBgG;
      const db = b - meanBgB;
      const colorDist = Math.sqrt((dr * dr + dg * dg + db * db) / 3);

      const dx = Math.min(x, width - 1 - x);
      const wx = smoothstep(0, edgeRamp, dx);
      const centerCue = wx * wy;

      borderSalience[idx] = clamp01(colorDist * 1.45 * (0.35 + 0.65 * centerCue));
    }
  }

  return { luminance, saturation, warmth, borderSalience };
}

function buildSculpturalField(
  features: ImageFeatures,
  width: number,
  height: number,
  detailStrength: number
): { macroNorm: Float32Array; detail: Float32Array; combined: Float32Array } {
  const pixelCount = width * height;
  const minDim = Math.max(1, Math.min(width, height));
  const { luminance, saturation, warmth, borderSalience } = features;

  const s1 = gaussianBlurFloat(luminance, width, height, Math.max(1.2, minDim * 0.014));
  const s2 = gaussianBlurFloat(luminance, width, height, Math.max(3.5, minDim * 0.048));
  const s3 = gaussianBlurFloat(luminance, width, height, Math.max(8.0, minDim * 0.13));
  const puffedForeground = gaussianBlurFloat(
    borderSalience,
    width,
    height,
    Math.max(4.0, minDim * 0.065)
  );

  const macro = new Float32Array(pixelCount);
  const detail = new Float32Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    macro[i] =
      0.4 * s2[i] +
      0.26 * s3[i] +
      0.22 * puffedForeground[i] +
      0.07 * s1[i] +
      0.05 * (0.6 * saturation[i] + 0.4 * warmth[i]);

    detail[i] = (luminance[i] - s1[i]) * 0.65 + (s1[i] - s2[i]) * 0.35;
  }

  const macroNorm = normalizePercentile(macro, 0.01, 0.99);
  const combined = new Float32Array(pixelCount);
  const detailWeight = clamp(detailStrength, 0, 2) * 0.85;

  for (let i = 0; i < pixelCount; i++) {
    combined[i] = clamp01(macroNorm[i] + detailWeight * detail[i]);
  }

  return { macroNorm, detail, combined };
}

export function computeReliefHeightmap(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  params: ReliefParams,
  neuralDepth?: NeuralDepthBuffer | null
): ReliefResult {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const safeWidth = Math.max(1, Math.floor(width));
  const safeHeight = Math.max(1, Math.floor(height));
  const pixelCount = safeWidth * safeHeight;

  const effectiveMaxHeightMm = getEffectiveMaxHeightMm(params);
  const clampedBaseFloorMm = clamp(
    Number.isFinite(params.baseFloorMm) ? params.baseFloorMm : 0,
    0,
    Math.max(0, effectiveMaxHeightMm - 0.05)
  );

  const features = extractFeatures(rgba, safeWidth, safeHeight);
  let field: Float32Array;

  if (params.depthMode === 'luminance') {
    const detailGain = clamp(params.detailStrength, 0, 2) * 0.25;
    if (detailGain > 0.001) {
      const fineBlur = gaussianBlurFloat(features.luminance, safeWidth, safeHeight, 1.8);
      field = new Float32Array(pixelCount);
      for (let i = 0; i < pixelCount; i++) {
        field[i] = clamp01(
          features.luminance[i] + detailGain * (features.luminance[i] - fineBlur[i])
        );
      }
    } else {
      field = new Float32Array(features.luminance);
    }
  } else if (
    params.depthMode === 'ai-depth' &&
    neuralDepth &&
    neuralDepth.width > 0 &&
    neuralDepth.height > 0 &&
    neuralDepth.data.length >= neuralDepth.width * neuralDepth.height
  ) {
    const resampled = resampleBilinear(
      neuralDepth.data,
      neuralDepth.width,
      neuralDepth.height,
      safeWidth,
      safeHeight
    );
    // Preserve top 0.1% closest protrusions (e.g. snout/nose tip) without flat clipping
    const aiNorm = normalizePercentile(resampled, 0.01, 0.999);
    const aiWeight = clamp01(params.aiBlendWeight);
    const macroNorm =
      aiWeight < 0.999
        ? buildSculpturalField(
            features,
            safeWidth,
            safeHeight,
            params.detailStrength
          ).macroNorm
        : null;

    // Monotonic foreground emphasis: compresses distant background while keeping closer features highest
    const fgFocus = clamp(
      Number.isFinite(params.foregroundFocus) ? params.foregroundFocus : 0.25,
      0,
      1
    );
    const fgPower = 1 + fgFocus * 1.4;

    // Albedo-safe micro-detail: tight high-pass captures fur/texture without sinking dark features
    const fineSigma = Math.max(0.8, Math.min(safeWidth, safeHeight) * 0.0045);
    const fineBlur = gaussianBlurFloat(features.luminance, safeWidth, safeHeight, fineSigma);
    const microAmp = clamp(params.detailStrength, 0, 2) * 0.055;

    field = new Float32Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      const aiShaped = Math.pow(aiNorm[i], fgPower);
      const base = macroNorm
        ? aiWeight * aiShaped + (1 - aiWeight) * macroNorm[i]
        : aiShaped;
      const rawMicro = features.luminance[i] - fineBlur[i];
      field[i] = clamp01(base + microAmp * Math.tanh(rawMicro * 4.0));
    }
  } else {
    // 'sculptural' or fallback from 'ai-depth' when neuralDepth is null
    field = buildSculpturalField(
      features,
      safeWidth,
      safeHeight,
      params.detailStrength
    ).combined;
  }

  // Smoothing pass
  const smoothing = clamp(params.smoothing, 0, 2);
  if (smoothing > 0.01) {
    const sigma = smoothing * Math.max(1.0, Math.min(safeWidth, safeHeight) * 0.008);
    field = gaussianBlurFloat(field, safeWidth, safeHeight, sigma);
  }

  // Tone shaping: contrast, gamma, invert, and border bevel
  const contrast = clamp(params.contrast, 0.1, 4.0);
  const gamma = clamp(params.gamma, 0.1, 4.0);
  const bevelPx = Math.max(0, Number.isFinite(params.borderBevelPx) ? params.borderBevelPx : 0);
  const invert = Boolean(params.invert);

  const heightMm = new Float32Array(pixelCount);
  const heightNormalized = new Float32Array(pixelCount);
  const histogram = new Array<number>(32).fill(0);
  const heightSpanMm = Math.max(0, effectiveMaxHeightMm - clampedBaseFloorMm);

  let minMm = Infinity;
  let peakMm = -Infinity;
  let sumMm = 0;

  for (let y = 0; y < safeHeight; y++) {
    const edgeDistY = Math.min(y, safeHeight - 1 - y);
    for (let x = 0; x < safeWidth; x++) {
      const idx = y * safeWidth + x;
      let v = clamp01((field[idx] - 0.5) * contrast + 0.5);
      v = Math.pow(v, gamma);

      if (invert) {
        v = 1 - v;
      }

      if (bevelPx > 0) {
        const edgeDist = Math.min(edgeDistY, x, safeWidth - 1 - x);
        v *= smoothstep(0, bevelPx, edgeDist);
      }

      const mm = clamp(clampedBaseFloorMm + v * heightSpanMm, 0, effectiveMaxHeightMm);
      heightMm[idx] = mm;
      heightNormalized[idx] = clamp01(mm / effectiveMaxHeightMm);

      if (mm < minMm) minMm = mm;
      if (mm > peakMm) peakMm = mm;
      sumMm += mm;

      const bin = Math.min(31, Math.max(0, Math.floor((mm / effectiveMaxHeightMm) * 32)));
      histogram[bin]++;
    }
  }

  const physicalWidthMm = clamp(
    Number.isFinite(params.physicalWidthMm) ? params.physicalWidthMm : 100,
    1,
    5000
  );
  const physicalHeightMm = physicalWidthMm * (safeHeight / safeWidth);
  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    width: safeWidth,
    height: safeHeight,
    sourceRgba: rgba,
    heightNormalized,
    heightMm,
    histogram,
    stats: {
      minMm: pixelCount > 0 ? minMm : 0,
      meanMm: pixelCount > 0 ? sumMm / pixelCount : 0,
      peakMm: pixelCount > 0 ? peakMm : 0,
      effectiveMaxHeightMm,
      physicalWidthMm,
      physicalHeightMm,
      computeMs: Math.max(0, endMs - startMs),
    },
  };
}
