# Changelog

## 0.10.5 (2026-12-21)

- Tap **Swings** on the overview card to see each tank sensor’s three largest temperature swings in the last
  24 hours. The report opens on the sensor with the largest swing and shows incident counts and rejected readings.
- Expand an incident to see the temperature sequence, timing, filter decision, display changes and any burner or
  element changes. The card uses the existing variation sensors and needs no dashboard configuration changes.

## 0.10.4 (2026-12-21)

- History window: dragging across the day strips or on the zoom bar no longer snaps to 5 minutes, and there is no
  30-minute minimum. A selection follows the mouse exactly, down to a second. Windows under 15 minutes show seconds in
  their times, the time axis, the pointer and the day figures.
- Zoom bar: a short window is drawn at least 12 px wide, with its handles just outside it, so it can still be moved and
  resized. A click on the bar without dragging no longer starts a window, and a grabbed end no longer jumps to the
  pointer.
- Show menu: schedule windows shorter than 30 minutes keep their length.

## 0.10.3 (2026-12-21)

- The gas load shedding card is now the **Heating history** card (**ezGeyser heating history** in the card picker),
  since it also shows schedules, timers, gas and electric heating and the tank temperature. Its type,
  `custom:ezgeyser-load-shedding-card`, is unchanged, so dashboards keep working. Its History window now has the same
  title, and the episode list under it is now headed **Load shedding episodes**.
- History window: drag across the day strips with a mouse to select a time window and zoom to it. The selection snaps
  to 5 minutes and is at least 30 minutes long. Escape cancels it. On touch, pressing and sliding still moves the
  pointer.

## 0.10.2 (2026-12-21)

- Add top and bottom temperature variation diagnostics using pyezgeyser 0.4.0. Each shows the largest
  one-minute swing over the past day, the top three incidents and counts by type across restarts.
- The vacation blueprint now has a **Resume offset** of 5 to 10 °C below the pause point. With the default
  offsets and a 55 °C target, the 30-second hold thresholds are 52 °C to pause and 47 °C to resume.

## 0.10.1 (2026-12-20)

- Add an optional **Vacation mode** switch, disabled by default. It sends `POST /setVacation`, the integration's only
  command; polling stays read-only.
- Add an automation blueprint that turns vacation mode on at the target, or after 30 seconds at a configurable
  **Pause offset** below it (−3 °C by default), and off after 30 seconds 7 °C below it.
- README: rewritten for temperature filtering, vacation mode and the pyezgeyser library.

## 0.10.0 (2026-12-20)

- Choose Off, Standard, Enhanced or Aggressive temperature filtering per geyser in Configure. Standard remains the
  default. Enhanced and Aggressive use pyezgeyser 0.3.0 to check sudden temperature changes before smoothing.
- Temperature entities now update when filtering advances across identical device responses.

## 0.9.0 (2026-12-19)

