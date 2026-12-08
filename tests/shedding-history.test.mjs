import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAYS_SHOWN,
  HISTORY_KEYS,
  OUTCOME_LABELS,
  calendarDay,
  dayLabel,
  dayStart,
  dayWindows,
  episodesIn,
  minutesIn,
  overlap,
  percent,
  shownMinutes,
  shownSpan,
  spokenDuration,
  stripRows,
  summary,
  timeRange,
  findEpisodes,
  historyRequest,
  overviewView,
  toSeries,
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
  assert.deepEqual(HISTORY_KEYS, ['load_shedding', 'failed_ignitions', 'burner_left', 'burner_right']);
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
  assert.deepEqual(toSeries({}, {}), { load_shedding: [], failed_ignitions: [], burner_left: [], burner_right: [] });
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

// Episodes like the design's: two today (one ongoing), two on Monday, none on Sunday.
const design = [
  { start: at(7, 14, 20), end: at(7, 14, 50), waits: 3, failed: 3, tries: 4, outcome: 'lit' },
  { start: at(7, 22, 5), end: at(7, 23, 12), waits: 7, failed: 7, tries: 7, outcome: 'stopped' },
  { start: at(8, 6, 48), end: at(8, 6, 58), waits: 1, failed: 1, tries: 2, outcome: 'lit' },
  { start: at(8, 9, 41), end: NOW, waits: 3, failed: 3, tries: 3, outcome: 'ongoing' },
].map((e) => ({ ...e, lastWaitEnd: e.end }));

const view = (episodes, hass = HASS) => overviewView({ episodes, days: DAYS, now: NOW, hass });

test('the overview shows each day newest first, as the design', () => {
  const { rows, totalMs, total } = view(design);
  assert.deepEqual(
    rows.map((r) => [r.key, r.label, r.today]),
    [
      [String(at(8, 0, 0)), 'Today', true],
      [String(at(7, 0, 0)), 'Mon 7', false],
      [String(at(6, 0, 0)), 'Sun 6', false],
    ],
  );

  const [today, monday, sunday] = rows;
  assert.deepEqual(today.bands, [
    { left: '28.33%', width: '0.97%', ongoing: false },
    { left: '40.35%', width: '2.22%', ongoing: true },
  ]);
  assert.deepEqual(today.dots, [{ left: '29.03%' }]);
  assert.deepEqual(today.now, { left: '42.57%', futureWidth: '57.43%' });
  assert.deepEqual(
    today.episodes.map((e) => ({ ...e, range: plain(e.range) })),
    [
      {
        range: '9:41 AM – now',
        summary: '3 tries so far · all failed',
        duration: '32 min',
        outcome: 'ongoing',
        outcomeLabel: 'Ongoing',
      },
      {
        range: '6:48 – 6:58 AM',
        summary: '2 tries · 1 failed',
        duration: '10 min',
        outcome: 'lit',
        outcomeLabel: 'Lit',
      },
    ],
  );
  assert.equal(today.spoken, 'Today, 2 load shedding episodes, 42 minutes without gas');

  assert.deepEqual(monday.bands, [
    { left: '59.72%', width: '2.08%', ongoing: false },
    { left: '92.01%', width: '4.65%', ongoing: false },
  ]);
  assert.deepEqual(monday.dots, [{ left: '61.81%' }]);
  assert.equal(monday.now, null);
  assert.deepEqual(
    monday.episodes.map((e) => [plain(e.range), e.summary, e.duration, e.outcomeLabel]),
    [
      ['10:05 – 11:12 PM', '7 tries · all failed', '1 h 7 min', 'Stopped trying'],
      ['2:20 – 2:50 PM', '4 tries · 3 failed', '30 min', 'Lit'],
    ],
  );
  assert.equal(monday.spoken, 'Mon 7, 2 load shedding episodes, 1 hour 37 minutes without gas');

  assert.deepEqual([sunday.bands, sunday.dots, sunday.now, sunday.episodes], [[], [], null, []]);
  assert.equal(sunday.spoken, 'Sun 6, no load shedding');

  assert.equal(totalMs, 139 * 60000);
  assert.equal(total, '2 h 19 min');
});

