/**
 * Web Worker that runs all heavy work — CSV parsing, resampling and
 * simulation — off the UI thread. It only calls pure domain functions;
 * no logic lives here beyond message routing and an in-worker cache of
 * parsed uploads (so entity mapping round-trips don't re-parse the CSV).
 */
import { parseHaHistoryCsv, type ParsedHistory } from '../domain/haHistoryParser';
import { buildIntervalRows } from '../domain/resampling';
import { autoDetectMapping } from '../domain/entityMapping';
import { runSimulation } from '../domain/simulationEngine';
import { getBuiltinPriceHistory } from '../data/builtinPriceHistory';
import type { WorkerRequest, WorkerResponse } from './protocol';

const parsedUploads = new Map<string, ParsedHistory>();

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
        parsedUploads.set(request.uploadId, parsed);
        respond({
          type: 'parsed',
          requestId: request.requestId,
          uploadId: request.uploadId,
          stats: parsed.stats,
          warnings: parsed.warnings,
          totalRows: parsed.totalRows,
          entityIds: [...parsed.series.keys()].sort(),
          suggestedMapping: autoDetectMapping([...parsed.series.keys()]),
        });
        break;
      }
      case 'build': {
        const parsed = parsedUploads.get(request.uploadId);
        if (!parsed) throw new Error('Upload no longer cached in the worker — re-upload the CSV.');
        const { rows, warnings } = buildIntervalRows(parsed, request.mapping, request.timezone);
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