- The geyser is now read through [pyezgeyser](https://github.com/basghar/pyezgeyser), a library for its local API, which
  also does the temperature and Wi-Fi RSSI smoothing, unchanged. Home Assistant downloads it with the update, so the
  first start after updating needs internet access. Entities, attributes and cards are unchanged, and the integration
  still sends only the same four read-only requests.

## 0.8.7 (2026-12-18)

- Card: the badge opens the **History** page for the last day of everything it reports on: gas load shedding, both
  sensor checks, the Wi-Fi level, the cloud link and the device clock. During load shedding the chip's word still
  opens the load shedding details.

## 0.8.6 (2026-12-18)

- The gas load shedding card now shows the bottom tank temperature over each day's heating and waiting bars.
  All selected days share a scale. The lowest reading in the visible hours touches the bottom edge and the highest
  touches the top. The legend shows the range, which updates as you zoom or change dates.
- In History, choose **Top**, **Bottom** or **None** above the graph. The dashboard keeps showing the bottom sensor.
  Hover or press a strip in either view to see the bottom reading at that time, even when the line is hidden.

## 0.8.5 (2026-12-14)

- Load shedding card and history: the pointer snaps to the start or end of an event within 6 px, so you can read its
  exact minute: the schedule, the timer, a wait, gas, electric, and each failed try once zoomed in far enough to tell
  them apart. A snapped line has a filled marker, and the pop-up names what happens then, such as "wait ended, gas
  started" or "try 4 failed".
- On a touch screen the pop-up no longer sits under your finger: it goes well above the touch point, or beside it
  when there is no room above.

## 0.8.4 (2026-12-14)

- Load shedding card and history: point at a day strip to see what happened at that moment. A line marks the time on
  that day, with a fainter one on the other days, and a pop-up gives the day and time, then the timer or schedule,
  the wait for gas (its times, length, failed tries and how it ended), and heating on gas or electric, each with its
  full times. With a mouse it follows the pointer; on a touch screen press and slide. A tap on the card still opens
  the day's list.

## 0.8.3 (2026-12-14)

- Load shedding: each day strip now shows what was planned and what happened. A tint marks the schedule and the
  timer. The top half has the time waiting for gas, with a line per failed try, and the time on gas. The bottom half
  has the time on electric. Today greys out the hours still to come. All of it comes from the recorded history of the
  geyser's target, vacation mode, timer, burners and elements; no new entities.
- Load shedding card: each day's line says how long it waited, a legend explains the strip, and corners are square.
- Load shedding history: every range has a strip per day, and more than 7 days scroll. The bars view is gone. The day
  line gives each day's waiting, gas and electric time, under a summary sentence.
- Load shedding history: the time-of-day filter becomes a zoom. Pick a schedule or timer window, or the whole day,
  under **Show**, or drag the zoom bar under the strips; the arrow keys work too. The strips, the day figures, the
  summary and the episode list follow it; the tiles still count the whole range.
- Load shedding episode: shows the schedule or timer it fell in, when electric took over, and the tries in a grid,
  and says when the geyser stopped because the schedule or timer ended. The **History** and **Close** buttons go;
  close with ×.

## 0.8.2 (2026-12-09)

- Load shedding history: a time-of-day filter. Drag across the day strips to pick a time window, snapped to 15
  minutes; drag it to move it or its edges to resize it, or use the arrow keys. Episodes outside it fade in the strips,
  and the list shows every episode inside it, with how many on how many days, the time without gas and when they
  started. Tap outside the window, or the × on its chip, to clear it. It stays when the range changes while the chart
  has strips, and the tiles keep counting the whole range.
- Load shedding history: the close button moves onto the title row, the window drops the Load shedding badge (the
  card keeps it), and on a wide screen the presets and the range arrows share one row.

## 0.8.1 (2026-12-09)

- Load shedding card: **History ›** in the footer opens the load shedding history full screen. Pick **Today**,
  **7 days**, **30 days** or **Custom** dates and step back and forward with the arrows. Tiles give the episodes, the
  tries, the time without gas and the longest episode. **By day** has a strip per day for up to 7 days, and a bar per
  day of time without gas for longer ranges. Then comes the episode list. Tap an episode to see when each try failed,
  when the flame lit, and a link to Home Assistant's History page for that time. Days older than the recorded history
  are marked as such. A wide screen puts the chart and the list side by side. Light and dark themes.
- Load shedding card: an episode's duration now agrees with its times. "2:47 – 2:50 PM" says 3 min, not 4, and the
  footer total adds up the same way.

## 0.8.0 (2026-12-09)

- New **ezGeyser load shedding** card (`custom:ezgeyser-load-shedding-card`): one geyser's gas load shedding over the
  last 3 days, from Home Assistant's history of its load-shedding, failed-ignition and flame entities. Each day is a
  24-hour strip, with amber bands for time without gas, a green dot where the flame lit, a striped band while it is
  still going, and a now marker. Tap a day to list its episodes: when each started and ended, how long it lasted,
  the tries, and whether it lit, stopped trying or is still going. The footer gives the total time without gas. Pick
  the geyser under **Edit > Add card**, and change it later in the card editor. In a sections view it takes a whole
  section's width. It adds no entities and no history, and needs the load-shedding entities of 0.7.0 or later.

## 0.7.0 (2026-12-05)

- Card: gas load shedding, as designed with the Android app. The badge says **Load shedding** with a struck-through
  flame, or counts it among the issues, and the status chip strikes its flame: amber with the minutes to the retry
  (**↻ 7 min**) while nothing heats, red **Heating** while the elements heat, and **Retrying** through a retry the card
  saw, while the geyser wants heat (up to 10 s). The badge or the chip's word opens a details window with the retry
  time, what heats meanwhile, and the failed-ignition and waiting totals. An unreachable card shows it muted under the
  last known values. Screen readers hear when it starts and ends, even beside other issues, but not the countdown,
  and not right after stale values. It behaves as in the Android app. New README screenshots.
- Card: on a narrow card, the status chip keeps or drops its word on every card of that width alike. The word counts
  as the widest the chip can say, **↻ 10 min**, as in the Android app.
- Card: screen readers hear several issues as one sentence (**3 issues: gas load shedding, top sensor fault, weak
  Wi-Fi.**), and the badge's tooltip lists them a line each.
- Gas load shedding, from the geyser's `gas` and `lsMin` readings: **Gas load shedding** (on while the geyser waits
  10 minutes to retry gas after a failed ignition), **Gas retry** (when it tries next), and two running totals that
  survive restarts and keep long-term statistics, **Gas failed ignitions** and **Gas load shedding time** (minutes).
  They change only when a failure is seen or a wait ends, so they add a few history rows per failure.
