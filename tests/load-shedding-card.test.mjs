import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS } from '../custom_components/ezgeyser/www/card/entities.js';

// The browser globals the card needs: a shadow root whose ha-card, details window (with its two parts) and episode
// window record what the card writes, their listeners and what gets focus. A dialog's close() fires its close event.
function fakeElement() {
  const element = {
    html: '',
    writes: 0,
    listeners: {},
    focused: null,
    open: false,
    set innerHTML(value) {
      this.html = value;
      this.writes++;
    },
    get innerHTML() {
      return this.html;
    },
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
    contains: () => true,
    // A found element focuses as its selector; a control (data-key) is found only when the markup has it, and says
    // whether the markup disables it.
    querySelector(selector) {
      const key = /data-key="([^"]+)"/.exec(selector)?.[1];
      if (key && !element.html.includes(`data-key="${key}"`)) return null;
      const disabled = Boolean(key && new RegExp(`data-key="${key}"[^>]* disabled`).test(element.html));
      return { selector, disabled, focus: () => (element.focused = selector) };
    },
    querySelectorAll(selector) {
      const name = /^\[([\w-]+)\]$/.exec(selector)?.[1];
      return [...element.html.matchAll(new RegExp(`${name}="([^"]+)"`, 'g'))].map((m) => ({
        focus: () => (element.focused = `[${name}="${m[1]}"]`),
      }));
    },
    showModal() {
      this.open = true;
    },
    captured: null,
    setPointerCapture(id) {
      this.captured = id;
    },
    hasPointerCapture(id) {
      return this.captured === id;
    },
    releasePointerCapture(id) {
      if (this.captured === id) this.captured = null;
    },
    close() {
      if (!this.open) return;
      this.open = false;
      this.listeners.close?.();
    },
  };
  return element;
}
class Element {
  attachShadow() {
    const parts = {
      'ha-card': (this.haCard = fakeElement()),
      'dialog.history': (this.window = fakeElement()),
      '.controls': (this.controls = fakeElement()),
      '.content': (this.content = fakeElement()),
      'dialog.episode-window': (this.episode = fakeElement()),
    };
    this.shadowRoot = { innerHTML: '', activeElement: null, querySelector: (selector) => parts[selector] };
    return this.shadowRoot;
  }
  toggleAttribute(name, on) {
    this.dark = name === 'dark' ? on : this.dark;
  }
}
const defined = [];
globalThis.HTMLElement = Element;
globalThis.customElements = { get: () => undefined, define: (...args) => defined.push(args) };
const navigations = [];
globalThis.window = {
  history: { pushState: (state, title, url) => navigations.push(url) },
  dispatchEvent: (event) => navigations.push(event.type),
};
// Imported after the globals it defines itself against.
const { EzGeyserLoadSheddingCard, REFRESH_MS } = await import(
  '../custom_components/ezgeyser/www/card/shedding-card.js'
);

const NOW = Date.parse('2026-12-08T10:13:00Z'); // A Tuesday; the shown days are Today, Mon 7 and Sun 6.
const at = (iso) => Date.parse(iso) / 1000;
const flush = () => new Promise((resolve) => setImmediate(resolve));

const BINARY = new Set(['load_shedding', 'burner_left', 'burner_right']);
// A geyser's entity IDs for the keys the card reads; `skip` leaves keys out, as an older integration does.
function geyser(device, prefix, skip = []) {
  const ids = Object.fromEntries(
    ['top', 'load_shedding', 'failed_ignitions', 'burner_left', 'burner_right']
      .filter((key) => !skip.includes(key))
      .map((key) => [key, `${BINARY.has(key) ? 'binary_sensor' : 'sensor'}.${prefix}_${FIELDS[key]}`]),
  );
  const entities = Object.fromEntries(
    Object.entries(ids).map(([key, id]) => [
      id,
      { entity_id: id, platform: 'ezgeyser', device_id: device, translation_key: FIELDS[key] },
    ]),
  );
  return { ids, entities };
}

const MASTER = geyser('master-device', 'master');
const KITCHEN = geyser('kitchen-device', 'kitchen');

// The design's three days: on Today a lit 6:48 – 6:58 AM and an ongoing one since 9:41 AM; on Mon 7 a lit 2:20 –
// 2:50 PM and a stopped 10:05 – 11:12 PM; Sun 6 none. 10 + 32 + 30 + 67 min = 2 h 19 min.
function history({ ids }) {
  return {
    [ids.load_shedding]: [
      { s: 'off', lu: at('2026-12-05T18:00:00Z') },
      { s: 'on', lu: at('2026-12-07T14:20:00Z') },
      { s: 'off', lu: at('2026-12-07T14:50:00Z') },
      { s: 'on', lu: at('2026-12-07T22:05:00Z') },
      { s: 'off', lu: at('2026-12-07T23:12:00Z') },
      { s: 'on', lu: at('2026-12-08T06:48:00Z') },
      { s: 'off', lu: at('2026-12-08T06:58:00Z') },
      { s: 'on', lu: at('2026-12-08T09:41:00Z') },
    ],
    [ids.failed_ignitions]: [
      { s: '90', lu: at('2026-12-05T18:00:00Z') },
      { s: '93', lu: at('2026-12-07T14:40:00Z') },
      { s: '100', lu: at('2026-12-07T23:02:00Z') },
      { s: '101', lu: at('2026-12-08T06:48:01Z') },
      { s: '104', lu: at('2026-12-08T10:01:10Z') },
    ],
    [ids.burner_left]: [
      { s: 'off', lu: at('2026-12-05T18:00:00Z') },
      { s: 'on', lu: at('2026-12-07T14:50:00Z') },
      { s: 'off', lu: at('2026-12-07T15:30:00Z') },
      { s: 'on', lu: at('2026-12-08T06:58:00Z') },
      { s: 'off', lu: at('2026-12-08T07:30:00Z') },
    ],
    [ids.burner_right]: [{ s: 'off', lu: at('2026-12-05T18:00:00Z') }],
  };
}

function states({ ids }, shedding = 'on') {
  const state = (s, iso) => ({ state: s, attributes: {}, last_changed: iso, last_updated: iso });
  return {
    [ids.top]: state('51.8', '2026-12-08T10:00:00Z'),
    [ids.load_shedding]: state(shedding, '2026-12-08T09:41:00Z'),
    [ids.failed_ignitions]: state('104', '2026-12-08T10:01:10Z'),
    [ids.burner_left]: state('off', '2026-12-08T07:30:00Z'),
    [ids.burner_right]: state('off', '2026-12-05T18:00:00Z'),
  };
}

