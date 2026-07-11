/**
 * Tariff engine.
 *
 * Each tariff kind registers a pricer factory in PRICER_FACTORIES. A pricer
 * turns (interval context, kWh) into dollars. The simulation engine only
 * ever talks to the TariffPricer interface, so adding a new tariff type
 * (demand charges, capacity tariffs, …) means adding one factory here plus
 * a schema member — the engine and UI framework need no changes.
 *
 * Tiered tariffs price *marginal* energy: an interval that crosses the daily
 * allowance is split between tier 1 and tier 2 rates.
 */
import type {
  DayGroup,
  FixedTariff,
  Tariff,
  TieredTariff,
  TimeOfUseTariff,
  TouBracket,
  WholesalePricePoint,
  WholesaleTariff,
} from './schema';
import {
  floorToInterval,
  isTimeInWindow,
  isWeekend,
  minutesSinceMidnight,
  parseTimeOfDay,
  toLocalMonthNumber,
} from './time';

/** Everything a pricer may need about the interval being priced. */
export interface PriceContext {
  epochMs: number;
  timezone: string;
  /** Wholesale prices resampled from the dataset (may be null). */
  datasetImportPrice: number | null;
  datasetExportPrice: number | null;
  /** kWh already imported earlier in the same local day (for tiers). */
  importedTodayKwh: number;
}

export interface PricedEnergy {
  amount: number;
  /** Effective average $/kWh actually applied. */
  rate: number;
  /** True when the tariff had no price for this interval (wholesale gaps). */
  missingPrice: boolean;
}

export interface TariffPricer {
  dailySupplyCharge: number;
  importCost(kwh: number, ctx: PriceContext): PricedEnergy;
  exportRevenue(kwh: number, ctx: PriceContext): PricedEnergy;
}

export interface PricerOptions {
  /** Bundled default wholesale price history (priceSource === 'builtin'). */
  builtinPrices?: WholesalePricePoint[];
}

// ---------------------------------------------------------------------------
// Time-of-use bracket matching (shared by TOU and tiered tariffs)
// ---------------------------------------------------------------------------

function dayGroupMatches(group: DayGroup, epochMs: number, timezone: string): boolean {
  if (group === 'all') return true;
  const weekend = isWeekend(epochMs, timezone);
  return group === 'weekend' ? weekend : !weekend;
}

