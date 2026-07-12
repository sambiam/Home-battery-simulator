/**
 * Mapping between Home Assistant entity IDs and the app's standard internal
 * fields, plus auto-detection for well-known entities.
 *
 * The registry below (FIELD_DEFS) is the single source of truth for what a
 * field means, how it resamples, and which entity names auto-map to it.
 * Adding a new standard field = add one entry here plus its slot on
 * IntervalRow.
 */
import type { EntityBatchInfo, EntityMapping, ResampleKind, StandardField } from './schema';

export interface FieldDef {
  field: StandardField;
  label: string;
  unit: string;
  resample: ResampleKind;
  /** Exact entity ids that auto-map to this field, in preference order. */
  knownEntities: string[];
  /** Regex fallbacks tried when no exact known entity matches. */
  patterns: RegExp[];
  required: boolean;
  description: string;
}

export const FIELD_DEFS: FieldDef[] = ([
  {
    field: 'importPricePerKwh',
    label: 'Import price',
    unit: '$/kWh',
    resample: 'locf',
    knownEntities: ['sensor.general_price'],
    patterns: [/general_price$/, /import_price/, /buy_price/],
    required: false,
    description: 'Historical grid import (buy) price — used by wholesale tariffs.',
  },
  {
    field: 'exportPricePerKwh',
    label: 'Feed-in / export price',
    unit: '$/kWh',
    resample: 'locf',
    knownEntities: ['sensor.feed_in_price'],
    patterns: [/feed_in_price$/, /export_price/, /sell_price/],
    required: false,
    description: 'Historical feed-in (sell) price — used by wholesale tariffs.',
  },
  {
    field: 'houseLoadKw',
    label: 'House load power',
    unit: 'kW',
    resample: 'power',
    knownEntities: ['sensor.house_consumption'],
    patterns: [/house_consumption/, /house_load/, /load_power/],
    required: false,
    description: 'Instantaneous household consumption. Enables full battery re-simulation.',
  },
  {
    field: 'solarKw',
    label: 'Solar power',
    unit: 'kW',
    resample: 'power',
    knownEntities: ['sensor.pv_power', 'sensor.solar_power'],
    patterns: [/pv_power/, /solar_power/],
    required: false,
    description: 'Instantaneous solar generation.',
  },
  {
    field: 'batterySocPercent',
    label: 'Battery state of charge',
    unit: '%',
    resample: 'locf',
    knownEntities: ['sensor.battery_state_of_charge'],
    patterns: [/state_of_charge/, /battery_soc/],
    required: false,
    description: 'Recorded battery SOC — used to seed the simulated battery.',
  },
  {
    field: 'batteryPowerKw',
    label: 'Battery power',
    unit: 'kW',
    resample: 'power',
    knownEntities: ['sensor.battery_power'],
    patterns: [/battery_power/],
    required: false,
    description: 'Recorded battery charge/discharge power (sign convention configurable).',
  },
  {
    field: 'gridImportKwh',
    label: 'Grid import energy (cumulative)',
    unit: 'kWh',
    resample: 'cumulative',
    knownEntities: [
      'sensor.today_energy_import',
      'sensor.total_energy_import',
      'sensor.meter_total_energy_import',
    ],
    patterns: [/energy_import/, /import_energy/],
    required: false,
    description: 'Cumulative import meter. Interval deltas become billed import kWh.',
  },
  {
    field: 'gridExportKwh',
    label: 'Grid export energy (cumulative)',
    unit: 'kWh',
    resample: 'cumulative',
    knownEntities: [
      'sensor.today_energy_export',
      'sensor.total_energy_export',
      'sensor.meter_total_energy_export',
    ],
    patterns: [/energy_export/, /export_energy/],
    required: false,
    description: 'Cumulative export meter. Interval deltas become credited export kWh.',
  },
  {
    field: 'gridNetPowerKw',
    label: 'Grid import/export power (signed)',
    unit: 'kW',
    resample: 'power',
    knownEntities: ['sensor.input_power', 'sensor.active_power'],
    patterns: [/input_power/, /active_power/, /grid_power/],
    required: false,
    description:
      'One sensor covers both import and export — set the sign convention below to say which sign means import. Fallback for import/export when no cumulative meters exist.',
  },
  {
    field: 'solarForecastRemainingKwh',
    label: 'Solar forecast remaining today',
    unit: 'kWh',
    resample: 'locf',
    knownEntities: ['sensor.solcast_pv_forecast_forecast_remaining_today'],
    patterns: [/forecast_remaining_today/],
    required: false,
    description: 'Solcast remaining-today forecast, used by shortfall/spare-energy fields.',
  },
  {
    field: 'solarForecastTodayKwh',
    label: 'Solar forecast today',
    unit: 'kWh',
    resample: 'locf',
    knownEntities: ['sensor.solcast_pv_forecast_forecast_today'],
    patterns: [/forecast_today$/],
    required: false,
    description: 'Solcast total forecast for today.',
  },
  {
    field: 'solarForecastTomorrowKwh',
    label: 'Solar forecast tomorrow',
    unit: 'kWh',
    resample: 'locf',
    knownEntities: ['sensor.solcast_pv_forecast_forecast_tomorrow'],
    patterns: [/forecast_tomorrow$/],
    required: false,
    description: 'Solcast total forecast for tomorrow.',
  },
  {
    field: 'actualHvacPowerKw',
    label: 'Reverse-cycle AC power',
    unit: 'kW',
    resample: 'power',
    knownEntities: ['sensor.air_conditioner_power'],
    patterns: [/air.*condition.*power/, /reverse.*cycle.*power/, /ac_power$/],
    required: false,
    description: 'AC-only electrical power. Used as a perfect HVAC forecast proxy and not added again to whole-site house load.',
  },
  {
    field: 'predictedHeatingCoolingKwh',
    label: 'Predicted heating/cooling',
    unit: 'kWh',
    resample: 'locf',
    knownEntities: ['sensor.predicted_heating_and_cooling'],
    patterns: [/predicted_heating_and_cooling$/],
    required: false,
    description: 'Predicted HVAC energy for the current period.',
  },
  {
    field: 'predictedHeatingCoolingTodayKwh',
    label: 'Predicted heating/cooling today',
    unit: 'kWh',
    resample: 'locf',
    knownEntities: ['sensor.predicted_heating_and_cooling_today'],
    patterns: [/predicted_heating_and_cooling_today$/],
    required: false,
    description: 'Predicted HVAC energy for the rest of today.',
  },
  {
    field: 'predictedHeatingCoolingSolarHoursKwh',
    label: 'Predicted heating/cooling (solar hours)',
    unit: 'kWh',
    resample: 'locf',
    knownEntities: ['sensor.predicted_heating_and_cooling_solar_hours'],
    patterns: [/predicted_heating_and_cooling_solar_hours$/],
    required: false,
    description: 'Predicted HVAC energy during solar-generation hours.',
  },
  {
    field: 'evBatteryLevelPercent',
    label: 'EV battery level (optional)',
    unit: '%',
    resample: 'locf',
    knownEntities: [],
    patterns: [/tesla.*battery_level/, /ev_battery/],
    required: false,
    description: 'Optional EV battery level; reserves charging energy in the energy budget.',
  },
] as FieldDef[]).filter((definition) => definition.field !== 'batterySocPercent');

