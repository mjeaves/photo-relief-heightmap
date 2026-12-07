import {
  env,
  pipeline,
  RawImage,
  type DepthEstimationPipeline,
} from '@huggingface/transformers';
import type { NeuralDepthBuffer, NeuralDepthStatus } from '../types/relief';

const MODEL_ID = 'onnx-community/depth-anything-v2-small';

export interface NeuralWorkerRequest {
  jobId: number;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export type NeuralWorkerResponse =
  | {
      type: 'status';
      jobId: number;
      status: NeuralDepthStatus;
      progress: number;
      message: string;
    }
  | {
      type: 'result';
      jobId: number;
      depth: NeuralDepthBuffer;
    }
  | {
      type: 'error';
      jobId: number;
      error: string;
    };

interface ProgressPayload {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<NeuralWorkerRequest>) => void) | null;
  postMessage: (message: NeuralWorkerResponse, transfer?: Transferable[]) => void;
};

let cachedEstimator: DepthEstimationPipeline | null = null;
let cachedBackend: 'webgpu' | 'wasm' = 'wasm';
let initPromise: Promise<{
  estimator: DepthEstimationPipeline;
  backend: 'webgpu' | 'wasm';
}> | null = null;

function postStatus(
  jobId: number,
  status: NeuralDepthStatus,
  progress: number,
  message: string
): void {
  ctx.postMessage({ type: 'status', jobId, status, progress, message });
}

async function hasWebGpuSupport(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav?.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}

async function loadDepthPipeline(
  jobId: number
): Promise<{ estimator: DepthEstimationPipeline; backend: 'webgpu' | 'wasm' }> {
  if (cachedEstimator) {
    return { estimator: cachedEstimator, backend: cachedBackend };
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    env.allowLocalModels = false;

    const onnxWasm = env.backends?.onnx?.wasm;
    if (onnxWasm) {
      onnxWasm.numThreads = self.crossOriginIsolated
        ? Math.min(4, self.navigator?.hardwareConcurrency || 2)
        : 1;
      onnxWasm.proxy = false;
    }

    const progressCallback = (info: ProgressPayload) => {
      const pct =
        typeof info.progress === 'number' && Number.isFinite(info.progress)
          ? Math.max(0, Math.min(100, info.progress))
          : info.loaded && info.total
            ? Math.max(0, Math.min(100, (info.loaded / info.total) * 100))
            : 0;
      const fileLabel = info.file ? ` (${info.file.split('/').pop()})` : '';
      postStatus(
        jobId,
        'downloading',
        pct,
        `Loading Depth Anything V2${fileLabel}...`
      );
    };

    const tryCreate = async (
      device: 'webgpu' | 'wasm',
      dtype?: 'fp16' | 'q8'
    ) => {
      const options: Record<string, unknown> = {
        device,
        progress_callback: progressCallback,
      };
      if (dtype) {
        options.dtype = dtype;
      }
      const instance = await pipeline('depth-estimation', MODEL_ID, options);
      return instance as unknown as DepthEstimationPipeline;
    };

    const webgpuAvailable = await hasWebGpuSupport();
    if (webgpuAvailable) {
      postStatus(jobId, 'downloading', 5, 'Initializing WebGPU depth model...');
      for (const dtype of ['fp16', undefined] as const) {
        try {
          const estimator = await tryCreate('webgpu', dtype);
          cachedEstimator = estimator;
          cachedBackend = 'webgpu';
          return { estimator, backend: 'webgpu' as const };
        } catch {
          // Try next WebGPU dtype or fallback to WASM
        }
      }
    }

    postStatus(jobId, 'downloading', 5, 'Initializing WASM depth model...');
    try {
      const estimator = await tryCreate('wasm', 'q8');
      cachedEstimator = estimator;
      cachedBackend = 'wasm';
      return { estimator, backend: 'wasm' as const };
    } catch {
      const estimator = await tryCreate('wasm');
      cachedEstimator = estimator;
      cachedBackend = 'wasm';
      return { estimator, backend: 'wasm' as const };
    }
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

function normalizeDepthTensor(
  raw: ArrayLike<number>,
  width: number,
  height: number
): Float32Array {
  const len = width * height;
  const out = new Float32Array(len);
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (let i = 0; i < len && i < raw.length; i++) {
    const v = raw[i];
    if (Number.isFinite(v)) {
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }

  const span = maxVal - minVal;
  if (!Number.isFinite(span) || span <= 1e-7) {
    return out;
  }

  for (let i = 0; i < len && i < raw.length; i++) {
    const v = raw[i];
    out[i] = Number.isFinite(v) ? (v - minVal) / span : 0;
  }
  return out;
}

ctx.onmessage = async (event: MessageEvent<NeuralWorkerRequest>) => {
  const { jobId, rgba, width, height } = event.data;

  try {
    const { estimator, backend } = await loadDepthPipeline(jobId);

    postStatus(
      jobId,
      'inferring',
      92,
      `Estimating AI depth (${backend.toUpperCase()})...`
    );

    const image = new RawImage(rgba, width, height, 4);
    const output = await estimator(image);
    const tensor = output.predicted_depth;
    const dims = tensor.dims;
    const outHeight = dims.length >= 2 ? dims[dims.length - 2] : height;
    const outWidth = dims.length >= 1 ? dims[dims.length - 1] : width;
    const rawData = tensor.data as ArrayLike<number>;
    const normalized = normalizeDepthTensor(rawData, outWidth, outHeight);

    const depth: NeuralDepthBuffer = {
      data: normalized,
      width: outWidth,
      height: outHeight,
      backend,
    };

    postStatus(jobId, 'ready', 100, `AI depth ready (${backend.toUpperCase()})`);
    ctx.postMessage({ type: 'result', jobId, depth }, [depth.data.buffer]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    postStatus(jobId, 'error', 0, message);
    ctx.postMessage({ type: 'error', jobId, error: message });
  }
};
