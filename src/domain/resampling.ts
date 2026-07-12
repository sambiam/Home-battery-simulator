/**
 * Resampling of irregular Home Assistant state history onto the standard
 * 30-minute simulation grid.
 *
 * Three resampling modes (see ResampleKind in schema.ts):
 * - locf:        prices / SOC / forecasts — last observation carried forward,
 *                with a staleness limit so week-long gaps become nulls.
 * - power:       instantaneous kW sensors — time-weighted average of the HA
 *                step function over each interval.
 * - cumulative:  energy counters — interval deltas via a monotonicised total
 *                with meter-reset detection (handles sensor.today_* resets).
 */
import type { DataWarning, EntityMapping, IntervalRow, StandardField } from './schema';
import type { ParsedHistory, StatePoint } from './haHistoryParser';
import { FIELD_DEF_BY_FIELD, FIELD_DEFS, unitScaleFor } from './entityMapping';
import {
  INTERVAL_HOURS,
  INTERVAL_MS,
  floorToInterval,
  localIntervalIndex,
  toLocalDate,
  toLocalIso,
  minutesSinceMidnight,
  toLocalMonthNumber,
  toLocalWeekday,
} from './time';
import { round } from './units';
import { prepareCanonicalForecasts } from './forecastPreparation';

/** Beyond this, carried-forward values are considered stale and become null. */
export const DEFAULT_MAX_GAP_MS = 6 * 3_600_000;
export const HVAC_MAX_BRIDGING_GAP_MS = 90 * 60 * 1000;

/** Interval deltas above this are treated as meter glitches and dropped. */
const MAX_PLAUSIBLE_INTERVAL_KWH = 100;

export interface ResampledDataset {
  rows: IntervalRow[];
  warnings: DataWarning[];
}

/** Grid of interval start times covering [first, last] observations. */
export function buildGrid(startMs: number, endMs: number): number[] {
  const grid: number[] = [];
  for (let t = floorToInterval(startMs); t <= endMs; t += INTERVAL_MS) grid.push(t);
  return grid;
}

/** Last observation carried forward, limited by maxGapMs staleness. */
export function resampleLocf(
  points: StatePoint[],
  grid: number[],
  maxGapMs = DEFAULT_MAX_GAP_MS,
): (number | null)[] {
  const out: (number | null)[] = new Array(grid.length).fill(null);
  let pi = 0;
  let lastValue: number | null = null;
  let lastAt = -Infinity;
  for (let gi = 0; gi < grid.length; gi++) {
    const t = grid[gi]!;
    // consume all points at or before this grid instant
    while (pi < points.length && points[pi]!.epochMs <= t) {
      const p = points[pi]!;
      if (p.value !== null) {
        lastValue = p.value;
        lastAt = p.epochMs;
      } else {
        // explicit unknown/unavailable clears the carried value
        lastValue = null;
      }
      pi++;
    }
    out[gi] = lastValue !== null && t - lastAt <= maxGapMs ? lastValue : null;
  }
  return out;
}

/**
 * Time-weighted average of the HA step function over each interval
 * [start, start + 30min). A state holds until the next state change; unknown
 * segments and staleness beyond maxGapMs contribute nothing (null interval
 * if nothing valid covered it).
 */
export function resamplePower(
  points: StatePoint[],
  grid: number[],
  maxGapMs = DEFAULT_MAX_GAP_MS,
): (number | null)[] {
  const out: (number | null)[] = new Array(grid.length).fill(null);
  if (points.length === 0) return out;
  let pi = 0;
  let currentValue: number | null = null;
  let currentSince = -Infinity;

  for (let gi = 0; gi < grid.length; gi++) {
    const start = grid[gi]!;
    const end = start + INTERVAL_MS;
    let weighted = 0;
    let covered = 0;
    let cursor = start;

    // advance to the state active at `start`
    while (pi < points.length && points[pi]!.epochMs <= start) {
      currentValue = points[pi]!.value;
      currentSince = points[pi]!.epochMs;
      pi++;
    }

    let lookahead = pi;
    let segValue = currentValue;
    let segSince = currentSince;
    while (cursor < end) {
      const nextChange = lookahead < points.length ? points[lookahead]!.epochMs : Infinity;
      const segEnd = Math.min(end, nextChange);
      if (segValue !== null && cursor - segSince <= maxGapMs) {
        weighted += segValue * (segEnd - cursor);
        covered += segEnd - cursor;
      }
      cursor = segEnd;
      if (segEnd === nextChange && lookahead < points.length) {
        segValue = points[lookahead]!.value;
        segSince = nextChange;
        lookahead++;
      }
    }
    // commit lookahead consumption for the next grid step
    while (pi < points.length && points[pi]!.epochMs < end) {
      currentValue = points[pi]!.value;
      currentSince = points[pi]!.epochMs;
      pi++;
    }
    out[gi] = covered > 0 ? weighted / covered : null;
  }
  return out;
}

