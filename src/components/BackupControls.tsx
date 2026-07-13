/** Export/import the entire local database as a JSON file, for moving data between devices. */
import { useRef } from 'react';
import { useAppStore } from '../store/appStore';

export default function BackupControls() {
  const exportBackup = useAppStore((s) => s.exportBackup);
  const importBackup = useAppStore((s) => s.importBackup);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => void exportBackup()}
        className="rounded bg-stone-200 px-3 py-1.5 text-xs font-medium hover:bg-stone-300"
      >
        Export data
      </button>
      <button
        onClick={() => inputRef.current?.click()}
        className="rounded bg-stone-200 px-3 py-1.5 text-xs font-medium hover:bg-stone-300"
      >
        Import data
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (
            window.confirm(
              'Import will merge into your existing local data, overwriting any tariffs, strategies, datasets or simulation runs that share the same ID/version. Continue?',
            )
          ) {
            void importBackup(file);
          }
        }}
      />
    </div>
  );
}
