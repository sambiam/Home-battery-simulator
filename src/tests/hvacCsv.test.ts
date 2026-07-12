import { describe, expect, it } from 'vitest';
import { parseHvacPowerCsv, resampleHvacEnergyKwh } from '../domain/hvacCsv';

describe('HVAC CSV', () => {
  it('parses UTC, gaps and clamps negative noise', () => {
    const csv = 'entity_id,state,last_changed\nsensor.ac,1000,2026-01-01T00:00:00Z\nsensor.ac,-5,2026-01-01T00:30:00Z\nsensor.ac,unavailable,2026-01-01T01:00:00Z';
    const parsed = parseHvacPowerCsv(csv);
    expect(parsed.powerWatts.map(p => p.value)).toEqual([1000,0,null]);
    expect(parsed.warnings.some(w => w.code === 'hvac-negative-power')).toBe(true);
  });
  it('integrates watts to kWh without duplication and expires long gaps', () => {
    const start = Date.parse('2026-01-01T00:00:00Z');
    const values = resampleHvacEnergyKwh([{ epochMs: start, value: 1000 }], [start, start + 30*60_000, start + 2*60*60_000]);
    expect(values).toEqual([0.5, 0.5, null]);
  });
});
