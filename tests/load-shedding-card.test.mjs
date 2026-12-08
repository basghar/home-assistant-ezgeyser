import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS } from '../custom_components/ezgeyser/www/card/entities.js';

// The browser globals the card needs: a shadow root whose ha-card records what the card writes and its click handler.
class Element {
  attachShadow() {
    const card = (this.haCard = {
      html: '',
      writes: 0,
      listeners: {},
      focused: null,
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
      querySelector(selector) {
        return { selector, focus: () => (card.focused = selector) };
      },
    });
    this.shadowRoot = { innerHTML: '', activeElement: null, querySelector: () => card };
    return this.shadowRoot;
  }
  toggleAttribute(name, on) {
    this.dark = name === 'dark' ? on : this.dark;
  }
}
const defined = [];
globalThis.HTMLElement = Element;
globalThis.customElements = { get: () => undefined, define: (...args) => defined.push(args) };
globalThis.window = {};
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
  assert.doesNotMatch(html, /History/);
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
