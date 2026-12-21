// The heating history window's markup, in two parts the card writes separately, so a minute's re-render of the
// data never touches the range controls (or a date input being typed in): detailsControls() is the header, the range
// presets and arrows and the custom range panel; detailsContent() is the loading or error message, or the notice, the
// totals (or the empty state), By day (the summary sentence, the Show menu, the legend, the time axis, a strip per day
// and the zoom bar) and the episode list. `view` is detailsView() (shedding-details.js). The layout (wide or narrow) is
// the stylesheet's, from the window's width.
import { html } from '../html.js';
import { HEAT_GLYPHS, PATHS } from '../icons.js';
import { EPISODES_SHOWN, EPISODES_SHOWN_NARROW, ZOOM_DRAWN } from '../shedding-details.js';
import {
  CHEVRON_RIGHT,
  WAITING_SWATCH,
  outcomeLabel,
  pointSlot,
  strip,
  svg,
  temperatureKey,
} from './shedding-overview.js';

const CHEVRON_LEFT = 'M15 6l-6 6l6 6';
const CHEVRON_DOWN = 'M6 9l6 6l6-6';
const CHEVRON_UP = 'M6 15l6-6l6 6';
const INFO = 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M12 9h.01M11 12h1v4h1';
const ARROW_DOWN = 'M12 5v14M6 13l6 6l6-6';

export const DETAILS_MESSAGES = {
  loading: 'Loading the history…',
  error: 'History unavailable. The window tries again in 15 minutes.',
};

// Every control has a data-key, so the card can put focus back on it after a re-render. While the custom panel is
// open, Custom shows pressed (as the design's Custom board); Cancel brings back the range's own preset.
const presets = (view, customOpen) => html`
  <div class="presets" role="group" aria-label="Date range">
    ${view.presets.map(
      (p) => html`
        <button type="button" class="preset" data-preset="${p.key}" data-key="preset-${p.key}"
                aria-pressed="${(customOpen ? p.key === 'custom' : p.pressed) ? 'true' : 'false'}"${
                  p.key === 'custom' &&
                  html` aria-expanded="${customOpen ? 'true' : 'false'}" aria-controls="custom-range"`
                }>${p.label}</button>`,
    )}
  </div>`;

const stepper = (view) => html`
  <div class="stepper">
    <button type="button" class="step" data-shift="-1" data-key="shift-prev" aria-label="Previous range">
      ${svg(CHEVRON_LEFT, 'step-icon')}
    </button>
    <div class="range-label">${view.rangeLabel}</div>
    <button type="button" class="step" data-shift="1" data-key="shift-next" aria-label="Next range"${
      view.atToday && html` disabled`
    }>
      ${svg(CHEVRON_RIGHT, 'step-icon')}
    </button>
  </div>`;

const dateField = (label, name, value, custom) => html`
  <label class="field">${label}
    <input type="date" name="${name}" data-key="${name}" value="${value}" max="${custom.max}"${
      custom.min && html` min="${custom.min}"`
    }>
  </label>`;

// The custom range: two dates (the inputs keep what was typed in `draft`), the history hint, Cancel and Show.
const customPanel = (custom, draft) => html`
  <div class="custom" id="custom-range" role="group" aria-label="Custom range">
    <div class="custom-fields">
      ${dateField('From', 'from', draft.from, custom)}${dateField('To', 'to', draft.to, custom)}
    </div>
    ${custom.hint && html`<div class="custom-hint">${custom.hint}</div>`}
    <div class="custom-actions">
      <button type="button" class="text-button" data-custom="cancel" data-key="custom-cancel">Cancel</button>
      <button type="button" class="filled-button" data-custom="show" data-key="custom-show">Show</button>
    </div>
  </div>`;

// The header has no Load shedding badge (the dashboard card keeps it); the tiles and the episode list are about it.
export function detailsControls({ name, view, draft }) {
  return html`
    <div class="top">
      <div class="head">
        <div class="titles">
          <h2 class="title" id="history-title">Heating history</h2>
          <div class="device" title="${name}">${name}</div>
        </div>
        <button type="button" class="close-button" data-close data-key="close" aria-label="Close">
          ${svg(PATHS.close, 'close-icon')}
        </button>
      </div>
      <div class="range-picker">${presets(view, Boolean(draft))}${stepper(view)}</div>
    </div>
    ${draft && customPanel(view.custom, draft)}`;
}