- Heating modes, as in the Android app: **Next scheduled event** gains a `heating_mode` attribute, the schedule's
  source and switch-over as one choice: `gas_only`, `gas_backup`, `electric_only`, `electric_backup` or `hybrid`, and
  `null` for an unknown source. A schedule that leaves switch-over out reads as off. `source`, `source_code` and
  `switch_over` stay; `switch_over` is now named **Switch-over**, since it works both ways.
- **Breaking:** source codes 2 and 3 are named from the geyser's firmware. **Heating source** and the next event's
  `source` now read `electric` and `hybrid` (shown as **Both together**) for them instead of `unknown`; automations that matched `unknown` for those
  codes need updating. Any other code is still `unknown`.
- Card: the details window shows one **Heating mode** row instead of **Heat source** and **Switch-over**: flame and
  bolt in their colours (a backup at half strength after an arrow, Both together joined by a plus), the mode's name, and a
  line on what it does. The option is now **Show heating mode in schedule details** (still `show_heat_source`).
- Card: the **Mode** pill shows the bolt for electric and both icons for Both together, without the arrow, since the live
  source is never a mode.
- Card: remove the ⓘ button from the header. The main reading opens the same details, so the box-and-gear device page
  action is now the only one after the badge.
- **Next scheduled event** follows a running timer. The geyser applies no schedule while a timer runs, so the event is
  now the timer's end, with what applies then: the latest entry for that day that started by then, or the geyser's
  defaults (heating off, gas, no switch-over; `repeat_days` `null`). A new `timer_end` attribute is `true` for it. The
  end is the geyser's `presetTimer` from `GET /data`, read once per new timer (or its clock plus the minutes left),
  so the sensor changes only when a timer starts, its end is corrected, or it ends.
- Card: a timer's end shows a clock instead of the calendar, and its details window says **Timer ends** and what the
  schedule, or no schedule, sets then. New README screenshots of both.

## 0.6.10 (2026-11-15)

- Card: the footer says the state only. The status chip no longer shows the timer (**Timer remaining** is unchanged),
  shows **Heating** or **Idle** only while it fits on the line, leaving it out whole rather than shortened, and shows
  no word for a lone flame, which the half-lit flame already says; screen readers still hear the full state. The chip
  is a slight red while heating, gas or electric, and taller, with larger heat icons, matching the Android app.
