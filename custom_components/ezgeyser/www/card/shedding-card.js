// The heating history card (custom:ezgeyser-load-shedding-card, its type kept from when it showed only gas load
// shedding): one geyser's heating, schedules, tank temperature and load shedding over the last 3 days,
// read from Home Assistant's history. Read-only, with no device requests. ezgeyser-card.js imports it, so the one
// dashboard resource loads both cards.
//
// The history is fetched when the card first has hass and its config, when the device or the day changes, on
// reconnect, and every 15 minutes; between fetches each hass update adds the live states (withLive). It renders again
// once a minute while on screen (the now line and an ongoing episode's duration), and only when the markup changed.
//
// The footer's History button opens the history window: a full-screen native <dialog> outside ha-card, with the
// episode window as a second <dialog> over it. The window fetches its own range (7 days when it opens) when it opens and
// when the range changes, refreshes every 15 minutes, adds the live states while the range includes today, and drops
// its data when it closes. Its zoom window (the part of the day every strip shows) is set from the Show menu or on the
// zoom bar; it lives in the window's state, so it outlasts re-renders and range changes, until the window closes.
//
// Pointing at a day strip, on the card or in the window (mouse hover; press and slide on touch), draws a line at that
// time on every strip and a pop-up on the pointed one saying what was happening then (pointView); near an event's edge
// or a failed try it snaps there (snapAt). The pointer lives in each one's state; a move redraws only when the day, the
// minute or the edge it snapped to changed, and only the boxes laid over the strips, never the rest. It goes when the
// pointer leaves the strip or the finger lifts, and when the history reloads (or, in the window, the range or the zoom
// changes, or the window closes).
//
// In the window a mouse or pen can also drag across the strips to select part of the day: the selection shades every
// strip in place of the pointer, and releasing zooms to it (Escape cancels it). A finger keeps pressing and sliding for
// the pointer; the zoom bar zooms by touch.
import { stubConfig } from './config.js';
import { deviceEntities } from './entities.js';
import { html, raw } from './html.js';
import { displayZone } from './schedule.js';
import {
  DAYS_SHOWN,
  HISTORY_KEYS,
  dayPart,
  dayWindows,
  findEpisodes,
  historyRequest,
  overviewView,
  pointSlack,
  pointView,
  pointerMinute,
  popupBelow,
  popupCentre,
  snapAt,
  snapPoints,
  timeline,
  touchPlacement,
  toSeries,
  withLive,
} from './shedding-history.js';
import {
  EPISODES_SHOWN,
  EPISODES_SHOWN_NARROW,
  WHOLE_DAY,
  atToday,
  customRange,
  detailsRequest,
  detailsView,
  episodeDetails,
  historyStart,
  SELECT_PX,
  presetRange,
  rangeWindows,
  selectionView,
  shiftRange,
  stripMinute,
  stripSelection,
  zoomDrag,
  zoomDragTo,
  zoomKey,
} from './shedding-details.js';
import { DETAILS_STYLE } from './shedding-details-styles.js';
import { SHEDDING_STYLE } from './shedding-styles.js';
import { detailsContent, detailsControls, selectLayer } from './templates/shedding-details.js';
import { episodeWindow } from './templates/shedding-episode.js';
import { pointLayer, sheddingCard } from './templates/shedding-overview.js';

export const CARD_TYPE = 'ezgeyser-load-shedding-card';
export const REFRESH_MS = 15 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
// The history window's narrow layout is under this width (the stylesheet's container query).
const NARROW_PX = 360;
// The keys that move through the Show menu's options.
const MENU_KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
// The pop-up's centre keeps this far from a strip's ends when the stylesheet doesn't say (the card's).
const POINT_EDGE = 113;
// A finger's pop-up keeps this far inside the card, the scroll box or the window.
const TOUCH_INSET = 4;

const MESSAGES = {
  select: 'Select a geyser in the card editor.',
  missing:
    'This card needs the gas load shedding entities of ezGeyser Direct 0.7.0 or later. Update the integration, or ' +
    'enable the entities if they are disabled.',
  loading: `Loading the last ${DAYS_SHOWN} days…`,
  error: 'History unavailable. The card tries again in 15 minutes.',
};

export function validateSheddingConfig(config) {
  if (typeof config?.device_id !== 'string') throw new Error('Select an ezGeyser device');
  if (config.name !== undefined && typeof config.name !== 'string') throw new Error('name must be text');
  if (config.theme !== undefined && !['auto', 'light', 'dark'].includes(config.theme)) {
    throw new Error('theme must be auto, light or dark');
  }
}

const LABELS = { device_id: 'Geyser', name: 'Name (optional)', theme: 'Theme' };

export const sheddingConfigForm = () => ({
  schema: [
    { name: 'device_id', required: true, selector: { device: { filter: [{ integration: 'ezgeyser' }] } } },
    { name: 'name', selector: { text: {} } },
    { name: 'theme', selector: { select: { options: ['auto', 'light', 'dark'] } } },
  ],
  computeLabel: (field) => LABELS[field.name],
});

const sameZoom = (a, b) => a.from === b.from && a.to === b.to;

export class EzGeyserLoadSheddingCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    // The windows are outside ha-card, so the card's re-renders leave them alone. The history sheet takes the first
    // focus, so its close button isn't highlighted on open.
    this.shadowRoot.innerHTML = String(html`
      <style>${raw(SHEDDING_STYLE + DETAILS_STYLE)}</style>
      <ha-card></ha-card>
      <dialog class="history" aria-labelledby="history-title">
        <div class="frame">
          <div class="sheet" tabindex="-1" autofocus><div class="controls"></div><div class="content"></div></div>
        </div>
      </dialog>
      <dialog class="episode-window" aria-labelledby="episode-title"></dialog>`);
    const find = (selector) => this.shadowRoot.querySelector(selector);
    this._card = find('ha-card');
    this._window = find('dialog.history');
    this._frame = find('.frame');
    this._controls = find('.controls');
    this._content = find('.content');
    this._episodeWindow = find('dialog.episode-window');
    this._card.addEventListener('click', (e) => this._onClick(e));
    this._window.addEventListener('click', (e) => this._onWindowClick(e));
    this._window.addEventListener('input', (e) => this._onDateInput(e));
    this._window.addEventListener('change', (e) => this._onDateInput(e));
    this._window.addEventListener('close', () => this._onWindowClose());
    this._window.addEventListener('cancel', (e) => this._onWindowCancel(e));
    this._window.addEventListener('keydown', (e) => this._onWindowKey(e));
    this._window.addEventListener('pointerdown', (e) => {
      this._onDragStart(e);
      this._onSelectStart(e);
      this._onPoint(e, this._details?.pointer);
    });
    this._window.addEventListener('pointermove', (e) => {
      this._onDragMove(e);
      if (!this._onSelectMove(e)) this._onPoint(e, this._details?.pointer);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this._window.addEventListener(type, (e) => {
        this._onDragEnd(e);
        this._onSelectEnd(e);
        this._onPointEnd(e, this._details?.pointer);
      });
    }
    this._window.addEventListener('pointerout', (e) => this._onPointOut(e, this._details?.pointer));
    // The card's pointer: its strips always show the whole day, so its time rounds to 5 minutes.
    this._cardPointer = { region: this._card, box: this._card, coarse: true, point: null, data: null };
    this._pointBoxes = new WeakMap();
    for (const type of ['pointerdown', 'pointermove']) {
      this._card.addEventListener(type, (e) => this._onPoint(e, this._cardPointer));
    }
    for (const type of ['pointerup', 'pointercancel']) {
      this._card.addEventListener(type, (e) => this._onPointEnd(e, this._cardPointer));
    }
    this._card.addEventListener('pointerout', (e) => this._onPointOut(e, this._cardPointer));
    this._episodeWindow.addEventListener('click', (e) => this._onEpisodeClick(e));
    this._episodeWindow.addEventListener('close', () => this._onEpisodeClose());
    this._details = null;
    this._drag = null;
    this._select = null;
    this._detailsToken = 0;
    this._onReady = () => this._fetch();
    this._connected = false;
    this._fetchToken = 0;
    this._key = undefined;
    this._forget();
  }

  // Home Assistant's card API

  setConfig(config) {
    validateSheddingConfig(config);
    this._config = { ...config };
    this._entitiesSeen = undefined;
    this._signature = null;
    this._sync();
  }

  set hass(value) {
    this._hass = value;
    this._watchConnection();
    this._sync();
  }

  getCardSize() {
    return 5;
  }

  // A whole section wide: at half a section the strips are too short for the hour labels and the episode times.
  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 12 };
  }

  static getConfigForm() {
    return sheddingConfigForm();
  }

  static getStubConfig(hass) {
    return stubConfig(hass);
  }

  connectedCallback() {
    this._connected = true;
    this._watchConnection();
    // A card shown again catches up when its data is due; otherwise it waits out the rest of the 15 minutes.
    if (this._fetchedDay !== null) {
      const due = this._lastFetch + REFRESH_MS - Date.now();
      if (due <= 0) this._fetch();
      else this._planRefresh(due);
    }
    this._planTick();
    this._update();
  }

  disconnectedCallback() {
    this._connected = false;
    clearTimeout(this._refresh);
    clearTimeout(this._tick);
    this._watchConnection();
    this._closeWindow();
  }

  // Data

  // Drops what the card knows of a geyser's history, and any fetch still running for it.
  _forget() {
    this._fetchToken++;
    this._series = null;
    this._failed = false;
    this._fetchedDay = null;
    this._lastFetch = 0;
    this._open = null;
    if (this._cardPointer) this._cardPointer.point = null;
    clearTimeout(this._refresh);
    this._closeWindow();
  }

  // The geyser's entities, then the first fetch or the live states, then the render. hass.entities is the entity
  // registry without disabled entities, so a disabled one counts as missing.
  _sync() {
    if (!this._config || !this._hass) return;
    const hass = this._hass;
    if (hass.entities !== this._entitiesSeen) {
      this._entitiesSeen = hass.entities;
      const deviceId = this._config.device_id;
      this._ids = deviceId ? deviceEntities(hass.entities || {}, deviceId) : {};
      this._historyIds = Object.fromEntries(HISTORY_KEYS.map((key) => [key, this._ids[key] || null]));
      // The dashboard always shows the bottom sensor. Only History needs both series for instant switching.
      this._overviewIds = { ...this._historyIds, top: null };
      const key = JSON.stringify([deviceId, this._historyIds]);
      if (key !== this._key) {
        this._key = key;
        this._forget();
      }
    }
    // The history window's history follows the live states too, while its range includes today.
    const details = this._details;
    if (details?.series && details.live) {
      const series = withLive(details.series, this._historyIds, hass.states);
      if (series !== details.series) {
        details.series = series;
        details.version++;
      }
    }
    if (this._usable() && this._fetchedDay === null) this._fetch();
    else if (this._series) {
      const series = withLive(this._series, this._overviewIds, hass.states);
      if (series !== this._series) {
        this._series = series;
        this._version = (this._version || 0) + 1;
      }
    }
    this._update();
  }

  // The load shedding flag and at least one flame sensor; the failed-ignition count, the elements, the target, vacation,
  // the timer and the temperature sensors are optional (a missing one leaves its layer of the strips empty).
  _usable() {
    const ids = this._historyIds;
    return Boolean(ids?.load_shedding && (ids.burner_left || ids.burner_right));
  }

  // The history has no attributes, so read each temperature unit from the entity's current state.
  _timeline(series, now, key = 'bottom') {
    const unit = (key) => this._hass.states?.[this._historyIds[key]]?.attributes?.unit_of_measurement;
    return timeline(series, now, unit('target'), { key, bottomUnit: unit('bottom'), topUnit: unit('top') });
  }

  _fetch() {
    const hass = this._hass;
    if (!hass || !this._usable()) return;
    const token = ++this._fetchToken;
    const ids = this._overviewIds;
    const now = Date.now();
    const days = dayWindows(now, displayZone(hass));
    this._fetchedDay = days[0].start;
    this._lastFetch = now;
    this._planRefresh();
    let request;
    try {
      request = Promise.resolve(hass.callWS(historyRequest(Object.values(ids).filter(Boolean), days, now)));
    } catch (error) {
      request = Promise.reject(error);
    }
    request.then(
      (response) => {
        // A reply for another geyser, or overtaken by a newer fetch, is dropped.
        if (token !== this._fetchToken) return;
        this._series = withLive(toSeries(response, ids), ids, this._hass.states);
        this._version = (this._version || 0) + 1;
        this._failed = false;
        this._cardPointer.point = null;
        this._update();
      },
      () => {
        if (token !== this._fetchToken) return;
        // A failed refresh keeps the history the card already has, still kept up to date by the live states.
        this._failed = !this._series;
        this._cardPointer.point = null;
        this._update();
      },
    );
  }

  // Timers and the connection's `ready` event only while the card is on screen.
  _planRefresh(delay = REFRESH_MS) {
    clearTimeout(this._refresh);
    if (this._connected) this._refresh = setTimeout(() => this._fetch(), delay);
  }

  _planTick() {
    clearTimeout(this._tick);
    if (!this._connected) return;
    this._tick = setTimeout(
      () => {
        this._update();
        this._planTick();
      },
      MINUTE_MS - (Date.now() % MINUTE_MS),
    );
  }

  _watchConnection() {
    const connection = this._connected ? this._hass?.connection : null;
    if (connection === this._connection) return;
    this._connection?.removeEventListener?.('ready', this._onReady);
    this._connection = connection;
    connection?.addEventListener?.('ready', this._onReady);
  }

  // Rendering

  _state() {
    if (!this._config.device_id) return 'select';
    if (!this._usable()) return 'missing';
    if (this._series) return 'ready';
    return this._failed ? 'error' : 'loading';
  }

  _name() {
    const device = this._hass.devices?.[this._config.device_id];
    return (
      this._config.name ||
      device?.name_by_user ||
      device?.name ||
      this._ids?.top
        ?.replace(/^sensor\./, '')
        .replace(/_temperature_top$/, '')
        .replaceAll('_', ' ') ||
      'Geyser'
    );
  }

  _update() {
    if (!this._config || !this._hass) return;
    const hass = this._hass;
    const config = this._config;
    // On auto the card takes its page, surface, line and text colours from the Home Assistant theme (the stylesheet).
    const auto = config.theme !== 'light' && config.theme !== 'dark';
    this.toggleAttribute('dark', config.theme === 'dark' || (auto && Boolean(hass.themes?.darkMode)));
    this.toggleAttribute('auto', auto);

    const now = Date.now();
    const state = this._state();
    const shedding = hass.states?.[this._ids?.load_shedding]?.state === 'on';
    const name = this._name();
    const zone = displayZone(hass);
    this._renderWindow({ now, name, zone });
    // Hass updates come many times a second; work the view out again only when something it shows can have changed.
    const signature = JSON.stringify([
      state,
      this._version,
      Math.floor(now / MINUTE_MS),
      this._open,
      shedding,
      name,
      hass.locale,
      zone,
    ]);
    if (signature === this._signature) return;
    this._signature = signature;

    let model = { name, shedding, message: MESSAGES[state] };
    const pointer = this._cardPointer;
    pointer.data = null;
    if (state === 'ready') {
      const days = dayWindows(now, zone);
      // A new day (or a new time zone) needs the history of a different window.
      if (days[0].start !== this._fetchedDay) this._fetch();
      const episodes = findEpisodes(this._series, now);
      const plan = this._timeline(this._series, now);
      const view = overviewView({ episodes, timeline: plan, days, now, hass });
      if (!view.rows.some((row) => row.key === this._open)) this._open = null;
      model = { ...model, message: null, rows: view.rows, total: view.total, open: this._open, days: DAYS_SHOWN };
      pointer.data = { episodes, timeline: plan, days, now, zoom: WHOLE_DAY };
    }

    const body = String(sheddingCard(model));
    if (body !== this._body) {
      this._body = body;
      // Replacing the HTML loses focus; put it back on the same day's button.
      const active = this.shadowRoot.activeElement;
      const focused = active && this._card.contains?.(active) ? active.dataset?.day : null;
      this._card.innerHTML = String(html`<div class="card">${raw(body)}</div>`);
      if (focused) this._card.querySelector(`[data-day="${focused}"]`)?.focus({ preventScroll: true });
    }
    this._paintPointer(pointer);
  }

  // Actions

  // One day open at a time; tapping the open day closes it. History opens the history window.
  _onClick(e) {
    if (e.target.closest?.('[data-action="history"]')) return this._openWindow();
    const button = e.target.closest?.('[data-day]');
    if (!button) return;
    const key = button.dataset.day;
    this._open = this._open === key ? null : key;
    this._update();
  }

  // The history window

  // Opens on the last 7 days and the whole day. `range` is what it shows; `series` its history, null until the first
  // reply; `draft` the custom panel's dates while it is open; `episode` the key of the episode whose window is open;
  // `zoom` the zoom window ({ from, to } in minutes after midnight); `menuOpen` whether the Show menu is open.
  _openWindow() {
    if (!this._hass || !this._usable()) return;
    const range = presetRange('week', Date.now(), displayZone(this._hass));
    this._details = {
      range,
      series: null,
      failed: false,
      version: 0,
      showAll: false,
      draft: null,
      episode: null,
      zoom: { ...WHOLE_DAY },
      temperature: 'bottom',
      menuOpen: false,
      pointer: { region: this._content, box: this._window, coarse: false, point: null, data: null, select: null },
    };
    this._controlsHtml = this._contentHtml = this._episodeHtml = null;
    this._windowSignature = null;
    this._fetchWindow();
    this._renderWindow();
    if (!this._window.open) this._window.showModal();
  }

  // Shows another range: a new fetch, with the loading state until its reply. The zoom window stays.
  _showRange(range) {
    const details = this._details;
    if (!details) return;
    const same = ['preset', 'from', 'to'].every((key) => range[key] === details.range[key]);
    details.draft = null;
    if (!same) {
      Object.assign(details, { range, series: null, failed: false, showAll: false });
      details.pointer.point = null;
      details.version++;
      this._fetchWindow();
    }
    this._renderWindow();
  }

  _fetchWindow() {
    const details = this._details;
    const hass = this._hass;
    if (!details || !hass) return;
    const token = ++this._detailsToken;
    const ids = this._historyIds;
    const now = Date.now();
    const zone = displayZone(hass);
    details.windows = rangeWindows(details.range, zone);
    details.live = atToday(details.range, now, zone);
    clearTimeout(this._detailsRefresh);
    this._detailsRefresh = setTimeout(() => this._fetchWindow(), REFRESH_MS);
    let request;
    let message;
    try {
      message = detailsRequest(Object.values(ids).filter(Boolean), details.windows, now);
      request = Promise.resolve(hass.callWS(message));
    } catch (error) {
      request = Promise.reject(error);
    }
    request.then(
      (response) => {
        // A reply for an earlier range, or for a window since closed, is dropped.
        if (token !== this._detailsToken || this._details !== details) return;
        let series = toSeries(response, ids);
        if (details.live) series = withLive(series, ids, this._hass.states);
        details.series = series;
        details.since = historyStart(series, Date.parse(message.start_time));
        details.failed = false;
        details.pointer.point = null;
        details.version++;
        this._renderWindow();
      },
      () => {
        if (token !== this._detailsToken || this._details !== details) return;
        // A failed refresh keeps the history the window already has.
        details.failed = !details.series;
        details.pointer.point = null;
        details.version++;
        this._renderWindow();
      },
    );
  }

  // Renders the window's two parts and the episode window, each written only when its markup changed.
  _renderWindow(context) {
    const details = this._details;
    if (!details || !this._hass) return;
    const hass = this._hass;
    const now = context?.now ?? Date.now();
    const zone = context?.zone ?? displayZone(hass);
    const name = context?.name ?? this._name();
    // A new day: a range that ended today moves on with it (a custom one keeps its dates), with a new fetch.
    if (details.live && !atToday(details.range, now, zone)) {
      const { preset } = details.range;
      const range = preset === 'custom' ? details.range : presetRange(preset, now, zone);
      Object.assign(details, { range, series: null, failed: false });
      details.pointer.point = null;
      details.version++;
      this._fetchWindow();
    }
    const state = details.series ? 'ready' : details.failed ? 'error' : 'loading';
    const signature = JSON.stringify([
      details.version,
      details.range,
      Math.floor(now / MINUTE_MS),
      state,
      details.showAll,
      details.draft !== null,
      details.episode,
      details.zoom,
      details.temperature,
      details.menuOpen,
      name,
      hass.locale,
      zone,
    ]);
    if (signature === this._windowSignature) return;
    this._windowSignature = signature;

    const episodes = details.series ? findEpisodes(details.series, now) : [];
    const plan = details.series ? this._timeline(details.series, now, details.temperature) : undefined;
    const view = detailsView({
      episodes,
      timeline: plan,
      range: details.range,
      windows: details.windows,
      now,
      hass,
      historyStart: details.since ?? null,
      zoom: details.zoom,
    });
    this._write('_controls', '_controlsHtml', detailsControls({ name, view, draft: details.draft }));
    this._write(
      '_content',
      '_contentHtml',
      detailsContent({
        state,
        view,
        showAll: details.showAll,
        menuOpen: details.menuOpen,
        temperature: details.temperature,
      }),
    );
    details.pointer.data = details.series
      ? { episodes, timeline: plan, days: details.windows, now, zoom: details.zoom }
      : null;
    this._paintPointer(details.pointer);

    if (details.episode === null) return;
    const episode = episodes.find((e) => String(e.start) === details.episode);
    if (!episode) {
      this._episodeWindow.close();
      return;
    }
    const content = String(episodeWindow(episodeDetails(episode, { hass, name, timeline: plan, now })));
    if (content !== this._episodeHtml) {
      this._episodeHtml = content;
      this._episodeWindow.innerHTML = content;
    }
  }

  // Whether the history window shows its narrow layout (as the stylesheet's container query on .frame decides).
  _narrow() {
    const width = this._frame?.clientWidth;
    return Number.isFinite(width) && width > 0 && width < NARROW_PX;
  }

  // Writes one part of the window when its markup changed, keeping keyboard focus on the same control (the zoom bar
  // through a drag, too) and the day list where it was scrolled to. When the focused control is gone or disabled, focus
  // moves to its neighbour: the previous arrow for a disabled next one, the first newly shown episode for "Show all",
  // the Custom preset for the closed panel's buttons, the zoom bar for the zoom chip, and the Show control for a gone
  // option of its menu.
  _write(element, cache, markup) {
    const text = String(markup);
    if (text === this[cache]) return;
    this[cache] = text;
    const region = this[element];
    const active = this.shadowRoot.activeElement;
    const key = active && region.contains?.(active) ? active.dataset?.key : null;
    const scrolled = region.querySelector?.('.day-list')?.scrollTop;
    region.innerHTML = text;
    if (scrolled) {
      const list = region.querySelector('.day-list');
      if (list) list.scrollTop = scrolled;
    }
    if (!key) return;
    let target = region.querySelector(`[data-key="${key}"]`);
    if (!target || target.disabled) {
      const next = {
        'shift-next': 'shift-prev',
        'custom-show': 'preset-custom',
        'custom-cancel': 'preset-custom',
        'clear-zoom': 'zoom-bar',
      };
      if (key === 'show-all') {
        target = region.querySelectorAll?.('[data-episode]')?.[this._narrow() ? EPISODES_SHOWN_NARROW : EPISODES_SHOWN];
      } else {
        const neighbour = key.startsWith('option-') ? 'menu' : next[key];
        target = neighbour && region.querySelector(`[data-key="${neighbour}"]`);
      }
    }
    target?.focus?.({ preventScroll: true });
  }

  _onWindowClick(e) {
    const details = this._details;
    if (!details) return;
    const hit = (selector) => e.target.closest?.(selector);
    const now = Date.now();
    const zone = displayZone(this._hass);
    if (hit('[data-menu]')) return this._toggleMenu();
    const temperature = hit('[data-temperature]')?.dataset.temperature;
    if (['top', 'bottom', 'none'].includes(temperature)) {
      details.temperature = temperature;
      details.menuOpen = false;
      details.pointer.point = null;
      return this._renderWindow();
    }
    const option = hit('[data-option]');
    if (option) return this._pickWindow({ from: Number(option.dataset.from), to: Number(option.dataset.to) });
    // A click anywhere outside the Show control closes its menu, and then does what it does.
    if (details.menuOpen && !hit('[data-select]')) {
      details.menuOpen = false;
      this._renderWindow();
    }
    if (hit('[data-close]')) return this._window.close();
    const preset = hit('[data-preset]');
    if (preset) {
      const key = preset.dataset.preset;
      if (key !== 'custom') return this._showRange(presetRange(key, now, zone));
      details.draft = details.draft ? null : { from: details.range.from, to: details.range.to };
      return this._renderWindow();
    }
    const shift = hit('[data-shift]');
    if (shift) {
      if (shift.disabled) return;
      return this._showRange(shiftRange(details.range, Number(shift.dataset.shift), now, zone));
    }
    const custom = hit('[data-custom]');
    if (custom) {
      if (custom.dataset.custom === 'show' && details.draft) {
        return this._showRange(customRange(details.draft.from, details.draft.to, now, zone));
      }
      details.draft = null;
      return this._renderWindow();
    }
    if (hit('[data-show-all]')) {
      details.showAll = true;
      return this._renderWindow();
    }
    if (hit('[data-clear-zoom]')) return this._setZoom({ ...WHOLE_DAY });
    const row = hit('[data-episode]');
    if (row) this._openEpisode(row.dataset.episode);
  }

  // The custom panel's dates, kept as typed so a re-render never loses them.
  _onDateInput(e) {
    const { name, value } = e.target || {};
    if (this._details?.draft && (name === 'from' || name === 'to')) this._details.draft[name] = value;
  }

  // Closing drops the window's data and any fetch still running; focus goes back to the History button.
  _onWindowClose() {
    // The close event comes a moment later; a window opened again meanwhile keeps its data.
    if (this._window.open) return;
    this._dropWindow();
    this._card.querySelector('[data-action="history"]')?.focus?.({ preventScroll: true });
  }

  // Escape closes an open Show menu, not the window.
  _onWindowCancel(e) {
    if (!this._details?.menuOpen) return;
    e.preventDefault();
    this._closeMenu();
  }

  _dropWindow() {
    this._details = null;
    this._drag = null;
    this._select = null;
    this._detailsToken++;
    clearTimeout(this._detailsRefresh);
    this._controlsHtml = this._contentHtml = this._episodeHtml = null;
    this._controls.innerHTML = '';
    this._content.innerHTML = '';
  }

  _closeWindow() {
    if (this._episodeWindow.open) this._episodeWindow.close();
    if (this._window.open) this._window.close();
    else if (this._details) this._dropWindow();
  }

  // The keys of the Show menu (Escape closes it, the arrows move through its options) and of the zoom bar (zoomKey). A
  // key they leave alone keeps its usual meaning, so Escape closes the window.
  _onWindowKey(e) {
    const details = this._details;
    if (!details) return;
    if (e.key === 'Escape' && this._select?.selection) {
      e.preventDefault();
      return this._cancelSelect();
    }
    if (details.menuOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        return this._closeMenu();
      }
      const option = e.target?.closest?.('[data-option]');
      if (option && MENU_KEYS.includes(e.key)) {
        e.preventDefault();
        const options = [...(this._content.querySelectorAll?.('[data-option]') || [])];
        const at = options.findIndex((o) => o.dataset?.option === option.dataset.option);
        const index = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[e.key];
        options[Math.min(Math.max(index, 0), options.length - 1)]?.focus?.();
        return;
      }
    }
    if (!e.target?.closest?.('[data-zoom-bar]')) return;
    const zoom = zoomKey(details.zoom, e.key, e.shiftKey);
    if (zoom === undefined) return;
    e.preventDefault();
    this._setZoom(zoom);
  }

  // The Show menu

  // Opening it puts focus on the chosen option, as a listbox does.
  _toggleMenu() {
    const details = this._details;
    details.menuOpen = !details.menuOpen;
    this._renderWindow();
    if (details.menuOpen) this._content.querySelector('[data-option][aria-selected="true"]')?.focus?.();
  }

  // Closes it, with focus back on the Show control.
  _closeMenu() {
    this._details.menuOpen = false;
    this._renderWindow();
    this._content.querySelector('[data-key="menu"]')?.focus?.({ preventScroll: true });
  }

  _pickWindow(zoom) {
    this._details.zoom = Number.isFinite(zoom.from) && Number.isFinite(zoom.to) ? zoom : { ...WHOLE_DAY };
    this._details.pointer.point = null;
    this._closeMenu();
  }

  // The zoom window

  // Shows the window with another zoom window, when it changed.
  _setZoom(zoom) {
    const details = this._details;
    if (!details || sameZoom(zoom, details.zoom)) return;
    details.zoom = { from: zoom.from, to: zoom.to };
    details.pointer.point = null;
    this._renderWindow();
  }

  // A drag on the zoom bar. Each change of the zoom writes the content again, the bar with it, so the window itself
  // (which stays) captures the pointer, and each move measures the bar as it is then. Focus goes to the bar, and the
  // writes keep it there. Nothing changes on the press itself: a new window shows once it is 30 minutes long.
  _onDragStart(e) {
    const bar = e.target?.closest?.('[data-zoom-bar]');
    if (!bar || !this._details || e.button > 0) return;
    e.preventDefault();
    bar.focus?.({ preventScroll: true });
    const box = bar.getBoundingClientRect();
    if (!(box.width > 0)) return;
    this._drag = { state: zoomDrag(this._details.zoom, e.clientX - box.left, box.width), pointer: e.pointerId };
    try {
      this._window.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone: the drag ends with its pointerup, if any.
    }
  }

  _onDragMove(e) {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointer) return;
    const bar = this._content.querySelector('[data-zoom-bar]');
    if (!bar) return;
    const box = bar.getBoundingClientRect();
    if (!(box.width > 0)) return;
    const zoom = zoomDragTo(drag.state, e.clientX - box.left, box.width);
    if (zoom) this._setZoom(zoom);
  }

  // A drag ends on release, or when the pointer is lost.
  _onDragEnd(e) {
    if (!this._drag || e.pointerId !== this._drag.pointer) return;
    if (this._window.hasPointerCapture?.(e.pointerId)) this._window.releasePointerCapture(e.pointerId);
    this._drag = null;
  }

  // Selecting on the strips

  // A mouse or pen press on a strip may start a selection: nothing changes until it has moved SELECT_PX, so a press
  // that stays put is still a hover. A finger keeps pressing and sliding for the pointer (and the zoom bar to zoom).
  // Every strip has the same left and width, so the pressed one's, taken now, serve the whole drag.
  _onSelectStart(e) {
    const details = this._details;
    if (!details?.pointer.data || e.button > 0 || e.pointerType === 'touch') return;
    const strip = e.target?.closest?.('[data-strip]');
    const box = strip?.getBoundingClientRect?.();
    if (!(box?.width > 0)) return;
    e.preventDefault();
    const x = e.clientX - box.left;
    this._select = {
      pointer: e.pointerId,
      day: strip.dataset.strip,
      box: { left: box.left, width: box.width },
      x,
      anchor: stripMinute(x, box.width, details.zoom),
      selection: null,
    };
  }

  // Past SELECT_PX the drag selects: the window captures the pointer and the selection replaces the pointer on the
  // strips (selectLayer), drawn again only when the snapped window changes. True while the move belongs to a selection.
  _onSelectMove(e) {
    const select = this._select;
    const details = this._details;
    if (!select || !details || e.pointerId !== select.pointer) return false;
    const x = e.clientX - select.box.left;
    if (!select.selection && Math.abs(x - select.x) < SELECT_PX) return false;
    if (!select.selection) {
      try {
        this._window.setPointerCapture(e.pointerId);
      } catch {
        // A pointer that is already gone: the selection ends with its pointerup, if any.
      }
    }
    const selection = stripSelection(select.anchor, stripMinute(x, select.box.width, details.zoom));
    if (!sameZoom(selection, select.selection ?? {})) {
      select.selection = selection;
      details.pointer.point = null;
      details.pointer.select = { day: select.day, ...selectionView(selection, details.zoom, this._hass) };
      this._paintPointer(details.pointer);
    }
    return true;
  }

  // Release zooms to the selection; a cancelled or lost pointer drops it.
  _onSelectEnd(e) {
    const select = this._select;
    if (!select || e.pointerId !== select.pointer) return;
    this._cancelSelect();
    if (e.type === 'pointerup' && select.selection) this._setZoom(select.selection);
  }

  _cancelSelect() {
    const select = this._select;
    this._select = null;
    if (this._window.hasPointerCapture?.(select.pointer)) this._window.releasePointerCapture(select.pointer);
    const pointer = this._details?.pointer;
    if (pointer?.select) {
      pointer.select = null;
      this._paintPointer(pointer);
    }
  }

  // Pointing at a strip

  // A pointer over a strip points at its day and the time under it (pointerMinute), or at the edge it snaps to there
  // (snapAt), with 3 px of slack in ms; anywhere else in the card or the window it points at nothing (the zoom bar
  // included). Only a new day, minute or edge (or a finger after a mouse) redraws: while snapped, the edge's moment is
  // what counts. A finger's place on the strip is kept for its pop-up.
  _onPoint(e, pointer) {
    if (!pointer?.data) return;
    const strip = e.target?.closest?.('[data-strip]');
    if (!strip) return this._pointAt(pointer, null);
    const box = strip.getBoundingClientRect?.();
    if (!(box?.width > 0)) return;
    const { zoom, days } = pointer.data;
    const key = strip.dataset.strip;
    const x = e.clientX - box.left;
    const day = days.find((d) => String(d.start) === key);
    const snap = day ? snapAt(this._snapPoints(pointer, day), x, box.width, dayPart(day, zoom)) : null;
    const minute = pointerMinute(x, box.width, zoom, pointer.coarse);
    const current = pointer.point;
    const finger = e.pointerType === 'touch';
    if (
      current?.day === key &&
      Boolean(current.touch) === finger &&
      (snap ? current.snap?.time === snap.time : !current.snap && current.minute === minute)
    ) {
      return;
    }
    const slack = day ? pointSlack(day, box.width, zoom) : 0;
    const touch = finger ? { x, y: e.clientY - box.top } : null;
    this._pointAt(pointer, { day: key, minute, snap, flip: current?.flip ?? false, slack, touch });
  }

  // The pointed day's snap points, worked out again only for new data or another day.
  _snapPoints(pointer, day) {
    const kept = pointer.snaps;
    if (kept?.data === pointer.data && kept.day === day.start) return kept.points;
    const points = snapPoints({ day, ...pointer.data, hass: this._hass });
    pointer.snaps = { data: pointer.data, day: day.start, points };
    return points;
  }

  // A finger lifting (or a cancelled pointer, as when a swipe scrolls) takes the pointer away; a mouse keeps it.
  _onPointEnd(e, pointer) {
    if (pointer && (e.type === 'pointercancel' || e.pointerType === 'touch')) this._pointAt(pointer, null);
  }

  // A mouse leaving the strip takes it away; a finger keeps it until it lifts.
  _onPointOut(e, pointer) {
    if (!pointer || e.pointerType === 'touch') return;
    const strip = e.target?.closest?.('[data-strip]');
    if (strip && e.relatedTarget?.closest?.('[data-strip]') !== strip) this._pointAt(pointer, null);
  }

  _pointAt(pointer, point) {
    if (!point && !pointer.point) return;
    pointer.point = point;
    this._paintPointer(pointer);
  }

  // Draws the pointer in the boxes over the strips (each written only when it changed): the line on every strip, the
  // marker and the pop-up on the pointed one. Then, with the layout, the pop-up goes where it is never cut off, inside
  // the scroll box, the card or the window, which clip it: for a mouse above or below the strip (popupBelow) and along
  // it (popupCentre); for a finger above it or beside it, clear of the finger (touchPlacement).
  _paintPointer(pointer) {
    if (!pointer) return;
    if (pointer.select) return this._paintSelection(pointer);
    const view =
      pointer.point && pointer.data ? pointView({ point: pointer.point, ...pointer.data, hass: this._hass }) : null;
    if (!view) pointer.point = null;
    const write = (slot, text) => {
      if (this._pointBoxes.get(slot) === text) return;
      this._pointBoxes.set(slot, text);
      slot.innerHTML = text;
    };
    let hot = null;
    for (const slot of pointer.region.querySelectorAll?.('[data-point]') || []) {
      const pointed = Boolean(view) && slot.dataset.point === view.day;
      if (pointed) hot = slot;
      write(slot, view ? String(pointLayer(view, pointed)) : '');
    }
    const strip = hot?.getBoundingClientRect?.();
    if (!(strip?.width > 0) || !hot.querySelector('.point-popup')) return;
    const scroller = hot.closest('.scrolling .day-list');
    const box = (scroller || pointer.box).getBoundingClientRect();
    const edge = parseFloat(globalThis.getComputedStyle?.(hot).getPropertyValue('--point-edge')) || POINT_EDGE;
    const x = (parseFloat(view.at) / 100) * strip.width;
    if (pointer.point.touch)
      return this._placeForTouch(hot, strip, scroller || pointer.box, x, edge, pointer.point.touch);
    const height = hot.querySelector('.point-popup').offsetHeight;
    const below = popupBelow({ strip, box, height, scrollBox: Boolean(scroller) });
    if (below !== view.flip) {
      pointer.point.flip = below;
      write(hot, String(pointLayer({ ...view, flip: below }, true)));
    }
    const popup = hot.querySelector('.point-popup');
    popup.style.left = `${popupCentre(x, strip.width, popup.offsetWidth, edge)}px`;
  }

  // A selection being dragged, in the same boxes, in place of the pointer.
  _paintSelection(pointer) {
    for (const slot of pointer.region.querySelectorAll?.('[data-point]') || []) {
      const text = String(selectLayer(pointer.select, slot.dataset.point === pointer.select.day));
      if (this._pointBoxes.get(slot) === text) continue;
      this._pointBoxes.set(slot, text);
      slot.innerHTML = text;
    }
  }

  // A finger's pop-up: above the finger, or beside it as wide as there is room (then measured again at that width),
  // inside `frame`'s border, TOUCH_INSET px in. Its place is px from the box over the strip (`hot`, at `strip`), the
  // line `x` px along it and the finger at `touch` (px from the strip's top left).
  _placeForTouch(hot, strip, frame, x, edge, touch) {
    const popup = hot.querySelector('.point-popup');
    const r = frame.getBoundingClientRect();
    const inset = (side) => (frame[side] || 0) + TOUCH_INSET;
    const bounds = {
      left: r.left + inset('clientLeft'),
      top: r.top + inset('clientTop'),
      right: r.right - inset('clientLeft'),
      bottom: r.bottom - inset('clientTop'),
    };
    const at = { x: strip.left + touch.x, y: strip.top + touch.y };
    const place = () =>
      touchPlacement({
        touch: at,
        strip,
        size: { width: popup.offsetWidth, height: popup.offsetHeight },
        bounds,
        line: x,
        edge,
      });
    let spot = place();
    if (spot.side !== 'above') {
      popup.style.maxWidth = `${spot.width}px`;
      spot = place();
    }
    popup.dataset.side = spot.side;
    popup.style.left = `${spot.left - strip.left}px`;
    popup.style.top = `${spot.top - strip.top}px`;
  }

  // The episode window

  _openEpisode(key) {
    this._details.episode = key;
    this._episodeHtml = null;
    this._renderWindow();
    if (this._details?.episode === key && !this._episodeWindow.open) this._episodeWindow.showModal();
  }

  _onEpisodeClick(e) {
    // A click on the dialog itself, outside the sheet, is the backdrop.
    if (e.target === this._episodeWindow || e.target.closest?.('[data-close-episode]')) this._episodeWindow.close();
  }

  _onEpisodeClose() {
    if (this._episodeWindow.open) return;
    const key = this._details?.episode;
    this._episodeHtml = null;
    this._episodeWindow.innerHTML = '';
    if (!this._details) return;
    this._details.episode = null;
    this._windowSignature = null;
    this._content.querySelector(`[data-episode="${key}"]`)?.focus?.({ preventScroll: true });
  }
}

if (!customElements.get(CARD_TYPE)) customElements.define(CARD_TYPE, EzGeyserLoadSheddingCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === CARD_TYPE)) {
  window.customCards.push({
    type: CARD_TYPE,
    name: 'ezGeyser heating history',
    description: 'Heating, schedules, tank temperature and gas load shedding of one geyser over the last 3 days.',
    documentationURL: 'https://github.com/basghar/home-assistant-ezgeyser#heating-history-card',
    preview: true,
  });
}
