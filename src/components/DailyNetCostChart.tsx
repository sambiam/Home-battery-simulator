/** Line chart of daily net cost for one or more simulations. */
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

export default function DailyNetCostChart({ results }: { results: SimulationResult[] }) {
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
        <XAxis dataKey="date" tick={{ fontSize: 10, fill: CHART_MUTED }} stroke={CHART_AXIS} minTickGap={40} />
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
          contentStyle={{ fontSize: 12 }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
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
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
