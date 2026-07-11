/**
 * Web Worker that runs all heavy work — CSV parsing, resampling and
 * simulation — off the UI thread. It only calls pure domain functions;
 * no logic lives here beyond message routing and an in-worker cache of
 * parsed uploads (so entity mapping round-trips don't re-parse the CSV).
 */
import { parseHaHistoryCsv, type ParsedHistory, type StatePoint } from '../domain/haHistoryParser';
import { buildIntervalRows } from '../domain/resampling';
import { parseEntityKey } from '../domain/entityMapping';
import { runSimulation } from '../domain/simulationEngine';
import { getBuiltinPriceHistory } from '../data/builtinPriceHistory';
import type { WorkerRequest, WorkerResponse } from './protocol';

/** Every batch ever parsed this worker lifetime (a page load), keyed by batchId. */
const parsedBatches = new Map<string, ParsedHistory>();

function respond(message: WorkerResponse): void {
  (self as unknown as Worker).postMessage(message);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    switch (request.type) {
      case 'parse': {
        const parsed = parseHaHistoryCsv(
          request.files.map((f) => f.content),
          request.files.map((f) => f.name),
        );
        parsedBatches.set(request.batchId, parsed);
        respond({
          type: 'parsed',
          requestId: request.requestId,
          batchId: request.batchId,
          stats: parsed.stats,
          warnings: parsed.warnings,
          totalRows: parsed.totalRows,
          entityIds: [...parsed.series.keys()].sort(),
        });
        break;
      }
      case 'build': {
        // Assignment values are qualified batchId::entityId keys, potentially
        // spanning several previously-parsed batches — resolve each into the
        // raw series under that same key so buildIntervalRows can stay
        // batch-agnostic.
        const series = new Map<string, StatePoint[]>();
        for (const key of Object.values(request.mapping.assignments)) {
          if (!key || series.has(key)) continue;
          const ref = parseEntityKey(key);
          const pts = ref ? parsedBatches.get(ref.batchId)?.series.get(ref.entityId) : undefined;
          if (pts) series.set(key, pts);
        }
        const merged: ParsedHistory = { series, stats: [], warnings: [], totalRows: 0 };
        const { rows, warnings } = buildIntervalRows(merged, request.mapping, request.timezone);
        respond({ type: 'built', requestId: request.requestId, rows, warnings });
        break;
      }
      case 'simulate': {
        const output = runSimulation({
          rows: request.rows,
          strategy: request.strategy,
          tariff: request.tariff,
          timezone: request.timezone,
          pricerOptions: request.useBuiltinPrices
            ? { builtinPrices: getBuiltinPriceHistory() }
            : {},
        });
        respond({ type: 'simulated', requestId: request.requestId, output });
        break;
      }
    }
  } catch (error) {
    respond({
      type: 'error',
      requestId: request.requestId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
