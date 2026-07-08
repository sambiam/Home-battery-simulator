/**
 * Form-based editor for one strategy rule: conditions (field/operator/value)
 * plus an action, with a live plain-English summary. Field and action option
 * lists come straight from the domain registries, so new fields/actions
 * appear here automatically.
 */
import type {
  ConditionField,
  ConditionOperator,
  RuleActionType,
  RuleCondition,
  StrategyRule,
} from '../domain/schema';
import { ACTION_LABELS, FIELD_ACCESSORS, describeRule } from '../domain/strategyEngine';
import { newId } from '../domain/units';

const OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: 'lt', label: '<' },
  { value: 'lte', label: '<=' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '>=' },
  { value: 'eq', label: '=' },
  { value: 'neq', label: '!=' },
  { value: 'between', label: 'between' },
  { value: 'notBetween', label: 'not between' },
  { value: 'in', label: 'is one of' },
  { value: 'notIn', label: 'is not one of' },
];

const ACTIONS_NEEDING_SOC: RuleActionType[] = ['chargeFromGridToSoc', 'exportToSoc'];
const ACTIONS_NEEDING_KWH: RuleActionType[] = ['chargeFromGridKwh', 'exportKwh'];

interface RuleBuilderProps {
  rule: StrategyRule;
  onChange(rule: StrategyRule): void;
  onDelete(): void;
}

export default function RuleBuilder({ rule, onChange, onDelete }: RuleBuilderProps) {
  const patchCondition = (i: number, patch: Partial<RuleCondition>) =>
    onChange({
      ...rule,
      conditions: rule.conditions.map((c, j) => (i === j ? { ...c, ...patch } : c)),
    });

  const isTime = (field: ConditionField) => FIELD_ACCESSORS[field].kind === 'time';

  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          value={rule.name}
          onChange={(e) => onChange({ ...rule, name: e.target.value })}
          className="w-56 rounded border border-stone-300 px-2 py-1 text-sm font-medium"
        />
        <label className="flex items-center gap-1 text-xs text-stone-600">
          Priority
          <input
            type="number"
            value={rule.priority}
            onChange={(e) => onChange({ ...rule, priority: Number(e.target.value) })}
            className="w-16 rounded border border-stone-300 px-2 py-1"
            title="Lower number = evaluated first"
          />
        </label>
        <label className="flex items-center gap-1 text-xs text-stone-600">
          <input
            type="checkbox"
            checked={rule.enabled}
            onChange={(e) => onChange({ ...rule, enabled: e.target.checked })}
          />
          Enabled
        </label>
        <button onClick={onDelete} className="ml-auto text-xs text-red-600 hover:underline">
          Delete rule
        </button>
      </div>

      <div className="mb-2 space-y-2">
        {rule.conditions.map((c, i) => (
          <div key={c.id} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-stone-400">{i === 0 ? 'When' : 'AND'}</span>
            <select
              value={c.field}
              onChange={(e) => patchCondition(i, { field: e.target.value as ConditionField })}
              className="rounded border border-stone-300 px-2 py-1"
            >
              {(Object.keys(FIELD_ACCESSORS) as ConditionField[]).map((f) => (
                <option key={f} value={f}>
                  {FIELD_ACCESSORS[f].label}
                </option>
              ))}
            </select>
            <select
              value={c.op}
              onChange={(e) => patchCondition(i, { op: e.target.value as ConditionOperator })}
              className="rounded border border-stone-300 px-2 py-1"
            >
              {OPERATORS.map((op) => (
                <option key={op.value} value={op.value}>
                  {op.label}
                </option>
              ))}
            </select>
            {c.op === 'in' || c.op === 'notIn' ? (
              <input
                value={(c.values ?? []).join(',')}
                placeholder="comma-separated values"
                onChange={(e) =>
                  patchCondition(i, {
                    values: e.target.value
                      .split(',')
                      .map((v) => v.trim())
                      .filter((v) => v !== '')
                      .map((v) => (isTime(c.field) ? v : Number(v))),
                  })
                }
                className="w-44 rounded border border-stone-300 px-2 py-1"
              />
            ) : (
              <>
                <input
                  type={isTime(c.field) ? 'text' : 'number'}
                  step="any"
                  value={c.value}
                  placeholder={isTime(c.field) ? 'HH:mm' : 'value'}
                  onChange={(e) =>
                    patchCondition(i, {
                      value: isTime(c.field) ? e.target.value : Number(e.target.value),
                    })
                  }
                  className="w-24 rounded border border-stone-300 px-2 py-1"
                />
                {(c.op === 'between' || c.op === 'notBetween') && (
                  <>
                    <span className="text-stone-400">and</span>
                    <input
                      type={isTime(c.field) ? 'text' : 'number'}
                      step="any"
                      value={c.value2 ?? ''}
                      onChange={(e) =>
                        patchCondition(i, {
                          value2: isTime(c.field) ? e.target.value : Number(e.target.value),
                        })
                      }
                      className="w-24 rounded border border-stone-300 px-2 py-1"
                    />
                  </>
                )}
              </>
            )}
            <span className="text-stone-400">{FIELD_ACCESSORS[c.field].unit}</span>
            <button
              onClick={() =>
                onChange({ ...rule, conditions: rule.conditions.filter((_, j) => j !== i) })
              }
              className="text-red-500 hover:underline"
            >
              remove
            </button>
          </div>
        ))}
        <button
          onClick={() =>
            onChange({
              ...rule,
              conditions: [
                ...rule.conditions,
                {
                  id: newId('c'),
                  field: 'batterySocPercent',
                  op: 'lt',
                  value: 90,
                  value2: null,
                  values: null,
                },
              ],
            })
          }
          className="rounded bg-stone-200 px-2 py-1 text-xs hover:bg-stone-300"
        >
          + Add condition
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-stone-400">Then</span>
        <select
          value={rule.action.type}
          onChange={(e) =>
            onChange({
              ...rule,
              action: { ...rule.action, type: e.target.value as RuleActionType },
            })
          }
          className="rounded border border-stone-300 px-2 py-1"
        >
          {(Object.keys(ACTION_LABELS) as RuleActionType[]).map((a) => (
            <option key={a} value={a}>
              {ACTION_LABELS[a]}
            </option>
          ))}
        </select>
        {ACTIONS_NEEDING_SOC.includes(rule.action.type) && (
          <label className="flex items-center gap-1">
            target SOC %
            <input
              type="number"
              value={rule.action.targetSocPercent ?? ''}
              onChange={(e) =>
                onChange({
                  ...rule,
                  action: { ...rule.action, targetSocPercent: Number(e.target.value) },
                })
              }
              className="w-20 rounded border border-stone-300 px-2 py-1"
            />
          </label>
        )}
        {ACTIONS_NEEDING_KWH.includes(rule.action.type) && (
          <label className="flex items-center gap-1">
            kWh
            <input
              type="number"
              step="0.5"
              value={rule.action.kwh ?? ''}
              onChange={(e) =>
                onChange({ ...rule, action: { ...rule.action, kwh: Number(e.target.value) } })
              }
              className="w-20 rounded border border-stone-300 px-2 py-1"
            />
          </label>
        )}
      </div>

      <p className="mt-3 rounded bg-white px-3 py-2 text-xs italic text-stone-600">
        {describeRule(rule)}
      </p>
    </div>
  );
}
