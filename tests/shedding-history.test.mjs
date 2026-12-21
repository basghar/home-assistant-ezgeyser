import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAYS_SHOWN,
  HISTORY_KEYS,
  OUTCOME_LABELS,
  WHOLE_DAY,
  calendarDay,
  dayLabel,
  dayPart,
  dayRows,
  dayStart,
  dayWindows,
  episodesIn,
  minutesIn,
  overlap,
  percent,
  shortDuration,
  shownMinutes,
  shownSpan,
  spokenDuration,
  summary,
  timeRange,
  timeline,
  findEpisodes,
  historyRequest,
  overviewView,
  pointRows,
  pointSlack,
  pointView,
  pointerMinute,
  popupBelow,
  popupCentre,
  snapAt,
  snapPoints,
  toSeries,
  touchPlacement,
  withLive,
} from '../custom_components/ezgeyser/www/card/shedding-history.js';

// Wall-clock time in Asia/Karachi (UTC+5, no DST) in December 2026; 7 Dec 2026 is a Monday.
const at = (day, h, m, s = 0) => Date.UTC(2026, 11, day, h - 5, m, s);
const NOW = at(8, 10, 13);
const HASS = {
  locale: { language: 'en', time_format: '12', time_zone: 'server' },
  config: { time_zone: 'Asia/Karachi' },
};
const DAYS = dayWindows(NOW, 'Asia/Karachi');
const p = (s, t) => ({ s, t });
// Older ICU puts a narrow no-break space before AM/PM.
const plain = (text) => text.replace(/ /g, ' ');

const ids = {
  load_shedding: 'binary_sensor.geyser_gas_load_shedding',
  failed_ignitions: 'sensor.geyser_gas_failed_ignitions',
  burner_left: 'binary_sensor.geyser_heating_burner_1',
  burner_right: 'binary_sensor.geyser_heating_burner_2',
};

test('the history keys are card keys, and three days are shown', () => {
  assert.deepEqual(HISTORY_KEYS, [
    'load_shedding',
    'failed_ignitions',
    'burner_left',
    'burner_right',
    'element_1',
    'element_2',
    'target',
    'vacation',
    'timer',
    'bottom',
    'top',
  ]);
  assert.equal(DAYS_SHOWN, 3);
});

test('day windows are the last calendar days in the given zone, newest first', () => {
  assert.deepEqual(DAYS, [
    { start: at(8, 0, 0), end: at(9, 0, 0) },
    { start: at(7, 0, 0), end: at(8, 0, 0) },
    { start: at(6, 0, 0), end: at(7, 0, 0) },
  ]);
  assert.deepEqual(dayWindows(at(8, 0, 0), 'Asia/Karachi', 1), [{ start: at(8, 0, 0), end: at(9, 0, 0) }]);
  assert.deepEqual(dayWindows(at(8, 23, 59, 59), 'Asia/Karachi', 1), [{ start: at(8, 0, 0), end: at(9, 0, 0) }]);
  // Across a month end.
  assert.deepEqual(
    dayWindows(Date.UTC(2026, 2, 1, 10), 'Asia/Karachi').map((d) => d.start),
    [Date.UTC(2026, 1, 28, 19), Date.UTC(2026, 1, 27, 19), Date.UTC(2026, 1, 26, 19)],
  );
});

test('day windows without a zone follow the browser', () => {
  const date = new Date(NOW);
  const midnight = (i) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - i).getTime();
  assert.deepEqual(dayWindows(NOW, undefined), [
    { start: midnight(0), end: midnight(-1) },
    { start: midnight(1), end: midnight(0) },
    { start: midnight(2), end: midnight(1) },
  ]);
});

test('day windows stay on local midnight across DST changes', () => {
  const hours = (days) => days.map((d) => (d.end - d.start) / 36e5);
  // Spring forward on Sun 29 Mar 2026: a 23-hour day.
  const spring = dayWindows(Date.UTC(2026, 2, 30, 10), 'Europe/Berlin');
  assert.deepEqual(
    spring.map((d) => d.start),
    [Date.UTC(2026, 2, 29, 22), Date.UTC(2026, 2, 28, 23), Date.UTC(2026, 2, 27, 23)],
  );
  assert.deepEqual(hours(spring), [24, 23, 24]);
  // Fall back on Sun 25 Oct 2026: a 25-hour day.
  const fall = dayWindows(Date.UTC(2026, 9, 26, 10), 'Europe/Berlin');
  assert.equal(fall[1].start, Date.UTC(2026, 9, 24, 22));
  assert.deepEqual(hours(fall), [24, 25, 24]);
  // Chile skips midnight itself on Sun 6 Sep 2026: that day starts at 1:00 AM.
  const chile = dayWindows(Date.UTC(2026, 8, 7, 12), 'America/Santiago');
  assert.equal(chile[1].start, Date.UTC(2026, 8, 6, 4));
  assert.deepEqual(hours(chile), [24, 23, 24]);
});

test('the history request covers the days from 6 hours before the oldest midnight to now', () => {
  assert.deepEqual(historyRequest([ids.load_shedding, null, ids.burner_left], DAYS, NOW), {
    type: 'history/history_during_period',
    start_time: '2026-12-05T13:00:00.000Z',
    end_time: '2026-12-08T05:13:00.000Z',
    entity_ids: [ids.load_shedding, ids.burner_left],
    include_start_time_state: true,
    significant_changes_only: false,
    minimal_response: true,
    no_attributes: true,
  });
});

test('the history response becomes sorted series of changes by card key', () => {
  const series = toSeries(
    {
      [ids.load_shedding]: [
        { s: 'on', lu: 1800000300, lc: 1800000200 },
        { s: 'off', lu: 1800000100.5 },
        { s: 'off', lu: 1800000150 },
        { s: 'off', lu: 1800000400 },
        { s: 'off', lu: 1800000500, lc: 1800000450 },
      ],
      [ids.failed_ignitions]: [
        { s: '3', lu: 1800000000 },
        { s: '3', lu: 1800000010 },
        { s: '4', lu: 1800000020 },
      ],
      'sensor.someone_else': [{ s: 'on', lu: 1 }],
    },
    { ...ids, burner_right: null },
  );
  assert.deepEqual(Object.keys(series), HISTORY_KEYS);
  assert.deepEqual(series.load_shedding, [p('off', 1800000100500), p('on', 1800000200000), p('off', 1800000400000)]);
  assert.deepEqual(series.failed_ignitions, [p('3', 1800000000000), p('4', 1800000020000)]);
  // An entity with no data, and a key with no entity.
  assert.deepEqual(series.burner_left, []);
  assert.deepEqual(series.burner_right, []);
  assert.deepEqual(toSeries({}, {}), Object.fromEntries(HISTORY_KEYS.map((key) => [key, []])));
});

test('live states join the series only when something changed', () => {
  const series = {
    load_shedding: [p('off', 1000), p('on', 5000)],
    failed_ignitions: [p('4', 5000)],
    burner_left: [p('off', 1000)],
    burner_right: [],
  };
  const iso = (t) => new Date(t).toISOString();
  const states = {
    [ids.load_shedding]: { state: 'on', last_changed: iso(5000) },
    [ids.failed_ignitions]: { state: '4', last_changed: iso(4000) },
    [ids.burner_left]: { state: 'off', last_changed: iso(1000) },
  };
  assert.equal(withLive(series, ids, states), series);
  assert.equal(withLive(series, {}, states), series);
  assert.equal(withLive(series, ids, {}), series);

  // The wait ended: a new object with only that key's array replaced, the input untouched.
  const ended = { ...states, [ids.load_shedding]: { state: 'off', last_changed: iso(9000) } };
  const next = withLive(series, ids, ended);
  assert.notEqual(next, series);
  assert.deepEqual(next.load_shedding, [p('off', 1000), p('on', 5000), p('off', 9000)]);
  assert.equal(next.failed_ignitions, series.failed_ignitions);
  assert.deepEqual(series.load_shedding, [p('off', 1000), p('on', 5000)]);
  assert.equal(withLive(next, ids, ended), next);

  // The same state changed since (it went off and on in between); a change the clock puts earlier comes last.
  assert.deepEqual(
    withLive(series, ids, { [ids.load_shedding]: { state: 'on', last_changed: iso(7000) } }).load_shedding,
    [p('off', 1000), p('on', 5000), p('on', 7000)],
  );
  assert.deepEqual(
    withLive(series, ids, { [ids.failed_ignitions]: { state: '5', last_changed: iso(4500) } }).failed_ignitions,
    [p('4', 5000), p('5', 5000)],
  );
  // A key with no history yet.
  assert.deepEqual(
    withLive(series, ids, { [ids.burner_right]: { state: 'on', last_changed: iso(8000) } }).burner_right,
    [p('on', 8000)],
  );
});

// Series from Karachi wall times on 8 Dec: [state, h, m, s].
const on8 = (points) => points.map(([s, h, m, sec = 0]) => p(s, at(8, h, m, sec)));
const flameOff = on8([['off', 0, 0]]);

