// The gas load shedding card's markup. `model` comes from the card (shedding-card.js): the header, then either a
// message (loading, history unavailable, missing entities) or the day rows of overviewView() (each a day line over its
// strip, and the day's episodes when open), the axis, the legend and the footer with the History button, which opens the
// history window (shedding-details.js). The history window reuses the strip and the icons.
import { html } from '../html.js';
import { HEAT_GLYPHS, PATHS } from '../icons.js';

const CHEVRON_DOWN = 'M6 9l6 6l6-6';
const CHEVRON_UP = 'M6 15l6-6l6 6';
export const CHEVRON_RIGHT = 'M9 6l6 6l-6 6';
export const OUTCOME_ICONS = { lit: HEAT_GLYPHS.gas, stopped: PATHS.flameOff, ongoing: PATHS.retry };

export const svg = (path, className, width = 2) => html`
  <svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}"
       stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

export const outcomeLabel = (e) =>
  html`<span class="outcome ${e.outcome}">${svg(OUTCOME_ICONS[e.outcome], 'outcome-icon', 2.2)}${e.outcomeLabel}</span>`;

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

const bar = (kind) => (b) => html`<span class="${kind}" style="left: ${b.left}; width: ${b.width}"></span>`;

// A day strip, back to front, from a row of dayRows(); `grid` is where its grid lines go. Screen readers hear the row's
// words instead. `data-strip` is the day the pointer points at over it.
export const strip = (row, grid) => html`
  <span class="strip" data-strip="${row.key}" aria-hidden="true">
    ${row.bands.map((b) => html`<span class="band ${b.kind}" style="left: ${b.left}; width: ${b.width}"></span>`)}
    ${grid.map((g) => html`<span class="grid" style="left: ${g.left}"></span>`)}
    ${row.wait.map(bar('wait'))}
    ${row.ticks.map((t) => html`<span class="tick" style="left: ${t.left}"></span>`)}
    ${row.gas.map(bar('gas'))}
    ${row.electric.map(bar('electric'))}
    ${
      row.temperature &&
      html`
        <svg class="temperature-line" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="${row.temperature.path}" vector-effect="non-scaling-stroke"/>
        </svg>`
    }
    ${row.veil && html`<span class="veil" style="left: ${row.veil.left}; width: ${row.veil.width}"></span>`}
    ${row.now && html`<span class="now" style="left: ${row.now.left}"></span>`}
  </span>`;

// Where the pointer draws over a day's strip: an empty box laid over the strip, which the card fills with pointLayer().
export const pointSlot = (row) => html`<div class="point" data-point="${row.key}"></div>`;

// The pointer over one strip, from pointView(): the line (2 px on the pointed day, faint on the others), and on the
// pointed day the marker and the pop-up above the strip (below it when `flip`). Neither takes the pointer. The marker
// is an outline, filled when the pointer snapped to an edge; then the head says what is there after the time, on the
// same line when it fits, else on the next (where the separator before it is cut off).
const MARK = html`<svg viewBox="0 0 10 7" preserveAspectRatio="none" aria-hidden="true"><path
  d="M.75 .75H9.25L5 6.25Z" vector-effect="non-scaling-stroke"/></svg>`;
// What is at the edge, each thing kept on one line: 'wait ended, gas started'.
const edgeWords = (edge) =>
  edge.split(', ').map((what, i, all) => (i ? html`, <span>${what}</span>` : html`<span>${what}</span>`));
export const pointLayer = (point, hot) => html`
  <span class="point-clip"><span class="point-line${hot ? ' hot' : ''}" style="left: ${point.at}"></span></span>
  ${
    hot &&
    html`
      <span class="point-mark${point.flip ? ' below' : ''}${point.snapped ? ' snapped' : ''}"
            style="left: ${point.at}">${MARK}</span>
      <div class="point-popup${point.flip ? ' below' : ''}${point.touch ? ' touch' : ''}" role="tooltip"
           style="left: clamp(var(--point-edge), ${point.at}, calc(100% - var(--point-edge)))">
        <div class="point-head"><div class="point-head-line"><span>${point.head}</span>${
          point.temperature && html`<span class="point-temperature">Bottom ${point.temperature}</span>`
        }${
          point.edge && html`<span class="point-edge"><span class="point-sep"> · </span>${edgeWords(point.edge)}</span>`
        }</div></div>
        ${point.rows.map(
          (r) => html`
            <div class="point-row">
              <span class="point-key ${r.kind}"></span>
              <span class="point-text"><span class="point-title">${r.title}</span><span class="point-sub">${
                r.sub
              }</span></span>
            </div>`,
        )}
      </div>`
  }`;

// The card always shows the whole day: grid lines at 6 AM, noon and 6 PM.
const CARD_GRID = [{ left: '25%' }, { left: '50%' }, { left: '75%' }];

const episode = (e) => html`
  <div class="episode">
    <div class="episode-text">
      <div class="range">${e.range}</div>
      <div class="summary">${e.summary}</div>
    </div>
    <div class="episode-side">
      <div class="duration">${e.duration}</div>
      ${outcomeLabel(e)}
    </div>
  </div>`;

// Every day's list is in the markup, so each button's aria-controls names an element; only the open one shows. The
// pointer's box is beside the button, so a screen reader never reads the pop-up as part of the button's name.
const day = (row, open) => html`
  <div class="day">
    <div class="day-head">
    <button type="button" class="day-button" data-day="${row.key}" aria-expanded="${open ? 'true' : 'false'}"
            aria-controls="${panelId(row.key)}" aria-label="${row.spoken}">
      <span class="day-line">
        <span class="day-label${row.today ? ' today' : ''}">${row.label}</span>
        <span class="day-waited">${row.waited}</span>
        ${svg(open ? CHEVRON_UP : CHEVRON_DOWN, 'chevron')}
      </span>
      ${strip(row, CARD_GRID)}
    </button>
    ${pointSlot(row)}
    </div>
    <div class="episodes" id="${panelId(row.key)}"${open ? '' : html` hidden`}>
      ${row.episodes.length ? row.episodes.map(episode) : html`<div class="empty">No load shedding this day</div>`}
    </div>
  </div>`;

const AXIS = html`
  <div class="axis" aria-hidden="true">
    <span class="axis-start" style="left: 0">12 AM</span>
    <span class="minor" style="left: 25%">6 AM</span>
    <span style="left: 50%">Noon</span>
    <span class="minor" style="left: 75%">6 PM</span>
    <span class="axis-end" style="left: 100%">12 AM</span>
  </div>`;

// The waiting swatch draws three try lines on its bar.
export const WAITING_SWATCH = html`<span class="swatch waiting"><span></span><span></span><span></span></span>`;

export function temperatureKey(rows) {
  const sensor = rows.find((row) => row.temperature)?.temperature;
  return (
    sensor &&
    html`<span class="key"><span class="swatch temperature"></span>${
      sensor.key === 'top' ? 'Top' : 'Bottom'
    } temp · ${sensor.scale}</span>`
  );
}

const legend = (rows) => html`
  <div class="legend">
    <span class="key"><span class="swatch schedule"></span>Schedule</span>
    <span class="key"><span class="swatch timer"></span>Timer</span>
    <span class="key"><span class="swatch gas"></span>Gas</span>
    <span class="key"><span class="swatch electric"></span>Electric</span>
    <span class="key">${WAITING_SWATCH}Waiting · a line per failed try</span>
    ${temperatureKey(rows)}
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
      ${legend(model.rows)}
    </div>
    ${footer(model)}`;
}
