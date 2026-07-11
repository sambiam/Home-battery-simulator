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
import { DEFAULT_BATTERY, DEFAULT_CONSTANTS } from './schema';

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
): StrategyRule {
  return { id, name, enabled: true, priority, conditions, action };
}

const strategyBase = {
  battery: { ...DEFAULT_BATTERY },
  constants: { ...DEFAULT_CONSTANTS },
  combineCompatibleRules: false,
  tariffVersion: null,
};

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
      'strategy_cheapest_daytime',
      'Cheapest daytime charge',
      'Charge to 90% during the single cheapest remaining interval of the day when solar will not fill the battery.',
    ),
    ...strategyBase,
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule(
        'r_cheap1',
        'Charge on cheapest remaining interval',
        10,
        [
          cond('c1', 'solarShortfallKwh', 'gt', 0),
          cond('c2', 'batterySocPercent', 'lt', 90),
          cond('c3', 'importPriceRankRemainingDay', 'lte', 1),
        ],
        { type: 'chargeFromGridToSoc', targetSocPercent: 90, kwh: null },
      ),
    ],
  },
  {
    ...meta(
      'strategy_cheapest_2_daytime',
      'Cheapest 2 daytime charge',
      'Charge to 90% during the two cheapest remaining intervals when there is a meaningful solar shortfall.',
    ),
    ...strategyBase,
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule(
        'r_cheap2',
        'Charge on two cheapest remaining intervals',
        10,
        [
          cond('c1', 'solarShortfallKwh', 'gt', 3),
          cond('c2', 'batterySocPercent', 'lt', 90),
          cond('c3', 'importPriceRankRemainingDay', 'lte', 2),
        ],
        { type: 'chargeFromGridToSoc', targetSocPercent: 90, kwh: null },
      ),
    ],
  },
  {
    ...meta(
      'strategy_spare_energy_export',
      'Spare energy export',
      'Export 2 kWh during the three best-paying remaining intervals whenever spare energy exceeds 3 kWh (reserve is always kept).',
    ),
    ...strategyBase,
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule(
        'r_spare',
        'Export spare energy at best prices',
        10,
        [
          cond('c1', 'spareEnergyKwh', 'gt', 3),
          cond('c2', 'exportPriceRankRemainingDay', 'lte', 3),
        ],
        { type: 'exportKwh', targetSocPercent: null, kwh: 2 },
      ),
    ],
  },
  {
    ...meta(
      'strategy_spike_export',
      'Spike export',
      'Dump the battery to 20% whenever the feed-in price spikes above $1/kWh.',
    ),
    ...strategyBase,
    tariffId: DEFAULT_WHOLESALE_TARIFF.id,
    mode: 'simulated',
    rules: [
      rule(
        'r_spike',
        'Export on price spike',
        5,
        [cond('c1', 'exportPrice', 'gte', 1.0)],
        { type: 'exportToSoc', targetSocPercent: 20, kwh: null },
      ),
    ],
  },
];
