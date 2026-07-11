/**
 * Typed request/response protocol between the UI thread and the simulation
 * worker. Discriminated unions keep both sides honest at compile time.
 */
import type {
  DataWarning,
  EntityMapping,
  EntityStats,
  IntervalRow,
  Strategy,
  Tariff,
} from '../domain/schema';
import type { SimulationRunOutput } from '../domain/simulationEngine';

export interface ParseRequest {
  type: 'parse';
  requestId: number;
  /** Identifies this batch inside the worker for later `build` requests. */
  batchId: string;
  files: { name: string; content: string }[];
}

export interface BuildRequest {
  type: 'build';
  requestId: number;
  /**
   * Assignment values are qualified `batchId::entityId` keys, so the batches
   * they resolve to can be a mix of any previously-parsed batches — not just
   * the most recently parsed one.
   */
  mapping: EntityMapping;
  timezone: string;
}

export interface SimulateRequest {
  type: 'simulate';
  requestId: number;
  rows: IntervalRow[];
  strategy: Strategy;
  tariff: Tariff;
  timezone: string;
  /** Wholesale 'builtin' price source resolves inside the worker. */
  useBuiltinPrices: boolean;
}

export type WorkerRequest = ParseRequest | BuildRequest | SimulateRequest;

export interface ParseResponse {
  type: 'parsed';
  requestId: number;
  batchId: string;
  stats: EntityStats[];
  warnings: DataWarning[];
  totalRows: number;
  entityIds: string[];
}

export interface BuildResponse {
  type: 'built';
  requestId: number;
  rows: IntervalRow[];
  warnings: DataWarning[];
}

export interface SimulateResponse {
  type: 'simulated';
  requestId: number;
  output: SimulationRunOutput;
}

export interface ErrorResponse {
  type: 'error';
  requestId: number;
  message: string;
}

export type WorkerResponse = ParseResponse | BuildResponse | SimulateResponse | ErrorResponse;
