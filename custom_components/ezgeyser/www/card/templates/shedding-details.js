// The load shedding details window's markup, in two parts the card writes separately, so a minute's re-render of the
// data never touches the range controls (or a date input being typed in): detailsControls() is the header, the range
// presets and arrows and the custom range panel; detailsContent() is the loading or error message, or the notice, the
// empty state, the tiles, the chart (with its time-of-day filter) and the episode list. `view` is detailsView()
// (shedding-details.js). The layout (wide, single column, narrow) is the stylesheet's, from the window's width.
import { html } from '../html.js';
import { HEAT_GLYPHS, PATHS } from '../icons.js';
import { EPISODES_SHOWN } from '../shedding-details.js';
import { CHEVRON_RIGHT, OUTCOME_ICONS, strip, svg } from './shedding-overview.js';

const CHEVRON_LEFT = 'M15 6l-6 6l6 6';
const INFO = 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M12 9h.01M11 12h1v4h1';
const DRAG = 'M4 12h16M7 9l-3 3l3 3M17 9l3 3l-3 3';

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

// The header has no Load shedding badge: its title already says load shedding (the dashboard card keeps it).
export function detailsControls({ name, view, draft }) {
  return html`
    <div class="top">
      <div class="head">
        <div class="titles">
          <h2 class="title" id="history-title">Gas load shedding</h2>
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
    <div class="empty-title">${title}</div>
    <div class="empty-text">${text}</div>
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

// Each row is one image to screen readers: the day, its episodes, the time without gas and the tries.
const stripRow = (row) => html`
  <div class="strip-row" role="img" aria-label="${row.tries === '—' ? row.spoken : `${row.spoken}, ${row.tries}`}">
    <span class="strip-day${row.today ? ' today' : ''}">${row.label}</span>
    ${strip(row)}
    <span class="strip-tries">${row.tries}</span>
  </div>`;

const HOURS = html`
  <div class="hours" aria-hidden="true">
    <span class="hours-start"></span>
    <div class="hours-labels">
      <span class="hours-end-label" style="left: 0">12 AM</span>
      <span style="left: 25%">6 AM</span>
      <span style="left: 50%">Noon</span>
      <span style="left: 75%">6 PM</span>
      <span class="hours-end-label" style="left: 100%">12 AM</span>
    </div>
    <span class="hours-end"></span>
  </div>`;

const legend = (ongoing, filtered) => html`
  <div class="legend">
    <span class="key"><span class="swatch swatch-band"></span>Without gas</span>
    <span class="key"><span class="swatch swatch-lit"></span>Flame lit</span>
    ${ongoing && html`<span class="key"><span class="swatch swatch-ongoing"></span>Ongoing</span>`}
    ${filtered && html`<span class="key"><span class="swatch swatch-filter"></span>Filtered time</span>`}
  </div>`;

// Over the strips: the filter's range in a pill above it (centred by the spacers around it), or the hint when there is
// none.
const filterHead = (filter) => html`
  <div class="filter-head">
    ${
      filter.label
        ? html`
          <span class="filter-pill-row" aria-hidden="true">
            <span style="flex: ${filter.pill.before}"></span><span class="filter-pill">${filter.label}</span><span
                  style="flex: ${filter.pill.after}"></span>
          </span>`
        : html`<span class="filter-hint">${svg(DRAG, 'filter-hint-icon')}Drag across the days to filter by time of day</span>`
    }
  </div>`;

// The time-of-day filter over the strip rows: one slider for the pointer and the keyboard (the card handles both), with
// the filter drawn across every row and a handle on each edge.
const filterArea = (filter) => html`
  <div class="filter-area" role="slider" tabindex="0" data-time-filter data-key="time-filter"
       aria-label="Time of day filter" aria-valuemin="0" aria-valuemax="1440" aria-valuenow="${filter.from ?? 0}"
       aria-valuetext="${filter.valueText}">
    ${
      filter.label &&
      html`<span class="filter-window" style="left: ${filter.left}; width: ${filter.width}"><span
             class="filter-handle start"></span><span class="filter-handle end"></span></span>`
    }
  </div>`;

const strips = (chart, ongoing, filter) => html`
  <div class="chart">
    <h3 class="section-title">By day</h3>
    ${filter && filterHead(filter)}
    <div class="strip-rows">
      <div class="filter-rows">${chart.rows.map(stripRow)}${filter && filterArea(filter)}</div>
      ${HOURS}
    </div>
    ${legend(ongoing, Boolean(filter?.label))}
  </div>`;

const barClass = (bar) => ['bar', bar.ongoing && 'ongoing', bar.missing && 'missing'].filter(Boolean).join(' ');

const bars = (chart) => html`
  <div class="chart">
    <div class="section-head">
      <h3 class="section-title">By day</h3>
      <div class="section-note">Time without gas</div>
    </div>
    <div class="bars-row">
      <div class="bars-plot">
        <div class="bars-line" style="top: 0"></div>
        <div class="bars-line" style="top: 48px"></div>
        <div class="bars">
          ${chart.bars.map(
            (bar) => html`<div class="${barClass(bar)}" style="height: ${bar.height}" role="img"
                               aria-label="${bar.spoken}"></div>`,
          )}
        </div>
        ${
          chart.noHistory &&
          html`
            <div class="no-history" style="width: calc(${chart.noHistory.width} - 2px)" aria-hidden="true">
              <span>No history</span>
            </div>`
        }
      </div>
      <div class="bars-scale" aria-hidden="true">
        <span style="top: -7px">${chart.scale.top}</span>
        <span style="top: 41px">${chart.scale.middle}</span>
      </div>
    </div>
    <div class="bars-axis-row" aria-hidden="true">
      <div class="bars-axis">
        ${chart.axis.map(
          (a) => html`<span style="left: ${a.left}; transform: translateX(${a.shift})">${a.label}</span>`,
        )}
      </div>
      <span class="bars-axis-end"></span>
    </div>
  </div>`;

// A wide row says the day and time on one line; a narrow one puts the time on a line of its own (the stylesheet shows
// one or the other).
const episodeRow = (e) => html`
  <button type="button" class="episode-row" data-episode="${e.key}" data-key="episode-${e.key}"
          aria-haspopup="dialog">
    <span class="episode-main">
      <span class="episode-when">${e.when}<span class="episode-inline"> · ${e.time}</span></span>
      <span class="episode-time">${e.time}</span>
      <span class="episode-summary">${e.summary}</span>
    </span>
    <span class="episode-end">
      <span class="episode-duration">${e.duration}</span>
      <span class="outcome ${e.outcome}">${svg(OUTCOME_ICONS[e.outcome], 'outcome-icon', 2.2)}${e.outcomeLabel}</span>
    </span>
    ${svg(CHEVRON_RIGHT, 'episode-chevron')}
  </button>`;

// With a time-of-day filter: its chip (which clears it) for "Newest first", the summary, and every episode it finds.
const episodeList = (episodes, showAll, filter) => {
  const filtered = Boolean(filter?.label);
  const shown = showAll || filtered ? episodes : episodes.slice(0, EPISODES_SHOWN);
  return html`
    <div class="episode-list">
      <div class="section-head list-head">
        <h3 class="section-title">Episodes</h3>
        ${
          filtered
            ? html`<button type="button" class="filter-chip" data-clear-filter data-key="clear-filter"
                           aria-label="${filter.clearLabel}">${filter.label}${svg(PATHS.close, 'filter-chip-icon', 2.2)}</button>`
            : html`<div class="section-note">Newest first</div>`
        }
      </div>
      ${
        filtered &&
        html`
          <div class="filter-summary" role="status">
            <div class="filter-summary-title">${filter.summary.title}</div>
            <div class="filter-summary-text">${filter.summary.text}</div>
          </div>`
      }
      ${shown.map(episodeRow)}
      ${
        shown.length < episodes.length &&
        html`<button type="button" class="show-all" data-show-all data-key="show-all">
          Show all ${episodes.length} episodes
        </button>`
      }
    </div>`;
};

export function detailsContent({ state, view, showAll }) {
  if (state !== 'ready') return html`<p class="window-message" role="status">${DETAILS_MESSAGES[state]}</p>`;
  return html`
    ${view.notice && notice(view.notice)}
    ${
      view.empty
        ? emptyState(view.empty)
        : html`
          <div class="data">
            ${tiles(view.tiles)}
            ${view.chart?.kind === 'strips' && strips(view.chart, view.ongoing, view.filter)}
            ${view.chart?.kind === 'bars' && bars(view.chart)}
            ${episodeList(view.episodes, showAll, view.filter)}
          </div>`
    }`;
}
