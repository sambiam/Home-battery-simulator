/**
 * Simulation engine: replays a strategy over the 30-minute interval grid,
 * simulating a virtual battery and pricing the resulting grid flows.
 *
 * Battery / grid model
 * --------------------
 * The engine works from the pre-battery "net load" of the house each
 * interval (positive = house needs energy, negative = excess solar):
 *   1. house load + solar mapped   -> net = (load - solar) * 0.5h
 *   2. otherwise                   -> net = recorded grid import - export,
 *      with the recorded battery's contribution removed when a battery
 *      power sensor is mapped (so the virtual battery replaces the real one
 *      rather than stacking on top of it).
 * The virtual battery then serves load / absorbs excess solar by default
 * (self-consumption), unless rules override behaviour for the interval.
 * Efficiency uses sqrt(roundTrip) on charge and sqrt(roundTrip) on
 * discharge; power limits and SOC min/max are enforced every interval.
 *
 * Baseline strategies (mode === 'recorded') replay historical grid flows
 * untouched.
 */
import type {
  BatterySettings,
  DailySummary,
  DataWarning,
  IntervalRow,
  MonthlySummary,
  SimulatedInterval,
  Strategy,
  Tariff,
} from './schema';
import { computeDerivedFields, precomputeStaticFields } from './derivedFields';
import { createTariffPricer, type PricerOptions } from './tariffEngine';
import { selectRules, type RuleContext } from './strategyEngine';
import { INTERVAL_HOURS } from './time';
import { clamp, round } from './units';

/**
 * Bump on any change that could alter simulation results. Recorded in every
 * SimulationResult so historical runs remain attributable to exact logic.
 */
export const ENGINE_VERSION = '1.1.0';

/**
 * Negligible probe quantity used to read a tariff's current $/kWh rate
 * ahead of knowing the interval's actual import/export kWh (rules must see
 * "what would this cost right now", not the cost of a specific flow). Rate
 * is independent of the probed quantity for every pricer except tiered,
 * where a near-zero probe still reflects whichever side of the daily
 * allowance the interval falls on.
 */
const RATE_PROBE_KWH = 1e-6;

export interface SimulationRunInput {
  rows: IntervalRow[];
  strategy: Strategy;
  tariff: Tariff;
  timezone: string;
  pricerOptions?: PricerOptions;
}

export interface SimulationRunOutput {
  intervals: SimulatedInterval[];
  daily: DailySummary[];
  monthly: MonthlySummary[];
  totals: {
    importKwh: number;
    exportKwh: number;
    importCost: number;
    exportRevenue: number;
    supplyCharge: number;
    netCost: number;
  };
  warnings: DataWarning[];
}

/** Pre-battery net load (kWh) for one interval; see module docs. */
export function netLoadKwh(row: IntervalRow): number {
  if (row.houseLoadKw !== null && row.solarKw !== null) {
    return (row.houseLoadKw - row.solarKw) * INTERVAL_HOURS;
  }
  const recordedNet = row.gridImportKwh - row.gridExportKwh;
  // batteryPowerKw is normalised to positive = charging during resampling.
  const recordedBattery = (row.batteryPowerKw ?? 0) * INTERVAL_HOURS;
  return recordedNet - recordedBattery;
}

interface BatteryLimits {
  minKwh: number;
  maxKwh: number;
  /** Floor for exports & default discharge: max(min SOC, reserve). */
  dischargeFloorKwh: number;
  chargeBudgetKwh: number;
  dischargeBudgetKwh: number;
  chargeEff: number;
  dischargeEff: number;
}

function batteryLimits(battery: BatterySettings): BatteryLimits {
  const eff = Math.sqrt(clamp(battery.roundTripEfficiency, 0.01, 1));
  return {
    minKwh: (battery.minSocPercent / 100) * battery.capacityKwh,
    maxKwh: (battery.maxSocPercent / 100) * battery.capacityKwh,
    dischargeFloorKwh: Math.max((battery.minSocPercent / 100) * battery.capacityKwh, battery.reserveKwh),
    chargeBudgetKwh: battery.chargePowerKw * INTERVAL_HOURS,
    dischargeBudgetKwh: battery.dischargePowerKw * INTERVAL_HOURS,
    chargeEff: eff,
    dischargeEff: eff,
  };
}

