export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Separable 1D Gaussian blur over a single-channel Float32Array with edge clamping.
 */
export function gaussianBlurFloat(
  src: Float32Array,
  width: number,
  height: number,
  sigma: number
): Float32Array {
  const len = width * height;
  if (len === 0 || src.length < len || sigma <= 0.1 || width <= 1 || height <= 1) {
    return new Float32Array(src);
  }

  const radius = Math.min(64, Math.max(1, Math.ceil(sigma * 3)));
  const kernelSize = radius * 2 + 1;
  const kernel = new Float32Array(kernelSize);
  const twoSigmaSq = 2 * sigma * sigma;
  let weightSum = 0;

  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-(i * i) / twoSigmaSq);
    kernel[i + radius] = w;
    weightSum += w;
  }
  for (let i = 0; i < kernelSize; i++) {
    kernel[i] /= weightSum;
  }

  const temp = new Float32Array(len);
  const dst = new Float32Array(len);
  const maxX = width - 1;
  const maxY = height - 1;

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const sx = x + k < 0 ? 0 : x + k > maxX ? maxX : x + k;
        acc += src[rowOffset + sx] * kernel[k + radius];
      }
      temp[rowOffset + x] = acc;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const sy = y + k < 0 ? 0 : y + k > maxY ? maxY : y + k;
        acc += temp[sy * width + x] * kernel[k + radius];
      }
      dst[rowOffset + x] = acc;
    }
  }

  return dst;
}

/**
 * Normalizes a Float32Array to [0, 1] using percentile clipping (O(N) histogram-based).
 */
export function normalizePercentile(
  data: Float32Array,
  lowPct = 0.01,
  highPct = 0.99
): Float32Array {
  const len = data.length;
  const out = new Float32Array(len);
  if (len === 0) return out;

  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < len; i++) {
    const v = data[i];
    if (Number.isFinite(v)) {
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }

  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return out;
  }

  const range = maxVal - minVal;
  if (range <= 1e-7) {
    return out;
  }

  const bins = 4096;
  const hist = new Uint32Array(bins);
  const invRange = (bins - 1) / range;

  for (let i = 0; i < len; i++) {
    const v = data[i];
    const clamped = Number.isFinite(v) ? clamp(v, minVal, maxVal) : minVal;
    const bin = Math.min(bins - 1, Math.max(0, Math.floor((clamped - minVal) * invRange)));
    hist[bin]++;
  }

  const lowTarget = Math.max(0, Math.min(len - 1, Math.floor(clamp01(lowPct) * len)));
  const highTarget = Math.max(lowTarget, Math.min(len - 1, Math.floor(clamp01(highPct) * len)));

  let cumulative = 0;
  let lowBin = 0;
  let highBin = bins - 1;
  let foundLow = false;

  for (let b = 0; b < bins; b++) {
    cumulative += hist[b];
    if (!foundLow && cumulative >= lowTarget) {
      lowBin = b;
      foundLow = true;
    }
    if (cumulative >= highTarget) {
      highBin = b;
      break;
    }
  }

  let lo = minVal + (lowBin / (bins - 1)) * range;
  let hi = minVal + (highBin / (bins - 1)) * range;
  if (hi - lo <= 1e-7) {
    lo = minVal;
    hi = maxVal;
  }

  const invSpan = 1 / (hi - lo);
  for (let i = 0; i < len; i++) {
    out[i] = clamp01((data[i] - lo) * invSpan);
  }
  return out;
}

/**
 * Resamples a single-channel Float32Array using bilinear interpolation.
 */
export function resampleBilinear(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  const dstLen = dstW * dstH;
  if (dstLen <= 0 || srcW <= 0 || srcH <= 0) {
    return new Float32Array(0);
  }
  if (srcW === dstW && srcH === dstH) {
    return new Float32Array(src.subarray(0, dstLen));
  }

  const out = new Float32Array(dstLen);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  const maxSrcX = srcW - 1;
  const maxSrcY = srcH - 1;

  for (let y = 0; y < dstH; y++) {
    const sy = clamp((y + 0.5) * scaleY - 0.5, 0, maxSrcY);
    const y0 = Math.floor(sy);
    const y1 = Math.min(maxSrcY, y0 + 1);
    const fy = sy - y0;
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    const dstRow = y * dstW;

    for (let x = 0; x < dstW; x++) {
      const sx = clamp((x + 0.5) * scaleX - 0.5, 0, maxSrcX);
      const x0 = Math.floor(sx);
      const x1 = Math.min(maxSrcX, x0 + 1);
      const fx = sx - x0;

      const v00 = src[row0 + x0];
      const v10 = src[row0 + x1];
      const v01 = src[row1 + x0];
      const v11 = src[row1 + x1];

      const top = v00 + (v10 - v00) * fx;
      const bottom = v01 + (v11 - v01) * fx;
      out[dstRow + x] = top + (bottom - top) * fy;
    }
  }

  return out;
}

/**
 * Resamples an RGBA Uint8ClampedArray using bilinear interpolation.
 */
export function resampleRgbaBilinear(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const dstLen = dstW * dstH * 4;
  if (dstLen <= 0 || srcW <= 0 || srcH <= 0) {
    return new Uint8ClampedArray(0);
  }
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(src.subarray(0, dstLen));
  }

  const out = new Uint8ClampedArray(dstLen);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  const maxSrcX = srcW - 1;
  const maxSrcY = srcH - 1;

  for (let y = 0; y < dstH; y++) {
    const sy = clamp((y + 0.5) * scaleY - 0.5, 0, maxSrcY);
    const y0 = Math.floor(sy);
    const y1 = Math.min(maxSrcY, y0 + 1);
    const fy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = clamp((x + 0.5) * scaleX - 0.5, 0, maxSrcX);
      const x0 = Math.floor(sx);
      const x1 = Math.min(maxSrcX, x0 + 1);
      const fx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const dstIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src[i00 + c] + (src[i10 + c] - src[i00 + c]) * fx;
        const bottom = src[i01 + c] + (src[i11 + c] - src[i01 + c]) * fx;
        out[dstIdx + c] = Math.round(top + (bottom - top) * fy);
      }
    }
  }

  return out;
}
