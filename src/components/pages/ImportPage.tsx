import { useEffect, useState } from 'react';
import FileUpload from '../FileUpload';
import EntityMapper from '../EntityMapper';
import DataSourceChooser from '../DataSourceChooser';
import WarningList from '../WarningList';
import BackupControls from '../BackupControls';
import { useAppStore } from '../../store/appStore';
import { versionKey } from '../../domain/schema';

export default function ImportPage() {
  const upload = useAppStore((s) => s.upload);
  const datasets = useAppStore((s) => s.datasets);
  const activeRef = useAppStore((s) => s.activeDatasetRef);
  const selectDataset = useAppStore((s) => s.selectDataset);
  const removeDataset = useAppStore((s) => s.removeDataset);
  const editDataset = useAppStore((s) => s.editDataset);
  const entityBatches = useAppStore((s) => s.entityBatches);
  const ensureEntityBatchesLoaded = useAppStore((s) => s.ensureEntityBatchesLoaded);
  const removeUploadBatch = useAppStore((s) => s.removeUploadBatch);
  const [wantsManualUpload, setWantsManualUpload] = useState(false);

  useEffect(() => {
    void ensureEntityBatchesLoaded();
  }, [ensureEntityBatchesLoaded]);

  const uploadedBatches = entityBatches.filter((b) => !b.isDefault);

  const activeMeta = datasets.find(
    (d) => activeRef && d.id === activeRef.id && d.version === activeRef.version,
  );

  const isFirstRun = datasets.length === 0;
  const showChooser = !upload && isFirstRun && !wantsManualUpload;
  const showFileUpload = !upload && (!isFirstRun || wantsManualUpload);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <BackupControls />
      </div>
      {showChooser && <DataSourceChooser onChooseUpload={() => setWantsManualUpload(true)} />}
      {showFileUpload && (
        <div className="space-y-2">
          {isFirstRun && (
            <button
              onClick={() => setWantsManualUpload(false)}
              className="text-sm text-stone-500 underline"
            >
              ‹ Back to data source options
            </button>
          )}
          <FileUpload />
        </div>
      )}
      {upload && <EntityMapper />}

      {datasets.length > 0 && (
        <section>
          <h3 className="mb-2 text-lg font-semibold">Saved datasets</h3>
          <ul className="space-y-2">
            {datasets.map((d) => {
              const isActive = activeRef && versionKey(d) === versionKey(activeRef);
              return (
                <li
                  key={versionKey(d)}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded border px-4 py-2 text-sm ${
                    isActive ? 'border-blue-400 bg-blue-50' : 'border-stone-200'
                  }`}
                >
                  <div>
                    <span className="font-medium">{d.name}</span>
                    <span className="ml-2 text-xs text-stone-500">
                      v{d.version}
                      {d.locked && ' · locked'} · {d.rowCount} intervals · {d.firstDate} → {d.lastDate} ·{' '}
                      {d.timezone}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {!isActive && (
                      <button
                        onClick={() => void selectDataset({ id: d.id, version: d.version })}
                        className="rounded bg-stone-200 px-3 py-1 text-xs hover:bg-stone-300"
                      >
                        Use
                      </button>
                    )}
                    <button
                      onClick={() => void editDataset({ id: d.id, version: d.version })}
                      disabled={!!upload}
                      className="rounded bg-stone-200 px-3 py-1 text-xs hover:bg-stone-300 disabled:opacity-50"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => void removeDataset({ id: d.id, version: d.version })}
                      className="rounded bg-red-100 px-3 py-1 text-xs text-red-700 hover:bg-red-200"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {activeMeta && activeMeta.warnings.length > 0 && (
            <div className="mt-3">
              <h4 className="mb-1 text-sm font-semibold">Active dataset warnings</h4>
              <WarningList warnings={activeMeta.warnings} />
            </div>
          )}
        </section>
      )}

      {uploadedBatches.length > 0 && (
        <section>
          <h3 className="mb-2 text-lg font-semibold">Previously uploaded sensors</h3>
          <p className="mb-2 text-sm text-stone-500">
            Entities from these uploads (and the default sample data) stay selectable in the entity
            mapping dropdowns for any future upload — no need to re-upload a file just to reuse one of
            its sensors.
          </p>
          <ul className="space-y-2">
            {uploadedBatches.map((b) => {
              const isActiveUpload = upload?.batchId === b.batchId;
              return (
                <li
                  key={b.batchId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-stone-200 px-4 py-2 text-sm"
                >
                  <div>
                    <span className="font-medium">{b.label}</span>
                    <span className="ml-2 text-xs text-stone-500">
                      {b.entityIds.length} entities · {b.totalRows} rows
                    </span>
                  </div>
                  {!isActiveUpload && (
                    <button
                      onClick={() => void removeUploadBatch(b.batchId)}
                      className="rounded bg-red-100 px-3 py-1 text-xs text-red-700 hover:bg-red-200"
                    >
                      Remove
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
