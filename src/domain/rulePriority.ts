import type { StrategyRule } from './schema';

/** Stable normalization: stored/display order breaks duplicate-priority ties. */
export function normalizeRulePriorities(rules: StrategyRule[]): StrategyRule[] {
  return rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => a.rule.priority - b.rule.priority || a.index - b.index)
    .map(({ rule }, index) => ({ ...rule, priority: index + 1 }));
}

export function moveRuleToPriority(
  rules: StrategyRule[],
  ruleId: string,
  priority: number,
): StrategyRule[] {
  const ordered = normalizeRulePriorities(rules);
  const from = ordered.findIndex((rule) => rule.id === ruleId);
  if (from < 0) return ordered;
  const [moved] = ordered.splice(from, 1);
  const to = Math.max(0, Math.min(ordered.length, Math.trunc(priority) - 1));
  ordered.splice(to, 0, moved!);
  return ordered.map((rule, index) => ({ ...rule, priority: index + 1 }));
}

export function removeRuleAndNormalize(rules: StrategyRule[], ruleId: string): StrategyRule[] {
  return normalizeRulePriorities(rules.filter((rule) => rule.id !== ruleId));
}
