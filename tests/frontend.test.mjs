import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS } from '../custom_components/ezgeyser/www/card/entities.js';
import { fitClasses, fitLayout, measureCard } from '../custom_components/ezgeyser/www/card/layout-fit.js';
import { devicePage } from '../custom_components/ezgeyser/www/card/device-page.js';
import { heatIcon } from '../custom_components/ezgeyser/www/card/templates/footer.js';
import { scheduleView } from '../custom_components/ezgeyser/www/card/schedule.js';
import { STYLE } from '../custom_components/ezgeyser/www/card/styles.js';
import { tankColors } from '../custom_components/ezgeyser/www/card/tank-colors.js';
import { wifiIcon } from '../custom_components/ezgeyser/www/card/icons.js';
import {
  NOT_TRACKED,
  RETRY_MS,
  nextChange,
  retryMinutes,
  trackRetry,
} from '../custom_components/ezgeyser/www/card/load-shedding.js';

// The style rules below are checked against the CSS with its layout whitespace and comments removed.
function minify(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/@media \(/g, '@media(')
    .replace(/\s*([{}:;,>])\s*/g, '$1')
    .replace(/\s*\+\s*(?=\.)/g, '+')
    .replace(/;}/g, '}')
    .trim();
}

// The browser globals the card needs, with a shadow root that records what the card writes.
class Element {
  attachShadow() {
    const dialog = (this.dialog = {
      innerHTML: '',
      open: false,
      querySelectorAll() {
        return [];
      },
      querySelector() {},
      on: {},
      addEventListener(type, fn) {
        this.on[type] = fn;
      },
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
        this.on.close?.();
      },
    });
    this.shadowRoot = {
      innerHTML: '',
      addEventListener() {},
      querySelector: (selector) =>
        selector === 'dialog'
          ? dialog
          : selector === '.sample'
            ? {}
            : selector === '.announce'
              ? (this.announce = { textContent: '' })
              : (this.card = {
                  innerHTML: '',
                  addEventListener(type, fn) {
                    this[type] = fn;
                  },
                  querySelector() {},
                }),
    };
  }
  toggleAttribute() {}
  dispatchEvent(event) {
    this.event = event;
  }
}
globalThis.HTMLElement = Element;
globalThis.customElements = { get() {}, define() {} };
globalThis.CustomEvent = class {
  constructor(type, options) {
    this.type = type;
    Object.assign(this, options);
  }
};
globalThis.window = {};
// Imported after the globals it defines itself against.
const { EzGeyserCard } = await import('../custom_components/ezgeyser/www/ezgeyser-card.js');
const API = {
  EzGeyserCard,
  FIELDS,
  tankColors,
  heatIcon,
  scheduleView,
  fitLayout,
  fitClasses,
  wifiIcon: (level) => String(wifiIcon(level)),
  devicePage,
  STYLE: minify(STYLE),
};

const SENSORS = [
  'bottom_variation',
  'top_variation',
  'top',
  'bottom',
  'target',
  'source',
  'next_event',
  'timer',
  'wifi',
  'gas_retry',
  'failed_ignitions',
  'shedding_time',
];
// The Kitchen geyser's entity ID for each field, in hass.entities and hass.states.
const KITCHEN = Object.fromEntries(
  Object.entries(FIELDS).map(([key, translationKey]) => [
    key,
    `${SENSORS.includes(key) ? 'sensor' : 'binary_sensor'}.kitchen_${translationKey}`,
  ]),
);
// hass.entities with each entity ID changed by `rename`, keeping its device and translation key.
const renamed = (entities, rename) =>
  Object.fromEntries(
    Object.values(entities).map((e) => [rename(e.entity_id), { ...e, entity_id: rename(e.entity_id) }]),
  );

