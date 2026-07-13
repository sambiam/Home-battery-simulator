import { useState, type ReactNode } from 'react';
import { useAppStore } from '../store/appStore';
import Tabs from './Tabs';
import TimezonePicker from './TimezonePicker';

export type PageId = 'import' | 'tariffs' | 'strategies' | 'ev' | 'results' | 'compare';

const PAGES: { id: PageId; label: string }[] = [
  { id: 'import', label: 'Data Import' },
  { id: 'tariffs', label: 'Tariffs' },
  { id: 'strategies', label: 'Strategies' },
  { id: 'ev', label: 'EV Simulation' },
  { id: 'results', label: 'Results' },
  { id: 'compare', label: 'Compare' },
];

interface LayoutProps {
  page: PageId;
  onNavigate(page: PageId): void;
  children: ReactNode;
}

export default function Layout({ page, onNavigate, children }: LayoutProps) {
  const error = useAppStore((s) => s.error);
  const setError = useAppStore((s) => s.setError);
  const timezone = useAppStore((s) => s.timezone);
  const setTimezone = useAppStore((s) => s.setTimezone);
  const [showTimezonePicker, setShowTimezonePicker] = useState(false);
  const datasets = useAppStore((s) => s.datasets);
  const activeRef = useAppStore((s) => s.activeDatasetRef);
  const activeDataset = datasets.find(
    (d) => activeRef && d.id === activeRef.id && d.version === activeRef.version,
  );

  return (
    <div className="mx-auto min-h-screen max-w-7xl px-4 py-6">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Home Battery Simulator</h1>
          <p className="text-sm text-stone-500">
            Backtest electricity plans &amp; battery automations against your Home Assistant history —
            everything stays in your browser.
          </p>
        </div>
        <div className="text-right text-xs text-stone-500">
          <div className="flex items-center justify-end gap-1.5">
            <span>Timezone: {timezone}</span>
            <button
              onClick={() => setShowTimezonePicker(true)}
              className="rounded bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600 hover:bg-stone-200"
            >
              Change
            </button>
          </div>
          <div>
            {activeDataset
              ? `Dataset: ${activeDataset.name} v${activeDataset.version} (${activeDataset.firstDate} → ${activeDataset.lastDate})`
              : 'No dataset selected'}
          </div>
        </div>
      </header>

      {showTimezonePicker && (
        <TimezonePicker
          current={timezone}
          onClose={() => setShowTimezonePicker(false)}
          onSelect={(tz) => setTimezone(tz)}
        />
      )}

      {error && (
        <div className="mb-4 flex items-start justify-between rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="ml-4 font-bold" aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}

      <Tabs tabs={PAGES} activeId={page} onSelect={(id) => onNavigate(id as PageId)} />
      <main className="rounded-b-md border border-t-0 border-stone-300 bg-white p-6">{children}</main>
    </div>
  );
}
