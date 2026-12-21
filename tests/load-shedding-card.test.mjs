import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS } from '../custom_components/ezgeyser/www/card/entities.js';

const camel = (name) => name.replace(/^data-/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase());

// The browser globals the card needs: a shadow root whose ha-card, history window (with its two parts) and episode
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
      this.boxes = {};
    },
    // The pointer's boxes over the strips, one per data-point in the markup, kept until the markup is written again.
    boxes: {},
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
      if (name === 'data-point') {
        return [...element.html.matchAll(/data-point="([^"]+)"/g)].map(
          ([, key]) => (element.boxes[key] ||= pointBox(key, element.layout?.[key])),
        );
      }
      return [...element.html.matchAll(new RegExp(`${name}="([^"]+)"`, 'g'))].map((m) => ({
        dataset: { [camel(name)]: m[1] },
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
// A box the pointer draws in: what the card wrote into it, and how often. With a `layout` (its place, { left, top,
// right, bottom, width }) it has a pop-up as the browser would lay it out: 224 × 100 px, or narrower (as its max-width
// says) and then 160 px tall.
const pointBox = (key, layout) => {
  const popup = {
    style: {},
    dataset: {},
    get offsetWidth() {
      return Math.min(224, parseFloat(this.style.maxWidth) || Infinity);
    },
    get offsetHeight() {
      return this.offsetWidth < 224 ? 160 : 100;
    },
  };
  return {
    dataset: { point: key },
    html: '',
    writes: 0,
    popup,
    set innerHTML(value) {
      this.html = value;
      this.writes++;
      popup.style = {};
    },
    ...(layout && {
      getBoundingClientRect: () => layout,
      closest: () => null,
      querySelector: function (selector) {
        return selector === '.point-popup' && this.html.includes('point-popup') ? popup : null;
      },
    }),
  };
};
class Element {
  attachShadow() {
    const parts = {
      'ha-card': (this.haCard = fakeElement()),
      'dialog.history': (this.window = fakeElement()),
      '.frame': (this.frame = { clientWidth: 1000 }),
      '.controls': (this.controls = fakeElement()),
      '.content': (this.content = fakeElement()),
      'dialog.episode-window': (this.episode = fakeElement()),
    };
    this.shadowRoot = { innerHTML: '', activeElement: null, querySelector: (selector) => parts[selector] };
    return this.shadowRoot;
  }
  toggleAttribute(name, on) {
    this.attributes = { ...this.attributes, [name]: on };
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

const KEYS = [
  'top',
  'bottom',
  'load_shedding',
  'failed_ignitions',
  'burner_left',
  'burner_right',
  'element_1',
  'element_2',
  'target',
  'vacation',
  'timer',
];
const BINARY = new Set(['load_shedding', 'burner_left', 'burner_right', 'element_1', 'element_2', 'vacation']);
// A geyser's entity IDs for the keys the card reads; `skip` leaves keys out, as an older integration does.
function geyser(device, prefix, skip = []) {
  const ids = Object.fromEntries(
    KEYS.filter((key) => !skip.includes(key)).map((key) => [
      key,
      `${BINARY.has(key) ? 'binary_sensor' : 'sensor'}.${prefix}_${FIELDS[key]}`,
    ]),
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

// The design's three days: on Today a lit 6:48 – 6:58 AM and an ongoing one since 9:41 AM, inside the 6 – 8 AM
// schedule; on Mon 7 a lit 2:20 – 2:50 PM inside a 2 – 3 PM timer, and a stopped 10:05 – 11:12 PM inside the 10 –
// 11:30 PM schedule, with the element on 10:35 – 11:10 PM; Sun 6 none. Waiting 10 + 32 + 30 + 67 min = 2 h 19 m.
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
    [ids.element_1]: [
      { s: 'off', lu: at('2026-12-05T18:00:00Z') },
      { s: 'on', lu: at('2026-12-07T22:35:00Z') },
      { s: 'off', lu: at('2026-12-07T23:10:00Z') },
    ],
    [ids.target]: [
      { s: '0', lu: at('2026-12-05T18:00:00Z') },
      { s: '55', lu: at('2026-12-07T22:00:00Z') },
      { s: '0', lu: at('2026-12-07T23:30:00Z') },
      { s: '55', lu: at('2026-12-08T06:00:00Z') },
      { s: '0', lu: at('2026-12-08T08:00:00Z') },
    ],
    [ids.vacation]: [{ s: 'off', lu: at('2026-12-05T18:00:00Z') }],
    [ids.timer]: [
      { s: '0', lu: at('2026-12-05T18:00:00Z') },
      { s: '60', lu: at('2026-12-07T14:00:00Z') },
      { s: '0', lu: at('2026-12-07T15:00:00Z') },
    ],
  };
}

function states({ ids }, shedding = 'on') {
  const state = (s, iso, attributes = {}) => ({ state: s, attributes, last_changed: iso, last_updated: iso });
  const old = '2026-12-05T18:00:00Z';
  return {
    [ids.top]: state('62', '2026-12-08T10:00:00Z'),
    [ids.bottom]: state('51.8', '2026-12-08T10:00:00Z'),
    [ids.load_shedding]: state(shedding, '2026-12-08T09:41:00Z'),
    [ids.failed_ignitions]: state('104', '2026-12-08T10:01:10Z'),
    [ids.burner_left]: state('off', '2026-12-08T07:30:00Z'),
    [ids.burner_right]: state('off', old),
    [ids.element_1]: state('off', '2026-12-07T23:10:00Z'),
    [ids.element_2]: state('off', old),
    [ids.target]: state('0', '2026-12-08T08:00:00Z', { unit_of_measurement: '°C' }),
    [ids.vacation]: state('off', old),
    [ids.timer]: state('0', '2026-12-07T15:00:00Z'),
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
const count = (text, pattern) => [...text.matchAll(pattern)].length;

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
      name: 'ezGeyser heating history',
      description: 'Heating, schedules, tank temperature and gas load shedding of one geyser over the last 3 days.',
      documentationURL: 'https://github.com/basghar/home-assistant-ezgeyser#heating-history-card',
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

test('loads the history once, then shows the header, badge, three day rows, axis, legend and total', async () => {
  const t = setup();
  assert.match(t.html(), /Loading the last 3 days/);
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].type, 'history/history_during_period');
  assert.deepEqual(t.calls[0].entity_ids, [
    MASTER.ids.load_shedding,
    MASTER.ids.failed_ignitions,
    MASTER.ids.burner_left,
    MASTER.ids.burner_right,
    MASTER.ids.element_1,
    MASTER.ids.element_2,
    MASTER.ids.target,
    MASTER.ids.vacation,
    MASTER.ids.timer,
    MASTER.ids.bottom,
  ]);
  await flush();
  const html = t.html();
  assert.match(html, /<h2 class="title">Heating history<\/h2>/);
  assert.match(html, />Ground Flr - Master bath</);
  // The amber badge stays on the card (an owner decision); the history window has none.
  assert.match(
    html,
    /<span class="badge" role="img" aria-label="Load shedding" title="Load shedding"><svg[^>]*aria-hidden="true"><path d="M12 10\.941[^"]*M4 4l16 16"\/><\/svg>/,
  );
  assert.match(html, /<span>Load shedding<\/span>/);
  // Each day: its line (the day, its waiting and the chevron) above its strip, inside one button.
  assert.deepEqual(
    [...html.matchAll(/<span class="day-label[^"]*">([^<]+)<\/span><span class="day-waited">([^<]+)</g)].map((m) =>
      m.slice(1).join(' · '),
    ),
    ['Today · Waited 42 min', 'Mon 7 · Waited 1 h 37 m', 'Sun 6 · No waiting'],
  );
  assert.match(html, /class="day-label today">Today</);
  const buttons = [...html.matchAll(/<button type="button" class="day-button"[^>]*>/g)].map((m) => m[0]);
  assert.equal(buttons.length, 3);
  for (const [i, key] of DAY_KEYS.entries()) {
    assert.match(buttons[i], new RegExp(`data-day="${key}" aria-expanded="false" aria-controls="episodes-${key}"`));
  }
  assert.match(buttons[1], /aria-label="Mon 7: waited 1 hour 37 minutes for gas, gas 40 minutes, electric 35 minutes"/);
  assert.match(buttons[2], /aria-label="Sun 6: no waiting for gas, gas none, electric none"/);
  assert.match(
    html,
    /<span class="day-line"><span class="day-label today">Today<\/span><span class="day-waited">Waited 42 min<\/span><svg class="chevron"[^>]*><path d="M6 9l6 6l6-6"\/><\/svg><\/span><span class="strip" data-strip="\d+" aria-hidden="true">/,
  );
  assert.equal(count(html, /<div class="episodes" id="episodes-\d+" hidden>/g), 3);
  assert.equal(count(html, /<span class="strip" data-strip="\d+" aria-hidden="true">/g), 3);
  // The strips: the whole day, the grid at 6 AM, noon and 6 PM, then the layers back to front.
  const strips = html.split(/<span class="strip" data-strip="\d+" aria-hidden="true">/).slice(1);
  const today = strips[0].split('</button>')[0];
  const monday = strips[1].split('</button>')[0];
  assert.match(
    today,
    /^<span class="band schedule" style="left: 25\.00%; width: 8\.33%"><\/span><span class="grid" style="left: 25%"><\/span><span class="grid" style="left: 50%"><\/span><span class="grid" style="left: 75%"><\/span><span class="wait"/,
  );
  assert.match(today, /<span class="tick" style="left: 28\.33%"><\/span>/);
  assert.match(today, /<span class="gas" style="left: 29\.03%; width: [\d.]+%"><\/span>/);
  assert.match(
    today,
    /<span class="veil" style="left: 42\.57%; width: 57\.43%"><\/span><span class="now" style="left: 42\.57%"><\/span><\/span>$/,
  );
  assert.match(
    monday,
    /<span class="band schedule" style="left: 91\.67%; width: 6\.25%"><\/span><span class="band timer" style="left: 58\.33%; width: 4\.17%"><\/span>/,
  );
  assert.match(monday, /<span class="electric" style="left: 94\.10%; width: 2\.43%"><\/span>/);
  assert.doesNotMatch(monday, /class="veil"|class="now"/);
  assert.match(
    html,
    /<div class="axis" aria-hidden="true"><span class="axis-start" style="left: 0">12 AM<\/span><span class="minor" style="left: 25%">6 AM<\/span><span style="left: 50%">Noon<\/span><span class="minor" style="left: 75%">6 PM<\/span><span class="axis-end" style="left: 100%">12 AM<\/span><\/div>/,
  );
  assert.deepEqual(
    [
      ...html
        .split('<div class="legend">')[1]
        .split('</div>')[0]
        .matchAll(/<\/span>([^<]+)<\/span>/g),
    ].map((m) => m[1]),
    ['Schedule', 'Timer', 'Gas', 'Electric', 'Waiting · a line per failed try', 'Bottom temp · 51.8°C'],
  );
  assert.match(html, /<div class="total"><strong>2 h 19 m<\/strong> without gas · 3 days<\/div>/);
  // The footer's History button opens the history window.
  assert.match(
    html,
    /<div class="footer"><div class="total">.*<\/div><button type="button" class="history-button" data-action="history" aria-haspopup="dialog">History<svg class="history-icon"[^>]*><path d="M9 6l6 6l-6 6"\/><\/svg><\/button><\/div><\/div>$/,
  );
  assert.deepEqual(t.card.attributes, { dark: false, auto: true });
});

test('one day opens at a time; tapping it again closes it; keyboard focus stays on its button', async () => {
  const t = setup();
  await flush();
  const expanded = () => [...t.html().matchAll(/aria-expanded="(\w+)"/g)].map((m) => m[1]);
  const open = () => [...t.html().matchAll(/<div class="episodes" id="episodes-(\d+)">/g)].map((m) => m[1]);

  t.tap(TODAY);
  assert.deepEqual(expanded(), ['true', 'false', 'false']);
  assert.deepEqual(open(), [TODAY]);
  assert.match(t.html(), /class="day-waited">Waited 42 min<\/span><svg class="chevron"[^>]*><path d="M6 15l6-6l6 6"/);
  const today = t.html().split(`id="episodes-${TODAY}"`)[1].split('</div></div><div class="day">')[0];
  assert.match(today, /<div class="range">9:41 AM – now<\/div><div class="summary">3 tries so far · all failed</);
  assert.match(today, /<div class="duration">32 min<\/div><span class="outcome ongoing"><svg[^>]*>.*<\/svg>Ongoing/);
  assert.match(today, /6:48 – 6:58 AM<\/div><div class="summary">2 tries · 1 failed</);
  assert.ok(today.indexOf('9:41 AM') < today.indexOf('6:48'), 'newest first');

  t.tap(MON);
  assert.deepEqual(expanded(), ['false', 'true', 'false']);
  assert.match(t.html(), /10:05 – 11:12 PM<\/div><div class="summary">7 tries · all failed</);
  assert.match(t.html(), /1 h 7 m<\/div><span class="outcome stopped">.*Stopped trying/);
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

test('renders only when what it shows changed; follows live states and the theme option', async () => {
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

  // Auto follows Home Assistant's dark mode and its theme's colours; light and dark keep the design's own.
  t.card.hass = { ...t.hass, themes: { darkMode: true } };
  assert.deepEqual(t.card.attributes, { dark: true, auto: true });
  t.card.setConfig({ device_id: 'master-device', theme: 'light' });
  assert.deepEqual(t.card.attributes, { dark: false, auto: false });
  t.card.setConfig({ device_id: 'master-device', theme: 'dark' });
  assert.deepEqual(t.card.attributes, { dark: true, auto: false });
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

test('a geyser without the optional sensors still shows its waiting and gas', async () => {
  const bare = geyser('bare-device', 'bare', ['element_1', 'element_2', 'target', 'vacation', 'timer', 'bottom']);
  const t = setup({ device: bare, config: { device_id: 'bare-device' } });
  t.card.hass = { ...t.hass, entities: { ...t.hass.entities, ...bare.entities } };
  await flush();
  assert.equal(t.calls[t.calls.length - 1].entity_ids.length, 4);
  assert.match(t.html(), /class="day-waited">Waited 42 min</);
  assert.doesNotMatch(t.html(), /class="band|class="electric"|temperature-line|Bottom temp/);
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
  assert.doesNotMatch(t.html(), /class="wait"/);
});

test('refetches every 15 minutes, at midnight and on reconnect while connected; clears timers when removed', async () => {
  const t = setup();
  await flush();
  t.card.connectedCallback();
  assert.equal(typeof t.listeners.ready, 'function');
  assert.equal(t.calls.length, 1);

  // The minute tick moves the now line without a fetch.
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

// The history window

// A click target inside a window: closest() finds it for its own data attributes, e.g. hit({ 'data-preset': 'month' }).
function hit(attributes, more = {}) {
  const dataset = Object.fromEntries(Object.entries(attributes).map(([name, value]) => [camel(name), value]));
  const element = { dataset, ...more };
  return {
    ...element,
    closest(selector) {
      const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(selector) || [];
      return name in attributes && (value === undefined || attributes[name] === value) ? element : null;
    },
  };
}

// Opens the history window from the footer, after the overview loaded.
async function openWindow(options) {
  const t = setup(options);
  await flush();
  t.card.haCard.listeners.click({ target: hit({ 'data-action': 'history' }) });
  const click = (attributes, more) => t.card.window.listeners.click({ target: hit(attributes, more) });
  const controls = () => t.card.controls.html;
  const content = () => t.card.content.html;
  return { ...t, click, controls, content };
}

// `count` lit 10-minute episodes at 8 AM, one a day back from today (Dec 8), each one failed try then a flame.
function everyDay({ ids }, days) {
  const shedding = [{ s: 'off', lu: at('2026-10-01T00:00:00Z') }];
  const burner = [{ s: 'off', lu: at('2026-10-01T00:00:00Z') }];
  for (let i = days - 1; i >= 0; i--) {
    const morning = Date.parse('2026-12-08T08:00:00Z') - i * 86400000;
    shedding.push({ s: 'on', lu: morning / 1000 }, { s: 'off', lu: morning / 1000 + 600 });
    burner.push({ s: 'on', lu: morning / 1000 + 601 }, { s: 'off', lu: morning / 1000 + 1800 });
  }
  return { [ids.load_shedding]: shedding, [ids.burner_left]: burner, [ids.burner_right]: burner.slice(0, 1) };
}

const WEEK_START = '2026-12-01T18:00:00.000Z'; // Dec 2 midnight, less the 6 hours lookback.

test('History opens the full-screen window on 7 days: loading, then the totals, By day and the episodes', async () => {
  let reply;
  const t = await openWindow({
    answer: (message, n) => (n === 1 ? Promise.resolve(history(MASTER)) : new Promise((resolve) => (reply = resolve))),
  });
  assert.equal(t.card.window.open, true);
  assert.equal(t.calls.length, 2, 'its own fetch');
  assert.equal(t.calls[1].start_time, WEEK_START);
  assert.equal(t.calls[1].end_time, new Date(NOW).toISOString());
  assert.deepEqual(t.calls[1].entity_ids, [...t.calls[0].entity_ids, MASTER.ids.top]);
  assert.match(t.content(), /<p class="window-message" role="status">Loading the history…<\/p>/);
  const controls = t.controls();
  assert.match(controls, /<h2 class="title" id="history-title">Heating history<\/h2>/);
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
  assert.match(
    content,
    /^<div class="notice"><svg[^>]*>.*<\/svg><div><span class="notice-title">History starts Sat, Dec 5\.<\/span> /,
  );
  assert.deepEqual(
    [
      ...content.matchAll(
        /<div class="tile-label">([^<]+)<\/div><div class="tile-value">([^<]+)<\/div><div class="tile-sub">([^<]+)</g,
      ),
    ].map((m) => m[1]),
    ['Episodes', 'Tries', 'Without gas', 'Longest'],
  );
  assert.match(content, /<div class="tile-value">4<\/div><div class="tile-sub">1 ongoing</);
  // By day: the title and the summary sentence, the Show control (closed), the legend, the axis and the days.
  const byDay = content.split('<section class="by-day" aria-labelledby="by-day-title">')[1].split('</section>')[0];
  assert.match(
    byDay,
    /^<div class="section-head"><h3 class="section-title" id="by-day-title">By day<\/h3><div class="summary-sentence">Waited for gas on 2 of 4 days · [^<]+<\/div><\/div><div class="window-select"><span class="show-label">Show<\/span><div class="select" data-select><button type="button" class="select-button" data-menu data-key="menu" aria-haspopup="listbox" aria-expanded="false"><span class="window-key whole"><\/span><span class="select-label">Whole day<\/span>/,
  );
  assert.doesNotMatch(byDay, /role="listbox"/);
  assert.match(
    byDay,
    /<div class="legend">.*Schedule.*Timer.*Gas.*Electric.*<span>Waiting for gas<span class="legend-more"> · a mark per failed try<\/span><\/span>/,
  );
  assert.match(
    byDay,
    /<div class="plot"><div class="gutter"><div class="time-axis" aria-hidden="true"><span style="left: 0\.00%; transform: translateX\(0\)">12 AM<\/span>/,
  );
  assert.match(byDay, /<span class="minor" style="left: [\d.]+%; transform: translateX\(-50%\)">3 AM<\/span>/);
  // A strip per day with history, newest first, its name and figures on a line above it; then the days without.
  assert.deepEqual(
    [
      ...byDay.matchAll(
        /<div class="day-row" role="img" aria-label="([^"]+)"><div class="day-line"><span class="day-name[^"]*">([^<]+)</g,
      ),
    ].map((m) => m[2]),
    ['Today', 'Mon 7', 'Sun 6', 'Sat 5'],
  );
  assert.match(
    byDay,
    /aria-label="Mon 7: waited 1 hour 37 minutes for gas, gas 40 minutes, electric 35 minutes"><div class="day-line"><span class="day-name">Mon 7<\/span><span class="day-stats"><span class="stat-wait">Waited 1 h 37 m<\/span><span class="stat"><span class="stat-key gas"><\/span>40 min<\/span><span class="stat"><span class="stat-key electric"><\/span>35 min<\/span><\/span><\/div><span class="strip" data-strip="\d+" aria-hidden="true"><span class="band schedule"/,
  );
  assert.match(
    byDay,
    /<span class="day-name">Sun 6<\/span><span class="day-stats"><span class="stat-wait none">No waiting<\/span><span class="stat none"><span class="stat-key gas"><\/span>—<\/span>/,
  );
  assert.match(byDay, /<div class="no-history"><span>No history before Sat, Dec 5<\/span><\/div><\/div><\/div>/);
  assert.doesNotMatch(byDay, /class="scroll-note"|by-day scrolling/);
  // The zoom bar, on the whole day.
  assert.match(
    byDay,
    /<div class="zoom"><div class="zoom-head"><div class="zoom-hint"><span class="zoom-word">Zoom<\/span><span class="zoom-more"> · drag across the days, or the bar's ends and middle<\/span><\/div><div class="zoom-label">Whole day<\/div><\/div><div class="gutter"><div class="zoom-bar" role="slider" tabindex="0" data-zoom-bar data-key="zoom-bar" aria-label="Time of day shown" aria-valuemin="0" aria-valuemax="1440" aria-valuenow="0" aria-valuetext="Whole day">/,
  );
  assert.match(byDay, /<span class="mini-schedule" style="left: [\d.]+%; width: [\d.]+%; opacity: [\d.]+"><\/span>/);
  assert.match(byDay, /<span class="mini-heat" style="left: [\d.]+%; opacity: [\d.]+"><\/span>/);
  assert.match(
    byDay,
    /<span class="zoom-window" style="left: calc\(50\.00% - max\(6px, 50\.00%\)\); width: max\(12px, 100\.00%\)"><span class="zoom-handle start"><\/span><span class="zoom-handle end"><\/span><\/span><\/div><div class="zoom-axis" aria-hidden="true"><span class="axis-start">12 AM<\/span>/,
  );
  // Episodes: newest first, no zoom chip on the whole day.
  const list = content.split('<section class="episode-list" aria-labelledby="episodes-title">')[1];
  assert.match(
    list,
    /^<div class="list-head"><div class="list-title"><h3 class="section-title" id="episodes-title">Load shedding episodes<\/h3><\/div><div class="list-note">Newest first<\/div><\/div><div class="episode-grid limited">/,
  );
  const rows = [
    ...list.matchAll(/<button type="button" class="episode-row" data-episode="(\d+)"[^>]*aria-haspopup="dialog">/g),
  ];
  assert.equal(rows.length, 4);
  assert.match(
    list,
    /<span class="episode-when">Today<span class="episode-inline"> · 9:41 AM – now<\/span><\/span><span class="episode-time">9:41 AM – now<\/span><span class="episode-tries">3 tries so far · all failed<\/span>/,
  );
  assert.match(
    list,
    /Mon, Dec 7<span class="episode-inline"> · 10:05 – 11:12 PM<.*1 h 7 m<\/span><span class="outcome stopped">/,
  );
  assert.doesNotMatch(list, /Show all|zoom-chip/);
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

test('30 days: a strip per day scrolling in a 7-day box, the scroll note, and Show all after 9 episodes', async () => {
  const t = await openWindow({
    shedding: 'off',
    answer: (message, n) => Promise.resolve(n === 1 ? history(MASTER) : everyDay(MASTER, 12)),
  });
  t.click({ 'data-preset': 'month' });
  await flush();
  const content = t.content();
  assert.match(content, /<section class="by-day scrolling" aria-labelledby="by-day-title">/);
  assert.equal(count(content, /<div class="day-row"/g), 30);
  assert.match(content, /<div class="day-list" tabindex="0" role="group" aria-label="Days" data-key="day-list">/);
  assert.match(
    content,
    /<div class="scroll-note"><svg class="scroll-icon"[^>]*>.*?<\/svg>7 of 30 days in view · scroll for older days<\/div>/,
  );
  assert.doesNotMatch(content, /class="no-history"/);
  // The first 9 episodes, then the rest on request; focus moves to the first newly shown one.
  assert.equal(count(content, /class="episode-row"/g), 9);
  assert.match(
    content,
    /<\/div><button type="button" class="show-all" data-show-all data-key="show-all">Show all 12 episodes<\/button><\/section>$/,
  );
  t.card.shadowRoot.activeElement = { dataset: { key: 'show-all' } };
  t.click({ 'data-show-all': '' });
  assert.equal(count(t.content(), /class="episode-row"/g), 12);
  assert.match(t.content(), /<div class="episode-grid">/);
  assert.doesNotMatch(t.content(), /Show all/);
  const keys = [...t.content().matchAll(/data-episode="(\d+)"/g)].map((m) => m[1]);
  assert.equal(t.card.content.focused, `[data-episode="${keys[9]}"]`);

  // History that starts inside the range: the notice, and the days without it marked after the oldest day.
  const late = setup(); // Its history starts on Dec 5.
  await flush();
  late.card.haCard.listeners.click({ target: hit({ 'data-action': 'history' }) });
  late.card.window.listeners.click({ target: hit({ 'data-preset': 'month' }) });
  await flush();
  assert.match(late.card.content.html, /<span class="notice-title">History starts Sat, Dec 5\.<\/span>/);
  assert.match(late.card.content.html, /<div class="no-history"><span>No history before Sat, Dec 5<\/span><\/div>/);
  assert.doesNotMatch(late.card.content.html, /by-day scrolling/, 'only 4 days have history');
});

test('narrow: Show all after 5 episodes (the stylesheet hides the rest), and focus on the sixth', async () => {
  const t = await openWindow({
    shedding: 'off',
    answer: (message, n) => Promise.resolve(n === 1 ? history(MASTER) : everyDay(MASTER, 7)),
  });
  await flush();
  // 7 episodes: all in the markup, with a Show all only the narrow layout shows.
  assert.equal(count(t.content(), /class="episode-row"/g), 7);
  assert.match(
    t.content(),
    /<div class="episode-grid limited">.*<button type="button" class="show-all narrow-only" data-show-all data-key="show-all">Show all 7 episodes<\/button>/,
  );
  t.card.frame.clientWidth = 300;
  t.card.shadowRoot.activeElement = { dataset: { key: 'show-all' } };
  t.click({ 'data-show-all': '' });
  const keys = [...t.content().matchAll(/data-episode="(\d+)"/g)].map((m) => m[1]);
  assert.equal(t.card.content.focused, `[data-episode="${keys[5]}"]`);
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

test('the episode window: a row opens it with During, Electric took over and the tries; × returns focus', async () => {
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
  assert.deepEqual(
    [...sheet.matchAll(/<dt>([^<]+)<\/dt>/g)].map((m) => m[1]),
    ['Started', 'Ended', 'During', 'Lasted', 'Electric took over', 'Tries'],
  );
  assert.match(sheet, /<dt>Started<\/dt><dd>10:05 PM · first try failed<\/dd>/);
  assert.match(sheet, /<dt>Ended<\/dt><dd>11:12 PM<span class="outcome stopped">.*Stopped trying<\/span><\/dd>/);
  assert.match(
    sheet,
    /<div class="fact keyed"><dt>During<\/dt><dd><span class="fact-key schedule"><\/span>Schedule · 10 – 11:30 PM<\/dd><\/div>/,
  );
  assert.match(sheet, /<dt>Lasted<\/dt><dd>1 h 7 m<\/dd>/);
  assert.match(
    sheet,
    /<div class="fact keyed"><dt>Electric took over<\/dt><dd><span class="fact-key electric"><\/span>10:35 – 11:10 PM · 35 min<\/dd><\/div>/,
  );
  assert.match(sheet, /<div class="fact with-chips"><dt>Tries<\/dt><dd>7 · all failed<\/dd>/);
  assert.match(sheet, /<ul class="tries" aria-label="Tries"><li class="try failed"><svg class="try-icon"[^>]*>/);
  assert.match(sheet, /<p class="episode-note">After each failed try the geyser waits 10 minutes/);
  // Only the × closes it: no History or Close buttons.
  assert.equal(count(sheet, /<button/g), 1);
  assert.match(sheet, /<button type="button" class="close-button" data-close-episode aria-label="Close">/);

  // × (or Esc, which closes the dialog natively): focus goes back to the row.
  t.card.episode.listeners.click({ target: hit({ 'data-close-episode': '' }) });
  assert.equal(t.card.episode.open, false);
  assert.equal(t.card.window.open, true);
  assert.equal(t.card.content.focused, `[data-episode="${key}"]`);

  // An episode in a timer, without the element: During says the timer, and there is no Electric took over row.
  t.click({ 'data-episode': String(Date.parse('2026-12-07T14:20:00Z')) });
  assert.match(t.card.episode.html, /<span class="fact-key timer"><\/span>Timer · 2 – 3 PM</);
  assert.doesNotMatch(t.card.episode.html, /Electric took over/);
  // The backdrop closes it too.
  t.card.episode.listeners.click({ target: t.card.episode });
  assert.equal(t.card.episode.open, false);
});

test('while open: a minute re-renders only a changed part, live states follow today, a refresh every 15 minutes', async () => {
  const t = await openWindow({ shedding: 'on' });
  await flush();
  t.card.connectedCallback();
  const writes = { controls: t.card.controls.writes, content: t.card.content.writes };
  t.card.hass = { ...t.hass, states: { ...t.hass.states } };
  assert.equal(t.card.content.writes, writes.content, 'an unrelated update writes nothing');
  // The next minute moves the now line and the ongoing duration; the controls stay as they are.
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

test('a range with history but no load shedding keeps the graph; the empty state replaces the totals and the list', async () => {
  const t = await openWindow({
    shedding: 'off',
    answer: (message, n) => Promise.resolve(n === 1 ? history(MASTER) : everyDay(MASTER, 0)),
  });
  await flush();
  const content = t.content();
  assert.match(
    content,
    /<div class="empty-state"><div class="empty-icon"><svg class="empty-flame"[^>]*>.*?<\/svg><\/div><div class="empty-words"><div class="empty-title">No gas load shedding<\/div><div class="empty-text">No failed ignitions from Wed, Dec 2 to Tue, Dec 8\.<\/div><\/div><\/div>/,
  );
  assert.doesNotMatch(content, /class="tiles"|class="episode-list"/);
  assert.equal(count(content, /<div class="day-row"/g), 7);
  assert.match(content, /<div class="summary-sentence">No waiting for gas<\/div>/);
  assert.match(content, /data-zoom-bar/);
});

// The Show menu

const OPTION = (key, from, to) => ({
  'data-option': key,
  'data-from': String(from),
  'data-to': String(to),
  'data-select': '',
});

test('the Show menu: opens as a listbox of grouped windows, a pick zooms and closes it, Escape and a click outside close it', async () => {
  const t = await openWindow();
  await flush();
  t.card.shadowRoot.activeElement = { dataset: { key: 'menu' } };
  t.click({ 'data-menu': '', 'data-select': '' });
  let content = t.content();
  assert.match(
    content,
    /data-menu data-key="menu" aria-haspopup="listbox" aria-expanded="true" aria-controls="zoom-menu">.*?M6 15l6-6l6 6/,
  );
  const menu = content.split(
    '<div class="menu" id="zoom-menu" role="listbox" aria-label="Part of the day to show">',
  )[1];
  assert.ok(menu, 'the listbox is open');
  assert.deepEqual(
    [
      ...menu.matchAll(
        /role="option" aria-selected="(\w+)" data-option="([\w-]+)"[^>]*>.*?<span class="option-label">([^<]+)<\/span><span class="option-note">([^<]*)</g,
      ),
    ].map((m) => m.slice(1).join(' ')),
    [
      'true whole Whole day 24 hours',
      'false schedule-360-480 6 – 8 AM Today',
      'false schedule-1320-1410 10 – 11:30 PM Mon 7',
      'false timer-840-900 2 – 3 PM Mon 7',
    ],
  );
  assert.match(
    menu,
    /<div class="option-group" role="group" aria-labelledby="menu-head-1"><div class="menu-head" id="menu-head-1">Schedule windows<\/div>/,
  );
  assert.match(menu, /<div class="menu-head" id="menu-head-2">Timer windows<\/div>/);
  assert.match(menu, /<span class="window-key schedule"><\/span>/);
  assert.equal(t.card.content.focused, '[data-option][aria-selected="true"]', 'focus on the chosen option');

  // The arrows move through the options.
  const key = (name, attributes) => {
    const event = { key: name, preventDefault: () => (event.prevented = true), target: hit(attributes) };
    t.card.window.listeners.keydown(event);
    return event;
  };
  assert.equal(key('ArrowDown', { 'data-option': 'whole' }).prevented, true);
  assert.equal(t.card.content.focused, '[data-option="schedule-360-480"]');
  key('End', { 'data-option': 'whole' });
  assert.equal(t.card.content.focused, '[data-option="timer-840-900"]');

  // Escape closes the menu, not the window, and focus goes back to the Show control; the dialog's cancel is stopped.
  const escape = key('Escape', { 'data-option': 'whole' });
  assert.equal(escape.prevented, true);
  assert.equal(t.card.window.open, true);
  assert.match(t.content(), /aria-expanded="false"/);
  assert.doesNotMatch(t.content(), /role="listbox"/);
  assert.equal(t.card.content.focused, '[data-key="menu"]');
  t.click({ 'data-menu': '', 'data-select': '' });
  const cancel = { preventDefault: () => (cancel.prevented = true) };
  t.card.window.listeners.cancel(cancel);
  assert.equal(cancel.prevented, true);
  assert.doesNotMatch(t.content(), /role="listbox"/);
  // With the menu closed, Escape and cancel are the window's.
  const closed = { preventDefault: () => (closed.prevented = true) };
  t.card.window.listeners.cancel(closed);
  assert.equal(closed.prevented, undefined);
  assert.equal(key('Escape', {}).prevented, undefined);

  // A click outside it closes it, and still does what it does.
  t.click({ 'data-menu': '', 'data-select': '' });
  t.click({ 'data-legend': '' });
  assert.doesNotMatch(t.content(), /role="listbox"/);
  t.click({ 'data-menu': '', 'data-select': '' });
  t.click({ 'data-preset': 'today' });
  assert.doesNotMatch(t.content(), /role="listbox"/);
  assert.match(t.controls(), /data-preset="today"[^>]*aria-pressed="true"/);
  t.click({ 'data-preset': 'week' });
  await flush();

  // A pick: the menu closes, the Show control names the type and the window, and every strip zooms to it.
  t.click({ 'data-menu': '', 'data-select': '' });
  t.card.shadowRoot.activeElement = { dataset: { key: 'option-schedule-1320-1410' } };
  t.click(OPTION('schedule-1320-1410', 1320, 1410));
  content = t.content();
  assert.doesNotMatch(content, /role="listbox"/);
  assert.equal(t.card.content.focused, '[data-key="menu"]');
  assert.match(
    content,
    /aria-expanded="false"><span class="window-key schedule"><\/span><span class="select-kind">Schedule<\/span><span class="select-label">10 – 11:30 PM<\/span>/,
  );
  assert.match(content, /<div class="zoom-label">10 – 11:30 PM · 1 h 30 m<\/div>/);
  assert.match(content, /aria-valuenow="1320" aria-valuetext="[^"]+"/);
  assert.match(
    content,
    /<span class="zoom-window" style="left: calc\(94\.79% - max\(6px, 3\.13%\)\); width: max\(12px, 6\.25%\)">/,
  );
  // Monday's waiting inside the window, and the episodes in it only, under the zoom chip.
  assert.match(
    content,
    /<span class="day-name">Mon 7<\/span><span class="day-stats"><span class="stat-wait">Waited 1 h 7 m<\/span>/,
  );
  assert.match(
    content,
    /<h3 class="section-title" id="episodes-title">Load shedding episodes<\/h3><button type="button" class="zoom-chip" data-clear-zoom data-key="clear-zoom" aria-label="Show episodes from the whole day">10 – 11:30 PM<svg class="zoom-chip-icon"[^>]*>.*?<\/svg><\/button><\/div><div class="list-note">1 of 4 · newest first<\/div>/,
  );
  assert.equal(count(content, /class="episode-row"/g), 1);
  // The tiles stay the whole range's.
  assert.match(content, /<div class="tile-value">4<\/div>/);
});

// The zoom bar as the fake content finds it: `width` pixels wide from x = 100.
function withBar(t, width = 720) {
  const content = t.card.content;
  const find = content.querySelector.bind(content);
  content.querySelector = (selector) =>
    selector === '[data-zoom-bar]'
      ? content.html.includes('data-zoom-bar')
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
          selector === '[data-zoom-bar]'
            ? { focus: () => (t.focusedBar = true), getBoundingClientRect: () => ({ left: 100, width }) }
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
      target: { closest: (selector) => (selector === '[data-zoom-bar]' ? {} : null) },
    };
    t.card.window.listeners.keydown(event);
    return event;
  };
  return { pointer, key };
}

// The zoom window's ends to the minute, from the shading either side of it on the bar.
const zoomOf = (content) => {
  const from = /<span class="zoom-shade" style="left: 0; width: ([\d.]+)%">/.exec(content)[1];
  const to = /<span class="zoom-shade" style="left: ([\d.]+)%; right: 0">/.exec(content)[1];
  return [from, to].map((p) => Math.round((Number(p) / 100) * 1440));
};

test('the zoom bar: drag an end to resize, the middle to move, elsewhere for a new window; the pointer stays captured', async () => {
  const t = await openWindow();
  await flush();
  const { pointer } = withBar(t);
  const zoom = () => zoomOf(t.content());
  // The bar is focused (the card puts focus back on it after each write of the content).
  t.card.shadowRoot.activeElement = { dataset: { key: 'zoom-bar' } };
  // A new window: nothing until the drag has moved 4 px, then exactly where it is dragged, never snapped.
  const down = pointer('pointerdown', 300);
  assert.equal(down.prevented, true);
  assert.equal(t.focusedBar, true);
  assert.equal(t.card.window.captured, 7, 'the window, which stays, captures the pointer');
  const writes = t.card.content.writes;
  pointer('pointermove', 305);
  assert.deepEqual(zoom(), [0, 1440]);
  assert.equal(t.card.content.writes, writes);
  pointer('pointermove', 421);
  assert.deepEqual(zoom(), [300, 421]);
  assert.equal(t.card.content.focused, '[data-key="zoom-bar"]');
  assert.match(t.content(), /<div class="zoom-label">5 – 7:01 AM · 2 h 1 m<\/div>/);
  assert.match(t.content(), /<span class="select-kind">Custom<\/span><span class="select-label">5 – 7:01 AM<\/span>/);
  assert.match(
    t.content(),
    /<span class="zoom-shade" style="left: 0; width: 20\.83%"><\/span><span class="zoom-shade" style="left: 29\.24%; right: 0"><\/span>/,
  );
  // The minute's re-render in the middle of a drag keeps it going.
  mock.timers.tick(60 * 1000);
  pointer('pointermove', 450);
  assert.deepEqual(zoom(), [300, 450]);
  // Another pointer is not this drag's.
  pointer('pointermove', 1000, { pointerId: 8 });
  pointer('pointerup', 450);
  assert.equal(t.card.window.captured, null);
  pointer('pointermove', 900);
  assert.deepEqual(zoom(), [300, 450], 'no drag after release');
  // Inside: moves it.
  pointer('pointerdown', 360);
  pointer('pointermove', 420);
  pointer('pointerup', 420);
  assert.deepEqual(zoom(), [360, 510]);
  // At an end (within 9 px): resizes it from the other end, the end following the drag from where it was grabbed, with
  // no minimum but a second.
  pointer('pointerdown', 512);
  pointer('pointermove', 600);
  pointer('lostpointercapture', 600);
  assert.deepEqual(zoom(), [360, 598]);
  pointer('pointerdown', 600);
  pointer('pointermove', 370);
  pointer('pointercancel', 370);
  assert.deepEqual(zoom(), [360, 368]);
  assert.match(t.content(), /<div class="zoom-label">6 – 6:08 AM · 8 min<\/div>/);
  // Short: drawn 12 px wide with its handles outside it.
  assert.match(
    t.content(),
    /<span class="zoom-window small" style="left: calc\(25\.28% - max\(6px, 0\.28%\)\); width: max\(12px, 0\.56%\)">/,
  );
  // Not the main button, or not on the bar: no drag.
  pointer('pointerdown', 900, { button: 2 });
  pointer('pointermove', 1200, { button: 2 });
  assert.deepEqual(zoom(), [360, 368]);
  t.card.window.listeners.pointerdown({ pointerId: 9, button: 0, clientX: 300, target: { closest: () => null } });
  assert.equal(t.card.window.captured, null);
});

test('the zoom bar keys, the zoom chip ×, and the zoom kept across ranges until the window closes', async () => {
  const t = await openWindow();
  await flush();
  const { key } = withBar(t);
  const zoom = () => zoomOf(t.content());
  // On the whole day Escape is left to the window (it closes), and an arrow starts two hours at noon.
  assert.equal(key('Escape').prevented, false);
  assert.equal(key('Tab').prevented, false);
  assert.equal(key('ArrowRight').prevented, true);
  assert.deepEqual(zoom(), [720, 840]);
  key('PageUp');
  key('ArrowLeft');
  key('ArrowRight', true);
  assert.deepEqual(zoom(), [765, 900]);
  key('Home');
  assert.deepEqual(zoom(), [0, 135]);
  // Escape (or Delete, or Backspace) goes back to the whole day, and keeps the window open.
  assert.equal(key('Escape').prevented, true);
  assert.equal(t.card.window.open, true);
  assert.deepEqual(zoom(), [0, 1440]);
  key('ArrowUp');
  assert.equal(key('Delete').prevented, true);
  assert.deepEqual(zoom(), [0, 1440]);
  // Keys elsewhere in the window are not the bar's.
  t.card.window.listeners.keydown({ key: 'ArrowRight', shiftKey: false, target: { closest: () => null } });
  assert.deepEqual(zoom(), [0, 1440]);

  // The zoom stays through Today, the arrows, a custom range and 30 days.
  key('ArrowUp');
  for (const click of [{ 'data-preset': 'today' }, { 'data-shift': '-1' }, { 'data-preset': 'month' }]) {
    t.click(click);
    await flush();
    assert.deepEqual(zoom(), [720, 840]);
  }
  t.click({ 'data-preset': 'week' });
  await flush();
  // The chip × goes back to the whole day, and focus moves from the gone chip to the zoom bar.
  t.card.shadowRoot.activeElement = { dataset: { key: 'clear-zoom' } };
  t.click({ 'data-clear-zoom': '' });
  assert.deepEqual(zoom(), [0, 1440]);
  assert.doesNotMatch(t.content(), /zoom-chip/);
  assert.equal(t.card.content.focused, '[data-key="zoom-bar"]');
  // Closing the window drops it.
  t.card.shadowRoot.activeElement = null;
  key('ArrowUp');
  t.click({ 'data-close': '' });
  t.card.haCard.listeners.click({ target: hit({ 'data-action': 'history' }) });
  await flush();
  assert.deepEqual(zoom(), [0, 1440]);
});

test('the layout follows the window width: the design page, narrow under 360 px; square corners everywhere', async () => {
  const t = await openWindow();
  await flush();
  const style = t.card.shadowRoot.innerHTML;
  assert.match(style, /<dialog class="history" aria-labelledby="history-title">/);
  assert.match(style, /<dialog class="episode-window" aria-labelledby="episode-title">/);
  assert.match(style, /\.frame \{\s*container: history \/ inline-size;\s*max-width: 1200px;/);
  // Wide: the presets and the range arrows on one row (wrapping when tight), totals and episodes in grids.
  assert.match(style, /\.range-picker \{\s*display: flex;\s*flex-wrap: wrap;[^}]*justify-content: space-between;/);
  assert.match(style, /\.presets \{\s*flex: 0 1 440px;\s*min-width: 280px;/);
  assert.match(style, /\.tiles \{\s*display: grid;\s*grid-template-columns: repeat\(auto-fit, minmax\(160px, 1fr\)\)/);
  assert.match(
    style,
    /\.episode-grid \{\s*display: grid;\s*grid-template-columns: repeat\(auto-fill, minmax\(320px, 1fr\)\);/,
  );
  // The sizes: card strip 32 px with 13 px halves at 3 and 16 px, the history's 30 px with 11 px at 4 and 15 px.
  assert.match(
    style,
    /\.strip \{\s*--lane: 13px;\s*--gas-top: 3px;\s*--elec-top: 16px;\s*--tick-width: 1px;[^}]*height: 32px;/,
  );
  assert.match(
    style,
    /\.history \.strip \{\s*--lane: 11px;\s*--gas-top: 4px;\s*--elec-top: 15px;\s*--tick-width: 2px;\s*height: 30px;/,
  );
  // More than 7 days: a 410 px box, and the same (invisible) scrollbar gutter on the axis and the zoom bar.
  assert.match(
    style,
    /\.scrolling \.gutter \{\s*overflow-y: scroll;\s*scrollbar-width: thin;\s*scrollbar-color: transparent transparent;/,
  );
  assert.match(style, /\.scrolling \.day-list \{\s*max-height: 410px;\s*overflow-y: scroll;/);
  assert.match(style, /\.zoom-bar \{\s*position: relative;\s*flex: none;\s*height: 40px;/);
  const narrow = style.split('@container history (max-width: 359px) {')[1].split('\n}\n')[0];
  assert.match(narrow, /\.presets, \.stepper \{\s*flex: 1 1 100%;/);
  assert.match(narrow, /\.tiles \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(narrow, /\.select \{\s*flex: 1 1 200px;\s*min-width: 0;/);
  assert.match(narrow, /\.legend-more, \.zoom-more, \.time-axis \.minor, \.episode-inline \{\s*display: none;/);
  assert.match(narrow, /\.history \.strip \{\s*--tick-width: 1px;/);
  assert.match(narrow, /\.episode-grid \{\s*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(narrow, /\.episode-time \{\s*display: block;/);
  assert.match(narrow, /\.episode-grid\.limited \.episode-row:nth-child\(n \+ 6\) \{\s*display: none;/);
  assert.match(narrow, /\.show-all\.narrow-only \{\s*display: block;/);
  // Square corners, ha-card included; the theme's own colours only on auto.
  assert.deepEqual([...new Set([...style.matchAll(/border-radius: ([^;]+);/g)].map((m) => m[1]))], ['0']);
  assert.match(style, /ha-card \{[^}]*border-radius: 0;/);
  assert.match(
    style,
    /:host\(\[auto\]\) \{\s*--page: var\(--primary-background-color, var\(--own-page\)\);\s*--surface: var\(--ha-card-background, var\(--card-background-color, var\(--own-surface\)\)\);\s*--line: var\(--divider-color, var\(--own-line\)\);\s*--text: var\(--primary-text-color, var\(--own-text\)\);\s*--secondary: var\(--secondary-text-color, var\(--own-secondary\)\);/,
  );
  // The markup holds both episode row forms; the stylesheet picks.
  assert.match(t.content(), /class="episode-inline"/);
  assert.match(t.content(), /class="episode-time"/);
});

// Pointer events over a strip: `key` the day, at `minutes` after midnight on a strip `width` px wide from x = 100.
function pointing(listeners, width) {
  return (type, key, minutes, more = {}) => {
    const event = {
      type,
      pointerId: 4,
      pointerType: 'mouse',
      button: 0,
      clientX: 100 + (minutes / 1440) * width,
      target: {
        closest: (selector) =>
          selector === '[data-strip]' && key
            ? { dataset: { strip: key }, getBoundingClientRect: () => ({ left: 100, width, top: 0, bottom: 32 }) }
            : null,
      },
      relatedTarget: null,
      preventDefault() {
        this.prevented = true;
      },
      ...more,
    };
    listeners[type](event);
    return event;
  };
}
const popupOf = (box) => /<div class="point-popup[^"]*" role="tooltip"[^>]*>(.*)<\/div>$/.exec(box.html)?.[1];
// The text as it reads: an element starts a new word; its end does not, so 'started</span>, ' reads 'started, '.
const textOf = (markup) =>
  markup
    ?.replace(/<\/[^>]+>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/ +/g, ' ')
    .trim();

// The pointed strip's marker: its classes and place.
const markOf = (box) => /<span class="(point-mark[^"]*)"\s*style="left: ([\d.]+%)">/.exec(box.html)?.slice(1);

test('the card and History share the bottom temperature, with local zoom and live updates without another request', async () => {
  const t = await openWindow({
    answer: async () => ({
      ...history(MASTER),
      [MASTER.ids.bottom]: [
        { s: '30', lu: at('2026-12-07T00:00:00Z') },
        { s: '40', lu: at('2026-12-07T06:00:00Z') },
        { s: '50', lu: at('2026-12-07T12:00:00Z') },
      ],
    }),
  });
  await flush();
  const day = /<path d="M0 100H25V54.13H50V8.26H100" vector-effect="non-scaling-stroke"/;
  for (const html of [t.html(), t.content()]) {
    assert.match(html, day);
    assert.match(html, /class="swatch temperature"><\/span>Bottom temp · 30°C – 51.8°C/);
  }
  pointing(t.card.haCard.listeners, 288)('pointermove', MON, 540);
  assert.match(popupOf(t.card.haCard.boxes[MON]), /class="point-temperature">Bottom 40°C/);
  t.card._setZoom({ from: 360, to: 1080 });
  assert.match(t.content(), /<path d="M0 100H50V15.25H100"/);
  assert.match(t.content(), /Bottom temp · 40°C – 51.8°C/);
  assert.match(t.html(), day);
  t.card.hass = {
    ...t.hass,
    states: { ...t.hass.states, [MASTER.ids.bottom]: { state: '56.2', last_changed: '2026-12-08T10:12:00Z' } },
  };
  for (const html of [t.html(), t.content()]) assert.match(html, /bottom temperature 50°C – 56.2°C/);
  assert.match(t.html(), /Bottom temp · 30°C – 56.2°C/);
  assert.match(t.content(), /Bottom temp · 40°C – 56.2°C/);
  assert.equal(t.calls.length, 2);
});

test('only History switches the graph, and every tooltip still shows the recorded bottom reading', async () => {
  const t = await openWindow({
    answer: async () => ({
      ...history(MASTER),
      [MASTER.ids.bottom]: [{ s: '36.4', lu: at('2026-12-07T00:00:00Z') }],
      [MASTER.ids.top]: [{ s: '47.1', lu: at('2026-12-07T00:00:00Z') }],
    }),
  });
  await flush();
  const overview = t.html();
  assert.doesNotMatch(overview, /data-temperature/);
  assert.match(overview, /Bottom temp · 36.4°C – 51.8°C/);
  assert.match(t.content(), /data-temperature="bottom"[^>]*aria-pressed="true"/);
  t.card._setZoom({ from: 360, to: 1080 });
  const point = pointing(t.card.window.listeners, 1440);
  for (const key of ['top', 'none', 'bottom']) {
    t.click({ 'data-temperature': key });
    assert.match(t.content(), new RegExp(`data-temperature="${key}"[^>]*aria-pressed="true"`));
    assert.equal(t.html(), overview);
    assert.match(t.content(), /data-zoom-bar[^>]*aria-valuenow="360"/);
    if (key === 'none') assert.doesNotMatch(t.content(), /temperature-line|swatch temperature/);
    if (key === 'top') assert.match(t.content(), /Top temp · 47.1°C – 62°C/);
    if (key === 'bottom') assert.match(t.content(), /Bottom temp · 36.4°C – 51.8°C/);
    point('pointermove', MON, 720);
    assert.match(popupOf(t.card.content.boxes[MON]), /class="point-temperature">Bottom 36.4°C/);
  }
  assert.equal(t.calls.length, 2);
});

test('pointing at a card strip: a line on every strip, the pop-up beside the button; redrawn only for a new moment', async () => {
  const t = setup();
  await flush();
  const html = t.html();
  // The pointer's box follows each day's button, outside it.
  for (const key of DAY_KEYS) {
    assert.match(html, new RegExp(`</button><div class="point" data-point="${key}"></div></div><div class="episodes"`));
  }
  const point = pointing(t.card.haCard.listeners, 288);
  const writes = t.card.haCard.writes;
  // Midday yesterday, nowhere near an event (6 px are 30 minutes on the card): free, the time rounded to 5 minutes, an
  // outline marker.
  point('pointermove', MON, 722);
  const boxes = t.card.haCard.boxes;
  assert.equal(t.card.haCard.writes, writes, 'the card itself is not written again');
  assert.equal(textOf(popupOf(boxes[MON])), 'Mon 7 · 12:00 PM');
  assert.deepEqual(markOf(boxes[MON]), ['point-mark', '50.00%']);
  // 2:30 PM yesterday is 2 px from where the lit wait started: the line snaps to 2:20 PM, the marker fills, and the head
  // says what is there; the rows are what is under that moment, the 2 – 3 PM timer and the wait.
  point('pointermove', MON, 871);
  assert.equal(
    textOf(popupOf(boxes[MON])),
    'Mon 7 · 2:20 PM · wait started, try 1 failed Timer 2 – 3 PM Waiting for gas · then lit 2:20 – 2:50 PM · 30 min · ' +
      '3 failed tries',
  );
  // On the head's line when it fits, else on the next, each thing whole.
  assert.match(
    boxes[MON].html,
    /<div class="point-head"><div class="point-head-line"><span>Mon 7 · 2:20\sPM<\/span><span class="point-edge"><span class="point-sep"> · <\/span><span>wait started<\/span>, <span>try 1 failed<\/span><\/span><\/div><\/div>/,
  );
  assert.match(boxes[MON].html, /<span class="point-line hot" style="left: 59\.72%">/);
  assert.match(
    boxes[MON].html,
    /<span class="point-mark snapped"\s*style="left: 59\.72%"><svg [^>]*><path[^>]*\/><\/svg><\/span><div class="point-popup" role="tooltip"/,
  );
  for (const key of [TODAY, SUN]) {
    assert.equal(
      boxes[key].html,
      '<span class="point-clip"><span class="point-line" style="left: 59.72%"></span></span>',
    );
  }
  // Moving inside the snap zone writes nothing, though the free minute changed; another edge writes again.
  const before = DAY_KEYS.map((key) => boxes[key].writes);
  point('pointermove', MON, 865);
  point('pointermove', MON, 855);
  assert.deepEqual(
    DAY_KEYS.map((key) => boxes[key].writes),
    before,
  );
  // On the card free pointing rounds to 5 minutes, but a snapped time is the edge's own minute: 6:48 AM today.
  point('pointermove', TODAY, 410);
  assert.equal(
    textOf(popupOf(boxes[TODAY])),
    'Today · 6:48 AM · wait started, try 1 failed Schedule 6 – 8 AM Waiting for gas · then lit 6:48 – 6:58 AM · 10 min · ' +
      '1 failed try Heating on gas 6:58 – 7:30 AM · 32 min',
  );
  assert.deepEqual(markOf(boxes[TODAY]), ['point-mark snapped', '28.33%']);
  // Where the wait ended and the gas lit: one moment, both named.
  point('pointermove', TODAY, 420);
  assert.match(textOf(popupOf(boxes[TODAY])), /^Today · 6:58 AM · wait ended, gas started Schedule/);
  // Empty time: the day and the time alone.
  point('pointermove', SUN, 600);
  assert.equal(textOf(popupOf(boxes[SUN])), 'Sun 6 · 10:00 AM');
  assert.deepEqual(markOf(boxes[SUN]), ['point-mark', '41.67%']);
  assert.doesNotMatch(boxes[MON].html, /point-popup|hot/);
  // Moving off the strip inside the card, or out of the card, takes it away.
  point('pointermove', null, 600);
  assert.deepEqual(
    DAY_KEYS.map((key) => boxes[key].html),
    ['', '', ''],
  );
  point('pointermove', SUN, 600);
  point('pointerout', SUN, 600, { relatedTarget: { closest: () => null } });
  assert.equal(boxes[SUN].html, '');
  // A mouse keeps it when the button goes up.
  point('pointermove', SUN, 600);
  point('pointerup', SUN, 600);
  assert.match(boxes[SUN].html, /point-popup/);
});

test('pointing by touch: press and slide, gone when the finger lifts; a tap still opens the day', async () => {
  const t = setup();
  await flush();
  const point = pointing(t.card.haCard.listeners, 288);
  const touch = { pointerType: 'touch' };
  point('pointerdown', TODAY, 600, touch);
  // 10 AM today snaps to where the ongoing wait started (9:41 AM, 3 failed tries so far); its end at now is no edge.
  assert.equal(
    textOf(popupOf(t.card.haCard.boxes[TODAY])),
    'Today · 9:41 AM · wait started, try 1 failed Waiting for gas · ongoing 9:41 AM – now · 32 min · 3 failed tries',
  );
  point('pointermove', TODAY, 520, touch);
  // 8:40 AM: 40 minutes (8 px) from the schedule's end at 8 AM, so free; 3 px are 15 minutes on the card, so the wait
  // starting a minute later does not count yet.
  assert.equal(textOf(popupOf(t.card.haCard.boxes[TODAY])), 'Today · 8:40 AM');
  point('pointermove', TODAY, 400, touch);
  assert.match(textOf(popupOf(t.card.haCard.boxes[TODAY])), /^Today · 6:48 AM · wait started, try 1 failed /);
  // A finger leaving the strip keeps it; lifting takes it away, as does a cancel (a swipe that scrolls).
  point('pointerout', TODAY, 400, touch);
  assert.match(t.card.haCard.boxes[TODAY].html, /point-popup/);
  point('pointerup', TODAY, 400, touch);
  assert.equal(t.card.haCard.boxes[TODAY].html, '');
  point('pointerdown', TODAY, 400, touch);
  point('pointercancel', TODAY, 400, touch);
  assert.equal(t.card.haCard.boxes[TODAY].html, '');
  // The future of today has nothing yet: the time alone.
  point('pointerdown', TODAY, 1200, touch);
  assert.equal(textOf(popupOf(t.card.haCard.boxes[TODAY])), 'Today · 8:00 PM');
  // A tap on the strip still opens the day; the pointer is drawn again into the new markup.
  t.tap(TODAY);
  assert.match(t.html(), new RegExp(`data-day="${TODAY}" aria-expanded="true"`));
  assert.equal(textOf(popupOf(t.card.haCard.boxes[TODAY])), 'Today · 8:00 PM');
  // A new history (the refresh every 15 minutes while on screen) takes the pointer away.
  t.card.connectedCallback();
  mock.timers.tick(REFRESH_MS);
  await flush();
  assert.equal(t.calls.length, 2);
  assert.equal(t.card.haCard.boxes[TODAY].html, '');
  t.card.disconnectedCallback();
});

test('pointing in the history window: to the minute, never on the zoom bar, gone when the zoom or range changes', async () => {
  const t = await openWindow();
  await flush();
  const point = pointing(t.card.window.listeners, 1440);
  const boxes = () => t.card.content.boxes;
  assert.match(
    t.content(),
    new RegExp(
      `<span class="strip" data-strip="${MON}" aria-hidden="true">.*?</span><div class="point" data-point="${MON}"></div></div>`,
    ),
  );
  // A pixel is a minute here, so the time is exact: 10:20 PM yesterday, in the schedule and the stopped wait, 15 px from
  // any edge.
  point('pointermove', MON, 1340);
  assert.equal(
    textOf(popupOf(boxes()[MON])),
    'Mon 7 · 10:20 PM Schedule 10 – 11:30 PM Waiting for gas · stopped trying 10:05 – 11:12 PM · 1 h 7 m · 7 failed tries',
  );
  assert.deepEqual(markOf(boxes()[MON]), ['point-mark', '93.06%']);
  // 10:37 PM is 2 px from where the electric backup started: snapped to 10:35 PM.
  point('pointermove', MON, 1357);
  assert.equal(
    textOf(popupOf(boxes()[MON])),
    'Mon 7 · 10:35 PM · electric started Schedule 10 – 11:30 PM Waiting for gas · stopped trying 10:05 – 11:12 PM · ' +
      '1 h 7 m · 7 failed tries Heating on electric 10:35 – 11:10 PM · 35 min',
  );
  assert.deepEqual(markOf(boxes()[MON]), ['point-mark snapped', '94.10%']);
  // Where the wait stopped at 11:12 PM the electric had stopped 2 minutes before: two edges, the nearer wins, and the
  // stopped wait still counts as under its own end.
  point('pointermove', MON, 1393);
  assert.equal(
    textOf(popupOf(boxes()[MON])),
    'Mon 7 · 11:12 PM · wait ended Schedule 10 – 11:30 PM Waiting for gas · stopped trying 10:05 – 11:12 PM · 1 h 7 m · ' +
      '7 failed tries Heating on electric 10:35 – 11:10 PM · 35 min',
  );
  // A line on each of the 4 days with history.
  assert.equal(
    count(
      Object.values(boxes())
        .map((b) => b.html)
        .join(''),
      /class="point-line/g,
    ),
    4,
  );
  // The zoom bar has no pop-up: the pointer goes as it moves there.
  point('pointermove', null, 600, {
    target: { closest: (selector) => (selector === '[data-zoom-bar]' ? {} : null) },
  });
  assert.equal(
    Object.values(boxes())
      .map((b) => b.html)
      .join(''),
    '',
  );
  // A zoom takes the pointer away; so does a new range.
  point('pointermove', MON, 1357);
  t.card._setZoom({ from: 1320, to: 1380 });
  assert.equal(
    Object.values(t.card.content.boxes)
      .map((b) => b.html)
      .join(''),
    '',
  );
  point('pointermove', MON, 504); // 504 px of 1440: 21 minutes into the hour.
  // In the zoom the strip is 60 minutes wide; the rows still give the whole events' times.
  assert.match(
    textOf(popupOf(boxes()[MON])),
    /^Mon 7 · 10:21 PM Schedule 10 – 11:30 PM Waiting for gas · stopped trying 10:05 – 11:12 PM/,
  );
  t.click({ 'data-preset': 'today' });
  assert.equal(
    Object.values(t.card.content.boxes)
      .map((b) => b.html)
      .join(''),
    '',
  );
});

test('dragging across the history strips selects part of the day; release zooms to it, Escape cancels', async () => {
  const t = await openWindow();
  await flush();
  // A strip 1440 px wide: a pixel is a minute.
  const point = pointing(t.card.window.listeners, 1440);
  const boxes = () => t.card.content.boxes;
  const all = () =>
    Object.values(boxes())
      .map((b) => b.html)
      .join('');
  const zoom = () => zoomOf(t.content());
  // A press that moves less than 4 px stays a hover, and the pointer is drawn as before.
  const down = point('pointerdown', MON, 600);
  assert.equal(down.prevented, true, 'no text selection while dragging');
  point('pointermove', MON, 603);
  assert.match(all(), /point-popup/);
  assert.equal(t.card.window.captured, null);
  point('pointerup', MON, 603);
  assert.deepEqual(zoom(), [0, 1440]);
  // Past 4 px the window captures the pointer and every strip shades the selection, exactly as dragged, never snapped,
  // with its times above the pressed strip only; the pointer goes.
  point('pointerdown', MON, 362);
  point('pointermove', MON, 400);
  assert.equal(t.card.window.captured, 4);
  assert.doesNotMatch(all(), /point-popup/);
  assert.equal(count(all(), /class="selection-band" style="left: 25\.14%; width: 2\.64%"/g), 4);
  assert.equal(count(all(), /class="selection-label"/g), 1);
  assert.match(boxes()[MON].html, /class="selection-label"[^>]*>6:02 – 6:40 AM · 38 min<\/span>/);
  // The same place again draws nothing new.
  const writes = boxes()[MON].writes;
  point('pointermove', MON, 400);
  assert.equal(boxes()[MON].writes, writes);
  // Backwards past the press, and off the strip (the captured pointer has no strip under it): still the drag's.
  point('pointermove', null, 241);
  assert.match(boxes()[MON].html, />4:01 – 6:02 AM · 2 h 1 m<\/span>/);
  // No minimum: under 15 minutes the label goes to the second, unless both ends are whole minutes.
  point('pointermove', null, 350);
  assert.match(boxes()[MON].html, />5:50 – 6:02 AM · 12 min<\/span>/);
  point('pointermove', null, 361.5);
  assert.match(boxes()[MON].html, />6:01:30 – 6:02:00 AM · 30 s<\/span>/);
  // Release: zoomed to the selection; the capture and the shading go.
  point('pointermove', null, 241);
  point('pointerup', null, 241);
  assert.deepEqual(zoom(), [241, 362]);
  assert.equal(t.card.window.captured, null);
  assert.doesNotMatch(all(), /selection-band/);
  // In the zoom the strip shows 121 minutes from 4:01 AM across 1440 px.
  point('pointerdown', MON, (30 / 121) * 1440);
  point('pointermove', MON, (90 / 121) * 1440);
  assert.match(boxes()[MON].html, />4:31 – 5:31 AM · 1 h<\/span>/);
  // Escape cancels it, without closing the window; release then does nothing.
  const escape = { key: 'Escape', prevented: false, preventDefault: () => (escape.prevented = true), target: {} };
  t.card.window.listeners.keydown(escape);
  assert.equal(escape.prevented, true);
  assert.doesNotMatch(all(), /selection-band/);
  assert.equal(t.card.window.captured, null);
  point('pointerup', MON, (90 / 121) * 1440);
  assert.deepEqual(zoom(), [241, 362]);
  // A cancelled pointer drops a selection too.
  point('pointerdown', MON, 0);
  point('pointermove', MON, 720);
  point('pointercancel', MON, 720);
  assert.deepEqual(zoom(), [241, 362]);
  assert.doesNotMatch(all(), /selection-band/);
  // A finger keeps pressing and sliding for the pointer; another button selects nothing.
  point('pointerdown', MON, 0, { pointerType: 'touch' });
  point('pointermove', MON, 720, { pointerType: 'touch' });
  assert.doesNotMatch(all(), /selection-band/);
  assert.match(all(), /point-popup/);
  point('pointerup', MON, 720, { pointerType: 'touch' });
  point('pointerdown', MON, 0, { button: 2 });
  point('pointermove', MON, 720, { button: 2 });
  assert.doesNotMatch(all(), /selection-band/);
  point('pointerup', MON, 720, { button: 2 });
  assert.deepEqual(zoom(), [241, 362]);
});

test('a finger on the card: the pop-up above it with room for the fingertip, or beside it; never below', async () => {
  const t = setup();
  await flush();
  // The card 320 px wide at x 84 with a 1 px border; its strips 288 px wide from x 100, 32 px tall at y 100, 170, 240.
  const haCard = t.card.haCard;
  haCard.getBoundingClientRect = () => ({ left: 84, top: 0, right: 404, bottom: 420, width: 320 });
  Object.assign(haCard, { clientLeft: 1, clientTop: 1 });
  haCard.layout = Object.fromEntries(
    DAY_KEYS.map((key, i) => [key, { left: 100, right: 388, width: 288, top: 100 + 70 * i, bottom: 132 + 70 * i }]),
  );
  // Opening and closing a day writes the card again, with the boxes laid out.
  t.tap(TODAY);
  t.tap(TODAY);
  const point = pointing(haCard.listeners, 288);
  const touch = { pointerType: 'touch', clientY: 16 };
  const boxes = haCard.boxes;
  // The top strip, pressed at 2:05 PM (x 269): no room above inside the card, which clips, so beside the finger on the
  // left (it is in the card's right half), 32 px from it and as wide as the room there, then measured again; level with
  // the finger, inside the card.
  point('pointerdown', TODAY, 845, touch);
  assert.match(boxes[TODAY].html, /<div class="point-popup touch" role="tooltip"/);
  assert.doesNotMatch(boxes[TODAY].html, /below/);
  assert.deepEqual(boxes[TODAY].popup.style, { maxWidth: '148px', left: '-11px', top: '-64px' });
  assert.equal(boxes[TODAY].popup.dataset.side, 'left');
  // A mouse there: above or below by popupBelow, along the strip by popupCentre, as before.
  point('pointerup', TODAY, 845, touch);
  point('pointermove', TODAY, 845);
  assert.match(boxes[TODAY].html, /<div class="point-popup below" role="tooltip"/);
  assert.deepEqual(boxes[TODAY].popup.style, { left: '168.9984px' });
  // The bottom strip pressed at 10 AM: room above, so above the finger, its bottom 48 px over the touch point.
  point('pointerout', TODAY, 845, { relatedTarget: { closest: () => null } });
  point('pointerdown', SUN, 600, touch);
  assert.match(boxes[SUN].html, /<div class="point-popup touch" role="tooltip"/);
  // Centred on the line at 120 px (10 AM): 112 px is half the pop-up.
  const { left, top } = boxes[SUN].popup.style;
  assert.deepEqual([parseFloat(left).toFixed(2), top], ['8.01', '-132px']);
  assert.equal(boxes[SUN].popup.dataset.side, 'above');
});
