import { useEffect, useState } from 'react';
import { DEFAULT_EV_CONFIGURATION, type EvConfiguration, type Strategy } from '../../domain/schema';
import { useAppStore } from '../../store/appStore';
import { moveRuleToPriority, removeRuleAndNormalize } from '../../domain/rulePriority';
import { newId } from '../../domain/units';
import { validatePluggedInSchedule, vehicleEfficiencyKwhPer100Km } from '../../domain/evSimulation';
import RuleBuilder from '../RuleBuilder';

const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const EV_ACTIONS: Strategy['rules'][number]['action']['type'][]=['chargeEv','pauseEvCharging','chargeEvAtPower','chargeEvFromSolarSurplus','chargeEvToSoc'];
export default function EvPage(){
 const strategies=useAppStore(s=>s.strategies),save=useAppStore(s=>s.saveStrategy); const [id,setId]=useState(strategies.find(s=>s.mode==='simulated')?.id??''); const source=strategies.find(s=>s.id===id); const [draft,setDraft]=useState<Strategy|null>(null);
 const [saveState,setSaveState]=useState<'idle'|'saving'|'saved'|'error'>('idle');
 useEffect(()=>{setDraft(source?structuredClone(source):null);setSaveState('idle');},[source]);
 useEffect(()=>{if(saveState!=='saved')return;const t=setTimeout(()=>setSaveState('idle'),2000);return ()=>clearTimeout(t);},[saveState]);
 if(!draft)return <p className="text-sm text-stone-500">Create a simulated strategy first.</p>;
 const ev:EvConfiguration=draft.ev??structuredClone(DEFAULT_EV_CONFIGURATION); const patch=(p:Partial<EvConfiguration>)=>setDraft({...draft,ev:{...ev,...p}}); const errors=validatePluggedInSchedule(ev); const copyDay=(from:number,targets:number[])=>{const next=structuredClone(ev.pluggedInSchedule);for(const day of targets)next[day]=structuredClone(next[from]??[]);patch({pluggedInSchedule:next});};
 const num=(label:string,key:keyof EvConfiguration,unit:string)=><label className="text-xs"><span className="block text-stone-500">{label} ({unit})</span><input type="number" min="0" value={ev[key] as number} onChange={e=>patch({[key]:Number(e.target.value)})} className="w-28 rounded border border-stone-300 px-2 py-1"/></label>;
 return <div className="space-y-5"><label className="text-sm">Strategy <select value={id} onChange={e=>setId(e.target.value)} className="ml-2 rounded border px-2 py-1">{strategies.filter(s=>s.mode==='simulated').map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={ev.enabled} onChange={e=>patch({enabled:e.target.checked})}/>Enable EV simulation</label>
 <div className={!ev.enabled?'pointer-events-none opacity-50':''}><div className="flex flex-wrap gap-3">{num('Rated range','ratedRangeKm','km')}{num('Usable battery','usableCapacityKwh','kWh')}{num('Maximum AC charge power','maximumChargingPowerKw','kW')}{num('Starting SOC','startingSocPercent','%')}{num('Minimum reserve SOC','minimumReserveSocPercent','%')}{num('Desired departure SOC','desiredDepartureSocPercent','%')}{num('Kilometres per weekday','weekdayDistanceKm','km')}{num('Kilometres per weekend day','weekendDistanceKm','km')}</div><p className="mt-2 text-xs text-stone-500">Fixed AC-to-battery efficiency: 90%. Derived vehicle use: {Number.isFinite(vehicleEfficiencyKwhPer100Km(ev))?vehicleEfficiencyKwhPer100Km(ev).toFixed(1):'—'} kWh/100 km.</p>
 <h3 className="mt-5 mb-2 text-sm font-semibold">Plugged-in availability</h3><div className="mb-2 flex flex-wrap gap-2 text-xs"><button onClick={()=>copyDay(1,[2,3,4,5])} className="rounded bg-stone-200 px-2 py-1">Copy Monday to weekdays</button><button onClick={()=>copyDay(6,[7])} className="rounded bg-stone-200 px-2 py-1">Copy Saturday to Sunday</button><button onClick={()=>copyDay(1,[1,2,3,4,5,6,7])} className="rounded bg-stone-200 px-2 py-1">Copy Monday to all days</button><button onClick={()=>{const next=structuredClone(ev.pluggedInSchedule);for(let d=1;d<=7;d++)next[d]=(next[d]??[]).slice(0,1);patch({pluggedInSchedule:next});}} className="rounded bg-stone-200 px-2 py-1">Clear second ranges</button></div><p className="mb-2 text-xs text-stone-500">Travel is applied when a plugged-in period ends. With multiple departures, daily distance is divided evenly.</p>
 <div className="space-y-2">{DAYS.map((day,index)=>{const d=index+1,ranges=ev.pluggedInSchedule[d]??[];return <div key={day} className="flex flex-wrap items-center gap-2 text-xs"><span className="w-20">{day}</span>{[0,1].map(ri=><span key={ri} className="flex items-center gap-1"><input type="time" value={ranges[ri]?.startTime??''} onChange={e=>{const next=structuredClone(ev.pluggedInSchedule);const rs=[...(next[d]??[])];rs[ri]={startTime:e.target.value,endTime:rs[ri]?.endTime??''};next[d]=rs;patch({pluggedInSchedule:next});}}/><span>to</span><input type="time" value={ranges[ri]?.endTime??''} onChange={e=>{const next=structuredClone(ev.pluggedInSchedule);const rs=[...(next[d]??[])];rs[ri]={startTime:rs[ri]?.startTime??'',endTime:e.target.value};next[d]=rs;patch({pluggedInSchedule:next});}}/></span>)}</div>})}</div>{errors.map(e=><p key={e} className="text-xs text-red-600">{e}</p>)}
 <div className="mt-5 flex items-center justify-between"><h3 className="text-sm font-semibold">EV charging automations</h3><button onClick={()=>patch({rules:[...ev.rules,{id:newId('evr'),name:`EV rule ${ev.rules.length+1}`,enabled:true,priority:ev.rules.length+1,conditions:[],endConditions:[],endConditionMode:'any',maximumDurationMinutes:null,action:{type:'chargeEv',targetSocPercent:null}}]})} className="rounded bg-stone-200 px-3 py-1 text-xs">+ Add EV rule</button></div><div className="mt-2 space-y-3">{ev.rules.map(rule=><RuleBuilder key={rule.id} rule={rule} ruleCount={ev.rules.length} allowedActions={EV_ACTIONS} onPriorityChange={p=>patch({rules:moveRuleToPriority(ev.rules,rule.id,p)})} onChange={updated=>patch({rules:ev.rules.map(r=>r.id===updated.id?updated:r)})} onDelete={()=>patch({rules:removeRuleAndNormalize(ev.rules,rule.id)})}/>)}</div></div>
 <div className="flex items-center gap-3">
 <button
   disabled={errors.length>0||saveState==='saving'}
   onClick={()=>{
     setSaveState('saving');
     void save(draft,'Updated EV simulation').then(()=>setSaveState('saved')).catch(()=>setSaveState('error'));
   }}
   className="rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-40"
 >
   {saveState==='saving'?'Saving…':'Save EV configuration'}
 </button>
 {saveState==='saved'&&<span className="text-sm text-green-700">✓ Saved</span>}
 {saveState==='error'&&<span className="text-sm text-red-600">Save failed — try again</span>}
 </div></div>;
}
