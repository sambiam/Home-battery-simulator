/**
 * Core domain types for the Home Battery Simulator.
 *
 * Everything in `src/domain/` is pure, framework-free TypeScript. The UI,
 * the Web Worker and the tests all consume these same types and functions,
 * which keeps the simulation logic independently testable and portable.
 */

// ---------------------------------------------------------------------------
// Versioning
// ---------------------------------------------------------------------------

/**
 * Common envelope for every versioned entity (tariffs, strategies, datasets,
 * battery configurations).
 *
 * - `id` is stable across versions of the same logical entity.
 * - `version` starts at 1 and increments monotonically.
 * - `locked` becomes true the moment a completed simulation references this
 *   exact version. Locked versions are immutable: editing one produces a new
 *   version instead of mutating history.
 * - `notes` describe what changed in this version relative to the previous.
 */
export interface VersionMeta {
  id: string;
  version: number;
  name: string;
  notes: string;
  createdAt: string; // ISO timestamp
  locked: boolean;
}

/** Composite key used to reference one exact version of an entity. */
export interface VersionRef {
  id: string;
  version: number;
}

export function versionKey(ref: VersionRef): string {
  return `${ref.id}@${ref.version}`;
}

// ---------------------------------------------------------------------------
// Simulation constants (derived-field tuning)
// ---------------------------------------------------------------------------

/**
 * Tunable constants used by the derived-field engine. These mirror the
 * hard-coded numbers in the original Home Assistant template sensors but are
 * user-configurable and snapshotted into every simulation result.
 */
export interface SimulationConstants {
  batteryCapacityKwh: number;
  /** kWh per 1% state of charge (capacity / 100 by convention). */
  socToKwhMultiplier: number;
  reserveKwh: number;
  emergencyReserveKwh: number;
  overnightUseCoefficient: number;
  overnightUseExponent: number;
  overnightUseCapKwh: number;
  /** "HH:mm" local time at which midday mode begins. */
  middayStart: string;
  /** "HH:mm" local time at which afternoon mode begins. */
  afternoonStart: string;
  /** "HH:mm" local target used for "hours until 8am" style calculations. */
  overnightTargetTime: string;
  /** Optional EV charging requirement subtracted from the energy budget. */
  evTargetKwh: number;
}

export const DEFAULT_CONSTANTS: SimulationConstants = {
  batteryCapacityKwh: 32,
  socToKwhMultiplier: 0.32,
  reserveKwh: 3.2,
  emergencyReserveKwh: 3,
  overnightUseCoefficient: 0.5,
  overnightUseExponent: 1.255958,
  overnightUseCapKwh: 15,
  middayStart: '08:00',
  afternoonStart: '15:00',
  overnightTargetTime: '08:00',
  evTargetKwh: 0,
};

// ---------------------------------------------------------------------------
// Interval data model
// ---------------------------------------------------------------------------

/** Fields derived once per interval from raw data + simulated battery state. */
export interface DerivedFields {
  socKwh: number;
  remainingToFullKwh: number;
  hoursUntil8am: number;
  overnightUseKwh: number;
  cappedOvernightUseKwh: number;
  batteryEnergyAboveReserveKwh: number;
  remainingSolarTodayKwh: number;
  solarShortfallKwh: number;
  spareEnergyKwh: number;
  remainingEnergyBudgetKwh: number;
  predictedSunsetSocPercent: number | null;
  predictedSunriseSocPercent: number | null;
  /** Rank 1 = cheapest import price of the local day. */
  importPriceRankDay: number | null;
  /** Rank 1 = highest export price of the local day. */
  exportPriceRankDay: number | null;
  /** Rank 1 = cheapest import price from this interval to end of day. */
  importPriceRankRemainingDay: number | null;
  /** Rank 1 = highest export price from this interval to end of day. */
  exportPriceRankRemainingDay: number | null;
  isMorning: boolean;
  isMiddayMode: boolean;
  isAfternoonMode: boolean;
  forecastBalance?: { horizon:string; targetBatteryEnergyKwh:number; currentBatteryEnergyKwh:number; batteryEnergyRequiredKwh:number; predictedSolarKwh:number; predictedBaseLoadKwh:number; predictedHvacKwh:number; committedEvKwh:number; otherFlexibleLoadKwh:number; solarShortfallKwh:number; spareEnergyKwh:number; sources:Record<string,string> };
}

