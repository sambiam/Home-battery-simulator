import { DEFAULT_BATTERY, DEFAULT_EV_CONFIGURATION, type ConditionField, type RuleActionType, type Strategy, type StrategyRule } from './schema';
import { normalizeRulePriorities } from './rulePriority';

export const STRATEGY_SCHEMA_VERSION = 4;

/**
 * Rules using a field/action outside these sets predate the simplified
 * 4-action rule format and can no longer be evaluated. Their strategy is
 * archived (kept, read-only) rather than silently reinterpreted.
 */
const VALID_CONDITION_FIELDS = new Set<ConditionField>([
  'priceRanking', 'highestPredictedPrices', 'batterySocPercent', 'batteryKwh', 'solarRemainingTodayKwh',
  'solarForecastTomorrowKwh', 'solarShortfallKwh', 'spareEnergyKwh', 'remainingEnergyBudgetKwh',
  'importPrice', 'exportPrice', 'date', 'timeOfDay', 'dayOfWeek', 'month', 'predictedHeatingCoolingKwh',
  'evPluggedIn', 'evSocPercent', 'evRemainingRangeKm', 'evEnergyRequiredKwh', 'siteImportHeadroomKw',
]);
const VALID_ACTION_TYPES = new Set<RuleActionType>([
  'import', 'export', 'general', 'offGrid', 'chargeEv', 'pauseEvCharging', 'chargeEvAtPower',
  'chargeEvFromSolarSurplus', 'chargeEvToSoc',
]);

function isLegacyRule(rule: StrategyRule): boolean {
  if (!VALID_ACTION_TYPES.has(rule.action.type)) return true;
  return [...rule.conditions, ...(rule.endConditions ?? [])].some((condition) => !VALID_CONDITION_FIELDS.has(condition.field));
}

function normalizeRule(rule: StrategyRule): StrategyRule {
  const endConditions = (rule.endConditions ?? []).map((condition) => condition.field === 'priceRanking' && condition.ranking && !condition.ranking.status
    ? { ...condition, ranking: { ...condition.ranking, status: 'out' as const } }
    : condition);
  return {
    ...rule,
    endConditions,
    endConditionMode: rule.endConditionMode ?? 'any',
    maximumDurationMinutes: rule.maximumDurationMinutes ?? null,
    validation: rule.validation ?? { valid: true, reasons: [] },
  };
}

export function normalizeStrategy(strategy: Strategy): Strategy {
  const rules: StrategyRule[] = normalizeRulePriorities((strategy.rules ?? []).map(normalizeRule));
  const evRules = strategy.ev?.rules?.map(normalizeRule) ?? [];
  const archived = !!strategy.archived || rules.some(isLegacyRule) || evRules.some(isLegacyRule);
  return { ...strategy, battery: { ...DEFAULT_BATTERY, ...strategy.battery }, schemaVersion: STRATEGY_SCHEMA_VERSION, rules, archived, ev: strategy.ev ? { ...DEFAULT_EV_CONFIGURATION, ...strategy.ev, rules: normalizeRulePriorities(evRules) } : structuredClone(DEFAULT_EV_CONFIGURATION) };
}
