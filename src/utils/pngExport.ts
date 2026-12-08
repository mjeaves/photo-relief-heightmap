import { clamp01, resampleBilinear } from '../engine/mathUtils';
import type { DepthMode, ExportBitDepth, ReliefResult } from '../types/relief';

export interface PngExportOptions {
  bitDepth: ExportBitDepth;
  effectiveMaxHeightMm: number;
  minHeightMm?: number;
  physicalWidthMm: number;
  physicalHeightMm?: number;
  depthMode?: DepthMode;
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array, offset = 0, length = bytes.length - offset): number {
  let c = 0xffffffff;
  const end = offset + length;
  for (let i = offset; i < end; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function encodeLatin1(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i] = code <= 0xff ? code : 0x3f;
  }
  return out;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  if (type.length !== 4) {
    throw new Error(`Invalid PNG chunk type: ${type}`);
  }
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk, 4, 4 + data.length);
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function makeIhdrChunk(width: number, height: number, bitDepth: ExportBitDepth): Uint8Array {
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  data[8] = bitDepth; // 8 or 16
  data[9] = 0; // Color type 0: grayscale
  data[10] = 0; // Compression method 0: deflate
  data[11] = 0; // Filter method 0: adaptive
  data[12] = 0; // Interlace method 0: none
  return makeChunk('IHDR', data);
}

function makePhysChunk(
  width: number,
  height: number,
  physicalWidthMm: number,
  physicalHeightMm: number
): Uint8Array {
  const safeW = Math.max(0.1, physicalWidthMm);
  const safeH = Math.max(0.1, physicalHeightMm);
  const ppuX = Math.max(1, Math.round((width * 1000) / safeW));
  const ppuY = Math.max(1, Math.round((height * 1000) / safeH));

  const data = new Uint8Array(9);
  const view = new DataView(data.buffer);
  view.setUint32(0, ppuX, false);
  view.setUint32(4, ppuY, false);
  data[8] = 1; // Unit = meter
  return makeChunk('pHYs', data);
}

function makeTextChunk(keyword: string, value: string): Uint8Array {
  const cleanKey = keyword.replace(/\0/g, '').slice(0, 79);
  const cleanVal = value.replace(/\0/g, '');
  const keyBytes = encodeLatin1(cleanKey);
  const valBytes = encodeLatin1(cleanVal);
  const data = new Uint8Array(keyBytes.length + 1 + valBytes.length);
  data.set(keyBytes, 0);
  data[keyBytes.length] = 0;
  data.set(valBytes, keyBytes.length + 1);
  return makeChunk('tEXt', data);
}

async function zlibDeflate(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('CompressionStream is not available in this environment.');
  }
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  void writer.write(copy).then(() => writer.close());

  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of chunks) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export function buildHeightmapFilename(
  sourceName: string,
  effectiveMaxHeightMm: number,
  bitDepth: ExportBitDepth
): string {
  const withoutExt = sourceName.replace(/\.[^/.]+$/, '');
  const slug = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const stem = slug.length > 0 ? slug : 'relief';
  const heightStr = effectiveMaxHeightMm.toFixed(2).replace(/\.?0+$/, '');
  return `${stem}_heightmap_${heightStr}mm_${bitDepth}bit.png`;
}

