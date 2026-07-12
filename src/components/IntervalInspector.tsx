/**
 * Half-hour drill-down for one local day across two simulations: prices,
 * battery SOC, forecasts, which rule fired, and the cost difference.
 * Rows where the two strategies took different actions are marked.
 */
import type { SimulatedInterval } from '../domain/schema';
import { formatDisplayDate } from '../domain/time';

interface Props {
  date: string;
  labelA: string;
  labelB: string;
  intervalsA: SimulatedInterval[];
  intervalsB: SimulatedInterval[];
}

export default function IntervalInspector({ date, labelA, labelB, intervalsA, intervalsB }: Props) {
  const dayA = intervalsA.filter((iv) => iv.date === date);
  const bByEpoch = new Map(intervalsB.filter((iv) => iv.date === date).map((iv) => [iv.epochMs, iv]));

  if (dayA.length === 0) return <p className="text-sm text-stone-500">No intervals for {formatDisplayDate(date)}.</p>;

  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold">
        Interval inspector — {formatDisplayDate(date)} ({labelA} vs {labelB})
      </h4>
      <div className="max-h-[28rem] overflow-auto rounded border border-stone-200">
        <table className="w-full text-left text-[11px]">
          <thead className="sticky top-0 bg-stone-100 text-stone-500">
            <tr>
              <th className="px-2 py-2">Time</th>
              <th className="px-2 py-2 text-right">Import $/kWh</th>
              <th className="px-2 py-2 text-right">Export $/kWh</th>
              <th className="px-2 py-2 text-right">Solar left kWh</th>
              <th className="px-2 py-2 text-right">SOC A %</th>
              <th className="px-2 py-2 text-right">SOC B %</th>
              <th className="px-2 py-2">Action A / rule</th>
              <th className="px-2 py-2">Action B / rule</th>
              <th className="px-2 py-2 text-right">Net A</th>
              <th className="px-2 py-2 text-right">Net B</th>
              <th className="px-2 py-2 text-right">Δ (A−B)</th>
            </tr>
          </thead>
          <tbody>
            {dayA.map((a) => {
              const b = bByEpoch.get(a.epochMs);
              const differs = b && (a.actionType !== b.actionType || a.triggeredRuleId !== b.triggeredRuleId);
              const costDiff = b ? a.netCost - b.netCost : null;
              return (
                <tr
                  key={a.epochMs}
                  className={`border-t border-stone-100 tabular-nums ${differs ? 'bg-amber-50' : ''}`}
                >
                  <td className="px-2 py-1">{a.timestamp.slice(11, 16)}</td>
                  <td className="px-2 py-1 text-right">{a.importPricePerKwh.toFixed(4)}</td>
                  <td className="px-2 py-1 text-right">{a.exportPricePerKwh.toFixed(4)}</td>
                  <td className="px-2 py-1 text-right">{a.derived.remainingSolarTodayKwh.toFixed(1)}</td>
                  <td className="px-2 py-1 text-right">{a.batterySocStartPercent.toFixed(0)}</td>
                  <td className="px-2 py-1 text-right">{b?.batterySocStartPercent.toFixed(0) ?? '—'}</td>
                  <td className="px-2 py-1">
                    {a.actionType}
                    {a.triggeredRuleName && <span className="text-stone-400"> · {a.triggeredRuleName}</span>}
                  </td>
                  <td className="px-2 py-1">
                    {b ? (
                      <>
                        {b.actionType}
                        {b.triggeredRuleName && (
                          <span className="text-stone-400"> · {b.triggeredRuleName}</span>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-2 py-1 text-right">${a.netCost.toFixed(3)}</td>
                  <td className="px-2 py-1 text-right">{b ? `$${b.netCost.toFixed(3)}` : '—'}</td>
                  <td
                    className={`px-2 py-1 text-right ${
                      costDiff === null ? '' : costDiff < -0.001 ? 'text-green-700' : costDiff > 0.001 ? 'text-red-600' : ''
                    }`}
                  >
                    {costDiff === null ? '—' : costDiff.toFixed(3)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-stone-400">
        Highlighted rows: the two strategies took different actions or fired different rules.
      </p>
    </div>
  );
}
