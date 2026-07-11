/**
 * Upgrades tariffs persisted under the pre-split bracket schema — a single
 * `brackets` list per TOU tariff with `importRate`/`exportRate` per bracket —
 * to the current shape (independent `importBrackets`/`exportBrackets`, each
 * bracket carrying one `rate`). Safe to call on already-current tariffs (a
 * no-op) so every read site can apply it unconditionally.
 */
import type { DayGroup, Tariff, TieredTariff, TimeOfUseTariff, TouBracket } from './schema';

interface LegacyTouBracket {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  days: DayGroup;
  months: number[];
  rate?: number;
  importRate?: number;
  exportRate?: number | null;
}

function normalizeBracket(b: LegacyTouBracket, fallbackRate: number): TouBracket {
  const rate =
    typeof b.rate === 'number' ? b.rate : typeof b.importRate === 'number' ? b.importRate : fallbackRate;
  return {
    id: b.id,
    name: b.name,
    startTime: b.startTime,
    endTime: b.endTime,
    days: b.days,
    months: b.months ?? [],
    rate,
  };
}

export function normalizeTariff(tariff: Tariff): Tariff {
  if (tariff.kind === 'timeOfUse') {
    const t = tariff as TimeOfUseTariff & { brackets?: LegacyTouBracket[] };
    if (Array.isArray(t.importBrackets) && Array.isArray(t.exportBrackets)) return tariff;
    const legacy = Array.isArray(t.brackets) ? t.brackets : [];
    const importBrackets = legacy.map((b) => normalizeBracket(b, t.defaultImportRate));
    const exportBrackets = legacy
      .filter((b) => typeof b.exportRate === 'number')
      .map((b) => normalizeBracket({ ...b, rate: b.exportRate! }, t.defaultExportRate));
    const { brackets: _legacyBrackets, ...rest } = t;
    return { ...rest, importBrackets, exportBrackets };
  }

  if (tariff.kind === 'tiered') {
    const t = tariff as TieredTariff & { brackets?: LegacyTouBracket[] };
    const legacy = Array.isArray(t.brackets) ? t.brackets : [];
    const needsNormalize = legacy.some((b) => typeof b.rate !== 'number');
    if (!needsNormalize && Array.isArray(t.brackets)) return tariff;
    return { ...t, brackets: legacy.map((b) => normalizeBracket(b, t.tier1Rate)) };
  }

  return tariff;
}