/**
 * One 30-minute interval on the standard simulation grid. This is the wide,
 * resampled internal format that every raw Home Assistant export is
 * normalised into.
 */
export interface IntervalRow {
  /** Local ISO timestamp of the interval start (includes offset). */
  timestamp: string;
  /** Epoch milliseconds of the interval start (UTC instant). */
  epochMs: number;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** Index of this interval within its local day (0-47 on normal days). */
  intervalIndex: number;
  localTime?: string;
  weekday?: number;
  month?: number;
  predictedImportPricePerKwh?: number | null;
  predictedExportPricePerKwh?: number | null;
  houseLoadKw: number | null;
  solarKw: number | null;
  /** Explicit canonical aliases; populated during dataset construction/migration. */
  actualSolarGenerationKw?: number | null;
  predictedSolarGenerationKw?: number | null;
  predictedSolarSource?: 'uploaded_forecast' | 'perfect_forecast_proxy' | 'unavailable';
  underlyingHouseConsumptionKw?: number | null;
  actualHvacPowerKw?: number | null;
  predictedHvacEnergyKwh?: number | null;
  predictedHvacNext30MinutesKwh?: number | null;
  predictedHvacRemainingHorizonKwh?: number | null;
  predictedHvacSource?: 'uploaded_forecast' | 'perfect_forecast_proxy' | 'unavailable';
  batterySocPercent: number | null;
  batteryPowerKw: number | null;
  gridImportKwh: number;
  gridExportKwh: number;
  gridImportPowerKw?: number;
  gridExportPowerKw?: number;
  importPricePerKwh: number | null;
  exportPricePerKwh: number | null;
  solarForecastRemainingKwh: number | null;
  solarForecastTodayKwh: number | null;
  solarForecastTomorrowKwh: number | null;
  predictedHeatingCoolingKwh: number | null;
  predictedHeatingCoolingTodayKwh: number | null;
  predictedHeatingCoolingSolarHoursKwh: number | null;
  /** Optional EV battery level, used by the energy-budget calculation. */
  evBatteryLevelPercent: number | null;
}

/** Standard internal fields an uploaded entity can be mapped onto. */
export type StandardField =
  | 'houseLoadKw'
  | 'solarKw'
  | 'batterySocPercent'
  | 'batteryPowerKw'
  | 'gridImportKwh'
  | 'gridExportKwh'
  | 'gridImportPowerKw'
  | 'gridExportPowerKw'
  | 'gridNetPowerKw'
  | 'importPricePerKwh'
  | 'exportPricePerKwh'
  | 'solarForecastRemainingKwh'
  | 'solarForecastTodayKwh'
  | 'solarForecastTomorrowKwh'
  | 'predictedHeatingCoolingKwh'
  | 'actualHvacPowerKw'
  | 'predictedHeatingCoolingTodayKwh'
  | 'predictedHeatingCoolingSolarHoursKwh'
  | 'evBatteryLevelPercent';

/**
 * How a sensor's raw state history must be resampled onto the 30-minute grid:
 * - `locf`: last observation carried forward (prices, SOC, forecasts).
 * - `power`: time-weighted average of a step function (instantaneous kW).
 * - `cumulative`: monotonically increasing energy counter; interval deltas
 *   with meter-reset detection.
 */
export type ResampleKind = 'locf' | 'power' | 'cumulative';

// ---------------------------------------------------------------------------
// Datasets
// ---------------------------------------------------------------------------

export interface EntityStats {
  entityId: string;
  rowCount: number;
  numericCount: number;
  nonNumericCount: number;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  min: number | null;
  max: number | null;
}

