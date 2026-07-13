/**
 * Human-readable documentation for every strategy condition field, shown in
 * the "Definitions & formulas" modal. Kept separate from `conditionRegistry`
 * (which drives evaluation/UI plumbing) so prose can change freely without
 * touching behaviour.
 */
import type { ConditionField, SimulationConstants } from './schema';

export interface GlossaryFormula {
  text: string;
  /** Derived-field constants this formula reads — surfaced as editable inputs next to the formula. */
  editableConstants?: (keyof SimulationConstants)[];
}

export interface GlossaryEntry {
  description: string;
  formula?: GlossaryFormula;
}

export const GLOSSARY: Record<ConditionField, GlossaryEntry> = {
  priceRanking: {
    description:
      'Matches when the import or export price for this interval falls within the cheapest/most expensive N half-hour slots of a configured time window, ranked within the local day. Configured per-rule (direction, count, time window) rather than a single number.',
    formula: {
      text: 'Rank prices within [startTime, endTime) each day — import ranks 1 = cheapest, export ranks 1 = highest payout.\nMatches when this interval’s rank is within the top/bottom N (or explicitly outside, for "not in" rules).',
    },
  },
  highestPredictedPrices: {
    description:
      'Matches when this interval is one of the N highest predicted prices in a time window, and the lowest of those N prices still clears a minimum $/kWh threshold — i.e. "the top N are all genuinely expensive", not just relatively expensive.',
    formula: {
      text: 'Take the N highest predicted prices of the chosen type (import/export) between startTime and endTime.\nCondition is true only if every one of those N prices is above the configured price threshold.',
    },
  },
  batterySocPercent: {
    description:
      "The simulated battery's state of charge as a percentage of usable capacity, updated every interval as the simulation charges/discharges the virtual battery.",
  },
  batteryKwh: {
    description: "The simulated battery's stored energy in kWh (state of charge converted to kWh).",
    formula: {
      text: 'batteryKwh = batterySocPercent × socToKwhMultiplier',
      editableConstants: ['socToKwhMultiplier'],
    },
  },
  solarRemainingTodayKwh: {
    description:
      "Forecast solar generation remaining for the rest of today. Uses the mapped solar forecast sensor's remaining-today value if available; otherwise falls back to the dataset's actual remaining solar production for the day (\"perfect foresight\", used when no forecast sensor was recorded).",
  },
  solarForecastTomorrowKwh: {
    description:
      "Forecast total solar generation for tomorrow, taken directly from the mapped forecast sensor. Used as a fallback once today's remaining solar forecast is exhausted.",
  },
  solarShortfallKwh: {
    description:
      "How much energy (kWh) is still needed to fill the battery and cover forecast load that today's (or tomorrow's) solar forecast will not cover. Positive means solar is expected to fall short; zero or negative means there's a surplus.",
    formula: {
      text: 'remainingToFillKwh = max(0, (100 − batterySocPercent) × socToKwhMultiplier) ÷ chargingEfficiency\nforecastKwh = remainingSolarTodayKwh > 1 ? remainingSolarTodayKwh : solarForecastTomorrowKwh\nsolarShortfallKwh = remainingToFillKwh + remainingExpectedLoadKwh + committedEvKwh + committedFlexibleLoadKwh − forecastKwh',
      editableConstants: ['socToKwhMultiplier'],
    },
  },
  spareEnergyKwh: {
    description:
      'Energy available beyond what’s needed to cover the forecast solar shortfall — the inverse of solar shortfall: surplus rather than deficit.',
    formula: {
      text: 'spareEnergyKwh = −solarShortfallKwh',
      editableConstants: ['socToKwhMultiplier'],
    },
  },
  remainingEnergyBudgetKwh: {
    description:
      'Battery energy that is safe to spend right now (export, run appliances, etc.) after reserving for overnight household use, predicted HVAC load, an emergency reserve, and any EV charging requirement. Never negative.',
    formula: {
      text: 'overnightUseKwh = min(overnightUseCoefficient × hoursUntilTarget ^ overnightUseExponent, overnightUseCapKwh)\nevNeedKwh = evBatteryLevelPercent != null ? max(0, evTargetKwh × (100 − evBatteryLevelPercent) / 100) : 0\nremainingEnergyBudgetKwh = max(0, batteryKwh − overnightUseKwh − predictedHvacTodayKwh − emergencyReserveKwh − evNeedKwh)',
      editableConstants: [
        'socToKwhMultiplier',
        'overnightUseCoefficient',
        'overnightUseExponent',
        'overnightUseCapKwh',
        'overnightTargetTime',
        'emergencyReserveKwh',
        'evTargetKwh',
      ],
    },
  },
  importPrice: {
    description:
      "The $/kWh this interval is actually billed at for grid import, resolved from the strategy's selected tariff — not the raw dataset price sensor.",
  },
  exportPrice: {
    description:
      "The $/kWh this interval is actually paid for grid export, resolved from the strategy's selected tariff.",
  },
  date: { description: 'The local calendar date (YYYY-MM-DD) of this interval.' },
  timeOfDay: { description: 'The local wall-clock time of this interval, e.g. "14:30".' },
  dayOfWeek: { description: 'The local ISO weekday of this interval: 1 = Monday … 7 = Sunday.' },
  month: { description: 'The local calendar month of this interval: 1–12.' },
  predictedHeatingCoolingKwh: {
    description:
      'Predicted HVAC (heating/cooling) energy for this interval. Sourced from an uploaded HVAC forecast sensor if mapped; otherwise derived from actual recorded AC power as a "perfect foresight" proxy for backtesting.',
  },
  evPluggedIn: {
    description: "Whether the simulated EV is plugged in this interval, per the EV's configured plug-in schedule.",
  },
  evSocPercent: { description: "The simulated EV battery's state of charge as a percentage." },
  evRemainingRangeKm: {
    description: 'Estimated EV driving range remaining, derived from EV state of charge and rated range.',
    formula: { text: 'evRemainingRangeKm = evSocPercent / 100 × ratedRangeKm' },
  },
  evEnergyRequiredKwh: {
    description: "Energy still required to bring the EV to its desired departure state of charge.",
    formula: {
      text: 'evEnergyRequiredKwh = max(0, (desiredDepartureSocPercent − evSocPercent) / 100 × usableCapacityKwh)',
    },
  },
  siteImportHeadroomKw: {
    description: 'Remaining grid import capacity before the site import limit is hit this interval.',
    formula: { text: 'siteImportHeadroomKw = siteImportLimitKw − currentGridImportKw' },
  },
};