- Card: the footer is centred between the divider and the card's bottom edge, the mode pill matches the taller chip,
  the two bars under each heat icon have a clear gap, the Wi-Fi, cloud and clock icons are larger, and the title-row
  actions slightly smaller. Cards narrower than about 255 px now wrap the footer, and narrower than about 170 px the
  mode pill too.

## 0.6.9 (2026-11-15)

- **Network Wi-Fi signal** gains a fifth level: **Weak** is now -71 to -80 dBm and **Very weak** (`very_weak`) -81 dBm
  or less, the same in the Android app. A geyser sends so little that a weak signal still works, so the card's
  **Weak Wi-Fi** issue and amber Wi-Fi icon now mean Very weak only; Weak shows the dot alone, uncoloured.
- An `rssi` of 0, which the geyser sends while not connected, is now no reading: both Wi-Fi sensors are unknown instead
  of Excellent and 0 dBm.
- Schedules run only on their flagged days, as the geyser does: an entry with no days never runs, and a one-off no
  longer fires at its next time on any day. `repeat_days` is always a list of days, and the card says **No days**
  instead of **Once**.
- Card: gas is drawn as a flame instead of a teardrop, the same icon as the Android app.

## 0.6.8 (2026-11-13)

- Card: each tank half is coloured by its own sensor's reading, from blue for cold water (15 °C and below) through
  lavender, orchid, magenta and rose to red at 60 °C. Unequal readings are pushed one degree further apart, so even a
  1 °C difference shows. The halves are equal and separated by a small gap; a sensor that is not reporting is grey
  hatching. The bar's label reads, for example, "Top 52.4 °C, bottom 49.0 °C".

## 0.6.7 (2026-11-13)

- Card: require both flame sensors for gas **Heating**; either electric element still counts as heating. A lone
  flame input with both elements off shows **Flame detected** in an outlined chip. Individual sensor bars remain visible,
  and an active element with only one flame input uses the electric tint.

## 0.6.6 (2026-11-12)

- Card: the electrical icon and its bars form one history button, selecting one or both elements according to
  the card's **Electric elements** preference. Both flame and electrical history open the last six hours ending now.

## 0.6.5 (2026-11-12)

- Card: the flame icon and both sensor bars form one button that opens Home Assistant's History page with both
  flame sensors selected. Renamed entities are supported.

## 0.6.4 (2026-11-12)

- Keep the next scheduled event at its configured wall time. Small device clock differences could previously make
  a 04:30 schedule display as 04:29.

- Card: the target sits beside a thermometer icon. A target of 0 shows **Target not set**; a missing target still
  shows **Target unknown**.
- Card: the footer text is just **Heating** or **Idle**, and empty while the heating status is unknown. The selected
  heat source moves to a footer mode pill with flame and bolt icons; an unrecognised source reads **Unknown**.
- Card: the heat icons, **Heating** or **Idle** and the timer share one footer status chip. It is outlined while idle,
  tinted in the gas or electric colour while heating (gas when both heat), and outlined with only the dimmed icons while
  the heating status is unknown.
- Card: the Wi-Fi status is icon-only at every width; its tooltip, its label and the details it opens give the level.
  Unlit arcs stay visible, muted.
- Card: in a narrow card the mode pill loses its word first, then the timer's text is left out, then the state text is
  shortened. Cards narrower than about 260 px move the Wi-Fi and cloud icons to a second footer line, and narrower than
  about 185 px the mode pill too, so the footer no longer overlaps and **Unknown** always shows in full.
- Update the README screenshots and their descriptions. Every scene is now a state the geyser can be in: no heating in
  vacation mode, elements only on electric or Both together, and Boost only with both elements on.

## 0.6.3 (2026-11-12)

