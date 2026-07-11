import { describe, expect, it } from 'vitest';
import { netLoadKwh, runSimulation } from '../domain/simulationEngine';
import { DEFAULT_FIXED_TARIFF } from '../domain/defaults';
import type { FixedTariff, StrategyRule } from '../domain/schema';
import { makeBattery, makeDay, makeRow, makeStrategy, TZ } from './helpers';

const flatTariff: FixedTariff = {
  ...DEFAULT_FIXED_TARIFF,
  dailySupplyCharge: 1.0,
  importRate: 0.5,
  exportRate: 0.1,
};

function alwaysRule(action: StrategyRule['action'], overrides: Partial<StrategyRule> = {}): StrategyRule {
  return {
    id: 'r1',
    name: 'always',
    enabled: true,
    priority: 1,
    conditions: [],
    action,
    ...overrides,
  };
}

describe('netLoadKwh', () => {
  it('prefers house load minus solar', () => {
    expect(netLoadKwh(makeRow(0, { houseLoadKw: 2, solarKw: 5 }))).toBeCloseTo(-1.5, 6);
  });

  it('reconstructs pre-battery net load from recorded flows and battery power', () => {
    // Grid import 1 kWh, battery discharging 2 kW (-2 charging convention)
    // -> house actually needed 1 + 1 = 2 kWh before the battery helped.
    const row = makeRow(0, { gridImportKwh: 1, gridExportKwh: 0, batteryPowerKw: -2 });
    expect(netLoadKwh(row)).toBeCloseTo(2, 6);
  });

  it('falls back to recorded net grid flows alone', () => {
    expect(netLoadKwh(makeRow(0, { gridImportKwh: 0.4, gridExportKwh: 1.0 }))).toBeCloseTo(-0.6, 6);
  });
});

describe('runSimulation — baseline mode', () => {
  it('replays recorded grid flows exactly', () => {
    const rows = makeDay(48, (i) => ({
      gridImportKwh: i < 24 ? 0.5 : 0,
      gridExportKwh: i >= 24 ? 0.8 : 0,
    }));
    const strategy = makeStrategy({ mode: 'recorded' });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });

    expect(out.intervals[0]!.simulatedGridImportKwh).toBe(0.5);
    expect(out.intervals[0]!.actionType).toBe('recorded');
    expect(out.totals.importKwh).toBeCloseTo(12, 3);
    expect(out.totals.exportKwh).toBeCloseTo(19.2, 3);
    // 12 * 0.5 - 19.2 * 0.1 + 1 day supply charge
    expect(out.totals.netCost).toBeCloseTo(12 * 0.5 - 19.2 * 0.1 + 1, 2);
  });
});

