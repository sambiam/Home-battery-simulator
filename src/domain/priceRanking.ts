import { DateTime } from 'luxon';
import type { RuleCondition } from './schema';

const minutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h! * 60 + m!; };
export function timeInWindow(minute: number, start: string, end: string): boolean { const a=minutes(start),b=minutes(end); return a<=b ? minute>=a&&minute<b : minute>=a||minute<b; }
export function validatePriceRanking(condition: RuleCondition) {
  const r=condition.ranking; if(!r) return {valid:false,completeSlots:0,error:'Price ranking configuration is missing.'};
  const completeSlots=Math.floor(((minutes(r.endTime)-minutes(r.startTime)+1440)%1440)/30);
  if(r.count<1||r.count>6) return {valid:false,completeSlots,error:'Ranking count must be between 1 and 6 half-hour slots.'};
  if(r.count>completeSlots) return {valid:false,completeSlots,error:`The selected time window contains only ${completeSlots} complete half-hour slots, so a ${r.direction} ${r.count} ranking cannot be calculated.`};
  return {valid:true,completeSlots,error:null};
}
/** Buckets epochs into 30-min slots within [startTime,endTime) grouped by the local-day "window" the window instance belongs to. */
function groupSlotsByWindow(epochs:number[],prices:(number|null)[],timezone:string,startTime:string,endTime:string):Map<string,Array<{epoch:number;price:number}>>{
  const slots=new Map<number,{sum:number;weight:number;window:string}>();
  epochs.forEach((epoch,i)=>{const local=DateTime.fromMillis(epoch,{zone:timezone});const minute=local.hour*60+local.minute;if(!timeInWindow(minute,startTime,endTime)||prices[i]==null)return;const slot=epoch-(epoch%(30*60_000));const wraps=minutes(startTime)>minutes(endTime);const window=(wraps&&minute<minutes(endTime)?local.minus({days:1}):local).toISODate()!;const x=slots.get(slot)??{sum:0,weight:0,window};x.sum+=prices[i]!;x.weight++;slots.set(slot,x);});
  const groups=new Map<string,Array<{epoch:number;price:number}>>();
  for(const [epoch,x] of slots){const list=groups.get(x.window)??[];list.push({epoch,price:x.sum/x.weight});groups.set(x.window,list);}
  return groups;
}
export function buildPriceRankingMatches(args:{epochs:number[];prices:(number|null)[];timezone:string;condition:RuleCondition}):Set<number>{
  const {epochs,prices,timezone,condition}=args; const r=condition.ranking; if(!r||!validatePriceRanking(condition).valid)return new Set();
  const groups=groupSlotsByWindow(epochs,prices,timezone,r.startTime,r.endTime);
  const result=new Set<number>();
  for(const list of groups.values())list.slice().sort((a,b)=>r.direction==='top'?b.price-a.price||a.epoch-b.epoch:a.price-b.price||a.epoch-b.epoch).slice(0,r.count).forEach(x=>result.add(x.epoch));
  return result;
}

export function validateHighestPredictedPrices(h: NonNullable<RuleCondition['highestPredictedPrices']>) {
  const completeSlots=Math.floor(((minutes(h.endTime)-minutes(h.startTime)+1440)%1440)/30);
  if(h.count<1||h.count>4) return {valid:false,completeSlots,error:'The number of predicted prices must be between 1 and 4.'};
  if(h.count>completeSlots) return {valid:false,completeSlots,error:`The selected time window contains only ${completeSlots} complete half-hour slots, so the highest ${h.count} predicted prices cannot be calculated.`};
  return {valid:true,completeSlots,error:null};
}
/**
 * Window-level gate: within each local-day window, take the top `count`
 * predicted slot prices and check the lowest of them clears `price`. If so,
 * every epoch in that window matches (not just the top-N slots).
 */
export function buildHighestPredictedPricesMatches(args:{epochs:number[];prices:(number|null)[];timezone:string;condition:RuleCondition}):Set<number>{
  const {epochs,prices,timezone,condition}=args; const h=condition.highestPredictedPrices; if(!h||!validateHighestPredictedPrices(h).valid)return new Set();
  const groups=groupSlotsByWindow(epochs,prices,timezone,h.startTime,h.endTime);
  const result=new Set<number>();
  for(const list of groups.values()){
    const top=list.slice().sort((a,b)=>b.price-a.price||a.epoch-b.epoch).slice(0,h.count);
    const floor=top.length?Math.min(...top.map(x=>x.price)):null;
    if(floor!==null&&floor>=h.price)list.forEach(x=>result.add(x.epoch));
  }
  return result;
}
