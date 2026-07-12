/** Totals, monthly table and best/worst days for one simulation run. */
import type { SimulationResult } from '../domain/schema';
import { bestWorstDays } from '../domain/comparison';
import { formatMoney } from '../domain/units';
import { formatDisplayDate, formatDisplayDateTime, formatDisplayMonth } from '../domain/time';
import WarningList from './WarningList';

function StatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 px-4 py-3">
      <div className="text-xs text-stone-500">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
      {sub && <div className="text-xs text-stone-400">{sub}</div>}
    </div>
  );
}

export default function ResultsSummary({ result }: { result: SimulationResult }) {
  const { totals } = result;
  const { best, worst } = bestWorstDays(result.daily, 5);

  return (
    <div className="space-y-5">
      <div className="text-xs text-stone-500">
        {result.strategySnapshot.name} v{result.strategyRef.version} · {result.tariffSnapshot.name} v
        {result.tariffRef.version} · dataset v{result.datasetRef.version} · engine {result.engineVersion} ·
        run {formatDisplayDateTime(result.runAt)}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile label="Net cost" value={formatMoney(totals.netCost)} />
        <StatTile label="Import cost" value={formatMoney(totals.importCost)} sub={`${totals.importKwh.toFixed(1)} kWh`} />
        <StatTile label="Export revenue" value={formatMoney(totals.exportRevenue)} sub={`${totals.exportKwh.toFixed(1)} kWh`} />
        <StatTile label="Supply charge" value={formatMoney(totals.supplyCharge)} />
        <StatTile label="Days simulated" value={String(result.daily.length)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Battery throughput" value={`${(totals.batteryThroughputKwh??0).toFixed(1)} kWh`} />
        <StatTile label="Battery SOC range" value={`${(totals.batteryMinimumSocPercent??0).toFixed(0)}–${(totals.batteryMaximumSocPercent??0).toFixed(0)}%`} />
        <StatTile label="Solar generation" value={`${(totals.solarGenerationKwh??0).toFixed(1)} kWh`} sub={`${(totals.solarSelfConsumedKwh??0).toFixed(1)} self-consumed · ${(totals.solarExportedKwh??0).toFixed(1)} exported`} />
        <StatTile label="Peak grid import / export" value={`${(totals.peakImportKw??0).toFixed(1)} / ${(totals.peakExportKw??0).toFixed(1)} kW`} />
        <StatTile label="Predicted HVAC energy" value={`${(totals.predictedHvacEnergyKwh??0).toFixed(1)} kWh`} sub="Perfect forecast proxy where mapped" />
        <StatTile label="Automation activations" value={String(totals.automationActivations??0)} sub={`${totals.invalidConditionEvents??0} unavailable condition evaluations`} />
        <StatTile label="EV simulation" value={result.strategySnapshot.ev?.enabled?'Enabled':'Disabled'} />
        <StatTile label="EV battery energy added" value={`${(totals.evChargingEnergyKwh??0).toFixed(1)} kWh`} sub={`${(totals.evChargingLossKwh??0).toFixed(1)} kWh charging losses`} />
        <StatTile label="HVAC supply" value={`${(totals.hvacFromSolarKwh??0).toFixed(1)} solar / ${(totals.hvacFromBatteryKwh??0).toFixed(1)} battery / ${(totals.hvacFromGridKwh??0).toFixed(1)} grid kWh`} />
        <StatTile label="EV supply source" value={`${(totals.evChargingFromSolarKwh??0).toFixed(1)} solar / ${(totals.evChargingFromGridKwh??0).toFixed(1)} grid kWh`} sub={`Charging cost ${formatMoney(totals.evChargingCost??0)}`} />
        <StatTile label="EV readiness" value={`${totals.evDepartureTargetFailures??0} target failures`} sub={`${(totals.evUnmetDrivingEnergyKwh??0).toFixed(1)} kWh unmet driving`} />
      </div>

      <WarningList warnings={result.warnings} />

      <div className="overflow-x-auto">
        <h4 className="mb-2 text-sm font-semibold">Monthly summary</h4>
        <table className="w-full text-left text-xs">
          <thead className="bg-stone-100 text-stone-500">
            <tr>
              <th className="px-3 py-2">Month</th>
              <th className="px-3 py-2 text-right">Import kWh</th>
              <th className="px-3 py-2 text-right">Export kWh</th>
              <th className="px-3 py-2 text-right">Import cost</th>
              <th className="px-3 py-2 text-right">Export revenue</th>
              <th className="px-3 py-2 text-right">Supply charge</th>
              <th className="px-3 py-2 text-right">Net cost</th>
              <th className="px-3 py-2 text-right">Avg import $/kWh</th>
              <th className="px-3 py-2 text-right">Avg export $/kWh</th>
            </tr>
          </thead>
          <tbody>
            {result.monthly.map((m) => (
              <tr key={m.month} className="border-t border-stone-100 tabular-nums">
                <td className="px-3 py-1.5">{formatDisplayMonth(m.month)}</td>
                <td className="px-3 py-1.5 text-right">{m.importKwh.toFixed(1)}</td>
                <td className="px-3 py-1.5 text-right">{m.exportKwh.toFixed(1)}</td>
                <td className="px-3 py-1.5 text-right">{formatMoney(m.importCost)}</td>
                <td className="px-3 py-1.5 text-right">{formatMoney(m.exportRevenue)}</td>
                <td className="px-3 py-1.5 text-right">{formatMoney(m.supplyCharge)}</td>
                <td className="px-3 py-1.5 text-right font-semibold">{formatMoney(m.netCost)}</td>
                <td className="px-3 py-1.5 text-right">{m.averageImportPrice?.toFixed(4) ?? '—'}</td>
                <td className="px-3 py-1.5 text-right">{m.averageExportPrice?.toFixed(4) ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h4 className="mb-2 text-sm font-semibold">Best days (cheapest)</h4>
          <ul className="space-y-1 text-xs tabular-nums">
            {best.map((d) => (
              <li key={d.date} className="flex justify-between rounded bg-stone-50 px-3 py-1">
                <span>{formatDisplayDate(d.date)}</span>
                <span>{formatMoney(d.netCost)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="mb-2 text-sm font-semibold">Worst days (most expensive)</h4>
          <ul className="space-y-1 text-xs tabular-nums">
            {worst.map((d) => (
              <li key={d.date} className="flex justify-between rounded bg-stone-50 px-3 py-1">
                <span>{formatDisplayDate(d.date)}</span>
                <span>{formatMoney(d.netCost)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