test('a single wait that the retry lights is one lit episode', () => {
  const series = {
    load_shedding: on8([
      ['off', 0, 0],
      ['on', 6, 48],
      ['off', 6, 58],
    ]),
    failed_ignitions: on8([
      ['5', 0, 0],
      ['6', 6, 48, 1],
    ]),
    burner_left: on8([
      ['off', 0, 0],
      ['on', 6, 58, 4],
    ]),
    burner_right: flameOff,
  };
  assert.deepEqual(findEpisodes(series, NOW), [
    {
      start: at(8, 6, 48),
      end: at(8, 6, 58, 4),
      lastWaitEnd: at(8, 6, 58),
      waits: 1,
      failed: 1,
      tries: 2,
      outcome: 'lit',
      waitStarts: [at(8, 6, 48)],
      litAt: at(8, 6, 58, 4),
    },
  ]);
});

test('the newest wait ending without a flame stays ongoing through the retry, then reads stopped', () => {
  const series = {
    load_shedding: on8([
      ['off', 0, 0],
      ['on', 9, 41],
      ['off', 10, 12],
    ]),
    burner_left: flameOff,
    burner_right: flameOff,
  };
  const during = findEpisodes(series, at(8, 10, 12, 30))[0];
  assert.equal(during.outcome, 'ongoing');
  assert.equal(during.end, at(8, 10, 12, 30));
  const after = findEpisodes(series, at(8, 10, 14, 1))[0];
  assert.equal(after.outcome, 'stopped');
  assert.equal(after.end, at(8, 10, 12));
  // A failed retry starts the next wait, which joins the same episode.
  const next = { ...series, load_shedding: [...series.load_shedding, ...on8([['on', 10, 13]])] };
  assert.equal(findEpisodes(next, at(8, 10, 13, 30))[0].outcome, 'ongoing');
  assert.equal(findEpisodes(next, at(8, 10, 13, 30)).length, 1);
});

test('a flame on either burner, or one already on, lights the episode', () => {
  const waits = on8([
    ['on', 7, 0],
    ['off', 7, 10],
  ]);
  const right = findEpisodes(
    { load_shedding: waits, burner_left: flameOff, burner_right: on8([['on', 7, 10, 59]]) },
    NOW,
  );
  assert.equal(right[0].outcome, 'lit');
  assert.equal(right[0].end, at(8, 7, 10, 59));
  // Seen on just before the wait flag cleared: lit when the wait ended.
  const early = findEpisodes({ load_shedding: waits, burner_left: on8([['on', 7, 9, 59]]) }, NOW);
  assert.equal(early[0].outcome, 'lit');
  assert.equal(early[0].end, at(8, 7, 10));
  // A flame after more than a minute is not this retry's.
  const late = findEpisodes({ load_shedding: waits, burner_left: on8([['on', 7, 11, 1]]) }, NOW);
  assert.equal(late[0].outcome, 'stopped');
});

test('waits the poll sees end for a few seconds join into one episode', () => {
  const series = {
    load_shedding: on8([
      ['on', 9, 0],
      ['off', 9, 10],
      ['on', 9, 10, 4],
      ['off', 9, 20],
      ['on', 9, 20, 3],
      ['off', 9, 30],
    ]),
    failed_ignitions: on8([
      ['10', 8, 0],
      ['11', 9, 0],
      ['12', 9, 10, 4],
      ['13', 9, 20, 3],
    ]),
    burner_left: flameOff,
    burner_right: flameOff,
  };
  assert.deepEqual(findEpisodes(series, NOW), [
    {
      start: at(8, 9, 0),
      end: at(8, 9, 30),
      lastWaitEnd: at(8, 9, 30),
      waits: 3,
      failed: 3,
      tries: 3,
      outcome: 'stopped',
      waitStarts: [at(8, 9, 0), at(8, 9, 10, 4), at(8, 9, 20, 3)],
      litAt: null,
    },
  ]);
});

test('failed retries the poll misses count from the running total', () => {
  // The flag stays on through two failed retries; the total rises with each, one count seen 4 s before the flag.
  const series = {
    load_shedding: on8([
      ['off', 8, 0],
      ['on', 9, 0],
      ['off', 9, 30],
    ]),
    failed_ignitions: on8([
      ['10', 8, 0],
      ['11', 8, 59, 56],
      ['12', 9, 10, 3],
      ['13', 9, 20, 2],
      ['14', 9, 40],
    ]),
    burner_left: on8([
      ['off', 8, 0],
      ['on', 9, 30, 3],
    ]),
  };
  const [episode] = findEpisodes(series, NOW);
  assert.deepEqual(
    { waits: episode.waits, failed: episode.failed, tries: episode.tries, outcome: episode.outcome },
    { waits: 1, failed: 3, tries: 4, outcome: 'lit' },
  );
});

test('a wait still on at the end of the history is ongoing until now', () => {
  const series = {
    load_shedding: on8([
      ['off', 8, 0],
      ['on', 9, 41],
      ['off', 9, 51],
      ['on', 9, 51, 3],
    ]),
    failed_ignitions: on8([
      ['0', 8, 0],
      ['1', 9, 41],
      ['2', 9, 51, 3],
      ['3', 10, 1, 2],
    ]),
    burner_left: flameOff,
    burner_right: flameOff,
  };
  assert.deepEqual(findEpisodes(series, NOW), [
    {
      start: at(8, 9, 41),
      end: NOW,
      lastWaitEnd: NOW,
      waits: 2,
      failed: 3,
      tries: 3,
      outcome: 'ongoing',
      waitStarts: [at(8, 9, 41), at(8, 9, 51, 3)],
      litAt: null,
    },
  ]);
});

test('a Home Assistant restart during a wait does not split the episode', () => {
  const series = {
    load_shedding: on8([
      ['on', 9, 0],
      ['unavailable', 9, 4],
      ['on', 9, 5],
      ['off', 9, 10],
    ]),
    failed_ignitions: on8([
      ['3', 8, 0],
      ['4', 9, 0],
      ['unavailable', 9, 4],
      ['4', 9, 5],
    ]),
    burner_left: on8([
      ['off', 8, 0],
      ['unavailable', 9, 4],
      ['off', 9, 5],
    ]),
  };
  const [episode, ...rest] = findEpisodes(series, NOW);
  assert.equal(rest.length, 0);
  assert.deepEqual(
    [episode.start, episode.end, episode.waits, episode.failed, episode.outcome],
    [at(8, 9, 0), at(8, 9, 10), 2, 1, 'stopped'],
  );
  // A restart longer than two minutes leaves two episodes.
  const long = { ...series, load_shedding: series.load_shedding.map((x, i) => (i === 2 ? p('on', at(8, 9, 7)) : x)) };
  assert.equal(findEpisodes(long, NOW).length, 2);
});

test('without the failed ignitions total, each wait counts as one failure', () => {
  const load_shedding = on8([
    ['on', 9, 0],
    ['off', 9, 10],
    ['on', 9, 10, 5],
    ['off', 9, 20],
  ]);
  for (const failed_ignitions of [undefined, [], on8([['7', 8, 0]]), on8([['unknown', 8, 0]])]) {
    const [episode] = findEpisodes({ load_shedding, failed_ignitions, burner_left: flameOff }, NOW);
    assert.deepEqual([episode.waits, episode.failed, episode.tries], [2, 2, 2]);
  }
});

test('a total that resets or falls is not counted as failures', () => {
  const series = {
    load_shedding: on8([
      ['on', 9, 0],
      ['off', 9, 10],
      ['on', 9, 10, 3],
      ['off', 9, 20],
    ]),
    failed_ignitions: on8([
      ['40', 8, 0],
      ['41', 9, 0],
      ['0', 9, 5],
      ['1', 9, 10, 3],
    ]),
  };
  assert.equal(findEpisodes(series, NOW)[0].failed, 2);
});

test('waits more than two minutes apart, or with a flame between them, are separate episodes', () => {
  const apart = {
    load_shedding: on8([
      ['on', 9, 0],
      ['off', 9, 10],
      ['on', 9, 12, 1],
      ['off', 9, 22, 1],
    ]),
    failed_ignitions: on8([
      ['0', 8, 0],
      ['1', 9, 0],
      ['2', 9, 12, 1],
    ]),
    burner_left: flameOff,
  };
  assert.deepEqual(
    findEpisodes(apart, NOW).map((e) => [e.start, e.end, e.failed, e.outcome]),
    [
      [at(8, 9, 0), at(8, 9, 10), 1, 'stopped'],
      [at(8, 9, 12, 1), at(8, 9, 22, 1), 1, 'stopped'],
    ],
  );

  const flame = {
    load_shedding: on8([
      ['on', 9, 0],
      ['off', 9, 10],
      ['on', 9, 11],
      ['off', 9, 21],
    ]),
    burner_left: flameOff,
    burner_right: on8([
      ['off', 8, 0],
      ['on', 9, 10, 2],
      ['off', 9, 10, 30],
    ]),
  };
  assert.deepEqual(
    findEpisodes(flame, NOW).map((e) => [e.start, e.end, e.outcome, e.tries]),
    [
      [at(8, 9, 0), at(8, 9, 10, 2), 'lit', 2],
      [at(8, 9, 11), at(8, 9, 21), 'stopped', 1],
    ],
  );
});

