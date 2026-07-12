import { describe, expect, it } from 'vitest';
import { runSimulation } from '../domain/simulationEngine';
import { DEFAULT_STRATEGIES, DEFAULT_FIXED_TARIFF } from '../domain/defaults';
import { makeRow, DAY_START_UTC, TZ } from './helpers';

function baseStrategy() {
  const strategy = structuredClone(DEFAULT_STRATEGIES.find((item) => item.mode === 'simulated')!);
  strategy.ev = undefined;
  return strategy;
}

describe('automation lifecycle', () => {
  it('keeps an action active until an end condition and records stop reason', () => {
    const strategy = baseStrategy();
    strategy.rules = [{ id: 'r', name: 'timed', enabled: true, priority: 1, conditions: [{ id: 'start', field: 'timeOfDay', op: 'eq', value: '00:00', value2: null, values: null }], endConditions: [{ id: 'end', field: 'timeOfDay', op: 'eq', value: '01:00', value2: null, values: null }], endConditionMode: 'any', action: { type: 'import', targetSocPercent: null } }];
    const rows = [0, 1, 2].map((i) => makeRow(DAY_START_UTC + i * 1800000, { houseLoadKw: 0, solarKw: 0, batterySocPercent: 20 }));
    const out = runSimulation({ rows, strategy, tariff: DEFAULT_FIXED_TARIFF, timezone: TZ });
    expect(out.intervals[1]!.triggeredRuleId).toBe('r');
    expect(out.intervals[2]!.automationTrace?.endReason).toBe('end condition matched');
  });

  it('returns to general usage when the until condition matches even if the trigger stays true', () => {
    const strategy = baseStrategy();
    strategy.rules = [{ id: 'r', name: 'charge until one', enabled: true, priority: 1, conditions: [{ id: 'start', field: 'timeOfDay', op: 'gte', value: '00:00', value2: null, values: null }], endConditions: [{ id: 'end', field: 'timeOfDay', op: 'gte', value: '01:00', value2: null, values: null }], endConditionMode: 'any', action: { type: 'import', targetSocPercent: null } }];
    const rows = [0, 1, 2].map((i) => makeRow(DAY_START_UTC + i * 1800000, { houseLoadKw: 0, solarKw: 0, batterySocPercent: 20 }));
    const out = runSimulation({ rows, strategy, tariff: DEFAULT_FIXED_TARIFF, timezone: TZ });
    expect(out.intervals[0]!.triggeredRuleId).toBe('r');
    expect(out.intervals[1]!.triggeredRuleId).toBe('r');
    expect(out.intervals[2]!.triggeredRuleId).toBeNull();
    expect(out.intervals[2]!.automationTrace?.endReason).toBe('end condition matched');
  });

  it('lets a higher-priority match immediately preempt an active rule, invalidating its until clause', () => {
    const strategy = baseStrategy();
    strategy.rules = [
      {
        id: 'A', name: 'low priority long-running', enabled: true, priority: 2,
        conditions: [{ id: 'astart', field: 'timeOfDay', op: 'gte', value: '00:00', value2: null, values: null }],
        endConditions: [{ id: 'aend', field: 'timeOfDay', op: 'gte', value: '03:00', value2: null, values: null }],
        endConditionMode: 'any', action: { type: 'import', targetSocPercent: null },
      },
      {
        id: 'B', name: 'high priority one-shot', enabled: true, priority: 1,
        conditions: [{ id: 'bstart', field: 'timeOfDay', op: 'eq', value: '00:30', value2: null, values: null }],
        action: { type: 'export', targetSocPercent: null },
      },
    ];
    const rows = [0, 1, 2].map((i) => makeRow(DAY_START_UTC + i * 1800000, { houseLoadKw: 0, solarKw: 0, batterySocPercent: 50 }));
    const out = runSimulation({ rows, strategy, tariff: DEFAULT_FIXED_TARIFF, timezone: TZ });
    expect(out.intervals[0]!.triggeredRuleId).toBe('A'); // only A matches at 00:00
    expect(out.intervals[1]!.triggeredRuleId).toBe('B'); // B pre-empts A even though A's until (03:00) hasn't fired
    expect(out.intervals[1]!.automationTrace?.endReason).toBe('displaced by higher-priority automation high priority one-shot');
    expect(out.intervals[2]!.triggeredRuleId).toBe('A'); // B no longer matches; A resumes (it was displaced, not ended by its own until)
  });
});
