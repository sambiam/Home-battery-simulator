import type { IntervalRow, StrategyRule } from './schema';
import { conditionAvailability } from './conditionRegistry';
import { validatePriceRanking, validateHighestPredictedPrices } from './priceRanking';

export function validateRule(rule: StrategyRule, rows: IntervalRow[] = []): string[] {
  const errors: string[] = [];
  if (!rule.name.trim()) errors.push('Automation name is required.');
  for (const condition of [...rule.conditions, ...(rule.endConditions ?? [])]) {
    if (condition.field === 'priceRanking') {
      const validation = validatePriceRanking(condition);
      if (!validation.valid) errors.push(validation.error!);
    } else if (condition.field === 'highestPredictedPrices') {
      if (condition.highestPredictedPrices) {
        const validation = validateHighestPredictedPrices(condition.highestPredictedPrices);
        if (!validation.valid) errors.push(validation.error!);
      }
    } else if (rows.length && !['importPrice', 'exportPrice'].includes(condition.field)) {
      const availability = conditionAvailability(condition.field, rows);
      if (availability.state === 'insufficient_data') errors.push(availability.reason!);
    }
  }
  if (rule.maximumDurationMinutes != null && rule.maximumDurationMinutes <= 0) errors.push('Maximum duration must be greater than zero minutes.');
  if (rule.action.type === 'chargeEvToSoc' && (rule.action.targetSocPercent == null || rule.action.targetSocPercent < 0 || rule.action.targetSocPercent > 100)) errors.push('Target SOC must be between 0% and 100%.');
  if (rule.action.type === 'chargeEvAtPower' && !(rule.action.powerKw! > 0)) errors.push('EV charging power must be greater than zero.');
  return errors;
}
export function validateRules(rules: StrategyRule[], rows: IntervalRow[] = []): StrategyRule[] {
  return rules.map((rule) => { const reasons = validateRule(rule, rows); return { ...rule, validation: { valid: reasons.length === 0, reasons } }; });
}