test('no load shedding history means no episodes', () => {
  assert.deepEqual(findEpisodes({}, NOW), []);
  assert.deepEqual(findEpisodes({ load_shedding: on8([['off', 0, 0]]) }, NOW), []);
});

// The timeline: what heated and what was planned.

const pts = (points) => on8(points.map(([s, h, m]) => [s, h, m]));

test('gas and electric are either burner or either element on; unavailable ends a stretch', () => {
  const series = {
    burner_left: pts([
      ['off', 0, 0],
      ['on', 6, 0],
      ['off', 6, 30],
      ['on', 7, 0],
    ]),
    burner_right: pts([
      ['on', 6, 20],
      ['off', 6, 45],
    ]),
    element_1: pts([
      ['on', 8, 0],
      ['unavailable', 8, 10],
      ['on', 8, 12],
      ['off', 8, 20],
    ]),
    element_2: pts([
      ['on', 8, 15],
      ['unknown', 8, 30],
    ]),
  };
  const t = timeline(series, NOW);
  // The burners overlap into one stretch; one still on runs to now.
  assert.deepEqual(t.gas, [
    [at(8, 6, 0), at(8, 6, 45)],
    [at(8, 7, 0), NOW],
  ]);
  assert.deepEqual(t.electric, [
    [at(8, 8, 0), at(8, 8, 10)],
    [at(8, 8, 12), at(8, 8, 30)],
  ]);
  // Missing entities leave their layers empty.
  assert.deepEqual(timeline({}, NOW), {
    gas: [],
    electric: [],
    schedule: [],
    timer: [],
    temperature: { key: 'bottom', points: [], unit: '°C' },
    bottom: { key: 'bottom', points: [], unit: '°C' },
  });
});

test('bottom temperature shares one scale across selected days and rescales to the visible hours', () => {
  const bottom = [
    p('30', at(6, 0, 0)),
    p('60', at(6, 12, 0)),
    p('10', at(7, 0, 0)),
    p('40', at(7, 5, 0)),
    p('45', at(7, 7, 0)),
    p('50', at(7, 8, 0)),
    p('90', at(7, 10, 0)),
    p('45', at(8, 0, 0)),
  ];
  const base = { episodes: [], timeline: timeline({ bottom }, NOW), days: DAYS, now: NOW, hass: HASS };
  const [today, monday, sunday] = overviewView(base).rows;
  assert.equal(sunday.temperature.path, 'M0 75H50V37.5H100');
  assert.equal(monday.temperature.scale, '10°C – 90°C');
  assert.match(monday.temperature.path, /^M0 100H.*V0H100$/);
  assert.equal(today.temperature.path, 'M0 56.25H42.569');
  // 6–10 AM includes Sunday's 30 and Monday's 40 already in effect at 6, but excludes the 90 at 10.
  const zoomed = dayRows({ ...base, zoom: { from: 360, to: 600 } });
  assert.deepEqual(
    zoomed.map((row) => row.temperature.path),
    ['M0 25H100', 'M0 50H25V25H50V0H100', 'M0 100H100'],
  );
  assert.ok(zoomed.every((row) => row.temperature.scale === '30°C – 50°C'));
  assert.match(zoomed[1].spoken, /bottom temperature 40°C – 50°C/);
  const single = dayRows({ ...base, days: [DAYS[0]] });
  assert.deepEqual(single[0].temperature, { key: 'bottom', path: 'M0 50H42.569', range: '45°C', scale: '45°C' });
  assert.equal(dayRows({ ...base, zoom: { from: 660, to: 720 } })[0].temperature, null);
});

test('unknown temperatures leave gaps on the line and in the pointer, including when zoomed into a gap', () => {
  const bottom = [
    p('unknown', at(7, 0, 0)),
    p('95.5', at(7, 6, 0)),
    p('unavailable', at(7, 12, 0)),
    p('104', at(7, 18, 0)),
    p('unknown', at(8, 0, 0)),
  ];
  const base = {
    episodes: [],
    timeline: timeline({ bottom }, NOW, '°C', { bottomUnit: '°F' }),
    days: DAYS,
    now: NOW,
    hass: HASS,
  };
  const [today, monday, sunday] = dayRows(base);
  assert.deepEqual(monday.temperature, {
    key: 'bottom',
    path: 'M25 100H50M75 0H100',
    range: '95.5°F – 104°F',
    scale: '95.5°F – 104°F',
  });
  assert.equal(today.temperature, null);
  assert.equal(sunday.temperature, null);
  assert.equal(dayRows({ ...base, zoom: { from: 780, to: 960 } })[1].temperature, null);
  const read = (minute) => pointView({ ...base, point: { day: monday.key, minute } }).temperature;
  assert.equal(read(359), null);
  assert.equal(read(360), '95.5°F');
  assert.equal(read(720), null);
  assert.equal(read(1080), '104°F');
  assert.equal(read(1440), '104°F');
});

test('a timer runs while its minutes left are above 0; a schedule while the target wants heat and nothing holds it', () => {
  const series = {
    timer: pts([
      ['0', 0, 0],
      ['45', 9, 0],
      ['44', 9, 1],
      ['1', 9, 44],
      ['0', 9, 45],
      ['unavailable', 9, 47],
      ['30', 9, 50],
    ]),
    target: pts([
      ['0', 0, 0],
      ['60', 5, 0],
      ['0.0', 7, 30],
      ['55', 8, 0],
      ['unknown', 10, 0],
    ]),
    vacation: pts([
      ['off', 0, 0],
      ['on', 8, 20],
      ['off', 8, 40],
    ]),
  };
  const t = timeline(series, NOW);
  // Counting down is one stretch; 0 or unavailable ends it; one still counting runs to now.
  assert.deepEqual(t.timer, [
    [at(8, 9, 0), at(8, 9, 45)],
    [at(8, 9, 50), NOW],
  ]);
  // Vacation holds the schedule back, a timer replaces it, and an unknown target ends it.
  assert.deepEqual(t.schedule, [
    [at(8, 5, 0), at(8, 7, 30)],
    [at(8, 8, 0), at(8, 8, 20)],
    [at(8, 8, 40), at(8, 9, 0)],
    [at(8, 9, 45), at(8, 9, 50)],
  ]);
  // A target of 0.01 or more is demand; below it, or not a number, is none. A schedule still on runs to now.
  const target = (state) => timeline({ target: pts([[state, 9, 0]]) }, NOW).schedule;
  assert.deepEqual(target('0.01'), [[at(8, 9, 0), NOW]]);
  for (const state of ['0', '0.004', '-5', '', 'unavailable', 'abc']) assert.deepEqual(target(state), [], state);
  // Vacation without a target reading, or with no vacation entity: the target alone decides.
  assert.deepEqual(timeline({ target: pts([['50', 9, 0]]), vacation: [] }, NOW).schedule, [[at(8, 9, 0), NOW]]);
  // The history has no units: the target sensor's unit, when given, turns °F and K back into °C.
  const fahrenheit = (state) => timeline({ target: pts([[state, 9, 0]]) }, NOW, '°F').schedule;
  assert.deepEqual(fahrenheit('32'), []);
  assert.deepEqual(fahrenheit('140'), [[at(8, 9, 0), NOW]]);
  assert.deepEqual(timeline({ target: pts([['273.15', 9, 0]]) }, NOW, 'K').schedule, []);
});

test('short durations as the design writes them', () => {
  assert.equal(shortDuration(40, 'en'), '40 min');
  assert.equal(shortDuration(60, 'en'), '1 h');
  assert.equal(shortDuration(65, 'en'), '1 h 5 m');
  assert.equal(shortDuration(250, 'en'), '4 h 10 m');
  // Whole minutes, at least one when there is any.
  assert.equal(shortDuration(0.2, 'en'), '1 min');
  assert.equal(shortDuration(59.6, 'en'), '1 h');
  assert.equal(shortDuration(0, 'en'), '0 min');
  assert.equal(shortDuration(1234 * 60, 'de'), '1.234 h');
});

