import { describe, expect, it } from 'vitest';
import type { StrategyRule } from '../domain/schema';
import { moveRuleToPriority, normalizeRulePriorities, removeRuleAndNormalize } from '../domain/rulePriority';

const rule = (id: string, priority: number): StrategyRule => ({ id, name: id, enabled: true, priority, conditions: [], action: { type: 'general', targetSocPercent: null } });
describe('rule priorities', () => {
  it('normalizes duplicates stably', () => expect(normalizeRulePriorities([rule('a', 2), rule('b', 2), rule('c', 9)]).map(r => [r.id, r.priority])).toEqual([['a',1],['b',2],['c',3]]));
  it('inserts and shifts', () => expect(moveRuleToPriority([rule('a',1),rule('b',2),rule('c',3)], 'c', 1).map(r => r.id)).toEqual(['c','a','b']));
  it('renumbers after deletion', () => expect(removeRuleAndNormalize([rule('a',1),rule('b',2),rule('c',3)], 'b').map(r => r.priority)).toEqual([1,2]));
});
