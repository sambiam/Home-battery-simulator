import { describe, expect, it } from 'vitest';
import { DEFAULT_FIXED_TARIFF } from '../domain/defaults';
import { runSimulation } from '../domain/simulationEngine';
import { makeBattery, makeRow, makeStrategy, TZ, DAY_START_UTC } from './helpers';

describe('site operating modes', () => {
  it('does not report import and export together when forced export meets house demand', () => {
    // dischargePowerKw:4 -> 2 kWh discharge budget this interval, matching the 2 kWh (4kW*0.5h) house load exactly.
    const strategy = makeStrategy({ battery: makeBattery({ startingSocPercent: 50, minSocPercent: 0, reserveKwh: 0, roundTripEfficiency: 1, dischargePowerKw: 4 }), rules: [{ id:'export', name:'export', enabled:true, priority:1, conditions:[], action:{type:'export',targetSocPercent:null} }] });
    const result = runSimulation({ rows:[makeRow(DAY_START_UTC,{houseLoadKw:4,solarKw:0,batterySocPercent:10})], strategy, tariff:DEFAULT_FIXED_TARIFF, timezone:TZ });
    expect(result.intervals[0]!.operatingMode).toBe('exporting');
    expect(result.intervals[0]!.simulatedGridImportKwh).toBe(0);
    expect(result.intervals[0]!.simulatedGridExportKwh).toBe(0);
  });

  it('makes charge and export rules mutually exclusive by priority', () => {
    const strategy = makeStrategy({ combineCompatibleRules:true, rules:[
      { id:'export',name:'export',enabled:true,priority:1,conditions:[],action:{type:'export',targetSocPercent:null} },
      { id:'charge',name:'charge',enabled:true,priority:2,conditions:[],action:{type:'import',targetSocPercent:null} },
    ] });
    const result=runSimulation({rows:[makeRow(DAY_START_UTC,{houseLoadKw:0,solarKw:0})],strategy,tariff:DEFAULT_FIXED_TARIFF,timezone:TZ});
    expect(result.intervals[0]!.triggeredRuleId).toBe('export');
    expect(result.intervals[0]!.operatingMode).toBe('exporting');
  });
});
