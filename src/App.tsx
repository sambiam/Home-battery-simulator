import { useEffect, useState } from 'react';
import Layout, { type PageId } from './components/Layout';
import ImportPage from './components/pages/ImportPage';
import TariffEditor from './components/TariffEditor';
import StrategyEditor from './components/StrategyEditor';
import ResultsPage from './components/pages/ResultsPage';
import ComparePage from './components/pages/ComparePage';
import { useAppStore } from './store/appStore';
import EvPage from './components/pages/EvPage';

export default function App() {
  const [page, setPage] = useState<PageId>('import');
  const init = useAppStore((s) => s.init);
  const initialized = useAppStore((s) => s.initialized);

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <Layout page={page} onNavigate={setPage}>
      {!initialized ? (
        <p className="text-sm text-stone-500">Loading local database…</p>
      ) : page === 'import' ? (
        <ImportPage />
      ) : page === 'tariffs' ? (
        <TariffEditor />
      ) : page === 'strategies' ? (
        <StrategyEditor />
      ) : page === 'ev' ? (
        <EvPage />
      ) : page === 'results' ? (
        <ResultsPage />
      ) : (
        <ComparePage />
      )}
    </Layout>
  );
}
