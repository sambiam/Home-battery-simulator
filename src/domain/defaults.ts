/**
 * Built-in example tariffs and starter strategies, seeded into the local
 * database on first run. Deterministic ids make seeding idempotent.
 *
 * Rates are illustrative South Australian residential numbers — users are
 * expected to edit them (which creates new versions).
 */
import type {
  FixedTariff,
  RuleAction,
  RuleCondition,
  Strategy,
  StrategyRule,
  Tariff,
  TieredTariff,
  TimeOfUseTariff,
  WholesaleTariff,
} from './schema';
import { DEFAULT_BATTERY, DEFAULT_CONSTANTS, DEFAULT_EV_CONFIGURATION } from './schema';

const CREATED = '2026-01-01T00:00:00.000Z';

function meta(id: string, name: string, notes: string) {
  return { id, version: 1, name, notes, createdAt: CREATED, locked: false };
}

// ---------------------------------------------------------------------------
// Tariffs
// ---------------------------------------------------------------------------

export const DEFAULT_FIXED_TARIFF: FixedTariff = {
  ...meta('tariff_fixed_example', 'Fixed rate example', 'Illustrative flat-rate plan.'),
  kind: 'fixed',
  dailySupplyCharge: 1.1,
  importRate: 0.4,
  exportRate: 0.04,
};

export const DEFAULT_TOU_TARIFF: TimeOfUseTariff = {
  ...meta(
    'tariff_tou_example',
    'Time-of-use example',
    'Peak / off-peak / solar-sponge import, with an independent export schedule (many retailers price feed-in on a different clock).',
  ),
  kind: 'timeOfUse',
  dailySupplyCharge: 1.2,
  defaultImportRate: 0.35,
  defaultExportRate: 0.04,
  importBrackets: [
    { id: 'peak', name: 'Peak', startTime: '15:00', endTime: '01:00', days: 'all', months: [], rate: 0.55 },
    {
      id: 'solar-sponge',
      name: 'Solar sponge',
      startTime: '10:00',
      endTime: '15:00',
      days: 'all',
      months: [],
      rate: 0.18,
    },
    { id: 'off-peak', name: 'Off-peak', startTime: '01:00', endTime: '10:00', days: 'all', months: [], rate: 0.3 },
  ],
  exportBrackets: [
    {
      id: 'export-evening',
      name: 'Evening export premium',
      startTime: '16:00',
      endTime: '21:00',
      days: 'all',
      months: [],
      rate: 0.1,
    },
    {
      id: 'export-solar-sponge',
      name: 'Midday export (oversupply)',
      startTime: '11:00',
      endTime: '15:00',
      days: 'all',
      months: [],
      rate: 0,
    },
  ],
};

export const DEFAULT_TIERED_TARIFF: TieredTariff = {
  ...meta('tariff_tiered_example', 'Tiered example', 'First 11 kWh/day at a lower rate.'),
  kind: 'tiered',
  dailySupplyCharge: 1.0,
  tier1DailyAllowanceKwh: 11,
  tier1Rate: 0.38,
  tier2Rate: 0.45,
  exportRate: 0.04,
  touMode: 'standalone',
  brackets: [],
};

export const DEFAULT_WHOLESALE_TARIFF: WholesaleTariff = {
  ...meta(
    'tariff_wholesale_example',
    'Wholesale (dataset prices)',
    'Uses the import/export price sensors from your Home Assistant data, falling back to the bundled sample history.',
  ),
  kind: 'wholesale',
  dailySupplyCharge: 1.5,
  priceSource: 'dataset',
  importAdderPerKwh: 0,
  exportAdderPerKwh: 0,
  customPrices: null,
};

export const DEFAULT_AGL_EV_SAVER_TARIFF: TimeOfUseTariff = {
  ...meta('tariff_agl_ev_saver', 'AGL EV saver', 'shoulder rate'),
  kind: 'timeOfUse',
  dailySupplyCharge: 1.71,
  defaultImportRate: 0.35,
  defaultExportRate: 0.04,
  importBrackets: [
    { id: 'br_agl_peak', name: 'Peak', startTime: '06:00', endTime: '10:00', days: 'all', months: [], rate: 0.5094 },
    { id: 'br_agl_peak2', name: 'Peak 2', startTime: '15:00', endTime: '24:00', days: 'all', months: [], rate: 0.5094 },
    { id: 'br_agl_shoulder', name: 'Shoulder', startTime: '10:00', endTime: '15:00', days: 'all', months: [], rate: 0.16181 },
    { id: 'br_agl_overnight', name: 'cheap overnight', startTime: '00:00', endTime: '6:00', days: 'all', months: [], rate: 0.08 },
  ],
  exportBrackets: [
    { id: 'br_agl_export', name: 'Solar fixed', startTime: '0:00', endTime: '24:00', days: 'all', months: [], rate: 0.01 },
  ],
};

