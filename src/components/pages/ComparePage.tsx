import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/appStore';
import { compareDaily, compareMonthly } from '../../domain/comparison';
import type { SimulatedInterval } from '../../domain/schema';
import MonthlyComparisonChart from '../MonthlyComparisonChart';
import DailyComparisonTable from '../DailyComparisonTable';
import IntervalInspector from '../IntervalInspector';
import { formatMoney } from '../../domain/units';
import { formatDisplayDateTime } from '../../domain/time';

export default function ComparePage() {
  const simulations = useAppStore((s) => s.simulations);
  const getIntervals = useAppStore((s) => s.getIntervals);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [baselineId, setBaselineId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [intervalsA, setIntervalsA] = useState<SimulatedInterval[]>([]);
  const [intervalsB, setIntervalsB] = useState<SimulatedInterval[]>([]);

  const selected = useMemo(
    () => simulations.filter((s) => selectedIds.includes(s.simulationId)),
    [simulations, selectedIds],
  );
  const baseline = baselineId && selectedIds.includes(baselineId) ? baselineId : selectedIds[0] ?? null;

  const monthlyTable = useMemo(
    () => (selected.length >= 2 && baseline ? compareMonthly(selected, baseline) : null),
    [selected, baseline],
  );
  const dailyTable = useMemo(
    () => (selected.length >= 2 && baseline ? compareDaily(selected, baseline) : null),
    [selected, baseline],
  );

  // Load interval streams for the inspector: baseline vs first non-baseline.
  const inspectorPair = useMemo(() => {
    if (!baseline || selected.length < 2) return null;
    const other = selected.find((s) => s.simulationId !== baseline);
    if (!other) return null;
    return { a: baseline, b: other.simulationId };
  }, [baseline, selected]);

  useEffect(() => {
    let cancelled = false;
    if (inspectorPair && selectedDate) {
      void Promise.all([getIntervals(inspectorPair.a), getIntervals(inspectorPair.b)]).then(
        ([a, b]) => {
          if (!cancelled) {
            setIntervalsA(a ?? []);
            setIntervalsB(b ?? []);
          }
        },
      );
    }
    return () => {
      cancelled = true;
    };
  }, [inspectorPair, selectedDate, getIntervals]);

  const toggle = (id: string) =>
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const labelOf = (simulationId: string) => {
    const sim = simulations.find((s) => s.simulationId === simulationId);
    return sim ? `${sim.strategySnapshot.name} v${sim.strategyRef.version}` : simulationId;
  };

  if (simulations.length < 2) {
    return (
      <p className="text-sm text-stone-500">
        Run at least two simulations on the Results page to compare them here.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-sm font-semibold">Select simulations to compare</h3>
        <ul className="space-y-1">
          {simulations.map((sim) => (
            <li key={sim.simulationId} className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={selectedIds.includes(sim.simulationId)}
                onChange={() => toggle(sim.simulationId)}
              />
              <span>
                {sim.strategySnapshot.name} v{sim.strategyRef.version} · {sim.tariffSnapshot.name} ·{' '}
                {formatDisplayDateTime(sim.runAt)} ·{' '}
                <span className="font-medium">{formatMoney(sim.totals.netCost)}</span>
              </span>
              {selectedIds.includes(sim.simulationId) && (
                <label className="ml-2 flex items-center gap-1 text-xs text-stone-500">
                  <input
                    type="radio"
                    name="baseline"
                    checked={baseline === sim.simulationId}
                    onChange={() => setBaselineId(sim.simulationId)}
                  />
                  baseline
                </label>
              )}
            </li>
          ))}
        </ul>
      </section>

      {selected.length >= 2 && monthlyTable && dailyTable && (
        <>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Monthly net cost</h3>
            <MonthlyComparisonChart results={selected} />
            <div className="mt-3">
              <DailyComparisonTable table={monthlyTable} highlightThreshold={20} />
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">
              Day by day (click a day to inspect its half-hour intervals)
            </h3>
            <DailyComparisonTable
              table={dailyTable}
              highlightThreshold={2}
              onSelectPeriod={setSelectedDate}
              selectedPeriod={selectedDate}
            />
          </section>

          {selectedDate && inspectorPair && intervalsA.length > 0 && (
            <section>
              <IntervalInspector
                date={selectedDate}
                labelA={labelOf(inspectorPair.a)}
                labelB={labelOf(inspectorPair.b)}
                intervalsA={intervalsA}
                intervalsB={intervalsB}
              />
            </section>
          )}
        </>
      )}

      {selected.length < 2 && (
        <p className="text-sm text-stone-500">Select two or more simulations above.</p>
      )}
    </div>
  );
}
