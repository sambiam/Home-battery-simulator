import { describe, expect, it } from 'vitest';
import {
  buildGrid,
  buildIntervalRows,
  resampleCumulative,
  resampleLocf,
  resamplePower,
} from '../domain/resampling';
import { parseHaHistoryCsv } from '../domain/haHistoryParser';
import { emptyMapping } from '../domain/entityMapping';
import { INTERVAL_MS } from '../domain/time';

const T0 = Date.UTC(2025, 0, 1, 0, 0);
const grid5 = buildGrid(T0, T0 + 4 * INTERVAL_MS);

describe('resampleLocf', () => {
  it('carries the last observation forward onto the grid', () => {
    const points = [
      { epochMs: T0, value: 0.1 },
      { epochMs: T0 + 70 * 60000, value: 0.3 }, // 01:10
    ];
    expect(resampleLocf(points, grid5)).toEqual([0.1, 0.1, 0.1, 0.3, 0.3]);
  });

  it('returns null before the first observation and after staleness limit', () => {
    const points = [{ epochMs: T0 + INTERVAL_MS, value: 5 }];
    const out = resampleLocf(points, grid5, 30 * 60000);
    expect(out).toEqual([null, 5, 5, null, null]);
  });

  it('clears the carried value on explicit unknown', () => {
    const points = [
      { epochMs: T0, value: 2 },
      { epochMs: T0 + INTERVAL_MS, value: null },
    ];
    expect(resampleLocf(points, grid5)).toEqual([2, null, null, null, null]);
  });
});

describe('resamplePower', () => {
  it('time-weights step changes within an interval', () => {
    // 1 kW for first 15 minutes, 3 kW for the rest of the interval.
    const points = [
      { epochMs: T0, value: 1 },
      { epochMs: T0 + 15 * 60000, value: 3 },
    ];
    const out = resamplePower(points, [T0]);
    expect(out[0]).toBeCloseTo(2, 6);
  });

  it('averages across intervals with sparse hourly data', () => {
    const points = [
      { epochMs: T0, value: 2 },
      { epochMs: T0 + 60 * 60000, value: 4 },
    ];
    const out = resamplePower(points, grid5);
    expect(out).toEqual([2, 2, 4, 4, 4]);
  });

  it('returns null when no state covers the interval', () => {
    const points = [{ epochMs: T0 + 2 * INTERVAL_MS, value: 1 }];
    const out = resamplePower(points, grid5);
    expect(out[0]).toBeNull();
    expect(out[2]).toBe(1);
  });
});

describe('resampleCumulative', () => {
  it('computes interval deltas from a cumulative counter', () => {
    const points = [
      { epochMs: T0, value: 100 },
      { epochMs: T0 + INTERVAL_MS, value: 100.5 },
      { epochMs: T0 + 2 * INTERVAL_MS, value: 102 },
    ];
    const out = resampleCumulative(points, grid5);
    expect(out[0]).toBeCloseTo(0.5, 6);
    expect(out[1]).toBeCloseTo(1.5, 6);
    expect(out[2]).toBeNull(); // beyond data
  });

  it('handles daily meter resets without negative deltas', () => {
    const points = [
      { epochMs: T0, value: 11.5 },
      { epochMs: T0 + INTERVAL_MS, value: 12.0 }, // +0.5
      { epochMs: T0 + 2 * INTERVAL_MS, value: 0.2 }, // reset -> +0.2
      { epochMs: T0 + 3 * INTERVAL_MS, value: 0.7 }, // +0.5
    ];
    const out = resampleCumulative(points, grid5);
    expect(out[0]).toBeCloseTo(0.5, 6);
    expect(out[1]).toBeCloseTo(0.2, 6);
    expect(out[2]).toBeCloseTo(0.5, 6);
  });

  it('interpolates across multi-interval gaps', () => {
    const points = [
      { epochMs: T0, value: 0 },
      { epochMs: T0 + 4 * INTERVAL_MS, value: 4 },
    ];
    const out = resampleCumulative(points, grid5);
    expect(out[0]).toBeCloseTo(1, 6);
    expect(out[3]).toBeCloseTo(1, 6);
  });
});