export const DEFAULT_TARIFFS: Tariff[] = [
  DEFAULT_FIXED_TARIFF,
  DEFAULT_TOU_TARIFF,
  DEFAULT_TIERED_TARIFF,
  DEFAULT_WHOLESALE_TARIFF,
  DEFAULT_AGL_EV_SAVER_TARIFF,
];

// ---------------------------------------------------------------------------
// Strategies
//
// Seeding (see db.ts seedDefaults) only inserts a strategy id that doesn't
// already exist in storage — it never overwrites an existing row. If a
// preset's rules meaningfully change, give it a new id (e.g. append `_v2`)
// so it seeds fresh instead of silently leaving a stale copy in place.
// ---------------------------------------------------------------------------

function cond(
  id: string,
  field: RuleCondition['field'],
  op: RuleCondition['op'],
  value: number | string,
  value2: number | string | null = null,
): RuleCondition {
  return { id, field, op, value, value2, values: null };
}

function rule(
  id: string,
  name: string,
  priority: number,
  conditions: RuleCondition[],
  action: RuleAction,
  endConditions?: RuleCondition[],
): StrategyRule {
  return { id, name, enabled: true, priority, conditions, action, ...(endConditions ? { endConditions } : {}) };
}

const strategyBase = {
  battery: { ...DEFAULT_BATTERY },
  constants: { ...DEFAULT_CONSTANTS },
  combineCompatibleRules: false,
  tariffVersion: null,
  schemaVersion: 2,
  ev: structuredClone(DEFAULT_EV_CONFIGURATION),
};

function ranking(id:string,priceType:'import'|'export',direction:'top'|'bottom',count:number,startTime:string,endTime:string,status?:'in'|'out'):RuleCondition{return {id,field:'priceRanking',op:'eq',value:1,value2:null,values:null,ranking:{priceType,direction,count,startTime,endTime,...(status?{status}:{})}};}
function highestPredicted(id:string,priceType:'import'|'export',count:number,startTime:string,endTime:string,price:number):RuleCondition{return {id,field:'highestPredictedPrices',op:'eq',value:1,value2:null,values:null,highestPredictedPrices:{priceType,count,startTime,endTime,price}};}

