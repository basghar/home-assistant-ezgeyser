#!/bin/sh
# Regenerates the README screenshots from harness.html with headless Chrome (simulated readings, no device needed).
set -eu
cd "$(dirname "$0")"
# The scheduled event times in harness.html render in this time zone and language, whoever runs this.
export TZ=Asia/Karachi LANG=en_US.UTF-8
chrome=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
url="file://$PWD/harness.html"
# The card is ES modules, which Chrome only loads from file:// pages with this flag.
flags="--headless=new --lang=en-US --allow-file-access-from-files"
# The stress scenes check that the widest values still fit, the chip-states scenes every status chip state, the
# footer-check scene every footer layout, the modes scenes every heating mode, the timer-check scenes both timer ends,
# the shedding scenes every load-shedding state, its narrow widths, a retry and its details windows, the shedding-card
# scenes the load shedding card at 300 px, loading, history unavailable and missing entities, the shedding-history
# scenes its history window at 300 px, over 30 days scrolling and zoomed, today only, with the custom range panel and
# with nothing in range, the shedding-history-zoom scenes the Show menu open, the zoom at either end of the day and
# finding nothing, the shedding-card-point and shedding-history-point scenes the pointer on a strip at either end of
# the day, on empty time, on the top strip (the pop-up below it), by touch, at 300 px and zoomed, and the
# shedding-card-snap and shedding-history-snap scenes the pointer snapped to a start, an end, a wait's end as the gas
# lit and a try when zoomed, and free on a try on the whole day and between two tries, and the shedding-card-touch and
# shedding-history-touch scenes a finger on the card's top and bottom strips, near either end, at 345 and 300 px, and on
# the top row of the 30-day scroll box, the pop-up clear of the finger; they go to check/ (gitignored), not the README. The harness checks each scene's layout and titles it
# FAIL with the problems, which stops this script.
mkdir -p check
for scene in dashboard-light dashboard-dark swings swing-check idle gas-heating electric-heating sensor-fault timer unreachable load-shedding \
  load-shedding-backup narrow details timer-details load-shedding-gas-details load-shedding-details \
  stress stress-dark chip-states chip-states-dark footer-check modes modes-dark timer-check timer-check-dark shedding-check shedding-check-dark shedding-narrow shedding-narrow-dark \
  shedding-retrying shedding-sheets shedding-sheets-dark load-shedding-card load-shedding-card-dark \
  shedding-card-narrow shedding-card-narrow-dark shedding-card-states shedding-card-states-dark \
  load-shedding-history load-shedding-history-dark load-shedding-history-wide load-shedding-episode \
  load-shedding-history-zoom load-shedding-history-zoom-light load-shedding-history-point load-shedding-card-point \
  shedding-history-check shedding-history-check-dark shedding-history-zoom-check shedding-history-zoom-check-dark \
  shedding-card-point-check shedding-card-point-check-dark shedding-history-point-check shedding-history-point-check-dark \
  shedding-card-snap-check shedding-card-snap-check-dark shedding-history-snap-check shedding-history-snap-check-dark \
  shedding-history-snap-zoom-check shedding-history-snap-zoom-check-dark \
  shedding-card-touch-check shedding-card-touch-check-dark shedding-history-touch-check shedding-history-touch-check-dark; do
  case $scene in swing-check|stress*|chip-states*|footer-check|modes*|timer-check*|shedding-*) out="check/$scene.png" ;; *) out="$scene.png" ;; esac
  # Checked at 1x and at the screenshots' 2x, where the thin borders are half as wide.
  for scale in 1 2; do
    title=$("$chrome" $flags --force-device-scale-factor=$scale --virtual-time-budget=3000 \
      --dump-dom "$url?s=$scene" 2>/dev/null | sed -n 's:.*<title>\(.*\)</title>.*:\1:p')
    size=$(echo "$title" | sed -n 's:^\([0-9]*x[0-9]*\)$:\1:p')
    [ -n "$size" ] || { echo "$scene at ${scale}x: ${title:-no title}" >&2; exit 1; }
  done
  # A transparent window, so the README scenes, whose page has no background, show only their cards on GitHub's light
  # and dark themes alike.
  "$chrome" $flags --hide-scrollbars --force-device-scale-factor=2 --virtual-time-budget=3000 \
    --default-background-color=00000000 --window-size="$(echo "$size" | tr x ,)" --screenshot="$PWD/$out" "$url?s=$scene" 2>/dev/null
  echo "$out ($size)"
done
