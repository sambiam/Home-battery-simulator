# Home Battery Simulator

A **local-first web app** for backtesting Australian household electricity plans and home
battery/solar automation strategies against your own historical **Home Assistant** data.

Upload Home Assistant history CSV exports, map your sensors to standard fields, define
electricity tariffs and no-code battery automation rules, then simulate 6–12 months of
half-hour data to answer questions like:

- What would my bill have been on a fixed-rate vs time-of-use vs wholesale plan?
- How much did a battery charge/export strategy help or hurt?
- Which strategy was cheapest each month — and which specific days and half-hour
  intervals made the difference?

**Everything runs in your browser.** There is no backend; your data is parsed in a Web
Worker and persisted to IndexedDB on your machine only.

## Install & run

```bash
npm install
npm run dev        # development server
npm test           # unit tests (Vitest)
npm run build      # production build
npm run preview    # serve the production build
```

Requires Node 20+.

## Tech stack

Vite · React · TypeScript (strict) · Tailwind CSS · Zustand · Dexie (IndexedDB) ·
PapaParse · Luxon · Recharts · Vitest · Web Worker for parsing/simulation.

## Architecture

```
src/
  domain/     Pure, framework-free business logic (fully unit-tested)
    schema.ts            All shared types (versioning envelope, tariffs, rules, results)
    time.ts              Timezone-aware helpers (Luxon; default Australia/Adelaide)
    units.ts             Numeric/state parsing helpers
    haHistoryParser.ts   HA long-format CSV -> per-entity time series
    entityMapping.ts     Standard-field registry + auto-detection of known entities
    resampling.ts        LOCF / power-average / cumulative-delta resampling to 30-min grid
    derivedFields.ts     Recreated HA template sensors (energy budget, shortfall, spare energy…)
    tariffEngine.ts      Pricer registry: fixed, TOU, tiered (± TOU), wholesale
    strategyEngine.ts    No-code rule evaluation (field/action registries, plain-English summaries)
    simulationEngine.ts  Battery + grid simulation loop, daily/monthly summaries
    comparison.ts        Month/day/interval alignment and baseline diffs
    versioning.ts        Copy-on-write versioning helpers
    defaults.ts          Example tariffs & starter strategies
    priceCsv.ts          Advanced wholesale price CSV parser (HA or wide format)
  workers/    simulationWorker.ts + typed protocol + promise client
  store/      db.ts (Dexie schema & repositories), appStore.ts (Zustand orchestration)
  components/ UI (pages, editors, charts) — no business logic
  data/       Bundled sample wholesale price history (HA export format)
  tests/      Vitest suites for the domain layer
```

Design principles:

- **The domain layer is pure.** The worker, the UI and the tests all call the same
  functions; nothing in `src/domain` imports React, Zustand, Dexie or the DOM.
- **Registries over switch statements.** Tariff kinds, rule condition fields and rule
  actions are registered in one place each; adding a new tariff type, condition field or
  action does not touch the engines or the rule-builder UI wiring.
- **Heavy work happens off the UI thread.** CSV parsing, resampling and simulation run in
  a Web Worker; per-day price rankings and other static derived values are precomputed
  once per dataset rather than inside every rule evaluation.

## Versioning & reproducibility

Versioning is a core feature, not an afterthought:

- Tariffs, strategies (including their battery settings and constants) and datasets are
  **versioned entities** stored as immutable `[id, version]` rows.
- The moment a completed simulation references a version, that version is **locked**.
  Editing a locked entity transparently creates a new version (with optional change
  notes); unlocked drafts can still be edited in place.
- Every simulation result permanently records the strategy/tariff/dataset **id + version**,
  the **engine version**, the **run timestamp**, and full **snapshots** of every input —
  so historical results remain reproducible even as entities evolve.
- Duplicate any tariff or strategy to fork it as a new entity; version history (with
  notes) is visible in the editors.

## Home Assistant CSV format

The app expects standard HA history exports in long format:

```csv
entity_id,state,last_changed
sensor.50_cambridge_terrace_feed_in_price,0.015736720166666666,2025-12-31T14:00:00.000Z
sensor.50_cambridge_terrace_general_price,0.1657367344388889,2025-12-31T14:00:00.000Z
```

- `last_changed` is UTC ISO; the app converts to your local timezone (default
  **Australia/Adelaide**, DST-aware).
- `unknown`, `unavailable`, empty and non-numeric states become gaps (null), never zeros.
- Rows may be irregular, duplicated or missing — the app sorts, deduplicates, pivots to
  wide format and resamples onto a standard **30-minute grid**:
  - prices / SOC / forecasts: last observation carried forward (with a 6-hour staleness
    limit so long outages become gaps, not stale prices);
  - instantaneous power (kW): time-weighted average of the state step function;
  - cumulative energy counters (kWh): interval deltas with meter-reset detection
    (`sensor.today_*` daily resets are handled).