export interface DataWarning {
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
}

/**
 * One parsed source of entities available for mapping: either the bundled
 * default dataset, or a batch of user-uploaded HA history CSV file(s).
 * Multiple batches can be pooled together so a single mapping can draw
 * fields from different uploads (and the default data) at once.
 */
export interface EntityBatchInfo {
  batchId: string;
  /** Display label — file name(s) for uploads, a fixed name for the default. */
  label: string;
  isDefault: boolean;
  /** ISO timestamp; empty for the default dataset. */
  createdAt: string;
  entityIds: string[];
  stats: EntityStats[];
  warnings: DataWarning[];
  totalRows: number;
}

/**
 * Persisted mapping from HA entity IDs to standard internal fields.
 *
 * Assignment values are "qualified keys" of the form `${batchId}::${entityId}`
 * (see composeEntityKey/parseEntityKey in entityMapping.ts) so the same field
 * can be sourced from any pooled batch — the current upload, an earlier
 * upload, or the default dataset — even when entity_ids collide across them.
 */
export interface EntityMapping {
  /** field -> qualified entity key (batchId::entityId) */
  assignments: Partial<Record<StandardField, string>>;
  /** Sign convention for the battery power sensor. */
  batteryPowerConvention: 'positive-charge' | 'positive-discharge';
  /** Sign convention for a net grid power sensor. */
  gridNetPowerConvention: 'positive-import' | 'positive-export';
  /**
   * Per-field override when a raw sensor reports in a different unit than the
   * field's standard unit (e.g. Home Assistant power sensors are commonly W,
   * not kW). Value is one of that field's UnitChoice.value options; absent
   * means the sensor already matches the standard unit.
   */
  unitOverrides?: Partial<Record<StandardField, string>>;
}

/** Versioned metadata for an imported dataset (rows stored separately). */
export interface DatasetMeta extends VersionMeta {
  timezone: string;
  sourceFileNames: string[];
  mapping: EntityMapping;
  entityStats: EntityStats[];
  warnings: DataWarning[];
  rowCount: number;
  firstDate: string | null;
  lastDate: string | null;
}

// ---------------------------------------------------------------------------
// Tariffs
// ---------------------------------------------------------------------------

/**
 * Tariffs are a discriminated union on `kind`. Adding a new tariff type means
 * adding a member here plus a pricer in the tariff-engine registry — nothing
 * else needs to change.
 */
export type TariffKind = 'fixed' | 'timeOfUse' | 'tiered' | 'wholesale';

export interface TariffBase extends VersionMeta {
  kind: TariffKind;
  /** Dollars per local calendar day. */
  dailySupplyCharge: number;
}

export interface FixedTariff extends TariffBase {
  kind: 'fixed';
  /** $/kWh for grid import. */
  importRate: number;
  /** $/kWh paid for export. */
  exportRate: number;
}

export type DayGroup = 'all' | 'weekday' | 'weekend';

export interface TouBracket {
  id: string;
  name: string;
  /** "HH:mm" inclusive local start. */
  startTime: string;
  /** "HH:mm" exclusive local end. May wrap past midnight (e.g. 22:00-07:00). */
  endTime: string;
  days: DayGroup;
  /** 1-12; empty means every month (seasonal handling). */
  months: number[];
  /** $/kWh applied when this bracket matches. */
  rate: number;
}

/**
 * Import and export are tracked as independent bracket lists: many retailers
 * (and wholesale-linked plans) use entirely different time windows for buy
 * vs sell, not just different rates within the same window.
 */
export interface TimeOfUseTariff extends TariffBase {
  kind: 'timeOfUse';
  importBrackets: TouBracket[];
  exportBrackets: TouBracket[];
  /** Used for any interval not covered by an import bracket. */
  defaultImportRate: number;
  /** Used for any interval not covered by an export bracket. */
  defaultExportRate: number;
}

