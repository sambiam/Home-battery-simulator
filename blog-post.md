# Simulating My Way to a Better Energy Tariff

## Why I built this

My electricity supplier gives me access to wholesale energy prices through Home Assistant — half-hourly rates that swing wildly depending on demand, wind, and time of day. Sitting on top of that data is a home battery, solar panels, and an EV, all of which get charged and discharged automatically depending on the tariff I'm on and the rules I set up for them.

The problem: I had no easy way to know if I was actually on the *right* tariff, or running the *right* automations. Every supplier and every plan makes big claims about savings, but with an EV, a battery, and solar all interacting, the real answer depends entirely on my own consumption and generation patterns — not some generic example on a comparison website. I wanted to know, using my actual historical Home Assistant data: would I save more on an EV-specific overnight tariff? Would a different battery charge/discharge strategy make a bigger difference than switching plans at all?

So I built a simulator that replays my real historical import/export data against different wholesale tariffs and different automation strategies, and shows me the difference in £ terms.

## What it does

- Imports historical energy data from Home Assistant (consumption, solar generation, EV charging, battery state)
- Lets you define different tariff structures (e.g. flat rate, wholesale passthrough, EV/off-peak plans)
- Lets you define different battery/EV charging strategies
- Backtests each combination against your real historical data
- Compares the results side by side so you can see which combination actually saves the most money

## Screenshots

*[Screenshot: Import page — connecting to Home Assistant and pulling in historical data]*

*[Screenshot: Strategy editor — configuring a tariff and battery/EV automation strategy]*

*[Screenshot: Results page — baseline tariff vs. an EV saver tariff, side by side cost comparison]*

## My setup

For context, this is running against my own home: solar panels, a home battery, and an EV, all managed through Home Assistant. That combination is exactly why generic tariff comparisons don't cut it for me — the value of a cheap overnight rate, for example, depends heavily on how much of my EV charging and battery charging I can actually shift into that window, and that's precisely what the simulator lets me test before committing to a plan switch.

## Try it out

The app is live here: **[home-energy-simulator.sambiam.workers.dev](https://home-energy-simulator.sambiam.workers.dev/)**

And it's fully open source — the code is on GitHub. I built this purely to answer a question for myself, so it's not polished into a general-purpose product, but feel free to use it, fork it, or build your own (probably better) version from it. If you have ideas for improving it, I'd love to hear them.

*[Link: GitHub repository]*
