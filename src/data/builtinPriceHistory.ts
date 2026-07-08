/**
 * Loader for the bundled default wholesale price history. The CSV ships in
 * standard Home Assistant long format, so it flows through the exact same
 * parser and resampler as user uploads — one code path, one set of tests.
 */
import rawCsv from './defaultTariffHistory.example.csv?raw';
import type { WholesalePricePoint } from '../domain/schema';
import { parseHaHistoryCsv } from '../domain/haHistoryParser';
import { buildGrid, resampleLocf } from '../domain/resampling';

let cached: WholesalePricePoint[] | null = null;

export function getBuiltinPriceHistory(): WholesalePricePoint[] {
  if (cached) return cached;
  const parsed = parseHaHistoryCsv([rawCsv], ['defaultTariffHistory.example.csv']);
  const imp = parsed.series.get('sensor.50_cambridge_terrace_general_price') ?? [];
  const exp = parsed.series.get('sensor.50_cambridge_terrace_feed_in_price') ?? [];
  const all = [...imp, ...exp];
  if (all.length === 0) return (cached = []);
  const min = Math.min(...all.map((p) => p.epochMs));
  const max = Math.max(...all.map((p) => p.epochMs));
  const grid = buildGrid(min, max);
  const impVals = resampleLocf(imp, grid);
  const expVals = resampleLocf(exp, grid);
  cached = grid.map((epochMs, i) => ({
    epochMs,
    importPricePerKwh: impVals[i] ?? null,
    exportPricePerKwh: expVals[i] ?? null,
  }));
  return cached;
}