/**
 * Interval energy deltas from a cumulative counter.
 *
 * The raw series is first "monotonicised": each decrease is treated as a
 * meter reset (daily counters reset to ~0 at midnight), so the running total
 * keeps growing across resets. The total is then linearly interpolated at
 * interval boundaries and differenced.
 */
export function resampleCumulative(points: StatePoint[], grid: number[]): (number | null)[] {
  const numeric = points.filter((p): p is { epochMs: number; value: number } => p.value !== null);
  const out: (number | null)[] = new Array(grid.length).fill(null);
  if (numeric.length < 2) return out;

  // Build monotone running total across resets.
  const total: { epochMs: number; total: number }[] = [];
  let running = 0;
  let prev: number | null = null;
  for (const p of numeric) {
    if (prev !== null) {
      const delta = p.value - prev;
      if (delta >= 0) {
        running += delta;
      } else {
        // Reset: counter restarted near zero; energy since restart = value.
        running += Math.max(0, p.value);
      }
    }
    total.push({ epochMs: p.epochMs, total: running });
    prev = p.value;
  }

  const totalAt = (t: number, hint: { i: number }): number | null => {
    if (t < total[0]!.epochMs || t > total[total.length - 1]!.epochMs) return null;
    while (hint.i < total.length - 1 && total[hint.i + 1]!.epochMs <= t) hint.i++;
    const a = total[hint.i]!;
    if (a.epochMs === t || hint.i === total.length - 1) return a.total;
    const b = total[hint.i + 1]!;
    const frac = (t - a.epochMs) / (b.epochMs - a.epochMs);
    return a.total + (b.total - a.total) * frac;
  };

  const hint = { i: 0 };
  let prevBoundary = totalAt(grid[0]!, hint);
  for (let gi = 0; gi < grid.length; gi++) {
    const endHint = { i: hint.i };
    const next = totalAt(grid[gi]! + INTERVAL_MS, endHint);
    if (prevBoundary !== null && next !== null) {
      const delta = next - prevBoundary;
      out[gi] = delta >= 0 && delta <= MAX_PLAUSIBLE_INTERVAL_KWH ? delta : null;
    }
    hint.i = endHint.i;
    prevBoundary = next;
  }
  return out;
}

function emptyRow(epochMs: number, timezone: string): IntervalRow {
  const minute=minutesSinceMidnight(epochMs,timezone);
  return {
    timestamp: toLocalIso(epochMs, timezone),
    epochMs,
    date: toLocalDate(epochMs, timezone),
    intervalIndex: localIntervalIndex(epochMs, timezone),
    localTime:`${String(Math.floor(minute/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`,
    weekday:toLocalWeekday(epochMs,timezone), month:toLocalMonthNumber(epochMs,timezone),
    houseLoadKw: null,
    solarKw: null,
    batterySocPercent: null,
    batteryPowerKw: null,
    gridImportKwh: 0,
    gridExportKwh: 0,
    importPricePerKwh: null,
    exportPricePerKwh: null,
    predictedImportPricePerKwh:null,predictedExportPricePerKwh:null,
    solarForecastRemainingKwh: null,
    solarForecastTodayKwh: null,
    solarForecastTomorrowKwh: null,
    predictedHeatingCoolingKwh: null,
    predictedHeatingCoolingTodayKwh: null,
    predictedHeatingCoolingSolarHoursKwh: null,
    evBatteryLevelPercent: null,
  };
}

