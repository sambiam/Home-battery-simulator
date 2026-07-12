import { describe,expect,it } from 'vitest';import { buildPriceRankingMatches,validatePriceRanking,buildHighestPredictedPricesMatches,validateHighestPredictedPrices } from '../domain/priceRanking';import type { RuleCondition } from '../domain/schema';
const c=(direction:'top'|'bottom'='top',count=2,startTime='00:00',endTime='03:00'):RuleCondition=>({id:'r',field:'priceRanking',op:'eq',value:1,value2:null,values:null,ranking:{priceType:'import',direction,count,startTime,endTime}});
const h=(count=2,startTime='00:00',endTime='03:00',price=0):RuleCondition=>({id:'r',field:'highestPredictedPrices',op:'eq',value:1,value2:null,values:null,highestPredictedPrices:{priceType:'export',count,startTime,endTime,price}});
describe('price ranking',()=>{it('selects exactly N slots with timestamp tie breaking',()=>{const start=Date.parse('2026-01-01T00:00:00Z'),epochs=[0,1,2,3].map(i=>start+i*1800000),prices=[1,3,3,2];expect([...buildPriceRankingMatches({epochs,prices,timezone:'UTC',condition:c('top',2)})]).toEqual([epochs[1],epochs[2]]);expect([...buildPriceRankingMatches({epochs,prices,timezone:'UTC',condition:c('bottom',1)})]).toEqual([epochs[0]]);});it('rejects insufficient windows and supports midnight wrapping',()=>{expect(validatePriceRanking(c('top',4,'23:00','00:30')).valid).toBe(false);expect(validatePriceRanking(c('top',3,'23:00','00:30')).valid).toBe(true);});it('ignores missing prices',()=>{const start=Date.parse('2026-01-01T00:00:00Z');expect(buildPriceRankingMatches({epochs:[start,start+1800000],prices:[null,2],timezone:'UTC',condition:c('top',1)}).size).toBe(1);});});
describe('highest predicted prices',()=>{
  const start=Date.parse('2026-01-01T00:00:00Z'),epochs=[0,1,2,3].map(i=>start+i*1800000);
  it('matches every epoch in the window when the floor of the top N clears the threshold',()=>{
    const prices=[1,3,3,2]; // top 2 = [3,3], floor = 3
    expect([...buildHighestPredictedPricesMatches({epochs,prices,timezone:'UTC',condition:h(2,'00:00','03:00',2.5)})]).toEqual(epochs);
  });
  it('matches nothing when the floor of the top N is below the threshold',()=>{
    const prices=[1,3,3,2];
    expect(buildHighestPredictedPricesMatches({epochs,prices,timezone:'UTC',condition:h(2,'00:00','03:00',3.5)}).size).toBe(0);
  });
  it('rejects a count outside 1-4 or exceeding the window slot count',()=>{
    expect(validateHighestPredictedPrices({priceType:'export',count:5,startTime:'00:00',endTime:'03:00',price:0}).valid).toBe(false);
    expect(validateHighestPredictedPrices({priceType:'export',count:4,startTime:'23:00',endTime:'00:30',price:0}).valid).toBe(false);
    expect(validateHighestPredictedPrices({priceType:'export',count:2,startTime:'00:00',endTime:'03:00',price:0}).valid).toBe(true);
  });
});