export const DEFAULT_STRATEGIES: Strategy[] = [
  {
    ...meta(
      'strategy_baseline',
      'Baseline (as recorded)',
      'No simulated automation — replays historical grid import/export exactly.',
    ),
    ...strategyBase,
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'recorded',
    rules: [],
  },
  {
    ...meta(
      "strategy_jyes_strategy",
      "Jye's strategy",
      'For use with the AGL EV Saver plan: import from the grid whenever the import price drops below $0.01/kWh.',
    ),
    ...strategyBase,
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule('r_jye_import', 'Import when price is near zero', 1, [cond('jyeprice', 'importPrice', 'lt', 0.01)], { type: 'import', targetSocPercent: null }),
    ],
  },
  {
    ...meta('strategy_energy_automation_examples_v2','Energy automation examples','Editable representative battery, HVAC-aware and EV automations. No rule is labelled or assumed to have the greatest impact.'),
    ...strategyBase,
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode:'simulated',
    rules:[
      rule('auto_avoid_paid_discharge','Avoid paying to discharge on negative export price',1,[cond('negexport','exportPrice','lt',0)],{type:'offGrid',targetSocPercent:null}),
      rule('auto_spike','Export on extreme price spike',2,[cond('spikeprice','exportPrice','gte',1),cond('spikesoc','batterySocPercent','gt',25)],{type:'export',targetSocPercent:null}),
      rule('auto_highest_export','Export only when the best prices clear a floor',3,[highestPredicted('highfloor','export',2,'14:00','21:00',0.2),cond('expreserve','batterySocPercent','gt',30)],{type:'export',targetSocPercent:null}),
      rule('auto_high_export','Export in highest price slots',4,[ranking('highrank','export','top',3,'14:00','21:00'),cond('expreserve2','batterySocPercent','gt',30),cond('positiveexport','exportPrice','gt',0)],{type:'export',targetSocPercent:null}),
      rule('auto_negative_charge','Charge battery at negative prices',5,[cond('negp','importPrice','lt',0)],{type:'import',targetSocPercent:null},[cond('negsoc','batterySocPercent','gte',95)]),
      rule('auto_low_charge','Charge in lowest overnight price slots',6,[ranking('lowrank','import','bottom',3,'00:00','08:00'),cond('lowsoc','batterySocPercent','lt',90)],{type:'import',targetSocPercent:null},[ranking('lowrankend','import','bottom',3,'00:00','08:00','out')]),
      rule('auto_shortfall','Pre-charge for predicted solar shortfall',7,[cond('shortfall','solarShortfallKwh','gt',3),ranking('shortcheap','import','bottom',2,'00:00','14:00')],{type:'import',targetSocPercent:null},[cond('shortfallend','batterySocPercent','gte',80)]),
      rule('auto_hvac_charge','HVAC-aware cheap charging',8,[cond('hvac2','predictedHeatingCoolingKwh','gt',2),cond('hvacprice','importPrice','lt',0.15),cond('hvacshort','solarShortfallKwh','gt',0)],{type:'import',targetSocPercent:null}),
      rule('auto_standard','Standard self-consumption',9,[],{type:'general',targetSocPercent:null}),
    ],
    ev:{...structuredClone(DEFAULT_EV_CONFIGURATION),rules:[
      rule('ev_solar','EV charge from predicted solar surplus',1,[cond('evplug1','evPluggedIn','eq',1),cond('evspare','spareEnergyKwh','gt',2)],{type:'chargeEvFromSolarSurplus',targetSocPercent:80}),
      rule('ev_negative','EV charge at negative import prices',2,[cond('evplug2','evPluggedIn','eq',1),cond('evneg','importPrice','lt',0)],{type:'chargeEv',targetSocPercent:null}),
      rule('ev_overnight','EV charge in low overnight slots',3,[cond('evplug3','evPluggedIn','eq',1),ranking('evrank','import','bottom',4,'23:00','07:00')],{type:'chargeEvToSoc',targetSocPercent:80}),
      rule('ev_ready','EV departure readiness',4,[cond('evplug4','evPluggedIn','eq',1),cond('evneed','evEnergyRequiredKwh','gt',10)],{type:'chargeEvToSoc',targetSocPercent:80}),
    ]},
  },
  {
    ...meta('strategy_charge_under_10_cents', "Charge under 10 cents", 'For use with the AGL EV Saver plan: import from the grid whenever the import price drops below $0.10/kWh.'),
    ...strategyBase,
    tariffId: DEFAULT_AGL_EV_SAVER_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule('r_jye_import', 'Import when price is near zero', 1, [cond('jyeprice', 'importPrice', 'lt', 0.1)], { type: 'import', targetSocPercent: null }),
    ],
  },
  {
    ...meta('strategy_jyes_strategy_24kwh', "Jye's strategy 24kwh", '24kWh battery variant of the AGL EV Saver charge-under-10c strategy.'),
    battery: { capacityKwh: 24, startingSocPercent: 50, minSocPercent: 5, maxSocPercent: 100, chargePowerKw: 10, dischargePowerKw: 10, roundTripEfficiency: 0.9, reserveKwh: 3.2, siteImportLimitKw: 20, siteExportLimitKw: 20 },
    constants: { ...DEFAULT_CONSTANTS },
    combineCompatibleRules: false,
    tariffVersion: null,
    schemaVersion: 4,
    ev: structuredClone(DEFAULT_EV_CONFIGURATION),
    tariffId: DEFAULT_AGL_EV_SAVER_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule('r_jye_import', 'Import when price is near zero', 1, [cond('jyeprice', 'importPrice', 'lt', 0.1)], { type: 'import', targetSocPercent: null }),
    ],
  },
  {
    ...meta('strategy_solar_charge', 'solar charge', 'Charge from grid during the day while there is a solar shortfall.'),
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    tariffVersion: null,
    battery: { capacityKwh: 32, startingSocPercent: 50, minSocPercent: 5, maxSocPercent: 100, chargePowerKw: 10, dischargePowerKw: 10, roundTripEfficiency: 0.9, reserveKwh: 3.2, siteImportLimitKw: 20, siteExportLimitKw: 20 },
    rules: [
      rule('r_solar_charge', 'Rule 1', 1, [cond('c_solar_tod', 'timeOfDay', 'between', '06:00', '18:00')], { type: 'import', targetSocPercent: null }, [cond('end_solar_shortfall', 'solarShortfallKwh', 'lte', 0)]),
    ],
    mode: 'simulated',
    combineCompatibleRules: false,
    constants: { ...DEFAULT_CONSTANTS },
    schemaVersion: 4,
    ev: structuredClone(DEFAULT_EV_CONFIGURATION),
  },
  {
    ...meta('strategy_energy_automation_examples_v3', 'Energy automation examples', 'Editable representative battery, HVAC-aware and EV automations. No rule is labelled or assumed to have the greatest impact.'),
    battery: { capacityKwh: 32, startingSocPercent: 50, minSocPercent: 0, maxSocPercent: 100, chargePowerKw: 10, dischargePowerKw: 10, roundTripEfficiency: 0.95, reserveKwh: 3.2, siteImportLimitKw: 20, siteExportLimitKw: 20 },
    constants: { ...DEFAULT_CONSTANTS },
    combineCompatibleRules: false,
    tariffVersion: null,
    schemaVersion: 4,
    ev: {...structuredClone(DEFAULT_EV_CONFIGURATION),rules:[
      rule('ev_solar','EV charge from predicted solar surplus',1,[cond('evplug1','evPluggedIn','eq',1),cond('evspare','spareEnergyKwh','gt',2)],{type:'chargeEvFromSolarSurplus',targetSocPercent:80}),
      rule('ev_negative','EV charge at negative import prices',2,[cond('evplug2','evPluggedIn','eq',1),cond('evneg','importPrice','lt',0)],{type:'chargeEv',targetSocPercent:null}),
      rule('ev_overnight','EV charge in low overnight slots',3,[cond('evplug3','evPluggedIn','eq',1),ranking('evrank','import','bottom',4,'23:00','07:00')],{type:'chargeEvToSoc',targetSocPercent:80}),
      rule('ev_ready','EV departure readiness',4,[cond('evplug4','evPluggedIn','eq',1),cond('evneed','evEnergyRequiredKwh','gt',10)],{type:'chargeEvToSoc',targetSocPercent:80}),
    ]},
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule('auto_spike', 'Export on extreme price spike', 1, [cond('spikeprice', 'exportPrice', 'gte', 1)], { type: 'export', targetSocPercent: null }, [cond('end_spike_price', 'exportPrice', 'lt', 1), cond('end_spike_soc', 'batterySocPercent', 'lt', 3)]),
      { ...rule('auto_high_export', 'Export in highest price slots', 2, [ranking('highrank', 'export', 'top', 3, '14:00', '05:00'), cond('expreserve2', 'batterySocPercent', 'gt', 30), cond('positiveexport', 'exportPrice', 'gt', 0.1), cond('c_609e1beb', 'remainingEnergyBudgetKwh', 'gte', 0)], { type: 'export', targetSocPercent: null }, [cond('end_105fcb4a', 'remainingEnergyBudgetKwh', 'lte', 0)]), maximumDurationMinutes: 120 },
      rule('auto_avoid_paid_discharge', 'Avoid paying to discharge on negative export price', 3, [cond('negexport', 'exportPrice', 'lt', 0), cond('c_c959665e', 'batterySocPercent', 'gte', 99)], { type: 'offGrid', targetSocPercent: null }),
      rule('auto_negative_charge', 'Charge battery at negative prices', 4, [cond('negp', 'importPrice', 'lt', 0)], { type: 'import', targetSocPercent: null }, [cond('negsoc', 'batterySocPercent', 'gte', 99), cond('end_d1805dc9', 'importPrice', 'gte', 0.05)]),
      { ...rule('auto_low_charge', 'Charge in lowest overnight price slots', 5, [ranking('lowrank', 'import', 'bottom', 2, '00:00', '08:00'), cond('lowsoc', 'spareEnergyKwh', 'lte', 0), cond('c_29ced627', 'importPrice', 'lte', 0.2)], { type: 'import', targetSocPercent: null }, [ranking('lowrankend', 'import', 'bottom', 2, '00:00', '08:00', 'out')]), maximumDurationMinutes: 90 },
      rule('auto_shortfall', 'Pre-charge for predicted solar shortfall', 6, [cond('shortfall', 'solarShortfallKwh', 'gt', 0), ranking('shortcheap', 'import', 'bottom', 4, '08:00', '17:00'), highestPredicted('c_6b980183', 'export', 2, '17:00', '08:30', 0.2)], { type: 'import', targetSocPercent: null }, [cond('shortfallend', 'solarShortfallKwh', 'lte', 1), cond('end_cdbf9ff9', 'timeOfDay', 'gte', '20:00'), cond('end_d233d616', 'importPrice', 'gte', 0.6)]),
      rule('auto_hvac_charge', 'Cheap charging', 7, [cond('hvac2', 'predictedHeatingCoolingKwh', 'gt', 2), cond('hvacprice', 'importPrice', 'lt', 0.15), cond('hvacshort', 'solarShortfallKwh', 'gt', 0)], { type: 'import', targetSocPercent: null }, [ranking('end_c1679cdb', 'import', 'bottom', 2, '00:00', '23:59', 'out')]),
      rule('auto_standard', 'Standard self-consumption', 8, [], { type: 'general', targetSocPercent: null }),
    ],
  },
  {
    ...meta('strategy_energy_automation_examples_24kwh', 'Energy automation examples 24kwh', 'Editable representative battery, HVAC-aware and EV automations, sized for a 24kWh battery.'),
    battery: { capacityKwh: 24, startingSocPercent: 50, minSocPercent: 0, maxSocPercent: 100, chargePowerKw: 10, dischargePowerKw: 10, roundTripEfficiency: 0.95, reserveKwh: 0, siteImportLimitKw: 20, siteExportLimitKw: 20 },
    constants: { ...DEFAULT_CONSTANTS },
    combineCompatibleRules: false,
    tariffVersion: null,
    schemaVersion: 4,
    ev: {...structuredClone(DEFAULT_EV_CONFIGURATION),rules:[
      rule('ev_solar','EV charge from predicted solar surplus',1,[cond('evplug1','evPluggedIn','eq',1),cond('evspare','spareEnergyKwh','gt',2)],{type:'chargeEvFromSolarSurplus',targetSocPercent:80}),
      rule('ev_negative','EV charge at negative import prices',2,[cond('evplug2','evPluggedIn','eq',1),cond('evneg','importPrice','lt',0)],{type:'chargeEv',targetSocPercent:null}),
      rule('ev_overnight','EV charge in low overnight slots',3,[cond('evplug3','evPluggedIn','eq',1),ranking('evrank','import','bottom',4,'23:00','07:00')],{type:'chargeEvToSoc',targetSocPercent:80}),
      rule('ev_ready','EV departure readiness',4,[cond('evplug4','evPluggedIn','eq',1),cond('evneed','evEnergyRequiredKwh','gt',10)],{type:'chargeEvToSoc',targetSocPercent:80}),
    ]},
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      { ...rule('auto_spike', 'Export on extreme price spike', 1, [cond('spikeprice', 'exportPrice', 'gte', 1.5)], { type: 'export', targetSocPercent: null }, [cond('end_spike_price', 'exportPrice', 'lt', 1), cond('end_spike_soc', 'batterySocPercent', 'lt', 3)]) },
      { ...rule('auto_high_export', 'Export in highest price slots', 2, [ranking('highrank', 'export', 'top', 3, '18:00', '08:00'), cond('expreserve2', 'batterySocPercent', 'gt', 30), cond('positiveexport', 'exportPrice', 'gt', 0.1), cond('c_3e25ef8c', 'remainingEnergyBudgetKwh', 'gte', 2), cond('c_c45a66e8', 'spareEnergyKwh', 'gte', 0)], { type: 'export', targetSocPercent: null }, [cond('end_24c9e996', 'remainingEnergyBudgetKwh', 'lte', 0), cond('end_9f664d91', 'spareEnergyKwh', 'lte', 0), cond('end_aeef9a82', 'batterySocPercent', 'lte', 20)]), maximumDurationMinutes: 120 },
      rule('auto_avoid_paid_discharge', 'Avoid paying to discharge on negative export price', 3, [cond('negexport', 'exportPrice', 'lt', 0), cond('c_c959665e', 'batterySocPercent', 'gte', 99)], { type: 'offGrid', targetSocPercent: null }),
      rule('auto_negative_charge', 'Charge battery at negative prices', 4, [cond('negp', 'importPrice', 'lt', 0)], { type: 'import', targetSocPercent: null }, [cond('negsoc', 'batterySocPercent', 'gte', 99), cond('end_d1805dc9', 'importPrice', 'gte', 0.05)]),
      { ...rule('auto_low_charge', 'Charge in lowest overnight price slots', 5, [ranking('lowrank', 'import', 'bottom', 2, '00:00', '08:00'), cond('lowsoc', 'spareEnergyKwh', 'lte', 0), cond('c_29ced627', 'importPrice', 'lte', 0.2)], { type: 'import', targetSocPercent: null }, [ranking('lowrankend', 'import', 'bottom', 2, '00:00', '08:00', 'out')]), maximumDurationMinutes: 90 },
      rule('auto_shortfall', 'Pre-charge for predicted solar shortfall', 6, [cond('shortfall', 'solarShortfallKwh', 'gt', 0), ranking('shortcheap', 'import', 'bottom', 3, '08:00', '17:00')], { type: 'import', targetSocPercent: null }, [cond('shortfallend', 'solarShortfallKwh', 'lte', -1), cond('end_cdbf9ff9', 'timeOfDay', 'gte', '20:00'), cond('end_d233d616', 'importPrice', 'gte', 0.6)]),
      rule('auto_hvac_charge', 'Cheap charging', 7, [cond('hvac2', 'predictedHeatingCoolingKwh', 'gt', 2), cond('hvacprice', 'importPrice', 'lt', 0.15), cond('hvacshort', 'solarShortfallKwh', 'gt', 0)], { type: 'import', targetSocPercent: null }, [ranking('end_c1679cdb', 'import', 'bottom', 2, '00:00', '23:59', 'out')]),
      rule('auto_standard', 'Standard self-consumption', 8, [], { type: 'general', targetSocPercent: null }),
      rule('r_98832864', 'cover shortfall early', 9, [cond('c_17b50a19', 'remainingEnergyBudgetKwh', 'lte', 2), cond('c_62c7d99f', 'importPrice', 'lte', 0.4), cond('c_61609184', 'timeOfDay', 'between', '15:00', '18:00')], { type: 'import', targetSocPercent: null }, [cond('end_52b7d320', 'remainingEnergyBudgetKwh', 'gte', 4), cond('end_5a8f2479', 'importPrice', 'gte', 0.5), cond('end_77e28afa', 'timeOfDay', 'gte', '18:00', '18:00')]),
    ],
  },
  {
    ...meta('strategy_energy_automation_examples_32kwh', 'Energy automation examples 32kwh', 'Editable representative battery, HVAC-aware and EV automations, sized for a 32kWh battery.'),
    battery: { capacityKwh: 32, startingSocPercent: 50, minSocPercent: 0, maxSocPercent: 100, chargePowerKw: 10, dischargePowerKw: 10, roundTripEfficiency: 0.95, reserveKwh: 0, siteImportLimitKw: 20, siteExportLimitKw: 20 },
    constants: { ...DEFAULT_CONSTANTS },
    combineCompatibleRules: false,
    tariffVersion: null,
    schemaVersion: 4,
    ev: {...structuredClone(DEFAULT_EV_CONFIGURATION),rules:[
      rule('ev_solar','EV charge from predicted solar surplus',1,[cond('evplug1','evPluggedIn','eq',1),cond('evspare','spareEnergyKwh','gt',2)],{type:'chargeEvFromSolarSurplus',targetSocPercent:80}),
      rule('ev_negative','EV charge at negative import prices',2,[cond('evplug2','evPluggedIn','eq',1),cond('evneg','importPrice','lt',0)],{type:'chargeEv',targetSocPercent:null}),
      rule('ev_overnight','EV charge in low overnight slots',3,[cond('evplug3','evPluggedIn','eq',1),ranking('evrank','import','bottom',4,'23:00','07:00')],{type:'chargeEvToSoc',targetSocPercent:80}),
      rule('ev_ready','EV departure readiness',4,[cond('evplug4','evPluggedIn','eq',1),cond('evneed','evEnergyRequiredKwh','gt',10)],{type:'chargeEvToSoc',targetSocPercent:80}),
    ]},
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule('auto_spike', 'Export on extreme price spike', 1, [cond('spikeprice', 'exportPrice', 'gte', 1.5)], { type: 'export', targetSocPercent: null }, [cond('end_spike_price', 'exportPrice', 'lt', 1), cond('end_spike_soc', 'batterySocPercent', 'lt', 3)]),
      { ...rule('auto_high_export', 'Export in highest price slots', 2, [ranking('highrank', 'export', 'top', 3, '18:00', '08:00'), cond('expreserve2', 'batterySocPercent', 'gt', 30), cond('positiveexport', 'exportPrice', 'gt', 0.1), cond('c_3e25ef8c', 'remainingEnergyBudgetKwh', 'gte', 2), cond('c_c45a66e8', 'spareEnergyKwh', 'gte', 0)], { type: 'export', targetSocPercent: null }, [cond('end_24c9e996', 'remainingEnergyBudgetKwh', 'lte', 0), cond('end_9f664d91', 'spareEnergyKwh', 'lte', 0), cond('end_aeef9a82', 'batterySocPercent', 'lte', 20)]), maximumDurationMinutes: 120 },
      rule('auto_avoid_paid_discharge', 'Avoid paying to discharge on negative export price', 3, [cond('negexport', 'exportPrice', 'lt', 0), cond('c_c959665e', 'batterySocPercent', 'gte', 99)], { type: 'offGrid', targetSocPercent: null }),
      rule('auto_negative_charge', 'Charge battery at negative prices', 4, [cond('negp', 'importPrice', 'lt', 0)], { type: 'import', targetSocPercent: null }, [cond('negsoc', 'batterySocPercent', 'gte', 99), cond('end_d1805dc9', 'importPrice', 'gte', 0.05)]),
      { ...rule('auto_low_charge', 'Charge in lowest overnight price slots', 5, [ranking('lowrank', 'import', 'bottom', 2, '00:00', '08:00'), cond('lowsoc', 'spareEnergyKwh', 'lte', 0), cond('c_29ced627', 'importPrice', 'lte', 0.2)], { type: 'import', targetSocPercent: null }, [ranking('lowrankend', 'import', 'bottom', 2, '00:00', '08:00', 'out')]), maximumDurationMinutes: 90 },
      rule('auto_shortfall', 'Pre-charge for predicted solar shortfall', 6, [cond('shortfall', 'solarShortfallKwh', 'gt', 0), ranking('shortcheap', 'import', 'bottom', 3, '08:00', '17:00')], { type: 'import', targetSocPercent: null }, [cond('shortfallend', 'solarShortfallKwh', 'lte', -1), cond('end_cdbf9ff9', 'timeOfDay', 'gte', '20:00'), cond('end_d233d616', 'importPrice', 'gte', 0.6)]),
      rule('auto_hvac_charge', 'HVAC-aware cheap charging', 7, [cond('hvac2', 'predictedHeatingCoolingKwh', 'gt', 2), cond('hvacprice', 'importPrice', 'lt', 0.15), cond('hvacshort', 'solarShortfallKwh', 'gt', 0)], { type: 'import', targetSocPercent: null }, [ranking('end_c1679cdb', 'import', 'bottom', 2, '00:00', '23:59', 'out')]),
      rule('auto_standard', 'Standard self-consumption', 8, [], { type: 'general', targetSocPercent: null }),
      rule('r_98832864', 'cover shortfall early', 9, [cond('c_17b50a19', 'remainingEnergyBudgetKwh', 'lte', 2), cond('c_62c7d99f', 'importPrice', 'lte', 0.4), cond('c_61609184', 'timeOfDay', 'between', '15:00', '18:00')], { type: 'import', targetSocPercent: null }, [cond('end_52b7d320', 'remainingEnergyBudgetKwh', 'gte', 4), cond('end_5a8f2479', 'importPrice', 'gte', 0.5), cond('end_77e28afa', 'timeOfDay', 'gte', '18:00', '18:00')]),
    ],
  },
];
