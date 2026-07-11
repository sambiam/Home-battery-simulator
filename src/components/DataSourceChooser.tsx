/** First-run prompt: use the bundled sample dataset, or upload your own HA export(s). */
import { useAppStore } from '../store/appStore';
import { DEFAULT_DATASET_DATE_RANGE_TEXT } from '../data/defaultDataset';

interface DataSourceChooserProps {
  onChooseUpload(): void;
}

export default function DataSourceChooser({ onChooseUpload }: DataSourceChooserProps) {
  const loadDefaultDataset = useAppStore((s) => s.loadDefaultDataset);
  const loadingDefault = useAppStore((s) => s.loadingDefault);

  return (
    <section className="rounded-lg border border-stone-200 bg-stone-50 p-8 text-center">
      <h3 className="mb-2 text-lg font-semibold">Get started</h3>
      <p className="mx-auto mb-6 max-w-xl text-sm text-stone-500">
        Backtesting needs a history of solar generation, house consumption, grid import/export and
        prices. Explore the app straight away with a bundled sample dataset, or upload your own Home
        Assistant history export.
      </p>
      <div className="flex flex-col gap-4 sm:flex-row">
        <button
          onClick={() => void loadDefaultDataset()}
          disabled={loadingDefault}
          className="flex-1 rounded-md border border-blue-300 bg-blue-50 px-6 py-4 text-left transition-colors hover:bg-blue-100 disabled:opacity-50"
        >
          <span className="block font-medium text-blue-900">
            {loadingDefault ? 'Loading sample data…' : 'Use default data'}
          </span>
          <span className="mt-1 block text-xs text-blue-800">
            A real household's data, {DEFAULT_DATASET_DATE_RANGE_TEXT}. Addresses and other identifying
            details have been removed.
          </span>
        </button>
        <button
          onClick={onChooseUpload}
          disabled={loadingDefault}
          className="flex-1 rounded-md border border-stone-300 bg-white px-6 py-4 text-left transition-colors hover:bg-stone-100 disabled:opacity-50"
        >
          <span className="block font-medium">Upload my own data</span>
          <span className="mt-1 block text-xs text-stone-500">
            Import your own Home Assistant history CSV export(s) and map your entities.
          </span>
        </button>
      </div>
    </section>
  );
}
