/**
 * Application state (Zustand). This layer orchestrates the domain engines,
 * the worker and Dexie persistence — it contains no simulation or tariff
 * logic itself.
 */
import { create } from 'zustand';
import type {
  DatasetMeta,
  EntityBatchInfo,
  EntityMapping,
  IntervalRow,
  SimulatedInterval,
  SimulationResult,
  Strategy,
  Tariff,
  VersionMeta,
  VersionRef,
} from '../domain/schema';
import { versionKey } from '../domain/schema';
import { normalizeTariff } from '../domain/tariffMigration';
import { normalizeStrategy } from '../domain/strategyMigration';
import { autoDetectMapping, buildEntityPool, mergeMappings, pruneMapping } from '../domain/entityMapping';
import { DEFAULT_TIMEZONE, formatDisplayDate } from '../domain/time';
import {
  DEFAULT_BATCH_ID,
  DEFAULT_DATASET_FILE_NAME,
  DEFAULT_DATASET_NAME,
  DEFAULT_DATASET_URL,
} from '../data/defaultDataset';
import { ENGINE_VERSION } from '../domain/simulationEngine';
import { prepareEdit, duplicateEntity, createVersionMeta } from '../domain/versioning';
import { newId } from '../domain/units';
import {
  db,
  seedDefaults,
  latestVersions,
  allVersionsOf,
  saveDataset,
  loadDatasetRows,
  saveSimulation,
  loadSimulationIntervals,
  saveUploadBatch,
  listUploadBatches,
  deleteUploadBatch,
  deleteSimulation as dbDeleteSimulation,
  deleteDataset as dbDeleteDataset,
  exportDatabase,
  importDatabase,
  isBackupPayload,
  backupToBlobParts,
} from './db';
import { buildInWorker, parseInWorker, simulateInWorker } from '../workers/workerClient';

/** The batch currently being mapped in the EntityMapper — a view onto one EntityBatchInfo plus its in-progress mapping. */
export interface UploadState {
  batchId: string;
  fileNames: string[];
  totalRows: number;
  stats: EntityBatchInfo['stats'];
  warnings: EntityBatchInfo['warnings'];
  entityIds: string[];
  mapping: EntityMapping;
  /** True when this upload came from the bundled sample dataset, not a user file. */
  isDefault: boolean;
  /** Set when this upload is re-mapping an existing saved dataset rather than building a new one. */
  editingRef?: VersionRef;
  /** The dataset's name at the start of editing, used to prefill the name field. */
  editingName?: string;
}

/** Build the mapping for a batch that's about to become the active upload, folding in any previous in-progress choices. */
function deriveMapping(
  entityBatches: EntityBatchInfo[],
  batchId: string,
  previous: EntityMapping | undefined,
): EntityMapping {
  const pool = buildEntityPool(entityBatches, batchId);
  const suggested = autoDetectMapping(pool);
  return mergeMappings(suggested, previous ? pruneMapping(previous, pool) : undefined);
}

interface AppState {
  initialized: boolean;
  timezone: string;
  error: string | null;

  upload: UploadState | null;
  parsing: boolean;
  building: boolean;
  loadingDefault: boolean;

  /** Every entity source pooled for mapping: the default dataset plus every persisted upload. */
  entityBatches: EntityBatchInfo[];
  entityBatchesLoaded: boolean;
  loadingEntityBatches: boolean;

  datasets: DatasetMeta[];
  activeDatasetRef: VersionRef | null;
  activeRows: IntervalRow[] | null;

  tariffs: Tariff[];
  strategies: Strategy[];
  simulations: SimulationResult[];
  runningStrategyIds: string[];
  /** simulationId -> intervals, lazily loaded for inspection/compare. */
  intervalCache: Record<string, SimulatedInterval[]>;

  init(): Promise<void>;
  setTimezone(tz: string): void;
  setError(message: string | null): void;

  /** Loads the default dataset's entities and any persisted uploads into `entityBatches`. Idempotent per session. */
  ensureEntityBatchesLoaded(): Promise<void>;
  removeUploadBatch(batchId: string): Promise<void>;

  parseFiles(files: { name: string; content: string }[], isDefault?: boolean): Promise<void>;
  loadDefaultDataset(): Promise<void>;
  setMapping(mapping: EntityMapping): void;
  clearUpload(): Promise<void>;
  buildDataset(name: string): Promise<void>;
  selectDataset(ref: VersionRef): Promise<void>;
  removeDataset(ref: VersionRef): Promise<void>;
  editDataset(ref: VersionRef): Promise<void>;