export const FIELD_DEF_BY_FIELD: ReadonlyMap<StandardField, FieldDef> = new Map(
  FIELD_DEFS.map((d) => [d.field, d]),
);

export function emptyMapping(): EntityMapping {
  return {
    assignments: {},
    batteryPowerConvention: 'positive-charge',
    gridNetPowerConvention: 'positive-import',
    unitOverrides: {},
  };
}

export interface UnitChoice {
  /** Stored in EntityMapping.unitOverrides. */
  value: string;
  label: string;
  /** Multiplier applied to raw sensor values to reach the field's standard unit. */
  scale: number;
}

/**
 * Common unit mismatches between Home Assistant sensors and this app's
 * standard fields (HA power sensors are conventionally Watts, not kW; some
 * price integrations report cents rather than dollars). Returns null for
 * units with no plausible alternative (e.g. percent).
 */
export function unitChoicesFor(standardUnit: string): UnitChoice[] | null {
  switch (standardUnit) {
    case 'kW':
      return [
        { value: 'kW', label: 'kW', scale: 1 },
        { value: 'W', label: 'W', scale: 0.001 },
      ];
    case 'kWh':
      return [
        { value: 'kWh', label: 'kWh', scale: 1 },
        { value: 'Wh', label: 'Wh', scale: 0.001 },
      ];
    case '$/kWh':
      return [
        { value: '$/kWh', label: '$/kWh', scale: 1 },
        { value: 'c/kWh', label: 'c/kWh', scale: 0.01 },
      ];
    default:
      return null;
  }
}

