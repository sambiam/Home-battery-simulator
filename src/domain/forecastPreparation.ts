import type { IntervalRow } from './schema';
import { INTERVAL_HOURS } from './time';
import { round } from './units';

/** Populate logically separate historical forecast proxy channels. */
export function prepareCanonicalForecasts(rows: IntervalRow[]): IntervalRow[] {
  const out = rows.map((row) => ({
    ...row,
    underlyingHouseConsumptionKw: row.underlyingHouseConsumptionKw ?? row.houseLoadKw,
    actualSolarGenerationKw: row.actualSolarGenerationKw ?? row.solarKw,
    predictedSolarGenerationKw: row.predictedSolarGenerationKw ?? row.solarKw,
    predictedSolarSource: row.predictedSolarGenerationKw !== undefined ? 'uploaded_forecast' as const : row.solarKw !== null ? 'perfect_forecast_proxy' as const : 'unavailable' as const,
    predictedHvacEnergyKwh: row.predictedHvacEnergyKwh ?? row.predictedHeatingCoolingKwh ?? (row.actualHvacPowerKw == null ? null : row.actualHvacPowerKw * INTERVAL_HOURS),
    predictedHvacNext30MinutesKwh: row.predictedHvacNext30MinutesKwh ?? row.predictedHvacEnergyKwh ?? row.predictedHeatingCoolingKwh,
    predictedHvacSource: row.predictedHvacEnergyKwh !== undefined || row.predictedHeatingCoolingKwh !== null || row.actualHvacPowerKw != null ? 'perfect_forecast_proxy' as const : 'unavailable' as const,
  }));
  const byDate = new Map<string, number[]>();
  out.forEach((row,i)=>byDate.set(row.date,[...(byDate.get(row.date)??[]),i]));
  for (const indices of byDate.values()) {
    let hvac = 0;
    for (let k=indices.length-1;k>=0;k--) { const i=indices[k]!; out[i]!.predictedHvacRemainingHorizonKwh=round(hvac,4); hvac += out[i]!.predictedHvacEnergyKwh ?? 0; }
  }
  return out;
}

export function predictedSolarEnergyKwh(row: IntervalRow): number | null {
  return row.predictedSolarGenerationKw == null ? null : row.predictedSolarGenerationKw * INTERVAL_HOURS;
}