// A card with a fake hass whose callWS answers `answer(message, call)` (default: the crafted history).
function setup({ device = MASTER, config = {}, answer, shedding = 'on' } = {}) {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  const calls = [];
  const listeners = {};
  const connection = {
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: (type, fn) => listeners[type] === fn && delete listeners[type],
  };
  const hass = {
    states: { ...states(MASTER, shedding), ...states(KITCHEN, 'off') },
    entities: { ...MASTER.entities, ...KITCHEN.entities },
    devices: {
      'master-device': { name: 'ezGeyser', name_by_user: 'Ground Flr - Master bath' },
      'kitchen-device': { name: 'Kitchen' },
    },
    locale: { language: 'en', time_zone: 'server', time_format: '12' },
    config: { time_zone: 'UTC' },
    themes: { darkMode: false },
    connection,
    callWS(message) {
      calls.push(message);
      return answer ? answer(message, calls.length) : Promise.resolve(history(device));
    },
  };
  const card = new EzGeyserLoadSheddingCard();
  card.setConfig({ device_id: 'master-device', ...config });
  card.hass = hass;
  const html = () => card.haCard.innerHTML;
  // The click handler, as if the user tapped the day button whose data-day is `key`.
  const tap = (key) =>
    card.haCard.listeners.click({
      target: { closest: (selector) => (selector === '[data-day]' ? { dataset: { day: key } } : null) },
    });
  return { card, hass, calls, listeners, html, tap };
}

const DAY_KEYS = ['2026-12-08', '2026-12-07', '2026-12-06'].map((d) => String(Date.parse(`${d}T00:00:00Z`)));
const [TODAY, MON, SUN] = DAY_KEYS;

afterEach(() => mock.timers.reset());

test('registers the element and its card picker entry', () => {
  assert.deepEqual(
    defined.map(([type]) => type),
    ['ezgeyser-load-shedding-card'],
  );
  assert.equal(defined[0][1], EzGeyserLoadSheddingCard);
  assert.deepEqual(
    window.customCards.find((c) => c.type === 'ezgeyser-load-shedding-card'),
    {
      type: 'ezgeyser-load-shedding-card',
      name: 'ezGeyser load shedding',
      description: 'Gas load shedding of one geyser over the last 3 days.',
      documentationURL: 'https://github.com/basghar/home-assistant-ezgeyser#gas-load-shedding-card',
      preview: true,
    },
  );
});

test('validates its configuration', () => {
  const card = new EzGeyserLoadSheddingCard();
  assert.throws(() => card.setConfig({}), /Select an ezGeyser device/);
  assert.throws(() => card.setConfig({ device_id: 5 }), /Select an ezGeyser device/);
  assert.throws(() => card.setConfig({ device_id: 'a', name: 3 }), /name/);
  assert.throws(() => card.setConfig({ device_id: 'a', theme: 'blue' }), /theme must be auto, light or dark/);
  for (const theme of ['auto', 'light', 'dark']) card.setConfig({ device_id: 'a', name: 'Bath', theme });
  // A card added before any geyser exists has an empty device; it asks for one.
  const t = setup({ config: { device_id: '' } });
  assert.match(t.html(), /Select a geyser in the card editor/);
  assert.equal(t.calls.length, 0);
});

test('the editor picks the geyser from ezGeyser devices first; the picker preselects the first', () => {
  const form = EzGeyserLoadSheddingCard.getConfigForm();
  assert.deepEqual(form.schema[0], {
    name: 'device_id',
    required: true,
    selector: { device: { filter: [{ integration: 'ezgeyser' }] } },
  });
  assert.deepEqual(
    form.schema.map((field) => field.name),
    ['device_id', 'name', 'theme'],
  );
  assert.deepEqual(form.schema[2].selector.select.options, ['auto', 'light', 'dark']);
  assert.equal(form.computeLabel({ name: 'device_id' }), 'Geyser');
  const other = { 'light.x': { entity_id: 'light.x', platform: 'hue', device_id: 'hue-device' } };
  assert.deepEqual(EzGeyserLoadSheddingCard.getStubConfig({ entities: { ...other, ...KITCHEN.entities } }), {
    device_id: 'kitchen-device',
  });
  assert.deepEqual(EzGeyserLoadSheddingCard.getStubConfig({ entities: other }), { device_id: '' });
  const card = new EzGeyserLoadSheddingCard();
  assert.deepEqual(card.getGridOptions(), { columns: 12, rows: 'auto', min_columns: 12 });
  assert.equal(typeof card.getCardSize(), 'number');
});

test('loads the history once, then shows the header, badge, three days and the total', async () => {
  const t = setup();
  assert.match(t.html(), /Loading the last 3 days/);
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].type, 'history/history_during_period');
  assert.deepEqual(t.calls[0].entity_ids, [
    MASTER.ids.load_shedding,
    MASTER.ids.failed_ignitions,
    MASTER.ids.burner_left,
    MASTER.ids.burner_right,
  ]);
  await flush();
  const html = t.html();
  assert.match(html, /<h2 class="title">Gas load shedding<\/h2>/);
  assert.match(html, />Ground Flr - Master bath</);
  assert.match(
    html,
    /<span class="badge" role="img" aria-label="Load shedding" title="Load shedding"><svg[^>]*aria-hidden="true"><path d="M12 10\.941[^"]*M4 4l16 16"\/><\/svg>/,
  );
  assert.match(html, /<span>Load shedding<\/span>/);
  assert.deepEqual(
    [...html.matchAll(/class="day-label[^"]*">([^<]+)</g)].map((m) => m[1]),
    ['Today', 'Mon 7', 'Sun 6'],
  );
  assert.match(html, /class="day-label today">Today</);
  // Real buttons, closed at first, each naming its list and saying the day in words.
  const buttons = [...html.matchAll(/<button type="button" class="day-button"[^>]*>/g)].map((m) => m[0]);
  assert.equal(buttons.length, 3);
  for (const [i, key] of DAY_KEYS.entries()) {
    assert.match(buttons[i], new RegExp(`data-day="${key}" aria-expanded="false" aria-controls="episodes-${key}"`));
  }
  assert.match(buttons[0], /aria-label="Today, 2 load shedding episodes, 42 minutes without gas"/);
  assert.match(buttons[2], /aria-label="Sun 6, no load shedding"/);
  assert.equal([...html.matchAll(/<div class="episodes" id="episodes-\d+" hidden>/g)].length, 3);
  assert.equal([...html.matchAll(/<span class="strip" aria-hidden="true">/g)].length, 3);
  // Today's strip: the now marker at 10:13 and the future hatched, an ongoing band and the lit dot.
  assert.match(html, /<span class="future" style="width: 57\.43%"><\/span>/);
  assert.match(html, /<span class="now" style="left: 42\.57%"><\/span>/);
  assert.match(html, /<span class="band ongoing" style="left: 40\.35%; width: [\d.]+%"><\/span>/);
  assert.match(html, /<span class="dot" style="left: 29\.03%"><\/span>/);
  assert.match(html, /<div class="axis" aria-hidden="true">.*>12 AM<.*>6 AM<.*>Noon<.*>6 PM<.*>12 AM</);
  assert.match(html, /<div class="total"><strong>2 h 19 min<\/strong> without gas · 3 days<\/div>/);
  // The footer's History button opens the details window.
  assert.match(
    html,
    /<div class="footer"><div class="total">.*<\/div><button type="button" class="history-button" data-action="history" aria-haspopup="dialog">History<svg class="history-icon"[^>]*><path d="M9 6l6 6l-6 6"\/><\/svg><\/button><\/div><\/div>$/,
  );
  assert.equal(t.card.dark, false);
});

