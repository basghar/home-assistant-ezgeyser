// The load shedding details window and the episode window over it (both native <dialog>s in the card's shadow root,
// outside ha-card). The colours add the details design's tokens to the card's (shedding-styles.js). The window's
// layout follows its own width (container queries on .frame): wide from 720 px (the presets and the range arrows side
// by side, the tiles in one row, the chart and the episode list side by side), one column below, and the narrow tweaks
// under 360 px.
export const DETAILS_STYLE = `
/* Colours, light theme */
:host {
  --page: #F7F6FA;
  --line-strong: #B5B3BE;
  --on-primary: #FFFFFF;
  --primary-bg: #DCE2FA;
  --on-primary-bg: #13285E;
  --dialog: #FBF8FF;
  --track: #DEDCE5;
  --hatch-line: #DEDCE5;
  --filter-tint: rgba(59, 87, 166, .14);
}

/* Dark theme */
:host([dark]) {
  --page: #111113;
  --line-strong: #57565E;
  --on-primary: #13285E;
  --primary-bg: #2B3A66;
  --on-primary-bg: #DCE2FA;
  --dialog: #2A2A2F;
  --track: #34343A;
  --hatch-line: #34343A;
  --filter-tint: rgba(180, 197, 255, .14);
}

/* The details window: the whole viewport, with its own scroll. On a phone the sheet fills it edge to edge; wider, it
   is the design's card on the page colour, at most 1200 px wide and centred. */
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
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--surface);
  color: var(--text);
  font-family: var(--paper-font-body1_-_font-family, Roboto, Arial, sans-serif);
  /* The strips' colours: the details draw them on the card surface, the overview on its row background. */
  --strip: var(--surface);
  --strip-track: var(--track);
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
  gap: 14px;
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
    padding: 14px 16px 16px;
    border: 1px solid var(--line);
    border-radius: 16px;
  }
}
/* A button reset that every class below outranks */
:where(.sheet, .episode-sheet) button {
  font: inherit;
  margin: 0;
  cursor: pointer;
}
.sheet button:focus-visible, .sheet input:focus-visible, .episode-window button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

/* Header (title and the geyser's name, the close button on their right), then the range */
.top {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.close-button {
  flex: none;
  width: 44px;
  height: 44px;
  margin-right: -10px;
  padding: 0;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 22px;
  background: transparent;
  color: var(--text);
}
.close-button svg {
  width: 22px;
  height: 22px;
}
.range-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.presets {
  display: flex;
  height: 32px;
  border: 1px solid var(--line-strong);
  border-radius: 16px;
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
  border-radius: 16px;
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
  min-width: 0;
  text-align: center;
  font-size: 14px;
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* The custom range panel */
.custom {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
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
  border-radius: 8px;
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
.text-button, .filled-button, .tonal-button {
  height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: 18px;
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
  border-radius: 12px;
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
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 28px 8px 20px;
  text-align: center;
}
.empty-icon {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border-radius: 24px;
  color: var(--ok);
  background: var(--ok-bg);
}
.empty-icon svg {
  width: 24px;
  height: 24px;
}
.empty-title {
  font-size: 16px;
  font-weight: 600;
  line-height: 22px;
}
.empty-text {
  max-width: 300px;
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

/* The data: tiles, the chart and the episode list */
.data {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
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
.chart {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 18px;
}
.section-note {
  font-size: 12px;
  color: var(--secondary);
}

/* Strips, up to 7 days: the day, its strip (the overview's) and its tries */
.strip-rows, .filter-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.filter-rows {
  position: relative;
}
.strip-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 18px;
}
.strip-day {
  width: 52px;
  flex: none;
  font-size: 12px;
  color: var(--secondary);
  white-space: nowrap;
}
.strip-day.today {
  font-weight: 600;
  color: var(--text);
}
.strip-tries {
  width: 52px;
  flex: none;
  text-align: right;
  font-size: 12px;
  color: var(--secondary);
  white-space: nowrap;
}
.hours {
  display: flex;
  gap: 8px;
}
.hours-start {
  width: 52px;
  flex: none;
}
.hours-end {
  width: 52px;
  flex: none;
}
.hours-labels {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 16px;
  font-size: 11px;
  line-height: 16px;
  color: var(--secondary);
  white-space: nowrap;
}
.hours-labels span {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  column-gap: 14px;
  row-gap: 4px;
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.key {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.swatch {
  width: 14px;
  height: 8px;
  border-radius: 2px;
  background: var(--band);
}
.swatch-lit {
  width: 10px;
  height: 10px;
  border-radius: 5px;
  background: var(--ok);
}
.swatch-ongoing {
  background: repeating-linear-gradient(135deg, var(--band) 0 3px, var(--warn-bg) 3px 6px);
}

/* The time-of-day filter, over the strips: the pill with its range above them (or the hint), the filter across every
   row with a handle on each edge, and the episodes outside it faded. The slider and the pill keep to the strips,
   between the day and tries columns; the hint may run on over the tries. */
.filter-head {
  display: flex;
  align-items: center;
  min-height: 26px;
  padding-left: 60px;
}
.filter-pill-row {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  height: 26px;
  margin-right: 60px;
}
.filter-pill-row > span {
  min-width: 0;
}
.sheet .filter-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--on-primary);
  background: var(--primary);
}
.filter-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.filter-hint-icon {
  flex: none;
  width: 16px;
  height: 16px;
}
.filter-area {
  position: absolute;
  top: -6px;
  bottom: -6px;
  left: 60px;
  right: 60px;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  outline: none;
  border-radius: 4px;
}
.sheet .filter-area:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.filter-window {
  position: absolute;
  top: 0;
  bottom: 0;
  box-sizing: border-box;
  border-left: 2px solid var(--primary);
  border-right: 2px solid var(--primary);
  background: var(--filter-tint);
  cursor: grab;
}
.filter-handle {
  position: absolute;
  top: 50%;
  width: 8px;
  height: 28px;
  margin-top: -14px;
  border-radius: 4px;
  background: var(--primary);
  cursor: ew-resize;
}
.filter-handle.start {
  left: -5px;
}
.filter-handle.end {
  right: -5px;
}
.history .band.dim, .history .dot.dim {
  opacity: .28;
}
.swatch-filter {
  width: 14px;
  height: 10px;
  border-radius: 0;
  border-left: 2px solid var(--primary);
  border-right: 2px solid var(--primary);
  background: var(--filter-tint);
}
.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 8px 0 12px;
  border: 0;
  border-radius: 16px;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  color: var(--primary);
  background: var(--primary-bg);
}
.filter-chip-icon {
  flex: none;
  width: 16px;
  height: 16px;
}
.filter-summary {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 4px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--dialog);
}
.filter-summary-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 18px;
}
.filter-summary-text {
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}

/* Bars, beyond 7 days: time without gas per day, under a round scale, with days before the history hatched */
.bars-row, .bars-axis-row {
  display: flex;
  gap: 6px;
}
.bars-plot {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 96px;
  border-bottom: 1px solid var(--line-strong);
}
.bars-line {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed var(--line);
}
.bars {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-end;
  gap: 2px;
}
.bar {
  flex: 1 1 0;
  min-width: 0;
  border-radius: 2px 2px 0 0;
  background: var(--band);
}
.bar.ongoing {
  background: repeating-linear-gradient(135deg, var(--band) 0 3px, var(--warn-bg) 3px 6px);
}
.no-history {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: repeating-linear-gradient(135deg, transparent 0 6px, var(--hatch-line) 6px 8px);
}
.no-history span {
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 500;
  color: var(--secondary);
  background: var(--surface);
  white-space: nowrap;
}
.bars-scale {
  position: relative;
  width: 22px;
  flex: none;
  height: 96px;
  font-size: 11px;
  color: var(--secondary);
}
.bars-scale span {
  position: absolute;
  left: 0;
  white-space: nowrap;
}
.bars-axis {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 16px;
  font-size: 11px;
  line-height: 16px;
  color: var(--secondary);
}
.bars-axis span {
  position: absolute;
  top: 0;
  white-space: nowrap;
}
.bars-axis-end {
  width: 22px;
  flex: none;
}

/* The episode list: newest first, each row opens the episode window */
.episode-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.list-head {
  align-items: center;
  min-height: 32px;
  padding-bottom: 4px;
}
.episode-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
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
}
.episode-time {
  display: none;
  font-size: 13px;
  line-height: 18px;
}
.episode-summary {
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
  border-radius: 11px;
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
  color: var(--secondary);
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

/* Wide: the presets on the left and the range arrows on the right of one row (wrapping when tight), the tiles in one
   row, then the chart and the list side by side */
@container history (min-width: 720px) {
  .range-picker {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 24px;
  }
  .presets {
    flex: 0 1 440px;
    min-width: 280px;
  }
  .stepper {
    flex: none;
    min-width: 260px;
  }
  .custom {
    align-self: flex-start;
    width: 100%;
    max-width: 520px;
  }
  .data {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 20px 32px;
  }
  .tiles {
    flex: 1 1 100%;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  }
  .chart {
    flex: 1.4 1 440px;
  }
  .episode-list {
    flex: 1 1 340px;
  }
}

/* Narrow: two-line episode rows, the hour axis without the 12 AM ends, smaller tile values, narrower day and tries
   columns (the filter's slider and pill keep to the strips between them), and room for the hint on two lines */
@container history (max-width: 359px) {
  .episode-inline, .hours-end-label {
    display: none;
  }
  .episode-time {
    display: block;
  }
  .tile-value {
    font-size: 18px;
  }
  .strip-day, .hours-start {
    width: 44px;
  }
  .strip-tries, .hours-end {
    width: 48px;
  }
  .filter-head {
    min-height: 32px;
    padding-left: 52px;
  }
  .filter-pill-row {
    margin-right: 56px;
  }
  .filter-area {
    left: 52px;
    right: 56px;
  }
}

/* The episode window, over the details window */
dialog.episode-window {
  width: min(360px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  margin: auto;
  padding: 0;
  border: 0;
  border-radius: 24px;
  background: var(--dialog);
  color: var(--text);
  box-shadow: 0 8px 32px rgba(0, 0, 0, .3);
  font-family: var(--paper-font-body1_-_font-family, Roboto, Arial, sans-serif);
  font-size: 14px;
}
dialog.episode-window::backdrop {
  background: rgba(0, 0, 0, .45);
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
  border-top: 1px solid var(--line);
}
.fact dd {
  margin: 0;
  font-weight: 500;
  text-align: right;
}
.fact.ended {
  align-items: center;
}
.fact.ended dd {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.fact.with-chips {
  padding-bottom: 8px;
}
.tries {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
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
  border-radius: 13px;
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
  width: 12px;
  height: 12px;
  flex: none;
}
.episode-note {
  margin: 0;
  padding: 0 0 12px;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
  line-height: 16px;
  color: var(--secondary);
}
.fact + .episode-note, .facts dl + .episode-note {
  padding-top: 12px;
  border-top: 1px solid var(--line);
}
.episode-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 12px;
}
.episode-actions .text-button {
  height: 40px;
  padding: 0 12px;
  border-radius: 20px;
}
.tonal-button {
  height: 40px;
  padding: 0 24px;
  border-radius: 20px;
  color: var(--on-primary-bg);
  background: var(--primary-bg);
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
