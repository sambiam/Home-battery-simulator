/**
 * Derived-field engine.
 *
 * Recreates the user's Home Assistant template sensors (remaining energy
 * budget, solar shortfall, spare energy, …) as plain TypeScript.
 *
 * Split into two phases for performance:
 *  1. precomputeStaticFields — everything that depends only on the dataset
 *     (price ranks per day / remaining day, remaining actual solar, mode
 *     flags, hours-until-8am) is computed once per dataset.
 *  2. computeDerivedFields — the per-interval part that depends on the
 *     simulated battery SOC, called inside the simulation loop.
 *
 * Design decisions (documented because the HA templates are ambiguous):
 * - remainingSolarTodayKwh prefers the mapped Solcast remaining forecast and
 *   falls back to the actual remaining solar production of the day
 *   ("perfect foresight") when no forecast entity is mapped.
 * - Import price ranks: 1 = cheapest. Export price ranks: 1 = highest payout.
 * - In morning/afternoon mode, spare energy subtracts any positive solar
 *   shortfall as the "forecast adjustment".
 * - EV charging requirement = evTargetKwh * (100 - level) / 100 when an EV
 *   battery level entity is mapped, else 0.
 */
import type { DerivedFields, IntervalRow, SimulationConstants } from './schema';
import { clamp, round } from './units';
import {
  INTERVAL_HOURS,
  hoursUntilLocalTime,
  minutesSinceMidnight,
  parseTimeOfDay,
} from './time';

export interface StaticDerived {
  hoursUntil8am: number[];
  importPriceRankDay: (number | null)[];
  exportPriceRankDay: (number | null)[];
  importPriceRankRemainingDay: (number | null)[];
  exportPriceRankRemainingDay: (number | null)[];
  /** Sum of future solar production (kWh) for the rest of each local day. */
  actualRemainingSolarTodayKwh: number[];
  remainingPredictedLoadTodayKwh: number[];
  remainingPredictedHvacTodayKwh: number[];
  isMorning: boolean[];
  isMiddayMode: boolean[];
  isAfternoonMode: boolean[];
}

/** Group row indices by local date, preserving order. */
export function groupIndicesByDay(rows: IntervalRow[]): Map<string, number[]> {
  const days = new Map<string, number[]>();
  for (let i = 0; i < rows.length; i++) {
    const date = rows[i]!.date;
    let list = days.get(date);
    if (!list) {
      list = [];
      days.set(date, list);
    }
    list.push(i);
  }
  return days;
}

/**
 * Competition-rank values within a day. `direction` asc means rank 1 = lowest
 * value (cheapest import); desc means rank 1 = highest (best export price).
 */
function rankWithinDay(
  prices: (number | null)[],
  dayIndices: number[],
  direction: 'asc' | 'desc',
  out: (number | null)[],
): void {
  const valid = dayIndices.filter((i) => prices[i] !== null);
  const sorted = [...valid].sort((a, b) =>
    direction === 'asc' ? prices[a]! - prices[b]! : prices[b]! - prices[a]!,
  );
  sorted.forEach((rowIndex, pos) => {
    out[rowIndex] = pos + 1;
  });
}

/** Rank each interval's price among the remaining intervals of its day. */
function rankRemainingDay(
  prices: (number | null)[],
  dayIndices: number[],
  direction: 'asc' | 'desc',
  out: (number | null)[],
): void {
  for (let k = 0; k < dayIndices.length; k++) {
    const i = dayIndices[k]!;
    const price = prices[i];
    if (price === null || price === undefined) continue;
    let rank = 1;
    for (let m = k + 1; m < dayIndices.length; m++) {
      const other = prices[dayIndices[m]!];
      if (other === null || other === undefined) continue;
      if (direction === 'asc' ? other < price : other > price) rank++;
    }
    out[i] = rank;
  }
}