test('one day opens at a time; tapping it again closes it; keyboard focus stays on its button', async () => {
  const t = setup();
  await flush();
  const expanded = () => [...t.html().matchAll(/aria-expanded="(\w+)"/g)].map((m) => m[1]);
  const open = () => [...t.html().matchAll(/<div class="episodes" id="episodes-(\d+)">/g)].map((m) => m[1]);

  t.tap(TODAY);
  assert.deepEqual(expanded(), ['true', 'false', 'false']);
  assert.deepEqual(open(), [TODAY]);
  const today = t.html().split(`id="episodes-${TODAY}"`)[1].split('</div></div><div class="day">')[0];
  assert.match(today, /<div class="range">9:41 AM – now<\/div><div class="summary">3 tries so far · all failed</);
  assert.match(today, /<div class="duration">32 min<\/div><span class="outcome ongoing"><svg[^>]*>.*<\/svg>Ongoing/);
  assert.match(today, /6:48 – 6:58 AM<\/div><div class="summary">2 tries · 1 failed</);
  assert.ok(today.indexOf('9:41 AM') < today.indexOf('6:48'), 'newest first');

  t.tap(MON);
  assert.deepEqual(expanded(), ['false', 'true', 'false']);
  assert.match(t.html(), /10:05 – 11:12 PM<\/div><div class="summary">7 tries · all failed</);
  assert.match(t.html(), /1 h 7 min<\/div><span class="outcome stopped">.*Stopped trying/);
  t.tap(MON);
  assert.deepEqual(expanded(), ['false', 'false', 'false']);
  t.tap(SUN);
  assert.match(t.html(), new RegExp(`id="episodes-${SUN}"><div class="empty">No load shedding this day</div>`));

  // A re-render (the next minute) keeps the open day and puts focus back on the focused button.
  t.card.shadowRoot.activeElement = { dataset: { day: SUN } };
  mock.timers.tick(60 * 1000);
  t.card.hass = { ...t.hass };
  assert.deepEqual(open(), [SUN]);
  assert.equal(t.card.haCard.focused, `[data-day="${SUN}"]`);
});

test('renders only when what it shows changed; follows live states and the dark theme', async () => {
  const t = setup({ shedding: 'off' });
  await flush();
  assert.doesNotMatch(t.html(), /class="badge"/);
  const writes = t.card.haCard.writes;
  t.card.hass = { ...t.hass, states: { ...t.hass.states } };
  assert.equal(t.card.haCard.writes, writes, 'an unrelated hass update does not render');

  t.card.hass = {
    ...t.hass,
    states: {
      ...t.hass.states,
      [MASTER.ids.load_shedding]: { state: 'on', last_changed: '2026-12-08T10:13:00Z' },
    },
  };
  assert.match(t.html(), /<span>Load shedding<\/span>/);
  assert.equal(t.calls.length, 1, 'live states need no new fetch');

  t.card.hass = { ...t.hass, themes: { darkMode: true } };
  assert.equal(t.card.dark, true);
  t.card.setConfig({ device_id: 'master-device', theme: 'light' });
  assert.equal(t.card.dark, false);
});

test('missing entities explain the version or disabled entities, without a fetch', () => {
  const old = geyser('old-device', 'old', ['load_shedding', 'failed_ignitions']);
  const t = setup({ config: { device_id: 'old-device' } });
  t.card.hass = { ...t.hass, entities: { ...t.hass.entities, ...old.entities } };
  assert.match(t.html(), /ezGeyser Direct 0\.7\.0 or later/);
  assert.match(t.html(), /disabled/);
  assert.equal(t.calls.length, 0);
  assert.doesNotMatch(t.html(), /class="days"/);
});

test('a failed history request says the history is unavailable', async () => {
  const t = setup({ answer: () => Promise.reject(new Error('Unauthorized')) });
  await flush();
  assert.match(t.html(), /History unavailable/);
  assert.doesNotMatch(t.html(), /class="footer"/);
  const thrown = setup({
    answer: () => {
      throw new Error('not connected');
    },
  });
  await flush();
  assert.match(thrown.html(), /History unavailable/);
});

test('a reply for the previous geyser is dropped after the device changes', async () => {
  const pending = [];
  const t = setup({ answer: (message) => new Promise((resolve) => pending.push({ message, resolve })) });
  t.card.setConfig({ device_id: 'kitchen-device' });
  assert.equal(pending.length, 2);
  assert.ok(pending[1].message.entity_ids.every((id) => id.includes('kitchen')));
  pending[0].resolve(history(MASTER));
  await flush();
  assert.match(t.html(), /Loading/);
  assert.match(t.html(), />Kitchen</);
  pending[1].resolve({});
  await flush();
  assert.match(t.html(), /No load shedding · 3 days/);
  assert.doesNotMatch(t.html(), /class="band/);
});

test('refetches every 15 minutes, at midnight and on reconnect while connected; clears timers when removed', async () => {
  const t = setup();
  await flush();
  t.card.connectedCallback();
  assert.equal(typeof t.listeners.ready, 'function');
  assert.equal(t.calls.length, 1);

  // The minute tick moves the now marker without a fetch.
  mock.timers.tick(60 * 1000);
  assert.match(t.html(), /<span class="now" style="left: 42\.64%">/);
  assert.equal(t.calls.length, 1);

  mock.timers.tick(REFRESH_MS);
  assert.equal(t.calls.length, 2);
  await flush();

  t.listeners.ready();
  assert.equal(t.calls.length, 3);
  await flush();

  // Midnight: the new day needs a new window.
  mock.timers.tick(Date.parse('2026-12-09T00:00:00Z') - Date.now());
  await flush();
  const last = t.calls[t.calls.length - 1];
  assert.equal(last.start_time, '2026-12-06T18:00:00.000Z');
  assert.match(t.html(), /class="day-label[^"]*">Tue 8</);

  t.card.disconnectedCallback();
  assert.equal(t.listeners.ready, undefined);
  const calls = t.calls.length;
  const writes = t.card.haCard.writes;
  mock.timers.tick(2 * REFRESH_MS);
  assert.equal(t.calls.length, calls);
  assert.equal(t.card.haCard.writes, writes);
});

// The details window

// A click target inside a window: closest() finds it for its own data attributes, e.g. hit({ 'data-preset': 'month' }).
function hit(attributes, more = {}) {
  const dataset = Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => [
      name.replace(/^data-/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase()),
      value,
    ]),
  );
  const element = { dataset, ...more };
  return {
    ...element,
    closest(selector) {
      const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(selector) || [];
      return name in attributes && (value === undefined || attributes[name] === value) ? element : null;
    },
  };
}