// Episodes like the design's: two today (one ongoing), two on Monday, none on Sunday.
const tries = (start, n) => Array.from({ length: n }, (_, i) => start + i * 600000);
const design = [
  { start: at(7, 14, 20), end: at(7, 14, 50), waits: 3, failed: 3, tries: 4, outcome: 'lit' },
  { start: at(7, 22, 5), end: at(7, 23, 12), waits: 7, failed: 7, tries: 7, outcome: 'stopped' },
  { start: at(8, 6, 48), end: at(8, 6, 58), waits: 1, failed: 1, tries: 2, outcome: 'lit' },
  { start: at(8, 9, 41), end: NOW, waits: 3, failed: 3, tries: 3, outcome: 'ongoing' },
].map((e) => ({ ...e, lastWaitEnd: e.end, waitStarts: tries(e.start, e.waits) }));
// Gas after the lit tries, electric in Monday's evening wait; a schedule every morning, a timer on Monday afternoon.
const PLAN = {
  gas: [
    [at(7, 14, 50), at(7, 15, 30)],
    [at(8, 6, 58), at(8, 7, 40)],
  ],
  electric: [[at(7, 22, 35), at(7, 23, 12)]],
  schedule: [
    [at(6, 6, 0), at(6, 8, 0)],
    [at(7, 6, 0), at(7, 8, 0)],
    [at(7, 13, 0), at(7, 14, 0)],
    [at(8, 6, 0), at(8, 8, 0)],
  ],
  timer: [[at(7, 13, 30), at(7, 15, 0)]],
};

const NO_PLAN = { gas: [], electric: [], schedule: [], timer: [] };
const view = (episodes, hass = HASS, plan = PLAN) =>
  overviewView({ episodes, timeline: plan, days: DAYS, now: NOW, hass });

test('the overview shows each day newest first, as the design', () => {
  const { rows, total } = view(design);
  assert.deepEqual(
    rows.map((r) => [r.key, r.label, r.date, r.today]),
    [
      [String(at(8, 0, 0)), 'Today', 'Today', true],
      [String(at(7, 0, 0)), 'Mon 7', 'Mon, Dec 7', false],
      [String(at(6, 0, 0)), 'Sun 6', 'Sun, Dec 6', false],
    ],
  );

  const [today, monday, sunday] = rows;
  assert.deepEqual(today.bands, [{ left: '25.00%', width: '8.33%', kind: 'schedule' }]);
  assert.deepEqual(today.wait, [
    { left: '28.33%', width: '0.69%' },
    { left: '40.35%', width: '2.22%' },
  ]);
  assert.deepEqual(today.ticks, [{ left: '28.33%' }, { left: '40.35%' }, { left: '41.04%' }, { left: '41.74%' }]);
  assert.deepEqual(today.gas, [{ left: '29.03%', width: '2.92%' }]);
  assert.deepEqual(today.electric, []);
  // Today: the future dimmed from now, and a line at now.
  assert.deepEqual(today.veil, { left: '42.57%', width: '57.43%' });
  assert.deepEqual(today.now, { left: '42.57%' });
  assert.deepEqual(today.minutes, { wait: 42, gas: 42, electric: 0 });
  assert.deepEqual([today.waited, today.gasText, today.electricText], ['Waited 42 min', '42 min', '—']);
  assert.equal(today.spoken, 'Today: waited 42 minutes for gas, gas 42 minutes, electric none');
  assert.deepEqual(
    today.episodes.map((e) => ({ ...e, range: plain(e.range) })),
    [
      {
        key: String(at(8, 9, 41)),
        range: '9:41 AM – now',
        summary: '3 tries so far · all failed',
        duration: '32 min',
        outcome: 'ongoing',
        outcomeLabel: 'Ongoing',
      },
      {
        key: String(at(8, 6, 48)),
        range: '6:48 – 6:58 AM',
        summary: '2 tries · 1 failed',
        duration: '10 min',
        outcome: 'lit',
        outcomeLabel: 'Lit',
      },
    ],
  );

  // A timer wins over a schedule: the schedule is cut where the timer runs, the timer drawn after it.
  assert.deepEqual(monday.bands, [
    { left: '25.00%', width: '8.33%', kind: 'schedule' },
    { left: '54.17%', width: '2.08%', kind: 'schedule' },
    { left: '56.25%', width: '6.25%', kind: 'timer' },
  ]);
  assert.deepEqual([monday.veil, monday.now], [null, null]);
  assert.deepEqual(monday.minutes, { wait: 97, gas: 40, electric: 37 });
  assert.deepEqual([monday.waited, monday.gasText, monday.electricText], ['Waited 1 h 37 m', '40 min', '37 min']);
  assert.equal(monday.ticks.length, 10);
  assert.equal(monday.spoken, 'Mon 7: waited 1 hour 37 minutes for gas, gas 40 minutes, electric 37 minutes');
  assert.deepEqual(
    monday.episodes.map((e) => [plain(e.range), e.summary, e.duration, e.outcomeLabel]),
    [
      ['10:05 – 11:12 PM', '7 tries · all failed', '1 h 7 m', 'Stopped trying'],
      ['2:20 – 2:50 PM', '4 tries · 3 failed', '30 min', 'Lit'],
    ],
  );

  assert.deepEqual(
    [sunday.wait, sunday.ticks, sunday.gas, sunday.now, sunday.veil, sunday.episodes],
    [[], [], [], null, null, []],
  );
  assert.deepEqual([sunday.waited, sunday.gasText], ['No waiting', '—']);
  assert.equal(sunday.spoken, 'Sun 6: no waiting for gas, gas none, electric none');

  // The footer adds up the days' waits.
  assert.equal(total, '2 h 19 m');
  assert.equal(view([]).total, null);
});

test('an episode across midnight waits on both days and is listed under the day it started', () => {
  const episode = { start: at(6, 23, 50), end: at(7, 0, 30), waits: 4, failed: 4, tries: 4, outcome: 'stopped' };
  const lit = { start: at(7, 23, 55), end: at(8, 0, 5), waits: 1, failed: 1, tries: 2, outcome: 'lit' };
  const [today, monday, sunday] = overviewView({ episodes: [episode, lit], days: DAYS, now: NOW, hass: HASS }).rows;
  assert.deepEqual(sunday.wait, [{ left: '99.31%', width: '0.69%' }]);
  assert.deepEqual(monday.wait, [
    { left: '0.00%', width: '2.08%' },
    { left: '99.65%', width: '0.35%' },
  ]);
  assert.deepEqual(today.wait, [{ left: '0.00%', width: '0.35%' }]);
  // Without waitStarts, the episode's start is its one try.
  assert.deepEqual([sunday.ticks, monday.ticks, today.ticks], [[{ left: '99.31%' }], [{ left: '99.65%' }], []]);
  assert.deepEqual(
    sunday.episodes.map((e) => plain(e.range)),
    ['11:50 PM – 12:30 AM'],
  );
  assert.deepEqual(
    monday.episodes.map((e) => plain(e.range)),
    ['11:55 PM – 12:05 AM'],
  );
  assert.deepEqual(today.episodes, []);
  assert.deepEqual([sunday.minutes.wait, monday.minutes.wait, today.minutes.wait], [10, 35, 5]);
  // Without a timeline the plan and heat layers are empty.
  assert.deepEqual([today.bands, today.gas, today.electric], [[], [], []]);
});

test('an episode from before the oldest day is listed under it and counted from its midnight', () => {
  const before = { start: at(5, 23, 0), end: at(6, 0, 20), waits: 6, failed: 6, tries: 6, outcome: 'stopped' };
  const gone = { start: at(5, 20, 0), end: at(5, 20, 10), waits: 1, failed: 1, tries: 1, outcome: 'stopped' };
  const { rows, total } = view([gone, before]);
  const sunday = rows[2];
  assert.deepEqual(sunday.wait, [{ left: '0.00%', width: '1.39%' }]);
  assert.deepEqual(
    sunday.episodes.map((e) => [plain(e.range), e.duration]),
    [['11:00 PM – 12:20 AM', '1 h 20 m']],
  );
  assert.equal(total, '20 min');
  assert.deepEqual(view([gone]).rows[2].episodes, []);
});

test('the overview words every outcome, with one try said once', () => {
  const episode = (outcome, tries, failed, minutes = 10) => ({
    start: at(8, 7, 0),
    end: at(8, 7, minutes),
    waits: failed,
    failed,
    tries,
    outcome,
  });
  const words = (e) => {
    const [row] = view([e]).rows[0].episodes;
    return [row.summary, row.outcomeLabel];
  };
  assert.deepEqual(words(episode('lit', 2, 1)), ['2 tries · 1 failed', 'Lit']);
  assert.deepEqual(words(episode('lit', 4, 3)), ['4 tries · 3 failed', 'Lit']);
  assert.deepEqual(words(episode('stopped', 7, 7)), ['7 tries · all failed', 'Stopped trying']);
  assert.deepEqual(words(episode('stopped', 1, 1)), ['1 try · failed', 'Stopped trying']);
  assert.deepEqual(words({ ...episode('ongoing', 3, 3), end: NOW }), ['3 tries so far · all failed', 'Ongoing']);
  assert.deepEqual(words({ ...episode('ongoing', 1, 1), end: NOW }), ['1 try so far · failed', 'Ongoing']);
  // At least one minute, and hours past 60.
  const short = { ...episode('stopped', 1, 1), end: at(8, 7, 0, 20) };
  assert.equal(view([short]).rows[0].episodes[0].duration, '1 min');
  assert.equal(view([episode('stopped', 1, 1, 67)]).rows[0].episodes[0].duration, '1 h 7 m');
});

