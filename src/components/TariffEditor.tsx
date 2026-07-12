/**
 * Tariff CRUD with versioning. Editing a locked tariff (one used by a
 * completed simulation) transparently creates a new version; the version
 * history panel shows what changed and when.
 */
import { useEffect, useRef, useState } from 'react';
import type { Tariff, TariffKind, TouBracket } from '../domain/schema';
import { createVersionMeta } from '../domain/versioning';
import { parseWholesalePriceCsv, mergePricePoints } from '../domain/priceCsv';
import { newId } from '../domain/units';
import { useAppStore } from '../store/appStore';
import { formatDisplayDateTime } from '../domain/time';

const KIND_LABELS: Record<TariffKind, string> = {
  fixed: 'Fixed rate',
  timeOfUse: 'Time of use',
  tiered: 'Tiered',
  wholesale: 'Wholesale',
};

function blankTariff(kind: TariffKind): Tariff {
  const meta = { ...createVersionMeta(`New ${KIND_LABELS[kind]} tariff`), dailySupplyCharge: 1.0 };
  switch (kind) {
    case 'fixed':
      return { ...meta, kind, importRate: 0.35, exportRate: 0.04 };
    case 'timeOfUse':
      return {
        ...meta,
        kind,
        importBrackets: [],
        exportBrackets: [],
        defaultImportRate: 0.35,
        defaultExportRate: 0.04,
      };
    case 'tiered':
      return {
        ...meta,
        kind,
        tier1DailyAllowanceKwh: 11,
        tier1Rate: 0.35,
        tier2Rate: 0.42,
        exportRate: 0.04,
        touMode: 'standalone',
        brackets: [],
      };
    case 'wholesale':
      return {
        ...meta,
        kind,
        priceSource: 'dataset',
        importAdderPerKwh: 0,
        exportAdderPerKwh: 0,
        customPrices: null,
      };
  }
}

function NumberField({
  label,
  value,
  onChange,
  step = 0.01,
}: {
  label: string;
  value: number;
  onChange(v: number): void;
  step?: number;
}) {
  return (
    <label className="text-sm">
      <span className="mb-1 block text-stone-500">{label}</span>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-36 rounded border border-stone-300 px-2 py-1"
      />
    </label>
  );
}