describe('buildIntervalRows', () => {
  it('resamples a mixed upload onto the 30-minute grid with local dates', () => {
    const csv =
      'entity_id,state,last_changed\n' +
      'sensor.price,0.10,2025-06-01T00:00:00.000Z\n' +
      'sensor.price,0.20,2025-06-01T00:40:00.000Z\n' +
      'sensor.meter,5.0,2025-06-01T00:00:00.000Z\n' +
      'sensor.meter,5.6,2025-06-01T00:30:00.000Z\n' +
      'sensor.meter,6.0,2025-06-01T01:00:00.000Z\n';
    const parsed = parseHaHistoryCsv([csv]);
    const mapping = emptyMapping();
    mapping.assignments.importPricePerKwh = 'sensor.price';
    mapping.assignments.gridImportKwh = 'sensor.meter';
    const { rows } = buildIntervalRows(parsed, mapping, 'Australia/Adelaide');

    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows[0]!.timestamp).toBe('2025-06-01T09:30:00+09:30');
    expect(rows[0]!.date).toBe('2025-06-01');
    expect(rows[0]!.importPricePerKwh).toBeCloseTo(0.1, 6);
    expect(rows[1]!.importPricePerKwh).toBeCloseTo(0.1, 6); // 00:40 change lands in the next interval
    expect(rows[2]!.importPricePerKwh).toBeCloseTo(0.2, 6);
    expect(rows[0]!.gridImportKwh).toBeCloseTo(0.6, 6);
    expect(rows[1]!.gridImportKwh).toBeCloseTo(0.4, 6);
  });

  it('errors when nothing is mapped', () => {
    const parsed = parseHaHistoryCsv(['entity_id,state,last_changed\nsensor.a,1,2025-01-01T00:00:00.000Z\n']);
    const { rows, warnings } = buildIntervalRows(parsed, emptyMapping(), 'Australia/Adelaide');
    expect(rows).toHaveLength(0);
    expect(warnings.some((w) => w.code === 'no-mapped-data')).toBe(true);
  });

  it('clamps negative house load / solar readings to zero (CT/inverter noise, not real negative power)', () => {
    const csv =
      'entity_id,state,last_changed\n' +
      'sensor.load,-0.5,2025-06-01T00:00:00.000Z\n' + // sensor noise, not real negative consumption
      'sensor.solar,-3.2,2025-06-01T00:00:00.000Z\n' + // sensor noise, not real negative generation
      'sensor.solar,2.5,2025-06-01T00:30:00.000Z\n';
    const parsed = parseHaHistoryCsv([csv]);
    const mapping = emptyMapping();
    mapping.assignments.houseLoadKw = 'sensor.load';
    mapping.assignments.solarKw = 'sensor.solar';
    const { rows } = buildIntervalRows(parsed, mapping, 'Australia/Adelaide');
    expect(rows[0]!.houseLoadKw).toBe(0);
    expect(rows[0]!.solarKw).toBe(0);
    expect(rows[1]!.solarKw).toBeCloseTo(2.5, 6);
  });

  it('derives grid flows from net power when no cumulative meters exist', () => {
    const csv =
      'entity_id,state,last_changed\n' +
      'sensor.grid,2,2025-06-01T00:00:00.000Z\n' + // importing 2 kW
      'sensor.grid,-4,2025-06-01T00:30:00.000Z\n'; // exporting 4 kW
    const parsed = parseHaHistoryCsv([csv]);
    const mapping = emptyMapping();
    mapping.assignments.gridNetPowerKw = 'sensor.grid';
    const { rows } = buildIntervalRows(parsed, mapping, 'Australia/Adelaide');
    expect(rows[0]!.gridImportKwh).toBeCloseTo(1, 6);
    expect(rows[0]!.gridExportKwh).toBe(0);
    expect(rows[1]!.gridImportKwh).toBe(0);
    expect(rows[1]!.gridExportKwh).toBeCloseTo(2, 6);
  });
});
