/**
 * Half-hour drill-down for one simulation run: battery SOC, grid power,
 * solar/house power, prices and net revenue over a user-chosen date range
 * (1 day up to 1 year). Small multiples share one time axis rather than a
 * dual-axis chart, since these quantities live on incompatible scales. They
 * share a recharts `syncId` so hovering any one shows the crosshair and
 * tooltip on all of them at the same instant.
 */
import { useEffect, useMemo, useState } from 'react';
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
import type { SimulatedInterval } from '../domain/schema';
import { kwhPerIntervalToKw, round } from '../domain/units';
import { CHART_AXIS, CHART_GRID, CHART_MUTED, seriesColor } from './chartPalette';

const MAX_RANGE_DAYS = 366;
const MAX_TABLE_ROWS = 500;

/** Shared across all charts so hovering one shows the crosshair + tooltip on the rest at the same index. */
const SYNC_ID = 'simulation-timeline';
const CURSOR_STYLE = { stroke: CHART_MUTED, strokeWidth: 1 };

const PRESETS = [
  { label: '1 day', days: 1 },
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: '1 year', days: 366 },
];

function shiftDateStr(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const ms = new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}

function clampDate(d: string, min: string, max: string): string {
  if (d < min) return min;
  if (d > max) return max;
  return d;
}

interface Row {
  epochMs: number;
  timestamp: string;
  socPercent: number;
  importKw: number;
  exportKw: number;
  importPrice: number;
  exportPrice: number;
  /** Export revenue minus import cost for the interval — positive = net revenue, negative = net cost. */
  netRevenue: number;
  solarKw: number | null;
  houseLoadKw: number | null;
}

function formatTimeTick(timestamp: string, spanDays: number): string {
  return spanDays <= 3 ? timestamp.slice(11, 16) : timestamp.slice(5, 10);
}

function formatTooltipLabel(timestamp: string): string {
  return timestamp.slice(0, 16).replace('T', ' ');
}

