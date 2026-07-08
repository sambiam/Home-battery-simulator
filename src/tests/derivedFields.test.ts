import { describe, expect, it } from 'vitest';
import {
  computeDerivedFields,
  overnightUse,
  precomputeStaticFields,
  remainingEnergyBudget,
  solarShortfall,
  spareEnergy,
} from '../domain/derivedFields';
import { hoursUntilLocalTime, INTERVAL_MS } from '../domain/time';
import { makeConstants, makeDay, DAY_START_UTC, TZ } from './helpers';

const constants = makeConstants();

describe('hoursUntilLocalTime', () => {
  it('measures hours to the next local 8am', () => {
    // Local midnight -> 8 hours.
    expect(hoursUntilLocalTime(DAY_START_UTC, TZ, '08:00')).toBeCloseTo(8, 6);
    // Local 09:00 -> 23 hours (next day).
    expect(hoursUntilLocalTime(DAY_START_UTC + 18 * INTERVAL_MS, TZ, '08:00')).toBeCloseTo(23, 6);
  });
});

describe('overnightUse', () => {
  it('applies coefficient and exponent (0.5 * h^1.255958)', () => {
    const { raw, capped } = overnightUse(8, constants);
    expect(raw).toBeCloseTo(0.5 * 8 ** 1.255958, 5);
    expect(capped).toBe(raw);
  });

  it('caps at overnightUseCapKwh', () => {
    const { raw, capped } = overnightUse(23, constants);
    expect(raw).toBeGreaterThan(15);
    expect(capped).toBe(15);
  });
});

describe('solarShortfall', () => {
  it('uses remaining solar today when above 1 kWh', () => {
    const shortfall = solarShortfall({
      socPercent: 50, // remainingToFull = 16 kWh
      remainingSolarTodayKwh: 10,
      solarForecastTomorrowKwh: 99,
      predictedHvacKwh: 2,
      constants,
    });
    expect(shortfall).toBeCloseTo(16 - 10 + 2, 6);
  });

  it('falls back to tomorrow forecast when today is nearly exhausted', () => {
    const shortfall = solarShortfall({
      socPercent: 50,
      remainingSolarTodayKwh: 0.5,
      solarForecastTomorrowKwh: 20,
      predictedHvacKwh: 0,
      constants,
    });
    expect(shortfall).toBeCloseTo(16 - 20, 6);
  });

  it('can be negative when solar exceeds the need', () => {
    const shortfall = solarShortfall({
      socPercent: 90,
      remainingSolarTodayKwh: 20,
      solarForecastTomorrowKwh: null,
      predictedHvacKwh: 0,
      constants,
    });
    expect(shortfall).toBeLessThan(0);
  });
});

describe('remainingEnergyBudget', () => {
  it('subtracts capped overnight use, HVAC and emergency reserve', () => {
    // soc 100% -> 32 kWh; 8h overnight -> 0.5*8^1.255958 ~= 6.83 kWh.
    const budget = remainingEnergyBudget({
      socPercent: 100,
      hoursUntilTarget: 8,
      predictedHvacTodayKwh: 4,
      evBatteryLevelPercent: null,
      constants,
    });
    expect(budget).toBeCloseTo(32 - 0.5 * 8 ** 1.255958 - 4 - 3, 4);
  });

  it('never goes below zero', () => {
    const budget = remainingEnergyBudget({
      socPercent: 10,
      hoursUntilTarget: 23,
      predictedHvacTodayKwh: 10,
      evBatteryLevelPercent: null,
      constants,
    });
    expect(budget).toBe(0);
  });

  it('reserves EV charging energy when an EV level is present', () => {
    const withEv = remainingEnergyBudget({
      socPercent: 100,
      hoursUntilTarget: 8,
      predictedHvacTodayKwh: 0,
      evBatteryLevelPercent: 50,
      constants: makeConstants({ evTargetKwh: 10 }),
    });
    const withoutEv = remainingEnergyBudget({
      socPercent: 100,
      hoursUntilTarget: 8,
      predictedHvacTodayKwh: 0,
      evBatteryLevelPercent: null,
      constants: makeConstants({ evTargetKwh: 10 }),
    });
    expect(withoutEv - withEv).toBeCloseTo(5, 4);
  });
});

