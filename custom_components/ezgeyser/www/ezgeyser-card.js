// ezGeyser overview card. No dependencies or direct device requests/writes.
//
// This file is the custom element: Home Assistant's card API, finding the geyser's entities, rendering and actions. The rest is
// plain ES modules in card/, which Home Assistant serves next to this file:
//
//   view.js           what the card shows, worked out from the entity states as plain data
//   load-shedding.js  gas load shedding: the countdown to the retry, the few seconds of a retry, and their words
//   templates/        the markup, one file per row (header, temperatures and right column, footer), the details
//                     windows, and the hidden worst-case sample the layout rules measure
//   html.js           the html`` tag the templates use: it escapes every value
//   styles.js         the CSS, one section per row
//   layout-fit.js     the adaptive steps for narrow cards, from measured widths
//   entities.js, config.js, schedule.js, status.js, states.js, tank-colors.js, device-page.js, icons.js
//   shedding-card.js  the second card, gas load shedding over the last 3 days (custom:ezgeyser-load-shedding-card),
//                     with shedding-history.js, shedding-styles.js and templates/shedding-overview.js; imported here
//                     so the one dashboard resource loads it
import './card/shedding-card.js';
import { configForm, stubConfig, validateConfig } from './card/config.js';
import { FIELDS, deviceEntities } from './card/entities.js';
import { html, raw } from './card/html.js';
import { FIT_NONE, fitClasses, fitLayout, measureCard, measureSample } from './card/layout-fit.js';
import { NOT_TRACKED, nextChange, retryMinutes, trackRetry } from './card/load-shedding.js';
import { scheduleView } from './card/schedule.js';
import { STATUS_HOURS, STATUS_KEYS } from './card/status.js';
import { STYLE } from './card/styles.js';
import { cardBody } from './card/templates/card.js';
import { details, sheddingDetails } from './card/templates/details.js';
import { SAMPLE } from './card/templates/sample.js';
import { variationDetails } from './card/templates/variations.js';
import { availability, buildView } from './card/view.js';