test('the range follows the 12 or 24 hour clock and the display zone', () => {
  const morning = { start: at(8, 6, 48), end: at(8, 6, 58), waits: 1, failed: 1, tries: 2, outcome: 'lit' };
  const noon = { start: at(8, 11, 50), end: at(8, 12, 10), waits: 2, failed: 2, tries: 2, outcome: 'stopped' };
  const ranges = (hass) =>
    view([morning, noon], hass)
      .rows[0].episodes.map((e) => plain(e.range))
      .reverse();
  assert.deepEqual(ranges(HASS), ['6:48 – 6:58 AM', '11:50 AM – 12:10 PM']);
  assert.deepEqual(ranges({ ...HASS, locale: { ...HASS.locale, time_format: '24' } }), [
    '06:48 – 06:58',
    '11:50 – 12:10',
  ]);
  // The zone that shows the times.
  const utc = { ...HASS, config: { time_zone: 'UTC' } };
  assert.deepEqual(ranges(utc), ['1:48 – 1:58 AM', '6:50 – 7:10 AM']);
});

test('a wait under a minute still draws and counts its minute', () => {
  const blink = { start: at(8, 7, 0), end: at(8, 7, 0, 20), waits: 1, failed: 1, tries: 1, outcome: 'stopped' };
  const { rows, total } = view([blink]);
  assert.deepEqual(rows[0].wait, [{ left: '29.17%', width: '0.35%' }]);
  assert.deepEqual([rows[0].minutes.wait, rows[0].waited, total], [1, 'Waited 1 min', '1 min']);
  assert.equal(rows[0].episodes[0].duration, '1 min');
});

test('the overview works from the history to the words', () => {
  const series = {
    load_shedding: on8([
      ['off', 0, 0],
      ['on', 6, 48],
      ['off', 6, 58],
      ['on', 9, 41],
    ]),
    failed_ignitions: on8([
      ['0', 0, 0],
      ['1', 6, 48],
      ['2', 9, 41],
      ['3', 9, 51, 3],
      ['4', 10, 1, 2],
    ]),
    burner_left: on8([
      ['off', 0, 0],
      ['on', 6, 58, 2],
      ['off', 7, 30],
    ]),
    burner_right: flameOff,
  };
  const { rows, total } = overviewView({
    episodes: findEpisodes(series, NOW),
    timeline: timeline(series, NOW),
    days: DAYS,
    now: NOW,
    hass: HASS,
  });
  assert.deepEqual(
    rows[0].episodes.map((e) => [plain(e.range), e.summary, e.duration]),
    [
      ['9:41 AM – now', '3 tries so far · all failed', '32 min'],
      ['6:48 – 6:58 AM', '2 tries · 1 failed', '10 min'],
    ],
  );
  assert.equal(rows[0].gasText, '32 min');
  assert.equal(rows[0].ticks.length, 2);
  assert.equal(total, '42 min');
});

test('a duration agrees with the clock times shown, whatever the seconds', () => {
  // 2:47:05 – 2:50:55 PM reads "2:47 – 2:50 PM": 3 minutes, not the 3.8 that rounds to 4.
  const episode = { start: at(8, 14, 47, 5), end: at(8, 14, 50, 55), waits: 1, failed: 1, tries: 2, outcome: 'lit' };
  const later = NOW + 6 * 36e5;
  const { rows, total } = overviewView({ episodes: [episode], days: DAYS, now: later, hass: HASS });
  assert.deepEqual(
    rows[0].episodes.map((e) => [plain(e.range), e.duration]),
    [['2:47 – 2:50 PM', '3 min']],
  );
  assert.deepEqual([total, rows[0].minutes.wait], ['3 min', 3]);
  // 2:47:55 – 2:48:05 PM is under a minute but crosses one: 1 min, as both ends say.
  assert.equal(shownMinutes({ ...episode, start: at(8, 14, 47, 55), end: at(8, 14, 48, 5) }), 1);
  // An ongoing episode counts whole minutes to now, which may be later than its end.
  const ongoing = { ...episode, start: at(8, 9, 41, 50), end: at(8, 10, 0), outcome: 'ongoing' };
  assert.equal(shownMinutes(ongoing, at(8, 10, 13, 59)), 32);
  assert.deepEqual(shownSpan(ongoing, at(8, 10, 13, 59)), { start: at(8, 9, 41), end: at(8, 10, 13) });
  assert.equal(shownMinutes(ongoing), 19);
});

// Day strips zoomed to part of the day.

const rows = (zoom, extra = {}) =>
  dayRows({ episodes: design, timeline: PLAN, days: DAYS, now: NOW, hass: HASS, zoom, ...extra });

test('a zoomed strip draws only the window, cut at its edges, as percent of the window', () => {
  // 6 – 8 AM: two hours, so a minute is 1/120 of the strip.
  const [today, monday] = rows({ from: 360, to: 480 });
  assert.deepEqual(today.bands, [{ left: '0.00%', width: '100.00%', kind: 'schedule' }]);
  assert.deepEqual(today.wait, [{ left: '40.00%', width: '8.33%' }]);
  assert.deepEqual(today.ticks, [{ left: '40.00%' }]);
  assert.deepEqual(today.gas, [{ left: '48.33%', width: '35.00%' }]);
  // Now (10:13 AM) is after the window: no veil, no line.
  assert.deepEqual([today.veil, today.now], [null, null]);
  assert.deepEqual(today.minutes, { wait: 10, gas: 42, electric: 0 });
  // Monday's waits and gas are all later in the day.
  assert.deepEqual([monday.wait, monday.ticks, monday.gas], [[], [], []]);
  assert.equal(monday.waited, 'No waiting');
  // The card's list still has every episode of the day.
  assert.equal(monday.episodes.length, 2);

  // 9 – 11 AM: today's ongoing wait is cut at now, the rest of the window veiled, now strictly inside.
  const [morning] = rows({ from: 540, to: 660 });
  assert.deepEqual(morning.wait, [{ left: '34.17%', width: '26.67%' }]);
  assert.deepEqual(morning.ticks, [{ left: '34.17%' }, { left: '42.50%' }, { left: '50.83%' }]);
  assert.deepEqual(morning.veil, { left: '60.83%', width: '39.17%' });
  assert.deepEqual(morning.now, { left: '60.83%' });
  assert.equal(morning.minutes.wait, 32);

  // A window wholly after now is all veil and has no line; one ending at now has neither.
  const [evening] = rows({ from: 1080, to: 1260 });
  assert.deepEqual([evening.veil, evening.now], [{ left: '0.00%', width: '100.00%' }, null]);
  const [upToNow] = dayRows({ episodes: [], days: DAYS, now: at(8, 11, 0), hass: HASS, zoom: { from: 600, to: 660 } });
  assert.deepEqual([upToNow.veil, upToNow.now], [null, null]);

  // Bars narrower than 0.35 % are widened, and kept inside the strip.
  const blip = { gas: [[at(7, 23, 59, 30), at(8, 0, 0)]], electric: [], schedule: [], timer: [] };
  const [, edge] = dayRows({ episodes: [], timeline: blip, days: DAYS, now: NOW, hass: HASS });
  assert.deepEqual(edge.gas, [{ left: '99.65%', width: '0.35%' }]);
  assert.deepEqual([edge.minutes.gas, edge.gasText], [1, '1 min']);
  assert.deepEqual(rows(WHOLE_DAY), rows(undefined));
});

test('on a DST day the window covers the same share of the day', () => {
  // Berlin springs forward on Sun 29 Mar 2026: a 23-hour day from 23:00 UTC on the 28th.
  const berlin = { ...HASS, config: { time_zone: 'Europe/Berlin' } };
  const now = Date.UTC(2026, 2, 30, 10);
  const days = dayWindows(now, 'Europe/Berlin');
  const spring = days[1];
  assert.equal(spring.end - spring.start, 23 * 36e5);
  // The second half of the day starts 11.5 hours in.
  assert.deepEqual(dayPart(spring, { from: 720, to: 1440 }), {
    from: spring.start + 11.5 * 36e5,
    to: spring.end,
  });
  const gas = [[spring.start + 11.5 * 36e5, spring.start + 12.65 * 36e5]];
  const plan = { gas, electric: [], schedule: [], timer: [] };
  const [, row] = dayRows({ episodes: [], timeline: plan, days, now, hass: berlin, zoom: { from: 720, to: 1440 } });
  assert.deepEqual(row.gas, [{ left: '0.00%', width: '10.00%' }]);
  assert.equal(row.minutes.gas, 69);
  assert.equal(row.label, 'Sun 29');
});

