/**
 * Parser for advanced user-supplied wholesale price CSVs.
 *
 * Accepts either:
 * 1. Home Assistant long format (entity_id,state,last_changed) containing
 *    price entities — matched by import/export naming patterns; or
 * 2. A simple wide format: timestamp,importPricePerKwh,exportPricePerKwh
 *    (header names are matched loosely; timestamps are ISO, UTC assumed).
 */
import Papa from 'papaparse';
import type { WholesalePricePoint } from './schema';
import { parseHaHistoryCsv } from './haHistoryParser';
import { buildGrid, resampleLocf } from './resampling';
import { parseUtcIso, floorToInterval } from './time';
import { parseStateNumber } from './units';

const IMPORT_PATTERNS = [/general_price/, /import/, /buy/];
const EXPORT_PATTERNS = [/feed_in/, /export/, /sell/];

export function parseWholesalePriceCsv(content: string): WholesalePricePoint[] {
  const probe = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    preview: 1,
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const fields = probe.meta.fields ?? [];

  if (fields.includes('entity_id') && fields.includes('state') && fields.includes('last_changed')) {
    return fromHaFormat(content);
  }
  return fromWideFormat(content, fields);
}

function fromHaFormat(content: string): WholesalePricePoint[] {
  const parsed = parseHaHistoryCsv([content]);
  const entities = [...parsed.series.keys()];
  const importEntity = entities.find((e) => IMPORT_PATTERNS.some((p) => p.test(e)));
  const exportEntity = entities.find((e) => e !== importEntity && EXPORT_PATTERNS.some((p) => p.test(e)));
  if (!importEntity && !exportEntity) {
    throw new Error(
      'No price entities recognised — expected entity ids containing "general_price"/"import" or "feed_in"/"export".',
    );
  }
  const imp = importEntity ? parsed.series.get(importEntity)! : [];
  const exp = exportEntity ? parsed.series.get(exportEntity)! : [];
  const all = [...imp, ...exp];
  const grid = buildGrid(Math.min(...all.map((p) => p.epochMs)), Math.max(...all.map((p) => p.epochMs)));
  const impVals = resampleLocf(imp, grid);
  const expVals = resampleLocf(exp, grid);
  return grid.map((epochMs, i) => ({
    epochMs,
    importPricePerKwh: impVals[i] ?? null,
    exportPricePerKwh: expVals[i] ?? null,
  }));
}

function fromWideFormat(content: string, fields: string[]): WholesalePricePoint[] {
  const timeField = fields.find((f) => /time|date/i.test(f));
  const importField = fields.find((f) => IMPORT_PATTERNS.some((p) => p.test(f)));
  const exportField = fields.find((f) => f !== importField && EXPORT_PATTERNS.some((p) => p.test(f)));
  if (!timeField || (!importField && !exportField)) {
    throw new Error(
      'Unrecognised price CSV. Use HA long format, or columns like: timestamp,importPricePerKwh,exportPricePerKwh.',
    );
  }
  const parsed = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const points: WholesalePricePoint[] = [];
  for (const row of parsed.data) {
    const epochMs = parseUtcIso(row[timeField] ?? '');
    if (epochMs === null) continue;
    points.push({
      epochMs: floorToInterval(epochMs),
      importPricePerKwh: importField ? parseStateNumber(row[importField]) : null,
      exportPricePerKwh: exportField ? parseStateNumber(row[exportField]) : null,
    });
  }
  if (points.length === 0) throw new Error('No parseable price rows found.');
  return points.sort((a, b) => a.epochMs - b.epochMs);
}

/** Merge a new series over an existing one (new points win on conflicts). */
export function mergePricePoints(
  existing: WholesalePricePoint[] | null,
  incoming: WholesalePricePoint[],
): WholesalePricePoint[] {
  const byEpoch = new Map((existing ?? []).map((p) => [p.epochMs, p]));
  for (const p of incoming) byEpoch.set(p.epochMs, p);
  return [...byEpoch.values()].sort((a, b) => a.epochMs - b.epochMs);
}
