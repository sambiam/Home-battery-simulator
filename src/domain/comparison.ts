/**
 * Cross-strategy comparison: aligns two or more simulation results on
 * month / day / interval axes and computes differences from a baseline.
 */
import type { DailySummary, MonthlySummary, SimulatedInterval, SimulationResult } from './schema';
import { round } from './units';

export interface ComparisonCell {
  netCost: number | null;
  /** netCost - baseline netCost for the same period (null when either missing). */
  diffFromBaseline: number | null;
}

export interface ComparisonRow {
  /** YYYY-MM or YYYY-MM-DD depending on grain. */
  period: string;
  /** Keyed by simulationId, in the order passed in. */
  cells: ComparisonCell[];
  /** Largest absolute difference from baseline across strategies. */
  maxAbsDiff: number;
}

export interface ComparisonTable {
  simulationIds: string[];
  labels: string[];
  baselineSimulationId: string;
  rows: ComparisonRow[];
}

function buildTable(
  results: SimulationResult[],
  baselineId: string,
  extract: (r: SimulationResult) => { period: string; netCost: number }[],
): ComparisonTable {
  const baseline = results.find((r) => r.simulationId === baselineId) ?? results[0];
  if (!baseline) return { simulationIds: [], labels: [], baselineSimulationId: '', rows: [] };

  const baselineCosts = new Map(extract(baseline).map((e) => [e.period, e.netCost]));
  const perResult = results.map((r) => new Map(extract(r).map((e) => [e.period, e.netCost])));
  const periods = [...new Set(results.flatMap((r) => extract(r).map((e) => e.period)))].sort();

  const rows: ComparisonRow[] = periods.map((period) => {
    const base = baselineCosts.get(period) ?? null;
    const cells: ComparisonCell[] = perResult.map((costs) => {
      const netCost = costs.get(period) ?? null;
      const diff = netCost !== null && base !== null ? round(netCost - base, 4) : null;
      return { netCost, diffFromBaseline: diff };
    });
    const maxAbsDiff = Math.max(0, ...cells.map((c) => Math.abs(c.diffFromBaseline ?? 0)));
    return { period, cells, maxAbsDiff: round(maxAbsDiff, 4) };
  });

  return {
    simulationIds: results.map((r) => r.simulationId),
    labels: results.map((r) => r.strategySnapshot.name),
    baselineSimulationId: baseline.simulationId,
    rows,
  };
}

export function compareMonthly(results: SimulationResult[], baselineId: string): ComparisonTable {
  return buildTable(results, baselineId, (r) =>
    r.monthly.map((m: MonthlySummary) => ({ period: m.month, netCost: m.netCost })),
  );
}

export function compareDaily(results: SimulationResult[], baselineId: string): ComparisonTable {
  return buildTable(results, baselineId, (r) =>
    r.daily.map((d: DailySummary) => ({ period: d.date, netCost: d.netCost })),
  );
}

export interface BestWorstDay {
  date: string;
  netCost: number;
}

/** N cheapest and N most expensive days of a run. */
export function bestWorstDays(daily: DailySummary[], n = 5): { best: BestWorstDay[]; worst: BestWorstDay[] } {
  const sorted = [...daily].sort((a, b) => a.netCost - b.netCost);
  return {
    best: sorted.slice(0, n).map((d) => ({ date: d.date, netCost: d.netCost })),
    worst: sorted
      .slice(-n)
      .reverse()
      .map((d) => ({ date: d.date, netCost: d.netCost })),
  };
}

export interface IntervalDifference {
  timestamp: string;
  epochMs: number;
  date: string;
  a: SimulatedInterval;
  b: SimulatedInterval;
  costDiff: number;
  actionsDiffer: boolean;
}

/**
 * Align two interval streams by timestamp and surface where they diverge:
 * different actions/rules or a per-interval cost gap above `minCostDiff`.
 */
export function intervalDifferences(
  a: SimulatedInterval[],
  b: SimulatedInterval[],
  minCostDiff = 0.005,
): IntervalDifference[] {
  const bByEpoch = new Map(b.map((iv) => [iv.epochMs, iv]));
  const out: IntervalDifference[] = [];
  for (const ivA of a) {
    const ivB = bByEpoch.get(ivA.epochMs);
    if (!ivB) continue;
    const costDiff = round(ivA.netCost - ivB.netCost, 6);
    const actionsDiffer =
      ivA.actionType !== ivB.actionType || ivA.triggeredRuleId !== ivB.triggeredRuleId;
    if (actionsDiffer || Math.abs(costDiff) >= minCostDiff) {
      out.push({
        timestamp: ivA.timestamp,
        epochMs: ivA.epochMs,
        date: ivA.date,
        a: ivA,
        b: ivB,
        costDiff,
        actionsDiffer,
      });
    }
  }
  return out;
}
