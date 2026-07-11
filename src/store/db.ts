/**
 * Local-first persistence via Dexie/IndexedDB.
 *
 * Versioned entities (tariffs, strategies, datasets) are keyed by
 * [id+version] — every version is its own immutable row. Simulation results
 * store their summaries in `simulations` and the (large) per-interval stream
 * as a single blob row in `simulationIntervals`, which keeps list queries
 * fast.
 */
import Dexie, { type Table } from 'dexie';
import type {
  DatasetMeta,
  IntervalRow,
  SimulatedInterval,
  SimulationResult,
  Strategy,
  Tariff,
  VersionRef,
} from '../domain/schema';
import { versionKey } from '../domain/schema';
import { DEFAULT_STRATEGIES } from '../domain/defaults';
import { DEFAULT_TARIFFS } from '../domain/defaults';

export interface DatasetRowsRecord {
  /** versionKey of the dataset: `${id}@${version}`. */
  key: string;
  rows: IntervalRow[];
}

export interface SimulationIntervalsRecord {
  simulationId: string;
  intervals: SimulatedInterval[];
}

/** A persisted upload's raw CSV content, kept so its entities stay selectable across reloads. */
export interface UploadBatchRecord {
  batchId: string;
  label: string;
  createdAt: string;
  files: { name: string; content: string }[];
}

export class AppDatabase extends Dexie {
  datasets!: Table<DatasetMeta, [string, number]>;
  datasetRows!: Table<DatasetRowsRecord, string>;
  tariffs!: Table<Tariff, [string, number]>;
  strategies!: Table<Strategy, [string, number]>;
  simulations!: Table<SimulationResult, string>;
  simulationIntervals!: Table<SimulationIntervalsRecord, string>;
  uploadBatches!: Table<UploadBatchRecord, string>;

  constructor() {
    super('home-battery-simulator');
    this.version(1).stores({
      datasets: '[id+version], id, createdAt',
      datasetRows: 'key',
      tariffs: '[id+version], id, createdAt',
      strategies: '[id+version], id, createdAt',
      simulations: 'simulationId, runAt',
      simulationIntervals: 'simulationId',
    });
    this.version(2).stores({
      datasets: '[id+version], id, createdAt',
      datasetRows: 'key',
      tariffs: '[id+version], id, createdAt',
      strategies: '[id+version], id, createdAt',
      simulations: 'simulationId, runAt',
      simulationIntervals: 'simulationId',
      uploadBatches: 'batchId, createdAt',
    });
  }
}

export const db = new AppDatabase();

/** Seed example tariffs/strategies once (idempotent via deterministic ids). */
export async function seedDefaults(): Promise<void> {
  await db.transaction('rw', db.tariffs, db.strategies, async () => {
    for (const tariff of DEFAULT_TARIFFS) {
      const existing = await db.tariffs.where('id').equals(tariff.id).count();
      if (existing === 0) await db.tariffs.put(tariff);
    }
    for (const strategy of DEFAULT_STRATEGIES) {
      const existing = await db.strategies.where('id').equals(strategy.id).count();
      if (existing === 0) await db.strategies.put(strategy);
    }
  });
}

/** Latest version of each logical entity in a versioned table. */
export async function latestVersions<T extends { id: string; version: number }>(
  table: Table<T, [string, number]>,
): Promise<T[]> {
  const all = await table.toArray();
  const latest = new Map<string, T>();
  for (const item of all) {
    const current = latest.get(item.id);
    if (!current || item.version > current.version) latest.set(item.id, item);
  }
  return [...latest.values()];
}

export async function allVersionsOf<T extends { id: string; version: number }>(
  table: Table<T, [string, number]>,
  id: string,
): Promise<T[]> {
  const versions = await table.where('id').equals(id).toArray();
  return versions.sort((a, b) => b.version - a.version);
}

/**
 * Mark the exact entity versions used by a completed simulation as locked.
 * From this point on, edits to them become new versions.
 */
export async function lockVersions(refs: {
  tariff: VersionRef;
  strategy: VersionRef;
  dataset: VersionRef;
}): Promise<void> {
  await db.transaction('rw', db.tariffs, db.strategies, db.datasets, async () => {
    await db.tariffs.update([refs.tariff.id, refs.tariff.version], { locked: true });
    await db.strategies.update([refs.strategy.id, refs.strategy.version], { locked: true });
    await db.datasets.update([refs.dataset.id, refs.dataset.version], { locked: true });
  });
}

export async function saveDataset(meta: DatasetMeta, rows: IntervalRow[]): Promise<void> {
  await db.transaction('rw', db.datasets, db.datasetRows, async () => {
    await db.datasets.put(meta);
    await db.datasetRows.put({ key: versionKey(meta), rows });
  });
}

export async function loadDatasetRows(ref: VersionRef): Promise<IntervalRow[] | null> {
  const record = await db.datasetRows.get(versionKey(ref));
  return record?.rows ?? null;
}

export async function saveSimulation(
  result: SimulationResult,
  intervals: SimulatedInterval[],
): Promise<void> {
  await db.transaction('rw', db.simulations, db.simulationIntervals, async () => {
    await db.simulations.put(result);
    await db.simulationIntervals.put({ simulationId: result.simulationId, intervals });
  });
  await lockVersions({
    tariff: result.tariffRef,
    strategy: result.strategyRef,
    dataset: result.datasetRef,
  });
}

export async function loadSimulationIntervals(simulationId: string): Promise<SimulatedInterval[] | null> {
  const record = await db.simulationIntervals.get(simulationId);
  return record?.intervals ?? null;
}

export async function deleteSimulation(simulationId: string): Promise<void> {
  await db.transaction('rw', db.simulations, db.simulationIntervals, async () => {
    await db.simulations.delete(simulationId);
    await db.simulationIntervals.delete(simulationId);
  });
}

export async function deleteDataset(ref: VersionRef): Promise<void> {
  await db.transaction('rw', db.datasets, db.datasetRows, async () => {
    await db.datasets.delete([ref.id, ref.version]);
    await db.datasetRows.delete(versionKey(ref));
  });
}

export async function saveUploadBatch(record: UploadBatchRecord): Promise<void> {
  await db.uploadBatches.put(record);
}

export async function listUploadBatches(): Promise<UploadBatchRecord[]> {
  return db.uploadBatches.orderBy('createdAt').toArray();
}

export async function deleteUploadBatch(batchId: string): Promise<void> {
  await db.uploadBatches.delete(batchId);
}