/**
 * Tiered tariff with a daily kWh allowance. Optionally combined with
 * time-of-use brackets:
 * - `standalone`: tier rates apply directly.
 * - `touBase`: the TOU bracket sets the base import rate; once the daily
 *   allowance is exceeded, `tier2Rate` is added on top (`addOn`) or replaces
 *   the bracket rate (`replaceBase`).
 */
export interface TieredTariff extends TariffBase {
  kind: 'tiered';
  tier1DailyAllowanceKwh: number;
  tier1Rate: number;
  tier2Rate: number;
  exportRate: number;
  touMode: 'standalone' | 'replaceBase' | 'addOn';
  brackets: TouBracket[];
}

export interface WholesaleTariff extends TariffBase {
  kind: 'wholesale';
  /**
   * Where interval prices come from:
   * - `dataset`: the mapped import/export price sensors in the active dataset.
   * - `builtin`: the bundled default price history CSV.
   * - `custom`: a user-uploaded price series stored with the tariff.
   */
  priceSource: 'dataset' | 'builtin' | 'custom';
  /** $/kWh added to the wholesale import price (retailer margin, fees). */
  importAdderPerKwh: number;
  /** $/kWh subtracted from the wholesale export price. */
  exportAdderPerKwh: number;
  /** Only for priceSource === 'custom': epochMs -> price rows. */
  customPrices: WholesalePricePoint[] | null;
}

export interface WholesalePricePoint {
  epochMs: number;
  importPricePerKwh: number | null;
  exportPricePerKwh: number | null;
}

export type Tariff = FixedTariff | TimeOfUseTariff | TieredTariff | WholesaleTariff;

// ---------------------------------------------------------------------------
// Strategies & rules
// ---------------------------------------------------------------------------

export interface BatterySettings {
  capacityKwh: number;
  startingSocPercent?: number;
  minSocPercent: number;
  maxSocPercent: number;
  chargePowerKw: number;
  dischargePowerKw: number;
  /** 0-1, applied as sqrt on charge and sqrt on discharge. */
  roundTripEfficiency: number;
  reserveKwh: number;
  siteImportLimitKw?: number;
  siteExportLimitKw?: number;
}

export const DEFAULT_BATTERY: BatterySettings = {
  capacityKwh: 32,
  startingSocPercent: 50,
  minSocPercent: 5,
  maxSocPercent: 100,
  chargePowerKw: 10,
  dischargePowerKw: 10,
  roundTripEfficiency: 0.9,
  reserveKwh: 3.2,
  siteImportLimitKw: 20,
  siteExportLimitKw: 20,
};

/**
 * Every value a rule condition can inspect. Adding a field means adding it
 * here and registering an accessor in `strategyEngine.ts` — the evaluator,
 * builder UI and summaries pick it up automatically.
 */
export type ConditionField =
  | 'priceRanking'
  | 'highestPredictedPrices'
  | 'batterySocPercent'
  | 'batteryKwh'
  | 'solarRemainingTodayKwh'
  | 'solarForecastTomorrowKwh'
  | 'solarShortfallKwh'
  | 'spareEnergyKwh'
  | 'remainingEnergyBudgetKwh'
  | 'importPrice'
  | 'exportPrice'
  | 'date'
  | 'timeOfDay'
  | 'dayOfWeek'
  | 'month'
  | 'predictedHeatingCoolingKwh'
  | 'evPluggedIn'
  | 'evSocPercent'
  | 'evRemainingRangeKm'
  | 'evEnergyRequiredKwh'
  | 'siteImportHeadroomKw';

export type ConditionOperator =
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'eq'
  | 'neq'
  | 'between'
  | 'notBetween'
  | 'in'
  | 'notIn';

export interface RuleCondition {
  id: string;
  field: ConditionField;
  op: ConditionOperator;
  /** Primary comparison value. "HH:mm" for timeOfDay, number otherwise. */
  value: number | string;
  /** Upper bound for between/notBetween. */
  value2: number | string | null;
  /** Value set for in/notIn. */
  values: (number | string)[] | null;
  ranking?: { priceType: 'import' | 'export'; direction: 'top' | 'bottom'; count: number; startTime: string; endTime: string; status?: 'in' | 'out' };
  /** For the highestPredictedPrices field: bottom of the top N predicted prices in the window must clear `price`. */
  highestPredictedPrices?: { priceType: 'import' | 'export'; count: number; startTime: string; endTime: string; price: number };
}