function BracketEditor({
  title,
  brackets,
  onChange,
  defaultRate,
}: {
  title: string;
  brackets: TouBracket[];
  onChange(brackets: TouBracket[]): void;
  defaultRate: number;
}) {
  const update = (i: number, patch: Partial<TouBracket>) =>
    onChange(brackets.map((b, j) => (i === j ? { ...b, ...patch } : b)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">{title}</h4>
        <button
          onClick={() =>
            onChange([
              ...brackets,
              {
                id: newId('br'),
                name: `Bracket ${brackets.length + 1}`,
                startTime: '07:00',
                endTime: '22:00',
                days: 'all',
                months: [],
                rate: defaultRate,
              },
            ])
          }
          className="rounded bg-stone-200 px-2 py-1 text-xs hover:bg-stone-300"
        >
          + Add bracket
        </button>
      </div>
      {brackets.map((b, i) => (
        <div key={b.id} className="flex flex-wrap items-end gap-2 rounded border border-stone-200 bg-stone-50 p-2 text-xs">
          <label>
            Name
            <input
              value={b.name}
              onChange={(e) => update(i, { name: e.target.value })}
              className="block w-28 rounded border border-stone-300 px-1.5 py-1"
            />
          </label>
          <label>
            Start
            <input
              value={b.startTime}
              onChange={(e) => update(i, { startTime: e.target.value })}
              className="block w-16 rounded border border-stone-300 px-1.5 py-1"
            />
          </label>
          <label>
            End
            <input
              value={b.endTime}
              onChange={(e) => update(i, { endTime: e.target.value })}
              className="block w-16 rounded border border-stone-300 px-1.5 py-1"
            />
          </label>
          <label>
            Days
            <select
              value={b.days}
              onChange={(e) => update(i, { days: e.target.value as TouBracket['days'] })}
              className="block rounded border border-stone-300 px-1.5 py-1"
            >
              <option value="all">All days</option>
              <option value="weekday">Weekdays</option>
              <option value="weekend">Weekends</option>
            </select>
          </label>
          <label>
            Months (e.g. 12,1,2 — blank = all)
            <input
              value={b.months.join(',')}
              onChange={(e) =>
                update(i, {
                  months: e.target.value
                    .split(',')
                    .map((m) => Number(m.trim()))
                    .filter((m) => m >= 1 && m <= 12),
                })
              }
              className="block w-32 rounded border border-stone-300 px-1.5 py-1"
            />
          </label>
          <label>
            Rate $/kWh
            <input
              type="number"
              step={0.01}
              value={b.rate}
              onChange={(e) => update(i, { rate: Number(e.target.value) })}
              className="block w-20 rounded border border-stone-300 px-1.5 py-1"
            />
          </label>
          <button
            onClick={() => onChange(brackets.filter((_, j) => j !== i))}
            className="ml-auto text-red-600 hover:underline"
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  );
}

export default function TariffEditor() {
  const tariffs = useAppStore((s) => s.tariffs);
  const saveTariff = useAppStore((s) => s.saveTariff);
  const duplicateTariff = useAppStore((s) => s.duplicateTariff);
  const removeTariff = useAppStore((s) => s.removeTariff);
  const tariffVersions = useAppStore((s) => s.tariffVersions);
  const setError = useAppStore((s) => s.setError);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Tariff | null>(null);
  const [changeNotes, setChangeNotes] = useState('');
  const [versions, setVersions] = useState<Tariff[]>([]);
  const [newKind, setNewKind] = useState<TariffKind>('fixed');
  const priceFileRef = useRef<HTMLInputElement>(null);
  const [priceMode, setPriceMode] = useState<'replace' | 'merge'>('replace');

  const selected = tariffs.find((t) => t.id === selectedId) ?? null;

  useEffect(() => {
    setDraft(selected ? structuredClone(selected) : null);
    setChangeNotes('');
    if (selected) void tariffVersions(selected.id).then(setVersions);
    else setVersions([]);
  }, [selected, tariffVersions]);

  const patch = (p: Partial<Tariff>) => setDraft((d) => (d ? ({ ...d, ...p } as Tariff) : d));

  const handlePriceFile = async (file: File | undefined) => {
    if (!file || !draft || draft.kind !== 'wholesale') return;
    try {
      const points = parseWholesalePriceCsv(await file.text());
      const customPrices =
        priceMode === 'merge' ? mergePricePoints(draft.customPrices, points) : points;
      patch({ priceSource: 'custom', customPrices } as Partial<Tariff>);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <aside className="space-y-3">
        <div className="flex gap-2">
          <select
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as TariffKind)}
            className="flex-1 rounded border border-stone-300 px-2 py-1.5 text-sm"
          >
            {Object.entries(KIND_LABELS).map(([kind, label]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              const t = blankTariff(newKind);
              void saveTariff(t).then(() => setSelectedId(t.id));
            }}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500"
          >
            New
          </button>
        </div>
        <ul className="space-y-1">
          {tariffs.map((t) => (
            <li key={t.id}>
              <button
                onClick={() => setSelectedId(t.id)}
                className={`w-full rounded px-3 py-2 text-left text-sm ${
                  t.id === selectedId ? 'bg-stone-800 text-white' : 'bg-stone-100 hover:bg-stone-200'
                }`}
              >
                <span className="block font-medium">{t.name}</span>
                <span className={`text-xs ${t.id === selectedId ? 'text-stone-300' : 'text-stone-500'}`}>
                  {KIND_LABELS[t.kind]} · v{t.version}
                  {t.locked && ' · locked'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {draft ? (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-stone-500">Name</span>
              <input
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
                className="w-72 rounded border border-stone-300 px-3 py-1.5"
              />
            </label>
            <span className="rounded bg-stone-200 px-2 py-1 text-xs text-stone-600">
              {KIND_LABELS[draft.kind]} · v{draft.version}
              {draft.locked && ' · locked (saving creates a new version)'}
            </span>
            <div className="ml-auto flex gap-2">
              <button
                onClick={() => void duplicateTariff(draft)}
                className="rounded bg-stone-200 px-3 py-1.5 text-sm hover:bg-stone-300"
              >
                Duplicate
              </button>
              <button
                onClick={() => {
                  void removeTariff(draft.id);
                  setSelectedId(null);
                }}
                className="rounded bg-red-100 px-3 py-1.5 text-sm text-red-700 hover:bg-red-200"
              >
                Delete
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            <NumberField
              label="Daily supply charge ($/day)"
              value={draft.dailySupplyCharge}
              onChange={(v) => patch({ dailySupplyCharge: v })}
            />
            {draft.kind === 'fixed' && (
              <>
                <NumberField label="Import rate ($/kWh)" value={draft.importRate} onChange={(v) => patch({ importRate: v } as Partial<Tariff>)} />
                <NumberField label="Feed-in rate ($/kWh)" value={draft.exportRate} onChange={(v) => patch({ exportRate: v } as Partial<Tariff>)} />
              </>
            )}
            {draft.kind === 'timeOfUse' && (
              <>
                <NumberField
                  label="Default import rate ($/kWh)"
                  value={draft.defaultImportRate}
                  onChange={(v) => patch({ defaultImportRate: v } as Partial<Tariff>)}
                />
                <NumberField
                  label="Default feed-in rate ($/kWh)"
                  value={draft.defaultExportRate}
                  onChange={(v) => patch({ defaultExportRate: v } as Partial<Tariff>)}
                />
              </>
            )}
            {draft.kind === 'tiered' && (
              <>
                <NumberField
                  label="Tier 1 allowance (kWh/day)"
                  value={draft.tier1DailyAllowanceKwh}
                  step={0.5}
                  onChange={(v) => patch({ tier1DailyAllowanceKwh: v } as Partial<Tariff>)}
                />
                <NumberField label="Tier 1 rate ($/kWh)" value={draft.tier1Rate} onChange={(v) => patch({ tier1Rate: v } as Partial<Tariff>)} />
                <NumberField label="Tier 2 rate ($/kWh)" value={draft.tier2Rate} onChange={(v) => patch({ tier2Rate: v } as Partial<Tariff>)} />
                <NumberField label="Feed-in rate ($/kWh)" value={draft.exportRate} onChange={(v) => patch({ exportRate: v } as Partial<Tariff>)} />
                <label className="text-sm">
                  <span className="mb-1 block text-stone-500">Time-of-use combination</span>
                  <select
                    value={draft.touMode}
                    onChange={(e) => patch({ touMode: e.target.value } as Partial<Tariff>)}
                    className="rounded border border-stone-300 px-2 py-1.5"
                  >
                    <option value="standalone">Tiers only (no TOU)</option>
                    <option value="replaceBase">TOU sets base rate; tier 2 replaces it over allowance</option>
                    <option value="addOn">TOU sets base rate; tier 2 adds on top over allowance</option>
                  </select>
                </label>
              </>
            )}
            {draft.kind === 'wholesale' && (
              <>
                <label className="text-sm">
                  <span className="mb-1 block text-stone-500">Price source</span>
                  <select
                    value={draft.priceSource}
                    onChange={(e) => patch({ priceSource: e.target.value } as Partial<Tariff>)}
                    className="rounded border border-stone-300 px-2 py-1.5"
                  >
                    <option value="dataset">Mapped price sensors in the dataset</option>
                    <option value="builtin">Built-in sample price history</option>
                    <option value="custom">Custom uploaded price CSV</option>
                  </select>
                </label>
                <NumberField
                  label="Import adder ($/kWh)"
                  value={draft.importAdderPerKwh}
                  step={0.001}
                  onChange={(v) => patch({ importAdderPerKwh: v } as Partial<Tariff>)}
                />
                <NumberField
                  label="Export margin ($/kWh)"
                  value={draft.exportAdderPerKwh}
                  step={0.001}
                  onChange={(v) => patch({ exportAdderPerKwh: v } as Partial<Tariff>)}
                />
              </>
            )}
          </div>

          {draft.kind === 'timeOfUse' && (
            <>
              <BracketEditor
                title="Import time brackets (first match wins)"
                brackets={draft.importBrackets}
                defaultRate={draft.defaultImportRate}
                onChange={(importBrackets) => patch({ importBrackets } as Partial<Tariff>)}
              />
              <BracketEditor
                title="Export time brackets (first match wins, independent schedule)"
                brackets={draft.exportBrackets}
                defaultRate={draft.defaultExportRate}
                onChange={(exportBrackets) => patch({ exportBrackets } as Partial<Tariff>)}
              />
            </>
          )}

          {draft.kind === 'tiered' && draft.touMode !== 'standalone' && (
            <BracketEditor
              title="Time-of-use import brackets (sets the tier 1 base rate; export stays flat)"
              brackets={draft.brackets}
              defaultRate={draft.tier1Rate}
              onChange={(brackets) => patch({ brackets } as Partial<Tariff>)}
            />
          )}

          {draft.kind === 'wholesale' && (
            <div className="rounded border border-stone-200 bg-stone-50 p-3 text-sm">
              <p className="mb-2 text-stone-600">
                Advanced: upload your own price history (HA export format, or{' '}
                <code>timestamp,importPricePerKwh,exportPricePerKwh</code>).{' '}
                {draft.customPrices
                  ? `${draft.customPrices.length} custom price intervals loaded.`
                  : 'No custom prices loaded.'}
              </p>
              <div className="flex items-center gap-3">
                <select
                  value={priceMode}
                  onChange={(e) => setPriceMode(e.target.value as 'replace' | 'merge')}
                  className="rounded border border-stone-300 px-2 py-1 text-xs"
                >
                  <option value="replace">Replace existing</option>
                  <option value="merge">Merge with existing</option>
                </select>
                <button
                  onClick={() => priceFileRef.current?.click()}
                  className="rounded bg-stone-200 px-3 py-1 text-xs hover:bg-stone-300"
                >
                  Upload price CSV
                </button>
                <input
                  ref={priceFileRef}
                  type="file"
                  accept=".csv"
                  hidden
                  onChange={(e) => void handlePriceFile(e.target.files?.[0])}
                />
              </div>
            </div>
          )}

          <div className="flex items-end gap-3 border-t border-stone-200 pt-4">
            <label className="grow text-sm">
              <span className="mb-1 block text-stone-500">Change notes (what changed in this version?)</span>
              <input
                value={changeNotes}
                onChange={(e) => setChangeNotes(e.target.value)}
                placeholder="e.g. Updated peak rate to July 2026 pricing"
                className="w-full rounded border border-stone-300 px-3 py-1.5"
              />
            </label>
            <button
              onClick={() => void saveTariff(draft, changeNotes || undefined)}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
            >
              {draft.locked ? 'Save as new version' : 'Save'}
            </button>
          </div>

          {versions.length > 1 && (
            <div className="text-xs text-stone-500">
              <h4 className="mb-1 font-semibold text-stone-600">Version history</h4>
              <ul className="space-y-0.5">
                {versions.map((v) => (
                  <li key={v.version}>
                    v{v.version} — {formatDisplayDateTime(v.createdAt)}
                    {v.locked ? ' · locked' : ''}
                    {v.notes ? ` · ${v.notes}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : (
        <p className="text-sm text-stone-500">Select a tariff on the left, or create a new one.</p>
      )}
    </div>
  );
}