function setup(config = {}) {
  const navigation = { entries: [], events: [] };
  globalThis.window = {
    history: {
      pushState(...args) {
        navigation.entries.push(args);
      },
    },
    dispatchEvent(event) {
      navigation.events.push(event);
    },
  };
  const card = new EzGeyserCard();
  card.setConfig({ entity: 'sensor.kitchen_temperature_top', name: 'Kitchen', ...config });
  const values = {
    top: '51.8',
    bottom: '47.2',
    target: '65',
    source: 'gas',
    top_ok: 'on',
    bottom_ok: 'on',
    burner_left: 'off',
    burner_right: 'off',
    element_1: 'off',
    element_2: 'off',
    boost: 'off',
    vacation: 'off',
    timer: '45',
    wifi: 'good',
    cloud: 'on',
    clock: 'off',
    load_shedding: 'off',
    gas_retry: 'unknown',
    failed_ignitions: '142',
    shedding_time: '1880',
  };
  const entities = Object.fromEntries(
    Object.entries(FIELDS).map(([key, translationKey]) => [
      KITCHEN[key],
      { entity_id: KITCHEN[key], platform: 'ezgeyser', device_id: 'kitchen-device', translation_key: translationKey },
    ]),
  );
  const states = Object.fromEntries(
    Object.entries(KITCHEN).map(([key, id]) => [
      id,
      {
        state: values[key],
        attributes: { unit_of_measurement: '°C', ...(key === 'source' ? { source_code: 1 } : {}) },
        last_updated: '2026-11-11T00:00:00Z',
      },
    ]),
  );
  let hass = {
    states,
    entities,
    devices: { 'kitchen-device': { configuration_url: 'http://192.168.1.50/' } },
    locale: { language: 'en', time_zone: 'server', time_format: '12' },
    config: { time_zone: 'UTC', unit_system: { temperature: '°C' } },
    themes: { darkMode: false },
  };
  card.hass = hass;
  return {
    card,
    api: API,
    navigation,
    update(changes, attributes) {
      for (const [key, state] of Object.entries(changes))
        states[card._ids[key]] = { ...states[card._ids[key]], state, ...(attributes ? { attributes } : {}) };
      card.hass = { ...hass };
      return card.card.innerHTML;
    },
    html: () => card.card.innerHTML,
  };
}
test('idle, target, gas and electric bars, boost', () => {
  const t = setup();
  assert.match(t.html(), /All OK/);
  assert.match(
    t.html(),
    /<\/div><span class="state-text" aria-hidden="true"><span class="activity ">Idle<\/span><\/span><\/div><button class="mode /,
  );
  const html = t.update({ burner_left: 'on', element_2: 'on', boost: 'on' });
  assert.match(html, /Burner left side on/);
  assert.match(html, /Element 1 off, element 2 on/);
  assert.match(html, /class="activity heating">Heating</);
  assert.match(html, />Boost</);
});
test('all flame and element combinations distinguish heating, lone flame and idle without hiding sensor flags', () => {
  const t = setup();
  for (let bits = 0; bits < 16; bits++) {
    const [left, right, el1, el2] = [1, 2, 4, 8].map((bit) => Boolean(bits & bit));
    const html = t.update(
      Object.fromEntries(
        ['burner_left', 'burner_right', 'element_1', 'element_2'].map((key, i) => [
          key,
          bits & (1 << i) ? 'on' : 'off',
        ]),
      ),
    );
    const heating = (left && right) || el1 || el2;
    const state = heating ? 'Heating' : left || right ? 'Flame detected' : 'Idle';
    // Screen readers hear the full state from the chip; a lone flame shows no word, its half-lit icon says it.
    assert.ok(
      html.includes(`<div class="heat-status${heating ? ' tint-heating' : ''}" role="group" aria-label="${state}">`),
      `flags ${bits}: ${state}`,
    );
    const word = state === 'Flame detected' ? null : state;
    assert.equal(
      html.includes(`<span class="activity ${heating ? 'heating' : ''}">${word}</span>`),
      Boolean(word),
      `flags ${bits}: word ${word}`,
    );
    if (!word) assert.doesNotMatch(html, /state-text|Flame detected</, `flags ${bits}: no word`);
    const burner =
      left && right
        ? 'Burner both sides on'
        : left
          ? 'Burner left side on'
          : right
            ? 'Burner right side on'
            : 'Burner off';
    assert.ok(html.includes(`aria-label="${burner}"`), `flags ${bits}: raw flame indicators`);
    assert.ok(
      html.includes(`aria-label="Element 1 ${el1 ? 'on' : 'off'}, element 2 ${el2 ? 'on' : 'off'}"`),
      `flags ${bits}: raw element indicators`,
    );
  }
});
const EVENT = {
  target_temperature: 60,
  heating_off: false,
  heating_mode: 'gas_only',
  source: 'gas',
  source_code: 1,
  switch_over: false,
  repeat_days: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
};
function tomorrowAtSix() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 6)).toISOString();
}
test('right column: the target, the next event with a +1 badge, then the modes moved from the footer', () => {
  const t = setup();
  const html = t.update({ boost: 'on', vacation: 'on' }) && t.update({ next_event: tomorrowAtSix() }, EVENT);
  assert.match(html, /<span>Target<\/span><span class="value">65°C<\/span>/);
  assert.match(
    html,
    /6:00 AM<\/span><span class="day-badge" aria-hidden="true">\+1<\/span><span class="quiet" aria-hidden="true">→<\/span><span class="value" aria-hidden="true">60°/,
  );
  assert.match(html, /aria-label="Next scheduled event tomorrow at 6:00 AM, target 60 degrees"/);
  assert.match(html, /title="Tomorrow 6:00 AM: 60 °C, Gas only"/);
  assert.ok(html.indexOf('Target') < html.indexOf('6:00 AM'));
  const right = html.slice(html.indexOf('class="right"'), html.indexOf('class="footer"'));
  assert.match(
    right,
    /6:00 AM.*<div class="modes"><button class="chip entity-button" data-entity="boost" aria-label="Boost on. Open boost details" title="Boost on">.*M4 13a8 8.*<span>Boost<\/span><\/button><button class="chip entity-button" data-entity="vacation" aria-label="Vacation on. Open vacation details" title="Vacation on">.*<span>Vacation<\/span>/,
  );
  assert.doesNotMatch(html.slice(html.indexOf('class="footer"')), /chip|Boost|Vacation/);
  assert.doesNotMatch(t.update({ boost: 'off', vacation: 'off' }), /class="modes"/);
  assert.doesNotMatch(html, /Read-only|Sensor fault|Next Scheduled Event/);
});
test('an event that turns heating off says Off, and no event says No schedule', () => {
  const t = setup();
  const html = t.update({ next_event: tomorrowAtSix() }, { ...EVENT, target_temperature: null, heating_off: true });
  assert.match(html, /→<\/span><span class="value" aria-hidden="true">Off</);
  assert.match(html, /6:00 AM, heating off"/);
  assert.doesNotMatch(html, /0°/);
  assert.match(t.update({ next_event: 'unknown' }), /No schedule/);
  assert.doesNotMatch(t.update({ top: 'unavailable' }), /No schedule|6:00 AM/);
  const n = setup();
  delete n.card._hass.states[n.card._ids.next_event];
  n.card._signature = null;
  n.card._render();
  assert.match(n.html(), /<span class="line quiet">.*No schedule/);
});
test('today has no badge; days further ahead count up, in the server or browser zone', () => {
  const { api } = setup();
  const now = new Date('2026-11-11T10:00:00Z');
  const hass = {
    locale: { language: 'en', time_zone: 'server', time_format: '24' },
    config: { time_zone: 'Asia/Karachi', unit_system: { temperature: '°C' } },
  };
  const view = (at, attributes = EVENT) => api.scheduleView({ state: at, attributes }, hass, now);
  assert.equal(view('2026-11-11T16:30:00Z').days, 0);
  assert.equal(view('2026-11-11T16:30:00Z').time, '21:30');
  assert.equal(view('2026-11-11T19:30:00Z').days, 1); // 00:30 the next day in Karachi
  assert.equal(view('2026-11-14T01:00:00Z').days, 3);
  assert.equal(
    view('2026-11-14T01:00:00Z', { ...EVENT, repeat_days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] })
      .repeats,
    'Weekdays',
  );
  assert.equal(view('2026-11-14T01:00:00Z', { ...EVENT, repeat_days: ['sunday', 'wednesday'] }).repeats, 'Wed, Sun');
  assert.equal(view('2026-11-14T01:00:00Z', { ...EVENT, repeat_days: null }).repeats, 'No days');
  assert.equal(view('unknown'), null);
});
test('the event line opens a details window with every setting, and History opens more-info', () => {
  const t = setup();
  t.update(
    { next_event: tomorrowAtSix() },
    { ...EVENT, heating_mode: null, switch_over: true, source: 'unknown', source_code: 7 },
  );
  t.card.card.click({ target: { closest: (selector) => (selector === '[data-action="schedule"]' ? {} : null) } });
  const dialog = t.card.dialog;
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /Tomorrow · .* · 6:00 AM/);
  assert.match(dialog.innerHTML, /<dt>Target<\/dt><dd>60 °C<\/dd>/);
  // A source the integration cannot name is no mode: its code, with no glyph.
  assert.match(
    dialog.innerHTML,
    /<div class="row"><dt>Heating mode<\/dt><dd>Source code 7 \(unverified\)<\/dd><\/div>/,
  );
  assert.doesNotMatch(dialog.innerHTML, /heat-mode|Switch-over|Heat source/);
  assert.match(dialog.innerHTML, /<dt>Repeats<\/dt><dd>Every day<\/dd>/);
  dialog.on.click({
    target: { closest: (selector) => (selector === '[data-entity]' ? { dataset: { entity: 'next_event' } } : null) },
  });
  assert.equal(dialog.open, false);
  assert.equal(t.card.event.detail.entityId, t.card._ids.next_event);
  t.card.card.click({ target: { closest: (selector) => (selector === '[data-action="schedule"]' ? {} : null) } });
  dialog.on.click({ target: dialog });
  assert.equal(dialog.open, false);
  t.card.card.click({ target: { closest: (selector) => (selector === '[data-action="schedule"]' ? {} : null) } });
  assert.equal(dialog.open, true);
  t.update({ top: 'unavailable' });
  assert.equal(dialog.open, false);
});
test('the details window shows the heating mode as its glyph and name, then what it does', () => {
  const t = setup();
  const open = (attributes) => {
    t.update({ next_event: tomorrowAtSix() }, { ...EVENT, ...attributes });
    t.card._openDetails();
    return t.card.dialog.innerHTML.match(/<div class="row mode-row">[^]*?<\/div>/)?.[0];
  };
  // Each glyph part: a source in its hue, unused, or as a backup, or a join.
  const parts = (row) => [...row.matchAll(/<svg class="([^"]*)"/g)].map((m) => m[1].trim());
  // prettier-ignore
  const cases = [
    ['gas_only', 1, false, ['gas', 'electric unused'], 'Gas only', 'Gas only', 'Heats with gas. Nothing heats while gas is out.'],
    ['gas_backup', 1, true, ['gas', 'join', 'electric backup'], 'Gas + backup', 'Gas with electric backup',
      'Heats with gas. Electric takes over while gas fails, if mains is on.'],
    ['electric_only', 2, false, ['gas unused', 'electric'], 'Electric only', 'Electric only',
      'Heats with electric. Nothing heats during a power cut.'],
    ['electric_backup', 2, true, ['electric', 'join', 'gas backup'], 'Electric + backup', 'Electric with gas backup',
      'Heats with electric. Gas takes over during a power cut.'],
    ['hybrid', 3, false, ['gas', 'join', 'electric'], 'Both together', 'Both together, gas and electric',
      'Gas and electric heat together. Either carries on if the other is out.'],
  ];
  for (const [mode, code, switchOver, glyph, name, spoken, about] of cases) {
    const row = open({ heating_mode: mode, source_code: code, switch_over: switchOver });
    assert.ok(row, mode);
    assert.deepEqual(parts(row), glyph, mode);
    assert.ok(
      row.includes(`<dt>Heating mode</dt><dd><span class="heat-mode" role="img" aria-label="${spoken}">`),
      mode,
    );
    assert.ok(row.includes(`<span aria-hidden="true">${name}</span></dd><dd class="hint">${about}</dd>`), mode);
    assert.ok(t.html().includes(`title="Tomorrow 6:00 AM: 60 °C, ${name}"`), mode);
  }
  // The backup arrow and the hybrid plus.
  assert.match(open({ heating_mode: 'gas_backup', switch_over: true }), /M5 12h14M13 18l6-6M13 6l6 6/);
  assert.match(open({ heating_mode: 'hybrid', source_code: 3 }), /M12 6v12M6 12h12/);
  // A schedule that leaves switch-over out reads as the "only" mode, and says the backup stays as it was; hybrid has no
  // backup to keep.
  const unlisted = '<dd class="hint">This entry doesn&#39;t set switch-over, so the backup stays as it was.</dd>';
  assert.ok(open({ heating_mode: 'gas_only', switch_over: null }).includes(unlisted));
  assert.ok(open({ heating_mode: 'electric_only', source_code: 2, switch_over: null }).includes(unlisted));
  assert.ok(!open({ heating_mode: 'hybrid', source_code: 3, switch_over: null }).includes(unlisted));
  // The glyph takes the dashboard's gas and electric hues; a backup is half strength, an unused source mode-off grey.
  assert.match(t.api.STYLE, /\.heat-mode \.gas\{stroke:var\(--gas\)\}/);
  assert.match(t.api.STYLE, /\.heat-mode \.electric\{stroke:var\(--electric\)\}/);
  assert.match(t.api.STYLE, /\.heat-mode \.backup\{opacity:\.5\}/);
  assert.match(t.api.STYLE, /\.heat-mode \.unused\{stroke:var\(--mode-off\)\}/);
  // Without a mode, a source the integration names still reads by name.
  t.update({ next_event: tomorrowAtSix() }, { ...EVENT, heating_mode: undefined });
  t.card._openDetails();
  assert.match(t.card.dialog.innerHTML, /<dt>Heating mode<\/dt><dd>Gas<\/dd>/);
});
test("a running timer's end shows the timer clock, the same time, badge and value, and says Timer ends", () => {
  const t = setup();
  const clock = 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M12 7v5l3 3';
  const calendar = 'M11.795 21H5a2';
  const open = () => {
    t.card.card.click({ target: { closest: (selector) => (selector === '[data-action="schedule"]' ? {} : null) } });
    return t.card.dialog.innerHTML;
  };
  // With no entry started by then that day, the geyser's defaults: heating off on gas, no days.
  const defaults = { ...EVENT, target_temperature: null, heating_off: true, repeat_days: null, timer_end: true };
  let html = t.update({ next_event: tomorrowAtSix() }, defaults);
  const line = html.slice(
    html.indexOf('data-action="schedule"'),
    html.indexOf('</button>', html.indexOf('data-action="schedule"')),
  );
  assert.ok(line.includes(clock) && !line.includes(calendar));
  assert.match(
    line,
    /6:00 AM<\/span><span class="day-badge" aria-hidden="true">\+1<\/span><span class="quiet" aria-hidden="true">→<\/span><span class="value" aria-hidden="true">Off/,
  );
  assert.match(line, /aria-label="Timer ends tomorrow at 6:00 AM, heating off"/);
  assert.match(line, /title="Timer ends tomorrow 6:00 AM: heating off, Gas only"/);
  assert.doesNotMatch(line, /Next scheduled event/);
  let dialog = open();
  assert.match(dialog, /<h2 id="details-title">Timer ends<\/h2>/);
  assert.match(dialog, /Tomorrow · .* · 6:00 AM<\/p><p class="then">No schedule by then, so the geyser sets:<\/p>/);
  assert.match(dialog, /<dt>Target<\/dt><dd>Heating off<\/dd>/);
  assert.match(dialog, /<span aria-hidden="true">Gas only<\/span>/);
  assert.doesNotMatch(dialog, /Repeats|Next scheduled event/);

  // The schedule entry that applies when it ends, with its temperature and days.
  html = t.update({ next_event: tomorrowAtSix() }, { ...EVENT, timer_end: true });
  assert.match(html, /→<\/span><span class="value" aria-hidden="true">60°/);
  assert.match(html, /aria-label="Timer ends tomorrow at 6:00 AM, target 60 degrees"/);
  dialog = open();
  assert.match(dialog, /<p class="then">Then the schedule sets:<\/p>/);
  assert.match(dialog, /<dt>Target<\/dt><dd>60 °C<\/dd>/);
  assert.match(dialog, /<dt>Repeats<\/dt><dd>Every day<\/dd>/);

  // A normal schedule event keeps the calendar, its heading and no extra line.
  html = t.update({ next_event: tomorrowAtSix() }, { ...EVENT, timer_end: false });
  assert.ok(html.includes(calendar) && !html.includes(clock));
  dialog = open();
  assert.match(dialog, /<h2 id="details-title">Next scheduled event<\/h2>/);
  assert.doesNotMatch(dialog, /class="then"|Timer ends/);
});
test('the heat-source rows can be turned off for a single-source geyser', () => {
  const t = setup({ show_heat_source: false });
  assert.match(
    t.update({ next_event: tomorrowAtSix() }, { ...EVENT, heating_off: true, target_temperature: null }),
    /title="Tomorrow 6:00 AM: heating off"/,
  );
  t.card._openDetails();
  assert.doesNotMatch(t.card.dialog.innerHTML, /Heating mode|heat-mode/);
  assert.match(t.card.dialog.innerHTML, /<dd>Heating off<\/dd>/);
  assert.throws(() => setup({ show_heat_source: 'no' }));
  assert.equal(setup().api.EzGeyserCard.getConfigForm().schema.at(-1).name, 'show_heat_source');
});
test('sensor faults stay faults and mask invalid numerical readings', () => {
  const t = setup();
  const html = t.update({ top_ok: 'off', top: 'unknown' });
  assert.match(html, /aria-label="Top sensor fault\. Open status history".*<span>Top sensor<\/span>/);
  assert.doesNotMatch(html, /Status unknown/);
  assert.match(html, /half entity-button fault/);
  assert.match(html, /fault-text">—/);
  assert.match(t.update({ bottom_ok: 'off', bottom: 'unknown' }), /2 issues/);
});
test('offline uses session cache and a fresh page has no invented readings', () => {
  const t = setup();
  const html = t.update(Object.fromEntries(Object.keys(t.card._ids).map((k) => [k, 'unavailable'])));
  assert.match(html, /Unreachable/);
  assert.match(html, /51.8/);
  assert.match(html, /Last known values/);
  assert.doesNotMatch(html, /class="heat /);
  assert.doesNotMatch(html, /Open details/);
  assert.match(html, /class="reading entity-button" data-entity="top" aria-label="Open top temperature details"/);
  const fresh = setup();
  fresh.card._last = null;
  fresh.card._signature = null;
  assert.doesNotMatch(fresh.update({ top: 'unavailable' }), /Last available /);
});
test('the state word is the live state only: Idle, Heating, none for a lone flame, or nothing while unknown', () => {
  const t = setup();
  let html = t.html();
  assert.match(html, /role="group" aria-label="Idle">[^]*<span class="activity ">Idle<\/span>/);
  assert.doesNotMatch(html, /· Gas|Idle ·|class="activity entity-button/);
  html = t.update({ burner_right: 'on' });
  assert.match(html, /<div class="heat-status" role="group" aria-label="Flame detected">/);
  assert.doesNotMatch(html, /class="state-text|class="activity/);
  assert.match(t.update({ burner_left: 'on' }), /<span class="activity heating">Heating<\/span>/);
  html = t.update({ burner_right: 'off', burner_left: 'unknown' });
  assert.doesNotMatch(
    html,
    /class="activity|role="group" aria-label="(Heating|Idle|Flame)|Heating status unknown|Idle/,
  );
  assert.match(html, /Burner status unknown/);
  // The mode pill still shows the configured source.
  assert.match(html, /class="mode entity-button" data-entity="source" aria-label="Mode: gas only/);
});
test('the status chip: outlined while idle, a slight red while heating, outlined icons only while unknown', () => {
  const t = setup();
  // The chip's whole element: from its opening tag to the </div> that balances it.
  const chip = (html) => {
    const start = html.indexOf('<div class="heat-status');
    let depth = 0;
    if (start < 0) return undefined;
    for (const tag of html.slice(start).matchAll(/<\/?div\b/g))
      if ((depth += tag[0] === '<div' ? 1 : -1) === 0) return html.slice(start, start + tag.index + 6);
  };
  const rule = (selector) =>
    t.api.STYLE.match(new RegExp(`(?:^|\\})${selector.replace(/[.]/g, '\\.')}\\{([^}]*)\\}`))?.[1];
  // Idle: the outline, then the icons, a divider and Idle.
  let html = t.html();
  assert.match(
    chip(html),
    /^<div class="heat-status" role="group" aria-label="Idle"><div class="sources">.*data-action="electric-history"[^]*<span class="state-text" aria-hidden="true"><span class="activity ">Idle<\/span><\/span><\/div>$/,
  );
  // A 30 px pill with 9 px sides, so the 22 px heat icons have room above and below.
  assert.match(
    rule('.heat-status'),
    /height:var\(--pill-h\);padding:0 9px;border:1px solid var\(--line-strong\);border-radius:15px/,
  );
  assert.match(t.api.STYLE, /--pill-h:30px/);
  assert.equal(rule('.heat-status .heat-control,.heat-status .heat'), 'width:22px;height:22px');
  assert.doesNotMatch(rule('.heat-status'), /background/);
  assert.match(rule('.state-text'), /padding-left:6px;margin-left:6px;border-left:1px solid var\(--line-strong\)/);
  // Heating, whatever heats: a 16% red, a transparent border of the same width, a 50% divider, and the word alone.
  for (const changes of [
    { burner_left: 'on', burner_right: 'on' },
    { element_1: 'on' },
    { element_2: 'on' },
    { burner_left: 'on', element_1: 'on' },
    { burner_right: 'on', element_2: 'on' },
    { burner_left: 'on', burner_right: 'on', element_1: 'on' },
  ]) {
    const reset = { burner_left: 'off', burner_right: 'off', element_1: 'off', element_2: 'off' };
    html = t.update({ ...reset, ...changes });
    assert.match(
      chip(html),
      /^<div class="heat-status tint-heating" role="group" aria-label="Heating">[^]*<span class="state-text" aria-hidden="true"><span class="activity heating">Heating<\/span><\/span><\/div>$/,
      JSON.stringify(changes),
    );
  }
  assert.equal(
    rule('.tint-heating'),
    'background:color-mix(in srgb,var(--heating-chip) 16%,transparent);border-color:transparent',
  );
  assert.equal(
    rule('.tint-heating .state-text'),
    'border-left-color:color-mix(in srgb,var(--heating-chip) 50%,transparent)',
  );
  assert.match(t.api.STYLE, /--heating-chip:#D32F2F/);
  assert.match(t.api.STYLE, /--heating-chip:#FF6B6B/);
  assert.doesNotMatch(t.api.STYLE, /tint-(gas|electric)/);
  // The tint only recolours the border, so the chip keeps its size; thin borders shrink together on dense screens.
  assert.doesNotMatch(t.api.STYLE, /\.tint-[a-z]+[^{]*\{[^}]*(border(-left)?(-width)?:|border-style|padding|height)/);
  assert.match(t.api.STYLE, /@media\(min-resolution:2dppx\)\{[^{]*\.heat-status,\.state-text\{border-width:\.5px\}/);
  // Unknown: the outline and the two dimmed icons only, with no tint even while a heat source reports on, and no divider
  // or text.
  html = t.update({ burner_left: 'unknown', burner_right: 'off', element_1: 'on', element_2: 'off' });
  assert.match(chip(html), /^<div class="heat-status"><div class="sources">[^]*<\/div><\/div>$/);
  assert.doesNotMatch(chip(html), /state-text|activity|tint-|class="heat (gas|electric) on"|segment lit/);
  assert.match(chip(html), /aria-label="Burner status unknown"[^]*aria-label="Elements status unknown"/);
  assert.match(html, /<\/div><\/div><button class="mode /);
  // A word that does not fit goes whole, with its divider: never shortened.
  assert.equal(rule('.no-state-word .state-text,.no-mode-word .mode-word'), 'display:none');
  assert.doesNotMatch(t.api.STYLE, /truncate-state|timer|\.activity\{[^}]*overflow/);
  // Every sensor button stays reachable in every state; an unreachable card has no chip.
  assert.match(chip(html), /data-action="flame-history"/);
  assert.match(chip(html), /data-action="electric-history"/);
  assert.doesNotMatch(t.update({ top: 'unavailable' }), /heat-status/);
});
test('the mode pill: the word, a divider, then flame and bolt, allowed or not, with the words in its labels', () => {
  const t = setup();
  const pill = (html) => html.match(/<button class="mode [^]*?<\/button>/)?.[0];
  const icons = (html) => [...pill(html).matchAll(/class="(mode-icon(?: allowed)?|mode-arrow) ?"/g)].map((m) => m[1]);
  let html = t.html();
  assert.match(
    pill(html),
    /^<button class="mode entity-button" data-entity="source" aria-label="Mode: gas only. Open heating source details" title="Mode: gas only"><span class="mode-word">Mode<\/span><span class="mode-icons">/,
  );
  assert.deepEqual(icons(html), ['mode-icon allowed', 'mode-icon']);
  assert.ok(pill(html).indexOf('M12 10.941c') < pill(html).indexOf('M13.6 2 5'));
  assert.doesNotMatch(pill(html), /Gas only|Both together|Electric/);
  html = t.update({ source: 'hybrid' });
  assert.match(
    pill(html),
    /aria-label="Mode: both together, gas and electric. Open heating source details" title="Mode: both together, gas and electric"/,
  );
  // The live source is never a mode: hybrid is both icons, with no backup arrow.
  assert.deepEqual(icons(html), ['mode-icon allowed', 'mode-icon allowed']);
  assert.doesNotMatch(pill(html), /M5 12h14M13 18l6-6M13 6l6 6|mode-arrow/);
  html = t.update({ source: 'electric' });
  assert.match(pill(html), /title="Mode: electric only"/);
  assert.deepEqual(icons(html), ['mode-icon', 'mode-icon allowed']);
  // The pill follows the status chip inside the start group.
  html = t.update({ source: 'gas' });
  assert.match(html, />Idle<\/span><\/span><\/div><button class="mode /);
  // Content-sized, as tall as the status chip, in neutral colours: allowed in the text colour, not allowed dimmer than the
  // idle heat icons.
  assert.match(
    t.api.STYLE,
    /\.mode\{display:inline-flex;[^}]*height:var\(--pill-h\);padding:0 9px;[^}]*border-radius:15px/,
  );
  assert.match(t.api.STYLE, /\.mode-icon\{width:14px;height:14px/);
  assert.doesNotMatch(t.api.STYLE.match(/\.mode\{[^}]*\}/)[0], /width/);
  assert.match(t.api.STYLE, /\.mode-icon\.allowed\{stroke:var\(--text\)\}/);
  assert.doesNotMatch(t.api.STYLE, /\.mode[-\w.]*\{[^}]*var\(--(gas|electric)\)/);
  assert.match(t.api.STYLE, /--mode-off:#C4C2CC/);
  assert.match(t.api.STYLE, /--mode-off:#4A4950/);
  // A missing source entity hides it; an unreachable card shows the last available time instead.
  assert.doesNotMatch(t.update({ top: 'unavailable' }), /class="mode /);
  const n = setup();
  delete n.card._hass.states[n.card._ids.source];
  n.card._signature = null;
  n.card._render();
  assert.doesNotMatch(n.html(), /class="mode /);
});
test('an unknown mode reads Mode | Unknown in muted text, with no glyph and no issue', () => {
  const t = setup();
  const pill = (html) => html.match(/<button class="mode [^]*?<\/button>/)?.[0];
  const badge = (html) => html.match(/<button class="badge [^]*?<\/button>/)[0];
  const known = t.html();
  t.card._hass.states[t.card._ids.source].attributes.source_code = 3;
  let html = t.update({ source: 'unknown' });
  assert.equal(
    pill(html),
    '<button class="mode entity-button" data-entity="source" aria-label="Mode unknown (source code 3). Open heating source details" title="Mode unknown (source code 3)"><span class="mode-word">Mode</span><span class="quiet">Unknown</span></button>',
  );
  // Not an issue: the badge is unchanged and nothing turns amber.
  assert.equal(badge(html), badge(known));
  assert.doesNotMatch(html, /\bwarn\b|class="badge warning/);
  // No circled question mark, or any other glyph, anywhere on the card.
  assert.doesNotMatch(html, /mode-question|M8 8a3.5 3/);
  assert.doesNotMatch(t.api.STYLE, /mode-question/);
  // Without a numeric code, the labels say Mode unknown alone; any unrecognised state reads the same.
  t.card._hass.states[t.card._ids.source].attributes = { unit_of_measurement: '°C' };
  html = t.update({ source: 'unknown' });
  assert.match(
    pill(html),
    /aria-label="Mode unknown. Open heating source details" title="Mode unknown"><span class="mode-word">Mode<\/span><span class="quiet">Unknown<\/span><\/button>$/,
  );
  assert.match(
    pill(t.update({ source: 'solar' })),
    /title="Mode unknown"><span class="mode-word">Mode<\/span><span class="quiet">Unknown<\/span>/,
  );
  // The muted colour at the pill's own 11px, with no width reserved for it.
  assert.match(t.api.STYLE, /\.quiet\{color:var\(--tertiary\)\}/);
  for (const rule of t.api.STYLE.match(/[^{}]*\.quiet[^{}]*\{[^}]*\}/g)) assert.doesNotMatch(rule, /width|font-size/);
  // Every footer step keeps Unknown in full: only the Mode word and its divider ever hide.
  t.card._fit = { chipsIcons: true, stacked: true, footerStep: 2 };
  t.card._signature = null;
  t.card._render();
  assert.match(pill(t.html()), /<span class="quiet">Unknown<\/span><\/button>$/);
  const hidden = [...t.api.STYLE.matchAll(/([^{}]+)\{display:none\}/g)].flatMap((m) => m[1].trim().split(','));
  assert.ok(hidden.includes('.no-mode-word .mode-word'));
  assert.ok(
    hidden.every((rule) => !/\.mode(?!-word)|\.quiet/.test(rule)),
    hidden.join(' '),
  );
  // Switching back leaves no reserved space: the known pill is unchanged.
  assert.equal(pill(t.update({ source: 'gas' })), pill(known));
});
test("the footer savings: the chip's word with its divider, then the mode word and divider, the same for every mode", () => {
  // A fake card where the chip's icons end at 100 and its word at 124, a 24 px saving; and the Mode word starts at 200 and
  // the value after it at 236, a 36 px saving.
  const measure = (t, width) => {
    const rects = {
      '.header': { width },
      '.left': { width: 113 },
      '.right': { width: 148 },
      '.footer': { width: 330 },
      '.heat-status .sources': { right: 100 },
      '.state-text': { right: 124 },
      '.mode-word': { left: 200 },
      '.mode-word + span': { left: 236 },
      '.badge': { height: 0 },
    };
    const card = {
      classList: { contains: () => false },
      style: { setProperty() {} },
      className: '',
      getBoundingClientRect: () => ({ width }),
      querySelector: (selector) =>
        rects[selector] && {
          getBoundingClientRect: () => ({ width: 0, left: 0, right: 0, height: 0, ...rects[selector] }),
        },
    };
    t.card._card = { ...t.card._card, querySelector: (selector) => (selector === '.card' ? card : null) };
    t.card._sampleSize = { sampleLeft: 113, sampleRight: 144 };
    t.card._width = width;
    t.card._fitKey = null;
    t.card._fitLayout();
    return t.card._fit.footerStep;
  };
  for (const source of ['gas', 'hybrid', 'unknown']) {
    const t = setup();
    // The Mode word is followed by the value's own element in every mode, which the saving is measured to.
    assert.match(t.update({ source }), /<span class="mode-word">Mode<\/span><span class="(mode-icons|quiet)">/, source);
    assert.equal(measure(t, 330), 0, source);
    assert.equal(measure(t, 306), 1, source);
    assert.equal(measure(t, 305), 2, source);
  }
  // A chip without a word (a lone flame, or an unknown status) saves nothing.
  assert.equal(measureCard({ querySelector: () => undefined }).stateWord, 0);
});
test('the target line is always thermometer, Target, then the value', () => {
  const t = setup();
  let html = t.html();
  assert.match(
    html,
    /aria-label="Target temperature 65 °C. Open target temperature details" title="Target temperature 65 °C"><svg[^>]*><path d="M10 13.5a4 4 0 1 0 4 0v-8.5a2 2 0 0 0-4 0v8.5M10 9h4"\/><\/svg><span>Target<\/span><span class="value">65°C<\/span><\/button>/,
  );
  html = t.update({ target: '0' });
  assert.match(
    html,
    /title="Target temperature not set">.*M10 13.5.*<span>Target<\/span><span class="quiet">not set<\/span><\/button>/,
  );
  html = t.update({ target: 'unknown' });
  assert.match(
    html,
    /title="Target temperature unknown">.*M10 13.5.*<span>Target<\/span><span class="quiet">unknown<\/span><\/button>/,
  );
  assert.doesNotMatch(html, /No target|Target unknown|M12 3v3/);
});
test('Fahrenheit zero target, bottom main, single element and HTML escaping', () => {
  const t = setup({ main: 'bottom', element_count: 1, name: '<img src=x onerror=alert(1)>' });
  t.card._hass.states[t.card._ids.target].attributes.unit_of_measurement = '°F';
  const html = t.update({ target: '32', element_2: 'on' });
  assert.match(html, /<span class="quiet">not set<\/span>/);
  assert.match(html, /Element on/);
  assert.match(html, /M4.3 21H19.7/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /number ">47.2/);
});
test('tank colours follow the spec table, pushed 1 degree apart and kept inside 15-60', () => {
  const { api } = setup();
  const cases = [
    [16.2, 14.6, '#3460BE', '#2850B0'],
    [26.4, 25.7, '#6B8BE3', '#6B8BE3'],
    [35.6, 33.9, '#C490E9', '#AC9CF2'],
    [41.2, 29.5, '#D369C4', '#8697EE'],
    [46.3, 45.4, '#D94791', '#D65AB1'],
    [52.4, 49.0, '#D22C52', '#DA4287'],
    [55.1, 54.3, '#C82237', '#D22C52'],
    [59.6, 57.8, '#B7191C', '#C82237'],
    [62.0, 61.0, '#B7191C', '#C42031'],
    [45.0, 45.0, '#D852A6', '#D852A6'],
    [null, 41.3, null, '#D171CC'],
    [46.3, 47.3, '#D852A6', '#DA4287'],
    [52.4, null, '#D5305C', null],
    [null, null, null, null],
    [-4, -4, '#2850B0', '#2850B0'],
    [90, 90, '#B7191C', '#B7191C'],
  ];
  for (const [top, bottom, a, b] of cases)
    assert.deepEqual([...api.tankColors(top, bottom)], [a, b], `${top} / ${bottom}`);
});
test('tank bar labels each sensor and hatches a missing one', () => {
  const t = setup();
  assert.match(t.update({}), /class="tank" role="group" aria-label="Top 51\.8 °C, bottom 47\.2 °C"/);
  const html = t.update({ top_ok: 'off' });
  assert.match(html, /aria-label="Top sensor not reporting, bottom 47\.2 °C"/);
  assert.match(
    html,
    /<button class="half entity-button fault" data-entity="top" aria-label="Open top temperature details"><\/button>/,
  );
  assert.match(
    t.api.STYLE,
    /\.half\.fault\{background:repeating-linear-gradient\(135deg,#C6C3D1 0 4px,#E4E2EA 4px 8px\)\}/,
  );
});
test('configuration rejects invalid values and more-info uses main entity', () => {
  assert.throws(() => setup({ element_count: 3 }));
  assert.throws(() => setup({ main: 'middle' }));
  assert.throws(() => setup({ entities: { top: '<script>' } }));
  const { card } = setup({ main: 'bottom' });
  card._moreInfo();
  assert.equal(card.event.detail.entityId, card._ids.bottom);
});
test('missing entities are explicit and recovery clears stale state', () => {
  const t = setup();
  delete t.card._hass.states[t.card._ids.target];
  t.card._signature = null;
  t.card._render();
  assert.match(t.html(), /Check entities/);
  const r = setup();
  r.update({ top: 'unavailable' });
  assert.match(r.update({ top: '52.0' }), /All OK/);
  assert.doesNotMatch(r.html(), /class="card stale/);
});

test('picker stores a device ID and the standard form uses an integration-filtered device selector', () => {
  const { api } = setup();
  const config = api.EzGeyserCard.getStubConfig({
    entities: {
      'sensor.random_name': { entity_id: 'sensor.random_name', platform: 'ezgeyser', device_id: 'device-a' },
    },
  });
  assert.equal(config.device_id, 'device-a');
  assert.equal(config.entity, undefined);
  assert.deepEqual(api.EzGeyserCard.getStubConfig({ entities: {} }), { device_id: '' });
  const form = api.EzGeyserCard.getConfigForm();
  assert.equal(form.schema[0].name, 'device_id');
  assert.equal(form.schema[0].selector.device.filter[0].integration, 'ezgeyser');
});
test('device selection resolves arbitrarily renamed entities and isolates other devices/integrations', () => {
  const t = setup({ device_id: 'kitchen-device' });
  // Listed first, so only the filter can leave them out.
  const others = {
    'sensor.wrong': {
      entity_id: 'sensor.wrong',
      platform: 'other',
      device_id: 'kitchen-device',
      translation_key: 'temperature_top',
    },
    'sensor.other': {
      entity_id: 'sensor.other',
      platform: 'ezgeyser',
      device_id: 'other-device',
      translation_key: 'temperature_top',
    },
  };
  const entities = { ...others, ...renamed(t.card._hass.entities, (id) => id.replace('kitchen', 'arbitrary')) };
  t.card.hass = { ...t.card._hass, entities };
  assert.equal(t.card._ids.top, 'sensor.arbitrary_temperature_top');
  assert.equal(t.card._ids.element_2, 'binary_sensor.arbitrary_heating_element_2');
});
test('missing devices never fall back to guessed entity names', () => {
  const t = setup({ device_id: 'kitchen-device' });
  assert.equal(t.card._ids.top, 'sensor.kitchen_temperature_top');
  t.card.setConfig({ device_id: 'nonexistent' });
  assert.equal(t.card._ids.top, null);
  assert.match(t.html(), /Check entities/);
  t.card._moreInfo();
  assert.equal(t.card.event, undefined);
});
test('entity registry updates refresh IDs', () => {
  const t = setup({ device_id: 'kitchen-device' });
  const entities = renamed(t.card._hass.entities, (id) => id.replace('kitchen', 'renamed'));
  t.card.hass = { ...t.card._hass, entities };
  assert.equal(t.card._ids.top, 'sensor.renamed_temperature_top');
});
test('switching devices clears cached readings', () => {
  const t = setup({ device_id: 'kitchen-device' });
  assert.ok(t.card._last);
  t.card.setConfig({ device_id: 'another' });
  assert.equal(t.card._last, null);
  assert.match(t.html(), /Check entities/);
});

test('individual readings open their corresponding entity, including renamed entities', () => {
  const t = setup({ main: 'bottom' });
  for (const key of [
    'top',
    'bottom',
    'target',
    'boost',
    'vacation',
    'next_event',
    'source',
    'wifi',
    'cloud',
    'clock',
  ]) {
    t.card._ids[key] = `${SENSORS.includes(key) ? 'sensor' : 'binary_sensor'}.renamed_${key}`;
    t.card._hass.states[t.card._ids[key]] = { state: 'unknown', attributes: {} };
    t.card.card.click({
      target: { closest: (selector) => (selector === '[data-entity]' ? { dataset: { entity: key } } : null) },
    });
    assert.equal(t.card.event.detail.entityId, t.card._ids[key]);
  }
  t.card.event = undefined;
  t.card.card.click({ target: { closest: () => null } });
  assert.equal(t.card.event, undefined);
});

test('the whole flame opens History with both registry-resolved sensors, including renamed entities', () => {
  const t = setup();
  for (const side of ['burner_left', 'burner_right']) {
    t.card._ids[side] = `binary_sensor.renamed_${side}`;
    t.card._hass.states[t.card._ids[side]] = { state: 'unavailable', attributes: {} };
  }
  t.card.card.click({ target: { closest: (selector) => (selector === '[data-action="flame-history"]' ? {} : null) } });
  const url = new URL(t.navigation.entries.at(-1)[2], 'http://homeassistant.local');
  assert.equal(url.pathname, '/history');
  assert.equal(url.searchParams.get('entity_id'), `${t.card._ids.burner_left},${t.card._ids.burner_right}`);
  assert.equal(t.navigation.events.at(-1).type, 'location-changed');
  assert.equal(t.card.event, undefined);
  assert.equal(t.navigation.entries.length, 1);
  assert.match(t.html(), /aria-label="Open left and right flame sensor history"/);
});

test('flame history opens the remaining sensor and does nothing when both are missing', () => {
  const t = setup();
  delete t.card._hass.states[t.card._ids.burner_right];
  t.card._openHeatHistory('gas');
  const url = new URL(t.navigation.entries[0][2], 'http://homeassistant.local');
  assert.equal(url.searchParams.get('entity_id'), t.card._ids.burner_left);
  delete t.card._hass.states[t.card._ids.burner_left];
  t.card._openHeatHistory('gas');
  assert.equal(t.navigation.entries.length, 1);
});

test('each heat icon and its bars share one history button, with labels matching the element preference', () => {
  const t = setup();
  for (const [action, kind] of [
    ['flame', 'gas'],
    ['electric', 'electric'],
  ]) {
    assert.equal((t.html().match(new RegExp(`data-action="${action}-history"`, 'g')) || []).length, 1);
    assert.match(
      t.html(),
      new RegExp(
        `<button class="entity-button heat-control" data-action="${action}-history"[^]*?<svg class="heat ${kind} [^]*?class="glyph"[^]*?class="segment [^]*?class="segment [^]*?</svg></button>`,
      ),
    );
  }
  assert.doesNotMatch(t.html(), /data-entity="(burner_(left|right)|element_[12])"/);
  assert.match(t.html(), /aria-label="Open both electric elements history"/);
  assert.match(setup({ element_count: 1 }).html(), /aria-label="Open electric element history"/);
});

test('electric history selects one or both renamed elements according to the preference', () => {
  for (const count of [undefined, 1, 2]) {
    const t = setup(count ? { element_count: count } : {});
    for (const key of ['element_1', 'element_2']) {
      t.card._ids[key] = `binary_sensor.renamed_${key}`;
      t.card._hass.states[t.card._ids[key]] = { state: 'on', attributes: {} };
    }
    t.card.card.click({
      target: { closest: (selector) => (selector === '[data-action="electric-history"]' ? {} : null) },
    });
    const url = new URL(t.navigation.entries[0][2], 'http://homeassistant.local');
    assert.equal(
      url.searchParams.get('entity_id'),
      count === 1 ? t.card._ids.element_1 : `${t.card._ids.element_1},${t.card._ids.element_2}`,
    );
    assert.equal(t.card.event, undefined);
  }
});

test('both history buttons request exactly the last six hours ending at click time', () => {
  const t = setup();
  for (const kind of ['gas', 'electric']) {
    const before = Date.now();
    t.card._openHeatHistory(kind);
    const after = Date.now();
    const url = new URL(t.navigation.entries.at(-1)[2], 'http://homeassistant.local');
    const start = Date.parse(url.searchParams.get('start_date')),
      end = Date.parse(url.searchParams.get('end_date'));
    assert.ok(end >= before && end <= after);
    assert.equal(end - start, 6 * 60 * 60 * 1000);
  }
});

test('the badge opens History for the last day of every entity it reads, registry-resolved', () => {
  const t = setup();
  const keys = ['load_shedding', 'top_ok', 'bottom_ok', 'wifi', 'cloud', 'clock'];
  for (const key of keys) {
    t.card._ids[key] = `binary_sensor.renamed_${key}`;
    t.card._hass.states[t.card._ids[key]] = { state: 'unavailable', attributes: {} };
  }
  const before = Date.now();
  t.card.card.click({ target: { closest: (selector) => (selector === '[data-action="status-history"]' ? {} : null) } });
  const after = Date.now();
  const url = new URL(t.navigation.entries.at(-1)[2], 'http://homeassistant.local');
  assert.equal(url.pathname, '/history');
  assert.equal(url.searchParams.get('entity_id'), keys.map((key) => t.card._ids[key]).join(','));
  const start = Date.parse(url.searchParams.get('start_date'));
  const end = Date.parse(url.searchParams.get('end_date'));
  assert.ok(end >= before && end <= after);
  assert.equal(end - start, 24 * 60 * 60 * 1000);
  assert.equal(t.navigation.events.at(-1).type, 'location-changed');
  assert.equal(t.card.event, undefined);
});

test('the badge opens the entities that exist, and is no button while none does', () => {
  const t = setup();
  for (const key of ['load_shedding', 'top_ok', 'wifi', 'cloud', 'clock']) delete t.card._hass.states[t.card._ids[key]];
  t.card._signature = null;
  t.card._render();
  assert.match(t.html(), /<button class="badge[^"]*" data-action="status-history"/);
  t.card._openHistory(['load_shedding', 'top_ok', 'bottom_ok'], 24);
  const url = new URL(t.navigation.entries.at(-1)[2], 'http://homeassistant.local');
  assert.equal(url.searchParams.get('entity_id'), t.card._ids.bottom_ok);
  delete t.card._hass.states[t.card._ids.bottom_ok];
  t.card._signature = null;
  t.card._render();
  assert.match(t.html(), /<div class="badge [^"]*" role="img"/);
  assert.doesNotMatch(t.html(), /status-history/);
});

test('the badge covers sensors and connectivity: All OK, one problem named, several counted and all listed', () => {
  const t = setup();
  assert.match(
    t.html(),
    /<button class="badge entity-button" data-action="status-history" aria-label="All OK\. Open status history" title="All OK">.*M5 12l5 5L20 7.*<span>All OK<\/span>/,
  );
  assert.match(
    t.update({ wifi: 'very_weak' }),
    /class="badge warning entity-button" data-action="status-history" aria-label="Weak Wi-Fi\. Open status history".*<span>Weak Wi-Fi<\/span>/,
  );
  // Weak still works for a geyser's little traffic: no issue.
  assert.match(t.update({ wifi: 'weak' }), /<span>All OK<\/span>/);
  assert.match(t.update({ wifi: 'good', clock: 'on' }), /<span>Clock off<\/span>/);
  const html = t.update({ top_ok: 'off', top: 'unknown', wifi: 'very_weak', cloud: 'off', clock: 'off' });
  // Screen readers hear the issues as one sentence; the tooltip lists them, a line each.
  assert.match(
    html,
    /aria-label="3 issues: top sensor fault, weak Wi-Fi, cloud offline\. Open status history" title="Top sensor fault\nWeak Wi-Fi\nCloud offline">.*<span>3 issues<\/span>/,
  );
  assert.match(
    t.update({ bottom_ok: 'off', bottom: 'unknown', clock: 'on' }),
    /aria-label="5 issues: top sensor fault, bottom sensor fault, weak Wi-Fi, cloud offline, clock off\. Open status history"/,
  );
  // Unknown connectivity is no issue.
  assert.match(setup().update({ wifi: 'unknown', cloud: 'unavailable', clock: 'unknown' }), /<span>All OK<\/span>/);
});
test('the footer end: icon-only Wi-Fi, cloud and a clock warning, each its own button, labelled together as one group', () => {
  const t = setup();
  let html = t.html();
  assert.match(
    html,
    /<div class="status" role="group" aria-label="Wi-Fi Good, cloud online"><button class="wifi entity-button " data-entity="wifi" aria-label="Wi-Fi Good. Open Wi-Fi signal details" title="Wi-Fi Good"><svg class="icon wifi-icon"[^]*?<\/svg><\/button><button class="cloud entity-button " data-entity="cloud" aria-label="Cloud online. Open cloud connection details"/,
  );
  assert.doesNotMatch(html, /data-entity="clock"/);
  html = t.update({ wifi: 'very_weak', cloud: 'off', clock: 'on' });
  assert.match(html, /role="group" aria-label="Wi-Fi Very weak, cloud offline, clock off"/);
  assert.match(html, /class="wifi entity-button warn"[^>]*><svg class="icon wifi-icon"[^]*?<\/svg><\/button>/);
  assert.doesNotMatch(html, /<span>(Excellent|Good|Fair|Weak|Very weak)<\/span>/);
  assert.match(
    t.update({ wifi: 'weak' }),
    /aria-label="Wi-Fi Weak, cloud offline, clock off"[^]*?class="wifi entity-button "/,
  );
  assert.match(
    html,
    /class="cloud entity-button warn" data-entity="cloud" aria-label="Cloud offline. Open cloud connection details".*M9.58 5.548/,
  );
  assert.match(
    html,
    /class="clock entity-button warn" data-entity="clock" aria-label="Clock off. Open device clock details".*M20.986 12.502/,
  );
  assert.match(t.update({ wifi: 'unknown' }), /aria-label="Cloud offline, clock off"/);
});
test('the Wi-Fi icon always draws the dot and three arcs, lighting 3, 2, 1 or none of them', () => {
  const { api } = setup();
  for (const [level, lit] of [
    ['excellent', 3],
    ['good', 2],
    ['fair', 1],
    ['weak', 0],
    ['very_weak', 0],
  ]) {
    const svg = api.wifiIcon(level);
    assert.match(svg, /<circle cx="12" cy="16.5" r="1.6" fill="currentColor"\/>/);
    assert.equal((svg.match(/stroke="currentColor"/g) || []).length, lit);
    assert.equal((svg.match(/stroke="var\(--wifi-off\)"/g) || []).length, 3 - lit);
  }
  // Unlit arcs stay countable: about 2.5:1 against the surface in both themes, lit ones well above 4.5:1.
  assert.match(api.STYLE, /--wifi-off:#9896A0/);
  assert.match(api.STYLE, /--wifi-off:#66656E/);
  assert.match(api.STYLE, /--on-primary:#FFFFFF/);
  assert.match(api.STYLE, /--on-primary:#13285E/);
});
test('the card shows no timer countdown, and Heating is in the primary text colour', () => {
  const t = setup();
  // The timer entity is a field only for the load shedding history; this card shows no countdown from it (only the
  // next event's timer_end), even while a timer runs.
  assert.equal(t.api.FIELDS.timer, 'timer_remaining');
  const html = t.update({ burner_left: 'on', burner_right: 'on' });
  assert.doesNotMatch(html, /timer|left<|M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M12 7v5l3 3/);
  assert.match(t.api.STYLE, /\.activity\.heating\{color:var\(--text\)\}/);
});
test('optional entities missing: no footer items, no issues, and the card still renders', () => {
  const t = setup();
  for (const key of ['wifi', 'cloud', 'clock', 'vacation', 'next_event', 'timer'])
    delete t.card._hass.states[t.card._ids[key]];
  t.card._signature = null;
  t.card._render();
  const html = t.html();
  assert.match(html, /<span>All OK<\/span>/);
  assert.doesNotMatch(html, /Check entities|class="status"|data-entity="(wifi|cloud|clock)"/);
  assert.match(html, />Idle<\/span><\/span><\/div><button class="mode /);
  const legacy = setup();
  const entities = Object.fromEntries(
    Object.entries(legacy.card._hass.entities).filter(([, e]) => !/network_|device_clock/.test(e.translation_key)),
  );
  legacy.card.hass = { ...legacy.card._hass, entities };
  assert.equal(legacy.card._ids.wifi, null);
  assert.match(legacy.html(), /All OK/);
});
test('every row has the same fixed height, derived from a full three-line right column', () => {
  const { api } = setup();
  assert.match(api.STYLE, /--row-h:calc\(2 \* var\(--line-h\) \+ var\(--chip-h\) \+ 2 \* 6px\)/);
  assert.match(api.STYLE, /\.temperatures\{[^}]*min-height:var\(--row-h\)/);
  assert.match(api.STYLE, /\.tank\{width:11px;[^}]*align-self:stretch/);
  assert.match(api.STYLE, /\.number\{font-size:36px;font-weight:500/);
  assert.match(api.STYLE, /\.secondary\{[^}]*font-size:14px/);
  // No width-based rules: the adaptive steps come from measured widths only.
  assert.doesNotMatch(api.STYLE, /@container/);
});
test("the row stacks by the fixed sample alone; the chips and footer follow the card's own widths in order", () => {
  const { api } = setup();
  const fit = (m) =>
    api.fitLayout({
      sampleLeft: 113,
      sampleRight: 144,
      left: 113,
      right: 148,
      footer: 356,
      stateWord: 49,
      modeWord: 59,
      ...m,
    });
  assert.deepEqual({ ...fit({ width: 358 }) }, { chipsIcons: false, stacked: false, footerLines: 1, footerStep: 0 });
  assert.deepEqual({ ...fit({ width: 307 }) }, { chipsIcons: false, stacked: false, footerLines: 1, footerStep: 1 });
  assert.deepEqual({ ...fit({ width: 268 }) }, { chipsIcons: true, stacked: false, footerLines: 1, footerStep: 2 });
  // The sample needs exactly 113 + 10 + 144 = 267. Stacked, the right column has the full width again, so the chips keep
  // their words when they fit.
  assert.equal(fit({ width: 267 }).stacked, false);
  assert.deepEqual({ ...fit({ width: 266 }) }, { chipsIcons: false, stacked: true, footerLines: 1, footerStep: 2 });
  assert.deepEqual({ ...fit({ width: 140 }) }, { chipsIcons: true, stacked: true, footerLines: 1, footerStep: 2 });
  // The mode pill remains visible even at very narrow widths.
  assert.deepEqual({ ...fit({ width: 207 }) }, { chipsIcons: false, stacked: true, footerLines: 1, footerStep: 2 });
  // The card's own content never decides: little content still stacks, the most never does.
  assert.equal(fit({ width: 266, left: 80, right: 90 }).stacked, true);
  assert.deepEqual(
    { ...fit({ width: 320, left: 200, right: 200 }) },
    { chipsIcons: true, stacked: false, footerLines: 1, footerStep: 1 },
  );
  assert.equal(fit({ width: 271 }).chipsIcons, false); // exactly left + 10 + right
  // The chip's word goes first, whole: 356 - 49 = 307; then the mode word: 307 - 59 = 248.
  assert.equal(fit({ width: 356 }).footerStep, 0);
  assert.equal(fit({ width: 355 }).footerStep, 1);
  assert.equal(fit({ width: 307 }).footerStep, 1);
  assert.equal(fit({ width: 306 }).footerStep, 2);
  // A step with nothing to hide still counts, so the later steps keep their order: a lone flame has no word to drop.
  assert.equal(fit({ width: 300, stateWord: 0, modeWord: 60 }).footerStep, 2);
  assert.equal(
    api.fitClasses({ chipsIcons: true, stacked: false, footerStep: 2 }),
    'chips-icons no-state-word no-mode-word',
  );
  assert.equal(api.fitClasses({ chipsIcons: false, stacked: true, footerStep: 1 }), 'stacked no-state-word');
  const t = setup();
  t.card._fit = { chipsIcons: true, stacked: false, footerStep: 1 };
  t.card._signature = null;
  t.card._render();
  assert.match(t.html(), /^<div class="card chips-icons no-state-word">/);
  assert.deepEqual({ ...setup().card._fit }, { chipsIcons: false, stacked: false, footerLines: 1, footerStep: 0 });
  assert.match(setup().html(), /^<div class="card">/);
});
test('a footer that cannot fit one line wraps by the fixed sample, so every card of one width shares a height', () => {
  const { api } = setup();
  // A sample footer line of 228 px, 154 px of it before the end group; this card's end group and mode pill save 50 each.
  const fit = (m) =>
    api.fitLayout({
      sampleLeft: 113,
      sampleRight: 144,
      sampleFooter: 228,
      sampleStart: 154,
      left: 113,
      right: 148,
      footer: 356,
      stateWord: 49,
      modeWord: 59,
      status: 50,
      mode: 50,
      ...m,
    });
  assert.equal(fit({ width: 228 }).footerLines, 1);
  assert.equal(fit({ width: 227 }).footerLines, 2);
  assert.equal(fit({ width: 154 }).footerLines, 2);
  assert.equal(fit({ width: 153 }).footerLines, 3);
  // The card's own content never decides: a footer that would fit still wraps beside one that would not.
  assert.equal(fit({ width: 227, footer: 100, status: 0, mode: 0 }).footerLines, 2);
  // The steps fit the first line only: without the end group, 356 - 50 - 49 = 257 does not fit 257 - 1, and
  // 257 - 59 = 198 fits 200 at step 2.
  assert.deepEqual({ ...fit({ width: 257 }) }, { chipsIcons: false, stacked: true, footerLines: 1, footerStep: 2 });
  assert.deepEqual({ ...fit({ width: 200 }) }, { chipsIcons: false, stacked: true, footerLines: 2, footerStep: 2 });
  // On three lines the mode pill leaves too, and its word saves nothing: 356 - 50 - 50 = 256, then - 49, - 0.
  assert.equal(fit({ width: 256 }).footerLines, 1);
  assert.equal(fit({ width: 150 }).footerStep, 2);
  assert.equal(fit({ width: 150, footer: 299 }).footerStep, 1);
  assert.deepEqual(
    { ...fit({ width: 150, footer: 250 }) },
    { chipsIcons: false, stacked: true, footerLines: 3, footerStep: 0 },
  );
  // An unmeasured sample keeps one line.
  assert.equal(api.fitLayout({ width: 100, footer: 356, stateWord: 0, modeWord: 0 }).footerLines, 1);
  assert.equal(
    api.fitClasses({ chipsIcons: false, stacked: true, footerLines: 2, footerStep: 0 }),
    'stacked wrap-status',
  );
  // On its own line the mode pill always drops its word; Unknown itself is never hidden (see the unknown mode test).
  assert.equal(
    api.fitClasses({ chipsIcons: false, stacked: true, footerLines: 3, footerStep: 0 }),
    'stacked wrap-status wrap-mode no-mode-word',
  );
  const t = setup();
  t.card._fit = { chipsIcons: true, stacked: true, footerLines: 3, footerStep: 2 };
  t.card._signature = null;
  t.card._render();
  assert.match(t.html(), /^<div class="card chips-icons stacked wrap-status wrap-mode no-state-word no-mode-word">/);
  assert.match(t.html(), /<span class="quiet">Unknown<\/span>|<span class="mode-icons">/);
  // One 30 px line is centred in the 48 px under the divider, reaching the card's edge. The end group takes the second
  // line; on three, a zero-height break puts the mode pill under the status chip. Wrapped lines, 4 px apart, keep the
  // single line's 9 px above and below, and the footer reserves their height even with nothing to wrap, such as an
  // unreachable card's.
  const rule = (selector) =>
    t.api.STYLE.match(new RegExp(`(?:^|[}\\n])${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\{([^}]*)\\}`))?.[1];
  assert.match(rule('.card'), /^padding:12px 14px 0;/);
  assert.match(rule('.footer'), /^border-top:1px solid var\(--line\);padding:9px 0;[^}]*min-height:49px;/);
  assert.match(rule('.status'), /min-height:var\(--pill-h\)/);
  assert.equal(rule('.wrap-status .footer'), 'flex-wrap:wrap;row-gap:4px;min-height:83px');
  assert.equal(rule('.wrap-status .start'), 'flex-basis:100%');
  assert.equal(rule('.wrap-mode .footer'), 'min-height:117px');
  assert.equal(rule('.wrap-mode .start::after'), 'content:"";flex-basis:100%;order:1');
  assert.equal(rule('.wrap-mode .mode'), 'order:2;margin-top:4px');
});
test("the footer wrap rule measures the sample and the card's own end group and mode pill, each with its gap", () => {
  const t = setup();
  const rects = {
    '.header': { width: 200 },
    '.left': { width: 113 },
    '.right': { width: 148 },
    '.footer': { width: 330, right: 330 },
    '.start': { right: 280 },
    '.mode': { right: 280 },
    '.start > :nth-last-child(2)': { right: 230 },
    '.mode-word': { left: 200 },
    '.mode-word + span': { left: 236 },
    '.heat-status .sources': { right: 60 },
    '.state-text': { right: 87 },
    '.badge': { height: 0 },
  };
  const card = {
    classList: { contains: () => false },
    style: { setProperty() {} },
    className: '',
    getBoundingClientRect: () => ({}),
    querySelector: (selector) =>
      rects[selector] && {
        getBoundingClientRect: () => ({ width: 0, left: 0, right: 0, height: 0, ...rects[selector] }),
      },
  };
  t.card._card = { ...t.card._card, querySelector: (selector) => (selector === '.card' ? card : null) };
  const sample = { '.left': 113, '.right': 144, '.footer': 228, '.footer .start': 154 };
  // The sample's widest status word, "↻ 10 min" with its divider: 30 px, wider than this card's own 27.
  const sampleRight = { '.chip-words .sources': 60, '.chip-words .state-text': 90 };
  t.card._sample = {
    querySelector: (selector) => ({
      getBoundingClientRect: () => ({ width: sample[selector], right: sampleRight[selector] }),
    }),
  };
  const run = (width) => {
    rects['.header'].width = width;
    t.card._sampleSize = null;
    t.card._width = width;
    t.card._fitKey = null;
    t.card._fitLayout();
    return { ...t.card._fit };
  };
  // The chip's word counts as the sample's widest, 30 px, so the footer is 330 - 27 + 30 = 333 px.
  // 220 px: two lines; 333 - 50 (end group) - 30 (chip's word) - 36 (mode word) = 217 fits at step 2.
  assert.deepEqual(run(220), { chipsIcons: false, stacked: true, footerLines: 2, footerStep: 2 });
  assert.deepEqual(
    { ...t.card._sampleSize },
    { sampleLeft: 113, sampleRight: 144, sampleFooter: 228, sampleStart: 154, sampleWord: 30 },
  );
  assert.match(card.className, /^card stacked wrap-status no-state-word no-mode-word$/);
  // 150 px: three lines; 333 - 50 - 50 (whole mode pill) = 233, less 30 and 0, so every step applies.
  assert.deepEqual(run(150), { chipsIcons: false, stacked: true, footerLines: 3, footerStep: 2 });
  assert.deepEqual(run(240), { chipsIcons: false, stacked: true, footerLines: 1, footerStep: 2 });
  // 303 px: one line, 333 - 30 = 303 once the chip's word goes.
  assert.deepEqual(run(303), { chipsIcons: false, stacked: false, footerLines: 1, footerStep: 1 });
  assert.match(card.className, /^card no-state-word$/);
  // 330 px would fit this card's own word, but not the widest: every card of this width drops it alike.
  assert.deepEqual(run(330), { chipsIcons: false, stacked: false, footerLines: 1, footerStep: 1 });
});
test("the hidden sample holds the worst case, with the card's own classes and icon-only chips", () => {
  const { card, api } = setup();
  const sample = card.shadowRoot.innerHTML.match(
    /<div class="sample chips-icons" aria-hidden="true">([\s\S]*?)<dialog/,
  )[1];
  assert.match(
    sample,
    /<span class="number">88.8<\/span><span class="unit">°C<\/span>.*<div class="secondary">Bottom 88.8°C<\/div>/,
  );
  assert.match(sample, /<span class="line">.*<span>Target<\/span><span class="value">72.5°C<\/span><\/span>/);
  assert.match(
    sample,
    /<span>12:30 PM<\/span><span class="day-badge">\+7<\/span><span class="quiet">→<\/span><span class="value">72.5°<\/span>/,
  );
  assert.equal((sample.match(/class="chip"/g) || []).length, 2);
  // The widest footer once every step applies: the status chip with its heat icons alone (no word, so no divider), a
  // wordless Unknown pill, then Wi-Fi, cloud and clock.
  const footer = sample.match(/<div class="footer">.*<\/div>(?=<div class="heat-status chip-words">)/)[0];
  assert.equal((footer.match(/class="heat-control"/g) || []).length, 2);
  assert.match(
    footer,
    /<div class="heat-status"><div class="sources">(<div class="heat-control"><\/div>){2}<\/div><\/div>/,
  );
  assert.doesNotMatch(footer, /state-text|activity|timer/);
  assert.match(
    footer,
    /<span class="mode"><span class="quiet">Unknown<\/span><\/span><\/div><div class="status"><span class="wifi">.*<span class="cloud">.*<span class="clock">/,
  );
  assert.doesNotMatch(footer, /mode-word|Heating|left</);
  // Apart from it, every word the chip can say on top of each other, for the widest (see layout-fit.js).
  assert.match(
    sample,
    /<div class="heat-status chip-words"><div class="sources">(<div class="heat-control"><\/div>){2}<\/div><span class="state-text"><span class="words"><span class="activity shed countdown"><svg class="icon"[^]*?<\/svg><span>10 min<\/span><\/span><span class="activity shed">Retrying<\/span><span class="activity">Heating<\/span><span class="activity">Idle<\/span><\/span><\/span><\/div><\/div>/,
  );
  assert.match(api.STYLE, /\.sample \.words\{display:inline-grid;align-items:center\}/);
  assert.match(api.STYLE, /\.sample \.words>\*\{grid-area:1 \/ 1\}/);
  assert.match(api.STYLE, /\.chips-icons \.chip\{width:var\(--chip-h\);padding:0\}/);
  assert.match(api.STYLE, /ha-card,\.sample\{font-family:/);
  assert.match(api.STYLE, /\.name\{[^}]*font-size:16px/);
});

test('the rightmost action is the selected device root page, separate from Home Assistant details', () => {
  const t = setup();
  const link = () => t.html().match(/<a class="details-button device-page-button"[^>]*>/)[0];
  assert.match(
    link(),
    /aria-label="Open device page in browser" title="Open 192.168.1.50" href="http:\/\/192.168.1.50\/" target="_blank" rel="noopener noreferrer"/,
  );
  // No info button: the main reading itself opens its details.
  assert.doesNotMatch(t.html(), /Open main temperature details/);
  assert.match(t.html(), /<\/button>\s*<a class="details-button device-page-button"[^>]*>[\s\S]*?<\/a>\s*<\/div>/);
  t.card.card.click({
    target: {
      closest: (selector) =>
        ['[data-action="device-page"]', '[data-entity]'].includes(selector) ? { dataset: { entity: 'top' } } : null,
    },
  });
  assert.equal(t.card.event, undefined);
  t.card.card.click({
    target: { closest: (selector) => (selector === '[data-entity]' ? { dataset: { entity: 'top' } } : null) },
  });
  assert.equal(t.card.event.detail.entityId, t.card._ids.top);
  t.card._hass.devices['kitchen-device'].configuration_url = 'http://192.168.1.77/';
  t.update({});
  assert.match(link(), /title="Open 192.168.1.77" href="http:\/\/192.168.1.77\/"/);
  t.update({ top: 'unavailable' });
  assert.match(link(), /title="Open 192.168.1.77" role="link" aria-disabled="true" tabindex="-1"/);
  assert.doesNotMatch(link(), /href=|target=/);
  assert.match(t.update({ top: '51.8' }), /href="http:\/\/192.168.1.77\/"/);
  delete t.card._hass.devices['kitchen-device'].configuration_url;
  t.update({});
  assert.match(link(), /title="Device address unavailable" role="link" aria-disabled="true"/);
  assert.doesNotMatch(link(), /href=/);
});
test('device page addresses come only from a valid local HTTP root URL', () => {
  const { devicePage } = setup().api;
  for (const configuration_url of [
    'http://10.0.0.1/',
    'http://172.16.0.1/',
    'http://192.168.1.50/',
    'http://169.254.1.1/',
    'http://ezgeyser-123.local/',
  ]) {
    assert.equal(devicePage({ configuration_url }).url, configuration_url);
  }
  for (const configuration_url of [
    undefined,
    'javascript:alert(1)',
    'https://192.168.1.50/',
    'http://192.168.1.50/settings',
    'http://192.168.1.50/?x=1',
    'http://user@192.168.1.50/',
    'http://192.168.1.50:8080/',
    'http://256.1.1.1/',
    'http://192.168.01.50/',
    'http://example.com/',
  ]) {
    assert.equal(devicePage({ configuration_url }), null);
  }
  const t = setup({ device_id: 'another-device' });
  assert.doesNotMatch(t.html(), /href=/);
});

// Gas load shedding. The card's clock is Date.now, set per test; the retry is at 7:42 PM UTC, the zone the setup's
// profile shows times in.
const NOW = Date.parse('2026-12-05T19:35:30Z');
const RETRY = '2026-12-05T19:42:00+00:00';
function atTime(time, fn) {
  const real = Date.now;
  Date.now = () => time;
  try {
    return fn();
  } finally {
    Date.now = real;
  }
}
// The chip's whole element, from its opening tag to the </div> that balances it.
function chipOf(html) {
  const start = html.indexOf('<div class="heat-status');
  let depth = 0;
  for (const tag of html.slice(start).matchAll(/<\/?div\b/g))
    if ((depth += tag[0] === '<div' ? 1 : -1) === 0) return html.slice(start, start + tag.index + 6);
}
const badgeOf = (html) => html.match(/<(button|div) class="badge[^]*?<\/\1>/)[0];
// A card that sees the wait start, at NOW.
function shedding(changes = {}) {
  const t = setup();
  atTime(NOW, () => t.update({ load_shedding: 'on', gas_retry: RETRY, ...changes }));
  return t;
}

test('load shedding: the countdown rounds up like lsMin, 1 to 10, and the card renders again at its next minute', () => {
  const minute = 60000;
  assert.equal(retryMinutes(null, NOW), null);
  assert.equal(retryMinutes(NOW + 10 * minute, NOW), 10);
  assert.equal(retryMinutes(NOW + 9 * minute + 1, NOW), 10);
  assert.equal(retryMinutes(NOW + 6.5 * minute, NOW), 7);
  assert.equal(retryMinutes(NOW + 1, NOW), 1);
  // A retry time just past, or one more than 10 minutes away, stays inside 1 to 10.
  assert.equal(retryMinutes(NOW - 30000, NOW), 1);
  assert.equal(retryMinutes(NOW + 20 * minute, NOW), 10);
  assert.equal(nextChange({ on: true, retry: NOW + 6.5 * minute, offAt: null }, false, NOW), 30001);
  assert.equal(nextChange({ on: true, retry: NOW + 30000, offAt: null }, false, NOW), null);
  assert.equal(nextChange({ on: false, retry: NOW, offAt: NOW - 3000 }, true, NOW), RETRY_MS - 3000);
  assert.equal(nextChange(NOT_TRACKED, false, NOW), null);
});

// The states trackRetry reads: the wait just ended a second ago, with a target and vacation off.
const ended = (more = {}) => ({
  load_shedding: { state: 'off', last_changed: new Date(NOW - 1000).toISOString() },
  gas_retry: { state: 'unknown' },
  target: { state: '55', attributes: { unit_of_measurement: '°C' } },
  vacation: { state: 'off' },
  burner_left: { state: 'off' },
  burner_right: { state: 'off' },
  ...more,
});
const waiting = trackRetry(
  NOT_TRACKED,
  ended({ load_shedding: { state: 'on' }, gas_retry: { state: '2026-12-05T19:35:29Z' } }),
  NOW - 2000,
).memory;

test('Retrying starts only when the card saw the wait end, with heat demand', () => {
  const started = trackRetry(waiting, ended(), NOW);
  assert.equal(started.retrying, true);
  assert.deepEqual(started.memory, { on: false, retry: Date.parse('2026-12-05T19:35:29Z'), offAt: NOW - 1000 });
  // Never after a page load, nor after a reconnect: the card did not see the flag go off itself.
  assert.equal(trackRetry(NOT_TRACKED, ended(), NOW).retrying, false);
  const lost = trackRetry(waiting, ended({ load_shedding: { state: 'unavailable' } }), NOW).memory;
  assert.deepEqual(lost, NOT_TRACKED);
  assert.equal(trackRetry(lost, ended(), NOW).retrying, false);
  // No demand, no retry: target 0 (in either unit) or unknown, or vacation without a timer.
  const fahrenheitZero = { state: '32', attributes: { unit_of_measurement: '°F' } };
  for (const target of [{ state: '0', attributes: {} }, fahrenheitZero, { state: 'unknown', attributes: {} }])
    assert.equal(trackRetry(waiting, ended({ target }), NOW).retrying, false, target.state);
  assert.equal(trackRetry(waiting, ended({ vacation: { state: 'on' } }), NOW).retrying, false);
  // A running timer heats in vacation (the next event is its end).
  const timer = { state: '2026-12-05T20:00:00Z', attributes: { timer_end: true } };
  assert.equal(trackRetry(waiting, ended({ vacation: { state: 'on' }, next_event: timer }), NOW).retrying, true);
  const schedule = { ...timer, attributes: { timer_end: false } };
  assert.equal(trackRetry(waiting, ended({ vacation: { state: 'on' }, next_event: schedule }), NOW).retrying, false);
  // The flag's own change time counts, never a future one; without one, the time the card saw it.
  const future = { state: 'off', last_changed: new Date(NOW + 5000).toISOString() };
  assert.equal(trackRetry(waiting, ended({ load_shedding: future }), NOW).memory.offAt, NOW);
  assert.equal(trackRetry(waiting, ended({ load_shedding: { state: 'off' } }), NOW).memory.offAt, NOW);
  // A flag that went off more than 10 s ago, seen only now (a background tab), is no retry.
  const old = { state: 'off', last_changed: new Date(NOW - RETRY_MS).toISOString() };
  assert.equal(trackRetry(waiting, ended({ load_shedding: old }), NOW).retrying, false);
});

test('Retrying ends at once on a flame, the wait returning, demand going, or 10 s, and stays ended', () => {
  const { memory } = trackRetry(waiting, ended(), NOW);
  const next = (more, time = NOW + 500) => trackRetry(memory, ended(more), time);
  // 1. A flame sensor reads on: normal gas heating. Ended for good, even when the flame goes again.
  for (const burner of ['burner_left', 'burner_right']) {
    const flame = next({ [burner]: { state: 'on' } });
    assert.equal(flame.retrying, false, burner);
    assert.equal(flame.memory.offAt, null);
    assert.equal(trackRetry(flame.memory, ended(), NOW + 600).retrying, false);
  }
  // 2. The wait returns: a new countdown from its new retry time.
  const again = next({ load_shedding: { state: 'on' }, gas_retry: { state: '2026-12-05T19:45:31Z' } });
  assert.equal(again.retrying, false);
  assert.deepEqual(again.memory, { on: true, retry: Date.parse('2026-12-05T19:45:31Z'), offAt: null });
  // 3. Demand goes: target 0, or vacation on without a timer; it does not resume when demand returns.
  const off = next({ target: { state: '0', attributes: {} } });
  assert.equal(off.retrying, false);
  assert.equal(trackRetry(off.memory, ended(), NOW + 600).retrying, false);
  assert.equal(next({ vacation: { state: 'on' } }).retrying, false);
  // 4. 10 s after the flag went off (at NOW - 1000).
  assert.equal(next({}, NOW - 1000 + RETRY_MS - 1).retrying, true);
  assert.equal(next({}, NOW - 1000 + RETRY_MS).retrying, false);
});

test('load shedding with nothing heating (A, C, G): the badge names it and the amber chip counts down', () => {
  const t = shedding();
  const html = t.html();
  assert.equal(
    badgeOf(html).replace(/<svg[^]*<\/svg>/, ''),
    '<button class="badge warning entity-button" data-action="status-history" aria-label="Gas load shedding. Retrying in 7 minutes, at 7:42 PM. Open status history" title="Gas load shedding · retry 7:42 PM (in 7 min)"><span>Load shedding</span></button>',
  );
  // The badge's icon is the flame struck through.
  assert.match(badgeOf(html), /<path d="M12 10\.941c[^"]*M4 4l16 16"\/>/);
  const chip = chipOf(html);
  assert.match(
    chip,
    /^<div class="heat-status tint-shed" role="group" aria-label="Not heating\. Gas unavailable, retrying in 7 minutes\.">/,
  );
  // The strike is the badge's line, drawn at the glyph's scale like the Android app's.
  assert.match(
    chip,
    /<svg class="heat gas  shed"[^]*<g transform="translate\(3\.6 \.5\) scale\(\.7\)"><path class="glyph" d="M12 10\.941c[^"]*"\/><path class="strike" d="M4 4l16 16"\/><\/g>/,
  );
  assert.doesNotMatch(chip, /class="heat electric[^"]*shed/);
  // The word, Tabler's rotate-clockwise and the minutes, opens the details.
  assert.match(
    chip,
    /<button class="state-text entity-button" data-action="load-shedding" aria-haspopup="dialog" aria-label="Open gas load shedding details" title="Not heating\. Gas unavailable, retrying in 7 minutes\."><span class="activity shed countdown"><svg class="icon"[^>]*><path d="M4\.05 11a8 8 0 1 1 \.5 4m-\.5 5v-5h5"\/><\/svg><span>7 min<\/span><\/span><\/button><\/div>$/,
  );
  // The mode pill is unchanged.
  assert.match(html, /class="mode entity-button" data-entity="source" aria-label="Mode: gas only/);
  // G: a wait that just started; and the last minute is singular.
  atTime(NOW, () => t.update({ gas_retry: '2026-12-05T19:45:30+00:00' }));
  assert.match(t.html(), /retrying in 10 minutes\.[^]*<span>10 min<\/span>/);
  atTime(NOW, () => t.update({ gas_retry: '2026-12-05T19:36:00+00:00' }));
  assert.match(t.html(), /aria-label="Gas load shedding\. Retrying in 1 minute, at 7:36 PM\. Open status history"/);
  assert.match(t.html(), /aria-label="Not heating\. Gas unavailable, retrying in 1 minute\."/);
  // The countdown follows the clock, with no change of state.
  atTime(NOW, () => t.update({ gas_retry: RETRY }));
  atTime(NOW + 60000, () => t.card._render());
  assert.match(t.html(), /retrying in 6 minutes\./);
});

test('load shedding while the elements heat (B, D, I): the chip stays red Heating with the flame struck through', () => {
  const t = shedding({ source: 'electric', element_1: 'on' });
  let chip = chipOf(t.html());
  assert.match(
    chip,
    /^<div class="heat-status tint-heating" role="group" aria-label="Heating with electric backup\. Gas unavailable, retrying in 7 minutes\.">/,
  );
  assert.match(chip, /class="heat gas  shed"[^]*class="strike"/);
  assert.match(chip, /data-action="load-shedding"[^>]*><span class="activity heating">Heating<\/span><\/button>/);
  assert.doesNotMatch(chip, /tint-shed|countdown/);
  assert.match(t.html(), /<span>Load shedding<\/span>/);
  // D: both together.
  chip = chipOf(atTime(NOW, () => t.update({ source: 'hybrid' })));
  assert.match(chip, /aria-label="Heating on electric\. Gas is waiting: retrying in 7 minutes\."/);
});

test('load shedding with Boost on gas: the elements heat while gas waits, worded as both together, as the Android app', () => {
  // The electric backup is only gas + backup switched to electric; any other source with an element on is "Electric".
  const t = shedding({ boost: 'on', element_1: 'on' });
  assert.match(chipOf(t.html()), /aria-label="Heating on electric\. Gas is waiting: retrying in 7 minutes\."/);
  t.card._openDetails('load-shedding');
  assert.match(
    t.card.dialog.innerHTML,
    /<\/span>Electric<\/dd><dd class="hint">The elements heat while gas waits\. At 7:42 PM it tries gas again\./,
  );
  assert.doesNotMatch(t.card.dialog.innerHTML, /class="join"/);
});

test('load shedding among other issues (H) is counted and listed first; unreachable (J) mutes it', () => {
  const t = shedding({ top_ok: 'off', top: 'unknown', wifi: 'very_weak' });
  let html = t.html();
  assert.match(
    badgeOf(html),
    /^<button class="badge warning entity-button" data-action="status-history" aria-label="3 issues: gas load shedding, top sensor fault, weak Wi-Fi\. Open status history" title="Gas load shedding \(retry 7:42 PM\)\nTop sensor fault\nWeak Wi-Fi">/,
  );
  assert.match(badgeOf(html), /M12 3L2 21h20L12 3Z[^]*<span>3 issues<\/span>/);
  // The chip keeps the countdown, so the time survives the badge.
  assert.match(chipOf(html), /tint-shed[^]*<span>3 min|<span>7 min/);
  // J: the last known values, muted, with no countdown or amber.
  const j = shedding();
  html = atTime(NOW, () => j.update({ top: 'unavailable' }));
  assert.match(
    badgeOf(html),
    /^<button class="badge warning entity-button" data-action="status-history" aria-label="Unreachable\. Last known: gas load shedding\. Open status history" title="Unreachable">/,
  );
  assert.match(
    html,
    /<div class="right"><span class="line">Last known values<\/span><span class="line"><svg class="icon"[^]*?M4 4l16 16"\/><\/svg><span>Load shedding<\/span><\/span><\/div>/,
  );
  assert.doesNotMatch(html, /tint-shed|countdown|heat-status|data-action="load-shedding"/);
});

test('missing load-shedding entities just hide what they show', () => {
  // Without the binary sensor the card shows no load shedding, whatever the others say.
  const t = setup();
  const entities = Object.fromEntries(
    Object.entries(t.card._hass.entities).filter(([, e]) => e.translation_key !== 'gas_load_shedding'),
  );
  t.card.hass = { ...t.card._hass, entities };
  assert.equal(t.card._ids.load_shedding, null);
  const html = atTime(NOW, () => t.update({ gas_retry: RETRY }));
  assert.match(html, /<span>All OK<\/span>/);
  assert.doesNotMatch(html, /shed|Load shedding|load-shedding/);
  // Without a retry time: no countdown or clock time, and no Next try row; without the totals, no total rows.
  const u = shedding({ gas_retry: 'unknown', failed_ignitions: 'unavailable' });
  for (const key of ['shedding_time']) delete u.card._hass.states[u.card._ids[key]];
  u.card._signature = null;
  atTime(NOW, () => u.card._render());
  assert.match(badgeOf(u.html()), /aria-label="Gas load shedding\. Open status history" title="Gas load shedding"/);
  assert.match(
    chipOf(u.html()),
    /^<div class="heat-status tint-shed" role="group" aria-label="Not heating\. Gas unavailable\.">/,
  );
  assert.doesNotMatch(chipOf(u.html()), /state-text|min/);
  u.card._openDetails('load-shedding');
  assert.match(u.card.dialog.innerHTML, /<p class="when">Kitchen<\/p>/);
  assert.doesNotMatch(u.card.dialog.innerHTML, /Next try|Failed ignitions|Time in load shedding|class="row total"/);
});

test('the badge or the chip opens the load shedding details: next try, what heats, and the lifetime totals', () => {
  const t = shedding();
  const click = (selector) => t.card.card.click({ target: { closest: (s) => (s === selector ? {} : null) } });
  click('[data-action="load-shedding"]');
  const dialog = t.card.dialog;
  assert.equal(dialog.open, true);
  let sheet = dialog.innerHTML;
  assert.match(sheet, /<h2 id="details-title">Gas load shedding<\/h2>/);
  assert.match(sheet, /<p class="when">Kitchen · last try failed 7:32 PM<\/p>/);
  assert.match(sheet, /<div class="row"><dt>Next try<\/dt><dd>7:42 PM · in 7 min<\/dd><\/div>/);
  assert.match(
    sheet,
    /<dt>Heating now<\/dt><dd><span class="heat-mode"><svg class="shed"[^]*?<\/svg><\/span>Nothing<\/dd><dd class="hint">No heat until a try lights\. The geyser can’t sense gas, so it tries again every 10 minutes\.<\/dd>/,
  );
  assert.match(
    sheet,
    /<div class="row total"><dt>Failed ignitions<span class="hint">All time<\/span><\/dt><dd>142<\/dd><\/div><div class="row total"><dt>Time in load shedding<span class="hint">All time<\/span><\/dt><dd>31 h 20 min<\/dd><\/div>/,
  );
  // B: the backup takes over (struck flame, arrow, bolt), and the window follows the states while open.
  sheet = atTime(
    NOW,
    () => t.update({ source: 'electric', element_1: 'on', shedding_time: '45.4' }) && dialog.innerHTML,
  );
  assert.match(
    sheet,
    /<svg class="shed"[^]*<svg class="join"[^]*<svg class="electric on"[^]*<\/span>Electric backup<\/dd>/,
  );
  assert.match(sheet, /The elements heat while gas waits\. At 7:42 PM it switches back to gas and tries again\./);
  assert.match(sheet, /<dd>45 min<\/dd>/);
  // D: both together.
  sheet = atTime(NOW, () => t.update({ source: 'hybrid' }) && dialog.innerHTML);
  assert.match(
    sheet,
    /<\/span>Electric<\/dd><dd class="hint">The elements heat while gas waits\. At 7:42 PM it tries gas again\./,
  );
  assert.doesNotMatch(sheet, /class="join"/);
  // History opens the binary sensor; closing returns focus to whatever opened it.
  dialog.on.click({
    target: { closest: (s) => (s === '[data-entity]' ? { dataset: { entity: 'load_shedding' } } : null) },
  });
  assert.equal(dialog.open, false);
  assert.equal(t.card.event.detail.entityId, t.card._ids.load_shedding);
  // The window closes once load shedding is over (here with no demand, so no retry).
  click('[data-action="load-shedding"]');
  atTime(NOW, () => t.update({ target: '0' }));
  atTime(NOW + 1000, () => t.update({ load_shedding: 'off', gas_retry: 'unknown' }));
  assert.equal(dialog.open, false);
  // The event window still opens as before.
  click('[data-action="schedule"]');
  assert.equal(dialog.open, false);
});

test('the card shows Retrying only for a retry it saw, for up to 10 s, and announces only entering or leaving', () => {
  // A card's first render announces nothing, even during load shedding.
  const first = setup();
  first.card._shedShown = undefined;
  atTime(NOW, () => first.update({ load_shedding: 'on', gas_retry: RETRY }));
  assert.equal(first.card.announce.textContent, '');
  // Entering is announced politely, with the chip's phrase; the countdown never is, nor is Retrying.
  const t = shedding({ gas_retry: '2026-12-05T19:35:31+00:00' });
  assert.equal(t.card.announce.textContent, 'Not heating. Gas unavailable, retrying in 1 minute.');
  // The wait ends with demand: the load-shedding look stays, with Retrying.
  const off = new Date(NOW + 1000).toISOString();
  t.card._hass.states[t.card._ids.load_shedding].last_changed = off;
  let html = atTime(NOW + 1500, () => t.update({ load_shedding: 'off', gas_retry: 'unknown' }));
  assert.match(
    badgeOf(html),
    /aria-label="Gas load shedding\. Retrying gas ignition\. Open status history" title="Gas load shedding · retrying"><svg[^]*<span>Load shedding<\/span>/,
  );
  assert.match(
    chipOf(html),
    /^<div class="heat-status tint-shed" role="group" aria-label="Retrying gas ignition\.">[^]*class="strike"[^]*<span class="activity shed">Retrying<\/span><\/button><\/div>$/,
  );
  t.card._openDetails('load-shedding');
  // During a try the header is the name alone, as in the Android app; Next try says Retrying.
  assert.match(t.card.dialog.innerHTML, /<p class="when">Kitchen<\/p>[^]*<dt>Next try<\/dt><dd>Retrying<\/dd>/);
  assert.equal(t.card.announce.textContent, 'Not heating. Gas unavailable, retrying in 1 minute.');
  // 10 s after the flag went off it ends: Idle and All OK, announced; the window closes.
  html = atTime(NOW + 1000 + RETRY_MS, () => (t.card._render(), t.html()));
  assert.match(html, /<span>All OK<\/span>[^]*aria-label="Idle"/);
  assert.equal(t.card.announce.textContent, 'Idle');
  assert.equal(t.card.dialog.open, false);
  // A flame ends it at once, as normal gas heating.
  const f = shedding({ gas_retry: '2026-12-05T19:35:31+00:00' });
  atTime(NOW + 1500, () => f.update({ load_shedding: 'off', gas_retry: 'unknown' }));
  assert.match(f.html(), /Retrying/);
  html = atTime(NOW + 2500, () => f.update({ burner_left: 'on', burner_right: 'on' }));
  assert.match(chipOf(html), /^<div class="heat-status tint-heating" role="group" aria-label="Heating">/);
  assert.doesNotMatch(html, /shed|Retrying|Load shedding/);
  // A failed retry: the wait returns with a new countdown.
  html = atTime(NOW + 3500, () =>
    f.update({ burner_left: 'off', burner_right: 'off', load_shedding: 'on', gas_retry: '2026-12-05T19:45:34+00:00' }),
  );
  assert.match(chipOf(html), /<span>10 min<\/span>/);
  // Without demand the end of a wait is no retry: Idle at once.
  const k = shedding();
  atTime(NOW, () => k.update({ target: '0' }));
  html = atTime(NOW + 1000, () => k.update({ load_shedding: 'off', gas_retry: 'unknown' }));
  assert.doesNotMatch(html, /Retrying|Load shedding/);
  // A page opened during a retry shows none.
  const fresh = setup();
  assert.doesNotMatch(
    atTime(NOW, () => fresh.update({ load_shedding: 'off' })),
    /Retrying/,
  );
  // A card that comes back after being away has not seen the change.
  const away = shedding();
  away.card.disconnectedCallback();
  assert.doesNotMatch(
    atTime(NOW + 1000, () => away.update({ load_shedding: 'off', gas_retry: 'unknown' })),
    /Retrying/,
  );
});

test('load shedding is announced on its own, beside other issues, and never right after stale values', () => {
  // Weak Wi-Fi first: the badge already names an issue, yet load shedding starting is still announced.
  const t = setup();
  atTime(NOW, () => t.update({ wifi: 'very_weak' }));
  assert.equal(t.card.announce.textContent, '');
  atTime(NOW, () => t.update({ load_shedding: 'on', gas_retry: RETRY }));
  assert.equal(t.card.announce.textContent, 'Not heating. Gas unavailable, retrying in 7 minutes.');
  // The minutes going by are not announced.
  t.card.announce.textContent = '';
  atTime(NOW + 60000, () => t.card._render());
  assert.equal(t.card.announce.textContent, '');
  // Unreachable and back: the values were stale, so the first live render is a new start, not announced.
  atTime(NOW + 61000, () => t.update({ top: 'unavailable' }));
  atTime(NOW + 62000, () => t.update({ top: '51.8' }));
  assert.match(chipOf(t.html()), /tint-shed/);
  assert.equal(t.card.announce.textContent, '');
  // Ending is announced with the chip's new state, the Wi-Fi issue still there.
  atTime(NOW + 63000, () => t.update({ target: '0' }));
  atTime(NOW + 64000, () => t.update({ load_shedding: 'off', gas_retry: 'unknown' }));
  assert.equal(t.card.announce.textContent, 'Idle');
  assert.match(badgeOf(t.html()), /<span>Weak Wi-Fi<\/span>/);
});

test('every status word counts as the widest the chip can say, "↻ 10 min", so it never comes and goes', () => {
  const { api } = setup();
  assert.match(
    api.STYLE,
    /\.countdown\{display:inline-flex;align-items:center;gap:2px;font-variant-numeric:tabular-nums\}/,
  );
  assert.match(api.STYLE, /\.countdown \.icon\{width:10px;height:10px;stroke-width:2\.4\}/);
  // Amber and its divider from the existing warning tokens; the tint, like the red one, never changes the chip's size.
  assert.match(api.STYLE, /\.tint-shed\{background:var\(--warn-bg\);border-color:transparent;color:var\(--warn\)\}/);
  assert.match(
    api.STYLE,
    /\.tint-shed \.state-text\{border-left-color:color-mix\(in srgb,var\(--warn\) 30%,transparent\)\}/,
  );
  assert.match(api.STYLE, /\.gas\.shed\{color:var\(--warn\)\}/);
  assert.match(api.STYLE, /\.strike\{fill:none;stroke:currentColor;stroke-width:2\.3;stroke-linecap:round\}/);
  // The widest countdown chip is 124.4 px with Roboto, 6.2 px more than Heating's 118.2 (measured widths); the sample's
  // word, 57.4 px with its divider, counts for every card, as the Android app's FooterSample.word does. It keeps its word
  // on a 156 px card's own line (126 px), and drops it whole at 296 and 200 px.
  const fit = (m) =>
    api.fitLayout({ sampleLeft: 113, sampleRight: 144, sampleFooter: 230, sampleStart: 175, sampleWord: 57.4, ...m });
  const step = (width, footer, stateWord) =>
    fit({ width, left: 113, right: 148, footer, stateWord, modeWord: 46, status: 60, mode: 85 }).footerStep;
  // On three lines the footer's first line is the chip alone.
  assert.equal(step(126, 124.4 + 60 + 85, 57.4), 0);
  assert.equal(step(124, 124.4 + 60 + 85, 57.4), 1);
  // Heating, or "7 min", counts as wide as "↻ 10 min": where that does not fit, every card of the width drops its word.
  assert.equal(step(126, 118.2 + 60 + 85, 51.2), 0);
  assert.equal(step(120, 118.2 + 60 + 85, 51.2), 1);
  assert.equal(step(124, 122 + 60 + 85, 55), 1);
  // Without a measured sample word the card's own word counts.
  const own = { width: 120, left: 113, right: 148, footer: 118.2 + 60 + 85, stateWord: 51.2, modeWord: 46, status: 60 };
  assert.equal(fit({ ...own, mode: 85, sampleWord: 0 }).footerStep, 0);
});

const swing = {
  time: '2026-12-20T19:32:05+05:00',
  minimum_at: '2026-12-20T19:32:05+05:00',
  maximum_at: '2026-12-20T19:32:06+05:00',
  flags: ['dip', 'dropout'],
  duration_seconds: 2,
  samples: 2,
  variation: 6.9,
  minimum: 26.2,
  maximum: 33.1,
  seconds_between_extremes: 1,
  baseline: 33,
  ending: 33.1,
  sequence: [33, 26.2, 33.1],
  deviation: -6.8,
  filter_mode: 'enhanced',
  decision: 'rejected',
  rejected_samples: 1,
  display_before: 33,
  display_after: 33,
  display_effect: 'held',
  resolution: 'recovered',
  equipment_changes: ['element1_on'],
};
const report = {
  unit_of_measurement: '°C',
  total_incidents: 17,
  dips: 4,
  spikes: 10,
  dropouts: 4,
  excessive_noise: 0,
  rejected_samples: 6,
  last_incident: swing.time,
  top_1: swing,
  top_2: { time: '2026-12-20T09:15:22Z', flags: ['spike'], variation: 5.4, sequence: [44.8, 50.2] },
  top_3: { time: '2026-12-20T08:40:11Z', flags: ['dip'], variation: 4, sequence: [33, 29, 30.8] },
};

function openSwings(t) {
  t.card.card.click({ target: { closest: (selector) => (selector === '[data-action="variations"]' ? {} : null) } });
  return t.card.dialog;
}

test('swings open on the largest sensor with three ranked incidents, local times, filtering and equipment changes', () => {
  const t = setup({ device_id: 'kitchen-device' });
  t.update({ top_variation: '2' }, { unit_of_measurement: '°C', total_incidents: 1, rejected_samples: 1 });
  const card = t.update({ bottom_variation: '6.9' }, report);
  assert.match(card, /data-action="variations" aria-haspopup="dialog"/);
  assert.match(card, /Top 2.0 °C, Bottom 6.9 °C/);
  const dialog = openSwings(t);
  assert.equal(dialog.open, true);
  const s = dialog.innerHTML;
  assert.match(s, /data-probe="bottom_variation" aria-pressed="true"/);
  assert.match(s, /17 incidents/);
  assert.match(s, /6 readings rejected/);
  assert.match(s, /Dropouts <b>4/);
  assert.match(s, /Dip, Dropout/);
  assert.match(s, /Dec 20 · 2:32:05 PM/);
  assert.equal(s.match(/<details /g).length, 3);
  assert.match(s, /33.0 → 26.2 → 33.1 °C.*44.8 → 50.2 °C.*33.0 → 29.0 → 30.8 °C/);
  assert.match(s, /Lowest.*26.2 °C.*Highest.*33.1 °C.*Time between extremes.*1 s/);
  assert.match(s, /-6.8 °C.*Enhanced.*Rejected.*Held steady.*33.0 °C → 33.0 °C.*Element 1 on/);
  dialog.on.click({
    target: { closest: (selector) => (selector === '[data-probe]' ? { dataset: { probe: 'top_variation' } } : null) },
  });
  assert.match(dialog.innerHTML, /1 incident<.*1 reading rejected/);
  assert.doesNotMatch(dialog.innerHTML, /26.2/);
  t.update({ top_variation: '2' }, { total_incidents: 2, top_1: { variation: 2, flags: ['<img onerror=foo>'] } });
  assert.match(dialog.innerHTML, /2 incidents.*&lt;img/);
  assert.doesNotMatch(dialog.innerHTML, /<img/);
  dialog.on.click({
    target: { closest: (selector) => (selector === '[data-entity]' ? { dataset: { entity: 'top_variation' } } : null) },
  });
  assert.equal(dialog.open, false);
  assert.equal(t.card.event.detail.entityId, KITCHEN.top_variation);
});

test('optional swings handle missing sensors, no ranked incidents, expiry and loss of availability', () => {
  const t = setup();
  assert.doesNotMatch(t.html(), /data-action="variations"|Check entities/);
  t.update({ top_variation: '0' }, { total_incidents: 1, dropouts: 1 });
  const dialog = openSwings(t);
  assert.match(dialog.innerHTML, /Dropouts <b>1.*No swings met/);
  assert.doesNotMatch(dialog.innerHTML, /bottom_variation|<details /);
  t.update({ top_variation: '6.9' }, report);
  assert.match(dialog.innerHTML, /6.9 °C/);
  t.update({ top_variation: '0' }, { total_incidents: 0 });
  assert.doesNotMatch(dialog.innerHTML, /6.9 °C|<details /);
  t.update({ bottom_variation: '2' }, { total_incidents: 1 });
  t.update({ top_variation: 'unavailable' });
  assert.match(dialog.innerHTML, /data-probe="bottom_variation" aria-pressed="true"/);
  assert.doesNotMatch(t.html(), /Unreachable|Check entities/);
  t.update({ bottom_variation: 'unknown' });
  assert.equal(dialog.open, false);
  assert.doesNotMatch(t.html(), /data-action="variations"/);
  t.update({ bottom_variation: '6.9' }, report);
  openSwings(t);
  t.update({ top: 'unavailable' });
  assert.equal(dialog.open, false);
  assert.doesNotMatch(t.html(), /data-action="variations"/);
});

test('renamed variation sensors use device membership and their own units, including Fahrenheit differences', () => {
  const t = setup({ device_id: 'kitchen-device' });
  const hass = t.card._hass;
  const entities = renamed(hass.entities, (id) => (id === KITCHEN.top_variation ? 'sensor.my_swing' : id));
  const states = {
    ...hass.states,
    'sensor.my_swing': {
      state: '5.4',
      attributes: { unit_of_measurement: '°F', top_1: { variation: 5.4, sequence: [80, 85.4] } },
    },
    [KITCHEN.bottom_variation]: { state: '3.2', attributes: { unit_of_measurement: '°C' } },
  };
  t.card.hass = { ...hass, entities, states };
  assert.match(t.html(), /Top 5.4 °F/);
  const dialog = openSwings(t);
  assert.match(dialog.innerHTML, /data-probe="bottom_variation" aria-pressed="true"/);
  t.card.hass = { ...hass, entities, states: { ...states, [KITCHEN.bottom_variation]: { state: 'unknown' } } };
  assert.match(dialog.innerHTML, /80.0 → 85.4 °F/);
  t.card.setConfig({ device_id: 'another' });
  assert.equal(dialog.open, false);
  assert.doesNotMatch(t.html(), /data-action="variations"/);
});

test('the swing summary drops the period first, then the readings, at their measured widths', () => {
  const fit = (width) => fitClasses(fitLayout({ width, swings: 310, period: 40 }));
  assert.doesNotMatch(fit(310), /swings/);
  assert.match(fit(270), /^short-swings( |$)/);
  assert.match(fit(269), /^short-swings compact-swings/);
});
