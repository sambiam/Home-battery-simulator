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

export const DEFAULT_TARIFFS: Tariff[] = [
  DEFAULT_FIXED_TARIFF,
  DEFAULT_TOU_TARIFF,
  DEFAULT_TIERED_TARIFF,
  DEFAULT_WHOLESALE_TARIFF,
];

// ---------------------------------------------------------------------------
// Strategies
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
    ...meta('strategy_energy_automation_examples','Energy automation examples','Editable representative battery, HVAC-aware and EV automations. No rule is labelled or assumed to have the greatest impact.'),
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
];
