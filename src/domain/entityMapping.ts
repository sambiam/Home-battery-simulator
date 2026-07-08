/**
 * Mapping between Home Assistant entity IDs and the app's standard internal
 * fields, plus auto-detection for well-known entities.
 *
 * The registry below (FIELD_DEFS) is the single source of truth for what a
 * field means, how it resamples, and which entity names auto-map to it.
 * Adding a new standard field = add one entry here plus its slot on
 * IntervalRow.
 */
import type { EntityMapping, ResampleKind, StandardField } from './schema';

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

export const FIELD_DEFS: FieldDef[] = [
  {
    field: 'importPricePerKwh',
    label: 'Import price',
    unit: '$/kWh',
    resample: 'locf',
    knownEntities: ['sensor.50_cambridge_terrace_general_price'],
    patterns: [/general_price$/, /import_price/, /buy_price/],
    required: false,
    description: 'Historical grid import (buy) price — used by wholesale tariffs.',
  },
  {
    field: 'exportPricePerKwh',
    label: 'Feed-in / export price',
    unit: '$/kWh',
    resample: 'locf',
    knownEntities: ['sensor.50_cambridge_terrace_feed_in_price'],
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
    label: 'Grid net power',
    unit: 'kW',
    resample: 'power',
    knownEntities: ['sensor.input_power', 'sensor.active_power'],
    patterns: [/input_power/, /active_power/, /grid_power/],
    required: false,
    description: 'Signed grid power meter — fallback for import/export when no cumulative meters exist.',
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
];

export const FIELD_DEF_BY_FIELD: ReadonlyMap<StandardField, FieldDef> = new Map(
  FIELD_DEFS.map((d) => [d.field, d]),
);

export function emptyMapping(): EntityMapping {
  return {
    assignments: {},
    batteryPowerConvention: 'positive-charge',
    gridNetPowerConvention: 'positive-import',
  };
}

/**
 * Suggest a mapping for the entities found in an upload. Exact known-entity
 * matches win; otherwise the first entity matching a pattern is used.
 */
export function autoDetectMapping(entityIds: string[]): EntityMapping {
  const mapping = emptyMapping();
  const available = new Set(entityIds);

  for (const def of FIELD_DEFS) {
    const exact = def.knownEntities.find((e) => available.has(e));
    if (exact) {
      mapping.assignments[def.field] = exact;
      continue;
    }
    for (const pattern of def.patterns) {
      const match = entityIds.find((e) => pattern.test(e));
      if (match) {
        mapping.assignments[def.field] = match;
        break;
      }
    }
  }
  return mapping;
}
