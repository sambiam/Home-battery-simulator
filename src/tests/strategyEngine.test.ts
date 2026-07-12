import { describe, expect, it } from 'vitest';
import {
  actionsCompatible,
  describeRule,
  evaluateCondition,
  ruleMatches,
  selectRules,
  type RuleContext,
} from '../domain/strategyEngine';
import type { DerivedFields, RuleCondition, StrategyRule } from '../domain/schema';
import { makeRow, DAY_START_UTC, TZ } from './helpers';
import { INTERVAL_MS } from '../domain/time';

function makeDerived(overrides: Partial<DerivedFields> = {}): DerivedFields {
  return {
    socKwh: 16,
    remainingToFullKwh: 16,
    hoursUntil8am: 8,
    overnightUseKwh: 6,
    cappedOvernightUseKwh: 6,
    batteryEnergyAboveReserveKwh: 12.8,
    remainingSolarTodayKwh: 10,
    solarShortfallKwh: 2,
    spareEnergyKwh: 5,
    remainingEnergyBudgetKwh: 7,
    predictedSunsetSocPercent: 80,
    predictedSunriseSocPercent: 30,
    importPriceRankDay: 3,
    exportPriceRankDay: 5,
    importPriceRankRemainingDay: 1,
    exportPriceRankRemainingDay: 2,
    isMorning: false,
    isMiddayMode: true,
    isAfternoonMode: false,
    ...overrides,
  };
}

function makeCtx(overrides: {
  derived?: Partial<DerivedFields>;
  soc?: number;
  epochOffsetIntervals?: number;
  row?: Parameters<typeof makeRow>[1];
} = {}): RuleContext {
  const epochMs = DAY_START_UTC + (overrides.epochOffsetIntervals ?? 0) * INTERVAL_MS;
  const row = makeRow(epochMs, { importPricePerKwh: 0.25, exportPricePerKwh: 0.1, ...overrides.row });
  return {
    row,
    derived: makeDerived(overrides.derived),
    timezone: TZ,
    batterySocPercent: overrides.soc ?? 50,
    batteryKwh: ((overrides.soc ?? 50) / 100) * 32,
    // Mirrors row price by default — tests exercising the tariff/pricer
    // resolution path live in simulationEngine.test.ts.
    effectiveImportPricePerKwh: row.importPricePerKwh,
    effectiveExportPricePerKwh: row.exportPricePerKwh,
  };
}

function cond(partial: Partial<RuleCondition> & Pick<RuleCondition, 'field' | 'op' | 'value'>): RuleCondition {
  return { id: 'c', value2: null, values: null, ...partial };
}

function rule(partial: Partial<StrategyRule>): StrategyRule {
  return {
    id: 'r',
    name: 'rule',
    enabled: true,
    priority: 10,
    conditions: [],
    action: { type: 'general', targetSocPercent: null },
    ...partial,
  };
}

