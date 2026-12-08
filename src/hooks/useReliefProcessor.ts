import { useCallback, useEffect, useRef, useState } from 'react';
import { computeReliefHeightmap } from '../engine/depthPipeline';
import { resampleRgbaBilinear } from '../engine/mathUtils';
import type {
  ExportBitDepth,
  NeuralDepthBuffer,
  NeuralDepthStatus,
  ReliefParams,
  ReliefResult,
  SourceImageData,
} from '../types/relief';
import { downloadHeightmapPng } from '../utils/pngExport';
import { SAMPLE_IMAGES } from '../utils/sampleImages';
import type {
  NeuralWorkerRequest,
  NeuralWorkerResponse,
} from '../workers/neuralDepthWorker';
import type {
  ReliefWorkerRequest,
  ReliefWorkerResponse,
} from '../workers/reliefWorker';

const PREVIEW_MAX_DIM = 640;
const SOURCE_MAX_DIM = 4096;

export interface ExportReceipt {
  filename: string;
  width: number;
  height: number;
  maxHeightMm: number;
  bitDepth: ExportBitDepth;
}

export interface UseReliefProcessorReturn {
  source: SourceImageData | null;
  activeSampleId: string | null;
  result: ReliefResult | null;
  isProcessing: boolean;
  isExporting: boolean;
  neuralStatus: NeuralDepthStatus;
  neuralProgress: number;
  neuralMessage: string;
  error: string | null;
  loadImageFile: (file: File) => Promise<void>;
  loadSample: (sampleId: string) => void;
  exportHeightmapPng: (bitDepth: ExportBitDepth) => Promise<ExportReceipt | null>;
}

function fitDimensions(
  width: number,
  height: number,
  maxDim: number
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxDim) {
    return { width, height };
  }
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function resizeRgba(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) {
    return rgba;
  }
  return resampleRgbaBilinear(rgba, srcW, srcH, dstW, dstH);
}

function buildSourceData(
  name: string,
  originalWidth: number,
  originalHeight: number,
  width: number,
  height: number,
  rgba: Uint8ClampedArray
): SourceImageData {
  const preview = fitDimensions(width, height, PREVIEW_MAX_DIM);
  const previewRgba = resizeRgba(rgba, width, height, preview.width, preview.height);
  return {
    name,
    originalWidth,
    originalHeight,
    width,
    height,
    rgba,
    previewWidth: preview.width,
    previewHeight: preview.height,
    previewRgba,
  };
}

