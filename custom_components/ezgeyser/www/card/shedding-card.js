// The gas load shedding card (custom:ezgeyser-load-shedding-card): one geyser's load shedding over the last 3 days,
// read from Home Assistant's history. Read-only, with no device requests. ezgeyser-card.js imports it, so the one
// dashboard resource loads both cards.
//
// The history is fetched when the card first has hass and its config, when the device or the day changes, on
// reconnect, and every 15 minutes; between fetches each hass update adds the live states (withLive). It renders again
// once a minute while on screen (the now marker and an ongoing episode's duration), and only when the markup changed.
import { stubConfig } from './config.js';
import { deviceEntities } from './entities.js';
import { html, raw } from './html.js';
import { displayZone } from './schedule.js';
import {
  DAYS_SHOWN,
  HISTORY_KEYS,
  dayWindows,
  findEpisodes,
  historyRequest,
  overviewView,
  toSeries,
  withLive,
} from './shedding-history.js';
import { SHEDDING_STYLE } from './shedding-styles.js';
import { sheddingCard } from './templates/shedding-overview.js';

export const CARD_TYPE = 'ezgeyser-load-shedding-card';
export const REFRESH_MS = 15 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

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

export class EzGeyserLoadSheddingCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = String(html`<style>${raw(SHEDDING_STYLE)}</style><ha-card></ha-card>`);
    this._card = this.shadowRoot.querySelector('ha-card');
    this._card.addEventListener('click', (e) => this._onClick(e));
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
    return 4;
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
    clearTimeout(this._refresh);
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
      const key = JSON.stringify([deviceId, this._historyIds]);
      if (key !== this._key) {
        this._key = key;
        this._forget();
      }
    }
    if (this._usable() && this._fetchedDay === null) this._fetch();
    else if (this._series) {
      const series = withLive(this._series, this._historyIds, hass.states);
      if (series !== this._series) {
        this._series = series;
        this._version = (this._version || 0) + 1;
      }
    }
    this._update();
  }

  // The load shedding flag and at least one flame sensor; the failed-ignition count is optional.
  _usable() {
    const ids = this._historyIds;
    return Boolean(ids?.load_shedding && (ids.burner_left || ids.burner_right));
  }

  _fetch() {
    const hass = this._hass;
    if (!hass || !this._usable()) return;
    const token = ++this._fetchToken;
    const ids = this._historyIds;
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
        this._update();
      },
      () => {
        if (token !== this._fetchToken) return;
        // A failed refresh keeps the history the card already has, still kept up to date by the live states.
        this._failed = !this._series;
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
    const dark = config.theme === 'dark' || (config.theme !== 'light' && Boolean(hass.themes?.darkMode));
    this.toggleAttribute('dark', dark);

    const now = Date.now();
    const state = this._state();
    const shedding = hass.states?.[this._ids?.load_shedding]?.state === 'on';
    const name = this._name();
    const zone = displayZone(hass);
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
    if (state === 'ready') {
      const days = dayWindows(now, zone);
      // A new day (or a new time zone) needs the history of a different window.
      if (days[0].start !== this._fetchedDay) this._fetch();
      const view = overviewView({ episodes: findEpisodes(this._series, now), days, now, hass });
      if (!view.rows.some((row) => row.key === this._open)) this._open = null;
      model = { ...model, message: null, rows: view.rows, total: view.total, open: this._open, days: DAYS_SHOWN };
    }

    const body = String(sheddingCard(model));
    if (body === this._body) return;
    this._body = body;
    // Replacing the HTML loses focus; put it back on the same day's button.
    const active = this.shadowRoot.activeElement;
    const focused = active && this._card.contains?.(active) ? active.dataset?.day : null;
    this._card.innerHTML = String(html`<div class="card">${raw(body)}</div>`);
    if (focused) this._card.querySelector(`[data-day="${focused}"]`)?.focus({ preventScroll: true });
  }

  // Actions

  // One day open at a time; tapping the open day closes it.
  _onClick(e) {
    const button = e.target.closest?.('[data-day]');
    if (!button) return;
    const key = button.dataset.day;
    this._open = this._open === key ? null : key;
    this._update();
  }
}

if (!customElements.get(CARD_TYPE)) customElements.define(CARD_TYPE, EzGeyserLoadSheddingCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === CARD_TYPE)) {
  window.customCards.push({
    type: CARD_TYPE,
    name: 'ezGeyser load shedding',
    description: 'Gas load shedding of one geyser over the last 3 days.',
    documentationURL: 'https://github.com/basghar/home-assistant-ezgeyser#gas-load-shedding-card',
    preview: true,
  });
}
