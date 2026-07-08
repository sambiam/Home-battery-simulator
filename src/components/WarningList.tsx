import type { DataWarning } from '../domain/schema';

const STYLES: Record<DataWarning['severity'], string> = {
  info: 'border-blue-200 bg-blue-50 text-blue-800',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  error: 'border-red-300 bg-red-50 text-red-800',
};

export default function WarningList({ warnings }: { warnings: DataWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <ul className="space-y-1">
      {warnings.map((w, i) => (
        <li key={i} className={`rounded border px-3 py-1.5 text-xs ${STYLES[w.severity]}`}>
          <span className="font-semibold uppercase">{w.severity}</span> — {w.message}
        </li>
      ))}
    </ul>
  );
}
