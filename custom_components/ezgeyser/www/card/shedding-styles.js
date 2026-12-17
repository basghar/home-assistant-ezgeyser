// The gas load shedding card's styles, and what the history window shares with it: the colours, the day strip, the
// outcome labels and the legend's swatches. The colours are the design's (Readme section 7), light and dark. With the
// theme option on auto, the page, card, line and text colours follow the Home Assistant theme and fall back to the
// design's; a card set to light or dark keeps the design's own, so its text always suits its surface. Every corner is
// square, as the design asks.
export const SHEDDING_STYLE = `
/* Colours, light theme */
:host {
  display: block;
  --own-page: #F7F6FA;
  --own-surface: #FFFFFF;
  --own-line: #DAD8E2;
  --own-text: #1B1B1F;
  --own-secondary: #55545E;
  --faint: #6C6B76;
  --dim: #B0AEB9;
  --line-strong: #B5B3BE;
  --dialog: #F7F6FA;
  --dialog-line: #DAD8E2;
  --panel: #F4F3F8;
  --primary: #3B57A6;
  --on-primary: #FFFFFF;
  --primary-bg: #DCE2FA;
  --ok: #1E6B3A;
  --ok-bg: #D4EEDB;
  --warn: #8A5100;
  --warn-bg: #FFDDB8;
  --neutral-bg: #E6E4EC;
  --track: #ECEAF1;
  --grid: rgba(255, 255, 255, .85);
  --hatch-line: #E1DFE8;
  --sched: rgba(59, 87, 166, .18);
  --sched-key: rgba(59, 87, 166, .26);
  --sched-mini: rgba(59, 87, 166, .12);
  --sched-swatch: rgba(59, 87, 166, .45);
  --timer: rgba(0, 150, 136, .26);
  --timer-key: rgba(0, 150, 136, .36);
  --timer-swatch: rgba(0, 150, 136, .5);
  --gas: #D9412C;
  --elec: #E0A000;
  --temperature: #00518A;
  --wait: rgba(27, 27, 31, .2);
  --tick: #3F3E48;
  --wait-text: #55545E;
  --veil: rgba(255, 255, 255, .66);
  --shade: rgba(247, 246, 250, .74);
  --menu-shadow: rgba(0, 0, 0, .16);
  --page: var(--own-page);
  --surface: var(--own-surface);
  --line: var(--own-line);
  --text: var(--own-text);
  --secondary: var(--own-secondary);
}

/* Dark theme */
:host([dark]) {
  --own-page: #111113;
  --own-surface: #1B1B1F;
  --own-line: #2C2C33;
  --own-text: #ECEAF0;
  --own-secondary: #A6A5B0;
  --faint: #8F8E99;
  --dim: #5E5D68;
  --line-strong: #57565E;
  --dialog: #25252B;
  --dialog-line: #3A3A42;
  --panel: #25252B;
  --primary: #B4C5FF;
  --on-primary: #13285E;
  --primary-bg: #2B3A66;
  --ok: #9AD6A9;
  --ok-bg: #1E3826;
  --warn: #FFB95E;
  --warn-bg: #4A2B00;
  --neutral-bg: #34343A;
  --track: #232328;
  --grid: rgba(0, 0, 0, .26);
  --hatch-line: #2C2C33;
  --sched: rgba(138, 160, 255, .17);
  --sched-key: rgba(138, 160, 255, .26);
  --sched-mini: rgba(138, 160, 255, .12);
  --sched-swatch: rgba(138, 160, 255, .45);
  --timer: rgba(72, 214, 190, .26);
  --timer-key: rgba(72, 214, 190, .34);
  --timer-swatch: rgba(72, 214, 190, .5);
  --gas: #FF6A55;
  --elec: #FFC83D;
  --temperature: #78E2FF;
  --wait: rgba(255, 255, 255, .24);
  --tick: #E3E6EE;
  --wait-text: #C9CEDA;
  --veil: rgba(27, 27, 31, .62);
  --shade: rgba(17, 17, 19, .66);
  --menu-shadow: rgba(0, 0, 0, .35);
}

/* The theme option on auto: the Home Assistant theme's page, card, line and text colours */
:host([auto]) {
  --page: var(--primary-background-color, var(--own-page));
  --surface: var(--ha-card-background, var(--card-background-color, var(--own-surface)));
  --line: var(--divider-color, var(--own-line));
  --text: var(--primary-text-color, var(--own-text));
  --secondary: var(--secondary-text-color, var(--own-secondary));
}

/* The card surface and its font */
* {
  box-sizing: border-box;
}
ha-card {
  display: block;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 0;
  box-shadow: var(--ha-card-box-shadow, none);
  overflow: hidden;
  font-family: var(--paper-font-body1_-_font-family, Roboto, Arial, sans-serif);
}
.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 14px 16px 10px;
  container-type: inline-size;
}

/* Header: title, the geyser's name and the badge */
.header {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.titles {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 20px;
}
.device {
  font-size: 13px;
  line-height: 18px;
  color: var(--secondary);
}
.title, .device, .range, .summary {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--warn);
  background: var(--warn-bg);
  white-space: nowrap;
}
.badge svg {
  width: 16px;
  height: 16px;
}

/* A day strip, back to front: the schedule and timer tints, the grid, the waiting bar with a line per failed try and
   the gas bar in the top half, the electric bar in the bottom half, the temperature across both, then today's veil
   over the rest of the day and the now line. The card's strip is 32 px with 13 px halves; the history's sets its own. */
.strip {
  --lane: 13px;
  --gas-top: 3px;
  --elec-top: 16px;
  --tick-width: 1px;
  position: relative;
  display: block;
  width: 100%;
  height: 32px;
  overflow: hidden;
  background: var(--track);
  cursor: crosshair;
  touch-action: pan-y;
}
.strip > span {
  position: absolute;
  top: 0;
  bottom: 0;
}
.strip > .wait, .strip > .tick, .strip > .gas, .strip > .electric {
  bottom: auto;
  top: var(--gas-top);
  height: var(--lane);
}
.strip > .electric {
  top: var(--elec-top);
}
.band.schedule {
  background: var(--sched);
}
.band.timer {
  background: var(--timer);
}
.strip > .grid {
  width: 1px;
  background: var(--grid);
}
.wait {
  background: var(--wait);
}
.tick {
  width: var(--tick-width);
  background: var(--tick);
}
.gas {
  background: var(--gas);
}
.electric {
  background: var(--elec);
}
/* Inset the path by half its stroke so its outer edges touch the strip without clipping the line. */
.temperature-line {
  --stroke: 1.75px;
  position: absolute;
  top: calc(var(--stroke) / 2);
  left: 0;
  width: 100%;
  height: calc(100% - var(--stroke));
  overflow: visible;
  pointer-events: none;
  fill: none;
  stroke: var(--temperature);
  stroke-width: var(--stroke);
  stroke-linejoin: round;
  filter: drop-shadow(0 0 1px var(--track));
}
.swatch.temperature {
  height: 2px;
  background: var(--temperature);
}
.point-temperature {
  color: var(--temperature);
}
.veil {
  background: var(--veil);
}
.strip > .now {
  width: 2px;
  margin-left: -1px;
  background: var(--text);
}
/* On the card a whole day is about 310 px, so a short bar keeps 3 px to stay visible. */
.card .strip > .wait, .card .strip > .gas, .card .strip > .electric {
  min-width: 3px;
}

/* Pointing at a strip: a box laid over each strip (32 px on the card, 30 px in the history) holds a line at the time
   under the pointer, 2 px in the accent colour with a halo on the pointed day and faint on the others, and on the
   pointed day a marker just above the strip and the pop-up 8 px clear of it (both below it when flipped). The marker
   is a 10 x 7 px outline, and 12 x 8 px filled when the pointer snapped to an edge. The pop-up's centre keeps
   --point-edge from the strip's ends (the card works it out exactly from the pop-up's width). None of it takes the
   pointer. */
.point {
  --point-edge: 113px;
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 32px;
  pointer-events: none;
}
.point-clip {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: hidden;
}
.point-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  margin-left: -1px;
  background: var(--primary);
  opacity: .45;
}
.point-line.hot {
  width: 2px;
  opacity: 1;
  box-shadow: 0 0 0 1px var(--surface);
}
.point-mark {
  position: absolute;
  z-index: 2;
  bottom: 100%;
  width: 10px;
  height: 7px;
  margin-left: -5px;
}
.point-mark svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
  fill: none;
  stroke: var(--primary);
  stroke-width: 1.5px;
  stroke-linejoin: round;
}
.point-mark.snapped {
  width: 12px;
  height: 8px;
  margin-left: -6px;
}
.point-mark.snapped svg {
  fill: var(--primary);
}
.point-mark.below {
  bottom: auto;
  top: 100%;
}
.point-mark.below svg {
  transform: scaleY(-1);
}
.point-popup {
  position: absolute;
  z-index: 2;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  width: max-content;
  max-width: 224px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  background: var(--panel);
  border: 1px solid var(--line-strong);
  box-shadow: 0 6px 20px rgba(0, 0, 0, .4);
  color: var(--text);
  text-align: left;
  pointer-events: none;
}
.point-popup.below {
  bottom: auto;
  top: calc(100% + 8px);
}
/* By touch the card places the pop-up itself (touchPlacement), above the finger or beside it. */
.point-popup.touch {
  bottom: auto;
  transform: none;
}
/* The head: the day and time, then what is at a snapped edge, on the same line when it fits. Each part keeps 10 px (a
   space, a dot and a space) for the separator before it; the line starts 10 px early, so a part that wraps to a new line
   starts flush, with its separator cut off. */
.point-head {
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
}
.point-head-line {
  display: flex;
  flex-wrap: wrap;
  margin-left: -10px;
}
.point-head-line > span {
  margin-left: 10px;
  white-space: nowrap;
}
.point-head-line > .point-edge {
  position: relative;
  white-space: normal;
}
.point-edge > span {
  white-space: nowrap;
}
.point-sep {
  position: absolute;
  right: 100%;
  width: 10px;
  text-align: center;
  white-space: pre;
}
.point-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.point-key {
  flex: none;
  width: 12px;
  height: 6px;
  margin-top: 5px;
}
.point-key.schedule, .point-key.timer {
  height: 10px;
  margin-top: 3px;
}
.point-key.schedule {
  background: var(--sched-key);
}
.point-key.timer {
  background: var(--timer-key);
}
.point-key.wait {
  background: var(--tick);
}
.point-key.gas {
  background: var(--gas);
}
.point-key.electric {
  background: var(--elec);
}
.point-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.point-title {
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
}
.point-sub {
  font-size: 11px;
  line-height: 15px;
  color: var(--secondary);
}

/* The legend's swatches: tints as blocks, bars as lines, and the waiting bar with its try lines */
.legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  font-size: 11px;
  line-height: 14px;
  color: var(--secondary);
}
.key {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.swatch {
  position: relative;
  flex: none;
  width: 12px;
  height: 6px;
}
.swatch.schedule, .swatch.timer {
  height: 10px;
}
.swatch.schedule {
  background: var(--sched-key);
}
.swatch.timer {
  background: var(--timer-key);
}
.swatch.gas {
  background: var(--gas);
}
.swatch.electric {
  background: var(--elec);
}
.swatch.waiting {
  width: 13px;
  height: 9px;
  background: var(--wait);
}
.swatch.waiting > span {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--tick);
}
.swatch.waiting > span:nth-child(1) {
  left: 1px;
}
.swatch.waiting > span:nth-child(2) {
  left: 5px;
}
.swatch.waiting > span:nth-child(3) {
  left: 9px;
}

/* Day rows: a button with the day line (the day, its waiting and the chevron) over its strip, then the day's episodes
   when open */
.days {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.day {
  display: flex;
  flex-direction: column;
}
.day-head {
  position: relative;
}
.day-button {
  font: inherit;
  color: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.day-button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.day-line {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 16px;
}
.day-label {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 400;
  color: var(--secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.day-label.today {
  font-weight: 600;
  color: var(--text);
}
.day-waited {
  flex: none;
  font-size: 11px;
  color: var(--secondary);
  white-space: nowrap;
}
.chevron {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--faint);
}

/* The open day's episodes */
.episodes {
  display: flex;
  flex-direction: column;
  margin-top: 6px;
  background: var(--panel);
}
.episodes[hidden] {
  display: none;
}
.empty {
  padding: 10px 12px;
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.episode {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
}
.episode + .episode {
  border-top: 1px solid var(--line);
}
.episode-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.range {
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
}
.summary {
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.episode-side {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
}
.duration {
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}
.outcome {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: 0;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.outcome svg {
  width: 12px;
  height: 12px;
}
.outcome.lit {
  color: var(--ok);
  background: var(--ok-bg);
}
.outcome.stopped {
  color: var(--secondary);
  background: var(--neutral-bg);
}
.outcome.ongoing {
  color: var(--warn);
  background: var(--warn-bg);
}

/* The hour axis under the strips, which span the card's full width; the end labels hang inwards */
.axis {
  position: relative;
  height: 16px;
  margin-top: -6px;
  font-size: 11px;
  line-height: 16px;
  color: var(--faint);
  white-space: nowrap;
}
.axis span {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
}
.axis .axis-start {
  transform: none;
}
.axis .axis-end {
  transform: translateX(-100%);
}
/* A narrow card keeps midnight and noon only, so the labels never overlap, and the badge its icon only, so the
   title keeps its room */
@container (max-width: 250px) {
  .axis .minor, .badge span {
    display: none;
  }
}

/* Footer: the total, and the History button that opens the history window */
.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding-top: 6px;
  border-top: 1px solid var(--line);
}
.history-button {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 36px;
  margin: 0;
  padding: 0 6px 0 12px;
  border: 0;
  border-radius: 0;
  background: transparent;
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  color: var(--primary);
  cursor: pointer;
}
.history-button svg {
  width: 18px;
  height: 18px;
}
.history-button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.total {
  min-width: 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.total strong {
  font-weight: 600;
  color: var(--text);
}

/* Loading, history unavailable, missing entities */
.message {
  margin: 0;
  padding: 2px 0 6px;
  font-size: 13px;
  line-height: 18px;
  color: var(--secondary);
}
`;