export function runSimulation(input: SimulationRunInput): SimulationRunOutput {
  const { rows, strategy, tariff, timezone } = input;
  const warnings: DataWarning[] = [];
  const constants = strategy.constants;
  const battery = strategy.battery;
  const limits = batteryLimits(battery);
  const staticDerived = precomputeStaticFields(rows, timezone, constants);
  const pricer = createTariffPricer(tariff, input.pricerOptions ?? {});

  const firstSoc = rows.find((r) => r.batterySocPercent !== null)?.batterySocPercent;
  let socKwh = clamp(
    ((firstSoc ?? 50) / 100) * battery.capacityKwh,
    limits.minKwh,
    limits.maxKwh,
  );

  const intervals: SimulatedInterval[] = new Array(rows.length);
  let currentDate = '';
  let importedTodayKwh = 0;
  let missingPriceCount = 0;
  const isBaseline = strategy.mode === 'recorded';

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.date !== currentDate) {
      currentDate = row.date;
      importedTodayKwh = 0;
    }

    // Baseline follows the recorded SOC when available.
    if (isBaseline && row.batterySocPercent !== null) {
      socKwh = (row.batterySocPercent / 100) * battery.capacityKwh;
    }

    const socStartPercent = (socKwh / battery.capacityKwh) * 100;
    const derived = computeDerivedFields(row, i, staticDerived, socStartPercent, constants);

    // Built ahead of the flow simulation: rules must see the tariff's actual
    // $/kWh for this interval (what the Price chart shows and what will be
    // billed), not a value that depends on the flow the rules themselves
    // are about to decide.
    const priceCtx = {
      epochMs: row.epochMs,
      timezone,
      datasetImportPrice: row.importPricePerKwh,
      datasetExportPrice: row.exportPricePerKwh,
      importedTodayKwh,
    };
    const importProbe = pricer.importCost(RATE_PROBE_KWH, priceCtx);
    const exportProbe = pricer.exportRevenue(RATE_PROBE_KWH, priceCtx);

    let simImport: number;
    let simExport: number;
    let actionType = 'idle';
    let actionKwh = 0;
    let triggeredRuleId: string | null = null;
    let triggeredRuleName: string | null = null;

    if (isBaseline) {
      simImport = row.gridImportKwh;
      simExport = row.gridExportKwh;
      actionType = 'recorded';
    } else {
      const ctx: RuleContext = {
        row,
        derived,
        timezone,
        batterySocPercent: socStartPercent,
        batteryKwh: socKwh,
        effectiveImportPricePerKwh: importProbe.missingPrice ? null : importProbe.rate,
        effectiveExportPricePerKwh: exportProbe.missingPrice ? null : exportProbe.rate,
      };
      const fired = selectRules(strategy.rules, ctx, strategy.combineCompatibleRules);
      if (fired.length > 0) {
        triggeredRuleId = fired[0]!.id;
        triggeredRuleName = fired[0]!.name;
      }

      const net = netLoadKwh(row);
      let allowCharge = true;
      let allowDischarge = true;
      let gridToBatt = 0; // kWh drawn from grid into the battery (grid side)
      let solarToBatt = 0; // kWh of excess solar absorbed (input side)
      let battToLoad = 0; // kWh delivered to the house
      let battToGrid = 0; // kWh delivered to the grid
      let chargeBudget = limits.chargeBudgetKwh;
      let dischargeBudget = limits.dischargeBudgetKwh;
      const actionNames: string[] = [];

      for (const rule of fired) {
        const action = rule.action;
        switch (action.type) {
          case 'doNothing':
            actionNames.push('doNothing');
            break;
          case 'reserveBattery':
            allowDischarge = false;
            actionNames.push('reserveBattery');
            break;
          case 'disableExport':
            actionNames.push('disableExport');
            break;
          case 'disableCharging':
            allowCharge = false;
            actionNames.push('disableCharging');
            break;
          case 'chargeFromGrid':
          case 'chargeFromGridToSoc':
          case 'chargeFromGridKwh': {
            let requested = chargeBudget;
            if (action.type === 'chargeFromGridToSoc') {
              const targetKwh = ((action.targetSocPercent ?? 100) / 100) * battery.capacityKwh;
              requested = Math.max(0, targetKwh - socKwh) / limits.chargeEff;
            } else if (action.type === 'chargeFromGridKwh') {
              requested = action.kwh ?? 0;
            }
            const headroom = Math.max(0, limits.maxKwh - socKwh) / limits.chargeEff;
            const energy = Math.max(0, Math.min(requested, chargeBudget, headroom));
            gridToBatt += energy;
            socKwh += energy * limits.chargeEff;
            chargeBudget -= energy;
            actionNames.push(action.type);
            break;
          }
          case 'exportFromBattery':
          case 'exportToSoc':
          case 'exportKwh': {
            let floor = limits.dischargeFloorKwh;
            let requested = dischargeBudget;
            if (action.type === 'exportToSoc') {
              const targetKwh = ((action.targetSocPercent ?? 0) / 100) * battery.capacityKwh;
              floor = Math.max(floor, targetKwh);
            } else if (action.type === 'exportKwh') {
              requested = action.kwh ?? 0;
            }
            const available = Math.max(0, socKwh - floor) * limits.dischargeEff;
            const energy = Math.max(0, Math.min(requested, dischargeBudget, available));
            battToGrid += energy;
            socKwh -= energy / limits.dischargeEff;
            dischargeBudget -= energy;
            actionNames.push(action.type);
            break;
          }
          default:
            break;
        }
      }

      // Default self-consumption with whatever budget remains.
      if (net > 0 && allowDischarge && dischargeBudget > 0) {
        const available = Math.max(0, socKwh - limits.dischargeFloorKwh) * limits.dischargeEff;
        const delivered = Math.min(net, dischargeBudget, available);
        if (delivered > 0) {
          battToLoad = delivered;
          socKwh -= delivered / limits.dischargeEff;
        }
      } else if (net < 0 && allowCharge && chargeBudget > 0) {
        const headroom = Math.max(0, limits.maxKwh - socKwh) / limits.chargeEff;
        const absorbed = Math.min(-net, chargeBudget, headroom);
        if (absorbed > 0) {
          solarToBatt = absorbed;
          socKwh += absorbed * limits.chargeEff;
        }
      }

      socKwh = clamp(socKwh, 0, battery.capacityKwh);
      simImport = Math.max(0, Math.max(0, net) - battToLoad + gridToBatt);
      simExport = Math.max(0, Math.max(0, -net) - solarToBatt + battToGrid);
      actionKwh = round(gridToBatt + battToGrid, 6);
      actionType =
        actionNames.length > 0 ? actionNames.join('+') : battToLoad > 0 || solarToBatt > 0 ? 'selfConsumption' : 'idle';
    }

    const imp = pricer.importCost(simImport, priceCtx);
    const exp = pricer.exportRevenue(simExport, priceCtx);
    if ((imp.missingPrice && simImport > 0) || (exp.missingPrice && simExport > 0)) missingPriceCount++;
    importedTodayKwh += simImport;

    const socEndPercent = (socKwh / battery.capacityKwh) * 100;
    intervals[i] = {
      timestamp: row.timestamp,
      epochMs: row.epochMs,
      date: row.date,
      strategyId: strategy.id,
      tariffId: tariff.id,
      baseGridImportKwh: row.gridImportKwh,
      baseGridExportKwh: row.gridExportKwh,
      simulatedGridImportKwh: round(simImport, 6),
      simulatedGridExportKwh: round(simExport, 6),
      houseLoadKw: row.houseLoadKw,
      solarKw: row.solarKw,
      batterySocStartPercent: round(socStartPercent, 3),
      batterySocEndPercent: round(socEndPercent, 3),
      actionType,
      actionKwh,
      triggeredRuleId,
      triggeredRuleName,
      importPricePerKwh: round(imp.rate, 6),
      exportPricePerKwh: round(exp.rate, 6),
      importCost: round(imp.amount, 6),
      exportRevenue: round(exp.amount, 6),
      netCost: round(imp.amount - exp.amount, 6),
      derived,
    };
  }

  if (missingPriceCount > 0) {
    warnings.push({
      severity: 'warning',
      code: 'missing-tariff-prices',
      message: `${missingPriceCount} interval(s) with grid flow had no price under tariff "${tariff.name}". Their energy was priced at $0 — check wholesale price coverage.`,
    });
  }

  const daily = buildDailySummaries(intervals, strategy.name, tariff.name, pricer.dailySupplyCharge);
  const monthly = buildMonthlySummaries(daily);
  const totals = {
    importKwh: round(daily.reduce((s, d) => s + d.importKwh, 0), 3),
    exportKwh: round(daily.reduce((s, d) => s + d.exportKwh, 0), 3),
    importCost: round(daily.reduce((s, d) => s + d.importCost, 0), 2),
    exportRevenue: round(daily.reduce((s, d) => s + d.exportRevenue, 0), 2),
    supplyCharge: round(daily.reduce((s, d) => s + d.supplyCharge, 0), 2),
    netCost: round(daily.reduce((s, d) => s + d.netCost, 0), 2),
  };

  return { intervals, daily, monthly, totals, warnings };
}