export class EzGeyserCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._last = null;
    this._fit = { ...FIT_NONE };
    // What the card saw of gas load shedding (see trackRetry), and whether it showed it at the last render.
    this._shedding = NOT_TRACKED;
    this._shedShown = undefined;
    // The details windows share a native <dialog>, outside ha-card so the per-second re-render leaves it alone. HA's own
    // dialog elements are not a public API for cards. The live region, also outside, says when load shedding starts
    // or ends; the countdown itself is not announced.
    this.shadowRoot.innerHTML = String(html`
      <style>${raw(STYLE)}</style>
      <ha-card></ha-card>
      <div class="sample chips-icons" aria-hidden="true">${SAMPLE}</div>
      <div class="announce" aria-live="polite"></div>
      <dialog class="details" aria-labelledby="details-title"></dialog>`);
    this._card = this.shadowRoot.querySelector('ha-card');
    this._sample = this.shadowRoot.querySelector('.sample');
    this._announce = this.shadowRoot.querySelector('.announce');
    this._dialog = this.shadowRoot.querySelector('dialog');
    // Fonts that load later, such as a theme's, change every width.
    this._remeasure = () => {
      this._sampleSize = null;
      this._fitKey = null;
      this._fitLayout();
    };

    this._card.addEventListener('click', (e) => this._onCardClick(e));
    this._dialog.addEventListener('click', (e) => this._onDialogClick(e));
    this._dialog.addEventListener('close', () =>
      this._card.querySelector(`[data-action="${this._details}"]`)?.focus({ preventScroll: true }),
    );

    // A new width is measured on the next frame, so the class changes never feed back into this observer's own loop.
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(([entry]) => {
        this._width = entry.contentRect.width;
        requestAnimationFrame(() => this._fitLayout());
      }).observe(this._card);
      // Observe the pill itself too: a smaller font can shrink it while the previous action size holds the row open.
      this._badgeResizeObserver = new ResizeObserver(() => requestAnimationFrame(() => this._fitLayout()));
    }
  }

  // Home Assistant's card API

  setConfig(config) {
    validateConfig(config);
    if (this._dialog.open && this._details === 'variations') this._dialog.close();
    this._config = { ...config };
    this._ids = Object.fromEntries(
      Object.keys(FIELDS).map((key) => [key, config.device_id !== undefined ? null : config.entities?.[key] || null]),
    );
    this._last = null;
    this._signature = null;
    this._fitKey = null;
    this._resolveDevice();
    this._render();
  }

  set hass(value) {
    const entitiesChanged = value.entities !== this._hass?.entities;
    this._hass = value;
    if (entitiesChanged) this._resolveDevice();
    this._render();
  }

  getCardSize() {
    return this._variations?.length ? 4 : 3;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 6 };
  }

  static getConfigForm() {
    return configForm();
  }

  static getStubConfig(hass) {
    return stubConfig(hass);
  }

  connectedCallback() {
    this._fitLayout();
    this._planTick();
    // Widths measured with a fallback font are wrong once the web font arrives.
    if (typeof document !== 'undefined') {
      document.fonts?.ready.then(this._remeasure);
      document.fonts?.addEventListener('loadingdone', this._remeasure);
    }
  }

  disconnectedCallback() {
    clearTimeout(this._tick);
    // A card that comes back has not seen what happened meanwhile, so it never shows a retry it missed.
    this._shedding = NOT_TRACKED;
    this._badgeResizeObserver?.disconnect();
    this._headerBadge = null;
    if (typeof document !== 'undefined') document.fonts?.removeEventListener('loadingdone', this._remeasure);
  }

  // Which entities belong to the selected geyser. hass.entities is Home Assistant's entity registry, without disabled
  // entities; the frontend keeps it up to date, so renamed entities follow without a reload.
  _resolveDevice() {
    const entities = this._hass?.entities;
    if (!this._config || !entities) return;
    const config = this._config;
    // Legacy entity configurations use the registry relationship too. Explicit
    // mappings remain available for older dashboards, without guessing a prefix.
    const legacyTop = entities[config.entities?.top || config.entity];
    const deviceId = config.device_id || (legacyTop?.platform === 'ezgeyser' ? legacyTop.device_id : undefined);
    this._deviceId = deviceId;
    const resolved = deviceEntities(entities, deviceId);
    const ids = Object.fromEntries(
      Object.keys(FIELDS).map((key) => [
        key,
        config.device_id !== undefined ? resolved[key] : config.entities?.[key] || resolved[key] || null,
      ]),
    );
    if (JSON.stringify(ids) !== JSON.stringify(this._ids)) {
      this._ids = ids;
      this._signature = null;
      // Never display another selected device's cached readings.
      this._last = null;
      this._shedding = NOT_TRACKED;
      this._shedShown = undefined;
    }
  }

  // Rendering

  _render() {
    if (!this._config || !this._hass) return;
    const hass = this._hass;
    const config = this._config;
    const dark = config.theme === 'dark' || (config.theme !== 'light' && Boolean(hass.themes?.darkMode));
    this.toggleAttribute('dark', dark);
    // A theme can bring its own font; it applies its styles on its own schedule, so measure again on the next frame.
    const theme = JSON.stringify([hass.themes?.theme, hass.selectedTheme]);
    if (this._theme !== undefined && theme !== this._theme && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(this._remeasure);
    }
    this._theme = theme;

    // Gas load shedding follows every update, rendered or not, so the card sees each change of the flag.
    const states = Object.fromEntries(Object.entries(this._ids).map(([key, id]) => [key, hass.states[id]]));
    const now = Date.now();
    const { memory, retrying } = trackRetry(this._shedding, states, now);
    this._shedding = memory;
    this._planTick(retrying, now);

    // Only render again when something the card shows has changed: an entity, or the minute of the countdown.
    const signature = JSON.stringify([
      retrying,
      memory.on && retryMinutes(memory.retry, now),
      dark,
      config.name,
      hass.locale,
      hass.config?.time_zone,
      hass.config?.unit_system,
      this._deviceId,
      hass.devices?.[this._deviceId],
      Object.values(states),
    ]);
    if (signature === this._signature) return;
    this._signature = signature;

    // While the geyser is unreachable, show the last complete readings.
    const status = availability(states, config);
    if (status.complete) this._last = states;
    const shown = status.unreachable && this._last ? this._last : states;

    this._schedule = status.unreachable ? null : scheduleView(states.next_event, hass);
    const view = buildView({
      config,
      hass,
      states,
      shown,
      status,
      deviceId: this._deviceId,
      ids: this._ids,
      last: this._last,
      schedule: this._schedule,
      shedding: { retrying, retry: memory.retry, now },
    });
    this._shed = view.shed;
    this._variations = view.variations;
    if (this._dialog.open) this._showDetails();
    this._announceShedding(view);
    const body = String(cardBody(view));

    // Replacing the HTML loses focus; put it back on the same control.
    const active = this.shadowRoot.activeElement;
    const focused = active && this._card.contains?.(active) ? active.dataset : null;
    const classes = ['card', view.stale && 'stale', fitClasses(this._fit)].filter(Boolean).join(' ');
    this._card.innerHTML = String(html`<div class="${classes}">${raw(body)}</div>`);
    this._layout = body;
    this._fitLayout();
    const selector = focused?.action
      ? `[data-action="${focused.action}"]`
      : focused?.entity
        ? `[data-entity="${focused.entity}"]`
        : null;
    if (selector) this._card.querySelector(selector)?.focus({ preventScroll: true });
  }

  // Renders again when what the card shows changes on its own: the end of a retry, or the countdown's next minute. Only
  // while connected, so a card that is not on screen keeps no timer.
  _planTick(retrying = false, now = Date.now()) {
    clearTimeout(this._tick);
    const delay = this.isConnected ? nextChange(this._shedding, retrying, now) : null;
    if (delay !== null) this._tick = setTimeout(() => this._render(), delay);
  }

  // Screen readers hear the chip's new state when load shedding starts or ends, whatever else the badge names; never on
  // the first render, nor while the values are stale or the heat unknown. Those forget what the card showed, so the
  // first live render after them is a new start, as for a retry (the Android app's rule too).
  _announceShedding(view) {
    if (view.stale || !view.heat.known) {
      this._shedShown = undefined;
      return;
    }
    const shown = Boolean(view.heat.shed);
    if (this._shedShown !== undefined && shown !== this._shedShown) this._announce.textContent = view.heat.activity;
    this._shedShown = shown;
  }

  // Measures the natural widths once per new width or content, with every text at full length, and applies the
  // adaptive classes `fitLayout` picks. Classes only: the content is not rendered again. The observed card width keys
  // the cache, so an unchanged render costs no layout. The sample is measured once, then again after a font or theme
  // change.
  _fitLayout() {
    const card = this._card.querySelector('.card');
    if (!card?.getBoundingClientRect) return;
    this._sizeHeaderActions(card);

    const key = `${this._width} ${this._layout}`;
    if (this._width === 0 || key === this._fitKey) return;
    const width = card.querySelector('.header').getBoundingClientRect().width;
    if (!width) return;
    this._fitKey = key;

    const classes = (more) => ['card', card.classList.contains('stale') && 'stale', more].filter(Boolean).join(' ');
    card.className = classes('measure');
    this._sampleSize ||= measureSample(this._sample);
    this._fit = fitLayout({ width, ...this._sampleSize, ...measureCard(card) });
    card.className = classes(fitClasses(this._fit));
  }

  // The 3..21 paths plus their 2-unit stroke paint 20/24 of the canvas. A 120% SVG fills its square slot, sized to 88%
  // of the measured badge height, so the action doesn't outweigh the badge; 10 px from the badge is also 10 px from the
  // painted edge.
  // Measured before the layout cache: font metrics can change the pill height without changing its text.
  _sizeHeaderActions(card) {
    const badge = card.querySelector('.badge');
    if (this._badgeResizeObserver && badge !== this._headerBadge) {
      if (this._headerBadge) this._badgeResizeObserver.unobserve(this._headerBadge);
      this._headerBadge = badge;
      if (badge) this._badgeResizeObserver.observe(badge);
    }
    const badgeHeight = badge?.getBoundingClientRect().height;
    if (badgeHeight > 0) card.style.setProperty('--header-action-size', `${badgeHeight * 0.88}px`);
  }

  // Actions

  _onCardClick(e) {
    // Native links keep browser keyboard, context-menu and long-press behavior, separate from HA details.
    if (e.target.closest('[data-action="device-page"]')) return;
    if (e.target.closest('[data-action="status-history"]')) return this._openHistory(STATUS_KEYS, STATUS_HOURS);
    if (e.target.closest('[data-action="variations"]')) return this._openDetails('variations');
    if (e.target.closest('[data-action="schedule"]')) return this._openDetails('schedule');
    if (e.target.closest('[data-action="load-shedding"]')) return this._openDetails('load-shedding');
    if (e.target.closest('[data-action="flame-history"]')) return this._openHeatHistory('gas');
    if (e.target.closest('[data-action="electric-history"]')) return this._openHeatHistory('electric');
    const button = e.target.closest('[data-entity]');
    if (button) this._moreInfo(button.dataset.entity);
  }

  _onDialogClick(e) {
    // A click on the dialog itself, outside the sheet, is the backdrop.
    if (e.target === this._dialog || e.target.closest('[data-close]')) return this._dialog.close();
    const probe = e.target.closest('[data-probe]');
    if (probe) {
      this._probe = probe.dataset.probe;
      this._showDetails();
      return;
    }
    const button = e.target.closest('[data-entity]');
    if (button) {
      this._dialog.close();
      this._moreInfo(button.dataset.entity);
    }
  }

  _openDetails(kind = 'schedule') {
    this._details = kind;
    this._probe = null;
    if (this._showDetails() && !this._dialog.open) {
      this._dialog.showModal();
      this._dialog.scrollTop = 0;
    }
  }

  _showDetails() {
    let sheet;
    if (this._details === 'schedule' && this._schedule) {
      sheet = details(this._schedule, this._config.show_heat_source !== false);
    } else if (this._details === 'load-shedding' && this._shed) {
      sheet = sheddingDetails(this._shed);
    } else if (this._details === 'variations' && this._variations?.length) {
      // Start on the largest swing, then keep the user's selection across live updates.
      const probes = this._variations;
      const selected =
        probes.find((p) => p.key === this._probe) || probes.reduce((a, b) => (a.magnitude >= b.magnitude ? a : b));
      this._probe = selected.key;
      sheet = variationDetails(probes, selected, this._hass);
    }
    if (!sheet) {
      if (this._dialog.open) this._dialog.close();
      return false;
    }
    const content = String(sheet);
    if (content !== this._detailsHtml || !this._dialog.open) {
      this._detailsHtml = content;
      if (this._details === 'variations' && this._dialog.open) this._refreshVariations(content);
      else this._dialog.innerHTML = content;
    }
    return true;
  }

  // An incident can change rank as it develops. Keep expanded rows and focus with the incident.
  _refreshVariations(content) {
    const dialog = this._dialog;
    const active = this.shadowRoot.activeElement;
    const expanded = new Set(Array.from(dialog.querySelectorAll('details[open]'), (row) => row.dataset.incident));
    const scroll = dialog.scrollTop;
    dialog.innerHTML = content;
    let target;
    for (const row of dialog.querySelectorAll('details')) {
      row.open = expanded.has(row.dataset.incident);
      if (row.dataset.incident === active?.closest('details')?.dataset.incident) target = row.querySelector('summary');
    }
    if (active?.dataset.probe) target = dialog.querySelector('[aria-pressed="true"]');
    if (active?.dataset.entity) target = dialog.querySelector('[data-entity]');
    if (active?.hasAttribute('data-close'))
      target = dialog.querySelector(active.classList.contains('icon-button') ? 'header button' : 'footer [data-close]');
    (target || dialog.querySelector('.sheet'))?.focus({ preventScroll: true });
    dialog.scrollTop = scroll;
  }

  // Opens the History page for the last six hours of the flame sensors or the electric elements.
  _openHeatHistory(kind) {
    const keys =
      kind === 'gas'
        ? ['burner_left', 'burner_right']
        : this._config?.element_count === 1
          ? ['element_1']
          : ['element_1', 'element_2'];
    this._openHistory(keys, 6);
  }

  // Opens Home Assistant's History page for the entities behind `keys`, over the last `hours`.
  _openHistory(keys, hours) {
    // Use registry-resolved IDs so renamed entities still open the selected geyser's history.
    const ids = keys.map((key) => this._ids?.[key]).filter((entity) => entity && this._hass?.states[entity]);
    if (!ids.length) return;
    const end = new Date();
    const start = new Date(end.getTime() - hours * 60 * 60 * 1000);
    const query = new URLSearchParams({
      entity_id: ids.join(','),
      start_date: start.toISOString(),
      end_date: end.toISOString(),
    });
    window.history.pushState(null, '', `/history?${query}`);
    window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }));
  }

  _moreInfo(key = this._config?.main || 'top') {
    const id = this._ids?.[key];
    if (!id || !this._hass?.states[id]) return;
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: id }, bubbles: true, composed: true }));
  }
}

if (!customElements.get('ezgeyser-card')) customElements.define('ezgeyser-card', EzGeyserCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === 'ezgeyser-card')) {
  window.customCards.push({
    type: 'ezgeyser-card',
    name: 'ezGeyser overview',
    description: 'Read-only tank temperatures, heating and sensor status.',
    documentationURL: 'https://github.com/basghar/home-assistant-ezgeyser#geyser-overview-card',
    preview: true,
  });
}