const notice = ({ title, text }) => html`
  <div class="notice">
    ${svg(INFO, 'notice-icon')}
    <div><span class="notice-title">${title}</span> ${text}</div>
  </div>`;

const emptyState = ({ title, text }) => html`
  <div class="empty-state">
    <div class="empty-icon">${svg(HEAT_GLYPHS.gas, 'empty-flame')}</div>
    <div class="empty-words">
      <div class="empty-title">${title}</div>
      <div class="empty-text">${text}</div>
    </div>
  </div>`;

const tiles = (list) => html`
  <div class="tiles">
    ${list.map(
      (t) => html`
        <div class="tile">
          <div class="tile-label">${t.label}</div>
          <div class="tile-value">${t.value}</div>
          <div class="tile-sub">${t.sub}</div>
        </div>`,
    )}
  </div>`;

// The Show control and its menu, a single-choice list: Whole day, then the schedule windows and the timer windows, each
// group under its heading. The closed control names the type (Schedule, Timer, Custom) before the time.
const option = (o) => html`
  <button type="button" class="option" role="option" aria-selected="${o.selected ? 'true' : 'false'}"
          data-option="${o.key}" data-key="option-${o.key}" data-from="${o.from}" data-to="${o.to}">
    <span class="window-key ${o.swatch}"></span>
    <span class="option-label">${o.label}</span>
    <span class="option-note">${o.note}</span>
    ${svg(PATHS.check, 'option-check', 2.4)}
  </button>`;

// The options in groups: the ones before the first heading, then one group per heading, labelled by it.
function optionGroups(options) {
  const groups = [{ head: null, items: [] }];
  for (const o of options) {
    if (o.head) groups.push({ head: o.head, items: [] });
    else groups[groups.length - 1].items.push(o);
  }
  return groups
    .filter((g) => g.items.length)
    .map((g, i) =>
      g.head
        ? html`
          <div class="option-group" role="group" aria-labelledby="menu-head-${i}">
            <div class="menu-head" id="menu-head-${i}">${g.head}</div>
            ${g.items.map(option)}
          </div>`
        : g.items.map(option),
    );
}

const windowSelect = (menu, open, temperature) => html`
  <div class="window-select">
    <span class="show-label">Show</span>
    <div class="select" data-select>
      <button type="button" class="select-button" data-menu data-key="menu" aria-haspopup="listbox"
              aria-expanded="${open ? 'true' : 'false'}"${open && html` aria-controls="zoom-menu"`}>
        <span class="window-key ${menu.swatch}"></span>
        ${menu.kind && html`<span class="select-kind">${menu.kind}</span>`}
        <span class="select-label">${menu.label}</span>
        ${svg(open ? CHEVRON_UP : CHEVRON_DOWN, 'select-chevron')}
      </button>
      ${
        open &&
        html`
          <div class="menu" id="zoom-menu" role="listbox" aria-label="Part of the day to show">
            ${optionGroups(menu.options)}
          </div>`
      }
    </div>
    <div class="temperature-select" role="group" aria-label="Temperature">
      <span class="show-label">Temperature</span>
      <div class="temperature-options">
        ${['Top', 'Bottom', 'None'].map((label) => {
          const key = label.toLowerCase();
          return html`<button type="button" class="preset" data-temperature="${key}" data-key="temperature-${key}"
                     aria-pressed="${temperature === key ? 'true' : 'false'}">${label}</button>`;
        })}
      </div>
    </div>
  </div>`;

