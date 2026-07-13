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

/**
 * Full local-database snapshot for cross-device portability: every tariff,
 * strategy and dataset version, every simulation run (with its intervals),
 * and every persisted upload batch.
 */
export interface BackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  datasets: DatasetMeta[];
  datasetRows: DatasetRowsRecord[];
  tariffs: Tariff[];
  strategies: Strategy[];
  simulations: SimulationResult[];
  simulationIntervals: SimulationIntervalsRecord[];
  uploadBatches: UploadBatchRecord[];
}

export async function exportDatabase(): Promise<BackupPayload> {
  const [datasets, datasetRows, tariffs, strategies, simulations, simulationIntervals, uploadBatches] =
    await Promise.all([
      db.datasets.toArray(),
      db.datasetRows.toArray(),
      db.tariffs.toArray(),
      db.strategies.toArray(),
      db.simulations.toArray(),
      db.simulationIntervals.toArray(),
      db.uploadBatches.toArray(),
    ]);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    datasets,
    datasetRows,
    tariffs,
    strategies,
    simulations,
    simulationIntervals,
    uploadBatches,
  };
}

/**
 * Serialise a backup as an array of small JSON fragments rather than calling
 * `JSON.stringify` on the whole payload at once — a large local database
 * (long dataset histories, many simulation-interval runs) can otherwise
 * exceed the JS engine's max string length ("Invalid string length") when
 * everything is concatenated into a single string. `Blob` accepts an array
 * of parts and assembles the file without ever holding it all as one string.
 */
export function backupToBlobParts(payload: BackupPayload): BlobPart[] {
  const parts: BlobPart[] = [`{"schemaVersion":1,"exportedAt":${JSON.stringify(payload.exportedAt)}`];
  const arrayField = (name: string, items: unknown[]) => {
    parts.push(`,"${name}":[`);
    items.forEach((item, i) => {
      if (i > 0) parts.push(',');
      parts.push(JSON.stringify(item));
    });
    parts.push(']');
  };
  arrayField('datasets', payload.datasets);
  arrayField('datasetRows', payload.datasetRows);
  arrayField('tariffs', payload.tariffs);
  arrayField('strategies', payload.strategies);
  arrayField('simulations', payload.simulations);
  arrayField('simulationIntervals', payload.simulationIntervals);
  arrayField('uploadBatches', payload.uploadBatches);
  parts.push('}');
  return parts;
}

/** Validate that a parsed JSON value looks like a backup produced by `exportDatabase`. */
export function isBackupPayload(value: unknown): value is BackupPayload {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.schemaVersion === 1 &&
    Array.isArray(v.datasets) &&
    Array.isArray(v.datasetRows) &&
    Array.isArray(v.tariffs) &&
    Array.isArray(v.strategies) &&
    Array.isArray(v.simulations) &&
    Array.isArray(v.simulationIntervals) &&
    Array.isArray(v.uploadBatches)
  );
}

/**
 * Merge a backup into the local database. Entities are upserted by their
 * primary key, so importing onto a device that already has matching
 * IDs/versions overwrites those rows; everything else is added alongside
 * what's already there.
 */
export async function importDatabase(payload: BackupPayload): Promise<void> {
  await db.transaction(
    'rw',
    [db.datasets, db.datasetRows, db.tariffs, db.strategies, db.simulations, db.simulationIntervals, db.uploadBatches],
    async () => {
      await db.datasets.bulkPut(payload.datasets);
      await db.datasetRows.bulkPut(payload.datasetRows);
      await db.tariffs.bulkPut(payload.tariffs);
      await db.strategies.bulkPut(payload.strategies);
      await db.simulations.bulkPut(payload.simulations);
      await db.simulationIntervals.bulkPut(payload.simulationIntervals);
      await db.uploadBatches.bulkPut(payload.uploadBatches);
    },
  );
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