// Opens the details window from the footer, after the overview loaded.
async function openWindow(options) {
  const t = setup(options);
  await flush();
  t.card.haCard.listeners.click({ target: hit({ 'data-action': 'history' }) });
  const click = (attributes, more) => t.card.window.listeners.click({ target: hit(attributes, more) });
  const controls = () => t.card.controls.html;
  const content = () => t.card.content.html;
  return { ...t, click, controls, content };
}

// `count` lit 10-minute episodes at noon, one a day back from today (Dec 8), each one failed try then a flame.
function everyDay({ ids }, count) {
  const shedding = [{ s: 'off', lu: at('2026-10-01T00:00:00Z') }];
  const burner = [{ s: 'off', lu: at('2026-10-01T00:00:00Z') }];
  for (let i = count - 1; i >= 0; i--) {
    const noon = Date.parse('2026-12-08T08:00:00Z') - i * 86400000;
    shedding.push({ s: 'on', lu: noon / 1000 }, { s: 'off', lu: noon / 1000 + 600 });
    burner.push({ s: 'on', lu: noon / 1000 + 601 }, { s: 'off', lu: noon / 1000 + 1800 });
  }
  return { [ids.load_shedding]: shedding, [ids.burner_left]: burner, [ids.burner_right]: burner.slice(0, 1) };
}

const WEEK_START = '2026-12-01T18:00:00.000Z'; // Dec 2 midnight, less the 6 hours lookback.

