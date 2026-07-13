/**
 * "Definitions & formulas" reference for the Strategies tab — a glossary of
 * every condition field plus, where relevant, the formula behind it and the
 * derived-field constants that tune it (the same constants edited in the
 * strategy's "Derived-field constants" section).
 */
import { useMemo, useState } from 'react';
import type { ConditionField, SimulationConstants } from '../domain/schema';
import { CONDITION_REGISTRY } from '../domain/conditionRegistry';
import { GLOSSARY } from '../domain/glossary';
import Modal from './Modal';

const CONSTANT_LABELS: Partial<Record<keyof SimulationConstants, { label: string; unit?: string; step?: number }>> = {
  socToKwhMultiplier: { label: 'SOC→kWh multiplier', step: 0.01 },
  overnightUseCoefficient: { label: 'Overnight coefficient', step: 0.01 },
  overnightUseExponent: { label: 'Overnight exponent', step: 0.001 },
  overnightUseCapKwh: { label: 'Overnight cap', unit: 'kWh' },
  overnightTargetTime: { label: 'Overnight target time' },
  emergencyReserveKwh: { label: 'Emergency reserve', unit: 'kWh' },
  evTargetKwh: { label: 'EV target', unit: 'kWh' },
};

interface GlossaryModalProps {
  onClose(): void;
  constants: SimulationConstants;
  onConstantsChange(patch: Partial<SimulationConstants>): void;
}

export default function GlossaryModal({ onClose, constants, onConstantsChange }: GlossaryModalProps) {
  const [openFormula, setOpenFormula] = useState<ConditionField | null>(null);

  const grouped = useMemo(() => {
    const byCategory = new Map<string, ConditionField[]>();
    for (const field of Object.keys(CONDITION_REGISTRY) as ConditionField[]) {
      const category = CONDITION_REGISTRY[field].category;
      const list = byCategory.get(category) ?? [];
      list.push(field);
      byCategory.set(category, list);
    }
    return [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, []);

  return (
    <Modal title="Definitions & formulas" onClose={onClose} widthClassName="max-w-3xl">
      <p className="mb-4 text-sm text-stone-500">
        A glossary of every condition strategies can check, and — where relevant — the formula used to
        calculate it. Editable constants below are the same "Derived-field constants" used elsewhere in
        the strategy editor: changes here apply once you save the strategy.
      </p>
      <div className="space-y-6">
        {grouped.map(([category, fields]) => (
          <section key={category}>
            <h3 className="mb-2 text-sm font-semibold text-stone-700">{category}</h3>
            <dl className="space-y-2">
              {fields.map((field) => {
                const def = CONDITION_REGISTRY[field];
                const entry = GLOSSARY[field];
                const isOpen = openFormula === field;
                return (
                  <div key={field} className="rounded border border-stone-200 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <dt className="text-sm font-medium">
                          {def.displayName}
                          {def.unit && (
                            <span className="ml-1 text-xs font-normal text-stone-400">({def.unit})</span>
                          )}
                        </dt>
                        <dd className="mt-0.5 text-xs text-stone-600">
                          {entry?.description ?? 'No description available.'}
                        </dd>
                      </div>
                      {entry?.formula && (
                        <button
                          onClick={() => setOpenFormula(isOpen ? null : field)}
                          className="shrink-0 rounded bg-stone-100 px-2.5 py-1 text-xs font-medium hover:bg-stone-200"
                        >
                          {isOpen ? 'Hide formula' : 'Formula'}
                        </button>
                      )}
                    </div>
                    {isOpen && entry?.formula && (
                      <div className="mt-3 space-y-3 border-t border-stone-100 pt-3">
                        <pre className="whitespace-pre-wrap rounded bg-stone-50 p-2 font-mono text-xs text-stone-700">
                          {entry.formula.text}
                        </pre>
                        {entry.formula.editableConstants && entry.formula.editableConstants.length > 0 && (
                          <div className="flex flex-wrap gap-3">
                            {entry.formula.editableConstants.map((key) => {
                              const meta = CONSTANT_LABELS[key];
                              if (!meta) return null;
                              const value = constants[key];
                              return (
                                <label key={key} className="text-xs">
                                  <span className="mb-0.5 block text-stone-500">
                                    {meta.label}
                                    {meta.unit && ` (${meta.unit})`}
                                  </span>
                                  {typeof value === 'string' ? (
                                    <input
                                      value={value}
                                      onChange={(e) =>
                                        onConstantsChange({ [key]: e.target.value } as Partial<SimulationConstants>)
                                      }
                                      className="w-24 rounded border border-stone-300 px-2 py-1"
                                    />
                                  ) : (
                                    <input
                                      type="number"
                                      step={meta.step ?? 0.1}
                                      value={value}
                                      onChange={(e) =>
                                        onConstantsChange({
                                          [key]: Number(e.target.value),
                                        } as Partial<SimulationConstants>)
                                      }
                                      className="w-24 rounded border border-stone-300 px-2 py-1"
                                    />
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
