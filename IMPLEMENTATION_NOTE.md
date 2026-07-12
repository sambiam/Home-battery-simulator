# Energy automation implementation note

- Simulation resolution is the existing 30-minute local-time grid. All uploaded sources are resampled into `IntervalRow`; automations do not read raw CSV data.
- Whole-site household load is treated as already containing HVAC consumption. AC-only power is exposed as a perfect forecast proxy and is not added to physical load a second time.
- Historical solar is copied into a logically separate predicted channel marked `perfect_forecast_proxy`. Forecast balance uses predicted solar, projected whole-site load, current simulated battery energy, and committed loads only.
- Strategy schema version 2 adds end conditions, ANY/ALL behavior, maximum duration, validation state, contiguous priorities, EV configuration, and separate EV rule ordering. Legacy rules are retained and normalized rather than discarded.
- Missing source data invalidates affected rules at simulation time and produces warnings. Structurally invalid rules cannot be saved; merely unlikely rules remain saveable.
- Price ranking operates on tariff-resolved, normalized half-hour slots, supports midnight-crossing windows, selects exactly N slots, and breaks ties by timestamp.
- EV charging efficiency is fixed at 90%. Plugged-in availability—not inferred home presence—controls charging. Travel occurs on plug-out transitions and is divided evenly when a local day has multiple departures.