- Warnings are shown for missing columns, unparseable timestamps, non-numeric states,
  large gaps and missing price coverage.

### Exporting history from Home Assistant

Use the built-in **History** panel (select entities and a date range, then download CSV),
or query the recorder database and export `entity_id,state,last_changed`. Long-term data
is easiest via an InfluxDB/SQL add-on or the `history/period` API. Several files can be
uploaded together and are merged.

### Entity mapping

Well-known entities (e.g. `sensor.50_cambridge_terrace_general_price`,
`sensor.house_consumption`, `sensor.pv_power`, `sensor.solcast_pv_forecast_*`,
`sensor.total_energy_import`) are auto-detected; everything else can be mapped manually
on the Data Import page. Sign conventions for battery power and net grid power sensors
are configurable. Grid flows are taken from cumulative meters when available, otherwise
derived from a net grid power sensor, otherwise from house load − solar.

## Tariffs

Four built-in tariff types (all with a daily supply charge):

1. **Fixed** — flat import and feed-in rates.
2. **Time of use** — any number of time brackets with weekday/weekend and optional
   month (seasonal) restrictions; per-bracket import and optional feed-in rates;
   brackets may wrap midnight.
3. **Tiered** — daily kWh allowance with tier-1/tier-2 rates and daily reset; an
   interval crossing the allowance is split between tiers. Can combine with TOU
   brackets (bracket sets the base rate; tier 2 either replaces it or stacks on top).
4. **Wholesale** — prices per interval from (a) your dataset's mapped price sensors,
   (b) the bundled sample price history, or (c) an uploaded custom CSV (replace or
   merge). Negative prices and extreme spikes flow through untouched; intervals with
   missing prices are priced at $0 and flagged with a warning.

## Strategies & rules

A strategy = a tariff + battery settings (capacity, min/max SOC, charge/discharge power,
round-trip efficiency, reserve) + a prioritised list of **no-code rules** stored as JSON.

Each rule is `WHEN <conditions (AND)> THEN <action>` with a live plain-English summary.
Conditions can inspect battery SOC/kWh, prices, **price ranks** (within the day or the
remaining day), solar forecasts, solar shortfall, spare energy, remaining energy budget,
time of day, day of week, month, grid flows and predicted HVAC — with operators
`< <= > >= = != between not-between is-one-of is-not-one-of`. Rules never fire on
missing data.

Actions: do nothing · charge from grid (interval / to target SOC / fixed kWh) · export
from battery (interval / to target SOC / fixed kWh) · reserve battery · disable export ·
disable charging. Optionally, non-conflicting rules can combine in one interval.

When no rule fires the simulated battery **self-consumes** (charges from excess solar,
discharges to cover load) within its power, SOC and reserve limits; efficiency losses are
applied as √(round-trip) on each of charge and discharge. The **Baseline** strategy mode
replays recorded grid flows untouched.

The derived fields recreate the user's HA template sensors (`remaining_energy_budget`,
`solar_shortfall`, `spare_energy`, …) as tested TypeScript functions with configurable
constants (overnight-use curve, reserves, mode windows).

## Results & comparison

- **Results**: run one or all strategies; monthly & daily summaries (import/export kWh
  and cost, supply charge, net cost, average prices), monthly bar chart, daily line
  chart, best/worst days.
- **Compare**: pick 2+ runs, choose a baseline, see month-by-month and day-by-day
  differences with large divergences highlighted, then click any day to open the
  **interval inspector** — half-hour timestamps, prices, battery SOC of each strategy,
  which rule fired, and the per-interval cost difference.

## Known limitations

- Simulated battery behaviour is an approximation: when house load and solar power are
  not mapped, pre-battery net load is reconstructed from recorded grid flows (minus the
  recorded battery's power if mapped), which cannot capture curtailment or inverter
  limits.
- Rules see forecasts as recorded historically; the perfect-foresight fallback (actual
  remaining solar when no forecast entity exists) slightly flatters forecast-driven rules.
- Wholesale intervals without price data are costed at $0 (with a warning) rather than
  estimated.
- Demand tariffs, controlled-load circuits and export limits are not yet modelled.
- The recorded-SOC baseline assumes the dataset's battery sensor matches the configured
  capacity.

## Future extension ideas

The versioned, registry-based design is meant to grow:

- New tariff kinds (demand charges, capacity subscriptions) — one pricer factory each.
- New rule condition fields/actions — one registry entry each.
- Strategy optimisation / auto-generation: sweep rule parameters, run simulations in the
  worker, and store each candidate as a new strategy version with notes.
- Live AEMO price feeds, Solcast API import, multi-battery/EV models, PDF bill export,
  dataset merging across exports.