describe('runSimulation — battery behaviour', () => {
  const perfectBattery = makeBattery({
    roundTripEfficiency: 1,
    minSocPercent: 0,
    reserveKwh: 0,
    chargePowerKw: 10,
    dischargePowerKw: 10,
  });

  it('self-consumes: discharges to cover load, charges from excess solar', () => {
    const rows = makeDay(4, (i) => ({
      houseLoadKw: i < 2 ? 2 : 0, // 1 kWh load per interval
      solarKw: i < 2 ? 0 : 6, // then 3 kWh excess per interval
      batterySocPercent: i === 0 ? 50 : null,
    }));
    const strategy = makeStrategy({ battery: perfectBattery });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });

    // Load fully served by battery: no grid import.
    expect(out.intervals[0]!.simulatedGridImportKwh).toBe(0);
    expect(out.intervals[0]!.batterySocEndPercent).toBeLessThan(50);
    // Excess solar absorbed up to charge limit (5 kWh/interval > 3 kWh excess).
    expect(out.intervals[2]!.simulatedGridExportKwh).toBe(0);
    expect(out.intervals[2]!.batterySocEndPercent).toBeGreaterThan(out.intervals[2]!.batterySocStartPercent);
  });

  it('chargeFromGridToSoc respects charge power limit and target', () => {
    const rows = makeDay(6, () => ({ houseLoadKw: 0, solarKw: 0, batterySocPercent: 0 }));
    rows.forEach((r, i) => (r.batterySocPercent = i === 0 ? 0 : null));
    const strategy = makeStrategy({
      battery: makeBattery({ ...perfectBattery, chargePowerKw: 4 }), // 2 kWh/interval
      rules: [alwaysRule({ type: 'chargeFromGridToSoc', targetSocPercent: 25, kwh: null })],
    });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });

    // 25% of 32 kWh = 8 kWh at 2 kWh per interval -> 4 intervals.
    expect(out.intervals[0]!.simulatedGridImportKwh).toBeCloseTo(2, 4);
    expect(out.intervals[3]!.batterySocEndPercent).toBeCloseTo(25, 3);
    expect(out.intervals[4]!.simulatedGridImportKwh).toBeCloseTo(0, 4); // target reached
  });

  it('never charges above max SOC', () => {
    const rows = makeDay(4, (i) => ({ houseLoadKw: 0, solarKw: 0, batterySocPercent: i === 0 ? 95 : null }));
    const strategy = makeStrategy({
      battery: makeBattery({ ...perfectBattery, maxSocPercent: 96 }),
      rules: [alwaysRule({ type: 'chargeFromGrid', targetSocPercent: null, kwh: null })],
    });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });
    const last = out.intervals[out.intervals.length - 1]!;
    expect(last.batterySocEndPercent).toBeLessThanOrEqual(96.001);
  });

  it('exportKwh keeps the reserve and discharge floor', () => {
    const rows = makeDay(8, (i) => ({ houseLoadKw: 0, solarKw: 0, batterySocPercent: i === 0 ? 20 : null }));
    // 20% of 32 = 6.4 kWh stored; reserve 4 kWh -> only 2.4 kWh exportable.
    const strategy = makeStrategy({
      battery: makeBattery({ ...perfectBattery, reserveKwh: 4 }),
      rules: [alwaysRule({ type: 'exportKwh', targetSocPercent: null, kwh: 2 })],
    });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });
    const totalExport = out.totals.exportKwh;
    expect(totalExport).toBeCloseTo(2.4, 3);
    const last = out.intervals[out.intervals.length - 1]!;
    expect(last.batterySocEndPercent).toBeCloseTo((4 / 32) * 100, 2);
  });

  it('applies round-trip efficiency losses on charge and discharge', () => {
    const rows = makeDay(2, (i) => ({ houseLoadKw: 0, solarKw: 0, batterySocPercent: i === 0 ? 50 : null }));
    const strategy = makeStrategy({
      battery: makeBattery({
        roundTripEfficiency: 0.81, // sqrt = 0.9 each way
        minSocPercent: 0,
        reserveKwh: 0,
        chargePowerKw: 2,
      }),
      rules: [alwaysRule({ type: 'chargeFromGridKwh', targetSocPercent: null, kwh: 1 })],
    });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });
    // 1 kWh from grid stores only 0.9 kWh.
    const stored =
      ((out.intervals[0]!.batterySocEndPercent - out.intervals[0]!.batterySocStartPercent) / 100) * 32;
    expect(stored).toBeCloseTo(0.9, 3);
    expect(out.intervals[0]!.simulatedGridImportKwh).toBeCloseTo(1, 3);
  });

  it('disableCharging blocks solar charging so excess exports instead', () => {
    const rows = makeDay(2, (i) => ({ houseLoadKw: 0, solarKw: 4, batterySocPercent: i === 0 ? 50 : null }));
    const strategy = makeStrategy({
      battery: perfectBattery,
      rules: [alwaysRule({ type: 'disableCharging', targetSocPercent: null, kwh: null })],
    });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });
    expect(out.intervals[0]!.simulatedGridExportKwh).toBeCloseTo(2, 4);
    expect(out.intervals[0]!.batterySocEndPercent).toBeCloseTo(50, 3);
  });

  it('records which rule fired and why, using the tariff-resolved price', () => {
    const rows = makeDay(2, (i) => ({
      houseLoadKw: 0,
      solarKw: 0,
      batterySocPercent: i === 0 ? 10 : null,
    }));
    const strategy = makeStrategy({
      rules: [
        alwaysRule(
          { type: 'chargeFromGrid', targetSocPercent: null, kwh: null },
          {
            id: 'cheap',
            name: 'Cheap charge',
            conditions: [
              { id: 'c1', field: 'importPrice', op: 'lt', value: 0.1, value2: null, values: null },
            ],
          },
        ),
      ],
    });
    const cheapTariff: FixedTariff = { ...flatTariff, importRate: 0.05 };
    const out = runSimulation({ rows, strategy, tariff: cheapTariff, timezone: TZ });
    expect(out.intervals[0]!.triggeredRuleId).toBe('cheap');
    expect(out.intervals[0]!.triggeredRuleName).toBe('Cheap charge');
    expect(out.intervals[0]!.actionType).toContain('chargeFromGrid');
  });

  it('does not fire a price rule based on a raw dataset price sensor unrelated to the tariff', () => {
    // The dataset price sensor may be mapped to a wholesale feed while the
    // strategy bills on a completely different fixed/TOU tariff — rules
    // must react to what the tariff actually charges, not a stray sensor.
    const rows = makeDay(2, (i) => ({
      houseLoadKw: 0,
      solarKw: 0,
      batterySocPercent: i === 0 ? 10 : null,
      importPricePerKwh: 0.05, // cheap per the raw sensor...
    }));
    const strategy = makeStrategy({
      rules: [
        alwaysRule(
          { type: 'chargeFromGrid', targetSocPercent: null, kwh: null },
          {
            id: 'cheap',
            name: 'Cheap charge',
            conditions: [
              { id: 'c1', field: 'importPrice', op: 'lt', value: 0.1, value2: null, values: null },
            ],
          },
        ),
      ],
    });
    // ...but flatTariff bills a flat 0.5/kWh regardless, so the rule must not fire.
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });
    expect(out.intervals[0]!.triggeredRuleId).toBeNull();
    expect(out.intervals[0]!.simulatedGridImportKwh).toBe(0);
  });
});

