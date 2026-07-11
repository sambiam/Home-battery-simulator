import { describe, expect, it } from 'vitest';
import { createTariffPricer, matchTouBracket, type PriceContext } from '../domain/tariffEngine';
import {
  DEFAULT_FIXED_TARIFF,
  DEFAULT_TIERED_TARIFF,
  DEFAULT_TOU_TARIFF,
  DEFAULT_WHOLESALE_TARIFF,
} from '../domain/defaults';
import type { TieredTariff, TimeOfUseTariff, WholesaleTariff } from '../domain/schema';

const TZ = 'Australia/Adelaide';
// 2025-06-02 is a Monday. Local noon = 02:30 UTC (winter, +9:30).
const MONDAY_NOON = Date.UTC(2025, 5, 2, 2, 30);
const MONDAY_6PM = Date.UTC(2025, 5, 2, 8, 30);
const SATURDAY_NOON = Date.UTC(2025, 5, 7, 2, 30);

function ctx(epochMs: number, overrides: Partial<PriceContext> = {}): PriceContext {
  return {
    epochMs,
    timezone: TZ,
    datasetImportPrice: null,
    datasetExportPrice: null,
    importedTodayKwh: 0,
    ...overrides,
  };
}

describe('fixed tariff', () => {
  it('prices import and export at flat rates', () => {
    const pricer = createTariffPricer(DEFAULT_FIXED_TARIFF);
    expect(pricer.importCost(2, ctx(MONDAY_NOON)).amount).toBeCloseTo(0.8, 6);
    expect(pricer.exportRevenue(3, ctx(MONDAY_NOON)).amount).toBeCloseTo(0.12, 6);
    expect(pricer.dailySupplyCharge).toBeCloseTo(1.1, 6);
  });
});

