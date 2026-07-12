/** Line chart of daily net cost for one or more simulations. */
import { useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SimulationResult } from '../domain/schema';
import { CHART_AXIS, CHART_GRID, CHART_MUTED, seriesColor } from './chartPalette';
import { formatDisplayDate } from '../domain/time';

export default function DailyNetCostChart({ results }: { results: SimulationResult[] }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggleSeries = (dataKey: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(dataKey)) next.delete(dataKey);
      else next.add(dataKey);
      return next;
    });

  const shown = results.slice(0, 8);
  const dates = [...new Set(shown.flatMap((r) => r.daily.map((d) => d.date)))].sort();
  const data = dates.map((date) => {
    const row: Record<string, string | number | null> = { date };
    shown.forEach((r, i) => {
      row[`s${i}`] = r.daily.find((d) => d.date === date)?.netCost ?? null;
    });
    return row;
  });

  if (shown.length === 0 || dates.length === 0) return null;

  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
        <CartesianGrid stroke={CHART_GRID} vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={(v: string) => formatDisplayDate(v)}
          tick={{ fontSize: 10, fill: CHART_MUTED }}
          stroke={CHART_AXIS}
          minTickGap={40}
        />
        <YAxis
          tick={{ fontSize: 11, fill: CHART_MUTED }}
          stroke={CHART_AXIS}
          tickFormatter={(v: number) => `$${v}`}
          domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]}
        />
        <ReferenceLine y={0} stroke={CHART_AXIS} />
        <Tooltip
          formatter={(value, name) => [
            value === null || value === undefined ? '—' : `$${Number(value).toFixed(2)}`,
            String(name),
          ]}
          labelFormatter={(label) => formatDisplayDate(String(label))}
          contentStyle={{ fontSize: 12 }}
        />
        <Legend
          wrapperStyle={{ fontSize: 12, cursor: 'pointer' }}
          inactiveColor={CHART_MUTED}
          onClick={(entry) => toggleSeries(String(entry.dataKey))}
          payload={shown.map((r, i) => ({
            value: r.strategySnapshot.name,
            dataKey: `s${i}`,
            color: seriesColor(i),
            type: 'line',
            inactive: hidden.has(`s${i}`),
          }))}
        />
        {shown.map((r, i) => (
          <Line
            key={r.simulationId}
            dataKey={`s${i}`}
            name={r.strategySnapshot.name}
            stroke={seriesColor(i)}
            strokeWidth={2}
            dot={false}
            connectNulls
            isAnimationActive={false}
            hide={hidden.has(`s${i}`)}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