export default function SimulationTimeline({
  intervals,
  firstDate,
  lastDate,
}: {
  intervals: SimulatedInterval[];
  firstDate: string;
  lastDate: string;
}) {
  const [from, setFrom] = useState(() => clampDate(shiftDateStr(lastDate, -6), firstDate, lastDate));
  const [to, setTo] = useState(lastDate);
  const [showTable, setShowTable] = useState(false);

  // Reset the window when a different simulation (different dataset span) is selected.
  useEffect(() => {
    setFrom(clampDate(shiftDateStr(lastDate, -6), firstDate, lastDate));
    setTo(lastDate);
  }, [firstDate, lastDate]);

  const applyPreset = (days: number) => {
    const end = lastDate;
    const start = clampDate(shiftDateStr(end, -(days - 1)), firstDate, lastDate);
    setFrom(start);
    setTo(end);
  };

  const handleFromChange = (value: string) => {
    const f = clampDate(value, firstDate, lastDate);
    let t = to;
    if (f > t) t = f;
    else if (daysBetween(f, t) + 1 > MAX_RANGE_DAYS) t = clampDate(shiftDateStr(f, MAX_RANGE_DAYS - 1), firstDate, lastDate);
    setFrom(f);
    setTo(t);
  };

  const handleToChange = (value: string) => {
    const t = clampDate(value, firstDate, lastDate);
    let f = from;
    if (t < f) f = t;
    else if (daysBetween(f, t) + 1 > MAX_RANGE_DAYS) f = clampDate(shiftDateStr(t, -(MAX_RANGE_DAYS - 1)), firstDate, lastDate);
    setFrom(f);
    setTo(t);
  };

  const spanDays = daysBetween(from, to) + 1;

  const data = useMemo<Row[]>(() => {
    return intervals
      .filter((iv) => iv.date >= from && iv.date <= to)
      .map((iv) => ({
        epochMs: iv.epochMs,
        timestamp: iv.timestamp,
        socPercent: round(iv.batterySocEndPercent, 1),
        importKw: round(kwhPerIntervalToKw(iv.simulatedGridImportKwh), 3),
        exportKw: round(kwhPerIntervalToKw(iv.simulatedGridExportKwh), 3),
        importPrice: iv.importPricePerKwh,
        exportPrice: iv.exportPricePerKwh,
        netRevenue: round(iv.exportRevenue - iv.importCost, 4),
        solarKw: iv.solarKw === null ? null : round(iv.solarKw, 3),
        houseLoadKw: iv.houseLoadKw === null ? null : round(iv.houseLoadKw, 3),
      }));
  }, [intervals, from, to]);

  const tickFormatter = (v: string) => formatTimeTick(v, spanDays);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex gap-1">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              onClick={() => applyPreset(p.days)}
              className="rounded bg-stone-200 px-2.5 py-1 text-xs hover:bg-stone-300"
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="text-sm">
          <span className="mb-1 block text-xs text-stone-500">From</span>
          <input
            type="date"
            value={from}
            min={firstDate}
            max={lastDate}
            onChange={(e) => handleFromChange(e.target.value)}
            className="rounded border border-stone-300 px-2 py-1 text-xs"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs text-stone-500">To</span>
          <input
            type="date"
            value={to}
            min={firstDate}
            max={lastDate}
            onChange={(e) => handleToChange(e.target.value)}
            className="rounded border border-stone-300 px-2 py-1 text-xs"
          />
        </label>
        <span className="text-xs text-stone-400">{spanDays} day{spanDays === 1 ? '' : 's'} · half-hour intervals</span>
      </div>

      {data.length === 0 ? (
        <p className="text-sm text-stone-500">No simulated intervals in this date range.</p>
      ) : (
        <>
          <div>
            <h4 className="mb-1 text-xs font-semibold text-stone-600">Battery SOC (%)</h4>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={data} syncId={SYNC_ID} margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid stroke={CHART_GRID} vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={tickFormatter}
                  tick={{ fontSize: 10, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  minTickGap={40}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  tickFormatter={(v: number) => `${v}%`}
                  width={40}
                />
                <Tooltip
                  cursor={CURSOR_STYLE}
                  labelFormatter={(v) => formatTooltipLabel(String(v))}
                  formatter={(value) => [`${Number(value).toFixed(0)}%`, 'Battery SOC']}
                  contentStyle={{ fontSize: 12 }}
                />
                <Line
                  dataKey="socPercent"
                  name="Battery SOC"
                  stroke={seriesColor(2)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div>
            <h4 className="mb-1 text-xs font-semibold text-stone-600">Grid power (kW)</h4>
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={data} syncId={SYNC_ID} margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid stroke={CHART_GRID} vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={tickFormatter}
                  tick={{ fontSize: 10, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  minTickGap={40}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  tickFormatter={(v: number) => `${v}`}
                  width={40}
                />
                <Tooltip
                  cursor={CURSOR_STYLE}
                  labelFormatter={(v) => formatTooltipLabel(String(v))}
                  formatter={(value, name) => [`${Number(value).toFixed(2)} kW`, String(name)]}
                  contentStyle={{ fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  dataKey="importKw"
                  name="Grid import"
                  stroke={seriesColor(0)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  dataKey="exportKw"
                  name="Grid export"
                  stroke={seriesColor(1)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div>
            <h4 className="mb-1 text-xs font-semibold text-stone-600">Solar power &amp; house usage (kW)</h4>
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={data} syncId={SYNC_ID} margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid stroke={CHART_GRID} vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={tickFormatter}
                  tick={{ fontSize: 10, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  minTickGap={40}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  tickFormatter={(v: number) => `${v}`}
                  width={40}
                />
                <Tooltip
                  cursor={CURSOR_STYLE}
                  labelFormatter={(v) => formatTooltipLabel(String(v))}
                  formatter={(value, name) => [`${Number(value).toFixed(2)} kW`, String(name)]}
                  contentStyle={{ fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  dataKey="solarKw"
                  name="Solar power"
                  stroke={seriesColor(4)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  dataKey="houseLoadKw"
                  name="House usage"
                  stroke={seriesColor(5)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div>
            <h4 className="mb-1 text-xs font-semibold text-stone-600">Price ($/kWh)</h4>
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={data} syncId={SYNC_ID} margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid stroke={CHART_GRID} vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={tickFormatter}
                  tick={{ fontSize: 10, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  minTickGap={40}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  tickFormatter={(v: number) => `$${v}`}
                  width={48}
                />
                <Tooltip
                  cursor={CURSOR_STYLE}
                  labelFormatter={(v) => formatTooltipLabel(String(v))}
                  formatter={(value, name) => [`$${Number(value).toFixed(4)}`, String(name)]}
                  contentStyle={{ fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  dataKey="importPrice"
                  name="Import price"
                  stroke={seriesColor(0)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  dataKey="exportPrice"
                  name="Export price"
                  stroke={seriesColor(1)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div>
            <h4 className="mb-1 text-xs font-semibold text-stone-600">Net revenue ($ per interval)</h4>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={data} syncId={SYNC_ID} margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid stroke={CHART_GRID} vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={tickFormatter}
                  tick={{ fontSize: 10, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  minTickGap={40}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: CHART_MUTED }}
                  stroke={CHART_AXIS}
                  tickFormatter={(v: number) => `$${v}`}
                  width={48}
                  domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]}
                />
                <ReferenceLine y={0} stroke={CHART_AXIS} />
                <Tooltip
                  cursor={CURSOR_STYLE}
                  labelFormatter={(v) => formatTooltipLabel(String(v))}
                  formatter={(value) => [`$${Number(value).toFixed(4)}`, 'Net revenue']}
                  contentStyle={{ fontSize: 12 }}
                />
                <Line
                  dataKey="netRevenue"
                  name="Net revenue"
                  stroke={seriesColor(3)}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div>
            <button onClick={() => setShowTable((v) => !v)} className="text-xs text-stone-500 underline">
              {showTable ? 'Hide data table' : 'Show data table'}
            </button>
            {showTable && (
              <div className="mt-2 max-h-96 overflow-auto rounded border border-stone-200">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-stone-100 text-stone-500">
                    <tr>
                      <th className="px-2 py-2">Time</th>
                      <th className="px-2 py-2 text-right">SOC %</th>
                      <th className="px-2 py-2 text-right">Import kW</th>
                      <th className="px-2 py-2 text-right">Export kW</th>
                      <th className="px-2 py-2 text-right">Solar kW</th>
                      <th className="px-2 py-2 text-right">House kW</th>
                      <th className="px-2 py-2 text-right">Import $/kWh</th>
                      <th className="px-2 py-2 text-right">Export $/kWh</th>
                      <th className="px-2 py-2 text-right">Net revenue $</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.slice(0, MAX_TABLE_ROWS).map((row) => (
                      <tr key={row.epochMs} className="border-t border-stone-100 tabular-nums">
                        <td className="px-2 py-1">{row.timestamp.slice(0, 16).replace('T', ' ')}</td>
                        <td className="px-2 py-1 text-right">{row.socPercent.toFixed(0)}</td>
                        <td className="px-2 py-1 text-right">{row.importKw.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right">{row.exportKw.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right">{row.solarKw === null ? '—' : row.solarKw.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right">{row.houseLoadKw === null ? '—' : row.houseLoadKw.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right">{row.importPrice.toFixed(4)}</td>
                        <td className="px-2 py-1 text-right">{row.exportPrice.toFixed(4)}</td>
                        <td className="px-2 py-1 text-right">{row.netRevenue.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.length > MAX_TABLE_ROWS && (
                  <p className="p-2 text-xs text-stone-400">
                    Showing first {MAX_TABLE_ROWS} of {data.length} intervals — narrow the date range to see the rest.
                  </p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
