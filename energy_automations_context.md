# Energy automation extract

This is a reduced and anonymised Node-RED export intended as source material
for a codebase LLM. It contains **494 objects** across three
logical areas:

1. **Battery import/export optimisation**
   - forecast import and feed-in price ranking
   - discharge during high export-price periods and price spikes
   - stop-discharge floors and loss avoidance
   - grid charging at negative/low prices
   - charging ahead of expected price spikes
   - solar shortfall coverage
   - overnight shortfall protection
   - battery SOC/DOD protection
   - solar export/isolation decisions
   - calculation of importable energy during negative prices

2. **Tesla charging**
   - charge from surplus solar
   - charge during negative or sufficiently low import prices
   - variable charge thresholds based on the export-price opportunity cost
   - stop charging when the energy budget is exhausted or prices rise
   - vehicle location, cable, battery and charging-state refresh logic

3. **Heating and cooling demand**
   - predicted heating/cooling energy for upcoming periods
   - indoor-temperature forecasting from weather and current indoor conditions
   - price-, temperature- and spare-energy-aware HVAC operating bands

## Deliberately excluded

- lighting flows
- irrigation and garden flows
- general appliance automations
- arrival, departure, sleep and wake-up sequences
- general vent routing and room-following logic
- nursery-specific temperature management
- fireplace monitoring
- camera analysis
- generic battery-device notifications
- the unrelated kitchen-light/battery-unavailable branch on the original
  Energy Management tab

## Anonymisation applied

| Original pattern | Replacement |
|---|---|
| Address-bearing import tariff entity | `sensor.site_import_price` |
| Address-bearing export tariff entity | `sensor.site_export_price` |
| Address-bearing import forecast entity | `sensor.site_import_price_forecast` |
| Address-bearing export forecast entity | `sensor.site_export_price_forecast` |
| Primary user's phone notification target | `notify.mobile_app_primary_user_phone` |
| Primary user's phone location | `sensor.primary_user_phone_location` |
| Named user presence/sleep entities | `input_boolean.primary_user_*` |
| Locality-specific weather entity | `sensor.local_area_temperature_feels_like` |
| Unique Tesla connection UUID entity | `binary_sensor.tesla_connection_status` |
| Private IPv4 addresses, if present | `192.0.2.10` |
| Email addresses, if present | `user@example.invalid` |

Node-RED object IDs were retained because they are random graph identifiers and
are required to preserve group and wire relationships.

## Main groups retained

- Evening/morning logic: Discharge when price in top price slots - non spike
- Turn off discharge if outside of top prices 
- Battery charging from grid
- tesla charging
- find lowest day buy price
- Sort forecast sell prices high to low. Set floor price based on lowest price in energy budget
- find lowest night buy price
- set floor price for stopping discharging
- Solar Cutoff time
- Heating and cooling energy predictions
- Airconditioner logic - set bands based on temperature, price and spare energy
- solar isolator toggle
- calculate total importable kwh at negative prices
- Battery protection - Set DOD and SOC when not very profitable
- Cover shortfalls overnight
- charge if battery low. Switch off charging when price floor rises or energy budget runs out
- Price spike 
- avoid paying to discharge
- Stop charging battery if price rises
- Charge when best price is low
- charge using solar
- Stop charging when best price is more than 4 cents
- Update tesla states
- Discharge on positive price when battery full and solar high
- cover solar shortfall
- turn off fast charging when battery full
- Turn on AC if profitable
- Charge from the grid when import price is negative 
- empty the battery when lots of negative prices
- charge from grid if a spike is expected
- charge when import price negative
- variable charging amount - charge more when floor price is low
- Turn off charging - use variable thresholds depending on floor price

## Recommended interpretation

Treat this export as behavioural source material rather than a clean software
specification. A replacement application should separate:

- Home Assistant entity adapters
- tariff and forecast ingestion
- a normalized 5- or 30-minute time-slot model
- battery/solar/EV/HVAC state
- constraint evaluation
- decision policy
- command execution
- audit logging and simulation

Thresholds and battery capacities embedded in Function nodes should become
configuration values rather than remaining hard-coded.
