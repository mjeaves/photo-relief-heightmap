import { computeReliefHeightmap } from '../engine/depthPipeline';
import type { NeuralDepthBuffer, ReliefParams, ReliefResult } from '../types/relief';

export interface ReliefWorkerRequest {
  jobId: number;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  params: ReliefParams;
  neuralDepth?: NeuralDepthBuffer | null;
}

export type ReliefWorkerResponse =
  | {
      type: 'result';
      jobId: number;
      result: ReliefResult;
    }
  | {
      type: 'error';
      jobId: number;
      error: string;
    };

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<ReliefWorkerRequest>) => void) | null;
  postMessage: (message: ReliefWorkerResponse, transfer?: Transferable[]) => void;
};

ctx.onmessage = (event: MessageEvent<ReliefWorkerRequest>) => {
  const { jobId, rgba, width, height, params, neuralDepth } = event.data;

  try {
    const result = computeReliefHeightmap(rgba, width, height, params, neuralDepth);
    const transfers: Transferable[] = [
      result.heightNormalized.buffer,
      result.heightMm.buffer,
    ];
    if (result.sourceRgba.buffer !== rgba.buffer) {
      transfers.push(result.sourceRgba.buffer);
    }
    ctx.postMessage({ type: 'result', jobId, result }, transfers);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    ctx.postMessage({ type: 'error', jobId, error: message });
  }
};
