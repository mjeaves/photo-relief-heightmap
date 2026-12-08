import { describe, expect, it } from 'vitest';
import {
  buildHeightmapFilename,
  crc32,
  encodeExactSizeHeightmapPng,
  encodeGrayscaleHeightmapPng,
} from '../pngExport';
import type { ReliefResult } from '../../types/relief';

interface ParsedChunk {
  type: string;
  data: Uint8Array;
  crc: number;
  computedCrc: number;
}

function parsePngChunks(bytes: Uint8Array): ParsedChunk[] {
  const chunks: ParsedChunk[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;

  while (offset < bytes.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    const crc = view.getUint32(offset + 8 + length, false);
    const computedCrc = crc32(bytes, offset + 4, 4 + length);
    chunks.push({ type, data, crc, computedCrc });
    offset += 12 + length;
  }

  return chunks;
}

async function zlibInflate(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy).then(() => writer.close());

  const reader = ds.readable.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      parts.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function decodeTextChunk(data: Uint8Array): { keyword: string; value: string } {
  const sep = data.indexOf(0);
  const decoder = new TextDecoder('latin1');
  return {
    keyword: decoder.decode(data.subarray(0, sep)),
    value: decoder.decode(data.subarray(sep + 1)),
  };
}

describe('pngExport', () => {
  it('encodes a valid 16-bit single-channel grayscale PNG with pHYs, tEXt, IDAT, IEND, and valid CRC32', async () => {
    const width = 4;
    const height = 3;
    const heights = new Float32Array([
      0.0, 0.25, 0.5, 1.0,
      0.1, 0.4, 0.7, 0.9,
      0.0, 0.5, 0.75, 1.0,
    ]);

    const png = await encodeGrayscaleHeightmapPng(heights, width, height, {
      bitDepth: 16,
      effectiveMaxHeightMm: 2.0,
      minHeightMm: 0.0,
      physicalWidthMm: 100,
      physicalHeightMm: 75,
      depthMode: 'sculptural',
    });

    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    const chunks = parsePngChunks(png);
    for (const chunk of chunks) {
      expect(chunk.crc).toBe(chunk.computedCrc);
    }

    const ihdr = chunks[0];
    expect(ihdr.type).toBe('IHDR');
    const ihdrView = new DataView(ihdr.data.buffer, ihdr.data.byteOffset, ihdr.data.byteLength);
    expect(ihdrView.getUint32(0, false)).toBe(width);
    expect(ihdrView.getUint32(4, false)).toBe(height);
    expect(ihdr.data[8]).toBe(16);
    expect(ihdr.data[9]).toBe(0); // Grayscale

    const phys = chunks.find((c) => c.type === 'pHYs');
    expect(phys).toBeDefined();
    const physView = new DataView(phys!.data.buffer, phys!.data.byteOffset, phys!.data.byteLength);
    expect(physView.getUint32(0, false)).toBe(40); // 4 px / 0.1m = 40 px/m
    expect(physView.getUint32(4, false)).toBe(40); // 3 px / 0.075m = 40 px/m
    expect(phys!.data[8]).toBe(1);

    const textEntries = new Map(
      chunks
        .filter((c) => c.type === 'tEXt')
        .map((c) => {
          const parsed = decodeTextChunk(c.data);
          return [parsed.keyword, parsed.value] as const;
        })
    );
    expect(textEntries.get('Software')).toBe('ReliefMap Studio');
    expect(textEntries.get('MaxHeightMm')).toBe('2.000');
    expect(textEntries.get('MinHeightMm')).toBe('0.000');
    expect(textEntries.get('PhysicalWidthMm')).toBe('100.00');
    expect(textEntries.get('PhysicalHeightMm')).toBe('75.00');
    expect(textEntries.get('BitDepth')).toBe('16');
    expect(textEntries.get('DepthMode')).toBe('sculptural');

    const idat = chunks.find((c) => c.type === 'IDAT');
    expect(idat).toBeDefined();
    const inflated = await zlibInflate(idat!.data);
    expect(inflated.length).toBe((1 + width * 2) * height);
    expect(inflated[0]).toBe(0); // filter byte
    // Pixel (0,0) = 0 -> 0x0000
    expect((inflated[1] << 8) | inflated[2]).toBe(0);
    // Pixel (3,0) = 1.0 -> 0xFFFF
    expect((inflated[7] << 8) | inflated[8]).toBe(65535);

    expect(chunks[chunks.length - 1].type).toBe('IEND');
    expect(chunks[chunks.length - 1].data.length).toBe(0);
  });

  it('encodes a valid 8-bit grayscale PNG with exact quantized values', async () => {
    const width = 3;
    const height = 2;
    const heights = new Float32Array([0.0, 0.5, 1.0, 0.25, 0.75, 1.0]);

    const png = await encodeGrayscaleHeightmapPng(heights, width, height, {
      bitDepth: 8,
      effectiveMaxHeightMm: 5.5,
      physicalWidthMm: 120,
    });

    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const chunks = parsePngChunks(png);
    for (const chunk of chunks) {
      expect(chunk.crc).toBe(chunk.computedCrc);
    }

    const ihdr = chunks[0];
    expect(ihdr.type).toBe('IHDR');
    expect(ihdr.data[8]).toBe(8);
    expect(ihdr.data[9]).toBe(0);

    const textEntries = new Map(
      chunks
        .filter((c) => c.type === 'tEXt')
        .map((c) => {
          const parsed = decodeTextChunk(c.data);
          return [parsed.keyword, parsed.value] as const;
        })
    );
    expect(textEntries.get('MaxHeightMm')).toBe('5.500');
    expect(textEntries.get('BitDepth')).toBe('8');

    const idat = chunks.find((c) => c.type === 'IDAT');
    const inflated = await zlibInflate(idat!.data);
    expect(inflated.length).toBe((1 + width) * height);
    expect(inflated[1]).toBe(0);
    expect(inflated[2]).toBe(128);
    expect(inflated[3]).toBe(255);
  });

  it('formats clean filenames via buildHeightmapFilename', () => {
    expect(buildHeightmapFilename('Mountain Ridge.png', 2.0, 16)).toBe(
      'mountain-ridge_heightmap_2mm_16bit.png'
    );
    expect(buildHeightmapFilename('My Photo (1).jpg', 8.5, 8)).toBe(
      'my-photo-1_heightmap_8.5mm_8bit.png'
    );
  });

  it('exports PNG with exact uploaded WxH dimensions via encodeExactSizeHeightmapPng', async () => {
    const procW = 64;
    const procH = 48;
    const uploadW = 96;
    const uploadH = 72;
    const heightNormalized = new Float32Array(procW * procH);
    for (let i = 0; i < heightNormalized.length; i++) {
      heightNormalized[i] = (i % procW) / (procW - 1);
    }

    const mockResult: ReliefResult = {
      width: procW,
      height: procH,
      sourceRgba: new Uint8ClampedArray(procW * procH * 4),
      heightNormalized,
      heightMm: new Float32Array(procW * procH),
      histogram: new Array(32).fill(0),
      stats: {
        minMm: 0,
        meanMm: 1,
        peakMm: 2,
        effectiveMaxHeightMm: 2.0,
        physicalWidthMm: 100,
        physicalHeightMm: 75,
        computeMs: 1,
      },
    };

    const { bytes, width, height } = await encodeExactSizeHeightmapPng(
      mockResult,
      16,
      'ai-depth',
      uploadW,
      uploadH
    );

    expect(width).toBe(uploadW);
    expect(height).toBe(uploadH);

    const chunks = parsePngChunks(bytes);
    for (const chunk of chunks) {
      expect(chunk.crc).toBe(chunk.computedCrc);
    }
    const ihdr = chunks[0];
    const ihdrView = new DataView(ihdr.data.buffer, ihdr.data.byteOffset, ihdr.data.byteLength);
    expect(ihdrView.getUint32(0, false)).toBe(uploadW);
    expect(ihdrView.getUint32(4, false)).toBe(uploadH);
    expect(ihdr.data[8]).toBe(16);
    expect(ihdr.data[9]).toBe(0);

    const phys = chunks.find((c) => c.type === 'pHYs');
    expect(phys).toBeDefined();
    const physView = new DataView(phys!.data.buffer, phys!.data.byteOffset, phys!.data.byteLength);
    expect(physView.getUint32(0, false)).toBe(960); // 96 px / 0.1m
    expect(physView.getUint32(4, false)).toBe(960); // 72 px / 0.075m
  });
});
