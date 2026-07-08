/**
 * Promise-based client for the simulation worker. One shared module worker;
 * requests are correlated by requestId.
 */
import type {
  BuildResponse,
  ParseResponse,
  SimulateResponse,
  WorkerRequest,
  WorkerResponse,
} from './protocol';

type Pending = {
  resolve: (response: WorkerResponse) => void;
  reject: (error: Error) => void;
};

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./simulationWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const entry = pending.get(response.requestId);
      if (!entry) return;
      pending.delete(response.requestId);
      if (response.type === 'error') entry.reject(new Error(response.message));
      else entry.resolve(response);
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Simulation worker crashed');
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
    };
  }
  return worker;
}

type RequestWithoutId =
  | Omit<Extract<WorkerRequest, { type: 'parse' }>, 'requestId'>
  | Omit<Extract<WorkerRequest, { type: 'build' }>, 'requestId'>
  | Omit<Extract<WorkerRequest, { type: 'simulate' }>, 'requestId'>;

function call<T extends WorkerResponse>(request: RequestWithoutId): Promise<T> {
  const requestId = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(requestId, { resolve: resolve as (r: WorkerResponse) => void, reject });
    getWorker().postMessage({ ...request, requestId });
  });
}

export function parseInWorker(
  uploadId: string,
  files: { name: string; content: string }[],
): Promise<ParseResponse> {
  return call<ParseResponse>({ type: 'parse', uploadId, files });
}

export function buildInWorker(
  uploadId: string,
  mapping: ParseResponse['suggestedMapping'],
  timezone: string,
): Promise<BuildResponse> {
  return call<BuildResponse>({ type: 'build', uploadId, mapping, timezone });
}

export function simulateInWorker(
  args: Omit<Extract<WorkerRequest, { type: 'simulate' }>, 'type' | 'requestId'>,
): Promise<SimulateResponse> {
  return call<SimulateResponse>({ type: 'simulate', ...args });
}
