// The load shedding history window and the episode window over it (both native <dialog>s in the card's shadow root,
// outside ha-card). The colours, the day strip, the outcome labels and the legend's swatches are the card's
// (shedding-styles.js). The window's layout follows its own width (container queries on .frame): the design's page, and
// its narrow layout under 360 px. Every corner is square.
export const DETAILS_STYLE = `
/* The history window: the whole viewport, with its own scroll. On a phone the sheet fills it edge to edge; wider, it is
   the design's page on the page colour, at most 1200 px wide and centred. */
dialog.history {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--surface);
  color: var(--text);
  font-family: var(--paper-font-body1_-_font-family, Roboto, Arial, sans-serif);
}
dialog.history::backdrop {
  background: var(--page);
}
.frame {
  container: history / inline-size;
  max-width: 1200px;
  margin: 0 auto;
}
.sheet {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: max(14px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom));
  background: var(--surface);
  outline: none;
}
.controls, .content {
  display: contents;
}
@media (min-width: 600px) {
  dialog.history {
    padding: 24px;
    background: var(--page);
  }
  .sheet {
    padding: 20px 28px 24px;
    border: 1px solid var(--line);
  }
}
/* A button reset that every class below outranks */
:where(.sheet, .episode-sheet) button {
  font: inherit;
  margin: 0;
  border-radius: 0;
  cursor: pointer;
}
.sheet button:focus-visible, .sheet input:focus-visible, .sheet [tabindex="0"]:focus-visible,
.episode-window button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

/* Header (title and the geyser's name, the close button on their right), then the range */
.top {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.history .title {
  font-size: 18px;
  line-height: 24px;
}
.close-button {
  flex: none;
  width: 40px;
  height: 40px;
  margin-right: -10px;
  padding: 0;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--text);
}
.close-button svg {
  width: 20px;
  height: 20px;
}
.range-picker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 24px;
  min-width: 0;
}
.presets {
  flex: 0 1 440px;
  min-width: 280px;
  display: flex;
  height: 34px;
  border: 1px solid var(--line-strong);
  overflow: hidden;
}
.preset {
  flex: 1 1 0;
  min-width: 0;
  padding: 0 6px;
  border: 0;
  border-left: 1px solid var(--line-strong);
  font-size: 13px;
  font-weight: 400;
  white-space: nowrap;
  color: var(--text);
  background: transparent;
}
.preset:first-child {
  border-left: 0;
}
.preset[aria-pressed="true"] {
  font-weight: 600;
  color: var(--primary);
  background: var(--primary-bg);
}
.sheet .preset:focus-visible {
  outline-offset: -2px;
}
.stepper {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}
.step {
  width: 32px;
  height: 32px;
  flex: none;
  padding: 0;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--text);
}
.step svg {
  width: 18px;
  height: 18px;
}
.step:disabled {
  opacity: .38;
  cursor: default;
}
.range-label {
  flex: 1;
  min-width: 200px;
  text-align: center;
  font-size: 14px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* The custom range panel (not the Show control's custom swatch, which shares the class) */
.custom:not(.window-key) {
  align-self: flex-start;
  width: 100%;
  max-width: 440px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--line);
  background: var(--dialog);
}
.custom-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--secondary);
}
.field input {
  height: 40px;
  min-width: 0;
  padding: 0 8px;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  color: var(--text);
  background: var(--surface);
  color-scheme: light;
}
:host([dark]) .field input {
  color-scheme: dark;
}
.custom-hint {
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.custom-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.text-button, .filled-button {
  height: 36px;
  padding: 0 14px;
  border: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--primary);
  background: transparent;
}
.filled-button {
  padding: 0 18px;
  color: var(--on-primary);
  background: var(--primary);
}

/* The history notice, the empty state, and loading or history unavailable */
.notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  font-size: 13px;
  line-height: 18px;
  color: var(--secondary);
}
.notice-icon {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--primary);
}
.notice-title {
  font-weight: 600;
  color: var(--text);
}
.empty-state {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--line);
}
.empty-icon {
  width: 40px;
  height: 40px;
  flex: none;
  display: grid;
  place-items: center;
  color: var(--ok);
  background: var(--ok-bg);
}
.empty-icon svg {
  width: 22px;
  height: 22px;
}
.empty-words {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.empty-title {
  font-size: 15px;
  font-weight: 600;
  line-height: 20px;
}
.empty-text {
  font-size: 13px;
  line-height: 18px;
  color: var(--secondary);
}
.window-message {
  margin: 0;
  padding: 28px 8px 20px;
  text-align: center;
  font-size: 13px;
  line-height: 18px;
  color: var(--secondary);
}

/* The totals, for the whole range */
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 8px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--line);
}
.tile-label, .tile-sub {
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.tile-value {
  font-size: 20px;
  font-weight: 600;
  line-height: 26px;
  white-space: nowrap;
}
.tile-sub {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* By day: the title and the summary sentence */
.by-day {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 24px;
}
.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 18px;
}
.summary-sentence {
  font-size: 13px;
  line-height: 18px;
  color: var(--secondary);
}

/* The Show control and its menu */
.window-select {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.show-label {
  margin-right: 2px;
  font-size: 12px;
  font-weight: 500;
  color: var(--faint);
}
.temperature-select {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: 16px;
}
.temperature-options {
  display: flex;
  width: 210px;
  height: 34px;
  border: 1px solid var(--line-strong);
}
@container history (max-width: 759px) {
  .temperature-select {
    flex: 1 1 100%;
    min-width: 0;
    margin-left: 0;
  }
  .temperature-options {
    flex: 1;
    width: auto;
    min-width: 0;
  }
  .temperature-options .preset {
    flex: 1 0 auto;
    padding: 0 4px;
  }
  .window-select .select {
    flex: 1;
    min-width: 0;
  }
}
.select {
  position: relative;
  flex: 0 1 300px;
  min-width: 240px;
}
.select-button {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 34px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--line-strong);
  background: transparent;
  color: var(--text);
  font-size: 13px;
  white-space: nowrap;
}
.sheet .select-button:focus-visible {
  outline-offset: -2px;
}
.select-kind {
  color: var(--secondary);
}
.select-label {
  flex: 1;
  min-width: 0;
  text-align: left;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
}
.select-chevron {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--secondary);
}
.window-key {
  flex: none;
  width: 14px;
  height: 12px;
}
.window-key.whole {
  border: 1px solid var(--faint);
}
.window-key.schedule {
  background: var(--sched-key);
}
.window-key.timer {
  background: var(--timer-key);
}
.window-key.custom {
  border: 1px dashed var(--primary);
}
.menu {
  position: absolute;
  z-index: 5;
  top: 38px;
  left: 0;
  min-width: 100%;
  display: flex;
  flex-direction: column;
  padding: 4px 0;
  border: 1px solid var(--line-strong);
  background: var(--dialog);
  box-shadow: 0 8px 24px var(--menu-shadow);
}
.option-group {
  display: flex;
  flex-direction: column;
}
.menu-head {
  padding: 8px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--faint);
  white-space: nowrap;
}
.option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  color: var(--text);
  font-size: 13px;
  white-space: nowrap;
  text-align: left;
}
.option[aria-selected="true"] {
  background: var(--primary-bg);
}
.sheet .option:focus-visible {
  outline-offset: -2px;
}
.option-label {
  font-weight: 500;
}
.option-note {
  flex: 1;
  min-width: 16px;
  text-align: right;
  font-size: 12px;
  color: var(--secondary);
}
.option-check {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--primary);
  visibility: hidden;
}
.option[aria-selected="true"] .option-check {
  visibility: visible;
}

/* The legend, the history's sizes */
.history .legend {
  gap: 6px 16px;
  font-size: 12px;
  line-height: 16px;
}
.history .key {
  gap: 7px;
}
.history .swatch {
  width: 18px;
}
.history .swatch.schedule, .history .swatch.timer {
  width: 16px;
  height: 12px;
}
.history .swatch.waiting {
  width: 20px;
  height: 6px;
}
.history .swatch.waiting > span {
  width: 2px;
}
.history .swatch.waiting > span:nth-child(1) {
  left: 3px;
}
.history .swatch.waiting > span:nth-child(2) {
  left: 9px;
}
.history .swatch.waiting > span:nth-child(3) {
  left: 15px;
}

/* The time axis, the day list and the scroll note. More than 7 days scroll inside a box exactly 7 days tall; the axis
   and the zoom bar reserve the same scrollbar gutter (an invisible scrollbar), so they stay lined up with the strips. */
.plot {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.time-axis {
  position: relative;
  height: 16px;
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
  color: var(--faint);
  white-space: nowrap;
}
.time-axis span {
  position: absolute;
  top: 0;
}
.day-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.scrolling .gutter {
  overflow-y: scroll;
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
.scrolling .day-list {
  max-height: 410px;
  overflow-y: scroll;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}
.sheet .day-list:focus-visible {
  outline-offset: -2px;
}
.day-row {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.history .day-line {
  justify-content: space-between;
  gap: 12px;
  white-space: nowrap;
}
.day-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
  font-weight: 400;
  color: var(--secondary);
}
.day-name.today {
  font-weight: 600;
  color: var(--text);
}
.day-stats {
  flex: none;
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.stat-wait {
  min-width: 104px;
  text-align: right;
  color: var(--wait-text);
}
.stat {
  min-width: 74px;
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  font-weight: 500;
  color: var(--text);
}
.stat-wait.none, .stat.none {
  color: var(--dim);
}
.stat-key {
  flex: none;
  width: 7px;
  height: 7px;
}
.stat-key.gas {
  background: var(--gas);
}
.stat-key.electric {
  background: var(--elec);
}
.history .strip {
  --lane: 11px;
  --gas-top: 4px;
  --elec-top: 15px;
  --tick-width: 2px;
  height: 30px;
}
.history .point {
  --point-edge: 132px;
  height: 30px;
}
.history .point-popup {
  max-width: 320px;
  background: var(--dialog);
}
/* A drag across the strips: the selected window shaded on every strip between two 1 px accent edges, and its times in
   a label 6 px above the pressed strip, its centre kept --selection-edge from the strip's ends. */
.history .point {
  --selection-edge: 84px;
}
.selection-band {
  position: absolute;
  top: 0;
  bottom: 0;
  background: color-mix(in srgb, var(--primary) 18%, transparent);
  border-left: 1px solid var(--primary);
  border-right: 1px solid var(--primary);
}
.selection-label {
  position: absolute;
  z-index: 2;
  bottom: calc(100% + 6px);
  transform: translateX(-50%);
  padding: 3px 8px;
  background: var(--dialog);
  border: 1px solid var(--primary);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--text);
  white-space: nowrap;
}
.no-history {
  flex: none;
  height: 28px;
  margin-top: 2px;
  display: grid;
  place-items: center;
  background: repeating-linear-gradient(135deg, transparent 0 6px, var(--hatch-line) 6px 8px);
}
.no-history span {
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 500;
  color: var(--secondary);
  background: var(--surface);
  white-space: nowrap;
}
.scroll-note {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 16px;
  color: var(--faint);
}
.scroll-icon {
  flex: none;
  width: 14px;
  height: 14px;
}

/* The zoom bar: the whole day, the shown days shaded in (schedules, heating above, waiting below), the zoom window over
   it with a handle on each end, and the hours under it */
.zoom {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
}
.zoom-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  white-space: nowrap;
}
.zoom-hint {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  color: var(--faint);
}
.zoom-word {
  font-weight: 500;
}
.zoom-label {
  flex: none;
  font-size: 13px;
  font-weight: 500;
  color: var(--primary);
}
.zoom .gutter {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.zoom-bar {
  position: relative;
  flex: none;
  height: 40px;
  overflow: hidden;
  background: var(--track);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: crosshair;
}
.sheet .zoom-bar:focus-visible {
  outline-offset: -2px;
}
.zoom-bar > span {
  position: absolute;
  top: 0;
  bottom: 0;
}
.zoom-bar > .mini-schedule {
  background: var(--sched-mini);
}
.zoom-bar > .mini-heat, .zoom-bar > .mini-wait {
  bottom: auto;
  width: 1.05%;
  height: 9px;
}
.zoom-bar > .mini-heat {
  top: 9px;
  background: var(--gas);
}
.zoom-bar > .mini-wait {
  top: 22px;
  background: var(--tick);
}
.zoom-shade {
  background: var(--shade);
}
.zoom-window {
  border: 1.5px solid var(--primary);
  cursor: grab;
}
.zoom-handle {
  position: absolute;
  top: 50%;
  width: 7px;
  height: 22px;
  margin-top: -11px;
  background: var(--primary);
  cursor: ew-resize;
}
.zoom-handle.start {
  left: -1px;
}
.zoom-handle.end {
  right: -1px;
}
/* A short window: the handles just outside it, so they never cover it or each other. */
.zoom-window.small .zoom-handle.start {
  left: -9px;
}
.zoom-window.small .zoom-handle.end {
  right: -9px;
}
.zoom-axis {
  position: relative;
  flex: none;
  height: 14px;
  font-size: 11px;
  color: var(--faint);
  white-space: nowrap;
}
.zoom-axis span {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
}
.zoom-axis .axis-start {
  left: 0;
  transform: none;
}
.zoom-axis .axis-end {
  right: 0;
  transform: none;
}

/* The episode list: newest first, each row opens the episode window */
.episode-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.list-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: 28px;
  padding-bottom: 4px;
}
.list-title {
  display: flex;
  align-items: center;
  gap: 10px;
}
.zoom-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 6px 0 10px;
  border: 0;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  color: var(--primary);
  background: var(--primary-bg);
}
.zoom-chip-icon {
  flex: none;
  width: 14px;
  height: 14px;
}
.list-note {
  font-size: 12px;
  color: var(--secondary);
}
.list-none {
  padding: 14px 0;
  border-top: 1px solid var(--line);
  font-size: 13px;
  line-height: 18px;
  color: var(--secondary);
}
.episode-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  column-gap: 32px;
}
.episode-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 10px 0;
  border: 0;
  border-top: 1px solid var(--line);
  background: transparent;
  color: inherit;
  text-align: left;
}
.episode-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.episode-when {
  font-size: 14px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.episode-time {
  display: none;
  font-size: 13px;
  line-height: 18px;
}
.episode-tries {
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.episode-end {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.episode-duration {
  font-size: 14px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}
.history .outcome, .episode-window .outcome {
  height: 22px;
  padding: 0 8px;
  font-size: 12px;
}
.history .outcome svg, .episode-window .outcome svg {
  width: 14px;
  height: 14px;
}
.episode-chevron {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--faint);
}
.show-all {
  height: 40px;
  border: 0;
  border-top: 1px solid var(--line);
  background: transparent;
  font-size: 14px;
  font-weight: 500;
  color: var(--primary);
}
.show-all.narrow-only {
  display: none;
}

/* Narrow: the presets and the Show control the full width with the range arrows below, the totals 2 by 2, smaller
   type, fewer axis labels, 1 px try marks, the card's size of pop-up, no zoom hint, and one column of episodes with the
   time on its own line, the first 5 before Show all */
@container history (max-width: 359px) {
  .history .title {
    font-size: 16px;
  }
  .presets, .stepper {
    flex: 1 1 100%;
    min-width: 0;
  }
  .range-label {
    min-width: 0;
  }
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .tile-value {
    font-size: 18px;
  }
  .select {
    flex: 1 1 200px;
    min-width: 0;
  }
  .legend-more, .zoom-more, .time-axis .minor, .episode-inline {
    display: none;
  }
  .day-name {
    font-size: 12px;
  }
  .day-stats {
    gap: 8px;
    font-size: 11px;
  }
  .stat-wait, .stat {
    min-width: 0;
  }
  .history .strip {
    --tick-width: 1px;
  }
  .history .point {
    --point-edge: 112px;
  }
  .history .point-popup {
    max-width: 224px;
  }
  .episode-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .episode-time {
    display: block;
  }
  .episode-grid.limited .episode-row:nth-child(n + 6) {
    display: none;
  }
  .show-all.narrow-only {
    display: block;
  }
}

/* The episode window, over the history window */
dialog.episode-window {
  width: min(400px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  margin: auto;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: var(--dialog);
  color: var(--text);
  box-shadow: 0 8px 32px rgba(0, 0, 0, .5);
  font-family: var(--paper-font-body1_-_font-family, Roboto, Arial, sans-serif);
  font-size: 14px;
}
dialog.episode-window::backdrop {
  background: rgba(0, 0, 0, .6);
}
.episode-sheet {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 20px 20px 16px;
  outline: none;
}
.episode-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.episode-titles {
  flex: 1;
  min-width: 0;
}
.episode-title {
  margin: 0;
  font-size: 20px;
  font-weight: 500;
  line-height: 26px;
}
.episode-subtitle {
  margin-top: 2px;
  font-size: 14px;
  line-height: 20px;
  color: var(--secondary);
}
.episode-head .close-button {
  margin: -8px -10px 0 0;
}
.facts {
  display: flex;
  flex-direction: column;
  margin-top: 10px;
}
.facts dl {
  margin: 0;
}
.fact {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--dialog-line);
}
.fact dt {
  color: var(--secondary);
}
.fact dd {
  margin: 0;
  font-weight: 500;
  text-align: right;
}
.fact.ended {
  align-items: center;
}
.fact.ended dd, .fact.keyed dd {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.fact-key {
  flex: none;
  width: 14px;
  height: 10px;
}
.fact-key.schedule {
  background: var(--sched-swatch);
}
.fact-key.timer {
  background: var(--timer-swatch);
}
.fact-key.electric {
  height: 6px;
  background: var(--elec);
}
.fact.with-chips {
  padding-bottom: 8px;
}
.tries {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
  margin: 0;
  padding: 0 0 12px;
  list-style: none;
}
.try {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 26px;
  font-size: 12px;
  font-weight: 500;
  color: var(--warn);
  background: var(--warn-bg);
}
.try.lit {
  color: var(--ok);
  background: var(--ok-bg);
}
.try svg {
  width: 11px;
  height: 11px;
  flex: none;
}
.episode-note {
  margin: 0;
  padding: 0 0 4px;
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.facts dl + .episode-note {
  padding-top: 12px;
  border-top: 1px solid var(--dialog-line);
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
`;