- Round the optional **Network Wi-Fi RSSI** sensor to 5 dBm steps, with a 1 dBm buffer around rounding boundaries
  to keep small fluctuations out of history. It remains disabled by default. The card's **Network Wi-Fi signal**
  still stores only a level, with no numerical RSSI attribute.

## 0.6.2 (2026-11-11)

- Card: add a top-right action that opens the geyser's embedded configuration page at `http://<device address>/`
  in a new browser tab. It uses the current device-registry address, shows that address in its tooltip, and is
  dimmed and disabled while unreachable. The custom gear-and-arrow and info icons use 95% of the status pill's visible
  height, with proportional widths, 10 px gaps and expanded 48 px touch targets.
- Card: the Wi-Fi icon sits 2 units higher in its 24-unit box, so its dot rests on the level word's baseline, level
  with the cloud; it sat low. The same in the Android app.

## 0.6.1 (2026-11-11)

- Card: the Wi-Fi icon lights 3 arcs for Excellent, 2 for Good, 1 for Fair and only the dot, in amber, for Weak; all
  three arcs are always drawn.
- Card: whether the readings stack no longer depends on what a card shows. Every card stacks below one width (about
  295 px with the default font), measured from a fixed widest-case sample with the card's own styles, the same rule as
  the Android app.
- Card: the name is 16 px.

## 0.6.0 (2026-11-11)