describe('runSimulation — summaries', () => {
  it('builds daily and monthly summaries with supply charge once per day', () => {
    const dayMs = 48 * 30 * 60000;
    const day1 = makeDay(48, () => ({ gridImportKwh: 0.5 }));
    const day2 = makeDay(48, () => ({ gridImportKwh: 1 })).map((r) =>
      makeRow(r.epochMs + dayMs, { gridImportKwh: r.gridImportKwh }),
    );
    const rows = [...day1, ...day2];
    const strategy = makeStrategy({ mode: 'recorded' });
    const out = runSimulation({ rows, strategy, tariff: flatTariff, timezone: TZ });

    expect(out.daily).toHaveLength(2);
    expect(out.daily[0]!.date).toBe('2025-06-01');
    expect(out.daily[0]!.importKwh).toBeCloseTo(24, 3);
    expect(out.daily[0]!.supplyCharge).toBeCloseTo(1, 6);
    expect(out.daily[0]!.netCost).toBeCloseTo(24 * 0.5 + 1, 4);

    expect(out.monthly).toHaveLength(1);
    const month = out.monthly[0]!;
    expect(month.month).toBe('2025-06');
    expect(month.importKwh).toBeCloseTo(72, 3);
    expect(month.supplyCharge).toBeCloseTo(2, 6);
    expect(month.averageImportPrice).toBeCloseTo(0.5, 5);
    expect(month.strategyName).toBe('Test strategy');
    expect(month.tariffName).toBe(flatTariff.name);
  });
});
