// The gas load shedding card's markup. `model` comes from the card (shedding-card.js): the header, then either a
// message (loading, history unavailable, missing entities) or the day rows from overviewView() and the footer with the
// History button, which opens the details window (shedding-details.js). The details reuse the strip and the icons.
import { html } from '../html.js';
import { HEAT_GLYPHS, PATHS } from '../icons.js';

const CHEVRON_DOWN = 'M6 9l6 6l6-6';
const CHEVRON_UP = 'M6 15l6-6l6 6';
export const CHEVRON_RIGHT = 'M9 6l6 6l-6 6';
export const OUTCOME_ICONS = { lit: HEAT_GLYPHS.gas, stopped: PATHS.flameOff, ongoing: PATHS.retry };

export const svg = (path, className, width = 2) => html`
  <svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}"
       stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

// The id of a day's episode list, which its button controls.
export const panelId = (key) => `episodes-${key}`;

// While the load shedding flag is on. A narrow card shows its icon only, so it names itself.
export const BADGE = html`
  <span class="badge" role="img" aria-label="Load shedding" title="Load shedding">
    ${svg(PATHS.flameOff, 'badge-icon')}<span>Load shedding</span>
  </span>`;

const header = ({ name, shedding }) => html`
  <div class="header">
    <div class="titles">
      <h2 class="title">Gas load shedding</h2>
      <div class="device" title="${name}">${name}</div>
    </div>
    ${shedding && BADGE}
  </div>`;

export const strip = (row) => html`
  <span class="strip" aria-hidden="true">
    <span class="track">
      <span class="grid" style="left: 25%"></span>
      <span class="grid" style="left: 50%"></span>
      <span class="grid" style="left: 75%"></span>
      ${row.now && html`<span class="future" style="width: ${row.now.futureWidth}"></span>`}
      ${row.bands.map(
        (band) => html`
          <span class="band${band.ongoing ? ' ongoing' : ''}${band.dim ? ' dim' : ''}"
                style="left: ${band.left}; width: ${band.width}"></span>`,
      )}
    </span>
    ${row.dots.map((dot) => html`<span class="dot${dot.dim ? ' dim' : ''}" style="left: ${dot.left}"></span>`)}
    ${row.now && html`<span class="now" style="left: ${row.now.left}"></span>`}
  </span>`;

const episode = (e) => html`
  <div class="episode">
    <div class="episode-text">
      <div class="range">${e.range}</div>
      <div class="summary">${e.summary}</div>
    </div>
    <div class="episode-side">
      <div class="duration">${e.duration}</div>
      <span class="outcome ${e.outcome}">${svg(OUTCOME_ICONS[e.outcome], 'outcome-icon', 2.2)}${e.outcomeLabel}</span>
    </div>
  </div>`;

// Every day's list is in the markup, so each button's aria-controls names an element; only the open one shows.
const day = (row, open) => html`
  <div class="day">
    <button type="button" class="day-button" data-day="${row.key}" aria-expanded="${open ? 'true' : 'false'}"
            aria-controls="${panelId(row.key)}" aria-label="${row.spoken}">
      <span class="day-label${row.today ? ' today' : ''}">${row.label}</span>
      ${strip(row)}
      ${svg(open ? CHEVRON_UP : CHEVRON_DOWN, 'chevron')}
    </button>
    <div class="episodes" id="${panelId(row.key)}"${open ? '' : html` hidden`}>
      ${row.episodes.length ? row.episodes.map(episode) : html`<div class="empty">No load shedding this day</div>`}
    </div>
  </div>`;

const AXIS = html`
  <div class="axis" aria-hidden="true">
    <span class="axis-start"></span>
    <div class="axis-labels">
      <span style="left: 0">12 AM</span>
      <span class="minor" style="left: 25%">6 AM</span>
      <span style="left: 50%">Noon</span>
      <span class="minor" style="left: 75%">6 PM</span>
      <span style="left: 100%">12 AM</span>
    </div>
    <span class="axis-end"></span>
  </div>`;

const footer = ({ total, days }) => html`
  <div class="footer">
    <div class="total">${total ? html`<strong>${total}</strong> without gas` : 'No load shedding'} · ${days} days</div>
    <button type="button" class="history-button" data-action="history" aria-haspopup="dialog">
      History${svg(CHEVRON_RIGHT, 'history-icon')}
    </button>
  </div>`;

export function sheddingCard(model) {
  if (model.message) {
    return html`${header(model)}<p class="message" role="status">${model.message}</p>`;
  }
  return html`
    ${header(model)}
    <div class="days">
      ${model.rows.map((row) => day(row, row.key === model.open))}
      ${AXIS}
    </div>
    ${footer(model)}`;
}