test('History opens the full-screen window on 7 days: loading, then the tiles, strips, legend and episodes', async () => {
  let reply;
  const t = await openWindow({
    answer: (message, n) => (n === 1 ? Promise.resolve(history(MASTER)) : new Promise((resolve) => (reply = resolve))),
  });
  assert.equal(t.card.window.open, true);
  assert.equal(t.calls.length, 2, 'its own fetch');
  assert.equal(t.calls[1].start_time, WEEK_START);
  assert.equal(t.calls[1].end_time, new Date(NOW).toISOString());
  assert.match(t.content(), /<p class="window-message" role="status">Loading the history…<\/p>/);
  const controls = t.controls();
  assert.match(controls, /<h2 class="title" id="history-title">Gas load shedding<\/h2>/);
  assert.match(controls, />Ground Flr - Master bath</);
  // The close button on the title row, and no Load shedding badge (the flag is on; the card itself keeps its badge).
  assert.match(
    controls,
    /<div class="head"><div class="titles">.*<\/div><button type="button" class="close-button" data-close data-key="close" aria-label="Close">.*<\/button><\/div><div class="range-picker">/,
  );
  assert.doesNotMatch(controls, /badge|Load shedding</);
  assert.match(t.html(), /<span class="badge" role="img" aria-label="Load shedding"/);
  assert.match(controls, /<div class="presets" role="group" aria-label="Date range">/);
  assert.deepEqual(
    [...controls.matchAll(/data-preset="(\w+)"[^>]*aria-pressed="(\w+)"[^>]*>([^<]+)</g)].map((m) => m.slice(1)),
    [
      ['today', 'false', 'Today'],
      ['week', 'true', '7 days'],
      ['month', 'false', '30 days'],
      ['custom', 'false', 'Custom'],
    ],
  );
  assert.match(controls, /aria-label="Previous range">/);
  assert.match(controls, /aria-label="Next range" disabled>/);
  assert.match(controls, /<div class="range-label">Wed, Dec 2 – Tue, Dec 8<\/div>/);
  assert.doesNotMatch(controls, /class="custom"/);

  reply(history(MASTER));
  await flush();
  const content = t.content();
  assert.match(content, /<span class="notice-title">History starts Sat, Dec 5\.<\/span> Older days/);
  assert.deepEqual(
    [
      ...content.matchAll(
        /<div class="tile-label">([^<]+)<\/div><div class="tile-value">([^<]+)<\/div><div class="tile-sub">([^<]+)</g,
      ),
    ].map((m) => m.slice(1)),
    [
      ['Episodes', '4', '1 ongoing'],
      ['Tries', '16', '14 failed · 2 lit'],
      ['Without gas', '2 h 19 min', 'since Dec 5'],
      ['Longest', '1 h 7 min', 'Mon, Dec 7'],
    ],
  );
  assert.deepEqual(
    [...content.matchAll(/<span class="strip-day[^"]*">([^<]+)<\/span>.*?<span class="strip-tries">([^<]+)</g)].map(
      (m) => m.slice(1).join(' '),
    ),
    ['Today 5 tries', 'Mon 7 11 tries', 'Sun 6 —', 'Sat 5 —', 'Fri 4 —', 'Thu 3 —', 'Wed 2 —'],
  );
  assert.match(
    content,
    /<div class="strip-row" role="img" aria-label="Today, 2 load shedding episodes, 42 minutes without gas, 5 tries">/,
  );
  assert.match(content, /<span class="now" style="left: 42\.57%">/);
  assert.match(content, /<div class="legend">.*Without gas.*Flame lit.*swatch-ongoing"><\/span>Ongoing<\/span><\/div>/);
  const rows = [
    ...content.matchAll(/<button type="button" class="episode-row" data-episode="(\d+)"[^>]*aria-haspopup="dialog">/g),
  ];
  assert.equal(rows.length, 4);
  assert.match(
    content,
    /<span class="episode-when">Today<span class="episode-inline"> · 9:41 AM – now<\/span><\/span><span class="episode-time">9:41 AM – now<\/span><span class="episode-summary">3 tries so far · all failed</,
  );
  assert.match(
    content,
    /Mon, Dec 7<span class="episode-inline"> · 10:05 – 11:12 PM<.*1 h 7 min<\/span><span class="outcome stopped">/,
  );
  assert.doesNotMatch(content, /Show all/);
});

test('closing the window drops its data and any reply, and puts focus back on the History button', async () => {
  const pending = [];
  const t = await openWindow({
    answer: (message, n) => (n === 1 ? Promise.resolve(history(MASTER)) : new Promise((r) => pending.push(r))),
  });
  t.click({ 'data-close': '' });
  assert.equal(t.card.window.open, false);
  assert.equal(t.content(), '');
  assert.equal(t.controls(), '');
  assert.equal(t.card.haCard.focused, '[data-action="history"]');
  pending[0](history(MASTER));
  await flush();
  assert.equal(t.content(), '', 'a reply after closing is dropped');
  // No refresh while closed.
  mock.timers.tick(REFRESH_MS);
  assert.equal(t.calls.filter((c) => c.start_time === WEEK_START).length, 1);
  // Open again: 7 days again, a new fetch.
  t.card.haCard.listeners.click({ target: hit({ 'data-action': 'history' }) });
  assert.equal(t.card.window.open, true);
  assert.match(t.controls(), /data-preset="week"[^>]*aria-pressed="true"/);
});

test('presets and arrows fetch their range; a reply for an earlier range is ignored', async () => {
  const pending = [];
  const t = await openWindow({
    shedding: 'off',
    answer: (message, n) =>
      n === 1 ? Promise.resolve(history(MASTER)) : new Promise((resolve) => pending.push({ message, resolve })),
  });
  t.click({ 'data-preset': 'month' });
  assert.equal(pending.length, 2);
  assert.equal(pending[1].message.start_time, '2026-11-08T18:00:00.000Z');
  assert.match(t.controls(), /data-preset="month"[^>]*aria-pressed="true"/);
  assert.match(t.controls(), /Mon, Nov 9 – Tue, Dec 8/);
  // The week's late reply is dropped; the window still loads the month.
  pending[0].resolve(everyDay(MASTER, 3));
  await flush();
  assert.match(t.content(), /Loading the history/);
  pending[1].resolve(everyDay(MASTER, 30));
  await flush();
  assert.match(t.content(), /<div class="tile-value">30<\/div>/);

  // Previous: the 30 days before, with Next enabled; Next comes back to today.
  t.click({ 'data-shift': '-1' });
  assert.equal(pending[2].message.start_time, '2026-10-09T18:00:00.000Z');
  assert.match(t.controls(), /Sat, Oct 10 – Sun, Nov 8/);
  assert.match(t.controls(), /aria-label="Next range">/);
  assert.match(t.controls(), /data-preset="month"[^>]*aria-pressed="true"/);
  t.click({ 'data-shift': '1' });
  assert.equal(pending[3].message.start_time, '2026-11-08T18:00:00.000Z');
  assert.match(t.controls(), /aria-label="Next range" disabled>/);
  // A disabled Next and the selected range again fetch nothing.
  t.click({ 'data-shift': '1' }, { disabled: true });
  t.click({ 'data-preset': 'month' });
  assert.equal(pending.length, 4);
  t.click({ 'data-preset': 'today' });
  assert.equal(pending[4].message.start_time, '2026-12-07T18:00:00.000Z');
  assert.match(t.controls(), /<div class="range-label">Tue, Dec 8<\/div>/);
});

test('30 days: bars on a round scale, the date axis, the hatched days without history, and Show all', async () => {
  const t = await openWindow({
    shedding: 'off',
    answer: (message, n) => Promise.resolve(n === 1 ? history(MASTER) : everyDay(MASTER, 8)),
  });
  t.click({ 'data-preset': 'month' });
  await flush();
  const content = t.content();
  assert.doesNotMatch(content, /class="strip-row"/);
  assert.match(content, /<h3 class="section-title">By day<\/h3><div class="section-note">Time without gas<\/div>/);
  const bars = [
    ...content.matchAll(/<div class="(bar[^"]*)" style="height: ([\d.]+%)" role="img" aria-label="([^"]+)">/g),
  ];
  assert.equal(bars.length, 30);
  assert.deepEqual(bars[29].slice(1), ['bar', '16.67%', 'Today, 10 minutes without gas']);
  assert.match(
    content,
    /<div class="bars-scale" aria-hidden="true"><span style="top: -7px">1 h<\/span><span style="top: 41px">0\.5 h<\/span>/,
  );
  assert.match(content, /<div class="bars-axis">.*>Nov 9<.*>Dec 8<\/span><\/div>/);
  assert.doesNotMatch(content, /class="legend"/, 'the bars have no legend in the design');
  // Six episodes, then the rest on request; focus moves to the first newly shown one.
  assert.equal([...content.matchAll(/class="episode-row"/g)].length, 6);
  assert.match(
    content,
    /<button type="button" class="show-all" data-show-all data-key="show-all">Show all 8 episodes<\/button>/,
  );
  t.card.shadowRoot.activeElement = { dataset: { key: 'show-all' } };
  t.click({ 'data-show-all': '' });
  assert.equal([...t.content().matchAll(/class="episode-row"/g)].length, 8);
  assert.doesNotMatch(t.content(), /Show all/);
  assert.match(t.card.content.focused, /^\[data-episode="\d+"\]$/);

  // History that starts inside the range: the notice, and those days hatched with "No history".
  const late = setup(); // Its history starts on Dec 5.
  await flush();
  late.card.haCard.listeners.click({ target: hit({ 'data-action': 'history' }) });
  late.card.window.listeners.click({ target: hit({ 'data-preset': 'month' }) });
  await flush();
  assert.match(late.card.content.html, /<span class="notice-title">History starts Sat, Dec 5\.<\/span>/);
  assert.match(
    late.card.content.html,
    /<div class="no-history" style="width: calc\(86\.67% - 2px\)" aria-hidden="true"><span>No history<\/span>/,
  );
});

test('the custom range panel: the dates as typed, Cancel, and Show fetching the range', async () => {
  const t = await openWindow();
  await flush();
  const pressed = () => [...t.controls().matchAll(/data-preset="(\w+)"[^>]*aria-pressed="true"/g)].map((m) => m[1]);
  assert.deepEqual(pressed(), ['week']);
  t.click({ 'data-preset': 'custom' });
  let controls = t.controls();
  // Open, Custom shows pressed and the others not, as the design's Custom board.
  assert.deepEqual(pressed(), ['custom']);
  assert.match(
    controls,
    /data-preset="custom"[^>]*aria-pressed="true" aria-expanded="true" aria-controls="custom-range"/,
  );
  assert.match(controls, /<div class="custom" id="custom-range" role="group" aria-label="Custom range">/);
  assert.match(
    controls,
    /<label class="field">From<input type="date" name="from" data-key="from" value="2026-12-02" max="2026-12-08" min="2026-12-05">/,
  );
  assert.match(controls, /name="to" data-key="to" value="2026-12-08"/);
  assert.match(controls, /<div class="custom-hint">History is available from Sat, Dec 5\.<\/div>/);
  assert.match(controls, /data-custom="cancel"[^>]*>Cancel<.*data-custom="show"[^>]*>Show</);

  // Cancel closes it without a fetch.
  const calls = t.calls.length;
  t.click({ 'data-custom': 'cancel' });
  assert.doesNotMatch(t.controls(), /class="custom"/);
  assert.equal(t.calls.length, calls);
  assert.deepEqual(pressed(), ['week'], "Cancel brings back the range's preset");
  // Tapping Custom again closes the panel the same way.
  t.click({ 'data-preset': 'custom' });
  t.click({ 'data-preset': 'custom' });
  assert.deepEqual(pressed(), ['week']);

  // Typed dates survive a re-render, and Show asks for that range (reversed dates are swapped).
  t.click({ 'data-preset': 'custom' });
  t.card.window.listeners.input({ target: { name: 'from', value: '2026-12-07' } });
  t.card.window.listeners.change({ target: { name: 'to', value: '2026-12-05' } });
  t.click({ 'data-custom': 'show' });
  assert.equal(t.calls.length, calls + 1);
  assert.equal(t.calls[t.calls.length - 1].start_time, '2026-12-04T18:00:00.000Z');
  assert.equal(t.calls[t.calls.length - 1].end_time, '2026-12-08T00:00:00.000Z');
  controls = t.controls();
  assert.doesNotMatch(controls, /class="custom"/);
  assert.match(controls, /data-preset="custom"[^>]*aria-pressed="true"/);
  assert.match(controls, /Sat, Dec 5 – Mon, Dec 7/);
  assert.match(controls, /aria-label="Next range">/);
});

test('the episode window: a row opens it; History navigates and closes both; Close returns focus to the row', async () => {
  const t = await openWindow();
  await flush();
  const key = String(Date.parse('2026-12-07T22:05:00Z'));
  t.click({ 'data-episode': key });
  assert.equal(t.card.episode.open, true);
  const sheet = t.card.episode.html;
  assert.match(
    sheet,
    /<h2 class="episode-title" id="episode-title">Load shedding episode<\/h2><div class="episode-subtitle">Ground Flr - Master bath · Mon, Dec 7<\/div>/,
  );
  assert.match(sheet, /<dt>Started<\/dt><dd>10:05 PM · first try failed<\/dd>/);
  assert.match(sheet, /<dt>Ended<\/dt><dd>11:12 PM<span class="outcome stopped">.*Stopped trying<\/span><\/dd>/);
  assert.match(sheet, /<dt>Lasted<\/dt><dd>1 h 7 min<\/dd>/);
  assert.match(sheet, /<div class="fact with-chips"><dt>Tries<\/dt><dd>7 · all failed<\/dd>/);
  assert.equal([...sheet.matchAll(/<li class="try failed">/g)].length, 1);
  assert.match(sheet, /After each failed try the geyser waits 10 minutes/);
  assert.match(
    sheet,
    /data-episode-history>History<\/button><button type="button" class="tonal-button" data-close-episode>Close</,
  );

  // Close (or Esc, which closes the dialog natively): focus goes back to the row.
  t.card.episode.listeners.click({ target: hit({ 'data-close-episode': '' }) });
  assert.equal(t.card.episode.open, false);
  assert.equal(t.card.window.open, true);
  assert.equal(t.card.content.focused, `[data-episode="${key}"]`);

  // History: Home Assistant's History page for the episode, ±15 min; both windows close.
  t.click({ 'data-episode': key });
  navigations.length = 0;
  t.card.episode.listeners.click({ target: hit({ 'data-episode-history': '' }) });
  assert.equal(t.card.episode.open, false);
  assert.equal(t.card.window.open, false);
  const url = new URL(navigations[0], 'http://ha');
  assert.equal(url.pathname, '/history');
  assert.equal(
    url.searchParams.get('entity_id'),
    [MASTER.ids.load_shedding, MASTER.ids.burner_left, MASTER.ids.burner_right].join(','),
  );
  assert.equal(url.searchParams.get('start_date'), '2026-12-07T21:50:00.000Z');
  assert.equal(navigations[1], 'location-changed');
});

test('while open: a minute re-renders only a changed part, live states follow today, a refresh every 15 minutes', async () => {
  const t = await openWindow({ shedding: 'on' });
  await flush();
  t.card.connectedCallback();
  const writes = { controls: t.card.controls.writes, content: t.card.content.writes };
  t.card.hass = { ...t.hass, states: { ...t.hass.states } };
  assert.equal(t.card.content.writes, writes.content, 'an unrelated update writes nothing');
  // The next minute moves the now marker and the ongoing duration; the controls stay as they are.
  mock.timers.tick(60 * 1000);
  assert.equal(t.card.controls.writes, writes.controls);
  assert.equal(t.card.content.writes, writes.content + 1);
  assert.match(t.content(), /<span class="now" style="left: 42\.64%">/);
  assert.match(t.content(), /33 min/);
  // The flag goes off: the live state ends the episode without a fetch; the badge goes.
  const calls = t.calls.length;
  t.card.hass = {
    ...t.hass,
    states: { ...t.hass.states, [MASTER.ids.load_shedding]: { state: 'off', last_changed: '2026-12-08T10:14:00Z' } },
  };
  assert.equal(t.calls.length, calls);
  assert.doesNotMatch(t.html(), /class="badge"/);
  // The retry after the last wait gets two minutes to light; then it stopped trying.
  mock.timers.tick(3 * 60 * 1000);
  assert.match(t.content(), /<div class="tile-value">4<\/div><div class="tile-sub">2 lit · 2 stopped</);
  // 15 minutes on: the same range again (keeping what it shows until the reply).
  mock.timers.tick(REFRESH_MS);
  const refetch = t.calls.filter((c) => c.start_time === WEEK_START);
  assert.equal(refetch.length, 2);
  assert.doesNotMatch(t.content(), /Loading/);
});

test('the window says when its history is unavailable', async () => {
  const t = await openWindow({
    answer: (message, n) => (n === 1 ? Promise.resolve(history(MASTER)) : Promise.reject(new Error('Unauthorized'))),
  });
  await flush();
  assert.match(t.content(), /<p class="window-message" role="status">History unavailable\./);
  assert.match(t.controls(), /class="presets"/, 'the range can still change');
});

test('the layout follows the window width: wide from 720 px, narrow under 360 px', async () => {
  const t = await openWindow();
  await flush();
  const style = t.card.shadowRoot.innerHTML;
  assert.match(style, /<dialog class="history" aria-labelledby="history-title">/);
  assert.match(style, /<dialog class="episode-window" aria-labelledby="episode-title">/);
  assert.match(style, /\.frame \{\s*container: history \/ inline-size;\s*max-width: 1200px;/);
  const wide = style.split('@container history (min-width: 720px) {')[1].split('\n}\n')[0];
  // Wide: the presets on the left and the range arrows on the right of one row, wrapping when tight.
  assert.match(wide, /\.range-picker \{\s*flex-direction: row;\s*flex-wrap: wrap;[^}]*justify-content: space-between;/);
  assert.match(wide, /\.presets \{\s*flex: 0 1 440px;\s*min-width: 280px;/);
  assert.match(wide, /\.stepper \{\s*flex: none;\s*min-width: 260px;/);
  assert.match(style, /\.close-button \{\s*flex: none;\s*width: 44px;\s*height: 44px;\s*margin-right: -10px;/);
  assert.match(wide, /\.tiles \{\s*flex: 1 1 100%;\s*grid-template-columns: repeat\(auto-fit, minmax\(160px, 1fr\)\)/);
  assert.match(wide, /\.chart \{\s*flex: 1\.4 1 440px;/);
  assert.match(wide, /\.episode-list \{\s*flex: 1 1 340px;/);
  const narrow = style.split('@container history (max-width: 359px) {')[1].split('\n}\n')[0];
  assert.match(narrow, /\.episode-inline, \.hours-end-label \{\s*display: none;/);
  assert.match(narrow, /\.episode-time \{\s*display: block;/);
  assert.match(narrow, /\.tile-value \{\s*font-size: 18px;/);
  assert.match(narrow, /\.strip-day, \.hours-start \{\s*width: 44px;/);
  // The markup holds both row forms and both axis ends; the stylesheet picks.
  assert.match(t.content(), /class="episode-inline"/);
  assert.match(t.content(), /class="episode-time"/);
  assert.equal([...t.content().matchAll(/class="hours-end-label"/g)].length, 2);
});

// The time-of-day filter

// The slider over the strips as the fake content finds it: `width` pixels wide from x = 100.
function withSlider(t, width = 720) {
  const content = t.card.content;
  const find = content.querySelector.bind(content);
  content.querySelector = (selector) =>
    selector === '[data-time-filter]'
      ? content.html.includes('data-time-filter')
        ? { getBoundingClientRect: () => ({ left: 100, width }) }
        : null
      : find(selector);
  // Pointer events at a time of day: x for `minutes` after midnight.
  const pointer = (type, minutes, more = {}) => {
    const event = {
      pointerId: 7,
      button: 0,
      clientX: 100 + (minutes / 1440) * width,
      prevented: false,
      preventDefault: () => (event.prevented = true),
      target: {
        closest: (selector) =>
          selector === '[data-time-filter]'
            ? { focus: () => (t.focusedSlider = true), getBoundingClientRect: () => ({ left: 100, width }) }
            : null,
      },
      ...more,
    };
    t.card.window.listeners[type](event);
    return event;
  };
  const key = (name, shiftKey = false) => {
    const event = {
      key: name,
      shiftKey,
      prevented: false,
      preventDefault: () => (event.prevented = true),
      target: { closest: (selector) => (selector === '[data-time-filter]' ? {} : null) },
    };
    t.card.window.listeners.keydown(event);
    return event;
  };
  return { pointer, key };
}

const valueText = (content) => /aria-valuetext="([^"]+)"/.exec(content)?.[1].replace(/ /g, ' ');

test('the strips have the time-of-day slider and the hint; bars have neither', async () => {
  const t = await openWindow();
  await flush();
  const content = t.content();
  assert.match(
    content,
    /<div class="filter-head"><span class="filter-hint"><svg class="filter-hint-icon"[^>]*><path d="M4 12h16M7 9l-3 3l3 3M17 9l3 3l-3 3"\/><\/svg>Drag across the days to filter by time of day<\/span><\/div>/,
  );
  assert.match(
    content,
    /<div class="filter-rows">(<div class="strip-row".*?<\/div>){7}<div class="filter-area" role="slider" tabindex="0" data-time-filter data-key="time-filter" aria-label="Time of day filter" aria-valuemin="0" aria-valuemax="1440" aria-valuenow="0" aria-valuetext="No time filter"><\/div><\/div><div class="hours"/,
  );
  assert.match(content, /<div class="section-note">Newest first<\/div>/);
  assert.doesNotMatch(content, /Filtered time|filter-window|filter-chip|filter-summary/);
  t.click({ 'data-preset': 'month' });
  await flush();
  assert.doesNotMatch(t.content(), /data-time-filter|filter-head/);
});

test('the keyboard sets the filter: the pill, faded strips, Filtered time, the chip, the summary and the matches', async () => {
  const t = await openWindow();
  await flush();
  const { key } = withSlider(t);
  // Without a filter Escape is left to the window (it closes), and an arrow starts an hour at noon.
  assert.equal(key('Escape').prevented, false);
  assert.equal(key('ArrowRight').prevented, true);
  assert.equal(valueText(t.content()), 'Showing episodes between 12:00 – 1:00 PM');
  // On to 9:45 – 11:00 PM: Page Up an hour at a time, then the arrows, then Shift for the end edge.
  for (let i = 0; i < 9; i++) key('PageUp');
  key('ArrowRight');
  key('ArrowRight');
  key('ArrowRight');
  key('ArrowRight', true);
  const content = t.content();
  assert.equal(valueText(content), 'Showing episodes between 9:45 – 11:00 PM');
  assert.match(content, /aria-valuenow="1305"/);
  assert.match(
    content,
    /<span class="filter-pill-row" aria-hidden="true"><span style="flex: 0 [\d.]+ 93\.23%"><\/span><span class="filter-pill">9:45 – 11:00 PM<\/span><span style="flex: 0 [\d.]+ 6\.77%"><\/span><\/span>/,
  );
  assert.match(
    content,
    /<span class="filter-window" style="left: 90\.63%; width: 5\.21%"><span class="filter-handle start"><\/span><span class="filter-handle end"><\/span><\/span>/,
  );
  // Only Monday's 10:05 – 11:12 PM is inside: the rest fade, flame dots too.
  assert.match(content, /<span class="band ongoing dim"/);
  assert.match(content, /<span class="dot dim" style="left: 29\.03%">/);
  assert.equal([...content.matchAll(/<span class="band"/g)].length, 1);
  assert.match(content, /<span class="key"><span class="swatch swatch-filter"><\/span>Filtered time<\/span><\/div>/);
  assert.match(
    content,
    /<button type="button" class="filter-chip" data-clear-filter data-key="clear-filter" aria-label="Clear time filter 9:45 – 11:00 PM">9:45 – 11:00 PM<svg class="filter-chip-icon"/,
  );
  assert.doesNotMatch(content, /Newest first/);
  assert.match(
    content,
    /<div class="filter-summary" role="status"><div class="filter-summary-title">1 episode on 1 day<\/div><div class="filter-summary-text">1 h 7 min without gas · started at 10:05 PM<\/div><\/div>/,
  );
  assert.deepEqual(
    [...content.matchAll(/data-episode="(\d+)"/g)].map((m) => Number(m[1])),
    [Date.parse('2026-12-07T22:05:00Z')],
  );
  // The tiles stay the whole range's.
  assert.match(content, /<div class="tile-value">4<\/div>/);
  // Escape (or Delete, or Backspace) clears it, and keeps the window open.
  const escape = key('Escape');
  assert.equal(escape.prevented, true);
  assert.equal(t.card.window.open, true);
  assert.equal(valueText(t.content()), 'No time filter');
  key('ArrowLeft');
  assert.equal(key('Delete').prevented, true);
  key('ArrowLeft');
  key('Backspace');
  assert.match(t.content(), /Newest first/);
  // Keys elsewhere in the window are not the slider's.
  t.card.window.listeners.keydown({ key: 'ArrowRight', shiftKey: false, target: { closest: () => null } });
  assert.equal(valueText(t.content()), 'No time filter');
});

test('a drag sets the filter through re-renders, keeping the pointer and focus; a tap clears it', async () => {
  const t = await openWindow();
  await flush();
  const { pointer } = withSlider(t);
  // The slider is focused (the card puts focus back on it after each write of the content).
  t.card.shadowRoot.activeElement = { dataset: { key: 'time-filter' } };
  const down = pointer('pointerdown', 1237);
  assert.equal(down.prevented, true);
  assert.equal(t.focusedSlider, true);
  assert.equal(t.card.window.captured, 7, 'the window, which stays, captures the pointer');
  const writes = t.card.content.writes;
  for (let m = 1245; m <= 1352; m += 4) pointer('pointermove', m);
  assert.ok(t.card.content.writes > writes, 'each change writes the content');
  assert.equal(t.card.content.focused, '[data-key="time-filter"]');
  assert.equal(valueText(t.content()), 'Showing episodes between 8:30 – 10:30 PM');
  // The minute's re-render in the middle of a drag keeps it going.
  mock.timers.tick(60 * 1000);
  pointer('pointermove', 1380);
  assert.equal(valueText(t.content()), 'Showing episodes between 8:30 – 11:00 PM');
  // Another pointer is not this drag's.
  pointer('pointermove', 1440, { pointerId: 8 });
  pointer('pointerup', 1380);
  assert.equal(t.card.window.captured, null);
  pointer('pointermove', 1100);
  assert.equal(valueText(t.content()), 'Showing episodes between 8:30 – 11:00 PM', 'no drag after release');
  // Inside: moves it; at an edge: resizes it.
  pointer('pointerdown', 1300);
  pointer('pointermove', 1240);
  pointer('pointerup', 1240);
  assert.equal(valueText(t.content()), 'Showing episodes between 7:30 – 10:00 PM');
  // 1325 is 2.5 px from the end edge (at 1320) on this 720 px axis.
  pointer('pointerdown', 1325);
  pointer('pointermove', 1440);
  pointer('lostpointercapture', 1440);
  assert.equal(valueText(t.content()), 'Showing episodes between 7:30 PM – 12:00 AM');
  // A tap outside it clears it; so does a drag under 15 minutes.
  pointer('pointerdown', 300);
  pointer('pointerup', 300);
  assert.equal(valueText(t.content()), 'No time filter');
  pointer('pointerdown', 300);
  pointer('pointermove', 305);
  pointer('pointercancel', 305);
  assert.equal(valueText(t.content()), 'No time filter');
  // Not the main button, or not on the slider: no drag.
  pointer('pointerdown', 600, { button: 2 });
  pointer('pointermove', 900, { button: 2 });
  assert.equal(valueText(t.content()), 'No time filter');
});

test('the filter stays across ranges with strips, goes with bars and with the window; the chip clears it', async () => {
  const t = await openWindow();
  await flush();
  const { key } = withSlider(t);
  const label = () => valueText(t.content());
  key('ArrowUp');
  assert.equal(label(), 'Showing episodes between 12:00 – 1:00 PM');
  // Today, the arrows and a custom range of up to 7 days keep it.
  t.click({ 'data-preset': 'today' });
  await flush();
  assert.equal(label(), 'Showing episodes between 12:00 – 1:00 PM');
  t.click({ 'data-shift': '-1' });
  await flush();
  assert.equal(label(), 'Showing episodes between 12:00 – 1:00 PM');
  t.click({ 'data-preset': 'custom' });
  t.card.window.listeners.input({ target: { name: 'from', value: '2026-12-02' } });
  t.card.window.listeners.input({ target: { name: 'to', value: '2026-12-08' } });
  t.click({ 'data-custom': 'show' });
  await flush();
  assert.equal(label(), 'Showing episodes between 12:00 – 1:00 PM');
  // 30 days has bars: it goes, and stays gone back on 7 days.
  t.click({ 'data-preset': 'month' });
  await flush();
  t.click({ 'data-preset': 'week' });
  await flush();
  assert.equal(label(), 'No time filter');
  // The chip clears it, and focus moves from the gone chip to the slider.
  key('ArrowUp');
  t.card.shadowRoot.activeElement = { dataset: { key: 'clear-filter' } };
  t.click({ 'data-clear-filter': '' });
  assert.equal(label(), 'No time filter');
  assert.equal(t.card.content.focused, '[data-key="time-filter"]');
  // Closing the window drops it.
  t.card.shadowRoot.activeElement = null;
  key('ArrowUp');
  t.click({ 'data-close': '' });
  t.card.haCard.listeners.click({ target: hit({ 'data-action': 'history' }) });
  await flush();
  assert.equal(label(), 'No time filter');
});