/**
 * Build the standard 30-minute IntervalRow grid from parsed history plus an
 * entity mapping. This is the single entry point the worker uses to turn an
 * upload into a simulation-ready dataset.
 */
export function buildIntervalRows(
  parsed: ParsedHistory,
  mapping: EntityMapping,
  timezone: string,
): ResampledDataset {
  const warnings: DataWarning[] = [];
  const mappedFields = Object.entries(mapping.assignments) as [StandardField, string][];

  // Establish the grid span from all mapped entities.
  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const [, entityId] of mappedFields) {
    const pts = parsed.series.get(entityId);
    if (!pts || pts.length === 0) continue;
    minMs = Math.min(minMs, pts[0]!.epochMs);
    maxMs = Math.max(maxMs, pts[pts.length - 1]!.epochMs);
  }
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) {
    return {
      rows: [],
      warnings: [
        {
          severity: 'error',
          code: 'no-mapped-data',
          message: 'No mapped entity has any data. Map at least one entity to a standard field.',
        },
      ],
    };
  }

  const grid = buildGrid(minMs, maxMs);
  const rows = grid.map((t) => emptyRow(t, timezone));

  const resampled = new Map<StandardField, (number | null)[]>();
  for (const [field, entityId] of mappedFields) {
    const def = FIELD_DEF_BY_FIELD.get(field);
    const pts = parsed.series.get(entityId);
    if (!def) continue;
    if (!pts || pts.length === 0) {
      warnings.push({
        severity: 'warning',
        code: 'mapped-entity-missing',
        message: `Mapped entity ${entityId} (${def.label}) has no data in the upload.`,
      });
      continue;
    }

    // Gap detection for user feedback.
    let maxGap = 0;
    for (let i = 1; i < pts.length; i++) maxGap = Math.max(maxGap, pts[i]!.epochMs - pts[i - 1]!.epochMs);
    if (maxGap > 24 * 3_600_000) {
      warnings.push({
        severity: 'warning',
        code: 'large-gap',
        message: `${def.label} (${entityId}) has a data gap of ${(maxGap / 3_600_000).toFixed(1)} hours. Affected intervals are treated as missing.`,
      });
    }

    const scale = unitScaleFor(def, mapping.unitOverrides?.[field]);
    let negativeHvac = 0;
    const cleanPts = field === 'actualHvacPowerKw' ? pts.map(p=>{if(p.value!==null&&p.value<0){negativeHvac++;return {...p,value:0};}return p;}) : pts;
    if(negativeHvac) warnings.push({severity:'warning',code:'hvac-negative-power',message:`${negativeHvac} negative HVAC power reading(s) were clamped to zero as sensor noise.`});
    const scaledPts = scale === 1 ? cleanPts : cleanPts.map((p) => ({ ...p, value: p.value === null ? null : p.value * scale }));

    const values =
      def.resample === 'locf'
        ? resampleLocf(scaledPts, grid)
        : def.resample === 'power'
          ? resamplePower(scaledPts, grid, field === 'actualHvacPowerKw' ? HVAC_MAX_BRIDGING_GAP_MS : DEFAULT_MAX_GAP_MS)
          : resampleCumulative(scaledPts, grid);
    resampled.set(field, values);
  }

  const get = (field: StandardField, i: number): number | null => resampled.get(field)?.[i] ?? null;

  const hasCumulativeGrid = resampled.has('gridImportKwh') || resampled.has('gridExportKwh');
  const hasNetPower = resampled.has('gridNetPowerKw');
  const hasLoadSolar = resampled.has('houseLoadKw') && resampled.has('solarKw');

  if (!hasCumulativeGrid && !hasNetPower && !hasLoadSolar) {
    warnings.push({
      severity: 'warning',
      code: 'no-grid-flows',
      message:
        'No grid import/export meters, net grid power, or house load + solar mapped. Baseline grid flows default to 0 kWh; costs will be supply charge only.',
    });
  } else if (!hasCumulativeGrid) {
    warnings.push({
      severity: 'info',
      code: 'grid-flows-derived',
      message: hasNetPower
        ? 'Grid import/export derived from the net grid power sensor.'
        : 'Grid import/export derived from house load minus solar (and battery power if mapped).',
    });
  }

  const netSign = mapping.gridNetPowerConvention === 'positive-import' ? 1 : -1;
  const battSign = mapping.batteryPowerConvention === 'positive-charge' ? 1 : -1;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    // House load and solar generation are physically one-directional; small
    // negative readings are CT/inverter noise (common on real HA installs),
    // not genuine negative consumption/production. Clamping here — once, at
    // the source — keeps net-load and battery-charging math from treating
    // that noise as phantom load that blocks solar from ever charging the
    // battery.
    const rawLoad = get('houseLoadKw', i);
    const rawSolar = get('solarKw', i);
    row.houseLoadKw = rawLoad === null ? null : Math.max(0, rawLoad);
    row.solarKw = rawSolar === null ? null : Math.max(0, rawSolar);
    row.batterySocPercent = get('batterySocPercent', i);
    const rawBatt = get('batteryPowerKw', i);
    // Internal convention: positive = charging.
    row.batteryPowerKw = rawBatt === null ? null : rawBatt * battSign;
    row.importPricePerKwh = get('importPricePerKwh', i);
    row.exportPricePerKwh = get('exportPricePerKwh', i);
    row.predictedImportPricePerKwh=row.importPricePerKwh; row.predictedExportPricePerKwh=row.exportPricePerKwh;
    row.solarForecastRemainingKwh = get('solarForecastRemainingKwh', i);
    row.solarForecastTodayKwh = get('solarForecastTodayKwh', i);
    row.solarForecastTomorrowKwh = get('solarForecastTomorrowKwh', i);
    row.predictedHeatingCoolingKwh = get('predictedHeatingCoolingKwh', i);
    row.actualHvacPowerKw = get('actualHvacPowerKw',i);
    row.predictedHeatingCoolingTodayKwh = get('predictedHeatingCoolingTodayKwh', i);
    row.predictedHeatingCoolingSolarHoursKwh = get('predictedHeatingCoolingSolarHoursKwh', i);
    row.evBatteryLevelPercent = get('evBatteryLevelPercent', i);

    if (hasCumulativeGrid) {
      row.gridImportKwh = round(get('gridImportKwh', i) ?? 0);
      row.gridExportKwh = round(get('gridExportKwh', i) ?? 0);
    } else if (hasNetPower) {
      const net = (get('gridNetPowerKw', i) ?? 0) * netSign;
      row.gridImportKwh = round(Math.max(0, net) * INTERVAL_HOURS);
      row.gridExportKwh = round(Math.max(0, -net) * INTERVAL_HOURS);
    } else if (hasLoadSolar) {
      const load = row.houseLoadKw ?? 0;
      const solar = row.solarKw ?? 0;
      const battCharge = row.batteryPowerKw ?? 0; // + charging draws energy
      const netKw = load - solar + battCharge;
      row.gridImportKwh = round(Math.max(0, netKw) * INTERVAL_HOURS);
      row.gridExportKwh = round(Math.max(0, -netKw) * INTERVAL_HOURS);
    }
    row.gridImportPowerKw=row.gridImportKwh/INTERVAL_HOURS;row.gridExportPowerKw=row.gridExportKwh/INTERVAL_HOURS;
  }

  // Missing-field summary warnings.
  for (const def of FIELD_DEFS) {
    if (def.field === 'importPricePerKwh' || def.field === 'exportPricePerKwh') {
      const vals = resampled.get(def.field);
      if (vals) {
        const missing = vals.filter((v) => v === null).length;
        if (missing > 0) {
          warnings.push({
            severity: 'warning',
            code: 'price-gaps',
            message: `${def.label}: ${missing} of ${vals.length} intervals have no price (gaps or stale data). Wholesale tariffs will flag these intervals.`,
          });
        }
      }
    }
  }

  return { rows: prepareCanonicalForecasts(rows), warnings };
}