export async function encodeGrayscaleHeightmapPng(
  heightNormalized: Float32Array,
  width: number,
  height: number,
  options: PngExportOptions
): Promise<Uint8Array> {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (heightNormalized.length < w * h) {
    throw new Error(
      `Heightmap buffer length (${heightNormalized.length}) is smaller than ${w}x${h}.`
    );
  }

  const bitDepth: ExportBitDepth = options.bitDepth === 8 ? 8 : 16;
  const bytesPerPixel = bitDepth === 16 ? 2 : 1;
  const stride = 1 + w * bytesPerPixel;
  const rawScanlines = new Uint8Array(stride * h);

  if (bitDepth === 16) {
    for (let y = 0; y < h; y++) {
      const rowStart = y * stride;
      rawScanlines[rowStart] = 0; // Filter type 0 (None)
      const srcRow = y * w;
      for (let x = 0; x < w; x++) {
        const val = Math.round(clamp01(heightNormalized[srcRow + x]) * 65535);
        const dstIdx = rowStart + 1 + x * 2;
        rawScanlines[dstIdx] = (val >>> 8) & 0xff;
        rawScanlines[dstIdx + 1] = val & 0xff;
      }
    }
  } else {
    for (let y = 0; y < h; y++) {
      const rowStart = y * stride;
      rawScanlines[rowStart] = 0; // Filter type 0 (None)
      const srcRow = y * w;
      for (let x = 0; x < w; x++) {
        rawScanlines[rowStart + 1 + x] = Math.round(
          clamp01(heightNormalized[srcRow + x]) * 255
        );
      }
    }
  }

  const compressed = await zlibDeflate(rawScanlines);

  const physicalWidthMm = Math.max(0.1, options.physicalWidthMm);
  const physicalHeightMm =
    options.physicalHeightMm && options.physicalHeightMm > 0
      ? options.physicalHeightMm
      : physicalWidthMm * (h / w);
  const minHeightMm = options.minHeightMm ?? 0;
  const depthMode = options.depthMode ?? 'sculptural';

  const chunks: Uint8Array[] = [
    PNG_SIGNATURE,
    makeIhdrChunk(w, h, bitDepth),
    makePhysChunk(w, h, physicalWidthMm, physicalHeightMm),
    makeTextChunk('Software', 'ReliefMap Studio'),
    makeTextChunk('MaxHeightMm', options.effectiveMaxHeightMm.toFixed(3)),
    makeTextChunk('MinHeightMm', minHeightMm.toFixed(3)),
    makeTextChunk('PhysicalWidthMm', physicalWidthMm.toFixed(2)),
    makeTextChunk('PhysicalHeightMm', physicalHeightMm.toFixed(2)),
    makeTextChunk('BitDepth', String(bitDepth)),
    makeTextChunk('DepthMode', depthMode),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', new Uint8Array(0)),
  ];

  let totalBytes = 0;
  for (const part of chunks) {
    totalBytes += part.byteLength;
  }

  const png = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of chunks) {
    png.set(part, offset);
    offset += part.byteLength;
  }
  return png;
}

export async function createHeightmapPngBlob(
  heightNormalized: Float32Array,
  width: number,
  height: number,
  options: PngExportOptions
): Promise<Blob> {
  const bytes = await encodeGrayscaleHeightmapPng(heightNormalized, width, height, options);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer], { type: 'image/png' });
}

export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export async function encodeExactSizeHeightmapPng(
  result: ReliefResult,
  bitDepth: ExportBitDepth,
  depthMode: DepthMode,
  targetWidth?: number,
  targetHeight?: number
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const outWidth = Math.max(1, Math.floor(targetWidth ?? result.width));
  const outHeight = Math.max(1, Math.floor(targetHeight ?? result.height));
  const buffer =
    outWidth === result.width && outHeight === result.height
      ? result.heightNormalized
      : resampleBilinear(
          result.heightNormalized,
          result.width,
          result.height,
          outWidth,
          outHeight
        );
  const physicalHeightMm = result.stats.physicalWidthMm * (outHeight / outWidth);

  const bytes = await encodeGrayscaleHeightmapPng(buffer, outWidth, outHeight, {
    bitDepth,
    effectiveMaxHeightMm: result.stats.effectiveMaxHeightMm,
    minHeightMm: result.stats.minMm,
    physicalWidthMm: result.stats.physicalWidthMm,
    physicalHeightMm,
    depthMode,
  });

  return { bytes, width: outWidth, height: outHeight };
}

export async function downloadHeightmapPng(
  result: ReliefResult,
  sourceName: string,
  bitDepth: ExportBitDepth,
  depthMode: DepthMode,
  targetDimensions?: { width: number; height: number }
): Promise<string> {
  const filename = buildHeightmapFilename(
    sourceName,
    result.stats.effectiveMaxHeightMm,
    bitDepth
  );
  const { bytes } = await encodeExactSizeHeightmapPng(
    result,
    bitDepth,
    depthMode,
    targetDimensions?.width,
    targetDimensions?.height
  );
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  downloadBlob(new Blob([copy], { type: 'image/png' }), filename);
  return filename;
}
