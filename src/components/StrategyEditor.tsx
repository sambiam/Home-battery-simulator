/**
 * Strategy editor with browser-style tabs: battery settings, derived-field
 * constants, tariff selection, and the rule list.
 */
import { useEffect, useState } from 'react';
import { DEFAULT_CONSTANTS, type RuleActionType, type Strategy } from '../domain/schema';
import { createVersionMeta } from '../domain/versioning';
import { newId } from '../domain/units';
import { useAppStore } from '../store/appStore';
import Tabs from './Tabs';
import RuleBuilder from './RuleBuilder';
import GlossaryModal from './GlossaryModal';
import { moveRuleToPriority, normalizeRulePriorities, removeRuleAndNormalize } from '../domain/rulePriority';
import { validateRules } from '../domain/automationValidation';
const HOME_ACTIONS:RuleActionType[]=['import','export','general','offGrid'];

function Num({
  label,
  value,
  onChange,
  step = 0.1,
  title,
}: {
  label: string;
  value: number;
  onChange(v: number): void;
  step?: number;
  title?: string;
}) {
  return (
    <label className="text-xs" title={title}>
      <span className="mb-0.5 block text-stone-500">{label}</span>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-28 rounded border border-stone-300 px-2 py-1"
      />
    </label>
  );
}