export function precomputeStaticFields(
  rows: IntervalRow[],
  timezone: string,
  constants: SimulationConstants,
): StaticDerived {
  const n = rows.length;
  const importPrices = rows.map((r) => r.importPricePerKwh);
  const exportPrices = rows.map((r) => r.exportPricePerKwh);

  const s: StaticDerived = {
    hoursUntil8am: new Array(n).fill(0),
    importPriceRankDay: new Array(n).fill(null),
    exportPriceRankDay: new Array(n).fill(null),
    importPriceRankRemainingDay: new Array(n).fill(null),
    exportPriceRankRemainingDay: new Array(n).fill(null),
    actualRemainingSolarTodayKwh: new Array(n).fill(0),
    remainingPredictedLoadTodayKwh: new Array(n).fill(0),
    remainingPredictedHvacTodayKwh: new Array(n).fill(0),
    isMorning: new Array(n).fill(false),
    isMiddayMode: new Array(n).fill(false),
    isAfternoonMode: new Array(n).fill(false),
  };

  const middayStart = parseTimeOfDay(constants.middayStart) ?? 480;
  const afternoonStart = parseTimeOfDay(constants.afternoonStart) ?? 900;

  const days = groupIndicesByDay(rows);
  for (const dayIndices of days.values()) {
    rankWithinDay(importPrices, dayIndices, 'asc', s.importPriceRankDay);
    rankWithinDay(exportPrices, dayIndices, 'desc', s.exportPriceRankDay);
    rankRemainingDay(importPrices, dayIndices, 'asc', s.importPriceRankRemainingDay);
    rankRemainingDay(exportPrices, dayIndices, 'desc', s.exportPriceRankRemainingDay);

    // Remaining actual solar for the rest of the day (excludes this interval).
    let acc = 0, loadAcc = 0, hvacAcc = 0;
    for (let k = dayIndices.length - 1; k >= 0; k--) {
      const i = dayIndices[k]!;
      s.actualRemainingSolarTodayKwh[i] = round(acc, 4);
      s.remainingPredictedLoadTodayKwh[i] = round(loadAcc, 4);
      s.remainingPredictedHvacTodayKwh[i] = round(hvacAcc, 4);
      acc += (rows[i]!.predictedSolarGenerationKw ?? rows[i]!.solarKw ?? 0) * INTERVAL_HOURS;
      // Whole-site load is already inclusive of HVAC, so HVAC is exposed but not added twice.
      loadAcc += (rows[i]!.underlyingHouseConsumptionKw ?? rows[i]!.houseLoadKw ?? 0) * INTERVAL_HOURS;
      hvacAcc += rows[i]!.predictedHvacEnergyKwh ?? rows[i]!.predictedHeatingCoolingKwh ?? 0;
    }
  }

  for (let i = 0; i < n; i++) {
    const row = rows[i]!;
    s.hoursUntil8am[i] = round(
      hoursUntilLocalTime(row.epochMs, timezone, constants.overnightTargetTime),
      4,
    );
    const minutes = minutesSinceMidnight(row.epochMs, timezone);
    const inMiddayWindow = minutes >= middayStart && minutes < afternoonStart;
    const pvBelowLoad =
      row.solarKw !== null && row.houseLoadKw !== null && row.solarKw < row.houseLoadKw;
    s.isMorning[i] = minutes < middayStart;
    s.isMiddayMode[i] = inMiddayWindow && !pvBelowLoad;
    s.isAfternoonMode[i] = !s.isMorning[i] && !s.isMiddayMode[i];
  }

  return s;
}

/** Overnight usage estimate: coeff * hours^exponent, capped. */
export function overnightUse(
  hoursUntilTarget: number,
  constants: SimulationConstants,
): { raw: number; capped: number } {
  const raw =
    constants.overnightUseCoefficient * Math.pow(Math.max(0, hoursUntilTarget), constants.overnightUseExponent);
  return { raw, capped: Math.min(raw, constants.overnightUseCapKwh) };
}

/**
 * solar_shortfall: energy still needed to fill the battery that today's (or
 * tomorrow's) forecast will not cover, including predicted HVAC load.
 */
