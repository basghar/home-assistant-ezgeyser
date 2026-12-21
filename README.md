# ezGeyser Direct for Home Assistant

A Home Assistant integration that reads **ezGeyser** water heaters **directly over your local network**: tank
temperatures, heating, gas load shedding and the next scheduled event, with two dashboard cards to show them and an
optional vacation mode switch.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/dashboard-dark.png">
  <img alt="Four ezGeyser overview cards on a Home Assistant dashboard: idle with all OK, heating on gas, idle in vacation mode with no schedule, and heating on electric with a top sensor fault, weak Wi-Fi and the cloud offline. Each shows its target, or Target not set, and its next scheduled event on the right, and Heating or Idle in the footer" src="assets/screenshots/dashboard-light.png" width="754">
</picture>

> [!IMPORTANT]
> **Not affiliated with ezGeyser.** This is an independent project, not endorsed or supported by
> [ezGeyser](https://ezgeyser.com/) or its makers. It reads the same JSON API that the geyser's own local web page
> uses, and has been tested against responses captured from one geyser (Hybrid v2, firmware 1.4.0). Every value is
> what the geyser reports, and **none of the values is a safety signal.**

## Features

- **Local.** It never talks to the vendor's cloud. Its one control is the optional
  [vacation mode switch](#vacation-mode), with a blueprint that pauses heating once the tank is hot.
- **Finds your geysers** on its own; you just name them.
- **Two dashboard cards:** the [overview card](#geyser-overview-card) for each geyser, and the
  [gas load shedding card](#gas-load-shedding-card) for its last 3 days without gas.
- **Gas load shedding:** see when the geyser is waiting to retry gas, and how often ignition fails.
- **Steady readings:** [temperature filtering](#temperature-filtering) per geyser, and temperatures and Wi-Fi levels
  that store a few history rows an hour instead of thousands.

## Install

Requires Home Assistant 2026.10 or newer. ezGeyser Direct is not in the Marketplace's community catalog yet, so you
add it from its GitHub link once. After that it installs and updates like any other Marketplace item.

[![Open your Home Assistant instance and open this repository in the Marketplace.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=basghar&repository=home-assistant-ezgeyser&category=integration)

The button opens this repository in your own Home Assistant's Marketplace (HACS on 2026.10). Confirm **Add custom repository**, then continue from
step 4 below. Step by step, on Home Assistant 2026.11 or newer:

1. Open **Settings > Marketplace**. The first time, read the warning, select **I understand the risks and agree**,
   then **Continue**.
2. Open the **Add from link** tab.
3. Enter `https://github.com/basghar/home-assistant-ezgeyser` as the **GitHub link**, choose **Integration** as the
   **Type** if asked, and select **Add**. If Home Assistant asks you to **Connect GitHub**, do so and add the link
   again.
4. On the **ezGeyser Direct** page, select **Install**, check the version, and confirm.
5. Select **Restart Home Assistant** when prompted, then refresh your browser.
6. Select **Set up** on the same page, or follow [Add a geyser](#add-a-geyser).

**Home Assistant 2026.10** has HACS instead of the Marketplace: open **HACS > ⋮ > Custom repositories**, add the same
link with type **Integration**, download **ezGeyser Direct**, and restart.

**Manual install:** copy `custom_components/ezgeyser/` into your Home Assistant `config/custom_components/` folder and
restart. Copy it again to update.

**Updates** show in **Settings > Marketplace > Updates**. Install the update, restart Home Assistant, and refresh your
browser so the cards load their new version. The first restart after an install or update needs internet access, so
Home Assistant can install the [pyezgeyser](https://github.com/basghar/pyezgeyser) library.

**Uninstall:** open **ezGeyser Direct** in **Settings > Marketplace > Installed**, select **Uninstall**, and restart.
Home Assistant warns you first if this also deletes your geysers' devices and entities.

## Add a geyser

You name each geyser. The name becomes the device name and the start of every entity ID.

- **Discovered:** after the restart, a **Discovered: ezGeyser** card appears under **Settings > Devices & services**
  for each geyser on your network. Select **Add**, type a name such as `Kitchen`, and submit. Home Assistant finds
  geysers when they get their address from your router (DHCP; the geyser calls itself `ezgeyser-…`) or announce
  themselves on the network (mDNS).
- **Scan:** select **Settings > Devices & services > Add integration > ezGeyser Direct**, leave the address empty, and
  submit. The integration looks for geysers for up to 8 seconds and lists the ones not added yet.
- **By address:** in the same dialog, type the geyser's IP address, for example `192.168.1.50`.

Give each geyser a fixed address in your router (a DHCP reservation). If its address changes anyway, discovery updates
it, or you can change it with **Reconfigure** on the integration's entry. The integration recognises a geyser by its
MAC address, so it refuses to switch an entry over to a different geyser.

## Dashboard cards

The integration registers both cards itself: there are no files to copy and no resources to add. They have no
dependencies, talk only to Home Assistant, and follow its light or dark mode. Add them with **Edit > Add card** on a
dashboard, one card per geyser. If a card is not in the list, see [Troubleshooting](#troubleshooting).

### Geyser overview card

The real card with simulated readings: light theme on the left, dark on the right.

<table>
  <tr>
    <td width="50%" align="center"><b>Idle</b><br><img src="assets/screenshots/idle.png" width="408" alt="Upstairs idle on gas: 39.5 °C top, 35.1 °C bottom, target not set, next event 9:30 PM to 55°, Wi-Fi Good"></td>
    <td width="50%" align="center"><b>Heating on gas</b><br><img src="assets/screenshots/gas-heating.png" width="408" alt="Kitchen heating on gas to 55 °C, both flame sensors on, Wi-Fi Fair, dark theme"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>Heating on both elements, with Boost</b><br><img src="assets/screenshots/electric-heating.png" width="408" alt="Laundry heating on both electric elements with Boost"></td>
    <td width="50%" align="center"><b>Three issues</b><br><img src="assets/screenshots/sensor-fault.png" width="408" alt="Guest Bathroom heating on electric with a top sensor fault, very weak Wi-Fi and the cloud offline: the badge says 3 issues, dark theme"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>Timer running</b><br><img src="assets/screenshots/timer.png" width="408" alt="Master Bathroom heating on gas to a timer's 45 °C; the timer ends at 7:30 PM, shown with a clock icon, then heating turns off"></td>
    <td width="50%" align="center"><b>Unreachable</b><br><img src="assets/screenshots/unreachable.png" width="408" alt="Garage unreachable: the badge says Unreachable and the last known values are muted, with when they were last available, dark theme"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>Gas load shedding, nothing heats</b><br><img src="assets/screenshots/load-shedding.png" width="408" alt="Kitchen during gas load shedding on gas only: the badge says Load shedding with a struck-through flame, and the amber status chip shows the struck-through flame and 7 min to the retry"></td>
    <td width="50%" align="center"><b>Gas load shedding, the backup heats</b><br><img src="assets/screenshots/load-shedding-backup.png" width="408" alt="Upstairs during gas load shedding on gas with electric backup: the badge says Load shedding, and the status chip shows the struck-through flame, a lit element and Heating, dark theme"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>Next event details</b><br><img src="assets/screenshots/details.png" width="408" alt="Next scheduled event window over its card: today 9:30 PM, target 55 °C, heating mode Gas + backup, every day"></td>
    <td width="50%" align="center"><b>Timer end details</b><br><img src="assets/screenshots/timer-details.png" width="408" alt="Timer ends window over its card, dark theme: today 7:30 PM, no schedule by then, so the geyser sets heating off, gas only"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>Load shedding details, gas only</b><br><img src="assets/screenshots/load-shedding-gas-details.png" width="408" alt="Gas load shedding window over its card for Kitchen on gas only: last try failed, next try in 7 minutes, nothing heats until a try lights, 142 failed ignitions and 31 h 20 min in load shedding in all"></td>
    <td width="50%" align="center"><b>Load shedding details, with backup</b><br><img src="assets/screenshots/load-shedding-details.png" width="408" alt="Gas load shedding window over its card, dark theme, for Upstairs: last try failed, next try in 7 minutes, heating now on the electric backup, 142 failed ignitions and 31 h 20 min in load shedding in all"></td>
  </tr>
</table>

To add it, search for **ezGeyser overview** under **Edit > Add card**, pick your geyser under **Geyser**, and save.
The other [options](#overview-card-options) are optional.

#### Reading the card

- **Tank bar:** the top half is the top sensor and the bottom half the bottom sensor, each coloured by its reading,
  from blue for cold water (15 °C and below) through lavender and orchid to red at 60 °C. The colours are a guide; the
  numbers are the reading. A grey hatched half means that sensor reports a fault.
- **Badge:** **All OK**, the one problem by name (**Load shedding**, **Top sensor**, **Bottom sensor**, **Weak
  Wi-Fi**, **Cloud offline** or **Clock off**), or how many there are, such as **3 issues**; its tooltip lists them.
  **Weak Wi-Fi** means the **Very weak** level: a geyser sends so little that **Weak** still works.
- **Right column:** the target, **Target not set** (0, no heating) or **Target unknown**; then the
  [next scheduled event](#next-scheduled-event): its time, **+1** when it is tomorrow, and the temperature it sets or
  **Off**. A clock instead of the calendar marks a running timer's end. **Boost** and **Vacation** pills show while
  on.
- **Footer:** the status chip shows the burner's flame, whose two bars are its two flame sensors, and the elements'
  bolt, one bar each: filled for on, outlined for off, dimmed for unknown. Then **Heating** (both flame sensors or any
  element on) or **Idle** (all off); one flame sensor alone shows a half-lit flame. All of it comes from the geyser's
  [flags](#entities). The **Mode** pill is the heating source. On the right are the Wi-Fi level, the cloud link and,
  only while it is off, the device clock; amber marks a problem.
- **Gas load shedding:** the badge and the chip's flame are struck through. While nothing heats, the chip turns amber
  and counts down to the retry, **↻ 7 min**; while the elements heat, it stays **Heating**. It says **Retrying** for
  up to 10 seconds while the geyser tries again. [Gas load shedding](#gas-load-shedding) explains what it is.
- **Unreachable:** the last values this browser saw, muted, with when Home Assistant last updated them. A freshly
  opened page shows dashes.
- **Check entities:** the card cannot find the geyser's entities. A missing or disabled entity just hides its item.

**Select** the next event for its details window, and the chip's word during load shedding for the retry time, what
heats meanwhile, and the totals. On the **History** page, the badge opens the last day of every entity it reads, and
the flame or the bolt the last six hours of the flame sensors or the elements. Any other reading, tank half, pill or
footer item opens that entity's details and history. The box-and-gear button after the badge opens the geyser's own
web page in a new tab; your browser must be on the geyser's network to reach it.

Cards fit their column in Sections and Masonry views. Cards side by side stay the same height: text never shrinks,
so a narrow card leaves out words and stacks its readings, as the Android app does.

<img src="assets/screenshots/narrow.png" width="680" alt="Three narrow cards side by side, each with its readings stacked: Kitchen heating on gas, Laundry on both elements with Boost, Rooftop on one burner side">

#### Overview card options

```yaml
type: custom:ezgeyser-card
device_id: YOUR_HOME_ASSISTANT_DEVICE_ID
name: Ground Floor Bathroom
```

| Option | Default | Meaning |
|---|---|---|
| `device_id` | required | The geyser's Home Assistant device ID: open its page under **Settings > Devices & services > Devices** and copy the part after `/config/devices/device/` in the address. It is not the name, IP address, MAC address or an entity ID. If you remove the device and add it again, pick it again. |
| `name` | device name | Title shown on the card. |
| `main` | `top` | Which sensor is the large reading: `top` or `bottom`. The tank halves never swap. |
| `element_count` | `2` | `1` draws a single element bar, lit when either element flag is on. The card never guesses which elements are installed. |
| `theme` | `auto` | `auto` follows Home Assistant; `light` or `dark` forces a palette. |
| `show_heat_source` | `true` | `false` hides **Heating mode** in the schedule details, for a gas-only or electric-only geyser. |

The card finds the geyser's entities by device, so renaming the device or any entity never breaks it. The same
example is in [`dashboards/geyser.yaml`](dashboards/geyser.yaml).

### Gas load shedding card

One geyser's [gas load shedding](#gas-load-shedding) over the last 3 days.

<table>
  <tr>
    <td width="50%" align="center"><b>Yesterday open</b><br><img src="assets/screenshots/load-shedding-card.png" width="393" alt="Load shedding card with the Load shedding badge: a strip per day for 3 days, with the schedule tinted, waiting for gas with a line per failed try, gas on the top half and electric on the bottom, and a timer late two days ago. Today waited 50 min; Yesterday, open, waited 40 min in two episodes, 5:00 to 5:20 AM and 6:00 to 6:20 PM, each 3 tries, lit; the day before waited 3 h 10 m. Footer: 4 h 40 m without gas over 3 days"></td>
    <td width="50%" align="center"><b>Today open</b><br><img src="assets/screenshots/load-shedding-card-dark.png" width="393" alt="The same card in the dark theme with today open: an episode going since 1:40 PM, 3 tries so far, all failed, and one from 5:00 to 5:20 AM that lit after 3 tries"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>Snapped to an event</b><br><img src="assets/screenshots/load-shedding-card-point.png" width="393" alt="The same card in the dark theme, pointing at yesterday and snapped to 6:20 PM, where the wait ended and the gas started: a filled marker on that strip, and a pop-up: Schedule 6 to 9 PM; Waiting for gas, then lit, 6:00 to 6:20 PM, 20 min, 2 failed tries; Heating on gas, 6:20 to 7:10 PM, 50 min"></td>
    <td width="50%"></td>
  </tr>
</table>

To add it, search for **ezGeyser load shedding** under **Edit > Add card**, pick your geyser under **Geyser** (the
list shows only ezGeyser devices), and save. You can change the geyser later in the card editor. In a Sections view
it takes a whole section's width.

- **Strips:** one per day, today first, from midnight to midnight. A tint marks the schedule and the timer. The top
  half shows the time waiting for gas, with a line per failed try, and the time on gas; the bottom half the time on
  electric. Today greys out the hours still to come and marks now. Above each strip, how long the geyser waited. The
  **Load shedding** badge shows while the geyser is waiting.
- **Bottom temp** shows the bottom tank sensor on one scale across all selected days. The lowest temperature in
  the visible hours touches the bottom edge and the highest touches the top. The legend shows both values.
  Changing the dates or zoom updates the scale. A constant temperature across the selection sits in the middle.
  Gaps mean the sensor had no reading.
- **Point at a strip** to see the bottom temperature and what happened then. A line marks the time, and a pop-up lists
  the schedule or timer, the wait for gas and the heating at that moment, each with its full times. Near the start or
  end of an event the line snaps to it and the pop-up names it, with its exact minute. On a touch screen, press and slide.
- **Tap a day** to list its episodes, newest first: the times, how long each lasted, the tries, and how it ended:
  **Lit**, **Stopped trying** (the waits ended without a flame, for example because heating was turned off), or
  **Ongoing**. Tap it again to close it.
- **Footer:** the total time without gas over the 3 days, and **History ›**, which opens the history below.

#### Load shedding history

<table>
  <tr>
    <td width="50%" align="center"><b>7 days</b><br><img src="assets/screenshots/load-shedding-history.png" width="393" alt="Load shedding history, 7 days: tiles for 12 episodes (1 ongoing), 63 tries, 9 h without gas and a longest episode of 3 h; waited for gas on 7 of 7 days, 1 h 17 m on average; a strip per day with its waiting, gas and electric time; the zoom bar on the whole day; then the first 9 episodes, newest first, and Show all 12 episodes"></td>
    <td width="50%" align="center"><b>Dark</b><br><img src="assets/screenshots/load-shedding-history-dark.png" width="393" alt="The same load shedding history in the dark theme"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Wide screen</b><br><img src="assets/screenshots/load-shedding-history-wide.png" width="800" alt="Load shedding history on a wide screen: the presets and the range arrows on one row, the four tiles in a row, and the episodes in three columns"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Zoomed to a schedule window</b><br><img src="assets/screenshots/load-shedding-history-zoom.png" width="800" alt="Load shedding history on a wide screen, dark theme, with Show set to the 6 to 9 PM schedule: the strips cover 6 to 9 PM, waited on 4 of 7 days in this window, 1 h 40 m on average; the days 2 and 5 days ago waited 3 h with 2 h 5 m on electric; the zoom bar marks 6 to 9 PM, and the list shows the 4 episodes in it"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Snapped to an event</b><br><img src="assets/screenshots/load-shedding-history-point.png" width="800" alt="Load shedding history on a wide screen, dark theme, pointing at the day 2 days ago and snapped to 6:30 PM, where try 4 failed and the electric started: a filled marker on that strip, fainter lines at 6:30 PM on the other days, and a pop-up: Schedule 6 to 9 PM; Waiting for gas, stopped trying, 6:00 to 9:00 PM, 3 h, 18 failed tries; Heating on electric, 6:30 to 8:35 PM, 2 h 5 m"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><b>An episode</b><br><img src="assets/screenshots/load-shedding-episode.png" width="393" alt="Load shedding episode window: started 6:00 PM, first try failed; ended 9:00 PM, stopped trying; during the 6 to 9 PM schedule; lasted 3 h; electric took over 6:30 to 8:35 PM, 2 h 5 m; 18 tries, all failed, each with its time; it stopped when the schedule ended"></td>
    <td width="50%" align="center"><b>Zoom bar, phone</b><br><img src="assets/screenshots/load-shedding-history-zoom-light.png" width="393" alt="Load shedding history at a phone's width, zoomed by dragging the zoom bar to 5 to 7 AM: Show says Custom 5 to 7 AM, waited on 5 of 7 days in this window, 18 min on average, and the list shows the 5 morning episodes"></td>
  </tr>
</table>

**History ›** opens one geyser's load shedding history full screen:

- **Range:** **Today**, **7 days**, **30 days**, or **Custom** dates. The arrows step back and forward.
- **Tiles:** the episodes, the tries, the time without gas and the longest episode, over the whole range.
- **By day:** a strip per day like the card's, pop-up included, with each day's waiting, gas and electric time,
  under a summary. More than 7 days scroll. Days older than the recorded history are marked **No history**.
- **Temperature** above the graph switches the line between **Top**, **Bottom** (default) and **None**. It applies
  only to the open History window. The dashboard keeps the bottom line. In both views, hovering or pressing a
  strip shows the bottom reading at that time whenever available, even with **Top** or **None** selected.
- **Zoom:** **Show** picks the whole day or one of the schedule or timer windows in the range. Or drag the zoom bar
  under the strips: its ends to resize, its middle to move; the arrow keys work too. The strips, the day figures, the
  summary and the episode list follow it.
- **Episodes:** newest first. Tap one to see the schedule or timer it fell in, when electric took over, and when each
  try failed and the flame lit.

An episode runs from the first failed ignition until the flame lights, the geyser stops trying, or now. Its tries are
the failed ignitions plus the one that lit. The card reads Home Assistant's recorded history (the recorder keeps 10
days by default), so it misses anything not recorded, and it adds no entities. The schedule is when the recorded
target is above 0 with vacation mode off and no timer running. It needs the load-shedding entities of 0.7.0 or later,
enabled, and says so when they are missing.

```yaml
type: custom:ezgeyser-load-shedding-card
device_id: YOUR_HOME_ASSISTANT_DEVICE_ID
name: Ground Floor Bathroom
theme: dark
```

`device_id` is required, as for the [overview card](#overview-card-options). `name` (shown under the title; the
device name by default) and `theme` (`auto`, `light` or `dark`) are optional.

## Entities

For a geyser named **Kitchen**:

| Entity ID | Shows |
|---|---|
| `sensor.kitchen_temperature_top` | Top sensor, °C, [filtered](#temperature-filtering). Unknown while the sensor reports a fault. |
| `binary_sensor.kitchen_temperature_top_ok` | **OK** / **Fault**: whether the top sensor reading is valid. |
| `sensor.kitchen_temperature_bottom` | Bottom sensor, °C, [filtered](#temperature-filtering). Unknown while the sensor reports a fault. |
| `binary_sensor.kitchen_temperature_bottom_ok` | **OK** / **Fault**: whether the bottom sensor reading is valid. |
| `sensor.kitchen_temperature_target` | The target the geyser is heating to, °C: from a running timer, the current schedule entry, or 0. 0 means no heating. |
| `binary_sensor.kitchen_burner_left_flame_sensor` | **Flame** / **No flame**: flame input 1 (`burner1Status`). |
| `binary_sensor.kitchen_burner_right_flame_sensor` | **Flame** / **No flame**: flame input 2 (`burner2Status`). |
| `binary_sensor.kitchen_heating_element_1` | **Heating** / **Off**: electric heating element 1, as commanded. |
| `binary_sensor.kitchen_heating_element_2` | **Heating** / **Off**: electric heating element 2, as commanded. |
| `sensor.kitchen_heating_source` | **Gas**, **Electric**, **Both together** or **Unknown**: the source in use; switch-over can temporarily replace the one you chose. |
| `binary_sensor.kitchen_heating_boost_mode` | **Active** / **Inactive**: boost mode. |
| `binary_sensor.kitchen_heating_vacation_mode` | **Active** / **Inactive**: vacation mode. |
| `switch.kitchen_vacation_mode` | Disabled by default. Turns vacation mode on or off; see [Vacation mode](#vacation-mode). |
| `sensor.kitchen_timer_remaining` | Whole minutes left on the running timer (at least 1 while any time is left), shown without a unit. 0 when no timer runs. |
| `binary_sensor.kitchen_gas_load_shedding` | **Active** / **Inactive**: whether the geyser is waiting to retry gas after a failed ignition; see [Gas load shedding](#gas-load-shedding). |
| `sensor.kitchen_gas_retry` | When the geyser will next try gas; unknown while it is not waiting. |
| `sensor.kitchen_gas_failed_ignitions` | Failed ignitions counted so far. |
| `sensor.kitchen_gas_load_shedding_time` | Minutes spent waiting to retry gas so far. |
| `sensor.kitchen_next_scheduled_event` | When the next enabled schedule starts, or a running timer ends: see [Next scheduled event](#next-scheduled-event). |
| `sensor.kitchen_network_wi_fi_signal` | **Excellent** (−50 dBm or stronger), **Good** (to −60), **Fair** (to −70), **Weak** (to −80) or **Very weak**. |
| `binary_sensor.kitchen_network_cloud_connection` | **Connected** / **Disconnected**: the geyser's link to the ezGeyser cloud, which the official app uses. |
| `binary_sensor.kitchen_device_clock` | **Problem** / **OK**: whether the geyser's clock is off; see [Next scheduled event](#next-scheduled-event). |
| `sensor.kitchen_temperature_top_variation` | Top sensor's largest [temperature swing](#temperature-variations) in the last 24 hours. |
| `sensor.kitchen_temperature_bottom_variation` | Bottom sensor's largest [temperature swing](#temperature-variations) in the last 24 hours. |
| `sensor.kitchen_temperature_top_raw` | Disabled by default. The top sensor's reading every second, unfiltered. |
| `sensor.kitchen_temperature_bottom_raw` | Disabled by default. The bottom sensor's reading every second, unfiltered. |
| `sensor.kitchen_network_wi_fi_rssi` | Disabled by default. The Wi-Fi signal rounded to 5 dBm steps; see [Wi-Fi history](#wi-fi-history). |

The labels are for display. In automations and templates, binary sensors are `on` (the first label) or `off`, the
heating source is `gas`, `electric`, `hybrid` or `unknown`, and the Wi-Fi signal is `excellent`, `good`, `fair`,
`weak` or `very_weak`. The geyser codes Gas as 1, Electric as 2 and Both together as 3 (state `hybrid`); any other
code shows as Unknown, with its raw value in the `source_code` attribute.

The `temperature_`, `heating_`, `timer_`, `gas_`, `network_` and `device_` parts group the entities by kind. If you
rename the device later (**Settings > Devices**), Home Assistant offers to rename its entity IDs to match.

**Top** and **bottom** are the geyser's own names for its two sensors; which probe sits where in the tank is not
established. The geyser heats on the **bottom** sensor: it starts below the target, stops at the target, and after a
stop starts again only once bottom is 5 °C below it. The top sensor can only stop heating early, at target + 5 °C. If
the bottom sensor reports a fault, the geyser does not heat.

The element flags show what the geyser switched on, not measured current, and a flame flag only means its sensor
input crossed a threshold. Never use a burner flag as proof that a flame is, or is not, burning.

## How it works

The integration talks to the geyser through [pyezgeyser](https://github.com/basghar/pyezgeyser), a Python library for
the same local API, which Home Assistant installs with it. Polling uses a read-only client; only the
[vacation mode switch](#vacation-mode) sends a command.

### How it polls

- Every geyser is read **once a second**, the same rate as the geyser's own web page. Only one request is in flight at
  a time across all your geysers, because the geyser has very little memory. Each request has a 3-second timeout.
- If a geyser misses two reads, its last values stay. On the third miss its entities show **unavailable**, and the
  integration waits 2, 2, 4, 8, 15, then 30 seconds between tries until it answers again.
- The status response does not say which geyser sent it, so every 5 minutes the integration also checks that the MAC
  address at that IP is still the geyser you added. If another device answers there, the entities stop updating until
  the address is fixed.
- The scan asks only devices that announced themselves on the network, one at a time, at most 8 per scan. It never
  tries every address in your network.

### Temperature filtering

The tank sensors' readings scatter about 0.2 °C around the real temperature, with single-second jumps of over 1 °C,
and some geysers report short bursts that are several degrees off. Unfiltered, each sensor stores about 2,600 history
rows an hour. Choose a mode for each geyser under **Settings > Devices & services > ezGeyser Direct > Configure >
Temperature filtering**:

| Mode | Top and bottom temperatures |
|---|---|
| Off | Every valid reading as it comes. |
| Standard (default) | A median of the last 5 readings drops one-off jumps, a 10-second average removes the scatter, and the value changes only once the average moves 0.2 °C. |
| Enhanced | Standard, after holding a jump of 2 °C or more from the last 30 seconds until it lasts 5 readings. |
| Aggressive | Standard, after holding a jump of 1.5 °C or more until it lasts 8 readings. |

- Standard brings each sensor down to about 5 to 15 history rows an hour while the water cools or sits idle, and a
  few a minute while it heats. A real change shows within about 30 seconds.
- Enhanced and Aggressive delay a real jump by 4 or 7 seconds; a burst longer than that still passes. Use Enhanced
  for a geyser with erratic readings.
- A sensor fault shows at once. After 30 seconds without a reading (3 seconds for the jump check), filtering
  starts over, as it does when you change the mode.
- For the unfiltered reading every second, enable **Temperature top raw** or **Temperature bottom raw** (**Settings >
  Devices > your geyser > entities not shown**), at the full history cost.

### Temperature variations

Under **Diagnostics**, each probe has a variation sensor. Its state is the largest qualifying
swing in the last 24 hours, or zero if there are none. All four filtering modes use the same incoming
readings for detection, including when the raw entities are disabled.

A swing is the highest minus the lowest reading within 60 seconds of the same disturbance.
For example, 33 → 29 → 30.8 °C gives one 4 °C dip. The sensor shows the three largest distinct
swings of at least 2 °C in its `top_1`, `top_2` and `top_3` attributes as they occur. Each includes
local timestamps, the sequence, time between extremes, filter decision, display effect and any
observed burner or element transitions. Changes in equipment state provide timing context.

The counts include spikes, dips, sensor dropouts, sustained noise and smaller outlier rejections.
One incident can carry several flags. Two readings rejected during one spike add one incident and two
rejected samples. A network timeout supplies no sample. A reading hidden by the median alone adds
zero rejected samples.

The integration saves compact summaries across restarts. An incident expires 24 hours after it ends,
and the next largest eligible incident moves up. The detailed ranked attributes are excluded from
Recorder history. The numeric state and counts follow your Recorder settings.

### Wi-Fi history

**Network Wi-Fi signal**, which the card uses, stores only the level, with no numerical RSSI attribute, so it changes
only when the signal crosses a level's threshold. Both Wi-Fi sensors are unknown while the geyser sends no reading,
including the 0 dBm it reports while not connected.

The separate **Network Wi-Fi RSSI** sensor is disabled by default. Its value is rounded to 5 dBm steps (−64 dBm becomes
−65 dBm), with a 1 dBm margin so small changes do not flip it between steps: −65 stays through −62 and becomes −60 at
−61. History records these rounded values. After 30 seconds without a reading, the rounding starts over.

### Gas load shedding

After an ignition fails, the geyser closes the gas valve and waits 10 minutes before trying again; its firmware calls
this load shedding. A failed retry starts the next wait, and each counts as one failed ignition. The geyser reports
only whether it is waiting, so the integration counts from its readings: it never sees a failed attempt to open the
valve, and setting the target to 0 or cancelling the timer also ends a wait.

The four `gas_` [entities](#entities) follow it:

- **Few history rows:** the failure count changes once per failure, the time once per wait as it ends, and **Gas
  retry** is set once per wait instead of counting down: about six rows per wait across the four entities.
- **Totals** carry on across restarts and keep their long-term statistics, so a statistics graph card shows them per
  day, week or month. Only time Home Assistant saw counts. A failure while it was not reading counts if the geyser is
  still waiting when reading resumes; at startup, only a wait in its first minute counts as a failure.

The [overview card](#geyser-overview-card) shows a wait as it happens, and the
[load shedding card](#gas-load-shedding-card) the last 3 days.

### Next scheduled event

Schedules are read once a minute and edited only in the official ezGeyser app; after a failed or unreadable read, the
last schedules read are kept. The device clock is taken as local wall time, so Home Assistant must use the geyser's time
zone. A clock more than two minutes off (**Device clock** shows **Problem**), a schedule that cannot be interpreted, or
an empty one without a running timer, makes the event unavailable. Weekday flags start on Sunday, as in the Android
app; a schedule runs only on its flagged days, as the geyser does. The event shows the scheduled wall time, as Android
does; small differences between the device clock and Home Assistant do not shift the displayed time.

While a timer runs, the geyser applies no schedule, so the event is the timer's end. Then the geyser applies the latest
entry for that day that started by then, or, with none, its defaults: heating off, gas, no switch-over. Nothing carries
over from the day before. The end is the geyser's own (`presetTimer` from `GET /data`, read once per new timer), or, if
that is missing or does not fit the minutes left, its clock plus those minutes until the next 5-minute check corrects it.
So the event changes only when a timer starts, its end is corrected, or it ends.

The sensor's attributes say what the event sets, as the card's details window does, each `null` when the schedule
leaves it out or there is no event:

| Attribute | Value |
|---|---|
| `target_temperature` | In your temperature unit; `null` when the event turns heating off. |
| `heating_off` | `true` when the scheduled target is 0. |
| `heating_mode` | `gas_only`, `gas_backup`, `electric_only`, `electric_backup` or `hybrid`: `source` and `switch_over` as one choice; `null` for an unknown source. With a backup, electric takes over while gas fails, or gas during a power cut. A schedule without switch-over reads as off. |
| `source`, `source_code` | As for the heating source sensor. |
| `switch_over` | The raw switch-over flag behind `heating_mode`. |
| `repeat_days` | The days it runs on, `sunday` to `saturday`; `null` for the defaults after a timer. |
| `timer_end` | `true` when the event is a running timer's end, `false` for a schedule. |

## Vacation mode

Vacation mode pauses the geyser's schedule; a running timer still heats. To control it, enable the **Vacation mode**
switch on the geyser's device page (**Settings > Devices & services > ezGeyser Direct**). The switch shows what the
geyser reports on its next read.

The [blueprint](blueprints/vacation_temperature.yaml) turns vacation mode on once the tank is hot and off again once it
has cooled. Copy it to `config/blueprints/automation/ezgeyser/vacation_temperature.yaml`, then create an automation
from **ezGeyser vacation control by bottom temperature** under **Settings > Automations & scenes > Blueprints**, and
pick the same geyser's **Temperature bottom**, **Temperature target**, **Temperature bottom OK** and **Vacation mode**
entities.

The target is the geyser's current one, from the running timer or schedule, or 55 °C when it reports none. For a
55 °C target with the default **Pause offset** of −3 °C and **Resume offset** of −5 °C:

| Bottom temperature | Vacation mode |
|---|---|
| 55 °C or more | On at once |
| 52 °C or more for 30 seconds | On |
| 47 °C or less for 30 seconds | Off |

The pause offset goes from 0 to −6 °C below the target; a larger one helps when the firmware stops heating before the
tank reaches the target. The resume offset goes from −5 to −10 °C below that pause point, so it moves with the pause
offset. A °F geyser uses the same offsets converted. A sensor fault, a lost connection or an unknown target suspends
changes, and the 55 °C fallback never sets a target or starts heating by itself. While the automation is enabled, it
can undo a manual change, so disable it to use vacation mode by hand.

## Safety

The geyser's local web interface has no password. Any device on your network can use it.

- Polling sends only four reads: `GET /quickStatus`, `GET /data`, `GET /cloudStatus` and `GET /api/schedules`.
- The only command is `POST /setVacation`, sent when you or an automation use the vacation mode switch, which is
  disabled by default. The geyser's firmware keeps control of heating and its safeguards.
- pyezgeyser's guard refuses any other path, method or query string, and any address outside your local network,
  before a request is sent. Commands share polling's one-request-at-a-time limit.
- It never asks for or stores the geyser's Wi-Fi settings.

## Troubleshooting

- **No discovery card:** use **Add integration** and the scan, or type the address. Discovery by DHCP needs Home
  Assistant to see your network's DHCP traffic (Home Assistant OS does); mDNS needs the geyser and Home Assistant on the
  same network segment.
- **"The geyser does not answer":** check that the geyser's web page opens at `http://<address>/` from a computer on
  the same network.
- **A card is not in the card list:** restart Home Assistant, hard-refresh your browser, and check the logs for
  ezGeyser setup errors. Installations without Home Assistant's `frontend` skip the cards.
- **Card added by hand before 0.4.2:** a manually added `/local/ezgeyser-card.js` resource is replaced automatically on
  dashboards managed in the UI; afterwards you can delete the old file from `www`. If your resources are in YAML,
  remove the old entry yourself, or the card loads twice. The integration never edits your YAML.
- **Cards using `entity:` or `entities:` (before 0.5.0):** they still work in YAML, but an `entity:` card breaks if
  you rename that entity. Replace those keys with `device_id:` to use the visual editor.
- **Debug logs:** add this to `configuration.yaml` and restart:

  ```yaml
  logger:
    logs:
      custom_components.ezgeyser: debug
  ```

## Development

The tests use `pytest-homeassistant-custom-component` 0.13.375 (Home Assistant 2026.10.4) on Python 3.14:

```sh
python3.14 -m venv .venv
.venv/bin/pip install pytest-homeassistant-custom-component==0.13.375 zeroconf ruff mypy \
  $(jq -r '.requirements[]' custom_components/ezgeyser/manifest.json)
.venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/mypy && .venv/bin/pytest -q
```

The cards are plain ES modules, with no build step: [`ezgeyser-card.js`](custom_components/ezgeyser/www/ezgeyser-card.js)
is the overview card, and its opening comment maps the modules in `card/`. Their tests and format check need Node.js
22:

```sh
node --test tests/*.test.mjs && npx prettier@3.6.2 --check custom_components/ezgeyser/www 'tests/*.mjs'
```

The **Validate** workflow runs the same checks on every push, plus Home Assistant's `hassfest` and the HACS validation.

The screenshots are the real cards with simulated readings, from
[`assets/screenshots/harness.html`](assets/screenshots/harness.html). `assets/screenshots/capture.sh` regenerates them
with Google Chrome, and stops if a scene fails the harness's layout checks.

## License

[MIT](LICENSE).
