/**
 * Parser for Home Assistant history CSV exports in long format:
 *
 *   entity_id,state,last_changed
 *   sensor.foo,0.15,2025-12-31T14:00:00.000Z
 *
 * The parser is deliberately tolerant: HA exports are state history, not
 * billing data, so rows may be irregular, duplicated, out of order or
 * non-numeric. Everything suspicious is surfaced as a DataWarning rather
 * than silently dropped.
 */
import Papa from 'papaparse';
import type { DataWarning, EntityStats } from './schema';
import { parseStateNumber } from './units';
import { parseUtcIso } from './time';

/** One observation of one entity: instant + numeric value (null = unknown). */
export interface StatePoint {
  epochMs: number;
  value: number | null;
}

/** Long-format history pivoted into per-entity, time-sorted series. */
export interface ParsedHistory {
  /** entity_id -> sorted, deduplicated series. */
  series: Map<string, StatePoint[]>;
  stats: EntityStats[];
  warnings: DataWarning[];
  totalRows: number;
}

const REQUIRED_COLUMNS = ['entity_id', 'state', 'last_changed'];

/**
 * Parse one or more HA history CSV file contents into per-entity series.
 * Multiple files covering different periods (or different entities) are
 * merged; exact duplicate timestamps keep the last-seen value.
 */
export function parseHaHistoryCsv(csvContents: string[], fileNames: string[] = []): ParsedHistory {
  const warnings: DataWarning[] = [];
  // entity -> epochMs -> value (map handles dedup across files cheaply)
  const buckets = new Map<string, Map<number, number | null>>();
  const nonNumericCounts = new Map<string, number>();
  let totalRows = 0;
  let badTimestamps = 0;

  csvContents.forEach((content, fileIndex) => {
    const fileName = fileNames[fileIndex] ?? `file ${fileIndex + 1}`;
    const result = Papa.parse<Record<string, string>>(content, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase(),
    });

    const fields = result.meta.fields ?? [];
    const missing = REQUIRED_COLUMNS.filter((c) => !fields.includes(c));
    if (missing.length > 0) {
      warnings.push({
        severity: 'error',
        code: 'missing-columns',
        message: `${fileName}: not a Home Assistant history export — missing column(s) ${missing.join(', ')}. Expected header: entity_id,state,last_changed.`,
      });
      return;
    }

    for (const row of result.data) {
      const entityId = row.entity_id?.trim();
      if (!entityId) continue;
      totalRows++;

      const epochMs = parseUtcIso(row.last_changed ?? '');
      if (epochMs === null) {
        badTimestamps++;
        continue;
      }

      const value = parseStateNumber(row.state);
      if (value === null && (row.state ?? '').trim() !== '') {
        nonNumericCounts.set(entityId, (nonNumericCounts.get(entityId) ?? 0) + 1);
      }

      let bucket = buckets.get(entityId);
      if (!bucket) {
        bucket = new Map();
        buckets.set(entityId, bucket);
      }
      bucket.set(epochMs, value);
    }
  });

  if (badTimestamps > 0) {
    warnings.push({
      severity: 'warning',
      code: 'bad-timestamps',
      message: `${badTimestamps} row(s) had unparseable last_changed timestamps and were skipped.`,
    });
  }

  const series = new Map<string, StatePoint[]>();
  const stats: EntityStats[] = [];

  for (const [entityId, bucket] of buckets) {
    const points: StatePoint[] = [...bucket.entries()]
      .map(([epochMs, value]) => ({ epochMs, value }))
      .sort((a, b) => a.epochMs - b.epochMs);
    series.set(entityId, points);

    let min: number | null = null;
    let max: number | null = null;
    let numericCount = 0;
    for (const p of points) {
      if (p.value === null) continue;
      numericCount++;
      if (min === null || p.value < min) min = p.value;
      if (max === null || p.value > max) max = p.value;
    }

    const nonNumeric = nonNumericCounts.get(entityId) ?? 0;
    if (numericCount === 0) {
      warnings.push({
        severity: 'warning',
        code: 'entity-no-numeric',
        message: `Entity ${entityId} has no numeric states (all unknown/unavailable/text). It cannot be mapped to a numeric field.`,
      });
    } else if (nonNumeric > 0) {
      warnings.push({
        severity: 'info',
        code: 'entity-non-numeric',
        message: `Entity ${entityId}: ${nonNumeric} non-numeric state(s) (unknown/unavailable/text) treated as gaps.`,
      });
    }

    stats.push({
      entityId,
      rowCount: points.length,
      numericCount,
      nonNumericCount: nonNumeric,
      firstTimestamp: points.length > 0 ? new Date(points[0]!.epochMs).toISOString() : null,
      lastTimestamp: points.length > 0 ? new Date(points[points.length - 1]!.epochMs).toISOString() : null,
      min,
      max,
    });
  }

  stats.sort((a, b) => a.entityId.localeCompare(b.entityId));

  if (stats.length === 0) {
    warnings.push({
      severity: 'error',
      code: 'no-data',
      message: 'No usable rows were found in the uploaded file(s).',
    });
  }

  return { series, stats, warnings, totalRows };
}
