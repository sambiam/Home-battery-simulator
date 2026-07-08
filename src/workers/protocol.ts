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
  /** Identifies the parsed upload inside the worker for a later `build`. */
  uploadId: string;
  files: { name: string; content: string }[];
}

export interface BuildRequest {
  type: 'build';
  requestId: number;
  uploadId: string;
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
  uploadId: string;
  stats: EntityStats[];
  warnings: DataWarning[];
  totalRows: number;
  entityIds: string[];
  suggestedMapping: EntityMapping;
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
