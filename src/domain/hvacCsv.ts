import type { DataWarning } from './schema';
import { parseHaHistoryCsv, type StatePoint } from './haHistoryParser';
import { HVAC_MAX_BRIDGING_GAP_MS, resamplePower } from './resampling';
import { INTERVAL_HOURS } from './time';

export { HVAC_MAX_BRIDGING_GAP_MS } from './resampling';

export interface HvacCsvResult {
  entityId: string | null;
  powerWatts: StatePoint[];
  warnings: DataWarning[];
}

/** Parse an AC-only HA power export. Negative sensor noise is retained as a warning then clamped. */
export function parseHvacPowerCsv(csv: string, fileName = 'HVAC CSV'): HvacCsvResult {
  const parsed = parseHaHistoryCsv([csv], [fileName]);
  const candidates = parsed.stats.filter((s) => s.numericCount > 0);
  const entityId = candidates[0]?.entityId ?? null;
  const warnings = [...parsed.warnings];
  if (candidates.length > 1) warnings.push({ severity: 'warning', code: 'hvac-multiple-entities', message: `${fileName}: multiple numeric entities found; using ${entityId}.` });
  const source = entityId ? (parsed.series.get(entityId) ?? []) : [];
  let negativeCount = 0;
  const powerWatts = source.map((point) => {
    if (point.value !== null && point.value < 0) { negativeCount++; return { ...point, value: 0 }; }
    return point;
  });
  if (negativeCount) warnings.push({ severity: 'warning', code: 'hvac-negative-power', message: `${negativeCount} negative HVAC power reading(s) were clamped to zero as sensor noise.` });
  return { entityId, powerWatts, warnings };
}

/** Time-weighted W readings converted once into energy on canonical interval boundaries. */
export function resampleHvacEnergyKwh(pointsWatts: StatePoint[], grid: number[], maxGapMs = HVAC_MAX_BRIDGING_GAP_MS): (number | null)[] {
  return resamplePower(pointsWatts, grid, maxGapMs).map((watts) => watts === null ? null : watts * INTERVAL_HOURS / 1000);
}