/**
 * The four inverter states (import/export/general/offGrid) plus the EV
 * charging actions, which are evaluated by a separate rule list.
 */
export type RuleActionType =
  | 'import'
  | 'export'
  | 'general'
  | 'offGrid'
  | 'chargeEv'
  | 'pauseEvCharging'
  | 'chargeEvAtPower'
  | 'chargeEvFromSolarSurplus'
  | 'chargeEvToSoc';

export interface RuleAction {
  type: RuleActionType;
  /** For chargeEvToSoc. */
  targetSocPercent: number | null;
  /** For chargeEvAtPower. */
  powerKw?: number | null;
}

export interface StrategyRule {
  id: string;
  name: string;
  enabled: boolean;
  /** Lower number = evaluated first. */
  priority: number;
  /** All conditions must hold (AND). */
  conditions: RuleCondition[];
  /** Conditions which stop an already active rule. Legacy rules omit this. */
  endConditions?: RuleCondition[];
  endConditionMode?: 'any' | 'all';
  maximumDurationMinutes?: number | null;
  /** Invalid migrated rules remain visible but cannot execute. */
  validation?: { valid: boolean; reasons: string[] };
  action: RuleAction;
}

export interface Strategy extends VersionMeta {
  schemaVersion?: number;
  tariffId: string;
  /** Pinned tariff version; null means "latest at run time". */
  tariffVersion: number | null;
  battery: BatterySettings;
  rules: StrategyRule[];
  /**
   * - `recorded`: baseline — replay historical grid flows untouched.
   * - `simulated`: run the virtual battery + rule engine.
   */
  mode: 'recorded' | 'simulated';
  /**
   * When true, non-conflicting rules may fire in the same interval (e.g.
   * disableExport + chargeFromGrid). When false, only the first match fires.
   */
  combineCompatibleRules: boolean;
  constants: SimulationConstants;
  ev?: EvConfiguration;
  /** Set by migration when the strategy contains rules using removed condition fields or action types. Read-only until duplicated/rebuilt. */
  archived?: boolean;
}

export interface PluggedInRange { startTime: string; endTime: string }
export interface EvConfiguration {
  enabled: boolean;
  ratedRangeKm: number;
  usableCapacityKwh: number;
  maximumChargingPowerKw: number;
  startingSocPercent: number;
  minimumReserveSocPercent: number;
  desiredDepartureSocPercent: number;
  weekdayDistanceKm: number;
  weekendDistanceKm: number;
  pluggedInSchedule: Record<number, PluggedInRange[]>;
  rules: StrategyRule[];
}
export const EV_CHARGING_EFFICIENCY = 0.9;
export const DEFAULT_EV_CONFIGURATION: EvConfiguration = { enabled:false, ratedRangeKm:400, usableCapacityKwh:60, maximumChargingPowerKw:7, startingSocPercent:50, minimumReserveSocPercent:10, desiredDepartureSocPercent:80, weekdayDistanceKm:30, weekendDistanceKm:20, pluggedInSchedule:{1:[{startTime:'18:00',endTime:'07:00'}],2:[{startTime:'18:00',endTime:'07:00'}],3:[{startTime:'18:00',endTime:'07:00'}],4:[{startTime:'18:00',endTime:'07:00'}],5:[{startTime:'18:00',endTime:'07:00'}],6:[{startTime:'18:00',endTime:'09:00'}],7:[{startTime:'18:00',endTime:'09:00'}]}, rules:[] };

// ---------------------------------------------------------------------------
// Simulation results
// ---------------------------------------------------------------------------

