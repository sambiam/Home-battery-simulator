/**
 * Strategy rule engine: no-code rules stored as JSON, evaluated against a
 * per-interval context.
 *
 * Extensibility: condition fields live in FIELD_ACCESSORS and action types in
 * ACTION_LABELS. Adding a field or action means one registry entry (plus its
 * schema union member) — the evaluator, plain-English summaries and the rule
 * builder UI all read from these registries.
 */
import type {
  ConditionField,
  ConditionOperator,
  DerivedFields,
  IntervalRow,
  RuleAction,
  RuleActionType,
  RuleCondition,
  StrategyRule,
} from './schema';
import { parseTimeOfDay, minutesSinceMidnight, toLocalMonthNumber, toLocalWeekday } from './time';

/** Everything a rule condition can look at for one interval. */
export interface RuleContext {
  row: IntervalRow;
  derived: DerivedFields;
  timezone: string;
  batterySocPercent: number;
  batteryKwh: number;
  /**
   * Resolved $/kWh under the strategy's *selected tariff* for this interval
   * (null when the tariff has no price, e.g. a wholesale gap). This is what
   * the Price chart shows and what the interval is actually billed at — not
   * the raw dataset price sensor, which for fixed/TOU/tiered tariffs has no
   * relationship to the rates the tariff actually charges.
   */
  effectiveImportPricePerKwh: number | null;
  effectiveExportPricePerKwh: number | null;
  priceRankingMatches?: Set<string>;
  highestPredictedPricesMatches?: Set<string>;
  evPluggedIn?: boolean;
  evSocPercent?: number;
  evRemainingRangeKm?: number;
  evEnergyRequiredKwh?: number;
  siteImportHeadroomKw?: number;
}

export interface FieldInfo {
  label: string;
  unit: string;
  /** Number values compare numerically; time and date values are normalized before comparison. */
  kind: 'number' | 'time' | 'date';
  get(ctx: RuleContext): number | string | null;
}

export const FIELD_ACCESSORS: Record<ConditionField, FieldInfo> = {
  priceRanking: { label: 'price ranking', unit: '', kind: 'number', get: (c) => c.priceRankingMatches ? 1 : null },
  highestPredictedPrices: { label: 'highest predicted prices', unit: '', kind: 'number', get: (c) => c.highestPredictedPricesMatches ? 1 : null },
  batterySocPercent: {
    label: 'battery SOC',
    unit: '%',
    kind: 'number',
    get: (c) => c.batterySocPercent,
  },
  batteryKwh: { label: 'battery energy', unit: 'kWh', kind: 'number', get: (c) => c.batteryKwh },
  solarRemainingTodayKwh: {
    label: 'solar remaining today',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.derived.remainingSolarTodayKwh,
  },
  solarForecastTomorrowKwh: {
    label: 'solar forecast tomorrow',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.row.solarForecastTomorrowKwh,
  },
  solarShortfallKwh: {
    label: 'solar shortfall',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.derived.solarShortfallKwh,
  },
  spareEnergyKwh: {
    label: 'spare energy',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.derived.spareEnergyKwh,
  },
  remainingEnergyBudgetKwh: {
    label: 'remaining energy budget',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.derived.remainingEnergyBudgetKwh,
  },
  importPrice: {
    label: 'import price',
    unit: '$/kWh',
    kind: 'number',
    get: (c) => c.effectiveImportPricePerKwh,
  },
  exportPrice: {
    label: 'export price',
    unit: '$/kWh',
    kind: 'number',
    get: (c) => c.effectiveExportPricePerKwh,
  },
  date: {
    label: 'date',
    unit: '',
    kind: 'date',
    get: (c) => c.row.date,
  },
  timeOfDay: {
    label: 'time of day',
    unit: '',
    kind: 'time',
    get: (c) => minutesSinceMidnight(c.row.epochMs, c.timezone),
  },
  dayOfWeek: {
    label: 'day of week',
    unit: '(1=Mon..7=Sun)',
    kind: 'number',
    get: (c) => toLocalWeekday(c.row.epochMs, c.timezone),
  },
  month: {
    label: 'month',
    unit: '(1-12)',
    kind: 'number',
    get: (c) => toLocalMonthNumber(c.row.epochMs, c.timezone),
  },
  predictedHeatingCoolingKwh: {
    label: 'predicted heating/cooling',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.row.predictedHvacEnergyKwh ?? c.row.predictedHeatingCoolingKwh,
  },
  evPluggedIn: { label:'EV plugged in', unit:'', kind:'number', get:c=>c.evPluggedIn===undefined?null:Number(c.evPluggedIn) },
  evSocPercent: { label:'EV SOC', unit:'%', kind:'number', get:c=>c.evSocPercent??null },
  evRemainingRangeKm: { label:'EV remaining range', unit:'km', kind:'number', get:c=>c.evRemainingRangeKm??null },
  evEnergyRequiredKwh: { label:'EV energy required', unit:'kWh', kind:'number', get:c=>c.evEnergyRequiredKwh??null },
  siteImportHeadroomKw: { label:'site import headroom', unit:'kW', kind:'number', get:c=>c.siteImportHeadroomKw??null },
};

