import type { IntervalRow, RuleCondition } from '../domain/schema';
import ConditionEditor from './ConditionEditor';

/** Backwards-compatible wrapper for callers that still import this component. */
export default function EndConditionEditor({ condition, join, rows, onChange, onRemove }: { condition: RuleCondition; join: string | null; rows: IntervalRow[]; onChange(condition: RuleCondition): void; onRemove(): void }) {
  return <ConditionEditor condition={condition} join={join} rows={rows} endCondition onChange={onChange} onRemove={onRemove} />;
}