/** First bracket whose time window, day group and months match wins. */
export function matchTouBracket(
  brackets: TouBracket[],
  epochMs: number,
  timezone: string,
): TouBracket | null {
  const minutes = minutesSinceMidnight(epochMs, timezone);
  const month = toLocalMonthNumber(epochMs, timezone);
  for (const bracket of brackets) {
    const start = parseTimeOfDay(bracket.startTime);
    const end = parseTimeOfDay(bracket.endTime);
    if (start === null || end === null) continue;
    if (!isTimeInWindow(minutes, start, end)) continue;
    if (!dayGroupMatches(bracket.days, epochMs, timezone)) continue;
    if (bracket.months.length > 0 && !bracket.months.includes(month)) continue;
    return bracket;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Pricer implementations
// ---------------------------------------------------------------------------

function priced(amount: number, rate: number, missingPrice = false): PricedEnergy {
  return { amount, rate, missingPrice };
}

function createFixedPricer(tariff: FixedTariff): TariffPricer {
  return {
    dailySupplyCharge: tariff.dailySupplyCharge,
    importCost: (kwh) => priced(kwh * tariff.importRate, tariff.importRate),
    exportRevenue: (kwh) => priced(kwh * tariff.exportRate, tariff.exportRate),
  };
}

function createTouPricer(tariff: TimeOfUseTariff): TariffPricer {
  return {
    dailySupplyCharge: tariff.dailySupplyCharge,
    importCost: (kwh, ctx) => {
      const bracket = matchTouBracket(tariff.importBrackets, ctx.epochMs, ctx.timezone);
      const rate = bracket ? bracket.rate : tariff.defaultImportRate;
      return priced(kwh * rate, rate);
    },
    exportRevenue: (kwh, ctx) => {
      const bracket = matchTouBracket(tariff.exportBrackets, ctx.epochMs, ctx.timezone);
      const rate = bracket ? bracket.rate : tariff.defaultExportRate;
      return priced(kwh * rate, rate);
    },
  };
}

/**
 * Tiered pricing with daily reset. The daily allowance is tracked by the
 * caller via ctx.importedTodayKwh, so the pricer itself stays stateless and
 * an interval crossing the allowance is split between tiers exactly.
 */
function createTieredPricer(tariff: TieredTariff): TariffPricer {
  const baseRates = (ctx: PriceContext): { tier1: number; tier2: number } => {
    if (tariff.touMode === 'standalone') {
      return { tier1: tariff.tier1Rate, tier2: tariff.tier2Rate };
    }
    const bracket = matchTouBracket(tariff.brackets, ctx.epochMs, ctx.timezone);
    const bracketRate = bracket ? bracket.rate : tariff.tier1Rate;
    return tariff.touMode === 'replaceBase'
      ? // TOU sets the in-allowance rate; over-allowance switches to tier2.
        { tier1: bracketRate, tier2: tariff.tier2Rate }
      : // addOn: tier2 surcharge stacks on top of the TOU bracket rate.
        { tier1: bracketRate, tier2: bracketRate + tariff.tier2Rate };
  };

  return {
    dailySupplyCharge: tariff.dailySupplyCharge,
    importCost: (kwh, ctx) => {
      if (kwh <= 0) return priced(0, baseRates(ctx).tier1);
      const { tier1, tier2 } = baseRates(ctx);
      const allowanceLeft = Math.max(0, tariff.tier1DailyAllowanceKwh - ctx.importedTodayKwh);
      const tier1Kwh = Math.min(kwh, allowanceLeft);
      const tier2Kwh = kwh - tier1Kwh;
      const cost = tier1Kwh * tier1 + tier2Kwh * tier2;
      return priced(cost, cost / kwh);
    },
    exportRevenue: (kwh) => priced(kwh * tariff.exportRate, tariff.exportRate),
  };
}

function createWholesalePricer(tariff: WholesaleTariff, options: PricerOptions): TariffPricer {
  // Non-dataset sources are indexed by interval start for O(1) lookup.
  let priceIndex: Map<number, WholesalePricePoint> | null = null;
  const source =
    tariff.priceSource === 'custom'
      ? (tariff.customPrices ?? [])
      : tariff.priceSource === 'builtin'
        ? (options.builtinPrices ?? [])
        : null;
  if (source) {
    priceIndex = new Map(source.map((p) => [floorToInterval(p.epochMs), p]));
  }

  const lookup = (ctx: PriceContext): { imp: number | null; exp: number | null } => {
    if (priceIndex) {
      const point = priceIndex.get(floorToInterval(ctx.epochMs));
      return {
        imp: point?.importPricePerKwh ?? null,
        exp: point?.exportPricePerKwh ?? null,
      };
    }
    return { imp: ctx.datasetImportPrice, exp: ctx.datasetExportPrice };
  };

  return {
    dailySupplyCharge: tariff.dailySupplyCharge,
    importCost: (kwh, ctx) => {
      const { imp } = lookup(ctx);
      if (imp === null) return priced(0, 0, true);
      const rate = imp + tariff.importAdderPerKwh;
      return priced(kwh * rate, rate);
    },
    exportRevenue: (kwh, ctx) => {
      const { exp } = lookup(ctx);
      if (exp === null) return priced(0, 0, true);
      // Negative wholesale prices flow through: exporting can cost money.
      const rate = exp - tariff.exportAdderPerKwh;
      return priced(kwh * rate, rate);
    },
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

type PricerFactory = (tariff: Tariff, options: PricerOptions) => TariffPricer;

const PRICER_FACTORIES: Record<Tariff['kind'], PricerFactory> = {
  fixed: (t, _o) => createFixedPricer(t as FixedTariff),
  timeOfUse: (t, _o) => createTouPricer(t as TimeOfUseTariff),
  tiered: (t, _o) => createTieredPricer(t as TieredTariff),
  wholesale: (t, o) => createWholesalePricer(t as WholesaleTariff, o),
};

export function createTariffPricer(tariff: Tariff, options: PricerOptions = {}): TariffPricer {
  const factory = PRICER_FACTORIES[tariff.kind];
  if (!factory) throw new Error(`Unknown tariff kind: ${(tariff as Tariff).kind}`);
  return factory(tariff, options);
}