  saveTariff(tariff: Tariff, changeNotes?: string): Promise<void>;
  duplicateTariff(tariff: Tariff): Promise<void>;
  removeTariff(id: string): Promise<void>;
  tariffVersions(id: string): Promise<Tariff[]>;

  saveStrategy(strategy: Strategy, changeNotes?: string): Promise<void>;
  duplicateStrategy(strategy: Strategy): Promise<void>;
  removeStrategy(id: string): Promise<void>;
  strategyVersions(id: string): Promise<Strategy[]>;

  runStrategy(strategyId: string): Promise<void>;
  runAllStrategies(): Promise<void>;
  removeSimulation(simulationId: string): Promise<void>;
  purgeOldRuns(): Promise<void>;
  getIntervals(simulationId: string): Promise<SimulatedInterval[] | null>;

  exportBackup(): Promise<void>;
  importBackup(file: File): Promise<void>;
}

async function refreshEntities(set: (partial: Partial<AppState>) => void): Promise<void> {
  const [rawTariffs, rawStrategies, datasets, simulations] = await Promise.all([
    latestVersions(db.tariffs),
    latestVersions(db.strategies),
    latestVersions(db.datasets),
    db.simulations.orderBy('runAt').reverse().toArray(),
  ]);
  const tariffs = rawTariffs.map(normalizeTariff);
  // Archived strategies (using rule fields/actions removed by schema changes) are
  // kept in storage for reference but never surfaced in the UI.
  const strategies = rawStrategies.map(normalizeStrategy).filter((s) => !s.archived);
  tariffs.sort((a, b) => a.name.localeCompare(b.name));
  strategies.sort((a, b) => a.name.localeCompare(b.name));
  datasets.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  set({ tariffs, strategies, datasets, simulations });
}

/** Re-parses every persisted upload batch plus the bundled default dataset, populating both the worker's cache and the pool. */
async function hydrateEntityBatches(): Promise<EntityBatchInfo[]> {
  const batches: EntityBatchInfo[] = [];

  const stored = await listUploadBatches();
  for (const record of stored) {
    try {
      const response = await parseInWorker(record.batchId, record.files);
      batches.push({
        batchId: record.batchId,
        label: record.label,
        isDefault: false,
        createdAt: record.createdAt,
        entityIds: response.entityIds,
        stats: response.stats,
        warnings: response.warnings,
        totalRows: response.totalRows,
      });
    } catch {
      // Corrupt/unreadable stored batch — skip it rather than blocking the rest.
    }
  }

  try {
    const res = await fetch(DEFAULT_DATASET_URL);
    if (res.ok) {
      const content = await res.text();
      const response = await parseInWorker(DEFAULT_BATCH_ID, [{ name: DEFAULT_DATASET_FILE_NAME, content }]);
      batches.push({
        batchId: DEFAULT_BATCH_ID,
        label: DEFAULT_DATASET_NAME,
        isDefault: true,
        createdAt: '',
        entityIds: response.entityIds,
        stats: response.stats,
        warnings: response.warnings,
        totalRows: response.totalRows,
      });
    }
  } catch {
    // Default sample dataset unreachable — non-fatal, it just won't be pooled.
  }

  return batches;
}

const TIMEZONE_STORAGE_KEY = 'hbs.timezone';