/** Normalise a condition value: "HH:mm" for time fields, number otherwise. */
type NormalizedConditionValue = number | string | null;

function conditionValue(field: FieldInfo, raw: number | string): NormalizedConditionValue {
  if (field.kind === 'date') return typeof raw === 'string' ? raw : String(raw);
  if (field.kind === 'time') {
    return typeof raw === 'string' ? parseTimeOfDay(raw) : raw;
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function compareValues(actual: NormalizedConditionValue, expected: NormalizedConditionValue, operator: ConditionOperator): boolean {
  if (actual === null || expected === null || typeof actual !== typeof expected) return false;
  if (typeof actual === 'string' && typeof expected === 'string') {
    switch (operator) {
      case 'lt': return actual < expected;
      case 'lte': return actual <= expected;
      case 'gt': return actual > expected;
      case 'gte': return actual >= expected;
      case 'eq': return actual === expected;
      case 'neq': return actual !== expected;
      default: return false;
    }
  }
  if (typeof actual === 'number' && typeof expected === 'number') {
    switch (operator) {
      case 'lt': return actual < expected;
      case 'lte': return actual <= expected;
      case 'gt': return actual > expected;
      case 'gte': return actual >= expected;
      case 'eq': return actual === expected;
      case 'neq': return actual !== expected;
      default: return false;
    }
  }
  return false;
}

/**
 * Evaluate one condition. A condition whose field value is unavailable
 * (null) never matches — rules must not fire on missing data.
 */
export function evaluateCondition(condition: RuleCondition, ctx: RuleContext): boolean {
  if (condition.field === 'priceRanking') { const matched=ctx.priceRankingMatches?.has(condition.id) ?? false; return condition.ranking?.status === 'out' ? !matched : matched; }
  if (condition.field === 'highestPredictedPrices') { return ctx.highestPredictedPricesMatches?.has(condition.id) ?? false; }
  const field = FIELD_ACCESSORS[condition.field];
  if (!field) return false;
  const rawActual = field.get(ctx);
  if (rawActual === null || rawActual === undefined || (typeof rawActual === 'number' && Number.isNaN(rawActual))) return false;
  const actual = conditionValue(field, rawActual);
  if (actual === null || (typeof actual === 'number' && Number.isNaN(actual))) return false;

  const v1 = conditionValue(field, condition.value);

  switch (condition.op) {
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte':
    case 'eq':
    case 'neq':
      return compareValues(actual, v1, condition.op);
    case 'between':
    case 'notBetween': {
      const v2 = condition.value2 !== null ? conditionValue(field, condition.value2) : null;
      if (v1 === null || v2 === null) return false;
      // Time windows may wrap midnight (22:00-06:00).
      const inside = field.kind === 'time' && typeof actual === 'number' && typeof v1 === 'number' && typeof v2 === 'number' && v1 > v2
        ? actual >= v1 || actual <= v2
        : compareValues(actual, v1, 'gte') && compareValues(actual, v2, 'lte');
      return condition.op === 'between' ? inside : !inside;
    }
    case 'in':
    case 'notIn': {
      const values = (condition.values ?? [])
        .map((v) => conditionValue(field, v))
        .filter((v): v is number | string => v !== null);
      const inside = values.includes(actual);
      return condition.op === 'in' ? inside : !inside;
    }
    default:
      return false;
  }
}

/** All conditions must hold (AND semantics). */
export function ruleMatches(rule: StrategyRule, ctx: RuleContext): boolean {
  if (!rule.enabled || rule.validation?.valid === false) return false;
  return rule.conditions.every((c) => evaluateCondition(c, ctx));
}

export function endConditionsMatch(rule: StrategyRule, ctx: RuleContext): boolean {
  const conditions = rule.endConditions ?? [];
  if (!conditions.length) return false;
  const results = conditions.map((condition) => evaluateCondition(condition, ctx));
  return (rule.endConditionMode ?? 'any') === 'all' ? results.every(Boolean) : results.some(Boolean);
}

/**
 * Find the rules that fire this interval, in priority order (lower number
 * first, name as tie-break for determinism).
 *
 * With combineCompatible: the first match plus any later matches whose
 * actions don't conflict with an already-selected action (e.g. disableExport
 * can combine with chargeFromGridToSoc, but two charge actions cannot).
 */
export function selectRules(
  rules: StrategyRule[],
  ctx: RuleContext,
  combineCompatible: boolean,
): StrategyRule[] {
  const ordered = [...rules].sort(
    (a, b) => a.priority - b.priority || a.name.localeCompare(b.name),
  );
  const selected: StrategyRule[] = [];
  for (const rule of ordered) {
    if (!ruleMatches(rule, ctx)) continue;
    if (selected.length === 0) {
      selected.push(rule);
      if (!combineCompatible) break;
      continue;
    }
    if (selected.every((s) => actionsCompatible(s.action.type, rule.action.type))) {
      selected.push(rule);
    }
  }
  return selected;
}

const ACTION_GROUP: Record<RuleActionType, 'charge' | 'export' | 'hold' | 'ev' | 'none'> = {
  import: 'charge',
  export: 'export',
  general: 'none',
  offGrid: 'hold',
  chargeEv: 'ev',
  pauseEvCharging: 'ev',
  chargeEvAtPower: 'ev',
  chargeEvFromSolarSurplus: 'ev',
  chargeEvToSoc: 'ev',
};

/** Two actions can combine when they touch independent aspects of the battery. */
export function actionsCompatible(a: RuleActionType, b: RuleActionType): boolean {
  const ga = ACTION_GROUP[a];
  const gb = ACTION_GROUP[b];
  if (ga === 'none' || gb === 'none') return true;
  if (ga === gb) return false;
  // The four inverter states (charge/export/hold) are mutually exclusive site modes.
  if (ga !== 'ev' && gb !== 'ev') return false;
  return true;
}

// ---------------------------------------------------------------------------
// Plain-English summaries (shown in the rule builder UI)
// ---------------------------------------------------------------------------

const OP_LABELS: Record<ConditionOperator, string> = {
  lt: 'is below',
  lte: 'is at most',
  gt: 'is above',
  gte: 'is at least',
  eq: 'equals',
  neq: 'is not',
  between: 'is between',
  notBetween: 'is not between',
  in: 'is one of',
  notIn: 'is not one of',
};

export const ACTION_LABELS: Record<RuleActionType, string> = {
  import: 'import from grid (charge battery)',
  export: 'export to grid (discharge battery)',
  general: 'general usage (standard self-consumption)',
  offGrid: 'off grid / solar curtailment',
  chargeEv: 'charge EV at maximum permitted power',
  pauseEvCharging: 'pause EV charging',
  chargeEvAtPower: 'charge EV at a specified power',
  chargeEvFromSolarSurplus: 'charge EV from predicted solar surplus only',
  chargeEvToSoc: 'charge EV to a target SOC',
};

export function describeCondition(condition: RuleCondition): string {
  if (condition.field === 'priceRanking' && condition.ranking) { const r=condition.ranking; return `${r.priceType === 'import' ? 'Import' : 'Export'} price is ${r.status === 'out' ? 'not in' : 'in'} the ${r.direction} ${r.count} half-hour slots between ${r.startTime} and ${r.endTime}`; }
  if (condition.field === 'highestPredictedPrices' && condition.highestPredictedPrices) { const h=condition.highestPredictedPrices; return `Highest ${h.count} predicted ${h.priceType} prices between ${h.startTime} and ${h.endTime} are all above $${h.price}/kWh`; }
  const field = FIELD_ACCESSORS[condition.field];
  const label = field?.label ?? condition.field;
  const unit = field?.unit ? ` ${field.unit}` : '';
  const op = OP_LABELS[condition.op] ?? condition.op;
  if (condition.op === 'between' || condition.op === 'notBetween') {
    return `${label} ${op} ${condition.value}${unit} and ${condition.value2}${unit}`;
  }
  if (condition.op === 'in' || condition.op === 'notIn') {
    return `${label} ${op} [${(condition.values ?? []).join(', ')}]`;
  }
  return `${label} ${op} ${condition.value}${unit}`;
}

export function describeAction(action: RuleAction): string {
  switch (action.type) {
    case 'chargeEvToSoc': return `charge EV until ${action.targetSocPercent ?? '?'}% SOC`;
    case 'chargeEvAtPower': return `charge EV at ${action.powerKw ?? '?'} kW`;
    default:
      return ACTION_LABELS[action.type];
  }
}

export function describeRule(rule: StrategyRule): string {
  const conditions =
    rule.conditions.length > 0
      ? rule.conditions.map(describeCondition).join(' AND ')
      : 'always';
  const ends = rule.endConditions?.length ? ` until ${rule.endConditions.map(describeCondition).join((rule.endConditionMode ?? 'any') === 'all' ? ' AND ' : ' OR ')}` : '';
  const duration = rule.maximumDurationMinutes ? ` (maximum ${rule.maximumDurationMinutes} minutes)` : '';
  return `When ${conditions}, then ${describeAction(rule.action)}${ends}${duration}.`;
}