- Add five read-only entities from fields `/quickStatus` already sends, with no new requests: **Network Wi-Fi
  signal** (Excellent, Good, Fair or Weak, at the Android app's -50/-60/-70 dBm bands), **Network Wi-Fi RSSI** in dBm
  (disabled by default), **Network cloud connection**, **Device clock** (a problem while the geyser's clock is more
  than 2 minutes from Home Assistant's) and **Timer remaining** (the raw number; its unit is unverified). All but the
  timer are diagnostic. A firmware that leaves one of these fields out still works; only that entity is unknown.
- Keep the last schedules read when an `/api/schedules` read fails or is unreadable, as the Android app does, instead of
  showing "No schedule" until the next read a minute later.
- Card: a bigger reading (36 px) and tank bar; a right column of the
  target, the next event and, while on, the Boost (now a rocket) and Vacation chips; Wi-Fi level, cloud link and a
  clock warning at the end of the footer; the timer's time left while it runs. Every card keeps the same height, with
  the right column always centred.
- The badge now covers connectivity too: **All OK**, one problem by name (**Top sensor**, **Bottom sensor**, **Weak
  Wi-Fi**, **Cloud offline**, **Clock off**), or **N issues**.
- The card adapts from measured widths instead of its column width: in a narrow card the chips lose their words, then
  the Wi-Fi word and the timer's text are left out, then the state text is shortened. Text no longer shrinks. Cards
  narrower than about 270 px always stack their readings, so cards side by side keep the same height.

## 0.5.5 (2026-11-11)

- Redesign the card's right column: always two end-aligned lines, the current target and the next scheduled event as
  "6:00 AM +1 → 60°". The "+1" badge marks tomorrow (+2 and so on further ahead); an event that turns heating off
  shows "→ Off", and no event shows "No schedule". Screen readers hear the whole line as one sentence.
- Select the event line for a details window: date and time, target, heat source, switch-over from gas to electric,
  and repeat days. A new card option, **Show heat source and switch-over in schedule details**, hides those two rows
  for single-source geysers. On by default.
- Add the next event's settings as attributes of **Next scheduled event**: `target_temperature` (in your temperature
  unit), `heating_off`, `source`, `source_code`, `switch_over` and `repeat_days`.
- Add **Heating vacation mode**, a read-only binary sensor from `/quickStatus`.
- Move the Boost and new Vacation tags to the footer, and remove "Read-only" and "Sensor fault" from it. Every card is
  now the same height.
- The tank bar now spans exactly the main reading and the line under it.
- Fix the card failing to show its last update time when an optional entity, such as the new vacation sensor, is
  missing or disabled.

## 0.5.4 (2026-11-11)

- Smooth the top and bottom tank temperatures: a median of the last 5 readings, a 10-second average and a 0.2 °C
  deadband. History drops from about 2,600 rows an hour per sensor to about 5 to 15 while cooling or idle; the card
  still updates every second and follows a heat-up within about 30 seconds. Other entities are unchanged.
- Add **Temperature top raw** and **Temperature bottom raw**, disabled by default, with every unsmoothed reading.
- Update the README screenshots to show the next scheduled event.

## 0.5.3 (2026-11-11)

- Open the corresponding entity details from individual card readings and each gas or electric sensor.

## 0.5.2 (2026-11-11)

- Show the next scheduled event on the overview card using a read-only timestamp sensor.
- Read schedules every minute; invalid schedules and an incorrect device clock show an unknown time. Weekday order follows the Android app’s unverified Sunday-first assumption.

## 0.5.1 (2026-11-11)

- Rename the burner entities to identify the left and right flame sensors on one burner.

## 0.5.0 (2026-11-11)

- Select the geyser by Home Assistant `device_id` using the standard device selector in the card editor.
- Resolve all readings through entity registry membership and stable integration unique IDs, without guessing
  entity IDs from a shared prefix. Refresh mappings on entity registry changes, including individual renames.
- Keep legacy entity and explicit mapping configurations working; migrate to `device_id` for rename resilience.
- Show registry loading/failure states and prevent opening more-info for nonexistent entities.

## 0.4.2 (2026-11-11)

- Automatically serve and register the bundled dashboard card, so installing the integration is sufficient for
  **ezGeyser overview** to appear in **Add card** after a restart and browser refresh. No file copying is needed.
- Add a visual geyser selector and settings for the name, main sensor, element count and theme. Resolve selected
  devices through the entity registry to support renamed entity IDs.
- Version the resource URL on upgrades and migrate earlier manual resource entries without changing dashboards.
- Update installation instructions for Home Assistant 2026.11 Marketplace.

## 0.4.1 (2026-11-11)

- Add local Home Assistant branding using the Android app’s original calendar-and-flame icon, with transparent
  256px and 512px PNGs. This replaces the missing-icon placeholder after updating and restarting Home Assistant.

## 0.4.0 (2026-11-11)

- Add the responsive ezGeyser overview dashboard card with light/dark palettes, temperature and target readings,
  Boost, health badges, and custom flame/bolt icons with individual burner-side and element indicators.
- Split the tank bar into physical top and bottom halves, with continuous temperature colours and added relative
  contrast for small differences. Faulty sensors show dashes and hatched halves.
- Show unknown, missing-entity and unreachable states, with session-local last-known readings when available.
- Support single-element displays, bottom-as-main, renamed entity mappings, keyboard access and HA more-info.
- Bundle the card JavaScript with the integration; copy it to HA `www` and register it as a dashboard resource as
  described in the README. No additional entity types or device controls are introduced.
- Add frontend regression tests and a CI validation job.

## 0.3.1 (2026-11-11)

- Binary sensors show descriptive states: sensor OK shows **OK / Fault**, burners **Flame / No flame**, elements
  **Heating / Off**, boost mode **Active / Inactive**. The stored states are still `on` and `off`, so automations and
  history are unchanged.
- Heating source is now a list sensor with the options Gas, Electric, Hybrid and Unknown. Only code 1 (Gas) is
  confirmed; any other code shows as Unknown, with the raw value in the `source_code` attribute. **The state changes
  from `Gas` to `gas`**: update any automation that compares it.

## 0.3.0 (2026-11-11)

First release.

- One device per geyser, identified by its MAC address and named by you; the name is the prefix of its entity IDs.
- Discovery through DHCP (`ezgeyser-*`) and mDNS (`_http._tcp`, `ezgeyser*`), a scan when the address is left empty,
  adding by IP address, and reconfiguring the address of the same geyser.
- 11 entities from `/quickStatus`, read every second: five temperature entities and six heating entities.