/** Scale factor for a field given the user's chosen unit override (1 = no conversion). */
export function unitScaleFor(def: FieldDef, selection: string | undefined): number {
  const choices = unitChoicesFor(def.unit);
  if (!choices) return 1;
  return choices.find((c) => c.value === selection)?.scale ?? 1;
}

// ---------------------------------------------------------------------------
// Entity pooling across sources (default dataset + every uploaded batch)
// ---------------------------------------------------------------------------

const ENTITY_KEY_SEPARATOR = '::';

/** Encode a (batch, entity) pair into the string stored in EntityMapping.assignments. */
export function composeEntityKey(batchId: string, entityId: string): string {
  return `${batchId}${ENTITY_KEY_SEPARATOR}${entityId}`;
}

/** Decode a qualified entity key back into its batch and entity id. Returns null for malformed/legacy keys. */
export function parseEntityKey(key: string): { batchId: string; entityId: string } | null {
  const i = key.indexOf(ENTITY_KEY_SEPARATOR);
  if (i === -1) return null;
  return { batchId: key.slice(0, i), entityId: key.slice(i + ENTITY_KEY_SEPARATOR.length) };
}

export interface EntityOption {
  /** Value stored in EntityMapping.assignments — composeEntityKey(batchId, entityId). */
  key: string;
  batchId: string;
  entityId: string;
  sourceLabel: string;
  isDefault: boolean;
}

/**
 * Flatten every pooled batch's entities into selectable options, one per
 * (batch, entity) pair — so the same entity_id from two different batches
 * shows up as two distinct, separately-labelled options. When `preferredBatchId`
 * is given (typically the batch just uploaded), its entities are ordered
 * first so auto-detection prefers the freshest data on ties.
 */
export function buildEntityPool(batches: EntityBatchInfo[], preferredBatchId?: string): EntityOption[] {
  const ordered = preferredBatchId
    ? [...batches].sort((a, b) =>
        a.batchId === preferredBatchId ? -1 : b.batchId === preferredBatchId ? 1 : 0,
      )
    : batches;
  const pool: EntityOption[] = [];
  for (const batch of ordered) {
    for (const entityId of batch.entityIds) {
      pool.push({
        key: composeEntityKey(batch.batchId, entityId),
        batchId: batch.batchId,
        entityId,
        sourceLabel: batch.label,
        isDefault: batch.isDefault,
      });
    }
  }
  return pool;
}

/**
 * Suggest a mapping from a pool of entities (see buildEntityPool). Exact
 * known-entity matches win; otherwise the first entity matching a pattern is
 * used. Earlier options in the pool win ties, so callers should order the
 * pool with their preferred/freshest batch first.
 */
export function autoDetectMapping(pool: EntityOption[]): EntityMapping {
  const mapping = emptyMapping();

  for (const def of FIELD_DEFS) {
    const exact = pool.find((opt) => def.knownEntities.includes(opt.entityId));
    if (exact) {
      mapping.assignments[def.field] = exact.key;
      continue;
    }
    for (const pattern of def.patterns) {
      const match = pool.find((opt) => pattern.test(opt.entityId));
      if (match) {
        mapping.assignments[def.field] = match.key;
        break;
      }
    }
  }
  return mapping;
}

/** Drop assignments whose qualified key no longer resolves in the given pool (e.g. its batch was removed). */
export function pruneMapping(mapping: EntityMapping, pool: EntityOption[]): EntityMapping {
  const validKeys = new Set(pool.map((opt) => opt.key));
  const assignments: Partial<Record<StandardField, string>> = {};
  for (const [field, key] of Object.entries(mapping.assignments) as [StandardField, string][]) {
    if (validKeys.has(key)) assignments[field] = key;
  }
  return { ...mapping, assignments };
}

/**
 * Combine a freshly auto-detected mapping with a previous in-progress one:
 * the previous mapping's per-field choices and conventions win (they reflect
 * a user's earlier decisions), while the fresh suggestion fills in any field
 * the previous mapping left unassigned.
 */
export function mergeMappings(suggested: EntityMapping, previous: EntityMapping | undefined): EntityMapping {
  if (!previous) return suggested;
  return {
    assignments: { ...suggested.assignments, ...previous.assignments },
    batteryPowerConvention: previous.batteryPowerConvention,
    gridNetPowerConvention: previous.gridNetPowerConvention,
    unitOverrides: { ...suggested.unitOverrides, ...previous.unitOverrides },
  };
}
