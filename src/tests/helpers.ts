/** Shared test fixtures. */
import type { BatterySettings, IntervalRow, SimulationConstants, Strategy } from '../domain/schema';
import { DEFAULT_BATTERY, DEFAULT_CONSTANTS } from '../domain/schema';
import { DEFAULT_TIMEZONE, INTERVAL_MS, localIntervalIndex, toLocalDate, toLocalIso } from '../domain/time';

export const TZ = DEFAULT_TIMEZONE;

/** Build an IntervalRow at a UTC instant with sensible nulls. */
export function makeRow(epochMs: number, overrides: Partial<IntervalRow> = {}): IntervalRow {
  return {
    timestamp: toLocalIso(epochMs, TZ),
    epochMs,
    date: toLocalDate(epochMs, TZ),
    intervalIndex: localIntervalIndex(epochMs, TZ),
    houseLoadKw: null,
    solarKw: null,
    batterySocPercent: null,
    batteryPowerKw: null,
    gridImportKwh: 0,
    gridExportKwh: 0,
    importPricePerKwh: null,
    exportPricePerKwh: null,
    solarForecastRemainingKwh: null,
    solarForecastTodayKwh: null,
    solarForecastTomorrowKwh: null,
    predictedHeatingCoolingKwh: null,
    predictedHeatingCoolingTodayKwh: null,
    predictedHeatingCoolingSolarHoursKwh: null,
    evBatteryLevelPercent: null,
    ...overrides,
  };
}

/**
 * A local-midnight-aligned day of rows. 2025-06-01 00:00 Adelaide (+9:30,
 * no DST in June) = 2025-05-31T14:30:00Z.
 */
export const DAY_START_UTC = Date.UTC(2025, 4, 31, 14, 30);

export function makeDay(
  count = 48,
  rowAt: (i: number, epochMs: number) => Partial<IntervalRow> = () => ({}),
): IntervalRow[] {
  return Array.from({ length: count }, (_, i) => {
    const epochMs = DAY_START_UTC + i * INTERVAL_MS;
    return makeRow(epochMs, rowAt(i, epochMs));
  });
}

export function makeConstants(overrides: Partial<SimulationConstants> = {}): SimulationConstants {
  return { ...DEFAULT_CONSTANTS, ...overrides };
}

export function makeBattery(overrides: Partial<BatterySettings> = {}): BatterySettings {
  return { ...DEFAULT_BATTERY, ...overrides };
}

export function makeStrategy(overrides: Partial<Strategy> = {}): Strategy {
  return {
    id: 'strategy_test',
    version: 1,
    name: 'Test strategy',
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    locked: false,
    tariffId: 'tariff_test',
    tariffVersion: null,
    battery: makeBattery(),
    rules: [],
    mode: 'simulated',
    combineCompatibleRules: false,
    constants: makeConstants(),
    ...overrides,
  };
}