export default function StrategyEditor() {
  const strategies = useAppStore((s) => s.strategies);
  const tariffs = useAppStore((s) => s.tariffs);
  const saveStrategy = useAppStore((s) => s.saveStrategy);
  const duplicateStrategy = useAppStore((s) => s.duplicateStrategy);
  const removeStrategy = useAppStore((s) => s.removeStrategy);

  const [activeId, setActiveId] = useState<string | null>(strategies[0]?.id ?? null);
  const [draft, setDraft] = useState<Strategy | null>(null);
  const [changeNotes, setChangeNotes] = useState('');
  const [showConstants, setShowConstants] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);

  const active = strategies.find((s) => s.id === activeId) ?? strategies[0] ?? null;

  useEffect(() => {
    setDraft(active ? structuredClone(active) : null);
    setChangeNotes('');
  }, [active]);

  const patch = (p: Partial<Strategy>) => setDraft((d) => (d ? { ...d, ...p } : d));

  const addStrategy = () => {
    const s: Strategy = {
      ...createVersionMeta('New strategy'),
      tariffId: tariffs[0]?.id ?? '',
      tariffVersion: null,
      battery: draft?.battery ?? strategies[0]?.battery ?? ({} as Strategy['battery']),
      rules: [],
      mode: 'simulated',
      combineCompatibleRules: false,
      constants: draft?.constants ?? strategies[0]?.constants ?? ({} as Strategy['constants']),
    };
    void saveStrategy(s).then(() => setActiveId(s.id));
  };

  if (!draft) {
    return (
      <div>
        <div className="mb-3 flex items-start justify-between gap-3">
          <p className="text-sm text-stone-500">No strategies yet.</p>
          <button
            onClick={() => setShowGlossary(true)}
            className="shrink-0 rounded bg-stone-100 px-3 py-1.5 text-xs font-medium hover:bg-stone-200"
          >
            Definitions &amp; formulas
          </button>
        </div>
        <button onClick={addStrategy} className="rounded bg-blue-600 px-4 py-2 text-sm text-white">
          Create strategy
        </button>
        {showGlossary && (
          <GlossaryModal
            onClose={() => setShowGlossary(false)}
            constants={DEFAULT_CONSTANTS}
            onConstantsChange={() => {}}
          />
        )}
      </div>
    );
  }
  const validatedRules = validateRules(draft.rules);
  const structuralErrors = validatedRules.flatMap(r=>r.validation?.reasons.map(reason=>`${r.name}: ${reason}`)??[]);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <Tabs
          tabs={strategies.map((s) => ({
            id: s.id,
            label: s.name,
            badge: `v${s.version}${s.locked ? ' 🔒' : ''}`,
          }))}
          activeId={active?.id ?? null}
          onSelect={setActiveId}
          onAdd={addStrategy}
          addLabel="New strategy"
        />
        <button
          onClick={() => setShowGlossary(true)}
          className="mb-1 shrink-0 rounded bg-stone-100 px-3 py-1.5 text-xs font-medium hover:bg-stone-200"
        >
          Definitions &amp; formulas
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-stone-500">Strategy name</span>
          <input
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
            className="w-64 rounded border border-stone-300 px-3 py-1.5"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-stone-500">Tariff</span>
          <select
            value={draft.tariffId}
            onChange={(e) => patch({ tariffId: e.target.value, tariffVersion: null })}
            className="rounded border border-stone-300 px-2 py-1.5"
          >
            {tariffs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} (v{t.version})
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-stone-500">Mode</span>
          <select
            value={draft.mode}
            onChange={(e) => patch({ mode: e.target.value as Strategy['mode'] })}
            className="rounded border border-stone-300 px-2 py-1.5"
          >
            <option value="simulated">Simulated battery + rules</option>
            <option value="recorded">Baseline (replay recorded flows)</option>
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-xs text-stone-600">
          <input
            type="checkbox"
            checked={draft.combineCompatibleRules}
            onChange={(e) => patch({ combineCompatibleRules: e.target.checked })}
          />
          Combine compatible rules in one interval
        </label>
        <div className="ml-auto flex gap-2">
          <button
            onClick={() => void duplicateStrategy(draft)}
            className="rounded bg-stone-200 px-3 py-1.5 text-sm hover:bg-stone-300"
          >
            Duplicate
          </button>
          <button
            onClick={() => {
              void removeStrategy(draft.id);
              setActiveId(null);
            }}
            className="rounded bg-red-100 px-3 py-1.5 text-sm text-red-700 hover:bg-red-200"
          >
            Delete
          </button>
        </div>
      </div>

      {draft.mode === 'simulated' && (
        <>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Battery</h3>
            <div className="flex flex-wrap gap-3">
              <Num label="Capacity (kWh)" value={draft.battery.capacityKwh} onChange={(v) => patch({ battery: { ...draft.battery, capacityKwh: v } })} />
              <Num label="Starting SOC (%)" value={draft.battery.startingSocPercent ?? 50} onChange={(v) => patch({ battery: { ...draft.battery, startingSocPercent: v } })} />
              <Num label="Min SOC (%)" value={draft.battery.minSocPercent} onChange={(v) => patch({ battery: { ...draft.battery, minSocPercent: v } })} />
              <Num label="Max SOC (%)" value={draft.battery.maxSocPercent} onChange={(v) => patch({ battery: { ...draft.battery, maxSocPercent: v } })} />
              <Num label="Charge power (kW)" value={draft.battery.chargePowerKw} onChange={(v) => patch({ battery: { ...draft.battery, chargePowerKw: v } })} />
              <Num label="Discharge power (kW)" value={draft.battery.dischargePowerKw} onChange={(v) => patch({ battery: { ...draft.battery, dischargePowerKw: v } })} />
              <Num label="Round-trip efficiency (0-1)" step={0.01} value={draft.battery.roundTripEfficiency} onChange={(v) => patch({ battery: { ...draft.battery, roundTripEfficiency: v } })} />
              <Num label="Reserve (kWh)" value={draft.battery.reserveKwh} onChange={(v) => patch({ battery: { ...draft.battery, reserveKwh: v } })} title="Exports and self-consumption never take the battery below this." />
              <Num label="Site import limit (kW)" value={draft.battery.siteImportLimitKw ?? 20} onChange={(v) => patch({ battery: { ...draft.battery, siteImportLimitKw: v } })} />
              <Num label="Site export limit (kW)" value={draft.battery.siteExportLimitKw ?? 20} onChange={(v) => patch({ battery: { ...draft.battery, siteExportLimitKw: v } })} />
            </div>
          </section>

          <section>
            <button
              onClick={() => setShowConstants((v) => !v)}
              className="mb-2 text-sm font-semibold text-stone-700 hover:underline"
            >
              {showConstants ? '▾' : '▸'} Derived-field constants
            </button>
            {showConstants && (
              <div className="flex flex-wrap gap-3">
                <Num label="Battery capacity (kWh)" value={draft.constants.batteryCapacityKwh} onChange={(v) => patch({ constants: { ...draft.constants, batteryCapacityKwh: v } })} />
                <Num label="SOC→kWh multiplier" step={0.01} value={draft.constants.socToKwhMultiplier} onChange={(v) => patch({ constants: { ...draft.constants, socToKwhMultiplier: v } })} />
                <Num label="Reserve (kWh)" value={draft.constants.reserveKwh} onChange={(v) => patch({ constants: { ...draft.constants, reserveKwh: v } })} />
                <Num label="Emergency reserve (kWh)" value={draft.constants.emergencyReserveKwh} onChange={(v) => patch({ constants: { ...draft.constants, emergencyReserveKwh: v } })} />
                <Num label="Overnight coefficient" step={0.01} value={draft.constants.overnightUseCoefficient} onChange={(v) => patch({ constants: { ...draft.constants, overnightUseCoefficient: v } })} />
                <Num label="Overnight exponent" step={0.001} value={draft.constants.overnightUseExponent} onChange={(v) => patch({ constants: { ...draft.constants, overnightUseExponent: v } })} />
                <Num label="Overnight cap (kWh)" value={draft.constants.overnightUseCapKwh} onChange={(v) => patch({ constants: { ...draft.constants, overnightUseCapKwh: v } })} />
                <Num label="EV target (kWh)" value={draft.constants.evTargetKwh} onChange={(v) => patch({ constants: { ...draft.constants, evTargetKwh: v } })} />
                <label className="text-xs">
                  <span className="mb-0.5 block text-stone-500">Midday start</span>
                  <input value={draft.constants.middayStart} onChange={(e) => patch({ constants: { ...draft.constants, middayStart: e.target.value } })} className="w-20 rounded border border-stone-300 px-2 py-1" />
                </label>
                <label className="text-xs">
                  <span className="mb-0.5 block text-stone-500">Afternoon start</span>
                  <input value={draft.constants.afternoonStart} onChange={(e) => patch({ constants: { ...draft.constants, afternoonStart: e.target.value } })} className="w-20 rounded border border-stone-300 px-2 py-1" />
                </label>
                <label className="text-xs">
                  <span className="mb-0.5 block text-stone-500">Overnight target time</span>
                  <input value={draft.constants.overnightTargetTime} onChange={(e) => patch({ constants: { ...draft.constants, overnightTargetTime: e.target.value } })} className="w-20 rounded border border-stone-300 px-2 py-1" />
                </label>
              </div>
            )}
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Rules (priority order — lower first)</h3>
              <button
                onClick={() =>
                  patch({
                    rules: [
                      ...draft.rules,
                      {
                        id: newId('r'),
                        name: `Rule ${draft.rules.length + 1}`,
                        enabled: true,
                        priority: draft.rules.length + 1,
                        conditions: [],
                        action: { type: 'general', targetSocPercent: null },
                      },
                    ],
                  })
                }
                className="rounded bg-stone-200 px-3 py-1 text-xs hover:bg-stone-300"
              >
                + Add rule
              </button>
            </div>
            <div className="space-y-3">
              {[...draft.rules]
                .sort((a, b) => a.priority - b.priority)
                .map((rule) => (
                  <RuleBuilder
                    key={rule.id}
                    rule={rule}
                    allowedActions={HOME_ACTIONS}
                    ruleCount={draft.rules.length}
                    onPriorityChange={(priority) => patch({ rules: moveRuleToPriority(draft.rules, rule.id, priority) })}
                    onChange={(updated) =>
                      patch({ rules: draft.rules.map((r) => (r.id === updated.id ? updated : r)) })
                    }
                    onDelete={() => patch({ rules: removeRuleAndNormalize(draft.rules, rule.id) })}
                  />
                ))}
              {draft.rules.length === 0 && (
                <p className="text-xs text-stone-500">
                  No rules — the battery will simply self-consume (charge from excess solar, discharge to
                  cover load).
                </p>
              )}
            </div>
          </section>
        </>
      )}

      <div className="flex items-end gap-3 border-t border-stone-200 pt-4">
        {structuralErrors.length>0&&<div className="w-full text-xs text-red-600">{structuralErrors.map(e=><div key={e}>{e}</div>)}</div>}
        <label className="grow text-sm">
          <span className="mb-1 block text-stone-500">Change notes</span>
          <input
            value={changeNotes}
            onChange={(e) => setChangeNotes(e.target.value)}
            placeholder="What changed in this version?"
            className="w-full rounded border border-stone-300 px-3 py-1.5"
          />
        </label>
        <button
          disabled={structuralErrors.length>0}
          onClick={() => void saveStrategy({ ...draft, rules: normalizeRulePriorities(validatedRules) }, changeNotes || undefined)}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40"
        >
          {draft.locked ? 'Save as new version' : 'Save'}
        </button>
      </div>

      {showGlossary && (
        <GlossaryModal
          onClose={() => setShowGlossary(false)}
          constants={draft.constants}
          onConstantsChange={(p) => patch({ constants: { ...draft.constants, ...p } })}
        />
      )}
    </div>
  );
}