describe('time-of-use tariff', () => {
  it('selects the bracket matching local time', () => {
    const pricer = createTariffPricer(DEFAULT_TOU_TARIFF);
    // Noon falls in the 10:00-15:00 solar-sponge bracket.
    expect(pricer.importCost(1, ctx(MONDAY_NOON)).rate).toBeCloseTo(0.18, 6);
    // 18:00 falls in the 15:00-01:00 peak bracket (wraps midnight).
    expect(pricer.importCost(1, ctx(MONDAY_6PM)).rate).toBeCloseTo(0.55, 6);
  });

  it('prices export on its own independent bracket schedule', () => {
    const pricer = createTariffPricer(DEFAULT_TOU_TARIFF);
    // Noon falls in the 11:00-15:00 midday export bracket (distinct from the
    // 10:00-15:00 import solar-sponge window).
    expect(pricer.exportRevenue(1, ctx(MONDAY_NOON)).rate).toBeCloseTo(0, 6);
    // 18:00 falls in the 16:00-21:00 evening export premium.
    expect(pricer.exportRevenue(1, ctx(MONDAY_6PM)).rate).toBeCloseTo(0.1, 6);
  });

  it('falls back to the default export rate when no export bracket matches', () => {
    const pricer = createTariffPricer(DEFAULT_TOU_TARIFF);
    // 15:30 local: past the midday export window, before the evening one —
    // even though import is still deep in its 15:00-01:00 peak bracket.
    const MONDAY_1530 = Date.UTC(2025, 5, 2, 6, 0);
    expect(pricer.importCost(1, ctx(MONDAY_1530)).rate).toBeCloseTo(0.55, 6);
    expect(pricer.exportRevenue(1, ctx(MONDAY_1530)).rate).toBeCloseTo(0.04, 6);
  });

  it('handles weekday/weekend brackets', () => {
    const tariff: TimeOfUseTariff = {
      ...DEFAULT_TOU_TARIFF,
      importBrackets: [
        {
          id: 'wd',
          name: 'Weekday day',
          startTime: '07:00',
          endTime: '22:00',
          days: 'weekday',
          months: [],
          rate: 0.5,
        },
      ],
      defaultImportRate: 0.2,
    };
    const pricer = createTariffPricer(tariff);
    expect(pricer.importCost(1, ctx(MONDAY_NOON)).rate).toBeCloseTo(0.5, 6);
    expect(pricer.importCost(1, ctx(SATURDAY_NOON)).rate).toBeCloseTo(0.2, 6);
  });

  it('handles seasonal (month-restricted) brackets', () => {
    const tariff: TimeOfUseTariff = {
      ...DEFAULT_TOU_TARIFF,
      importBrackets: [
        {
          id: 'summer',
          name: 'Summer peak',
          startTime: '06:00',
          endTime: '22:00',
          days: 'all',
          months: [12, 1, 2],
          rate: 0.9,
        },
      ],
    };
    // June (month 6) should not match a Dec-Feb bracket.
    expect(matchTouBracket(tariff.importBrackets, MONDAY_NOON, TZ)).toBeNull();
  });

  it('treats a same start/end bracket ("00:00"-"00:00") as covering the full day', () => {
    const tariff: TimeOfUseTariff = {
      ...DEFAULT_TOU_TARIFF,
      exportBrackets: [
        { id: 'allday', name: 'All day', startTime: '00:00', endTime: '00:00', days: 'all', months: [], rate: 0.01 },
      ],
      defaultExportRate: 0.04, // must be ignored — the bracket should win at every hour
    };
    const pricer = createTariffPricer(tariff);
    expect(pricer.exportRevenue(1, ctx(MONDAY_NOON)).rate).toBeCloseTo(0.01, 6);
    expect(pricer.exportRevenue(1, ctx(MONDAY_6PM)).rate).toBeCloseTo(0.01, 6);
  });

  it('accepts "24:00" as an end time meaning end-of-day', () => {
    const tariff: TimeOfUseTariff = {
      ...DEFAULT_TOU_TARIFF,
      exportBrackets: [
        { id: 'allday', name: 'All day', startTime: '00:00', endTime: '24:00', days: 'all', months: [], rate: 0.01 },
      ],
      defaultExportRate: 0.04,
    };
    const pricer = createTariffPricer(tariff);
    expect(pricer.exportRevenue(1, ctx(MONDAY_NOON)).rate).toBeCloseTo(0.01, 6);
    expect(pricer.exportRevenue(1, ctx(MONDAY_6PM)).rate).toBeCloseTo(0.01, 6);
  });
});

describe('tiered tariff', () => {
  it('splits an interval crossing the daily allowance between tiers', () => {
    const pricer = createTariffPricer(DEFAULT_TIERED_TARIFF);
    // 10 kWh already used of an 11 kWh allowance; importing 2 kWh:
    // 1 kWh at 0.38 + 1 kWh at 0.45.
    const result = pricer.importCost(2, ctx(MONDAY_NOON, { importedTodayKwh: 10 }));
    expect(result.amount).toBeCloseTo(0.83, 6);
    expect(result.rate).toBeCloseTo(0.415, 6);
  });

  it('charges tier 2 once the allowance is exhausted (daily reset handled by caller)', () => {
    const pricer = createTariffPricer(DEFAULT_TIERED_TARIFF);
    expect(pricer.importCost(1, ctx(MONDAY_NOON, { importedTodayKwh: 20 })).rate).toBeCloseTo(0.45, 6);
    // Fresh day: importedTodayKwh resets, so back to tier 1.
    expect(pricer.importCost(1, ctx(MONDAY_NOON, { importedTodayKwh: 0 })).rate).toBeCloseTo(0.38, 6);
  });

  it('combines with TOU in replaceBase mode', () => {
    const tariff: TieredTariff = {
      ...DEFAULT_TIERED_TARIFF,
      touMode: 'replaceBase',
      brackets: [
        {
          id: 'day',
          name: 'Day',
          startTime: '07:00',
          endTime: '22:00',
          days: 'all',
          months: [],
          rate: 0.3,
        },
      ],
    };
    const pricer = createTariffPricer(tariff);
    // Within allowance the TOU bracket rate applies...
    expect(pricer.importCost(1, ctx(MONDAY_NOON, { importedTodayKwh: 0 })).rate).toBeCloseTo(0.3, 6);
    // ...beyond allowance tier2 replaces it.
    expect(pricer.importCost(1, ctx(MONDAY_NOON, { importedTodayKwh: 15 })).rate).toBeCloseTo(0.45, 6);
  });

  it('combines with TOU in addOn mode (surcharge stacks)', () => {
    const tariff: TieredTariff = {
      ...DEFAULT_TIERED_TARIFF,
      touMode: 'addOn',
      tier2Rate: 0.1,
      brackets: [
        {
          id: 'day',
          name: 'Day',
          startTime: '07:00',
          endTime: '22:00',
          days: 'all',
          months: [],
          rate: 0.3,
        },
      ],
    };
    const pricer = createTariffPricer(tariff);
    expect(pricer.importCost(1, ctx(MONDAY_NOON, { importedTodayKwh: 15 })).rate).toBeCloseTo(0.4, 6);
  });
});