export function solarShortfall(args: {
  socPercent: number;
  remainingSolarTodayKwh: number;
  solarForecastTomorrowKwh: number | null;
  predictedHvacKwh: number;
  remainingExpectedLoadKwh?: number;
  committedEvKwh?: number;
  committedFlexibleLoadKwh?: number;
  chargingEfficiency?: number;
  constants: SimulationConstants;
}): number {
  const { socPercent, remainingSolarTodayKwh, solarForecastTomorrowKwh, predictedHvacKwh, constants } = args;
  const remainingToFull = Math.max(0, (100 - socPercent) * constants.socToKwhMultiplier) / Math.max(0.01,args.chargingEfficiency??1);
  const forecast =
    remainingSolarTodayKwh > 1
      ? remainingSolarTodayKwh
      : (solarForecastTomorrowKwh ?? remainingSolarTodayKwh);
  return remainingToFull + (args.remainingExpectedLoadKwh ?? predictedHvacKwh) + (args.committedEvKwh ?? 0) + (args.committedFlexibleLoadKwh ?? 0) - forecast;
}

/**
 * remaining_energy_budget: battery energy safely spendable now, after
 * reserving overnight usage, predicted HVAC, the emergency reserve and any
 * EV charging requirement.
 */
export function remainingEnergyBudget(args: {
  socPercent: number;
  hoursUntilTarget: number;
  predictedHvacTodayKwh: number;
  evBatteryLevelPercent: number | null;
  constants: SimulationConstants;
}): number {
  const { socPercent, hoursUntilTarget, predictedHvacTodayKwh, evBatteryLevelPercent, constants } = args;
  const socKwh = socPercent * constants.socToKwhMultiplier;
  const { capped } = overnightUse(hoursUntilTarget, constants);
  const evNeed =
    evBatteryLevelPercent !== null
      ? Math.max(0, (constants.evTargetKwh * (100 - evBatteryLevelPercent)) / 100)
      : 0;
  const budget = socKwh - capped - predictedHvacTodayKwh - constants.emergencyReserveKwh - evNeed;
  return Math.max(0, budget);
}

/** spare_energy: exportable energy given mode, overnight needs and forecasts. */
export function spareEnergy(args: {
  socPercent: number;
  mode: 'morning' | 'midday' | 'afternoon';
  remainingSolarTodayKwh: number;
  cappedOvernightUseKwh: number;
  predictedHvacTodayKwh: number;
  solarShortfallKwh: number;
  constants: SimulationConstants;
}): number {
  const {
    socPercent,
    mode,
    remainingSolarTodayKwh,
    cappedOvernightUseKwh,
    predictedHvacTodayKwh,
    solarShortfallKwh,
    constants,
  } = args;
  const socKwh = socPercent * constants.socToKwhMultiplier;
  const remainingToFull = (100 - socPercent) * constants.socToKwhMultiplier;

  if (mode === 'midday') {
    const solarLeftAfterFill = Math.max(0, remainingSolarTodayKwh - remainingToFull);
    const expectedRemainingUse = cappedOvernightUseKwh + predictedHvacTodayKwh + constants.reserveKwh;
    const batteryAboveUse = Math.max(0, socKwh - expectedRemainingUse);
    return solarLeftAfterFill + batteryAboveUse;
  }
  // morning / afternoon: current battery energy minus overnight use, reserve
  // and forecast adjustment (any positive shortfall reduces spare energy).
  const forecastAdjustment = Math.max(0, solarShortfallKwh);
  return socKwh - cappedOvernightUseKwh - constants.reserveKwh - forecastAdjustment;
}

/**
 * Per-interval derived fields given the simulated battery SOC. Hot path of
 * the simulation loop — everything static comes from `staticDerived`.
 */