describe('evaluateCondition', () => {
  it('supports comparison operators', () => {
    const ctx = makeCtx({ soc: 50 });
    expect(evaluateCondition(cond({ field: 'batterySocPercent', op: 'lt', value: 90 }), ctx)).toBe(true);
    expect(evaluateCondition(cond({ field: 'batterySocPercent', op: 'gte', value: 50 }), ctx)).toBe(true);
    expect(evaluateCondition(cond({ field: 'batterySocPercent', op: 'gt', value: 50 }), ctx)).toBe(false);
    expect(evaluateCondition(cond({ field: 'batterySocPercent', op: 'eq', value: 50 }), ctx)).toBe(true);
    expect(evaluateCondition(cond({ field: 'batterySocPercent', op: 'neq', value: 50 }), ctx)).toBe(false);
  });

  it('supports between / notBetween', () => {
    const ctx = makeCtx();
    expect(
      evaluateCondition(cond({ field: 'importPrice', op: 'between', value: 0.2, value2: 0.3 }), ctx),
    ).toBe(true);
    expect(
      evaluateCondition(cond({ field: 'importPrice', op: 'notBetween', value: 0.2, value2: 0.3 }), ctx),
    ).toBe(false);
  });

  it('supports in / notIn', () => {
    const ctx = makeCtx();
    // DAY_START_UTC is a Sunday local (2025-06-01) -> weekday 7.
    expect(
      evaluateCondition(cond({ field: 'dayOfWeek', op: 'in', value: 0, values: [6, 7] }), ctx),
    ).toBe(true);
    expect(
      evaluateCondition(cond({ field: 'dayOfWeek', op: 'notIn', value: 0, values: [6, 7] }), ctx),
    ).toBe(false);
  });

  it('compares time of day using HH:mm, including windows wrapping midnight', () => {
    const ctxMidnight = makeCtx(); // local 00:00
    expect(
      evaluateCondition(
        cond({ field: 'timeOfDay', op: 'between', value: '22:00', value2: '06:00' }),
        ctxMidnight,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(cond({ field: 'timeOfDay', op: 'gte', value: '08:00' }), ctxMidnight),
    ).toBe(false);
  });

  it('compares local calendar dates', () => {
    const ctx = makeCtx();
    expect(evaluateCondition(cond({ field: 'date', op: 'eq', value: '2025-06-01' }), ctx)).toBe(true);
    expect(evaluateCondition(cond({ field: 'date', op: 'between', value: '2025-05-31', value2: '2025-06-02' }), ctx)).toBe(true);
  });

  it('never matches when the field value is unavailable', () => {
    const ctx = makeCtx({ row: { importPricePerKwh: null } });
    expect(evaluateCondition(cond({ field: 'importPrice', op: 'lt', value: 999 }), ctx)).toBe(false);
  });

  it('reads derived fields (remaining budget, spare energy, shortfall)', () => {
    const ctx = makeCtx({ derived: { remainingEnergyBudgetKwh: 1, spareEnergyKwh: 5 } });
    expect(
      evaluateCondition(cond({ field: 'remainingEnergyBudgetKwh', op: 'lte', value: 1 }), ctx),
    ).toBe(true);
    expect(evaluateCondition(cond({ field: 'spareEnergyKwh', op: 'gt', value: 3 }), ctx)).toBe(true);
  });
});

describe('ruleMatches / selectRules', () => {
  it('requires all conditions (AND) and skips disabled rules', () => {
    const ctx = makeCtx({ soc: 50 });
    const r = rule({
      conditions: [
        cond({ field: 'batterySocPercent', op: 'lt', value: 90 }),
        cond({ field: 'importPrice', op: 'gt', value: 0.9 }),
      ],
    });
    expect(ruleMatches(r, ctx)).toBe(false);
    expect(ruleMatches(rule({ enabled: false }), ctx)).toBe(false);
    expect(ruleMatches(rule({}), ctx)).toBe(true); // no conditions = always
  });

  it('selects the highest-priority (lowest number) matching rule first', () => {
    const ctx = makeCtx();
    const low = rule({ id: 'low', priority: 20 });
    const high = rule({ id: 'high', priority: 5 });
    const selected = selectRules([low, high], ctx, false);
    expect(selected.map((r) => r.id)).toEqual(['high']);
  });

  it('combines compatible rules when enabled', () => {
    const ctx = makeCtx();
    const charge = rule({
      id: 'charge',
      priority: 1,
      action: { type: 'import', targetSocPercent: null },
    });
    const evCharge = rule({
      id: 'evCharge',
      priority: 2,
      action: { type: 'chargeEv', targetSocPercent: null },
    });
    const charge2 = rule({
      id: 'charge2',
      priority: 3,
      action: { type: 'import', targetSocPercent: null },
    });
    const selected = selectRules([charge, evCharge, charge2], ctx, true);
    expect(selected.map((r) => r.id)).toEqual(['charge', 'evCharge']);
  });
});

describe('actionsCompatible', () => {
  it('rejects conflicting combinations', () => {
    expect(actionsCompatible('import', 'export')).toBe(false);
    expect(actionsCompatible('import', 'offGrid')).toBe(false);
    expect(actionsCompatible('export', 'offGrid')).toBe(false);
  });

  it('allows independent combinations', () => {
    expect(actionsCompatible('import', 'chargeEv')).toBe(true);
    expect(actionsCompatible('general', 'export')).toBe(true);
  });
});

describe('describeRule', () => {
  it('produces a plain-English summary', () => {
    const r = rule({
      conditions: [
        cond({ field: 'solarShortfallKwh', op: 'gt', value: 0 }),
        cond({ field: 'remainingEnergyBudgetKwh', op: 'lte', value: 1 }),
      ],
      action: { type: 'import', targetSocPercent: null },
    });
    expect(describeRule(r)).toBe(
      'When solar shortfall is above 0 kWh AND remaining energy budget is at most 1 kWh, then import from grid (charge battery).',
    );
  });
});
