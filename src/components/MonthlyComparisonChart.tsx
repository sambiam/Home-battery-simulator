/**
 * Grouped bar chart of monthly net cost per simulation. Colors follow the
 * simulation (entity), assigned in fixed slot order; a legend is always
 * present for 2+ series and every chart is paired with a table view.
 */
import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SimulationResult } from '../domain/schema';
import { CHART_AXIS, CHART_GRID, CHART_MUTED, seriesColor } from './chartPalette';
import { formatDisplayMonth } from '../domain/time';

interface Props {
  results: SimulationResult[];
}

export default function MonthlyComparisonChart({ results }: Props) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggleSeries = (dataKey: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(dataKey)) next.delete(dataKey);
      else next.add(dataKey);
      return next;
    });

  const shown = results.slice(0, 8); // fixed palette slots; fold the rest away
  const months = [...new Set(shown.flatMap((r) => r.monthly.map((m) => m.month)))].sort();
  const data = months.map((month) => {
    const row: Record<string, string | number | null> = { month };
    shown.forEach((r, i) => {
      row[`s${i}`] = r.monthly.find((m) => m.month === month)?.netCost ?? null;
    });
    return row;
  });

  if (shown.length === 0 || months.length === 0) {
    return <p className="text-sm text-stone-500">Run a simulation to see monthly costs.</p>;
  }

  return (
    <ResponsiveContainer width="100%" height={320}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 8 }} barGap={2}>
        <CartesianGrid stroke={CHART_GRID} vertical={false} />
        <XAxis
          dataKey="month"
          tickFormatter={formatDisplayMonth}
          tick={{ fontSize: 11, fill: CHART_MUTED }}
          stroke={CHART_AXIS}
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
          labelFormatter={(label) => formatDisplayMonth(String(label))}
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
            type: 'rect',
            inactive: hidden.has(`s${i}`),
          }))}
        />
        {shown.map((r, i) => (
          <Bar
            key={r.simulationId}
            dataKey={`s${i}`}
            name={r.strategySnapshot.name}
            fill={seriesColor(i)}
            radius={[4, 4, 0, 0]}
            maxBarSize={36}
            isAnimationActive={false}
            hide={hidden.has(`s${i}`)}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