function loadStoredTimezone(): string {
  try {
    return localStorage.getItem(TIMEZONE_STORAGE_KEY) || DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  timezone: loadStoredTimezone(),
  error: null,
  upload: null,
  parsing: false,
  building: false,
  loadingDefault: false,
  entityBatches: [],
  entityBatchesLoaded: false,
  loadingEntityBatches: false,
  datasets: [],
  activeDatasetRef: null,
  activeRows: null,
  tariffs: [],
  strategies: [],
  simulations: [],
  runningStrategyIds: [],
  intervalCache: {},

  async init() {
    if (get().initialized) return;
    try {
      await seedDefaults();
      await refreshEntities(set);
      const datasets = get().datasets;
      if (datasets.length > 0) {
        await get().selectDataset({ id: datasets[0]!.id, version: datasets[0]!.version });
      }
      set({ initialized: true });
    } catch (error) {
      set({ error: `Failed to initialise: ${error instanceof Error ? error.message : error}` });
    }
  },

  setTimezone(timezone) {
    try {
      localStorage.setItem(TIMEZONE_STORAGE_KEY, timezone);
    } catch {
      // localStorage unavailable (private browsing etc.) — the choice just won't survive a reload.
    }
    set({ timezone });
  },

  setError(message) {
    set({ error: message });
  },

  async ensureEntityBatchesLoaded() {
    if (get().entityBatchesLoaded || get().loadingEntityBatches) return;
    set({ loadingEntityBatches: true });
    try {
      const batches = await hydrateEntityBatches();
      // Any batch already pooled this session (e.g. from a parse that happened
      // before hydration finished) takes priority over the hydrated copy.
      const known = new Set(get().entityBatches.map((b) => b.batchId));
      set({
        entityBatches: [...batches.filter((b) => !known.has(b.batchId)), ...get().entityBatches],
        entityBatchesLoaded: true,
      });
    } catch (error) {
      set({ error: `Failed to load previously uploaded sensors: ${error instanceof Error ? error.message : error}` });
    } finally {
      set({ loadingEntityBatches: false });
    }
  },

  async removeUploadBatch(batchId) {
    const batch = get().entityBatches.find((b) => b.batchId === batchId);
    if (!batch || batch.isDefault) return;
    if (get().upload?.batchId === batchId) return;
    await deleteUploadBatch(batchId);
    const entityBatches = get().entityBatches.filter((b) => b.batchId !== batchId);
    const upload = get().upload;
    set({
      entityBatches,
      upload: upload ? { ...upload, mapping: pruneMapping(upload.mapping, buildEntityPool(entityBatches)) } : upload,
    });
  },

  async parseFiles(files, isDefault = false) {
    set({ parsing: true, error: null });
    try {
      const batchId = isDefault ? DEFAULT_BATCH_ID : newId('batch');
      const response = await parseInWorker(batchId, files);
      const label = isDefault ? DEFAULT_DATASET_NAME : files.map((f) => f.name).join(', ');
      const createdAt = new Date().toISOString();
      const batch: EntityBatchInfo = {
        batchId,
        label,
        isDefault,
        createdAt,
        entityIds: response.entityIds,
        stats: response.stats,
        warnings: response.warnings,
        totalRows: response.totalRows,
      };
      if (!isDefault) {
        await saveUploadBatch({ batchId, label, createdAt, files });
      }
      const entityBatches = [...get().entityBatches.filter((b) => b.batchId !== batchId), batch];
      const previousUpload = get().upload;
      const mapping = deriveMapping(entityBatches, batchId, previousUpload?.mapping);
      // When adding files to an in-progress dataset edit, keep track of every
      // contributing file name rather than replacing it with just this batch's.
      const fileNames = previousUpload?.editingRef
        ? [...new Set([...previousUpload.fileNames, ...files.map((f) => f.name)])]
        : files.map((f) => f.name);
      set({
        entityBatches,
        upload: {
          batchId,
          fileNames,
          totalRows: response.totalRows,
          stats: response.stats,
          warnings: response.warnings,
          entityIds: response.entityIds,
          mapping,
          isDefault,
          editingRef: previousUpload?.editingRef,
          editingName: previousUpload?.editingName,
        },
      });
    } catch (error) {
      set({ error: `Failed to parse CSV: ${error instanceof Error ? error.message : error}` });
    } finally {
      set({ parsing: false });
    }
  },

  async loadDefaultDataset() {
    set({ loadingDefault: true, error: null });
    try {
      const cached = get().entityBatches.find((b) => b.batchId === DEFAULT_BATCH_ID);
      if (cached) {
        const entityBatches = get().entityBatches;
        const mapping = deriveMapping(entityBatches, DEFAULT_BATCH_ID, get().upload?.mapping);
        set({
          upload: {
            batchId: DEFAULT_BATCH_ID,
            fileNames: [DEFAULT_DATASET_FILE_NAME],
            totalRows: cached.totalRows,
            stats: cached.stats,
            warnings: cached.warnings,
            entityIds: cached.entityIds,
            mapping,
            isDefault: true,
          },
        });
      } else {
        const res = await fetch(DEFAULT_DATASET_URL);
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const content = await res.text();
        await get().parseFiles([{ name: DEFAULT_DATASET_FILE_NAME, content }], true);
      }
    } catch (error) {
      set({ error: `Failed to load default data: ${error instanceof Error ? error.message : error}` });
    } finally {
      set({ loadingDefault: false });
    }
  },

  setMapping(mapping) {
    const upload = get().upload;
    if (upload) set({ upload: { ...upload, mapping } });
  },

  async clearUpload() {
    const upload = get().upload;
    if (upload && !upload.isDefault) {
      await deleteUploadBatch(upload.batchId);
      set({ entityBatches: get().entityBatches.filter((b) => b.batchId !== upload.batchId) });
    }
    set({ upload: null });
  },

  async buildDataset(name) {
    const { upload, timezone } = get();
    if (!upload) return;
    set({ building: true, error: null });
    try {
      const response = await buildInWorker(upload.mapping, timezone);
      const fallbackName = name || `Dataset ${formatDisplayDate(new Date())}`;
      let base: VersionMeta;
      if (upload.editingRef) {
        const current = await db.datasets.get([upload.editingRef.id, upload.editingRef.version]);
        base = current ? prepareEdit(current, { name: fallbackName }).entity : createVersionMeta(fallbackName);
      } else {
        base = createVersionMeta(fallbackName);
      }
      const meta: DatasetMeta = {
        ...base,
        timezone,
        sourceFileNames: upload.fileNames,
        mapping: upload.mapping,
        entityStats: upload.stats,
        warnings: [...upload.warnings, ...response.warnings],
        rowCount: response.rows.length,
        firstDate: response.rows[0]?.date ?? null,
        lastDate: response.rows[response.rows.length - 1]?.date ?? null,
      };
      await saveDataset(meta, response.rows);
      await refreshEntities(set);
      set({
        activeDatasetRef: { id: meta.id, version: meta.version },
        activeRows: response.rows,
        upload: null,
      });
    } catch (error) {
      set({ error: `Failed to build dataset: ${error instanceof Error ? error.message : error}` });
    } finally {
      set({ building: false });
    }
  },

  async selectDataset(ref) {
    const rows = await loadDatasetRows(ref);
    const meta = get().datasets.find((d) => d.id === ref.id && d.version === ref.version);
    set({
      activeDatasetRef: ref,
      activeRows: rows,
      timezone: meta?.timezone ?? get().timezone,
    });
  },

  async removeDataset(ref) {
    await dbDeleteDataset(ref);
    const active = get().activeDatasetRef;
    if (active && versionKey(active) === versionKey(ref)) {
      set({ activeDatasetRef: null, activeRows: null });
    }
    await refreshEntities(set);
  },

  async editDataset(ref) {
    const meta = get().datasets.find((d) => d.id === ref.id && d.version === ref.version);
    if (!meta) return;
    await get().ensureEntityBatchesLoaded();
    set({
      timezone: meta.timezone,
      upload: {
        // Sentinel batchId — doesn't match any real entity batch, so it just
        // never wins the "(this upload)" label or auto-detection preference.
        batchId: `edit:${meta.id}`,
        fileNames: meta.sourceFileNames,
        totalRows: meta.rowCount,
        stats: meta.entityStats,
        warnings: meta.warnings,
        entityIds: meta.entityStats.map((s) => s.entityId),
        mapping: meta.mapping,
        isDefault: false,
        editingRef: { id: meta.id, version: meta.version },
        editingName: meta.name,
      },
    });
  },

  async saveTariff(tariff, changeNotes) {
    const existing = await db.tariffs.get([tariff.id, tariff.version]);
    if (!existing) {
      await db.tariffs.put(tariff);
    } else {
      const { entity } = prepareEdit(existing, tariff as Partial<Tariff>, changeNotes);
      await db.tariffs.put(entity as Tariff);
    }
    await refreshEntities(set);
  },

  async duplicateTariff(tariff) {
    await db.tariffs.put(duplicateEntity(tariff));
    await refreshEntities(set);
  },

  async removeTariff(id) {
    await db.tariffs.where('id').equals(id).delete();
    await refreshEntities(set);
  },

  async tariffVersions(id) {
    const versions = await allVersionsOf(db.tariffs, id);
    return versions.map(normalizeTariff);
  },

  async saveStrategy(strategy, changeNotes) {
    strategy = normalizeStrategy(strategy);
    const existing = await db.strategies.get([strategy.id, strategy.version]);
    if (!existing) {
      await db.strategies.put(strategy);
    } else {
      const { entity } = prepareEdit(existing, strategy as Partial<Strategy>, changeNotes);
      await db.strategies.put(entity as Strategy);
    }
    await refreshEntities(set);
  },

  async duplicateStrategy(strategy) {
    await db.strategies.put(duplicateEntity(strategy));
    await refreshEntities(set);
  },

  async removeStrategy(id) {
    await db.strategies.where('id').equals(id).delete();
    await refreshEntities(set);
  },

  strategyVersions(id) {
    return allVersionsOf(db.strategies, id);
  },

  async runStrategy(strategyId) {
    const { activeRows, activeDatasetRef, strategies, tariffs, timezone } = get();
    if (!activeRows || !activeDatasetRef) {
      set({ error: 'Import and select a dataset before running simulations.' });
      return;
    }
    const strategy = strategies.find((s) => s.id === strategyId);
    if (!strategy) return;
    const rawTariff = strategy.tariffVersion
      ? await db.tariffs.get([strategy.tariffId, strategy.tariffVersion])
      : tariffs.find((t) => t.id === strategy.tariffId);
    if (!rawTariff) {
      set({ error: `Strategy "${strategy.name}" references a tariff that no longer exists.` });
      return;
    }
    const tariff = normalizeTariff(rawTariff);

    set({ runningStrategyIds: [...get().runningStrategyIds, strategyId], error: null });
    try {
      const response = await simulateInWorker({
        rows: activeRows,
        strategy,
        tariff,
        timezone,
        useBuiltinPrices: tariff.kind === 'wholesale' && tariff.priceSource === 'builtin',
      });
      const { output } = response;
      const result: SimulationResult = {
        simulationId: newId('sim'),
        runAt: new Date().toISOString(),
        engineVersion: ENGINE_VERSION,
        strategyRef: { id: strategy.id, version: strategy.version },
        tariffRef: { id: tariff.id, version: tariff.version },
        datasetRef: activeDatasetRef,
        batteryVersion: strategy.version,
        strategySnapshot: strategy,
        tariffSnapshot: tariff,
        batterySnapshot: strategy.battery,
        constantsSnapshot: strategy.constants,
        warnings: output.warnings,
        daily: output.daily,
        monthly: output.monthly,
        totals: output.totals,
      };
      await saveSimulation(result, output.intervals);
      set({ intervalCache: { ...get().intervalCache, [result.simulationId]: output.intervals } });
      await refreshEntities(set);
    } catch (error) {
      set({ error: `Simulation failed: ${error instanceof Error ? error.message : error}` });
    } finally {
      set({ runningStrategyIds: get().runningStrategyIds.filter((id) => id !== strategyId) });
    }
  },

  async runAllStrategies() {
    for (const strategy of get().strategies) {
      await get().runStrategy(strategy.id);
    }
  },

  async removeSimulation(simulationId) {
    await dbDeleteSimulation(simulationId);
    const cache = { ...get().intervalCache };
    delete cache[simulationId];
    set({ intervalCache: cache });
    await refreshEntities(set);
  },

  async purgeOldRuns() {
    const seen = new Set<string>();
    const stale = get().simulations.filter((sim) => {
      if (seen.has(sim.strategyRef.id)) return true;
      seen.add(sim.strategyRef.id);
      return false;
    });
    if (stale.length === 0) return;
    await Promise.all(stale.map((sim) => dbDeleteSimulation(sim.simulationId)));
    const cache = { ...get().intervalCache };
    for (const sim of stale) delete cache[sim.simulationId];
    set({ intervalCache: cache });
    await refreshEntities(set);
  },

  async getIntervals(simulationId) {
    const cached = get().intervalCache[simulationId];
    if (cached) return cached;
    const intervals = await loadSimulationIntervals(simulationId);
    if (intervals) {
      set({ intervalCache: { ...get().intervalCache, [simulationId]: intervals } });
    }
    return intervals;
  },

  async exportBackup() {
    try {
      const payload = await exportDatabase();
      const blob = new Blob(backupToBlobParts(payload), { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `home-battery-simulator-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      set({ error: `Failed to export data: ${error instanceof Error ? error.message : error}` });
    }
  },

  async importBackup(file) {
    set({ error: null });
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!isBackupPayload(parsed)) {
        throw new Error('This file does not look like a Home Battery Simulator backup.');
      }
      await importDatabase(parsed);
      set({ entityBatchesLoaded: false, entityBatches: [] });
      await refreshEntities(set);
      await get().ensureEntityBatchesLoaded();
      if (!get().activeDatasetRef) {
        const datasets = get().datasets;
        if (datasets.length > 0) {
          await get().selectDataset({ id: datasets[0]!.id, version: datasets[0]!.version });
        }
      }
    } catch (error) {
      set({ error: `Failed to import data: ${error instanceof Error ? error.message : error}` });
    }
  },
}));
