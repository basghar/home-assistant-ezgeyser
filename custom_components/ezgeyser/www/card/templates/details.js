// The details windows, in a native <dialog> outside the card: the next scheduled event's (for a timer's end it says so,
// then what applies when it ends), and gas load shedding's.
import { html } from '../html.js';
import { HEAT_GLYPHS, PATHS, heatModeGlyph, icon } from '../icons.js';

const row = (label, value) => html`<div class="row"><dt>${label}</dt><dd>${value}</dd></div>`;

// The heating mode: its glyph, which screen readers hear as the spoken name, and its name, then a line on what it does.
// A source the integration cannot name shows as its code, with no glyph.
function modeRow(schedule) {
  const mode = schedule.mode;
  if (!mode) return row('Heating mode', schedule.source);
  return html`
    <div class="row mode-row">
      <dt>Heating mode</dt>
      <dd>${heatModeGlyph(mode.key, mode.spoken)}<span aria-hidden="true">${mode.name}</span></dd>
      <dd class="hint">${mode.hint}</dd>
    </div>`;
}

export function details(schedule, showSource) {
  const target = schedule.off
    ? 'Heating off'
    : schedule.target !== null
      ? `${schedule.target} ${schedule.unit}`
      : 'Not set';
  // The sheet takes the initial focus, so the close button isn't highlighted on open; Tab reaches the buttons.
  return html`
    <div class="sheet" tabindex="-1" autofocus>
      <header>
        <h2 id="details-title">${schedule.title}</h2>
        <button class="icon-button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <p class="when">${schedule.when}</p>
      ${schedule.then && html`<p class="then">${schedule.then}</p>`}
      <dl>
        ${row('Target', target)}
        ${showSource && modeRow(schedule)}
        ${!schedule.defaults && row('Repeats', schedule.repeats)}
      </dl>
      <footer>
        <button class="text-button" data-entity="next_event">History</button>
        <button class="filled-button" data-close>Close</button>
      </footer>
    </div>`;
}

// A total's row: its name over "All time", then the value.
const totalRow = (label, value) =>
  html`<div class="row total"><dt>${label}<span class="hint">All time</span></dt><dd>${value}</dd></div>`;

// What heats now: the struck flame (amber), and for the elements an arrow (a backup takes over) and the lit bolt.
function heatingGlyphs(glyphs) {
  const svg = (name, d) => html`<svg class="${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  return glyphs.map((glyph) =>
    glyph === 'shed'
      ? svg('shed', PATHS.flameOff)
      : glyph === 'arrow'
        ? svg('join', PATHS.arrow)
        : svg('electric on', HEAT_GLYPHS.electric),
  );
}

// The load shedding details window: when it tries next, what heats meanwhile, and the lifetime totals, each row only
// while its entity reports a value.
export function sheddingDetails(shed) {
  return html`
    <div class="sheet" tabindex="-1" autofocus>
      <header>
        <h2 id="details-title">Gas load shedding</h2>
        <button class="icon-button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <p class="when">${shed.when}</p>
      <dl>
        ${shed.next && row('Next try', shed.next)}
        <div class="row mode-row">
          <dt>Heating now</dt>
          <dd><span class="heat-mode">${heatingGlyphs(shed.heating.glyphs)}</span>${shed.heating.text}</dd>
          <dd class="hint">${shed.heating.hint}</dd>
        </div>
        ${shed.failures !== null && totalRow('Failed ignitions', shed.failures)}
        ${shed.shedTime !== null && totalRow('Time in load shedding', shed.shedTime)}
      </dl>
      <footer>
        <button class="text-button" data-entity="load_shedding">History</button>
        <button class="filled-button" data-close>Close</button>
      </footer>
    </div>`;
}
