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
}

interface FieldInfo {
  label: string;
  unit: string;
  /** 'number' compares numerically; 'time' compares "HH:mm" strings. */
  kind: 'number' | 'time';
  get(ctx: RuleContext): number | null;
}

export const FIELD_ACCESSORS: Record<ConditionField, FieldInfo> = {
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
  importPriceRankDay: {
    label: 'import price rank (day)',
    unit: '',
    kind: 'number',
    get: (c) => c.derived.importPriceRankDay,
  },
  exportPriceRankDay: {
    label: 'export price rank (day)',
    unit: '',
    kind: 'number',
    get: (c) => c.derived.exportPriceRankDay,
  },
  importPriceRankRemainingDay: {
    label: 'import price rank (remaining day)',
    unit: '',
    kind: 'number',
    get: (c) => c.derived.importPriceRankRemainingDay,
  },
  exportPriceRankRemainingDay: {
    label: 'export price rank (remaining day)',
    unit: '',
    kind: 'number',
    get: (c) => c.derived.exportPriceRankRemainingDay,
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
  gridImportKwh: {
    label: 'grid import this interval',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.row.gridImportKwh,
  },
  gridExportKwh: {
    label: 'grid export this interval',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.row.gridExportKwh,
  },
  predictedHeatingCoolingKwh: {
    label: 'predicted heating/cooling',
    unit: 'kWh',
    kind: 'number',
    get: (c) => c.row.predictedHeatingCoolingKwh,
  },
};

/** Normalise a condition value: "HH:mm" for time fields, number otherwise. */
function conditionValue(field: FieldInfo, raw: number | string): number | null {
  if (field.kind === 'time') {
    return typeof raw === 'string' ? parseTimeOfDay(raw) : raw;
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Evaluate one condition. A condition whose field value is unavailable
 * (null) never matches — rules must not fire on missing data.
 */
export function evaluateCondition(condition: RuleCondition, ctx: RuleContext): boolean {
  const field = FIELD_ACCESSORS[condition.field];
  if (!field) return false;
  const actual = field.get(ctx);
  if (actual === null || actual === undefined || Number.isNaN(actual)) return false;

  const v1 = conditionValue(field, condition.value);

  switch (condition.op) {
    case 'lt':
      return v1 !== null && actual < v1;
    case 'lte':
      return v1 !== null && actual <= v1;
    case 'gt':
      return v1 !== null && actual > v1;
    case 'gte':
      return v1 !== null && actual >= v1;
    case 'eq':
      return v1 !== null && actual === v1;
    case 'neq':
      return v1 !== null && actual !== v1;
    case 'between':
    case 'notBetween': {
      const v2 = condition.value2 !== null ? conditionValue(field, condition.value2) : null;
      if (v1 === null || v2 === null) return false;
      // Time windows may wrap midnight (22:00-06:00).
      const inside =
        field.kind === 'time' && v1 > v2
          ? actual >= v1 || actual <= v2
          : actual >= Math.min(v1, v2) && actual <= Math.max(v1, v2);
      return condition.op === 'between' ? inside : !inside;
    }
    case 'in':
    case 'notIn': {
      const values = (condition.values ?? [])
        .map((v) => conditionValue(field, v))
        .filter((v): v is number => v !== null);
      const inside = values.includes(actual);
      return condition.op === 'in' ? inside : !inside;
    }
    default:
      return false;
  }
}

/** All conditions must hold (AND semantics). */
export function ruleMatches(rule: StrategyRule, ctx: RuleContext): boolean {
  if (!rule.enabled) return false;
  return rule.conditions.every((c) => evaluateCondition(c, ctx));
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

const ACTION_GROUP: Record<RuleActionType, 'charge' | 'export' | 'hold' | 'flagExport' | 'flagCharge' | 'none'> = {
  doNothing: 'none',
  chargeFromGrid: 'charge',
  chargeFromGridToSoc: 'charge',
  chargeFromGridKwh: 'charge',
  exportFromBattery: 'export',
  exportToSoc: 'export',
  exportKwh: 'export',
  reserveBattery: 'hold',
  disableExport: 'flagExport',
  disableCharging: 'flagCharge',
};

/** Two actions can combine when they touch independent aspects of the battery. */
export function actionsCompatible(a: RuleActionType, b: RuleActionType): boolean {
  const ga = ACTION_GROUP[a];
  const gb = ACTION_GROUP[b];
  if (ga === 'none' || gb === 'none') return true;
  if (ga === gb) return false;
  const pair = new Set([ga, gb]);
  // Conflicting combinations: charging while charging is disabled, exporting
  // while export is disabled or the battery is reserved.
  if (pair.has('charge') && pair.has('flagCharge')) return false;
  if (pair.has('export') && (pair.has('flagExport') || pair.has('hold'))) return false;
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
  doNothing: 'do nothing',
  chargeFromGrid: 'charge from grid for this interval',
  chargeFromGridToSoc: 'charge from grid until battery reaches target SOC',
  chargeFromGridKwh: 'charge a fixed amount from the grid',
  exportFromBattery: 'export from battery for this interval',
  exportToSoc: 'export from battery down to target SOC',
  exportKwh: 'export a fixed amount from the battery',
  reserveBattery: 'hold the battery (no discharge)',
  disableExport: 'disable battery export',
  disableCharging: 'disable battery charging',
};

export function describeCondition(condition: RuleCondition): string {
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
    case 'chargeFromGridToSoc':
      return `charge from grid until ${action.targetSocPercent ?? '?'}% SOC`;
    case 'exportToSoc':
      return `export from battery down to ${action.targetSocPercent ?? '?'}% SOC`;
    case 'chargeFromGridKwh':
      return `charge ${action.kwh ?? '?'} kWh from the grid`;
    case 'exportKwh':
      return `export ${action.kwh ?? '?'} kWh from the battery`;
    default:
      return ACTION_LABELS[action.type];
  }
}

export function describeRule(rule: StrategyRule): string {
  const conditions =
    rule.conditions.length > 0
      ? rule.conditions.map(describeCondition).join(' AND ')
      : 'always';
  return `When ${conditions}, then ${describeAction(rule.action)}.`;
}
