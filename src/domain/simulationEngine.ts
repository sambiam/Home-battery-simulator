/**
 * Simulation engine: replays a strategy over the 30-minute interval grid,
 * simulating a virtual battery and pricing the resulting grid flows.
 *
 * Battery / grid model
 * --------------------
 * The engine works from the pre-battery "net load" of the house each
 * interval (positive = house needs energy, negative = excess solar):
 *   1. house load mapped   -> net = (load - solar) * 0.5h, treating a
 *      missing solar reading (e.g. no output before dawn) as 0 rather than
 *      unknown.
 *   2. no house load mapped -> net = recorded grid import - export,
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
  StrategyRule,
  Tariff,
} from './schema';
import { computeDerivedFields, precomputeStaticFields } from './derivedFields';
import { createTariffPricer, type PricerOptions } from './tariffEngine';
import { endConditionsMatch, evaluateCondition, FIELD_ACCESSORS, ruleMatches, selectRules, type RuleContext } from './strategyEngine';
import { INTERVAL_HOURS } from './time';
import { clamp, round } from './units';
import { buildPriceRankingMatches, buildHighestPredictedPricesMatches } from './priceRanking';
import { prepareCanonicalForecasts } from './forecastPreparation';
import { EV_CHARGING_EFFICIENCY } from './schema';
import { isEvPluggedIn, tripEnergyKwh, validatePluggedInSchedule } from './evSimulation';
import { validateRules } from './automationValidation';
import { toLocalWeekday } from './time';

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
    batteryThroughputKwh: number; predictedHvacEnergyKwh: number; evChargingEnergyKwh: number; evChargingLossKwh: number; evChargingFromSolarKwh: number; evChargingFromGridKwh: number; evDrivingEnergyKwh: number; evUnmetDrivingEnergyKwh: number; evDepartureTargetFailures: number; automationActivations: number; invalidConditionEvents: number; peakImportKw: number; peakExportKw: number;
    solarGenerationKwh:number; solarSelfConsumedKwh:number; solarExportedKwh:number; solarCurtailedKwh:number; batteryMinimumSocPercent:number; batteryMaximumSocPercent:number; evChargingCost:number; hvacFromSolarKwh:number; hvacFromBatteryKwh:number; hvacFromGridKwh:number;
  };
  warnings: DataWarning[];
}

/** Pre-battery net load (kWh) for one interval; see module docs. */
export function netLoadKwh(row: IntervalRow): number {
  if (row.houseLoadKw !== null) {
    // Missing solar (e.g. no reading before dawn) means no production, not
    // "unknown" — treating it as 0 matches resampling.ts's own convention
    // and avoids falling back to a recorded-grid reconstruction that silently
    // discards real load whenever the (real, since-replaced) battery already
    // covered it.
    return (row.houseLoadKw - (row.solarKw ?? 0)) * INTERVAL_HOURS;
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
  const { strategy, tariff, timezone } = input;
  const rows = prepareCanonicalForecasts(input.rows);
  const runtimeRules = validateRules(strategy.rules, rows).map(rule=>!strategy.ev?.enabled&&rule.conditions.some(c=>c.field.startsWith('ev'))?{...rule,validation:{valid:false,reasons:['EV conditions are unavailable because EV simulation is disabled.']}}:rule);
  const runtimeEvRules = validateRules(strategy.ev?.rules ?? [], rows);
  const warnings: DataWarning[] = [];
  for(const rule of [...runtimeRules,...runtimeEvRules])if(rule.enabled&&rule.validation?.valid===false)warnings.push({severity:'warning',code:'invalid-automation',message:`Automation "${rule.name}" did not run: ${rule.validation.reasons.join(' ')}`});
  if(strategy.ev?.enabled)for(const message of validatePluggedInSchedule(strategy.ev))warnings.push({severity:'error',code:'invalid-ev-schedule',message});
  const constants = strategy.constants;
  const battery = strategy.battery;
  const limits = batteryLimits(battery);
  const staticDerived = precomputeStaticFields(rows, timezone, constants);
  const pricer = createTariffPricer(tariff, input.pricerOptions ?? {});

  let socKwh = clamp(
    ((battery.startingSocPercent ?? 50) / 100) * battery.capacityKwh,
    limits.minKwh,
    limits.maxKwh,
  );

  const intervals: SimulatedInterval[] = new Array(rows.length);
  let currentDate = '';
  let importedTodayKwh = 0;
  let missingPriceCount = 0;
  const isBaseline = strategy.mode === 'recorded';
  const rankingPricer=createTariffPricer(tariff,input.pricerOptions??{});
  const effectiveRankingImport=rows.map(r=>{const x=rankingPricer.importCost(RATE_PROBE_KWH,{epochMs:r.epochMs,timezone,datasetImportPrice:r.importPricePerKwh,datasetExportPrice:r.exportPricePerKwh,importedTodayKwh:0});return x.missingPrice?null:x.rate;});
  const effectiveRankingExport=rows.map(r=>{const x=rankingPricer.exportRevenue(RATE_PROBE_KWH,{epochMs:r.epochMs,timezone,datasetImportPrice:r.importPricePerKwh,datasetExportPrice:r.exportPricePerKwh,importedTodayKwh:0});return x.missingPrice?null:x.rate;});
  const allConditions = [...runtimeRules, ...runtimeEvRules].flatMap(r=>[...r.conditions,...(r.endConditions??[])]);
  const rankingConditions = allConditions.filter(c=>c.field==='priceRanking');
  const rankingSlots = new Map(rankingConditions.map(c=>[c.id,buildPriceRankingMatches({epochs:rows.map(r=>r.epochMs),prices:c.ranking?.priceType==='export'?effectiveRankingExport:effectiveRankingImport,timezone,condition:c})]));
  const highestConditions = allConditions.filter(c=>c.field==='highestPredictedPrices');
  const highestSlots = new Map(highestConditions.map(c=>[c.id,buildHighestPredictedPricesMatches({epochs:rows.map(r=>r.epochMs),prices:c.highestPredictedPrices?.priceType==='export'?effectiveRankingExport:effectiveRankingImport,timezone,condition:c})]));
  const matchingConditionIds = (conditions:typeof allConditions, slots:Map<string,Set<number>>, epochMs:number) => new Set(conditions.filter(c=>slots.get(c.id)?.has(epochMs-epochMs%(30*60_000))).map(c=>c.id));
  let activeRule: { id: string; startedAt: number } | null = null;
  // Once an explicit Until condition ends a rule, keep it from immediately
  // restarting while its start conditions remain true. It becomes eligible
  // again after its trigger becomes false and later true again.
  const endedRuleIds = new Set<string>();
  let activeEvRule: { id:string; startedAt:number } | null = null;
  const endedEvRuleIds = new Set<string>();
  const ev = strategy.ev;
  let evEnergyKwh = ev?.enabled ? ev.usableCapacityKwh * ev.startingSocPercent / 100 : 0;
  let previousEvPlugged = ev?.enabled ? isEvPluggedIn(rows[0]?.epochMs ?? 0, timezone, ev) : false;
  const evPluggedTimeline=ev?.enabled?rows.map(r=>isEvPluggedIn(r.epochMs,timezone,ev)):[];
  const departuresByDate=new Map<string,number>(); if(ev?.enabled)for(let j=1;j<rows.length;j++)if(evPluggedTimeline[j-1]&&!evPluggedTimeline[j])departuresByDate.set(rows[j]!.date,(departuresByDate.get(rows[j]!.date)??0)+1);

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.date !== currentDate) {
      currentDate = row.date;
      importedTodayKwh = 0;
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
    let lifecycleStartReason: string | null = null;
    let lifecycleEndReason: string | null = null;
    let operatingMode: 'exporting' | 'importing' | 'general' | 'offGrid' | 'recorded' = isBaseline ? 'recorded' : 'general';
    let evPlugged = false, evSocStart: number|null = null, evDriving=0, evUnmet=0, evSupply=0, evAdded=0, evSolar=0, evGrid=0;

    if (isBaseline) {
      simImport = row.gridImportKwh;
      simExport = row.gridExportKwh;
      actionType = 'recorded';
      const physicalBalanceKwh=(row.solarKw??0)*INTERVAL_HOURS+simImport-(row.houseLoadKw??0)*INTERVAL_HOURS-simExport;
      socKwh=physicalBalanceKwh>=0?Math.min(limits.maxKwh,socKwh+physicalBalanceKwh*limits.chargeEff):Math.max(limits.minKwh,socKwh+physicalBalanceKwh/limits.dischargeEff);
    } else {
      const ctx: RuleContext = {
        row,
        derived,
        timezone,
        batterySocPercent: socStartPercent,
        batteryKwh: socKwh,
        effectiveImportPricePerKwh: importProbe.missingPrice ? null : importProbe.rate,
        effectiveExportPricePerKwh: exportProbe.missingPrice ? null : exportProbe.rate,
        priceRankingMatches: matchingConditionIds(rankingConditions, rankingSlots, row.epochMs),
        highestPredictedPricesMatches: matchingConditionIds(highestConditions, highestSlots, row.epochMs),
      };
      for (const rule of runtimeRules) {
        if (endedRuleIds.has(rule.id) && !ruleMatches(rule, ctx)) endedRuleIds.delete(rule.id);
      }
      let fired = selectRules(runtimeRules.filter((rule) => !endedRuleIds.has(rule.id)), ctx, strategy.combineCompatibleRules);
      const previousActiveId: string | null = activeRule === null ? null : activeRule.id;
      if (activeRule) {
        const active = runtimeRules.find((rule) => rule.id === activeRule!.id);
        const topFiredForPreempt = fired[0] ?? null;
        const preempted = !!active && !!topFiredForPreempt && topFiredForPreempt.id !== active.id && topFiredForPreempt.priority < active.priority;
        const expired = !!active?.maximumDurationMinutes && row.epochMs - activeRule.startedAt >= active.maximumDurationMinutes * 60_000;
        const ended = !!active && endConditionsMatch(active, ctx);
        const startNoLongerTrue = !!active && !(active.endConditions?.length) && !ruleMatches(active, ctx);
        if (!active || preempted || expired || ended || startNoLongerTrue) {
          lifecycleEndReason = preempted ? `displaced by higher-priority automation ${topFiredForPreempt!.name}` : expired ? 'maximum duration reached' : ended ? 'end condition matched' : 'start conditions no longer matched';
          // A rule ended by its own until clause can't immediately restart
          // this same interval — exclude it from this interval's candidates.
          if (ended && active) { endedRuleIds.add(active.id); fired = fired.filter((rule) => rule.id !== active.id); }
          activeRule = null;
        }
      }
      const topFired = fired[0] ?? null;
      // A still-active rule (not cleared above) holds through its own until
      // condition even if a same/lower-priority rule tops this interval's
      // fresh matches; only a strictly higher-priority match pre-empts it.
      let winner: StrategyRule | null = null;
      let winnerRuleList: StrategyRule[] = [];
      if (activeRule) {
        winner = runtimeRules.find((rule) => rule.id === activeRule!.id) ?? null;
        winnerRuleList = topFired?.id === winner?.id ? fired : winner ? [winner] : [];
      } else if (topFired) {
        winner = topFired;
        winnerRuleList = fired;
        activeRule = { id: winner.id, startedAt: row.epochMs };
      }
      const primaryAction = winner?.action.type;
      if (primaryAction === 'export') operatingMode = 'exporting';
      else if (primaryAction === 'import') operatingMode = 'importing';
      lifecycleStartReason = winner && previousActiveId !== winner.id ? 'start conditions matched' : null;
      if (winnerRuleList.length > 0) {
        triggeredRuleId = winnerRuleList[0]!.id;
        triggeredRuleName = winnerRuleList[0]!.name;
      }
      const fired2 = winnerRuleList;

      const net = netLoadKwh(row);
      let forceOffGrid = false;
      let gridToBatt = 0; // kWh drawn from grid into the battery (grid side)
      let solarToBatt = 0; // kWh of excess solar absorbed (input side)
      let battToLoad = 0; // kWh delivered to the house
      let battToGrid = 0; // kWh delivered to the grid
      let chargeBudget = limits.chargeBudgetKwh;
      let dischargeBudget = limits.dischargeBudgetKwh;
      const actionNames: string[] = [];

      for (const rule of fired2) {
        const action = rule.action;
        switch (action.type) {
          case 'general': actionNames.push('general'); break;
          case 'offGrid': forceOffGrid=true; actionNames.push('offGrid'); break;
          case 'import': {
            const headroom = Math.max(0, limits.maxKwh - socKwh) / limits.chargeEff;
            const energy = Math.max(0, Math.min(chargeBudget, headroom));
            gridToBatt += energy;
            socKwh += energy * limits.chargeEff;
            chargeBudget -= energy;
            actionNames.push(action.type);
            break;
          }
          case 'export': {
            const available = Math.max(0, socKwh - limits.dischargeFloorKwh) * limits.dischargeEff;
            const energy = Math.max(0, Math.min(dischargeBudget, available));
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
      if (forceOffGrid) operatingMode = 'offGrid';

      // Default self-consumption with whatever budget remains.
      if (net > 0 && dischargeBudget > 0 && operatingMode !== 'exporting') {
        const available = Math.max(0, socKwh - limits.dischargeFloorKwh) * limits.dischargeEff;
        const delivered = Math.min(net, dischargeBudget, available);
        if (delivered > 0) {
          battToLoad = delivered;
          socKwh -= delivered / limits.dischargeEff;
        }
      } else if (net < 0 && chargeBudget > 0) {
        const headroom = Math.max(0, limits.maxKwh - socKwh) / limits.chargeEff;
        const absorbed = Math.min(-net, chargeBudget, headroom);
        if (absorbed > 0) {
          solarToBatt = absorbed;
          socKwh += absorbed * limits.chargeEff;
        }
      }

      socKwh = clamp(socKwh, 0, battery.capacityKwh);
      simImport = Math.max(0, Math.max(0, net) - battToLoad + gridToBatt);
      if (forceOffGrid) simImport = 0;
      simExport = Math.max(0, Math.max(0, -net) - solarToBatt + battToGrid);
      actionKwh = round(gridToBatt + battToGrid, 6);
      actionType =
        actionNames.length > 0 ? actionNames.join('+') : battToLoad > 0 || solarToBatt > 0 ? 'selfConsumption' : 'idle';
    }

    if (ev?.enabled) {
      evPlugged = isEvPluggedIn(row.epochMs, timezone, ev);
      evSocStart = ev.usableCapacityKwh > 0 ? evEnergyKwh / ev.usableCapacityKwh * 100 : 0;
      if (previousEvPlugged && !evPlugged) {
        const weekday = toLocalWeekday(row.epochMs,timezone);
        const dailyDistance = weekday>=6 ? ev.weekendDistanceKm : ev.weekdayDistanceKm;
        const distance = dailyDistance / Math.max(1,departuresByDate.get(row.date)??1);
        evDriving = tripEnergyKwh(distance, ev); evUnmet=Math.max(0,evDriving-evEnergyKwh); evEnergyKwh=Math.max(0,evEnergyKwh-evDriving);
      }
      const evCtx: RuleContext = { row, derived, timezone, batterySocPercent:socStartPercent,batteryKwh:socKwh,effectiveImportPricePerKwh:importProbe.missingPrice?null:importProbe.rate,effectiveExportPricePerKwh:exportProbe.missingPrice?null:exportProbe.rate,priceRankingMatches:matchingConditionIds(rankingConditions, rankingSlots, row.epochMs),highestPredictedPricesMatches:matchingConditionIds(highestConditions, highestSlots, row.epochMs),evPluggedIn:evPlugged,evSocPercent:ev.usableCapacityKwh?evEnergyKwh/ev.usableCapacityKwh*100:0,evRemainingRangeKm:ev.usableCapacityKwh?evEnergyKwh/ev.usableCapacityKwh*ev.ratedRangeKm:0,evEnergyRequiredKwh:Math.max(0,ev.usableCapacityKwh*ev.desiredDepartureSocPercent/100-evEnergyKwh),siteImportHeadroomKw:Math.max(0,(battery.siteImportLimitKw??Infinity)-simImport/INTERVAL_HOURS) };
      for (const rule of runtimeEvRules) {
        if (endedEvRuleIds.has(rule.id) && !ruleMatches(rule, evCtx)) endedEvRuleIds.delete(rule.id);
      }
      let evCandidates = selectRules(runtimeEvRules.filter((rule) => !endedEvRuleIds.has(rule.id)), evCtx, false);
      if (activeEvRule) {
        const active = runtimeEvRules.find((rule) => rule.id === activeEvRule!.id);
        const topEvFiredForPreempt = evCandidates[0] ?? null;
        const preempted = !!active && !!topEvFiredForPreempt && topEvFiredForPreempt.id !== active.id && topEvFiredForPreempt.priority < active.priority;
        const ended = !!active && endConditionsMatch(active, evCtx);
        const expired = !!active?.maximumDurationMinutes && row.epochMs - activeEvRule.startedAt >= active.maximumDurationMinutes * 60_000;
        const startNoLongerTrue = !!active && !(active.endConditions?.length) && !ruleMatches(active, evCtx);
        if (!active || preempted || ended || expired || startNoLongerTrue) {
          if (ended && active) { endedEvRuleIds.add(active.id); evCandidates = evCandidates.filter((rule) => rule.id !== active.id); }
          activeEvRule = null;
        }
      }
      const topEvFired = evCandidates[0] ?? null;
      let evRule: StrategyRule | null = null;
      if (activeEvRule) {
        evRule = runtimeEvRules.find((rule) => rule.id === activeEvRule!.id) ?? null;
      } else if (topEvFired) {
        evRule = topEvFired;
        activeEvRule = { id: evRule.id, startedAt: row.epochMs };
      }
      if(evPlugged&&evRule&&evRule.action.type!=='pauseEvCharging'){
        let power=ev.maximumChargingPowerKw;
        if(evRule.action.type==='chargeEvAtPower')power=Math.min(power,Math.max(0,evRule.action.powerKw??0));
        const target=evRule.action.type==='chargeEvToSoc'?(evRule.action.targetSocPercent??ev.desiredDepartureSocPercent):100;
        const supplyHeadroom=Math.max(0,(ev.usableCapacityKwh*target/100-evEnergyKwh)/EV_CHARGING_EFFICIENCY);
        evSupply=Math.min(power*INTERVAL_HOURS,supplyHeadroom,(evCtx.siteImportHeadroomKw!+simExport/INTERVAL_HOURS)*INTERVAL_HOURS);
        if(evRule.action.type==='chargeEvFromSolarSurplus')evSupply=Math.min(evSupply,simExport);
        evSolar=Math.min(evSupply,simExport); simExport-=evSolar; evGrid=evSupply-evSolar; simImport+=evGrid; evAdded=evSupply*EV_CHARGING_EFFICIENCY;evEnergyKwh+=evAdded;
      }
      previousEvPlugged=evPlugged;
    }
    // A site meter has one net direction per interval. Resolve any residual
    // conflict (for example forced export against house/EV demand) according
    // to the winning automation mode, then fall back to net exchange.
    if (simImport > 0 && simExport > 0) { const netExchange = simImport - simExport; simImport = Math.max(0, netExchange); simExport = Math.max(0, -netExchange); }
    simImport=Math.min(simImport,(battery.siteImportLimitKw??Infinity)*INTERVAL_HOURS); simExport=Math.min(simExport,(battery.siteExportLimitKw??Infinity)*INTERVAL_HOURS);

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
      predictedHvacEnergyKwh: row.predictedHvacEnergyKwh,
      evEnabled: !!ev?.enabled,
      evPluggedIn: ev?.enabled ? evPlugged : false,
      evSocStartPercent: evSocStart,
      evSocEndPercent: ev?.enabled && ev.usableCapacityKwh ? round(evEnergyKwh/ev.usableCapacityKwh*100,3) : null,
      evRemainingRangeKm: ev?.enabled && ev.usableCapacityKwh ? round(evEnergyKwh/ev.usableCapacityKwh*ev.ratedRangeKm,2) : null,
      evChargingSupplyKwh:round(evSupply,6), evBatteryEnergyAddedKwh:round(evAdded,6), evChargingLossKwh:round(evSupply-evAdded,6), evChargingFromSolarKwh:round(evSolar,6), evChargingFromGridKwh:round(evGrid,6), evDrivingEnergyKwh:round(evDriving,6), evUnmetDrivingEnergyKwh:round(evUnmet,6),
      batterySocStartPercent: round(socStartPercent, 3),
      batterySocEndPercent: round(socEndPercent, 3),
      actionType,
      operatingMode,
      actionKwh,
      triggeredRuleId,
      triggeredRuleName,
      automationTrace: isBaseline ? undefined : (() => {
        const ctx: RuleContext = { row, derived, timezone, batterySocPercent: socStartPercent, batteryKwh: (socStartPercent/100)*battery.capacityKwh, effectiveImportPricePerKwh: importProbe.missingPrice ? null : importProbe.rate, effectiveExportPricePerKwh: exportProbe.missingPrice ? null : exportProbe.rate, priceRankingMatches:matchingConditionIds(rankingConditions, rankingSlots, row.epochMs), highestPredictedPricesMatches:matchingConditionIds(highestConditions, highestSlots, row.epochMs) };
        const qualifying = runtimeRules.filter((rule) => ruleMatches(rule, ctx)).sort((a,b)=>a.priority-b.priority);
        return { qualifyingRuleIds: qualifying.map(r=>r.id), selectedRuleId: triggeredRuleId, startReason: lifecycleStartReason, endReason: lifecycleEndReason, displacedRuleIds: qualifying.slice(1).map(r=>r.id), physicalLimit: actionKwh === 0 && triggeredRuleId ? 'requested action produced no energy; SOC or power limit may apply' : null, evaluations: runtimeRules.flatMap(rule => rule.conditions.map(condition => { const info=FIELD_ACCESSORS[condition.field]; const value=info.get(ctx); return { conditionId:condition.id, field:condition.field, value, unit:info.unit, available:value !== null && !Number.isNaN(value), passed:evaluateCondition(condition,ctx), source:condition.field === 'predictedHeatingCoolingKwh' ? 'perfect_forecast_proxy' : condition.field.includes('Price') ? 'tariff_or_derived' : 'canonical_interval', perfectForecastProxy:condition.field === 'predictedHeatingCoolingKwh' }; })) };
      })(),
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
    batteryThroughputKwh:round(intervals.reduce((s,x)=>s+x.actionKwh,0),3),
    predictedHvacEnergyKwh:round(intervals.reduce((s,x)=>s+(x.predictedHvacEnergyKwh??0),0),3),
    evChargingEnergyKwh:round(intervals.reduce((s,x)=>s+(x.evBatteryEnergyAddedKwh??0),0),3),
    evChargingLossKwh:round(intervals.reduce((s,x)=>s+(x.evChargingLossKwh??0),0),3),
    evChargingFromSolarKwh:round(intervals.reduce((s,x)=>s+(x.evChargingFromSolarKwh??0),0),3),
    evChargingFromGridKwh:round(intervals.reduce((s,x)=>s+(x.evChargingFromGridKwh??0),0),3),
    evDrivingEnergyKwh:round(intervals.reduce((s,x)=>s+(x.evDrivingEnergyKwh??0),0),3),
    evUnmetDrivingEnergyKwh:round(intervals.reduce((s,x)=>s+(x.evUnmetDrivingEnergyKwh??0),0),3),
    evDepartureTargetFailures:intervals.filter(x=>(x.evDrivingEnergyKwh??0)>0&&(x.evSocStartPercent??100)<(strategy.ev?.desiredDepartureSocPercent??0)).length,
    automationActivations:intervals.filter(x=>x.automationTrace?.startReason).length,
    invalidConditionEvents:intervals.reduce((s,x)=>s+(x.automationTrace?.evaluations.filter(e=>!e.available).length??0),0),
    peakImportKw:round(Math.max(0,...intervals.map(x=>x.simulatedGridImportKwh/INTERVAL_HOURS)),3), peakExportKw:round(Math.max(0,...intervals.map(x=>x.simulatedGridExportKwh/INTERVAL_HOURS)),3),
    solarGenerationKwh:round(intervals.reduce((s,x)=>s+Math.max(0,x.solarKw??0)*INTERVAL_HOURS,0),3),
    solarSelfConsumedKwh:round(intervals.reduce((s,x)=>{const solar=Math.max(0,x.solarKw??0)*INTERVAL_HOURS;return s+Math.max(0,solar-Math.min(solar,x.simulatedGridExportKwh));},0),3),
    solarExportedKwh:round(intervals.reduce((s,x)=>{const solar=Math.max(0,x.solarKw??0)*INTERVAL_HOURS;return s+Math.min(solar,x.simulatedGridExportKwh);},0),3), solarCurtailedKwh:0,
    batteryMinimumSocPercent:round(Math.min(...intervals.map(x=>x.batterySocEndPercent)),3),batteryMaximumSocPercent:round(Math.max(...intervals.map(x=>x.batterySocEndPercent)),3),
    evChargingCost:round(intervals.reduce((s,x)=>s+(x.evChargingFromGridKwh??0)*x.importPricePerKwh,0),2),
    hvacFromSolarKwh:round(intervals.reduce((s,x)=>{const load=Math.max(0,x.houseLoadKw??0)*INTERVAL_HOURS,h=x.predictedHvacEnergyKwh??0,solar=Math.min(load,Math.max(0,x.solarKw??0)*INTERVAL_HOURS);return s+(load?h*solar/load:0);},0),3),
    hvacFromGridKwh:round(intervals.reduce((s,x)=>{const load=Math.max(0,x.houseLoadKw??0)*INTERVAL_HOURS,h=x.predictedHvacEnergyKwh??0,grid=Math.min(load,Math.max(0,x.simulatedGridImportKwh-(x.evChargingFromGridKwh??0)));return s+(load?h*grid/load:0);},0),3),
    hvacFromBatteryKwh:round(intervals.reduce((s,x)=>{const load=Math.max(0,x.houseLoadKw??0)*INTERVAL_HOURS,h=x.predictedHvacEnergyKwh??0,solar=Math.min(load,Math.max(0,x.solarKw??0)*INTERVAL_HOURS),grid=Math.min(load,Math.max(0,x.simulatedGridImportKwh-(x.evChargingFromGridKwh??0)));return s+(load?h*Math.max(0,load-solar-grid)/load:0);},0),3),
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