test('the shared helpers are exported for the details', () => {
  assert.equal(calendarDay(at(8, 0, 0), 'Asia/Karachi'), Date.UTC(2026, 11, 8));
  assert.equal(calendarDay(at(7, 23, 59, 59), 'Asia/Karachi'), Date.UTC(2026, 11, 7));
  assert.equal(dayStart(Date.UTC(2026, 11, 8), 'Asia/Karachi'), at(8, 0, 0));
  assert.equal(overlap(0, 10, 5, 20), 5);
  assert.equal(overlap(0, 10, 10, 20), 0);
  assert.deepEqual(OUTCOME_LABELS, { lit: 'Lit', stopped: 'Stopped trying', ongoing: 'Ongoing' });
  const lit = { start: at(8, 6, 48), end: at(8, 6, 58), waits: 1, failed: 1, tries: 2, outcome: 'lit' };
  assert.equal(plain(timeRange(lit, HASS)), '6:48 – 6:58 AM');
  assert.equal(summary(lit, 'en'), '2 tries · 1 failed');
  assert.equal(spokenDuration(61), '1 hour 1 minute');
  assert.equal(percent(12.345), '12.35%');
  assert.equal(dayLabel(DAYS[1], NOW, 'en', 'Asia/Karachi'), 'Mon 7');
  assert.equal(dayLabel(DAYS[0], NOW, 'en', 'Asia/Karachi'), 'Today');
  // Episodes inside a window: overlapping it, or starting in it.
  const before = { start: at(5, 20, 0), end: at(5, 20, 10) };
  const into = { start: at(5, 23, 0), end: at(6, 0, 20) };
  assert.deepEqual(episodesIn([before, into, lit], DAYS[2].start, DAYS[0].end), [into, lit]);
  assert.equal(minutesIn([into, lit], DAYS[2].start, DAYS[0].end), 30);
  // The overview's rows are the whole-day strip rows.
  assert.deepEqual(rows(WHOLE_DAY), view(design).rows);
});

// Pointing at a strip.

test('the pointed time: to 5 minutes where a pixel is over 2 minutes (always on the card), else to the minute', () => {
  // The card's whole day on about 310 px: 4.6 minutes a pixel.
  assert.equal(pointerMinute(155.3, 310), 720);
  assert.equal(pointerMinute(156, 310), 725);
  // 1.44 minutes a pixel: to the minute, unless the card asks for 5.
  assert.equal(pointerMinute(500.5, 1000), 721);
  assert.equal(pointerMinute(500.5, 1000, WHOLE_DAY, true), 720);
  // Exactly 2 minutes a pixel still counts as fine.
  assert.equal(pointerMinute(100.6, 720), 201);
  // In a zoom window, from its start; kept inside it.
  assert.equal(pointerMinute(200, 400, { from: 1080, to: 1260 }), 1170);
  assert.equal(pointerMinute(-12, 400, { from: 1080, to: 1260 }), 1080);
  assert.equal(pointerMinute(415, 400, { from: 1080, to: 1260 }), 1260);
  assert.equal(pointerMinute(-3, 310), 0);
  assert.equal(pointerMinute(320, 310), 1440);
  // A zoom under 15 minutes: to the second.
  assert.equal(pointerMinute(250, 600, { from: 600, to: 610 }) * 60, 36250);
  assert.equal(pointerMinute(251, 600, { from: 600, to: 610 }) * 60, 36251);
  assert.equal(pointerMinute(250, 600, { from: 600, to: 615 }), 606);
});

test('3 px of slack in milliseconds, at the strip width and the zoom', () => {
  assert.equal(pointSlack(DAYS[1], 1440), 3 * 60000);
  assert.equal(pointSlack(DAYS[1], 288), 15 * 60000);
  assert.equal(pointSlack(DAYS[1], 1200, { from: 1140, to: 1200 }), 9000);
  assert.equal(pointSlack(DAYS[1], 0), 0);
});

// What is under a time: `day` 0 today, 1 Monday, 2 Sunday, `h:m` on that day.
const under = (day, h, m, extra = {}) =>
  pointRows({
    time: DAYS[day].start + (h * 60 + m) * 60000,
    day: DAYS[day],
    episodes: design,
    timeline: PLAN,
    now: NOW,
    hass: HASS,
    ...extra,
  }).map((r) => [r.kind, r.title, plain(r.sub)]);

test('under the pointer: the timer or else the schedule, the wait, gas and electric, in that order', () => {
  // Monday 2:30 PM: inside the 1:30 – 3 PM timer and the lit wait; gas starts 20 minutes later.
  assert.deepEqual(under(1, 14, 30), [
    ['timer', 'Timer', '1:30 – 3 PM'],
    ['wait', 'Waiting for gas · then lit', '2:20 – 2:50 PM · 30 min · 3 failed tries'],
  ]);
  // A timer wins over a schedule; the schedule shows where no timer runs, inside it only.
  assert.deepEqual(
    under(1, 13, 45).map((r) => r[0]),
    ['timer'],
  );
  assert.deepEqual(under(1, 13, 15), [['schedule', 'Schedule', '1 – 2 PM']]);
  assert.deepEqual(under(1, 15, 1, { slack: 5 * 60000 }), [['gas', 'Heating on gas', '2:50 – 3:30 PM · 40 min']]);
  // The stopped wait with the electric backup in it.
  assert.deepEqual(under(1, 22, 40), [
    ['wait', 'Waiting for gas · stopped trying', '10:05 – 11:12 PM · 1 h 7 m · 7 failed tries'],
    ['electric', 'Heating on electric', '10:35 – 11:12 PM · 37 min'],
  ]);
  // Today's ongoing wait, and one failed try said once.
  assert.deepEqual(under(0, 10, 0), [['wait', 'Waiting for gas · ongoing', '9:41 AM – now · 32 min · 3 failed tries']]);
  assert.deepEqual(under(0, 6, 50), [
    ['schedule', 'Schedule', '6 – 8 AM'],
    ['wait', 'Waiting for gas · then lit', '6:48 – 6:58 AM · 10 min · 1 failed try'],
  ]);
  // Nothing under it.
  assert.deepEqual(under(2, 12, 0), []);
  assert.deepEqual(under(1, 10, 0), []);
});

test('the slack: the wait, gas and electric within it count, the nearest first; the schedule and timer do not', () => {
  // 2 minutes before Monday's lit wait: only with slack.
  assert.deepEqual(
    under(1, 14, 18).map((r) => r[0]),
    ['timer'],
  );
  assert.deepEqual(
    under(1, 14, 18, { slack: 3 * 60000 }).map((r) => r[0]),
    ['timer', 'wait'],
  );
  // Just after the 2 – 3 PM timer and the 1 – 2 PM schedule: never, whatever the slack.
  assert.deepEqual(
    under(1, 15, 0, { slack: 3 * 60000 }).map((r) => r[0]),
    ['gas'],
  );
  assert.deepEqual(
    under(1, 14, 2, { slack: 3 * 60000 }).map((r) => r[0]),
    ['timer'],
  );
  // Where a wait ends and the gas lights, both; of two runs within the slack, the one the time is inside.
  assert.deepEqual(
    under(0, 6, 58, { slack: 3 * 60000 }).map((r) => r[0]),
    ['schedule', 'wait', 'gas'],
  );
  const plan = {
    ...PLAN,
    gas: [
      [at(7, 9, 0), at(7, 9, 10)],
      [at(7, 9, 12), at(7, 9, 20)],
      [at(7, 9, 30), at(7, 9, 40)],
    ],
  };
  assert.deepEqual(under(1, 9, 24, { timeline: plan, slack: 6 * 60000 }), [
    ['gas', 'Heating on gas', '9:12 – 9:20 AM · 8 min'],
  ]);
  assert.deepEqual(under(1, 9, 27, { timeline: plan, slack: 6 * 60000 }), [
    ['gas', 'Heating on gas', '9:30 – 9:40 AM · 10 min'],
  ]);
  // Only what shows on the strip: not yesterday's late gas from just after midnight, nor gas outside the zoom.
  const late = { ...PLAN, gas: [[at(6, 23, 50), at(6, 23, 58)]] };
  assert.deepEqual(under(1, 0, 0, { timeline: late, slack: 15 * 60000 }), []);
  assert.deepEqual(
    under(2, 23, 59, { timeline: late, slack: 15 * 60000 }).map((r) => r[0]),
    ['gas'],
  );
  // Zoomed to 6 – 8 AM, Monday's afternoon gas is off the strip, however wide the slack.
  const zoomed = { from: at(7, 6, 0), to: at(7, 8, 0) };
  assert.deepEqual(under(1, 8, 0, { slack: 7 * 3600000, part: zoomed, episodes: [] }), []);
  assert.deepEqual(
    under(1, 8, 0, { slack: 7 * 3600000, episodes: [] }).map((r) => r[0]),
    ['gas'],
  );
});

