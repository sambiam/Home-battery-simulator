/** Drag-and-drop / picker for Home Assistant history CSV exports. */
import { useCallback, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';

export default function FileUpload() {
  const parseFiles = useAppStore((s) => s.parseFiles);
  const parsing = useAppStore((s) => s.parsing);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const files = await Promise.all(
        [...fileList].map(async (file) => ({ name: file.name, content: await file.text() })),
      );
      await parseFiles(files);
    },
    [parseFiles],
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void handleFiles(e.dataTransfer.files);
      }}
      className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center transition-colors ${
        dragOver ? 'border-blue-400 bg-blue-50' : 'border-stone-300 bg-stone-50'
      }`}
    >
      <p className="mb-1 font-medium">
        {parsing ? 'Parsing CSV in background…' : 'Drop Home Assistant history CSV file(s) here'}
      </p>
      <p className="mb-4 text-sm text-stone-500">
        Expected format: <code className="rounded bg-stone-200 px-1">entity_id,state,last_changed</code> —
        multiple files are merged.
      </p>
      <button
        onClick={() => inputRef.current?.click()}
        disabled={parsing}
        className="rounded-md bg-stone-800 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
      >
        Choose files
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        onChange={(e) => void handleFiles(e.target.files)}
      />
    </div>
  );
}
