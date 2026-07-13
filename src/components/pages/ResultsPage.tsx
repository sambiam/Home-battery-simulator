import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/appStore';
import ResultsSummary from '../ResultsSummary';
import MonthlyComparisonChart from '../MonthlyComparisonChart';
import DailyNetCostChart from '../DailyNetCostChart';
import SimulationTimeline from '../SimulationTimeline';
import type { SimulatedInterval } from '../../domain/schema';
import AutomationTrace from '../AutomationTrace';
import { formatDisplayDateTime } from '../../domain/time';
import BackupControls from '../BackupControls';

export default function ResultsPage() {
  const strategies = useAppStore((s) => s.strategies);
  const simulations = useAppStore((s) => s.simulations);
  const runStrategy = useAppStore((s) => s.runStrategy);
  const runAllStrategies = useAppStore((s) => s.runAllStrategies);
  const removeSimulation = useAppStore((s) => s.removeSimulation);
  const purgeOldRuns = useAppStore((s) => s.purgeOldRuns);
  const running = useAppStore((s) => s.runningStrategyIds);
  const activeRows = useAppStore((s) => s.activeRows);
  const datasets = useAppStore((s) => s.datasets);
  const getIntervals = useAppStore((s) => s.getIntervals);

  const [selectedSimId, setSelectedSimId] = useState<string | null>(null);
  const [timelineIntervals, setTimelineIntervals] = useState<SimulatedInterval[]>([]);

  /** Latest run per strategy — the working set for charts. */
  const latestPerStrategy = useMemo(() => {
    const seen = new Set<string>();
    return simulations.filter((sim) => {
      if (seen.has(sim.strategyRef.id)) return false;
      seen.add(sim.strategyRef.id);
      return true;
    });
  }, [simulations]);

  const selected = simulations.find((s) => s.simulationId === selectedSimId) ?? latestPerStrategy[0] ?? null;

  const selectedDatasetMeta = selected
    ? datasets.find((d) => d.id === selected.datasetRef.id && d.version === selected.datasetRef.version)
    : null;

  useEffect(() => {
    let cancelled = false;
    if (selected) {
      void getIntervals(selected.simulationId).then((iv) => {
        if (!cancelled) setTimelineIntervals(iv ?? []);
      });
    } else {
      setTimelineIntervals([]);
    }
    return () => {
      cancelled = true;
    };
  }, [selected, getIntervals]);

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-end gap-2">
        <BackupControls />
      </section>
      <section className="flex flex-wrap items-center gap-2">
        {strategies.map((s) => (
          <button
            key={s.id}
            onClick={() => void runStrategy(s.id)}
            disabled={!activeRows || running.includes(s.id)}
            className="rounded bg-stone-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-700 disabled:opacity-40"
          >
            {running.includes(s.id) ? 'Running…' : `Run ${s.name}`}
          </button>
        ))}
        <button
          onClick={() => void runAllStrategies()}
          disabled={!activeRows || running.length > 0}
          className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
        >
          Run all strategies
        </button>
        {!activeRows && (
          <span className="text-xs text-amber-700">Import a dataset first (Data Import tab).</span>
        )}
      </section>

      {latestPerStrategy.length > 0 && (
        <section className="space-y-4">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Monthly net cost by strategy (latest runs)</h3>
            <MonthlyComparisonChart results={latestPerStrategy} />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Daily net cost</h3>
            <DailyNetCostChart results={latestPerStrategy} />
          </div>
        </section>
      )}

      {simulations.length > 0 && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Simulation runs</h3>
            {simulations.length > latestPerStrategy.length && (
              <button
                onClick={() => {
                  const staleCount = simulations.length - latestPerStrategy.length;
                  if (
                    window.confirm(
                      `Delete ${staleCount} old run${staleCount === 1 ? '' : 's'}, keeping only the most recent run per strategy?`,
                    )
                  ) {
                    void purgeOldRuns();
                  }
                }}
                className="rounded bg-stone-100 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-stone-200"
              >
                Purge old runs
              </button>
            )}
          </div>
          <ul className="mb-4 flex flex-wrap gap-2">
            {simulations.map((sim) => (
              <li key={sim.simulationId} className="flex items-center gap-1">
                <button
                  onClick={() => setSelectedSimId(sim.simulationId)}
                  className={`rounded px-3 py-1.5 text-xs ${
                    selected?.simulationId === sim.simulationId
                      ? 'bg-stone-800 text-white'
                      : 'bg-stone-100 hover:bg-stone-200'
                  }`}
                >
                  {sim.strategySnapshot.name} v{sim.strategyRef.version} —{' '}
                  {formatDisplayDateTime(sim.runAt)}
                </button>
                <button
                  onClick={() => void removeSimulation(sim.simulationId)}
                  className="text-xs text-red-500 hover:underline"
                  aria-label="Delete run"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          {selected && <ResultsSummary result={selected} />}

          {selected && timelineIntervals.length > 0 && (
            <div className="mt-6 border-t border-stone-200 pt-4">
              <h4 className="mb-2 text-sm font-semibold">
                Timeline explorer — {selected.strategySnapshot.name}
              </h4>
              <SimulationTimeline
                intervals={timelineIntervals}
                firstDate={selectedDatasetMeta?.firstDate ?? timelineIntervals[0]!.date}
                lastDate={
                  selectedDatasetMeta?.lastDate ?? timelineIntervals[timelineIntervals.length - 1]!.date
                }
                evEnabled={!!selected.strategySnapshot.ev?.enabled}
              />
              <AutomationTrace intervals={timelineIntervals} />
            </div>
          )}
        </section>
      )}

      {simulations.length === 0 && (
        <p className="text-sm text-stone-500">
          No simulations yet. Import a dataset, then run one or more strategies.
        </p>
      )}
    </div>
  );
}
