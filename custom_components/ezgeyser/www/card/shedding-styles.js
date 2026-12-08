// The gas load shedding card's styles. The colours are the overview card's tokens (styles.js) plus the strip's own.
export const SHEDDING_STYLE = `
/* Colours, light theme */
:host {
  display: block;
  --surface: #EFEDF4;
  --text: #1B1B1F;
  --secondary: #46464F;
  --line: #DAD8E2;
  --ok: #1E6B3A;
  --ok-bg: #D4EEDB;
  --warn: #8A5100;
  --warn-bg: #FFDDB8;
  --primary: #3B57A6;
  --panel: #FBF8FF;
  --strip: #E0DEE7;
  --strip-track: #C9C7D2;
  --band: #A85A00;
  --neutral-bg: #E1DFE8;
}

/* Dark theme */
:host([dark]) {
  --surface: #202024;
  --text: #E5E1E6;
  --secondary: #C6C5CF;
  --line: #34343A;
  --ok: #9AD6A9;
  --ok-bg: #1E3826;
  --warn: #FFB95E;
  --warn-bg: #4A2B00;
  --primary: #B4C5FF;
  --panel: #2C2C32;
  --strip: #151518;
  --strip-track: #34343A;
  --band: #FFB95E;
  --neutral-bg: #34343A;
}

/* The card surface and its font */
* {
  box-sizing: border-box;
}
ha-card {
  display: block;
  background: var(--ha-card-background, var(--surface));
  color: var(--text);
  border: 1px solid var(--ha-card-border-color, var(--line));
  border-radius: var(--ha-card-border-radius, 16px);
  box-shadow: var(--ha-card-box-shadow, none);
  overflow: hidden;
  font-family: var(--paper-font-body1_-_font-family, Roboto, Arial, sans-serif);
}
.card {
  display: flex;
  flex-direction: column;
  gap: 10px;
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
  border-radius: 20px;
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

/* Day rows: a button with the day, its strip and the chevron, then the day's episodes when open */
.days {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.day {
  display: flex;
  flex-direction: column;
  margin: 0 -4px;
  border: 1px solid transparent;
  border-radius: 10px;
  overflow: hidden;
  background: var(--strip);
}
.day-button {
  font: inherit;
  color: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  margin: 0;
  padding: 0 8px 0 10px;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.day-button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
  border-radius: 9px;
}
.day-label {
  width: 44px;
  flex: none;
  font-size: 12px;
  font-weight: 400;
  color: var(--secondary);
  white-space: nowrap;
}
.day-label.today {
  font-weight: 600;
  color: var(--text);
}
.strip {
  position: relative;
  display: block;
  flex: 1;
  min-width: 0;
  height: 14px;
}
.track {
  position: absolute;
  inset: 0;
  display: block;
  border-radius: 7px;
  overflow: hidden;
  background: var(--strip-track);
}
.track > span {
  position: absolute;
  top: 0;
  bottom: 0;
}
.grid {
  width: 1px;
  background: var(--strip);
}
.future {
  right: 0;
  background: repeating-linear-gradient(90deg, var(--strip) 0 3px, var(--strip-track) 3px 6px);
}
.band {
  background: var(--band);
}
.band.ongoing {
  background: repeating-linear-gradient(135deg, var(--band) 0 3px, var(--warn-bg) 3px 6px);
}
.dot {
  position: absolute;
  top: 1px;
  width: 12px;
  height: 12px;
  margin-left: -6px;
  border-radius: 6px;
  background: var(--ok);
  border: 2px solid var(--strip);
}
.now {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--text);
}
.chevron {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--secondary);
}

/* The open day's episodes */
.episodes {
  display: flex;
  flex-direction: column;
  border-radius: 0 0 10px 10px;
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
  border-radius: 10px;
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

/* The hour axis, under the strips: the side spaces line it up with them */
.axis {
  display: flex;
  gap: 8px;
}
.axis-start {
  width: 51px;
  flex: none;
}
.axis-end {
  width: 19px;
  flex: none;
}
.axis-labels {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 16px;
  font-size: 11px;
  line-height: 16px;
  color: var(--secondary);
  white-space: nowrap;
}
.axis-labels span {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
}
/* A narrow card keeps midnight and noon only, so the labels never overlap, and the badge its icon only, so the
   title keeps its room */
@container (max-width: 250px) {
  .axis-labels .minor, .badge span {
    display: none;
  }
}

/* Footer: the total, and the History button that opens the details window */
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
  border-radius: 18px;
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
