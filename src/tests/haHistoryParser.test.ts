import { describe, expect, it } from 'vitest';
import { parseHaHistoryCsv } from '../domain/haHistoryParser';
import { parseStateNumber } from '../domain/units';
import { toLocalDate, toLocalIso, toLocalTimeOfDay } from '../domain/time';

const HEADER = 'entity_id,state,last_changed\n';

describe('parseStateNumber', () => {
  it('converts numeric strings', () => {
    expect(parseStateNumber('0.1657367344388889')).toBeCloseTo(0.1657367, 5);
    expect(parseStateNumber('-3')).toBe(-3);
    expect(parseStateNumber(' 42 ')).toBe(42);
  });

  it('maps unknown/unavailable/empty/text to null', () => {
    expect(parseStateNumber('unknown')).toBeNull();
    expect(parseStateNumber('Unavailable')).toBeNull();
    expect(parseStateNumber('')).toBeNull();
    expect(parseStateNumber('   ')).toBeNull();
    expect(parseStateNumber('on')).toBeNull();
    expect(parseStateNumber('none')).toBeNull();
    expect(parseStateNumber(null)).toBeNull();
  });
});

describe('parseHaHistoryCsv', () => {
  it('parses the standard long format and pivots per entity', () => {
    const csv =
      HEADER +
      'sensor.50_cambridge_terrace_feed_in_price,0.015736720166666666,2025-12-31T14:00:00.000Z\n' +
      'sensor.50_cambridge_terrace_general_price,0.1657367344388889,2025-12-31T14:00:00.000Z\n';
    const parsed = parseHaHistoryCsv([csv]);
    expect(parsed.series.size).toBe(2);
    const feed = parsed.series.get('sensor.50_cambridge_terrace_feed_in_price')!;
    expect(feed).toHaveLength(1);
    expect(feed[0]!.value).toBeCloseTo(0.0157367, 6);
    expect(feed[0]!.epochMs).toBe(Date.UTC(2025, 11, 31, 14));
  });

  it('sorts by timestamp and deduplicates exact-timestamp rows (last wins)', () => {
    const csv =
      HEADER +
      'sensor.a,3,2025-01-01T02:00:00.000Z\n' +
      'sensor.a,1,2025-01-01T00:00:00.000Z\n' +
      'sensor.a,99,2025-01-01T02:00:00.000Z\n';
    const parsed = parseHaHistoryCsv([csv]);
    const points = parsed.series.get('sensor.a')!;
    expect(points.map((p) => p.value)).toEqual([1, 99]);
    expect(points[0]!.epochMs).toBeLessThan(points[1]!.epochMs);
  });

  it('treats unknown/unavailable as null points and counts them in stats', () => {
    const csv =
      HEADER +
      'sensor.a,1,2025-01-01T00:00:00.000Z\n' +
      'sensor.a,unknown,2025-01-01T01:00:00.000Z\n' +
      'sensor.a,unavailable,2025-01-01T02:00:00.000Z\n' +
      'sensor.a,2,2025-01-01T03:00:00.000Z\n';
    const parsed = parseHaHistoryCsv([csv]);
    const points = parsed.series.get('sensor.a')!;
    expect(points.map((p) => p.value)).toEqual([1, null, null, 2]);
    const stats = parsed.stats.find((s) => s.entityId === 'sensor.a')!;
    expect(stats.rowCount).toBe(4);
    expect(stats.numericCount).toBe(2);
    expect(stats.nonNumericCount).toBe(2);
    expect(stats.min).toBe(1);
    expect(stats.max).toBe(2);
  });

  it('merges multiple files into one series', () => {
    const a = HEADER + 'sensor.a,1,2025-01-01T00:00:00.000Z\n';
    const b = HEADER + 'sensor.a,2,2025-01-02T00:00:00.000Z\n';
    const parsed = parseHaHistoryCsv([a, b]);
    expect(parsed.series.get('sensor.a')!).toHaveLength(2);
  });

  it('rejects files without the expected columns', () => {
    const parsed = parseHaHistoryCsv(['time,value\n1,2\n'], ['bad.csv']);
    expect(parsed.warnings.some((w) => w.code === 'missing-columns')).toBe(true);
    expect(parsed.series.size).toBe(0);
  });

  it('skips rows with unparseable timestamps and warns', () => {
    const csv = HEADER + 'sensor.a,1,not-a-date\n' + 'sensor.a,2,2025-01-01T00:00:00.000Z\n';
    const parsed = parseHaHistoryCsv([csv]);
    expect(parsed.series.get('sensor.a')!).toHaveLength(1);
    expect(parsed.warnings.some((w) => w.code === 'bad-timestamps')).toBe(true);
  });
});

describe('UTC to Australia/Adelaide conversion', () => {
  it('converts winter (ACST, +9:30) timestamps', () => {
    const epoch = Date.UTC(2025, 5, 1, 0, 0); // 2025-06-01T00:00Z
    expect(toLocalTimeOfDay(epoch, 'Australia/Adelaide')).toBe('09:30');
    expect(toLocalDate(epoch, 'Australia/Adelaide')).toBe('2025-06-01');
  });

  it('converts summer (ACDT, +10:30) timestamps across midnight', () => {
    const epoch = Date.UTC(2025, 11, 31, 14, 0); // 2025-12-31T14:00Z
    expect(toLocalIso(epoch, 'Australia/Adelaide')).toBe('2026-01-01T00:30:00+10:30');
    expect(toLocalDate(epoch, 'Australia/Adelaide')).toBe('2026-01-01');
  });
});