test('under the pointer across midnight, still open at now, and in the future', () => {
  const night = { start: at(6, 23, 50), end: at(7, 0, 30), waits: 4, failed: 4, tries: 4, outcome: 'stopped' };
  const plan = { ...NO_PLAN, schedule: [[at(6, 23, 0), at(7, 1, 0)]], gas: [[at(8, 9, 0), NOW]] };
  assert.deepEqual(under(1, 0, 10, { episodes: [night], timeline: plan }), [
    ['schedule', 'Schedule', 'Sun 11 PM – 1 AM'],
    ['wait', 'Waiting for gas · stopped trying', 'Sun 11:50 PM – 12:30 AM · 40 min · 4 failed tries'],
  ]);
  assert.deepEqual(under(2, 23, 55, { episodes: [night], timeline: plan }), [
    ['schedule', 'Schedule', '11 PM – Mon 1 AM'],
    ['wait', 'Waiting for gas · stopped trying', '11:50 PM – Mon 12:30 AM · 40 min · 4 failed tries'],
  ]);
  // Gas still on at now ends in 'now'; past now today nothing is recorded yet, whatever the slack.
  assert.deepEqual(under(0, 10, 0, { episodes: [], timeline: plan }), [
    ['gas', 'Heating on gas', '9:00 AM – now · 1 h 13 m'],
  ]);
  assert.deepEqual(under(0, 10, 14, { episodes: [], timeline: plan, slack: 10 * 60000 }), []);
  // A 24-hour clock.
  const h24 = { ...HASS, locale: { ...HASS.locale, time_format: '24' } };
  assert.deepEqual(under(1, 14, 30, { hass: h24 }), [
    ['timer', 'Timer', '13:30 – 15:00'],
    ['wait', 'Waiting for gas · then lit', '14:20 – 14:50 · 30 min · 3 failed tries'],
  ]);
});

test('the pointer view: the day as its strip names it, the time, the line on the strip, the rows whole', () => {
  const base = { days: DAYS, episodes: design, timeline: PLAN, now: NOW, hass: HASS };
  const view = pointView({ ...base, point: { day: String(DAYS[1].start), minute: 870, flip: true, slack: 0 } });
  assert.deepEqual(
    { ...view, head: plain(view.head), rows: view.rows.map((r) => r.kind) },
    {
      day: String(DAYS[1].start),
      at: '60.42%',
      head: 'Mon 7 · 2:30 PM',
      temperature: null,
      edge: null,
      rows: ['timer', 'wait'],
      snapped: false,
      flip: true,
      touch: false,
    },
  );
  // Zoomed to 2:25 – 2:35 PM: the line in the middle; the rows still give the whole timer and wait.
  const zoomed = pointView({
    ...base,
    zoom: { from: 865, to: 875 },
    point: { day: String(DAYS[1].start), minute: 870 },
  });
  assert.equal(zoomed.at, '50.00%');
  assert.deepEqual(
    zoomed.rows.map((r) => plain(r.sub)),
    ['1:30 – 3 PM', '2:20 – 2:50 PM · 30 min · 3 failed tries'],
  );
  assert.equal(zoomed.flip, false);
  // That zoom is under 15 minutes, so the head says the second.
  const fine = pointView({
    ...base,
    zoom: { from: 865, to: 875 },
    point: { day: String(DAYS[1].start), minute: 870.75 },
  });
  assert.equal(plain(fine.head), 'Mon 7 · 2:30:45 PM');
  const today = pointView({ ...base, point: { day: String(DAYS[0].start), minute: 0 } });
  assert.deepEqual([plain(today.head), today.at, today.rows], ['Today · 12:00 AM', '0.00%', []]);
  assert.equal(pointView({ ...base, point: { day: '0', minute: 0 } }), null);
  assert.equal(pointView({ ...base, point: null }), null);
});

test('the pop-up: centred on the line, kept inside the strip, above unless it fits only below', () => {
  // The design's clamp: the centre at least `edge` px from the ends, or half the pop-up when that is wider.
  assert.equal(popupCentre(300, 1000, 200, 132), 300);
  assert.equal(popupCentre(20, 1000, 200, 132), 132);
  assert.equal(popupCentre(990, 1000, 200, 132), 868);
  assert.equal(popupCentre(20, 1000, 300, 132), 150);
  assert.equal(popupCentre(980, 1000, 300, 132), 850);
  // A strip narrower than that: centred on it.
  assert.equal(popupCentre(10, 220, 224, 113), 110);
  const box = { top: 0, bottom: 600 };
  // Room above: above.
  assert.equal(popupBelow({ strip: { top: 300, bottom: 330 }, box, height: 150 }), false);
  // Too little room above (the card's top strip): below.
  assert.equal(popupBelow({ strip: { top: 86, bottom: 118 }, box, height: 110 }), true);
  // The scroll box: below when the strip is less than 150 px from its top, though it would fit above.
  assert.equal(popupBelow({ strip: { top: 140, bottom: 170 }, box, height: 60, scrollBox: true }), true);
  assert.equal(popupBelow({ strip: { top: 200, bottom: 230 }, box, height: 150, scrollBox: true }), false);
  // ...and above after all when only that fits.
  assert.equal(
    popupBelow({ strip: { top: 140, bottom: 170 }, box: { top: 0, bottom: 200 }, height: 100, scrollBox: true }),
    false,
  );
  // Neither fits: the side with more room.
  assert.equal(popupBelow({ strip: { top: 60, bottom: 90 }, box: { top: 0, bottom: 200 }, height: 150 }), true);
  assert.equal(popupBelow({ strip: { top: 120, bottom: 150 }, box: { top: 0, bottom: 200 }, height: 150 }), false);
});

// Snapping to event edges.