export interface SimulatedInterval {
  timestamp: string;
  epochMs: number;
  date: string;
  strategyId: string;
  tariffId: string;
  baseGridImportKwh: number;
  baseGridExportKwh: number;
  simulatedGridImportKwh: number;
  simulatedGridExportKwh: number;
  houseLoadKw: number | null;
  solarKw: number | null;
  predictedHvacEnergyKwh?: number | null;
  evEnabled?: boolean;
  evPluggedIn?: boolean;
  evSocStartPercent?: number | null;
  evSocEndPercent?: number | null;
  evRemainingRangeKm?: number | null;
  evChargingSupplyKwh?: number;
  evBatteryEnergyAddedKwh?: number;
  evChargingLossKwh?: number;
  evChargingFromSolarKwh?: number;
  evChargingFromGridKwh?: number;
  evDrivingEnergyKwh?: number;
  evUnmetDrivingEnergyKwh?: number;
  batterySocStartPercent: number;
  batterySocEndPercent: number;
  actionType: string;
  operatingMode?: 'exporting' | 'importing' | 'general' | 'offGrid' | 'recorded';
  actionKwh: number;
  triggeredRuleId: string | null;
  triggeredRuleName: string | null;
  automationTrace?: AutomationIntervalTrace;
  importPricePerKwh: number;
  exportPricePerKwh: number;
  importCost: number;
  exportRevenue: number;
  netCost: number;
  derived: DerivedFields;
}

export interface AutomationIntervalTrace {
  qualifyingRuleIds: string[];
  selectedRuleId: string | null;
  startReason: string | null;
  endReason: string | null;
  displacedRuleIds: string[];
  physicalLimit: string | null;
  evaluations: Array<{ conditionId: string; field: ConditionField; value: number | string | null; unit: string; available: boolean; passed: boolean; source: string; perfectForecastProxy: boolean }>;
}

export interface DailySummary {
  date: string;
  strategyName: string;
  tariffName: string;
  importKwh: number;
  exportKwh: number;
  importCost: number;
  exportRevenue: number;
  supplyCharge: number;
  netCost: number;
}

export interface MonthlySummary {
  /** YYYY-MM. */
  month: string;
  strategyName: string;
  tariffName: string;
  importKwh: number;
  exportKwh: number;
  importCost: number;
  exportRevenue: number;
  supplyCharge: number;
  netCost: number;
  averageImportPrice: number | null;
  averageExportPrice: number | null;
}

/**
 * A completed simulation run. Records both version references and full
 * snapshots of every input so historical results stay reproducible even if
 * referenced entities are somehow lost.
 */
export interface SimulationResult {
  simulationId: string;
  runAt: string;
  engineVersion: string;
  strategyRef: VersionRef;
  tariffRef: VersionRef;
  datasetRef: VersionRef;
  batteryVersion: number;
  strategySnapshot: Strategy;
  tariffSnapshot: Tariff;
  batterySnapshot: BatterySettings;
  constantsSnapshot: SimulationConstants;
  warnings: DataWarning[];
  daily: DailySummary[];
  monthly: MonthlySummary[];
  totals: {
    importKwh: number;
    exportKwh: number;
    importCost: number;
    exportRevenue: number;
    supplyCharge: number;
    netCost: number;
    batteryThroughputKwh?: number; predictedHvacEnergyKwh?: number; evChargingEnergyKwh?: number; evChargingLossKwh?: number; evChargingFromSolarKwh?: number; evChargingFromGridKwh?: number; evDrivingEnergyKwh?: number; evUnmetDrivingEnergyKwh?: number; evDepartureTargetFailures?: number; automationActivations?: number; invalidConditionEvents?: number; peakImportKw?: number; peakExportKw?: number;
    solarGenerationKwh?:number; solarSelfConsumedKwh?:number; solarExportedKwh?:number; solarCurtailedKwh?:number; batteryMinimumSocPercent?:number; batteryMaximumSocPercent?:number; evChargingCost?:number; hvacFromSolarKwh?:number; hvacFromBatteryKwh?:number; hvacFromGridKwh?:number;
  };
}
