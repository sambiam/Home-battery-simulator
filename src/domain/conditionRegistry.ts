import type { ConditionField, IntervalRow, StandardField } from './schema';
import { FIELD_ACCESSORS } from './strategyEngine';

export type ConditionAvailabilityState = 'uploaded_data' | 'default_data' | 'prediction_proxy' | 'derived' | 'insufficient_data' | 'unsupported';
export interface ConditionDefinition {
  id: ConditionField; displayName: string; category: string; valueType: 'number'|'time'|'date'|'weekday'|'month'; unit: string;
  requiredFields: StandardField[]; source: 'measured'|'derived'|'perfect_forecast_proxy';
}
const derived = new Set<ConditionField>(['priceRanking','highestPredictedPrices','batterySocPercent','batteryKwh','solarRemainingTodayKwh','solarShortfallKwh','spareEnergyKwh','remainingEnergyBudgetKwh','date','timeOfDay','dayOfWeek','month']);
const requirements: Partial<Record<ConditionField, StandardField[]>> = {
  solarForecastTomorrowKwh:['solarForecastTomorrowKwh'], importPrice:['importPricePerKwh'], exportPrice:['exportPricePerKwh'], predictedHeatingCoolingKwh:['predictedHeatingCoolingKwh'],
};
export const CONDITION_REGISTRY = Object.fromEntries((Object.keys(FIELD_ACCESSORS) as ConditionField[]).map((id) => [id, {
  id, displayName: FIELD_ACCESSORS[id].label, category: id === 'date' ? 'Date' : id.includes('Price') || id === 'importPrice' || id === 'exportPrice' ? 'Price' : id.includes('battery') || id.startsWith('battery') ? 'Battery' : 'Energy',
  valueType: id === 'timeOfDay' ? 'time' : id === 'date' ? 'date' : id === 'dayOfWeek' ? 'weekday' : id === 'month' ? 'month' : 'number', unit: FIELD_ACCESSORS[id].unit,
  requiredFields: requirements[id] ?? [], source: id === 'predictedHeatingCoolingKwh' ? 'perfect_forecast_proxy' : derived.has(id) ? 'derived' : 'measured',
}])) as Record<ConditionField, ConditionDefinition>;

export function conditionAvailability(field: ConditionField, rows: IntervalRow[]): { state: ConditionAvailabilityState; reason: string | null } {
  const def = CONDITION_REGISTRY[field];
  if(field==='predictedHeatingCoolingKwh'){const present=rows.some(r=>r.predictedHvacEnergyKwh!=null||r.predictedHeatingCoolingKwh!=null||r.actualHvacPowerKw!=null);return present?{state:'prediction_proxy',reason:null}:{state:'insufficient_data',reason:'Predicted HVAC energy is unavailable because no AC power or HVAC forecast data exists for the selected period.'};}
  if(field==='solarShortfallKwh'||field==='spareEnergyKwh'){const present=rows.some(r=>(r.predictedSolarGenerationKw??r.solarKw)!=null)&&rows.some(r=>(r.underlyingHouseConsumptionKw??r.houseLoadKw)!=null);if(!present)return {state:'insufficient_data',reason:`${def.displayName} is unavailable because sufficient solar-generation and household-load data is not present.`};}
  if (def.source === 'derived' && rows.length) return { state:'derived', reason:null };
  const present = def.requiredFields.every((required) => rows.some((row) => {
    const value = row[required as keyof IntervalRow]; return value !== null && value !== undefined;
  }));
  if (!present) return { state:'insufficient_data', reason:`${def.displayName} is unavailable because the selected simulation period does not contain sufficient source data.` };
  return { state:def.source === 'perfect_forecast_proxy' ? 'prediction_proxy' : 'uploaded_data', reason:null };
}