describe('wholesale tariff', () => {
  it('uses dataset prices with adders', () => {
    const tariff: WholesaleTariff = {
      ...DEFAULT_WHOLESALE_TARIFF,
      importAdderPerKwh: 0.02,
      exportAdderPerKwh: 0.01,
    };
    const pricer = createTariffPricer(tariff);
    const c = ctx(MONDAY_NOON, { datasetImportPrice: 0.1, datasetExportPrice: 0.05 });
    expect(pricer.importCost(2, c).amount).toBeCloseTo(0.24, 6);
    expect(pricer.exportRevenue(2, c).amount).toBeCloseTo(0.08, 6);
  });

  it('supports negative prices (export can cost money)', () => {
    const pricer = createTariffPricer(DEFAULT_WHOLESALE_TARIFF);
    const c = ctx(MONDAY_NOON, { datasetImportPrice: -0.05, datasetExportPrice: -0.08 });
    expect(pricer.importCost(2, c).amount).toBeCloseTo(-0.1, 6);
    expect(pricer.exportRevenue(1, c).amount).toBeCloseTo(-0.08, 6);
  });

  it('supports very high price spikes', () => {
    const pricer = createTariffPricer(DEFAULT_WHOLESALE_TARIFF);
    const c = ctx(MONDAY_NOON, { datasetImportPrice: 16.7, datasetExportPrice: 16.5 });
    expect(pricer.importCost(1, c).amount).toBeCloseTo(16.7, 6);
    expect(pricer.exportRevenue(2, c).amount).toBeCloseTo(33, 6);
  });

  it('flags missing prices instead of guessing', () => {
    const pricer = createTariffPricer(DEFAULT_WHOLESALE_TARIFF);
    const result = pricer.importCost(1, ctx(MONDAY_NOON));
    expect(result.missingPrice).toBe(true);
    expect(result.amount).toBe(0);
  });

  it('uses a custom uploaded price series when configured', () => {
    const tariff: WholesaleTariff = {
      ...DEFAULT_WHOLESALE_TARIFF,
      priceSource: 'custom',
      customPrices: [
        { epochMs: MONDAY_NOON, importPricePerKwh: 0.33, exportPricePerKwh: 0.22 },
      ],
    };
    const pricer = createTariffPricer(tariff);
    // Dataset prices are ignored in favour of the custom series.
    const c = ctx(MONDAY_NOON, { datasetImportPrice: 9, datasetExportPrice: 9 });
    expect(pricer.importCost(1, c).rate).toBeCloseTo(0.33, 6);
    expect(pricer.exportRevenue(1, c).rate).toBeCloseTo(0.22, 6);
  });
});
