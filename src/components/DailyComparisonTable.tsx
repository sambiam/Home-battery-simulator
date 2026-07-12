/**
 * Day-by-day comparison across simulations with difference from baseline.
 * Days where strategies diverge strongly are highlighted; clicking a row
 * opens the interval inspector for that date.
 */
import type { ComparisonTable } from '../domain/comparison';
import { formatMoney } from '../domain/units';
import { formatDisplayDate, formatDisplayMonth } from '../domain/time';

/** Periods are either "YYYY-MM-DD" (daily) or "YYYY-MM" (monthly) comparison keys. */
function formatPeriod(period: string): string {
  return period.length === 7 ? formatDisplayMonth(period) : formatDisplayDate(period);
}

interface Props {
  table: ComparisonTable;
  /** Threshold ($) above which a day is highlighted as a big divergence. */
  highlightThreshold?: number;
  onSelectPeriod?(period: string): void;
  selectedPeriod?: string | null;
}

export default function DailyComparisonTable({
  table,
  highlightThreshold = 2,
  onSelectPeriod,
  selectedPeriod,
}: Props) {
  if (table.rows.length === 0) {
    return <p className="text-sm text-stone-500">No overlapping data to compare.</p>;
  }
  const baselineIndex = table.simulationIds.indexOf(table.baselineSimulationId);

  return (
    <div className="max-h-96 overflow-auto rounded border border-stone-200">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-stone-100 text-stone-500">
          <tr>
            <th className="px-3 py-2">Period</th>
            {table.labels.map((label, i) => (
              <th key={table.simulationIds[i]} className="px-3 py-2 text-right">
                {label}
                {i === baselineIndex && <span className="ml-1 text-stone-400">(baseline)</span>}
              </th>
            ))}
            <th className="px-3 py-2 text-right">Max Δ</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => {
            const highlighted = row.maxAbsDiff >= highlightThreshold;
            return (
              <tr
                key={row.period}
                onClick={() => onSelectPeriod?.(row.period)}
                className={`border-t border-stone-100 tabular-nums ${
                  onSelectPeriod ? 'cursor-pointer hover:bg-blue-50' : ''
                } ${row.period === selectedPeriod ? 'bg-blue-100' : highlighted ? 'bg-amber-50' : ''}`}
              >
                <td className="px-3 py-1.5">{formatPeriod(row.period)}</td>
                {row.cells.map((cell, i) => (
                  <td key={i} className="px-3 py-1.5 text-right">
                    {cell.netCost === null ? '—' : formatMoney(cell.netCost)}
                    {i !== baselineIndex && cell.diffFromBaseline !== null && (
                      <span
                        className={`ml-1 ${
                          cell.diffFromBaseline < 0 ? 'text-green-700' : 'text-red-600'
                        }`}
                      >
                        ({cell.diffFromBaseline > 0 ? '+' : ''}
                        {cell.diffFromBaseline.toFixed(2)})
                      </span>
                    )}
                  </td>
                ))}
                <td className={`px-3 py-1.5 text-right ${highlighted ? 'font-semibold text-amber-700' : ''}`}>
                  {row.maxAbsDiff.toFixed(2)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