export function computeDerivedFields(
  row: IntervalRow,
  index: number,
  staticDerived: StaticDerived,
  socPercent: number,
  constants: SimulationConstants,
): DerivedFields {
  const socKwh = socPercent * constants.socToKwhMultiplier;
  const remainingToFullKwh = (100 - socPercent) * constants.socToKwhMultiplier;
  const hoursUntil8am = staticDerived.hoursUntil8am[index]!;
  const { raw: overnightUseKwh, capped: cappedOvernightUseKwh } = overnightUse(hoursUntil8am, constants);

  const remainingSolarTodayKwh =
    row.solarForecastRemainingKwh ?? staticDerived.actualRemainingSolarTodayKwh[index]!;
  const predictedHvacKwh = row.predictedHeatingCoolingKwh ?? 0;
  const predictedHvacTodayKwh = row.predictedHeatingCoolingTodayKwh ?? predictedHvacKwh;
  const predictedHvacSolarKwh = row.predictedHeatingCoolingSolarHoursKwh ?? 0;

  const shortfall = solarShortfall({
    socPercent,
    remainingSolarTodayKwh,
    solarForecastTomorrowKwh: row.solarForecastTomorrowKwh,
    predictedHvacKwh,
    remainingExpectedLoadKwh: staticDerived.remainingPredictedLoadTodayKwh[index]!,
    constants,
  });

  const spare = -shortfall;

  const budget = remainingEnergyBudget({
    socPercent,
    hoursUntilTarget: hoursUntil8am,
    predictedHvacTodayKwh,
    evBatteryLevelPercent: row.evBatteryLevelPercent,
    constants,
  });

  const capacity = constants.batteryCapacityKwh;
  const hasSolarInfo =
    row.solarForecastRemainingKwh !== null || staticDerived.actualRemainingSolarTodayKwh[index]! > 0;
  const predictedSunsetSocPercent = hasSolarInfo
    ? round(clamp(((socKwh + Math.max(0, remainingSolarTodayKwh - predictedHvacSolarKwh)) / capacity) * 100, 0, 100), 2)
    : null;
  const predictedSunriseSocPercent = round(
    clamp(((socKwh - cappedOvernightUseKwh - predictedHvacKwh) / capacity) * 100, 0, 100),
    2,
  );

  return {
    socKwh: round(socKwh, 4),
    remainingToFullKwh: round(remainingToFullKwh, 4),
    hoursUntil8am,
    overnightUseKwh: round(overnightUseKwh, 4),
    cappedOvernightUseKwh: round(cappedOvernightUseKwh, 4),
    batteryEnergyAboveReserveKwh: round(Math.max(0, socKwh - constants.reserveKwh), 4),
    remainingSolarTodayKwh: round(remainingSolarTodayKwh, 4),
    solarShortfallKwh: round(shortfall, 4),
    spareEnergyKwh: round(spare, 4),
    remainingEnergyBudgetKwh: round(budget, 4),
    predictedSunsetSocPercent,
    predictedSunriseSocPercent,
    importPriceRankDay: staticDerived.importPriceRankDay[index] ?? null,
    exportPriceRankDay: staticDerived.exportPriceRankDay[index] ?? null,
    importPriceRankRemainingDay: staticDerived.importPriceRankRemainingDay[index] ?? null,
    exportPriceRankRemainingDay: staticDerived.exportPriceRankRemainingDay[index] ?? null,
    isMorning: staticDerived.isMorning[index]!,
    isMiddayMode: staticDerived.isMiddayMode[index]!,
    isAfternoonMode: staticDerived.isAfternoonMode[index]!,
    forecastBalance:{horizon:`end of local day ${row.date}`,targetBatteryEnergyKwh:round(constants.batteryCapacityKwh,4),currentBatteryEnergyKwh:round(socKwh,4),batteryEnergyRequiredKwh:round(Math.max(0,constants.batteryCapacityKwh-socKwh),4),predictedSolarKwh:round(remainingSolarTodayKwh,4),predictedBaseLoadKwh:round(staticDerived.remainingPredictedLoadTodayKwh[index]!,4),predictedHvacKwh:round(staticDerived.remainingPredictedHvacTodayKwh[index]!,4),committedEvKwh:0,otherFlexibleLoadKwh:0,solarShortfallKwh:round(shortfall,4),spareEnergyKwh:round(-shortfall,4),sources:{solar:row.predictedSolarSource??'perfect_forecast_proxy',baseLoad:'measured whole-site load projection',hvac:row.predictedHvacSource??'unavailable',ev:'active commitments only; none',battery:'simulated state'}},
  };
}
