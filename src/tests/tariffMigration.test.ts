import { describe, expect, it } from 'vitest';
import { normalizeTariff } from '../domain/tariffMigration';
import { createTariffPricer } from '../domain/tariffEngine';
import type { Tariff, TieredTariff, TimeOfUseTariff } from '../domain/schema';

const TZ = 'Australia/Adelaide';
const MONDAY_NOON = Date.UTC(2025, 5, 2, 2, 30);

function ctx(epochMs: number) {
  return {
    epochMs,
    timezone: TZ,
    datasetImportPrice: null,
    datasetExportPrice: null,
    importedTodayKwh: 0,
  };
}

describe('normalizeTariff', () => {
  it('upgrades a pre-split TOU tariff (single brackets list with importRate/exportRate)', () => {
    const legacy = {
      id: 't1',
      version: 1,
      name: 'Legacy TOU',
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      locked: false,
      kind: 'timeOfUse',
      dailySupplyCharge: 1,
      defaultImportRate: 0.3,
      defaultExportRate: 0.05,
      brackets: [
        {
          id: 'peak',
          name: 'Peak',
          startTime: '15:00',
          endTime: '22:00',
          days: 'all',
          months: [],
          importRate: 0.5,
          exportRate: 0.12,
        },
        {
          id: 'off',
          name: 'Off-peak',
          startTime: '22:00',
          endTime: '15:00',
          days: 'all',
          months: [],
          importRate: 0.2,
          exportRate: null,
        },
      ],
    } as unknown as Tariff;

    const normalized = normalizeTariff(legacy) as TimeOfUseTariff;
    expect(normalized.importBrackets).toHaveLength(2);
    expect(normalized.importBrackets[0]!.rate).toBeCloseTo(0.5, 6);
    expect(normalized.exportBrackets).toHaveLength(1);
    expect(normalized.exportBrackets[0]!.rate).toBeCloseTo(0.12, 6);

    // The tariff engine must accept the normalized shape without throwing.
    const pricer = createTariffPricer(normalized);
    expect(pricer.importCost(1, ctx(MONDAY_NOON)).rate).toBeGreaterThan(0);
    expect(() => pricer.exportRevenue(1, ctx(MONDAY_NOON))).not.toThrow();
  });

  it('is a no-op for an already-current TOU tariff', () => {
    const current: TimeOfUseTariff = {
      id: 't2',
      version: 1,
      name: 'Current TOU',
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      locked: false,
      kind: 'timeOfUse',
      dailySupplyCharge: 1,
      defaultImportRate: 0.3,
      defaultExportRate: 0.05,
      importBrackets: [],
      exportBrackets: [],
    };
    expect(normalizeTariff(current)).toBe(current);
  });

  it('upgrades a pre-split tiered tariff bracket (importRate -> rate)', () => {
    const legacy = {
      id: 't3',
      version: 1,
      name: 'Legacy tiered',
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      locked: false,
      kind: 'tiered',
      dailySupplyCharge: 1,
      tier1DailyAllowanceKwh: 10,
      tier1Rate: 0.3,
      tier2Rate: 0.4,
      exportRate: 0.05,
      touMode: 'replaceBase',
      brackets: [
        {
          id: 'day',
          name: 'Day',
          startTime: '07:00',
          endTime: '22:00',
          days: 'all',
          months: [],
          importRate: 0.25,
          exportRate: null,
        },
      ],
    } as unknown as Tariff;

    const normalized = normalizeTariff(legacy) as TieredTariff;
    expect(normalized.brackets[0]!.rate).toBeCloseTo(0.25, 6);
    expect(() => createTariffPricer(normalized).importCost(1, ctx(MONDAY_NOON))).not.toThrow();
  });
});
