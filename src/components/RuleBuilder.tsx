/**
 * Form-based editor for one strategy rule: conditions, a Then action, and
 * optional Until conditions that return the site to standard operation.
 */
import type { RuleActionType, StrategyRule } from '../domain/schema';
import { ACTION_LABELS, describeRule } from '../domain/strategyEngine';
import { newId } from '../domain/units';
import { useAppStore } from '../store/appStore';
import ConditionEditor from './ConditionEditor';

const ACTIONS_NEEDING_SOC: RuleActionType[] = ['chargeEvToSoc'];
const ACTIONS_NEEDING_POWER: RuleActionType[] = ['chargeEvAtPower'];

interface RuleBuilderProps {
  rule: StrategyRule;
  ruleCount: number;
  onPriorityChange(priority: number): void;
  onChange(rule: StrategyRule): void;
  onDelete(): void;
  allowedActions?: RuleActionType[];
}

export default function RuleBuilder({ rule, ruleCount, onPriorityChange, onChange, onDelete, allowedActions }: RuleBuilderProps) {
  const rows = useAppStore((s) => s.activeRows) ?? [];

  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input value={rule.name} onChange={(e) => onChange({ ...rule, name: e.target.value })} className="w-56 rounded border border-stone-300 px-2 py-1 text-sm font-medium" />
        <label className="flex items-center gap-1 text-xs text-stone-600">
          Priority
          <select value={rule.priority} onChange={(e) => onPriorityChange(Number(e.target.value))} className="rounded border border-stone-300 px-2 py-1">
            {Array.from({ length: ruleCount }, (_, i) => i + 1).map((priority) => <option key={priority} value={priority}>{priority}{priority === 1 ? ' — Highest priority' : priority === ruleCount ? ' — Lowest priority' : ''}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1 text-xs text-stone-600">
          <input type="checkbox" checked={rule.enabled} onChange={(e) => onChange({ ...rule, enabled: e.target.checked })} />
          Enabled
        </label>
        <button onClick={onDelete} className="ml-auto text-xs text-red-600 hover:underline">Delete rule</button>
      </div>

      <div className="mb-2 space-y-2 text-xs">
        {rule.conditions.map((condition, index) => (
          <ConditionEditor
            key={condition.id}
            condition={condition}
            join={index === 0 ? 'When' : 'AND'}
            rows={rows}
            onChange={(updated) => onChange({ ...rule, conditions: rule.conditions.map((item, i) => i === index ? updated : item) })}
            onRemove={() => onChange({ ...rule, conditions: rule.conditions.filter((_, i) => i !== index) })}
          />
        ))}
        <button
          onClick={() => onChange({ ...rule, conditions: [...rule.conditions, { id: newId('c'), field: 'batterySocPercent', op: 'lt', value: 90, value2: null, values: null }] })}
          className="rounded bg-stone-200 px-2 py-1 text-xs hover:bg-stone-300"
        >
          + Add condition
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-stone-400">Then</span>
        <select
          value={rule.action.type}
          onChange={(e) => onChange({ ...rule, action: { ...rule.action, type: e.target.value as RuleActionType } })}
          className="rounded border border-stone-300 px-2 py-1"
        >
          {(allowedActions ?? Object.keys(ACTION_LABELS) as RuleActionType[]).map((action) => <option key={action} value={action}>{ACTION_LABELS[action]}</option>)}
        </select>
        {ACTIONS_NEEDING_SOC.includes(rule.action.type) && (
          <label className="flex items-center gap-1">
            target SOC %
            <input type="number" min="0" max="100" value={rule.action.targetSocPercent ?? ''} onChange={(e) => onChange({ ...rule, action: { ...rule.action, targetSocPercent: Number(e.target.value) } })} className="w-20 rounded border border-stone-300 px-2 py-1" />
          </label>
        )}
        {ACTIONS_NEEDING_POWER.includes(rule.action.type) && (
          <label className="flex items-center gap-1">
            Power (kW)
            <input type="number" min="0" step="0.1" value={rule.action.powerKw ?? ''} onChange={(e) => onChange({ ...rule, action: { ...rule.action, powerKw: Number(e.target.value) } })} className="w-20 rounded border border-stone-300 px-2 py-1" />
          </label>
        )}
      </div>

      <div className="mt-2 border-t border-stone-200 pt-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-stone-400">until</span>
          {(rule.endConditions ?? []).map((condition, index) => (
            <ConditionEditor
              key={condition.id}
              condition={condition}
              join={index > 0 ? (rule.endConditionMode ?? 'any').toUpperCase() : null}
              rows={rows}
              endCondition
              onChange={(updated) => onChange({ ...rule, endConditions: (rule.endConditions ?? []).map((item, i) => i === index ? updated : item) })}
              onRemove={() => onChange({ ...rule, endConditions: (rule.endConditions ?? []).filter((_, i) => i !== index) })}
            />
          ))}
          <button onClick={() => onChange({ ...rule, endConditions: [...(rule.endConditions ?? []), { id: newId('end'), field: 'batterySocPercent', op: 'gte', value: 90, value2: null, values: null }] })} className="rounded bg-stone-200 px-2 py-1 hover:bg-stone-300">
            + Add until condition
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {(rule.endConditions?.length ?? 0) > 1 && <label>End when <select value={rule.endConditionMode ?? 'any'} onChange={(e) => onChange({ ...rule, endConditionMode: e.target.value as 'any' | 'all' })} className="rounded border border-stone-300 px-2 py-1"><option value="any">ANY condition matches</option><option value="all">ALL conditions match</option></select></label>}
          <label>Maximum duration <input type="number" min="1" step="1" value={rule.maximumDurationMinutes ?? ''} onChange={(e) => onChange({ ...rule, maximumDurationMinutes: e.target.value ? Number(e.target.value) : null })} className="w-20 rounded border border-stone-300 px-2 py-1" /> minutes</label>
        </div>
        {!rule.endConditions?.length && <p className="mt-1 text-stone-500">Without an until condition, the action remains active only while its start conditions match.</p>}
      </div>

      <p className="mt-3 rounded bg-white px-3 py-2 text-xs italic text-stone-600">{describeRule(rule)}</p>
    </div>
  );
}