test('an episode across midnight is banded on both days and listed under the day it started', () => {
  const episode = { start: at(6, 23, 50), end: at(7, 0, 30), waits: 4, failed: 4, tries: 4, outcome: 'stopped' };
  const lit = { start: at(7, 23, 55), end: at(8, 0, 5), waits: 1, failed: 1, tries: 2, outcome: 'lit' };
  const [today, monday, sunday] = view([episode, lit]).rows;
  // Clamped at the end of the day; at least 14 minutes wide otherwise.
  assert.deepEqual(sunday.bands, [{ left: '99.31%', width: '0.69%', ongoing: false }]);
  assert.deepEqual(monday.bands, [
    { left: '0.00%', width: '2.08%', ongoing: false },
    { left: '99.65%', width: '0.35%', ongoing: false },
  ]);
  assert.deepEqual(today.bands, [{ left: '0.00%', width: '0.97%', ongoing: false }]);
  // The flame lit after midnight: the dot is on that day only.
  assert.deepEqual([sunday.dots, monday.dots, today.dots], [[], [], [{ left: '0.35%' }]]);
  assert.deepEqual(
    sunday.episodes.map((e) => plain(e.range)),
    ['11:50 PM – 12:30 AM'],
  );
  assert.deepEqual(
    monday.episodes.map((e) => plain(e.range)),
    ['11:55 PM – 12:05 AM'],
  );
  assert.deepEqual(today.episodes, []);
  assert.equal(sunday.spoken, 'Sun 6, 1 load shedding episode, 10 minutes without gas');
  assert.equal(monday.spoken, 'Mon 7, 2 load shedding episodes, 35 minutes without gas');
  assert.equal(today.spoken, 'Today, 1 load shedding episode, 5 minutes without gas');
});

test('an episode from before the oldest day is listed under it and counted from its midnight', () => {
  const before = { start: at(5, 23, 0), end: at(6, 0, 20), waits: 6, failed: 6, tries: 6, outcome: 'stopped' };
  const gone = { start: at(5, 20, 0), end: at(5, 20, 10), waits: 1, failed: 1, tries: 1, outcome: 'stopped' };
  const { rows, totalMs, total } = view([gone, before]);
  const sunday = rows[2];
  assert.deepEqual(sunday.bands, [{ left: '0.00%', width: '1.39%', ongoing: false }]);
  assert.deepEqual(
    sunday.episodes.map((e) => [plain(e.range), e.duration]),
    [['11:00 PM – 12:20 AM', '1 h 20 min']],
  );
  assert.equal(totalMs, 20 * 60000);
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
  assert.equal(view([episode('stopped', 1, 1, 67)]).rows[0].episodes[0].duration, '1 h 7 min');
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

test('with no time without gas in the shown days, there is no total', () => {
  const empty = view([]);
  assert.deepEqual([empty.totalMs, empty.total], [0, null]);
  const blink = { start: at(8, 7, 0), end: at(8, 7, 0, 20), waits: 1, failed: 1, tries: 1, outcome: 'stopped' };
  // Both ends show 7:00, so no whole minute passed; the spoken day still says at least a minute.
  const short = view([blink]);
  assert.deepEqual([short.totalMs, short.total], [0, null]);
  assert.equal(short.rows[0].spoken, 'Today, 1 load shedding episode, 1 minute without gas');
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
  const { rows, total } = view(findEpisodes(series, NOW));
  assert.deepEqual(
    rows[0].episodes.map((e) => [plain(e.range), e.summary, e.duration]),
    [
      ['9:41 AM – now', '3 tries so far · all failed', '32 min'],
      ['6:48 – 6:58 AM', '2 tries · 1 failed', '10 min'],
    ],
  );
  assert.equal(total, '42 min');
});

test('a duration agrees with the clock times shown, whatever the seconds', () => {
  // 2:47:05 – 2:50:55 PM reads "2:47 – 2:50 PM": 3 minutes, not the 3.8 that rounds to 4.
  const episode = { start: at(8, 14, 47, 5), end: at(8, 14, 50, 55), waits: 1, failed: 1, tries: 2, outcome: 'lit' };
  const later = NOW + 6 * 36e5;
  const { rows, total, totalMs } = overviewView({ episodes: [episode], days: DAYS, now: later, hass: HASS });
  assert.deepEqual(
    rows[0].episodes.map((e) => [plain(e.range), e.duration]),
    [['2:47 – 2:50 PM', '3 min']],
  );
  assert.deepEqual([total, totalMs], ['3 min', 3 * 60000]);
  assert.equal(rows[0].spoken, 'Today, 1 load shedding episode, 3 minutes without gas');
  // 2:47:55 – 2:48:05 PM is under a minute but crosses one: 1 min, as both ends say.
  assert.equal(shownMinutes({ ...episode, start: at(8, 14, 47, 55), end: at(8, 14, 48, 5) }), 1);
  // An ongoing episode counts whole minutes to now, which may be later than its end.
  const ongoing = { ...episode, start: at(8, 9, 41, 50), end: at(8, 10, 0), outcome: 'ongoing' };
  assert.equal(shownMinutes(ongoing, at(8, 10, 13, 59)), 32);
  assert.deepEqual(shownSpan(ongoing, at(8, 10, 13, 59)), { start: at(8, 9, 41), end: at(8, 10, 13) });
  assert.equal(shownMinutes(ongoing), 19);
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
  // The overview's rows are the strip rows.
  assert.deepEqual(stripRows({ episodes: design, days: DAYS, now: NOW, hass: HASS }), view(design).rows);
});
