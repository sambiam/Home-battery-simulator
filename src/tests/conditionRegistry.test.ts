import { describe, expect, it } from 'vitest';
import { conditionAvailability, CONDITION_REGISTRY } from '../domain/conditionRegistry';
import { makeRow, DAY_START_UTC } from './helpers';
describe('condition availability', () => {
  it('explains missing forecast data and recognizes prediction proxies', () => {
    const missing = conditionAvailability('predictedHeatingCoolingKwh', [makeRow(DAY_START_UTC)]);
    expect(missing.state).toBe('insufficient_data'); expect(missing.reason).toContain('unavailable');
    expect(conditionAvailability('predictedHeatingCoolingKwh',[makeRow(DAY_START_UTC,{predictedHeatingCoolingKwh:1})]).state).toBe('prediction_proxy');
  });

  it('treats highestPredictedPrices as always-derived, like priceRanking', () => {
    expect(conditionAvailability('highestPredictedPrices', [makeRow(DAY_START_UTC)]).state).toBe('derived');
  });

  it('no longer exposes the removed rank / grid-flow condition fields', () => {
    const keys = Object.keys(CONDITION_REGISTRY);
    for (const removed of ['importPriceRankDay', 'exportPriceRankDay', 'importPriceRankRemainingDay', 'exportPriceRankRemainingDay', 'gridImportKwh', 'gridExportKwh']) {
      expect(keys).not.toContain(removed);
    }
    expect(keys).toContain('highestPredictedPrices');
  });
});
