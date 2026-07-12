import type { ConditionField, ConditionOperator, IntervalRow, RuleCondition } from '../domain/schema';
import { conditionAvailability } from '../domain/conditionRegistry';
import { FIELD_ACCESSORS } from '../domain/strategyEngine';
import { validatePriceRanking, validateHighestPredictedPrices } from '../domain/priceRanking';

export const CONDITION_OPERATORS: { value: ConditionOperator; label: string }[] = [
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

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface ConditionEditorProps {
  condition: RuleCondition;
  join: string | null;
  rows: IntervalRow[];
  onChange(condition: RuleCondition): void;
  onRemove(): void;
  /** End-condition price rankings default to ending when the ranking no longer matches. */
  endCondition?: boolean;
}

function isTemporal(field: ConditionField): boolean {
  return FIELD_ACCESSORS[field].kind === 'time' || FIELD_ACCESSORS[field].kind === 'date';
}

function inputType(field: ConditionField): 'number' | 'time' | 'date' {
  const kind = FIELD_ACCESSORS[field].kind;
  return kind === 'time' || kind === 'date' ? kind : 'number';
}

function parseValue(field: ConditionField, raw: string): number | string {
  return isTemporal(field) ? raw : Number(raw);
}

function defaultCondition(field: ConditionField, endCondition: boolean): Partial<RuleCondition> {
  if (field === 'priceRanking') {
    return {
      op: 'eq',
      value: 1,
      value2: null,
      values: null,
      ranking: {
        priceType: 'import',
        direction: 'bottom',
        count: 1,
        startTime: '00:00',
        endTime: '23:30',
        ...(endCondition ? { status: 'out' as const } : {}),
      },
    };
  }
  if (field === 'highestPredictedPrices') {
    return {
      op: 'eq',
      value: 1,
      value2: null,
      values: null,
      highestPredictedPrices: { priceType: 'export', count: 1, startTime: '00:00', endTime: '23:30', price: 0 },
    };
  }
  if (field === 'timeOfDay') return { op: 'gte', value: '00:00', value2: null, values: null };
  if (field === 'date') return { op: 'eq', value: new Date().toISOString().slice(0, 10), value2: null, values: null };
  if (field === 'dayOfWeek' || field === 'month') return { op: 'in', value: 1, value2: null, values: [1] };
  if (field === 'evPluggedIn') return { op: 'eq', value: 1, value2: null, values: null };
  return { op: 'gte', value: 0, value2: null, values: null };
}

export default function ConditionEditor({ condition: c, join, rows, onChange, onRemove, endCondition = false }: ConditionEditorProps) {
  const field = FIELD_ACCESSORS[c.field];
  const rank = c.ranking ?? {
    priceType: 'import' as const,
    direction: 'bottom' as const,
    count: 1,
    startTime: '00:00',
    endTime: '23:30',
    ...(endCondition ? { status: 'out' as const } : {}),
  };
  const rankStatus = rank.status ?? (endCondition ? 'out' : 'in');
  const patch = (next: Partial<RuleCondition>) => onChange({ ...c, ...next });
  const patchRanking = (next: Partial<NonNullable<RuleCondition['ranking']>>) => patch({ ranking: { ...rank, ...(endCondition ? { status: rankStatus } : {}), ...next } });
  const highest = c.highestPredictedPrices ?? { priceType: 'export' as const, count: 1, startTime: '00:00', endTime: '23:30', price: 0 };
  const patchHighest = (next: Partial<NonNullable<RuleCondition['highestPredictedPrices']>>) => patch({ highestPredictedPrices: { ...highest, ...next } });
  const temporal = isTemporal(c.field);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {join && <span className="text-stone-400">{join}</span>}
      <select
        value={c.field}
        onChange={(e) => {
          const nextField = e.target.value as ConditionField;
          onChange({ ...c, field: nextField, ...defaultCondition(nextField, endCondition) });
        }}
        className="rounded border border-stone-300 px-2 py-1"
      >
        {(Object.keys(FIELD_ACCESSORS) as ConditionField[])
          .filter((option) => conditionAvailability(option, rows).state !== 'insufficient_data')
          .map((option) => (
            <option key={option} value={option}>
              {FIELD_ACCESSORS[option].label}
            </option>
          ))}
      </select>

      {c.field === 'priceRanking' ? (
        <>
          <select value={rank.priceType} onChange={(e) => patchRanking({ priceType: e.target.value as 'import' | 'export' })} className="rounded border border-stone-300 px-2 py-1">
            <option value="import">Import price</option>
            <option value="export">Export price</option>
          </select>
          <select value={rankStatus} onChange={(e) => patchRanking({ status: e.target.value as 'in' | 'out' })} className="rounded border border-stone-300 px-2 py-1">
            <option value="in">is in</option>
            <option value="out">is not in</option>
          </select>
          <select value={rank.direction} onChange={(e) => patchRanking({ direction: e.target.value as 'top' | 'bottom' })} className="rounded border border-stone-300 px-2 py-1">
            <option value="top">top</option>
            <option value="bottom">bottom</option>
          </select>
          <select value={rank.count} onChange={(e) => patchRanking({ count: Number(e.target.value) })} className="rounded border border-stone-300 px-2 py-1">
            {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <span>half-hour slots between</span>
          <input type="time" value={rank.startTime} onChange={(e) => patchRanking({ startTime: e.target.value })} className="rounded border border-stone-300 px-2 py-1" />
          <span>and</span>
          <input type="time" value={rank.endTime} onChange={(e) => patchRanking({ endTime: e.target.value })} className="rounded border border-stone-300 px-2 py-1" />
          {!validatePriceRanking(c).valid && <span className="w-full text-red-600">{validatePriceRanking(c).error}</span>}
        </>
      ) : c.field === 'highestPredictedPrices' ? (
        <>
          <span>Highest</span>
          <select value={highest.count} onChange={(e) => patchHighest({ count: Number(e.target.value) })} className="rounded border border-stone-300 px-2 py-1">
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <span>predicted</span>
          <select value={highest.priceType} onChange={(e) => patchHighest({ priceType: e.target.value as 'import' | 'export' })} className="rounded border border-stone-300 px-2 py-1">
            <option value="import">import</option>
            <option value="export">export</option>
          </select>
          <span>prices between</span>
          <input type="time" value={highest.startTime} onChange={(e) => patchHighest({ startTime: e.target.value })} className="rounded border border-stone-300 px-2 py-1" />
          <span>and</span>
          <input type="time" value={highest.endTime} onChange={(e) => patchHighest({ endTime: e.target.value })} className="rounded border border-stone-300 px-2 py-1" />
          <span>are all above</span>
          <input type="number" step="any" value={highest.price} onChange={(e) => patchHighest({ price: Number(e.target.value) })} className="w-24 rounded border border-stone-300 px-2 py-1" />
          <span>$/kWh</span>
          {!validateHighestPredictedPrices(highest).valid && <span className="w-full text-red-600">{validateHighestPredictedPrices(highest).error}</span>}
        </>
      ) : c.field === 'evPluggedIn' ? (
        <>
          <span>is</span>
          <select value={Number(c.value)} onChange={(e) => patch({ op: 'eq', value: Number(e.target.value) })} className="rounded border border-stone-300 px-2 py-1">
            <option value={1}>Yes</option>
            <option value={0}>No</option>
          </select>
        </>
      ) : c.field === 'dayOfWeek' || c.field === 'month' ? (
        <>
          <span>is one of</span>
          <span className="flex flex-wrap gap-1">
            {(c.field === 'dayOfWeek' ? WEEKDAYS : MONTHS).map((label, index) => {
              const value = index + 1;
              const checked = (c.values ?? []).includes(value);
              return (
                <label key={label} className="flex items-center gap-0.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => patch({ op: 'in', values: checked ? (c.values ?? []).filter((v) => v !== value) : [...(c.values ?? []), value] })}
                  />
                  {label}
                </label>
              );
            })}
          </span>
        </>
      ) : c.op === 'in' || c.op === 'notIn' ? (
        <>
          <select value={c.op} onChange={(e) => patch({ op: e.target.value as ConditionOperator })} className="rounded border border-stone-300 px-2 py-1">
            {CONDITION_OPERATORS.filter((op) => op.value === 'in' || op.value === 'notIn').map((op) => <option key={op.value} value={op.value}>{op.label}</option>)}
          </select>
          <input
            value={(c.values ?? []).join(',')}
            placeholder="comma-separated values"
            onChange={(e) => patch({ values: e.target.value.split(',').map((value) => value.trim()).filter(Boolean).map((value) => parseValue(c.field, value)) })}
            className="w-44 rounded border border-stone-300 px-2 py-1"
          />
          <span>{field.unit}</span>
        </>
      ) : (
        <>
          <select value={c.op} onChange={(e) => patch({ op: e.target.value as ConditionOperator })} className="rounded border border-stone-300 px-2 py-1">
            {CONDITION_OPERATORS.map((op) => <option key={op.value} value={op.value}>{op.label}</option>)}
          </select>
          <input
            type={inputType(c.field)}
            step="any"
            value={c.value}
            placeholder={temporal ? (FIELD_ACCESSORS[c.field].kind === 'time' ? 'HH:mm' : 'YYYY-MM-DD') : 'value'}
            onChange={(e) => patch({ value: parseValue(c.field, e.target.value) })}
            className="w-28 rounded border border-stone-300 px-2 py-1"
          />
          {(c.op === 'between' || c.op === 'notBetween') && (
            <>
              <span className="text-stone-400">and</span>
              <input type={inputType(c.field)} step="any" value={c.value2 ?? ''} onChange={(e) => patch({ value2: parseValue(c.field, e.target.value) })} className="w-28 rounded border border-stone-300 px-2 py-1" />
            </>
          )}
          <span>{field.unit}</span>
        </>
      )}
      <button onClick={onRemove} className="text-red-500 hover:underline">remove</button>
    </div>
  );
}