async function decodeImageFile(
  file: File
): Promise<{
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    try {
      const originalWidth = bitmap.width;
      const originalHeight = bitmap.height;
      const target = fitDimensions(originalWidth, originalHeight, SOURCE_MAX_DIM);
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize 2D canvas context to read image.');
      }
      ctx.drawImage(bitmap, 0, 0, target.width, target.height);
      const imgData = ctx.getImageData(0, 0, target.width, target.height);
      return {
        originalWidth,
        originalHeight,
        width: target.width,
        height: target.height,
        rgba: new Uint8ClampedArray(imgData.data),
      };
    } finally {
      bitmap.close();
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image file.'));
      el.src = objectUrl;
    });
    const originalWidth = img.naturalWidth || img.width;
    const originalHeight = img.naturalHeight || img.height;
    const target = fitDimensions(originalWidth, originalHeight, SOURCE_MAX_DIM);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context to read image.');
    }
    ctx.drawImage(img, 0, 0, target.width, target.height);
    const imgData = ctx.getImageData(0, 0, target.width, target.height);
    return {
      originalWidth,
      originalHeight,
      width: target.width,
      height: target.height,
      rgba: new Uint8ClampedArray(imgData.data),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function useReliefProcessor(params: ReliefParams): UseReliefProcessorReturn {
  const [source, setSource] = useState<SourceImageData | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null);
  const [result, setResult] = useState<ReliefResult | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [neuralDepth, setNeuralDepth] = useState<NeuralDepthBuffer | null>(null);
  const [neuralStatus, setNeuralStatus] = useState<NeuralDepthStatus>('idle');
  const [neuralProgress, setNeuralProgress] = useState<number>(0);
  const [neuralMessage, setNeuralMessage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const sourceVersionRef = useRef(0);
  const neuralSourceVersionRef = useRef(-1);
  const nextJobIdRef = useRef(1);
  const latestPreviewJobRef = useRef(0);
  const latestNeuralJobRef = useRef(0);

  const reliefWorkerRef = useRef<Worker | null>(null);
  const neuralWorkerRef = useRef<Worker | null>(null);
  const exportCallbacksRef = useRef<
    Map<number, { resolve: (res: ReliefResult) => void; reject: (err: Error) => void }>
  >(new Map());

  const ensureReliefWorker = useCallback((): Worker | null => {
    if (reliefWorkerRef.current) return reliefWorkerRef.current;
    if (typeof Worker === 'undefined') return null;

    const worker = new Worker(
      new URL('../workers/reliefWorker.ts', import.meta.url),
      { type: 'module' }
    );

    worker.onmessage = (event: MessageEvent<ReliefWorkerResponse>) => {
      const msg = event.data;
      const pendingExport = exportCallbacksRef.current.get(msg.jobId);
      if (pendingExport) {
        exportCallbacksRef.current.delete(msg.jobId);
        if (msg.type === 'result') {
          pendingExport.resolve(msg.result);
        } else {
          pendingExport.reject(new Error(msg.error));
        }
        return;
      }

      if (msg.jobId !== latestPreviewJobRef.current) {
        return;
      }

      if (msg.type === 'result') {
        setResult(msg.result);
        setError(null);
      } else {
        setError(msg.error);
      }
      setIsProcessing(false);
    };

    worker.onerror = (event: ErrorEvent) => {
      setError(event.message || 'Relief worker failed.');
      setIsProcessing(false);
      for (const [, pending] of exportCallbacksRef.current) {
        pending.reject(new Error(event.message || 'Relief worker failed.'));
      }
      exportCallbacksRef.current.clear();
    };

    reliefWorkerRef.current = worker;
    return worker;
  }, []);

  const ensureNeuralWorker = useCallback((): Worker | null => {
    if (neuralWorkerRef.current) return neuralWorkerRef.current;
    if (typeof Worker === 'undefined') return null;

    const worker = new Worker(
      new URL('../workers/neuralDepthWorker.ts', import.meta.url),
      { type: 'module' }
    );

    worker.onmessage = (event: MessageEvent<NeuralWorkerResponse>) => {
      const msg = event.data;
      if (msg.jobId !== latestNeuralJobRef.current) {
        return;
      }
      if (msg.type === 'status') {
        setNeuralStatus(msg.status);
        setNeuralProgress(msg.progress);
        setNeuralMessage(msg.message);
      } else if (msg.type === 'result') {
        setNeuralDepth(msg.depth);
        neuralSourceVersionRef.current = sourceVersionRef.current;
        setNeuralStatus('ready');
        setNeuralProgress(100);
        setNeuralMessage(`AI depth ready (${msg.depth.backend.toUpperCase()})`);
      } else if (msg.type === 'error') {
        setNeuralStatus('error');
        setNeuralProgress(0);
        setNeuralMessage(msg.error);
      }
    };

    worker.onerror = (event: ErrorEvent) => {
      setNeuralStatus('error');
      setNeuralProgress(0);
      setNeuralMessage(event.message || 'AI depth worker failed.');
    };

    neuralWorkerRef.current = worker;
    return worker;
  }, []);

  // Cleanup workers on unmount
  useEffect(() => {
    return () => {
      reliefWorkerRef.current?.terminate();
      reliefWorkerRef.current = null;
      neuralWorkerRef.current?.terminate();
      neuralWorkerRef.current = null;
    };
  }, []);

  const loadSample = useCallback((sampleId: string) => {
    const sample =
      SAMPLE_IMAGES.find((item) => item.id === sampleId) ?? SAMPLE_IMAGES[0];
    if (!sample) return;

    try {
      const buffer = sample.generateRgba(640, 440);
      sourceVersionRef.current += 1;
      neuralSourceVersionRef.current = -1;
      latestNeuralJobRef.current = 0;
      setNeuralDepth(null);
      setNeuralStatus('idle');
      setNeuralProgress(0);
      setNeuralMessage('');
      setError(null);
      setActiveSampleId(sample.id);
      setSource(
        buildSourceData(
          sample.label,
          buffer.width,
          buffer.height,
          buffer.width,
          buffer.height,
          buffer.rgba
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadImageFile = useCallback(async (file: File) => {
    try {
      setError(null);
      const decoded = await decodeImageFile(file);
      sourceVersionRef.current += 1;
      neuralSourceVersionRef.current = -1;
      latestNeuralJobRef.current = 0;
      setNeuralDepth(null);
      setNeuralStatus('idle');
      setNeuralProgress(0);
      setNeuralMessage('');
      setActiveSampleId(null);
      setSource(
        buildSourceData(
          file.name,
          decoded.originalWidth,
          decoded.originalHeight,
          decoded.width,
          decoded.height,
          decoded.rgba
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // Load default sample on mount
  useEffect(() => {
    loadSample('mountain-ridge');
  }, [loadSample]);

  // Trigger AI depth estimation when depthMode === 'ai-depth'
  useEffect(() => {
    if (params.depthMode !== 'ai-depth' || !source) {
      return;
    }
    if (neuralSourceVersionRef.current === sourceVersionRef.current && neuralDepth) {
      return;
    }

    const worker = ensureNeuralWorker();
    if (!worker) {
      setNeuralStatus('error');
      setNeuralMessage('Web Workers are unavailable for AI Depth.');
      return;
    }

    const jobId = nextJobIdRef.current++;
    latestNeuralJobRef.current = jobId;
    setNeuralStatus('downloading');
    setNeuralProgress(0);
    setNeuralMessage('Starting AI depth model...');

    const req: NeuralWorkerRequest = {
      jobId,
      rgba: source.previewRgba,
      width: source.previewWidth,
      height: source.previewHeight,
    };
    worker.postMessage(req);
  }, [params.depthMode, source, neuralDepth, ensureNeuralWorker]);

  // Compute live preview heightmap when source, params, or neuralDepth updates
  useEffect(() => {
    if (!source) return;

    const activeNeuralDepth =
      neuralSourceVersionRef.current === sourceVersionRef.current ? neuralDepth : null;
    const worker = ensureReliefWorker();
    const jobId = nextJobIdRef.current++;
    latestPreviewJobRef.current = jobId;
    setIsProcessing(true);

    if (!worker) {
      try {
        const syncResult = computeReliefHeightmap(
          source.previewRgba,
          source.previewWidth,
          source.previewHeight,
          params,
          activeNeuralDepth
        );
        setResult(syncResult);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    const req: ReliefWorkerRequest = {
      jobId,
      rgba: source.previewRgba,
      width: source.previewWidth,
      height: source.previewHeight,
      params,
      neuralDepth: activeNeuralDepth,
    };
    worker.postMessage(req);
  }, [source, params, neuralDepth, ensureReliefWorker]);

  const exportHeightmapPng = useCallback(
    async (bitDepth: ExportBitDepth): Promise<ExportReceipt | null> => {
      if (!source) return null;

      setIsExporting(true);
      setError(null);

      try {
        const activeNeuralDepth =
          neuralSourceVersionRef.current === sourceVersionRef.current ? neuralDepth : null;

        const worker = ensureReliefWorker();
        let exportResult: ReliefResult;

        if (worker) {
          const jobId = nextJobIdRef.current++;
          exportResult = await new Promise<ReliefResult>((resolve, reject) => {
            exportCallbacksRef.current.set(jobId, { resolve, reject });
            const req: ReliefWorkerRequest = {
              jobId,
              rgba: source.rgba,
              width: source.width,
              height: source.height,
              params,
              neuralDepth: activeNeuralDepth,
            };
            worker.postMessage(req);
          });
        } else {
          exportResult = computeReliefHeightmap(
            source.rgba,
            source.width,
            source.height,
            params,
            activeNeuralDepth
          );
        }

        const filename = await downloadHeightmapPng(
          exportResult,
          source.name,
          bitDepth,
          params.depthMode,
          { width: source.originalWidth, height: source.originalHeight }
        );

        return {
          filename,
          width: source.originalWidth,
          height: source.originalHeight,
          maxHeightMm: exportResult.stats.effectiveMaxHeightMm,
          bitDepth,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        return null;
      } finally {
        setIsExporting(false);
      }
    },
    [source, params, neuralDepth, ensureReliefWorker]
  );

  return {
    source,
    activeSampleId,
    result,
    isProcessing,
    isExporting,
    neuralStatus,
    neuralProgress,
    neuralMessage,
    error,
    loadImageFile,
    loadSample,
    exportHeightmapPng,
  };
}