describe('spareEnergy', () => {
  it('midday mode: solar left after filling plus battery above expected use', () => {
    const spare = spareEnergy({
      socPercent: 75, // 24 kWh stored, 8 kWh to full
      mode: 'midday',
      remainingSolarTodayKwh: 20,
      cappedOvernightUseKwh: 6,
      predictedHvacTodayKwh: 2,
      solarShortfallKwh: -10,
      constants,
    });
    // solarLeftAfterFill = 20 - 8 = 12; batteryAbove = 24 - (6+2+3.2) = 12.8
    expect(spare).toBeCloseTo(24.8, 4);
  });

  it('morning/afternoon mode: battery energy minus overnight, reserve and shortfall', () => {
    const spare = spareEnergy({
      socPercent: 50, // 16 kWh
      mode: 'afternoon',
      remainingSolarTodayKwh: 0,
      cappedOvernightUseKwh: 6,
      predictedHvacTodayKwh: 0,
      solarShortfallKwh: 4,
      constants,
    });
    expect(spare).toBeCloseTo(16 - 6 - 3.2 - 4, 4);
  });
});

describe('precomputeStaticFields', () => {
  it('ranks import prices ascending and export prices descending per day', () => {
    const prices = [0.3, 0.1, 0.5, 0.2];
    const rows = makeDay(4, (i) => ({
      importPricePerKwh: prices[i],
      exportPricePerKwh: prices[i],
    }));
    const s = precomputeStaticFields(rows, TZ, constants);
    expect(s.importPriceRankDay).toEqual([3, 1, 4, 2]);
    expect(s.exportPriceRankDay).toEqual([2, 4, 1, 3]);
  });

  it('ranks remaining-day prices relative to future intervals only', () => {
    const prices = [0.5, 0.1, 0.3, 0.2];
    const rows = makeDay(4, (i) => ({ importPricePerKwh: prices[i] }));
    const s = precomputeStaticFields(rows, TZ, constants);
    // At i=0, 0.5 is the most expensive of all four -> rank 4.
    // At i=1, 0.1 is the cheapest remaining -> rank 1.
    // At i=2, 0.3 vs remaining {0.3, 0.2} -> rank 2.
    // At i=3, only itself -> rank 1.
    expect(s.importPriceRankRemainingDay).toEqual([4, 1, 2, 1]);
  });

  it('skips null prices in rankings', () => {
    const rows = makeDay(3, (i) => ({ importPricePerKwh: i === 1 ? null : 0.2 + i / 10 }));
    const s = precomputeStaticFields(rows, TZ, constants);
    expect(s.importPriceRankDay[1]).toBeNull();
    expect(s.importPriceRankDay[0]).toBe(1);
    expect(s.importPriceRankDay[2]).toBe(2);
  });

  it('accumulates remaining actual solar per day (perfect-foresight fallback)', () => {
    const rows = makeDay(4, () => ({ solarKw: 2 })); // 1 kWh per interval
    const s = precomputeStaticFields(rows, TZ, constants);
    expect(s.actualRemainingSolarTodayKwh).toEqual([3, 2, 1, 0]);
  });

  it('classifies morning/midday/afternoon modes', () => {
    const rows = makeDay(48, () => ({}));
    const s = precomputeStaticFields(rows, TZ, constants);
    expect(s.isMorning[0]).toBe(true); // 00:00
    expect(s.isMorning[15]).toBe(true); // 07:30
    expect(s.isMiddayMode[20]).toBe(true); // 10:00
    expect(s.isAfternoonMode[32]).toBe(true); // 16:00
  });

  it('ends midday mode early when PV drops below house load', () => {
    const rows = makeDay(48, (i) => ({
      solarKw: i === 24 ? 0.2 : 5, // 12:00 cloudy
      houseLoadKw: 1,
    }));
    const s = precomputeStaticFields(rows, TZ, constants);
    expect(s.isMiddayMode[22]).toBe(true); // 11:00 sunny
    expect(s.isMiddayMode[24]).toBe(false); // 12:00 PV < load
    expect(s.isAfternoonMode[24]).toBe(true);
  });
});

describe('computeDerivedFields', () => {
  it('assembles per-interval fields from static data and simulated SOC', () => {
    const rows = makeDay(48, () => ({ importPricePerKwh: 0.2, exportPricePerKwh: 0.1 }));
    const s = precomputeStaticFields(rows, TZ, constants);
    const derived = computeDerivedFields(rows[0]!, 0, s, 50, constants);
    expect(derived.socKwh).toBeCloseTo(16, 4);
    expect(derived.remainingToFullKwh).toBeCloseTo(16, 4);
    expect(derived.batteryEnergyAboveReserveKwh).toBeCloseTo(12.8, 4);
    expect(derived.hoursUntil8am).toBeCloseTo(8, 3);
    expect(derived.isMorning).toBe(true);
    expect(derived.importPriceRankDay).not.toBeNull();
  });
});
