/**
 * Maps uploaded Home Assistant entities onto the app's standard fields,
 * previews entity statistics, and builds the resampled 30-minute dataset.
 */
import { useMemo, useState } from 'react';
import { FIELD_DEFS, buildEntityPool, unitChoicesFor } from '../domain/entityMapping';
import type { StandardField } from '../domain/schema';
import { useAppStore } from '../store/appStore';
import { DEFAULT_DATASET_NAME } from '../data/defaultDataset';
import WarningList from './WarningList';
import FileUpload from './FileUpload';

export default function EntityMapper() {
  const upload = useAppStore((s) => s.upload);
  const entityBatches = useAppStore((s) => s.entityBatches);
  const setMapping = useAppStore((s) => s.setMapping);
  const clearUpload = useAppStore((s) => s.clearUpload);
  const buildDataset = useAppStore((s) => s.buildDataset);
  const building = useAppStore((s) => s.building);
  const timezone = useAppStore((s) => s.timezone);
  const setTimezone = useAppStore((s) => s.setTimezone);
  const [name, setName] = useState(
    upload?.isDefault ? DEFAULT_DATASET_NAME : (upload?.editingName ?? ''),
  );
  const [showAddFiles, setShowAddFiles] = useState(false);

  // Group the full entity pool by source so the dropdown can offer this
  // upload's own entities, any previously uploaded ones, and the default
  // dataset's entities side by side, labelled by where each came from.
  const groupedOptions = useMemo(() => {
    if (!upload) return [];
    const pool = buildEntityPool(entityBatches, upload.batchId);
    const byBatch = new Map<string, { label: string; isDefault: boolean; options: typeof pool }>();
    for (const opt of pool) {
      let group = byBatch.get(opt.batchId);
      if (!group) {
        group = { label: opt.sourceLabel, isDefault: opt.isDefault, options: [] };
        byBatch.set(opt.batchId, group);
      }
      group.options.push(opt);
    }
    return [...byBatch.entries()].map(([batchId, group]) => ({
      batchId,
      label:
        batchId === upload.batchId
          ? `${group.label} (this upload)`
          : group.isDefault
            ? `${group.label} (default)`
            : group.label,
      options: group.options,
    }));
  }, [entityBatches, upload]);

  if (!upload) return null;
  const { mapping, stats } = upload;
  const isEditing = Boolean(upload.editingRef);

  const assign = (field: StandardField, entityKey: string) => {
    const assignments = { ...mapping.assignments };
    if (entityKey === '') delete assignments[field];
    else assignments[field] = entityKey;
    setMapping({ ...mapping, assignments });
  };

  const setUnit = (field: StandardField, unit: string) => {
    setMapping({ ...mapping, unitOverrides: { ...mapping.unitOverrides, [field]: unit } });
  };

  return (
    <div className="space-y-6">
      {isEditing && (
        <div className="rounded border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900">
          Editing <span className="font-medium">{upload.editingName}</span>. Change field mappings below,
          or add more files to bring in additional entities, then save.
        </div>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">Entities found ({stats.length})</h3>
          <button
            onClick={() => setShowAddFiles((v) => !v)}
            className="text-sm text-blue-700 underline"
          >
            {showAddFiles ? 'Cancel' : '+ Add more files'}
          </button>
        </div>
        {showAddFiles && (
          <div className="mb-4 rounded border border-stone-200 p-4">
            <FileUpload />
          </div>
        )}
        <div className="max-h-64 overflow-auto rounded border border-stone-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-stone-100 text-stone-500">
              <tr>
                <th className="px-3 py-2">Entity</th>
                <th className="px-3 py-2 text-right">Rows</th>
                <th className="px-3 py-2 text-right">Non-numeric</th>
                <th className="px-3 py-2">First (UTC)</th>
                <th className="px-3 py-2">Last (UTC)</th>
                <th className="px-3 py-2 text-right">Min</th>
                <th className="px-3 py-2 text-right">Max</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.entityId} className="border-t border-stone-100">
                  <td className="px-3 py-1.5 font-mono">{s.entityId}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{s.rowCount}</td>
                  <td className={`px-3 py-1.5 text-right tabular-nums ${s.nonNumericCount > 0 ? 'text-amber-700' : ''}`}>
                    {s.nonNumericCount}
                  </td>
                  <td className="px-3 py-1.5">{s.firstTimestamp?.slice(0, 16) ?? '—'}</td>
                  <td className="px-3 py-1.5">{s.lastTimestamp?.slice(0, 16) ?? '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{s.min?.toFixed(3) ?? '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{s.max?.toFixed(3) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2">
          <WarningList warnings={upload.warnings} />
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-lg font-semibold">Map entities to standard fields</h3>
        <p className="mb-3 text-sm text-stone-500">
          Known entities were detected automatically — adjust anything that looks wrong. Unmapped fields
          are simply unavailable to strategies. For grid import/export, one signed power sensor covers
          both directions — assign it to "Grid net power" below and set the sign convention to match. If
          a sensor reports in a different unit than expected (e.g. Watts instead of kW, a very common
          Home Assistant default), pick the matching unit alongside it.
        </p>
        <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
          {FIELD_DEFS.map((def) => {
            const unitChoices = unitChoicesFor(def.unit);
            return (
              <label key={def.field} className="flex items-center justify-between gap-2 text-sm">
                <span title={def.description} className="w-[40%] truncate">
                  {def.label}
                  {def.unit && <span className="ml-1 text-xs text-stone-400">({def.unit})</span>}
                </span>
                <select
                  value={mapping.assignments[def.field] ?? ''}
                  onChange={(e) => assign(def.field, e.target.value)}
                  className="min-w-0 flex-1 rounded border border-stone-300 px-2 py-1 text-xs"
                >
                  <option value="">— not mapped —</option>
                  {groupedOptions.map((group) => (
                    <optgroup key={group.batchId} label={group.label}>
                      {group.options.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.entityId}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {unitChoices && (
                  <select
                    value={mapping.unitOverrides?.[def.field] ?? unitChoices[0]!.value}
                    onChange={(e) => setUnit(def.field, e.target.value)}
                    title="Unit the raw sensor actually reports, if different from the standard unit"
                    className="w-20 shrink-0 rounded border border-stone-300 px-1 py-1 text-xs"
                  >
                    {unitChoices.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-6 text-sm">
          <label className="flex items-center gap-2">
            Battery power sign
            <select
              value={mapping.batteryPowerConvention}
              onChange={(e) =>
                setMapping({ ...mapping, batteryPowerConvention: e.target.value as never })
              }
              className="rounded border border-stone-300 px-2 py-1 text-xs"
            >
              <option value="positive-charge">positive = charging</option>
              <option value="positive-discharge">positive = discharging</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            Grid net power sign
            <select
              value={mapping.gridNetPowerConvention}
              onChange={(e) =>
                setMapping({ ...mapping, gridNetPowerConvention: e.target.value as never })
              }
              className="rounded border border-stone-300 px-2 py-1 text-xs"
            >
              <option value="positive-import">positive = importing</option>
              <option value="positive-export">positive = exporting</option>
            </select>
          </label>
        </div>
      </section>

      <section className="flex flex-wrap items-end gap-4 border-t border-stone-200 pt-4">
        <label className="text-sm">
          <span className="mb-1 block text-stone-500">Dataset name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Winter 2025 export"
            className="w-64 rounded border border-stone-300 px-3 py-1.5"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-stone-500">Timezone</span>
          <input
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-56 rounded border border-stone-300 px-3 py-1.5"
          />
        </label>
        <button
          onClick={() => void buildDataset(name)}
          disabled={building}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
        >
          {building ? 'Resampling to 30-minute grid…' : isEditing ? 'Save changes' : 'Build dataset'}
        </button>
        <button onClick={() => void clearUpload()} className="text-sm text-stone-500 underline">
          {isEditing ? 'Discard changes' : 'Discard upload'}
        </button>
      </section>
    </div>
  );
}
