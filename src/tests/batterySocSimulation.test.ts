import { describe, expect, it } from 'vitest';
import { DEFAULT_FIXED_TARIFF, DEFAULT_STRATEGIES } from '../domain/defaults';
import { netLoadKwh, runSimulation } from '../domain/simulationEngine';
import { conditionAvailability } from '../domain/conditionRegistry';
import { FIELD_DEFS } from '../domain/entityMapping';
import { DAY_START_UTC, makeRow, makeStrategy, TZ } from './helpers';

describe('simulated battery SOC', () => {
  it('is not an uploaded entity and ignores legacy uploaded SOC values', () => {
    expect(FIELD_DEFS.some((definition) => definition.field === 'batterySocPercent')).toBe(false);
    const strategy = structuredClone(DEFAULT_STRATEGIES.find((item) => item.mode === 'simulated')!);
    strategy.rules = [];
    strategy.battery.startingSocPercent = 25;
    const row = makeRow(DAY_START_UTC, { houseLoadKw: 0, solarKw: 0, batterySocPercent: 99 });
    const output = runSimulation({ rows: [row], strategy, tariff: DEFAULT_FIXED_TARIFF, timezone: TZ });
    expect(output.intervals[0]!.batterySocStartPercent).toBe(25);
    expect(conditionAvailability('batterySocPercent', [row]).state).toBe('derived');
  });

  it('discharges for house load even when the solar reading is missing (e.g. before dawn)', () => {
    // Reproduces the reported case: house load mapped and non-zero, solar
    // sensor not yet reporting (null, not 0), and recorded grid import/export
    // both 0 because the real (since-replaced) battery already covered the
    // load. The virtual battery must still see the full house load as a
    // deficit rather than treating it as satisfied.
    const row = makeRow(DAY_START_UTC, {
      houseLoadKw: 2.5,
      solarKw: null,
      gridImportKwh: 0,
      gridExportKwh: 0,
      batteryPowerKw: null,
    });
    expect(netLoadKwh(row)).toBeCloseTo(1.25, 6);

    const strategy = makeStrategy();
    const output = runSimulation({ rows: [row], strategy, tariff: DEFAULT_FIXED_TARIFF, timezone: TZ });
    expect(output.intervals[0]!.batterySocEndPercent).toBeLessThan(output.intervals[0]!.batterySocStartPercent);
  });
});