export function buildDailySummaries(
  intervals: SimulatedInterval[],
  strategyName: string,
  tariffName: string,
  dailySupplyCharge: number,
): DailySummary[] {
  const byDate = new Map<string, DailySummary>();
  for (const iv of intervals) {
    let day = byDate.get(iv.date);
    if (!day) {
      day = {
        date: iv.date,
        strategyName,
        tariffName,
        importKwh: 0,
        exportKwh: 0,
        importCost: 0,
        exportRevenue: 0,
        supplyCharge: dailySupplyCharge,
        netCost: dailySupplyCharge,
      };
      byDate.set(iv.date, day);
    }
    day.importKwh += iv.simulatedGridImportKwh;
    day.exportKwh += iv.simulatedGridExportKwh;
    day.importCost += iv.importCost;
    day.exportRevenue += iv.exportRevenue;
    day.netCost += iv.netCost;
  }
  const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const d of days) {
    d.importKwh = round(d.importKwh, 3);
    d.exportKwh = round(d.exportKwh, 3);
    d.importCost = round(d.importCost, 4);
    d.exportRevenue = round(d.exportRevenue, 4);
    d.netCost = round(d.netCost, 4);
  }
  return days;
}

export function buildMonthlySummaries(daily: DailySummary[]): MonthlySummary[] {
  const byMonth = new Map<string, MonthlySummary>();
  for (const day of daily) {
    const month = day.date.slice(0, 7);
    let m = byMonth.get(month);
    if (!m) {
      m = {
        month,
        strategyName: day.strategyName,
        tariffName: day.tariffName,
        importKwh: 0,
        exportKwh: 0,
        importCost: 0,
        exportRevenue: 0,
        supplyCharge: 0,
        netCost: 0,
        averageImportPrice: null,
        averageExportPrice: null,
      };
      byMonth.set(month, m);
    }
    m.importKwh += day.importKwh;
    m.exportKwh += day.exportKwh;
    m.importCost += day.importCost;
    m.exportRevenue += day.exportRevenue;
    m.supplyCharge += day.supplyCharge;
    m.netCost += day.netCost;
  }
  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  for (const m of months) {
    m.averageImportPrice = m.importKwh > 0 ? round(m.importCost / m.importKwh, 5) : null;
    m.averageExportPrice = m.exportKwh > 0 ? round(m.exportRevenue / m.exportKwh, 5) : null;
    m.importKwh = round(m.importKwh, 3);
    m.exportKwh = round(m.exportKwh, 3);
    m.importCost = round(m.importCost, 2);
    m.exportRevenue = round(m.exportRevenue, 2);
    m.supplyCharge = round(m.supplyCharge, 2);
    m.netCost = round(m.netCost, 2);
  }
  return months;
}