// A drag across the strips, from selectionView(): the selected window shaded on every strip, and on the strip pressed
// its times in a label above it (the card writes it into the pointer's boxes, in place of the pointer).
export const selectLayer = (selection, hot) => html`
  <span class="point-clip"><span class="selection-band" style="left: ${selection.left}; width: ${
    selection.width
  }"></span></span>
  ${
    hot &&
    html`<span class="selection-label" style="left: clamp(var(--selection-edge), ${
      selection.centre
    }, calc(100% - var(--selection-edge)))">${selection.label}</span>`
  }`;

// The waiting key's words are one flex item, so its narrow-only part joins them without the keys' gap.
const legend = (days) => html`
  <div class="legend">
    <span class="key"><span class="swatch schedule"></span>Schedule</span>
    <span class="key"><span class="swatch timer"></span>Timer</span>
    <span class="key"><span class="swatch gas"></span>Gas</span>
    <span class="key"><span class="swatch electric"></span>Electric</span>
    <span class="key">${WAITING_SWATCH}<span>Waiting for gas<span class="legend-more"> · a mark per failed try</span></span></span>
    ${temperatureKey(days)}
  </div>`;

// One day: its name and its figures for the zoom window on a line above the strip, all one image to screen readers, and
// the pointer's box over the strip.
const dayRow = (row, grid) => html`
  <div class="day-row" role="img" aria-label="${row.spoken}">
    <div class="day-line">
      <span class="day-name${row.today ? ' today' : ''}">${row.label}</span>
      <span class="day-stats">
        <span class="stat-wait${row.minutes.wait ? '' : ' none'}">${row.waited}</span>
        <span class="stat${row.minutes.gas ? '' : ' none'}"><span class="stat-key gas"></span>${row.gasText}</span>
        <span class="stat${row.minutes.electric ? '' : ' none'}"><span class="stat-key electric"></span>${
          row.electricText
        }</span>
      </span>
    </div>
    ${strip(row, grid)}
    ${pointSlot(row)}
  </div>`;

// The labels the narrow layout leaves out carry `minor`.
const timeAxis = (axis) => html`
  <div class="gutter">
    <div class="time-axis" aria-hidden="true">
      ${axis.map(
        (a) =>
          html`<span${a.wide ? '' : html` class="minor"`} style="left: ${a.left}; transform: translateX(${
            a.shift
          })">${a.label}</span>`,
      )}
    </div>
  </div>`;

// The day list, in a box 7 days tall that scrolls when there are more (the stylesheet's, from `scrolling`).
const dayList = (view) => html`
  <div class="day-list"${view.scrolling && html` tabindex="0" role="group" aria-label="Days" data-key="day-list"`}>
    ${view.days.map((row) => dayRow(row, view.grid))}
    ${view.noHistory && html`<div class="no-history"><span>${view.noHistory}</span></div>`}
  </div>`;

const miniBar = (kind) => (b) =>
  html`<span class="${kind}" style="left: ${b.left};${b.width ? ` width: ${b.width};` : ''} opacity: ${b.opacity}"></span>`;

// The zoom bar: the whole day, with the shown days' schedules, heating and waiting shaded in, and the zoom window over
// it, drawn at least ZOOM_DRAWN px wide (with its handles outside it while `small`). One slider for the pointer and the
// keyboard (the card handles both).
const zoomBar = ({ zoom, mini }) => html`
  <div class="zoom">
    <div class="zoom-head">
      <div class="zoom-hint"><span class="zoom-word">Zoom</span><span class="zoom-more"> · drag across the days, or the
        bar's ends and middle</span></div>
      <div class="zoom-label">${zoom.label}</div>
    </div>
    <div class="gutter">
      <div class="zoom-bar" role="slider" tabindex="0" data-zoom-bar data-key="zoom-bar" aria-label="Time of day shown"
           aria-valuemin="0" aria-valuemax="1440" aria-valuenow="${zoom.valueNow}" aria-valuetext="${zoom.valueText}">
        ${mini.schedule.map(miniBar('mini-schedule'))}
        ${mini.heat.map(miniBar('mini-heat'))}
        ${mini.wait.map(miniBar('mini-wait'))}
        <span class="zoom-shade" style="left: 0; width: ${zoom.left}"></span>
        <span class="zoom-shade" style="left: ${zoom.right}; right: 0"></span>
        <span class="zoom-window${zoom.small ? ' small' : ''}" style="left: calc(${zoom.centre} - max(${
          ZOOM_DRAWN / 2
        }px, ${zoom.half})); width: max(${ZOOM_DRAWN}px, ${zoom.width})"><span class="zoom-handle start"></span><span
              class="zoom-handle end"></span></span>
      </div>
      <div class="zoom-axis" aria-hidden="true">
        <span class="axis-start">12 AM</span>
        <span style="left: 25%">6 AM</span>
        <span style="left: 50%">Noon</span>
        <span style="left: 75%">6 PM</span>
        <span class="axis-end">12 AM</span>
      </div>
    </div>
  </div>`;

const byDay = (view, menuOpen, temperature) => html`
  <section class="by-day${view.scrolling ? ' scrolling' : ''}" aria-labelledby="by-day-title">
    <div class="section-head">
      <h3 class="section-title" id="by-day-title">By day</h3>
      <div class="summary-sentence">${view.summary}</div>
    </div>
    ${windowSelect(view.menu, menuOpen, temperature)}
    ${legend(view.days)}
    <div class="plot">
      ${timeAxis(view.axis)}
      ${dayList(view)}
      ${view.scrolling && html`<div class="scroll-note">${svg(ARROW_DOWN, 'scroll-icon')}${view.scrollNote}</div>`}
    </div>
    ${zoomBar(view)}
  </section>`;

// A wide row says the day and time on one line; a narrow one puts the time on a line of its own (the stylesheet shows
// one or the other).
const episodeRow = (e) => html`
  <button type="button" class="episode-row" data-episode="${e.key}" data-key="episode-${e.key}"
          aria-haspopup="dialog">
    <span class="episode-main">
      <span class="episode-when">${e.date}<span class="episode-inline"> · ${e.time}</span></span>
      <span class="episode-time">${e.time}</span>
      <span class="episode-tries">${e.tries}</span>
    </span>
    <span class="episode-end">
      <span class="episode-duration">${e.duration}</span>
      ${outcomeLabel(e)}
    </span>
    ${svg(CHEVRON_RIGHT, 'episode-chevron')}
  </button>`;

// The episodes in the zoom window, newest first: the first EPISODES_SHOWN, then Show all. The narrow layout shows
// EPISODES_SHOWN_NARROW (the stylesheet hides the rest of the first ones, and shows Show all when only it needs it).
const episodeList = (view, showAll) => {
  const all = view.episodes;
  const shown = showAll ? all : all.slice(0, EPISODES_SHOWN);
  const more = !showAll && all.length > EPISODES_SHOWN_NARROW;
  return html`
    <section class="episode-list" aria-labelledby="episodes-title">
      <div class="list-head">
        <div class="list-title">
          <h3 class="section-title" id="episodes-title">Load shedding episodes</h3>
          ${
            view.zoom.zoomed &&
            html`<button type="button" class="zoom-chip" data-clear-zoom data-key="clear-zoom"
                         aria-label="Show episodes from the whole day">${view.zoom.short}${svg(
                           PATHS.close,
                           'zoom-chip-icon',
                           2.4,
                         )}</button>`
          }
        </div>
        <div class="list-note">${view.listNote}</div>
      </div>
      ${view.none && html`<div class="list-none">${view.none}</div>`}
      ${shown.length > 0 && html`<div class="episode-grid${showAll ? '' : ' limited'}">${shown.map(episodeRow)}</div>`}
      ${
        more &&
        html`<button type="button" class="show-all${all.length > EPISODES_SHOWN ? '' : ' narrow-only'}" data-show-all
                     data-key="show-all">Show all ${all.length} episodes</button>`
      }
    </section>`;
};

// With history but no load shedding the graph stays (schedules and heating are still worth seeing); the totals and the
// list go, and the empty state says why.
export function detailsContent({ state, view, showAll, menuOpen, temperature }) {
  if (state !== 'ready') return html`<p class="window-message" role="status">${DETAILS_MESSAGES[state]}</p>`;
  return html`
    ${view.notice && notice(view.notice)}
    ${view.empty ? emptyState(view.empty) : view.tiles.length > 0 && tiles(view.tiles)}
    ${view.days.length > 0 && byDay(view, menuOpen, temperature)}
    ${!view.empty && episodeList(view, showAll)}`;
}
