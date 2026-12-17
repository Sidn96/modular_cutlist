import type { EngineResult, PlanInput, PlanOutput } from '@panelura/contracts';
import type { EngineRequest, EngineResponse } from './protocol';

export interface PlanResult {
  /** Generation of the input this result belongs to. */
  gen: number;
  result: EngineResult<PlanOutput>;
  ms: number;
}

interface WorkerLike {
  postMessage(msg: EngineRequest): void;
  onmessage: ((e: MessageEvent<EngineResponse>) => void) | null;
  terminate(): void;
}

/**
 * Runs the Rust engine in a Web Worker so the UI thread never blocks.
 * Only the newest input matters: while the worker is busy, newer requests
 * replace any queued one, and results for stale generations are dropped.
 */
export class EngineClient {
  private worker: WorkerLike;
  private busy = false;
  private queued: EngineRequest | null = null;
  private latest = 0;

  constructor(
    private readonly onResult: (r: PlanResult) => void,
    makeWorker: () => WorkerLike = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
  ) {
    this.worker = makeWorker();
    this.worker.onmessage = (e) => {
      this.busy = false;
      if (e.data.id === this.latest) this.onResult({ gen: e.data.id, result: e.data.result, ms: e.data.ms });
      this.flush();
    };
  }

  /** Returns the generation number assigned to this input. */
  request(input: PlanInput): number {
    this.latest += 1;
    this.queued = { id: this.latest, input };
    this.flush();
    return this.latest;
  }

  private flush() {
    if (this.busy || !this.queued) return;
    this.busy = true;
    this.worker.postMessage(this.queued);
    this.queued = null;
  }

  dispose() {
    this.worker.terminate();
  }
}
