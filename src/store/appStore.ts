/**
 * Application state (Zustand). This layer orchestrates the domain engines,
 * the worker and Dexie persistence — it contains no simulation or tariff
 * logic itself.
 */
import { create } from 'zustand';
import type {
  DataWarning,
  DatasetMeta,
  EntityMapping,
  EntityStats,
  IntervalRow,
  SimulatedInterval,
  SimulationResult,
  Strategy,
  Tariff,
  VersionRef,
} from '../domain/schema';
import { versionKey } from '../domain/schema';
import { DEFAULT_TIMEZONE } from '../domain/time';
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
  deleteSimulation as dbDeleteSimulation,
  deleteDataset as dbDeleteDataset,
} from './db';
import { buildInWorker, parseInWorker, simulateInWorker } from '../workers/workerClient';

export interface UploadState {
  uploadId: string;
  fileNames: string[];
  totalRows: number;
  stats: EntityStats[];
  warnings: DataWarning[];
  entityIds: string[];
  mapping: EntityMapping;
}

interface AppState {
  initialized: boolean;
  timezone: string;
  error: string | null;

  upload: UploadState | null;
  parsing: boolean;
  building: boolean;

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

  parseFiles(files: { name: string; content: string }[]): Promise<void>;
  setMapping(mapping: EntityMapping): void;
  clearUpload(): void;
  buildDataset(name: string): Promise<void>;
  selectDataset(ref: VersionRef): Promise<void>;
  removeDataset(ref: VersionRef): Promise<void>;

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
  getIntervals(simulationId: string): Promise<SimulatedInterval[] | null>;
}

async function refreshEntities(set: (partial: Partial<AppState>) => void): Promise<void> {
  const [tariffs, strategies, datasets, simulations] = await Promise.all([
    latestVersions(db.tariffs),
    latestVersions(db.strategies),
    latestVersions(db.datasets),
    db.simulations.orderBy('runAt').reverse().toArray(),
  ]);
  tariffs.sort((a, b) => a.name.localeCompare(b.name));
  strategies.sort((a, b) => a.name.localeCompare(b.name));
  datasets.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  set({ tariffs, strategies, datasets, simulations });
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  timezone: DEFAULT_TIMEZONE,
  error: null,
  upload: null,
  parsing: false,
  building: false,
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
    set({ timezone });
  },

  setError(message) {
    set({ error: message });
  },

  async parseFiles(files) {
    set({ parsing: true, error: null });
    try {
      const uploadId = newId('upload');
      const response = await parseInWorker(uploadId, files);
      set({
        upload: {
          uploadId,
          fileNames: files.map((f) => f.name),
          totalRows: response.totalRows,
          stats: response.stats,
          warnings: response.warnings,
          entityIds: response.entityIds,
          mapping: response.suggestedMapping,
        },
      });
    } catch (error) {
      set({ error: `Failed to parse CSV: ${error instanceof Error ? error.message : error}` });
    } finally {
      set({ parsing: false });
    }
  },

  setMapping(mapping) {
    const upload = get().upload;
    if (upload) set({ upload: { ...upload, mapping } });
  },

  clearUpload() {
    set({ upload: null });
  },

  async buildDataset(name) {
    const { upload, timezone } = get();
    if (!upload) return;
    set({ building: true, error: null });
    try {
      const response = await buildInWorker(upload.uploadId, upload.mapping, timezone);
      const meta: DatasetMeta = {
        ...createVersionMeta(name || `Dataset ${new Date().toLocaleDateString()}`),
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

  tariffVersions(id) {
    return allVersionsOf(db.tariffs, id);
  },

  async saveStrategy(strategy, changeNotes) {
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
    const tariff = strategy.tariffVersion
      ? await db.tariffs.get([strategy.tariffId, strategy.tariffVersion])
      : tariffs.find((t) => t.id === strategy.tariffId);
    if (!tariff) {
      set({ error: `Strategy "${strategy.name}" references a tariff that no longer exists.` });
      return;
    }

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

  async getIntervals(simulationId) {
    const cached = get().intervalCache[simulationId];
    if (cached) return cached;
    const intervals = await loadSimulationIntervals(simulationId);
    if (intervals) {
      set({ intervalCache: { ...get().intervalCache, [simulationId]: intervals } });
    }
    return intervals;
  },
}));
