/** Drag-and-drop / picker for Home Assistant history CSV exports. */
import { useCallback, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';

const MAX_FILES = 12;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_SIZE_BYTES = 100 * 1024 * 1024;

interface PendingFile {
  key: string;
  file: File;
  checked: boolean;
  tooLarge: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function FileUpload() {
  const parseFiles = useAppStore((s) => s.parseFiles);
  const parsing = useAppStore((s) => s.parsing);
  const [dragOver, setDragOver] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = useCallback((fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = [...fileList];
    if (incoming.length > MAX_FILES) {
      setSelectionError(`Select at most ${MAX_FILES} files at a time (you selected ${incoming.length}).`);
      return;
    }
    setSelectionError(null);
    setPending(
      incoming.map((file, i) => ({
        key: `${file.name}-${file.size}-${file.lastModified}-${i}`,
        file,
        checked: file.size <= MAX_FILE_SIZE_BYTES,
        tooLarge: file.size > MAX_FILE_SIZE_BYTES,
      })),
    );
  }, []);

  const toggle = (key: string) => {
    setPending((prev) => prev.map((p) => (p.key === key ? { ...p, checked: !p.checked } : p)));
  };

  const selected = pending.filter((p) => p.checked && !p.tooLarge);
  const selectedTotalBytes = selected.reduce((sum, p) => sum + p.file.size, 0);
  const overTotalLimit = selectedTotalBytes > MAX_TOTAL_SIZE_BYTES;

  const handleUpload = useCallback(async () => {
    if (selected.length === 0 || overTotalLimit) return;
    const files = await Promise.all(
      selected.map(async (p) => ({ name: p.file.name, content: await p.file.text() })),
    );
    await parseFiles(files);
    setPending([]);
  }, [selected, overTotalLimit, parseFiles]);

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center transition-colors ${
          dragOver ? 'border-blue-400 bg-blue-50' : 'border-stone-300 bg-stone-50'
        }`}
      >
        <p className="mb-1 font-medium">Drop Home Assistant history CSV file(s) here</p>
        <p className="mb-4 text-sm text-stone-500">
          Expected format: <code className="rounded bg-stone-200 px-1">entity_id,state,last_changed</code>{' '}
          — up to {MAX_FILES} files, {formatSize(MAX_FILE_SIZE_BYTES)} each, {formatSize(MAX_TOTAL_SIZE_BYTES)}{' '}
          total. You'll choose which selected files to include before anything is uploaded.
        </p>
        <button
          onClick={() => inputRef.current?.click()}
          className="rounded-md bg-stone-800 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
        >
          Choose files
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {selectionError && <p className="text-sm text-red-700">{selectionError}</p>}

      {pending.length > 0 && (
        <div className="rounded border border-stone-200 p-4">
          <h4 className="mb-2 text-sm font-semibold">
            Select files to upload ({selected.length}/{pending.length})
          </h4>
          <ul className="mb-3 max-h-56 space-y-1 overflow-auto text-sm">
            {pending.map((p) => (
              <li key={p.key} className="flex items-center justify-between gap-2">
                <label className="flex flex-1 items-center gap-2 truncate">
                  <input
                    type="checkbox"
                    checked={p.checked}
                    disabled={p.tooLarge}
                    onChange={() => toggle(p.key)}
                  />
                  <span className="truncate">{p.file.name}</span>
                </label>
                <span className={`shrink-0 text-xs ${p.tooLarge ? 'text-red-700' : 'text-stone-500'}`}>
                  {formatSize(p.file.size)}
                  {p.tooLarge && ` — exceeds ${formatSize(MAX_FILE_SIZE_BYTES)} limit`}
                </span>
              </li>
            ))}
          </ul>
          {overTotalLimit && (
            <p className="mb-2 text-sm text-red-700">
              Selected files total {formatSize(selectedTotalBytes)}, which exceeds the{' '}
              {formatSize(MAX_TOTAL_SIZE_BYTES)} limit. Deselect some files.
            </p>
          )}
          <div className="flex gap-3">
            <button
              onClick={() => void handleUpload()}
              disabled={parsing || selected.length === 0 || overTotalLimit}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {parsing
                ? 'Parsing CSV in background…'
                : `Upload ${selected.length} selected file${selected.length === 1 ? '' : 's'}`}
            </button>
            <button onClick={() => setPending([])} className="text-sm text-stone-500 underline">
              Clear selection
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