// A day's snap points as [clock time, what, gap in minutes].
const snaps = (day, extra = {}) =>
  snapPoints({ day: DAYS[day], episodes: design, timeline: PLAN, now: NOW, hass: HASS, ...extra }).map((p) => [
    plain(new Date(p.time).toLocaleTimeString('en', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit' })),
    p.what,
    p.gap / 60000,
  ]);

test('the snap points: every start and end on the pointed day, each try, edges in one minute as one', () => {
  // Monday: the morning and midday schedule, the timer, the lit wait with its 3 tries and the gas after it, and the
  // stopped wait with its 7 tries, which ended as the electric backup stopped.
  assert.deepEqual(snaps(1), [
    ['6:00 AM', 'schedule started', Infinity],
    ['8:00 AM', 'schedule ended', Infinity],
    ['1:00 PM', 'schedule started', Infinity],
    ['1:30 PM', 'timer started', Infinity],
    ['2:00 PM', 'schedule ended', Infinity],
    ['2:20 PM', 'wait started, try 1 failed', Infinity],
    ['2:30 PM', 'try 2 failed', 10],
    ['2:40 PM', 'try 3 failed', 10],
    ['2:50 PM', 'wait ended, gas started', Infinity],
    ['3:00 PM', 'timer ended', Infinity],
    ['3:30 PM', 'gas stopped', Infinity],
    ['10:05 PM', 'wait started, try 1 failed', Infinity],
    ['10:15 PM', 'try 2 failed', 10],
    ['10:25 PM', 'try 3 failed', 10],
    ['10:35 PM', 'try 4 failed, electric started', Infinity],
    ['10:45 PM', 'try 5 failed', 10],
    ['10:55 PM', 'try 6 failed', 10],
    ['11:05 PM', 'try 7 failed', 10],
    ['11:12 PM', 'wait ended, electric stopped', Infinity],
  ]);
  // Inside the zoom window only.
  assert.deepEqual(
    snaps(1, { zoom: { from: 1380, to: 1440 } }).map((p) => p[0]),
    ['11:05 PM', '11:12 PM'],
  );
  // Today: the ongoing wait ends at now, which is no edge; nor is the end of gas still on at now.
  const open = { ...PLAN, gas: [...PLAN.gas, [at(8, 9, 50), NOW]] };
  assert.deepEqual(snaps(0, { timeline: open }), [
    ['6:00 AM', 'schedule started', Infinity],
    ['6:48 AM', 'wait started, try 1 failed', Infinity],
    ['6:58 AM', 'wait ended, gas started', Infinity],
    ['7:40 AM', 'gas stopped', Infinity],
    ['8:00 AM', 'schedule ended', Infinity],
    ['9:41 AM', 'wait started, try 1 failed', Infinity],
    ['9:50 AM', 'gas started', Infinity],
    ['9:51 AM', 'try 2 failed', 10],
    ['10:01 AM', 'try 3 failed', 10],
  ]);
  // Edges in one minute, whatever the seconds, are one point at the first, in the order timer or schedule, wait, try,
  // gas, electric; a minute apart they are two.
  const minute = {
    ...NO_PLAN,
    schedule: [[at(7, 18, 0), at(7, 21, 0, 40)]],
    gas: [[at(7, 20, 59, 50), at(7, 21, 30)]],
    electric: [[at(7, 21, 0, 10), at(7, 21, 1)]],
  };
  const merged = snapPoints({ day: DAYS[1], timeline: minute, now: NOW, hass: HASS });
  assert.deepEqual(
    merged.map((p) => [p.time, p.what]),
    [
      [at(7, 18, 0), 'schedule started'],
      [at(7, 20, 59, 50), 'gas started'],
      [at(7, 21, 0, 10), 'schedule ended, electric started'],
      [at(7, 21, 1), 'electric stopped'],
      [at(7, 21, 30), 'gas stopped'],
    ],
  );
});

test('snapping: the nearest point within 6 px; tries only 24 px or more apart; otherwise free', () => {
  const day = DAYS[1];
  const points = snapPoints({ day, episodes: design, timeline: PLAN, now: NOW, hass: HASS });
  const whole = dayPart(day);
  // `h:m` as px on a strip `width` px wide showing `zoom` (minutes), worked out exactly.
  const x = (h, m, width, zoom = WHOLE_DAY) => ((h * 60 + m - zoom.from) * width) / (zoom.to - zoom.from);
  const what = (snap) => snap && snap.what;
  // 1440 px: a pixel is a minute. 6 px from the timer's end snaps; 7 px does not.
  assert.equal(what(snapAt(points, x(15, 6, 1440), 1440, whole)), 'timer ended');
  assert.equal(snapAt(points, x(15, 7, 1440), 1440, whole), null);
  // Of two in reach, the nearer: 2:53 PM is 3 px from where the gas lit, and 2:56 PM 4 px from the timer's end.
  assert.equal(what(snapAt(points, x(14, 53, 1440), 1440, whole)), 'wait ended, gas started');
  assert.deepEqual(snapAt(points, x(14, 56, 1440), 1440, whole), { time: at(7, 15, 0), what: 'timer ended' });
  // The tries are 10 px apart: on the whole day they do not snap, so 2:30 PM is free, though a tick is under it.
  assert.equal(snapAt(points, x(14, 30, 1440), 1440, whole), null);
  // An episode's start is its first try, and always snaps.
  assert.equal(what(snapAt(points, x(14, 22, 1440), 1440, whole)), 'wait started, try 1 failed');
  // 24 px apart (2.4 px a minute) they snap; 23 px apart they do not.
  assert.equal(what(snapAt(points, x(14, 31, 3456), 3456, whole)), 'try 2 failed');
  assert.equal(snapAt(points, x(14, 31, 3312), 3312, whole), null);
  // Zoomed to 2 – 3 PM on 1200 px, 20 px a minute: each try snaps, and 6 px is 18 seconds.
  const window = { from: 840, to: 900 };
  const zoomed = dayPart(day, window);
  assert.equal(what(snapAt(points, x(14, 40, 1200, window) + 6, 1200, zoomed)), 'try 3 failed');
  assert.equal(snapAt(points, x(14, 40, 1200, window) + 7, 1200, zoomed), null);
  // A strip with no width snaps nowhere.
  assert.equal(snapAt(points, 0, 0, whole), null);
});

test('snapped: the head names the edge, the line sits on it, and what ends there still counts', () => {
  const base = { days: DAYS, episodes: design, timeline: PLAN, now: NOW, hass: HASS };
  const key = String(DAYS[1].start);
  const snapped = (time, what, zoom) =>
    pointView({ ...base, zoom, point: { day: key, minute: 0, snap: { time, what } } });
  // Where the gas lit at the end of the wait: the exact minute, though the card would round to 5.
  const lit = snapped(at(7, 14, 50), 'wait ended, gas started');
  assert.deepEqual(
    { ...lit, head: plain(lit.head), rows: lit.rows.map((r) => r.kind) },
    {
      day: key,
      at: '61.81%',
      head: 'Mon 7 · 2:50 PM',
      temperature: null,
      edge: 'wait ended, gas started',
      rows: ['timer', 'wait', 'gas'],
      snapped: true,
      flip: false,
      touch: false,
    },
  );
  // Zoomed, the line is at the edge's place in the window.
  assert.equal(snapped(at(7, 14, 40), 'try 3 failed', { from: 840, to: 900 }).at, '66.67%');
  // The schedule ended at 8 AM: pointing freely there it is past it, but snapped to its end it counts.
  assert.deepEqual(under(1, 8, 0), []);
  assert.deepEqual(under(1, 8, 0, { snapped: true }), [['schedule', 'Schedule', '6 – 8 AM']]);
  assert.deepEqual(
    under(1, 15, 0).map((r) => r[0]),
    ['gas'],
  );
  assert.deepEqual(
    under(1, 15, 0, { snapped: true }).map((r) => r[0]),
    ['timer', 'gas'],
  );
  // What starts later in the snapped minute counts too, as the head names it.
  const plan = { ...NO_PLAN, schedule: [[at(7, 18, 0), at(7, 21, 0)]], electric: [[at(7, 21, 0, 40), at(7, 22, 0)]] };
  assert.deepEqual(
    under(1, 21, 0, { timeline: plan, episodes: [], snapped: true }).map((r) => r[0]),
    ['schedule', 'electric'],
  );
  assert.deepEqual(under(1, 21, 0, { timeline: plan, episodes: [] }), []);
});

// Pointing by touch.

test('by touch the pop-up is never below the strip, whatever the room', () => {
  const base = { days: DAYS, episodes: design, timeline: PLAN, now: NOW, hass: HASS };
  const point = { day: String(DAYS[1].start), minute: 870, flip: true, touch: { x: 100, y: 15 } };
  const view = pointView({ ...base, point });
  assert.deepEqual([view.flip, view.touch], [false, true]);
  assert.deepEqual(
    [
      pointView({ ...base, point: { ...point, touch: null } }).flip,
      pointView({ ...base, point: { ...point, touch: null } }).touch,
    ],
    [true, false],
  );
});

test('a finger: the pop-up above it with room for the fingertip, else beside it, always inside', () => {
  // A 400 px card; a strip 30 px tall from x 20 to 380.
  const bounds = { left: 4, top: 4, right: 396, bottom: 496 };
  const strip = (top) => ({ left: 20, right: 380, top, bottom: top + 30 });
  const size = { width: 224, height: 100 };
  // Room above a low strip: the bottom 48 px above the finger (pressed mid-strip, so 33 px above the strip), centred on
  // the line as with a mouse.
  assert.deepEqual(touchPlacement({ touch: { x: 200, y: 315 }, strip: strip(300), size, bounds, edge: 113 }), {
    side: 'above',
    left: 88,
    top: 167,
    width: 224,
  });
  // Pressed at the strip's top edge: 48 px above the finger all the same.
  assert.equal(touchPlacement({ touch: { x: 200, y: 300 }, strip: strip(300), size, bounds }).top, 152);
  // Near either end: kept along the strip as with a mouse, clear of the finger above it.
  assert.equal(touchPlacement({ touch: { x: 25, y: 315 }, strip: strip(300), size, bounds, edge: 113 }).left, 21);
  assert.equal(touchPlacement({ touch: { x: 375, y: 315 }, strip: strip(300), size, bounds, edge: 113 }).left, 155);
  // The line where the pointer snapped, not the finger, centres it.
  assert.equal(
    touchPlacement({ touch: { x: 200, y: 315 }, strip: strip(300), size, bounds, line: 220, edge: 113 }).left,
    128,
  );
  // The top strip, 100 px from the card's top: no room above, so beside the finger, 32 px from it, on the left in the
  // right half (as wide as the room there) and on the right in the left half; level with the finger, kept inside.
  assert.deepEqual(touchPlacement({ touch: { x: 300, y: 115 }, strip: strip(100), size, bounds }), {
    side: 'left',
    left: 44,
    top: 65,
    width: 224,
  });
  assert.deepEqual(touchPlacement({ touch: { x: 60, y: 115 }, strip: strip(100), size, bounds }), {
    side: 'right',
    left: 92,
    top: 65,
    width: 224,
  });
  assert.equal(touchPlacement({ touch: { x: 60, y: 20 }, strip: strip(5), size, bounds }).top, 4);
  assert.equal(
    touchPlacement({
      touch: { x: 60, y: 480 },
      strip: { ...strip(0), top: 470 },
      size,
      bounds: { ...bounds, top: 380 },
    }).top,
    396,
  );
  // In the right half but with more room on the right than the pop-up's width on the left: the other side.
  assert.deepEqual(touchPlacement({ touch: { x: 210, y: 115 }, strip: strip(100), size, bounds }), {
    side: 'left',
    left: 4,
    top: 65,
    width: 174,
  });
  const narrow = { left: 4, top: 4, right: 296, bottom: 496 };
  // A 300 px card pressed near the middle: the wider side, as wide as it is, which the card sets and measures again.
  assert.deepEqual(touchPlacement({ touch: { x: 160, y: 115 }, strip: strip(100), size, bounds: narrow }), {
    side: 'left',
    left: 4,
    top: 65,
    width: 124,
  });
  assert.deepEqual(touchPlacement({ touch: { x: 140, y: 115 }, strip: strip(100), size, bounds: narrow }), {
    side: 'right',
    left: 172,
    top: 65,
    width: 124,
  });
  // Measured again at that width (taller), it stays there.
  assert.deepEqual(
    touchPlacement({ touch: { x: 160, y: 115 }, strip: strip(100), size: { width: 124, height: 180 }, bounds: narrow }),
    { side: 'left', left: 4, top: 25, width: 124 },
  );
});
