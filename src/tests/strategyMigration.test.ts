import { describe, expect, it } from 'vitest';
import { normalizeStrategy, STRATEGY_SCHEMA_VERSION } from '../domain/strategyMigration';
import { DEFAULT_STRATEGIES } from '../domain/defaults';

describe('strategy migration', () => {
  it('adds lifecycle fields and normalizes duplicate priorities without discarding rules', () => {
    const source = structuredClone(DEFAULT_STRATEGIES[1]!);
    source.rules.push({ ...structuredClone(source.rules[0]!), id:'duplicate', priority:source.rules[0]!.priority });
    const migrated = normalizeStrategy(source);
    expect(migrated.schemaVersion).toBe(STRATEGY_SCHEMA_VERSION);
    expect(migrated.rules.map(r=>r.priority)).toEqual([1,2]);
    expect(migrated.rules.every(r=>r.endConditionMode==='any' && r.validation?.valid)).toBe(true);
  });

  it('archives strategies using an action type removed by the 4-action rework', () => {
    const source = structuredClone(DEFAULT_STRATEGIES[1]!);
    source.rules[0]!.action = { type: 'chargeFromGridToSoc' as any, targetSocPercent: 90 };
    expect(normalizeStrategy(source).archived).toBe(true);
  });

  it('archives strategies using a condition field removed by the price-ranking cleanup', () => {
    const source = structuredClone(DEFAULT_STRATEGIES[1]!);
    source.rules[0]!.conditions = [{ id: 'c', field: 'importPriceRankRemainingDay' as any, op: 'lte', value: 1, value2: null, values: null }];
    expect(normalizeStrategy(source).archived).toBe(true);
  });

  it('does not archive strategies using only current-format rules', () => {
    const source = structuredClone(DEFAULT_STRATEGIES[1]!);
    expect(normalizeStrategy(source).archived).toBe(false);
  });
});
