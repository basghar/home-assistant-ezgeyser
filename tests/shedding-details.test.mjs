import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EPISODES_SHOWN,
  EPISODES_SHOWN_NARROW,
  MAX_DAYS,
  PRESETS,
  PRESET_DAYS,
  SCROLL_DAYS,
  WHOLE_DAY,
  ZOOM_EDGE,
  ZOOM_MIN,
  ZOOM_STEP,
  atToday,
  customRange,
  detailsRequest,
  detailsView,
  episodeDetails,
  historyStart,
  presetRange,
  rangeWindows,
  selectionView,
  shiftRange,
  stripMinute,
  stripSelection,
  zoomDrag,
  zoomDragTo,
  zoomKey,
} from '../custom_components/ezgeyser/www/card/shedding-details.js';

const ZONE = 'Asia/Karachi';
// Wall-clock time in Asia/Karachi (UTC+5, no DST); 8 Dec 2026 is a Tuesday. Months count from 1 here.
const atIn = (month, day, h, m, s = 0) => Date.UTC(2026, month - 1, day, h - 5, m, s);
const at = (day, h, m, s = 0) => atIn(12, day, h, m, s);
const NOW = at(8, 10, 13);
const HASS = {
  locale: { language: 'en', time_format: '12', time_zone: 'server' },
  config: { time_zone: ZONE },
};
// Older ICU puts a narrow no-break space before AM/PM.
const plain = (text) => text.replace(/ /g, ' ');

const ids = {
  load_shedding: 'binary_sensor.geyser_gas_load_shedding',
  failed_ignitions: 'sensor.geyser_gas_failed_ignitions',
  burner_left: 'binary_sensor.geyser_heating_burner_1',
  burner_right: 'binary_sensor.geyser_heating_burner_2',
};

const episode = (start, end, failed, outcome, extra = {}) => ({
  start,
  end,
  lastWaitEnd: end,
  waits: failed,
  failed,
  tries: outcome === 'lit' ? failed + 1 : failed,
  outcome,
  waitStarts: Array.from({ length: failed }, (_, i) => start + i * 600000),
  litAt: outcome === 'lit' ? end : null,
  ...extra,
});

// The design's week: Thu Dec 3 to today, one ongoing.
const WEEK = [
  episode(at(3, 21, 15), at(3, 21, 45), 3, 'lit'),
  episode(at(4, 6, 48), at(4, 6, 58), 1, 'lit'),
  episode(at(5, 11, 2), at(5, 12, 32), 9, 'lit'),
  episode(at(7, 14, 20), at(7, 14, 50), 3, 'lit'),
  episode(at(7, 22, 5), at(7, 23, 12), 7, 'stopped'),
  episode(at(8, 9, 41), NOW, 3, 'ongoing'),
];
// The design's month adds two lit episodes after history starts on Sun, Nov 29.
const MONTH = [
  episode(atIn(11, 30, 8, 0), atIn(11, 30, 8, 40), 4, 'lit'),
  episode(atIn(12, 1, 19, 0), atIn(12, 1, 19, 20), 2, 'lit'),
  ...WEEK,
];
const SINCE = atIn(11, 29, 14, 0);

const view = (range, episodes, extra = {}) =>
  detailsView({ episodes, range, windows: rangeWindows(range, ZONE), now: NOW, hass: HASS, ...extra });

test('the presets, their lengths and the limits', () => {
  assert.deepEqual(PRESETS, ['today', 'week', 'month', 'custom']);
  assert.deepEqual(PRESET_DAYS, { today: 1, week: 7, month: 30 });
  assert.equal(MAX_DAYS, 31);
  assert.deepEqual([EPISODES_SHOWN, EPISODES_SHOWN_NARROW, SCROLL_DAYS], [9, 5, 7]);
  assert.deepEqual([ZOOM_STEP, ZOOM_MIN * 60, ZOOM_EDGE], [5, 1, 9]);
  assert.deepEqual(WHOLE_DAY, { from: 0, to: 1440 });
});

test('a preset range ends today in the given zone', () => {
  assert.deepEqual(presetRange('today', NOW, ZONE), { preset: 'today', from: '2026-12-08', to: '2026-12-08' });
  assert.deepEqual(presetRange('week', NOW, ZONE), { preset: 'week', from: '2026-12-02', to: '2026-12-08' });
  assert.deepEqual(presetRange('month', NOW, ZONE), { preset: 'month', from: '2026-11-09', to: '2026-12-08' });
  assert.deepEqual(presetRange('custom', NOW, ZONE), { preset: 'custom', from: '2026-12-02', to: '2026-12-08' });
  // Just after midnight in Karachi it is already the next day there, but not in UTC.
  assert.deepEqual(presetRange('today', at(9, 0, 30), ZONE).to, '2026-12-09');
  assert.deepEqual(presetRange('today', at(9, 0, 30), 'UTC').to, '2026-12-08');
  // Across a year end.
  assert.deepEqual(presetRange('week', Date.UTC(2027, 0, 2, 12), ZONE), {
    preset: 'week',
    from: '2026-12-27',
    to: '2027-01-02',
  });
});

test('a custom range is swapped, kept up to today and cut to the newest 31 days', () => {
  assert.deepEqual(customRange('2026-12-03', '2026-12-05', NOW, ZONE), {
    preset: 'custom',
    from: '2026-12-03',
    to: '2026-12-05',
  });
  assert.deepEqual(customRange('2026-12-05', '2026-12-03', NOW, ZONE), {
    preset: 'custom',
    from: '2026-12-03',
    to: '2026-12-05',
  });
  assert.deepEqual(customRange('2026-12-06', '2026-12-20', NOW, ZONE), {
    preset: 'custom',
    from: '2026-12-06',
    to: '2026-12-08',
  });
  assert.deepEqual(customRange('2026-12-10', '2026-12-20', NOW, ZONE), {
    preset: 'custom',
    from: '2026-12-08',
    to: '2026-12-08',
  });
  assert.deepEqual(customRange('2026-01-01', '2026-12-08', NOW, ZONE), {
    preset: 'custom',
    from: '2026-11-08',
    to: '2026-12-08',
  });
  // One date missing or invalid: that one day; both: the last 7 days.
  assert.deepEqual(customRange('', '2026-12-04', NOW, ZONE), {
    preset: 'custom',
    from: '2026-12-04',
    to: '2026-12-04',
  });
  assert.deepEqual(customRange('2026-02-30', undefined, NOW, ZONE), {
    preset: 'custom',
    from: '2026-12-02',
    to: '2026-12-08',
  });
});

test('shifting a range keeps its length and never passes today', () => {
  const week = presetRange('week', NOW, ZONE);
  const back = shiftRange(week, -1, NOW, ZONE);
  assert.deepEqual(back, { preset: 'week', from: '2026-11-25', to: '2026-12-01' });
  assert.deepEqual(shiftRange(back, 1, NOW, ZONE), week);
  assert.deepEqual(shiftRange(week, 1, NOW, ZONE), week);
  // A part step forward stops at today.
  const custom = { preset: 'custom', from: '2026-12-03', to: '2026-12-05' };
  assert.deepEqual(shiftRange(custom, 1, NOW, ZONE), { preset: 'custom', from: '2026-12-06', to: '2026-12-08' });
  assert.deepEqual(shiftRange({ ...custom, to: '2026-12-06' }, 1, NOW, ZONE), {
    preset: 'custom',
    from: '2026-12-05',
    to: '2026-12-08',
  });
  // Across a month end.
  assert.deepEqual(shiftRange(presetRange('today', NOW, ZONE), -8, NOW, ZONE).from, '2026-12-07');
  assert.deepEqual(shiftRange({ preset: 'today', from: '2026-12-01', to: '2026-12-01' }, -1, NOW, ZONE), {
    preset: 'today',
    from: '2026-11-30',
    to: '2026-11-30',
  });
  assert.equal(atToday(week, NOW, ZONE), true);
  assert.equal(atToday(back, NOW, ZONE), false);
});

test('range windows are local midnights, newest first', () => {
  assert.deepEqual(rangeWindows({ preset: 'custom', from: '2026-12-03', to: '2026-12-05' }, ZONE), [
    { start: at(5, 0, 0), end: at(6, 0, 0) },
    { start: at(4, 0, 0), end: at(5, 0, 0) },
    { start: at(3, 0, 0), end: at(4, 0, 0) },
  ]);
  assert.deepEqual(rangeWindows(presetRange('today', NOW, ZONE), ZONE), [{ start: at(8, 0, 0), end: at(9, 0, 0) }]);
  const month = rangeWindows(presetRange('month', NOW, ZONE), ZONE);
  assert.equal(month.length, 30);
  assert.equal(month[29].start, atIn(11, 9, 0, 0));
});

test('range windows stay on local midnight across DST changes', () => {
  const hours = (windows) => windows.map((w) => (w.end - w.start) / 36e5);
  // Spring forward on Sun 29 Mar 2026 in Berlin: a 23-hour day.
  const spring = rangeWindows({ preset: 'custom', from: '2026-03-27', to: '2026-03-30' }, 'Europe/Berlin');
  assert.deepEqual(
    spring.map((w) => w.start),
    [Date.UTC(2026, 2, 29, 22), Date.UTC(2026, 2, 28, 23), Date.UTC(2026, 2, 27, 23), Date.UTC(2026, 2, 26, 23)],
  );
  assert.deepEqual(hours(spring), [24, 23, 24, 24]);
  // Fall back on Sun 25 Oct 2026: a 25-hour day, inside a 31-day range.
  const fall = rangeWindows(
    customRange('2026-10-01', '2026-11-05', Date.UTC(2026, 10, 6), 'Europe/Berlin'),
    'Europe/Berlin',
  );
  assert.equal(fall.length, 31);
  assert.equal(fall[30].start, Date.UTC(2026, 9, 5, 22));
  assert.equal(fall[0].end, Date.UTC(2026, 10, 5, 23));
  assert.equal(hours(fall).filter((h) => h === 25).length, 1);
  assert.equal(
    hours(fall).reduce((a, b) => a + b),
    31 * 24 + 1,
  );
  // Windows join without gaps.
  fall.slice(1).forEach((w, i) => assert.equal(w.end, fall[i].start));
  // Chile skips midnight itself on Sun 6 Sep 2026: that day starts at 1:00 AM.
  const chile = rangeWindows({ preset: 'custom', from: '2026-09-06', to: '2026-09-06' }, 'America/Santiago');
  assert.deepEqual(chile, [{ start: Date.UTC(2026, 8, 6, 4), end: Date.UTC(2026, 8, 7, 3) }]);
});

test('the details request is the history request, ending now or at the range end', () => {
  const windows = rangeWindows(presetRange('week', NOW, ZONE), ZONE);
  const request = detailsRequest([ids.load_shedding, null, ids.burner_left], windows, NOW);
  assert.equal(request.type, 'history/history_during_period');
  assert.equal(request.start_time, '2026-12-01T13:00:00.000Z');
  assert.equal(request.end_time, new Date(NOW).toISOString());
  assert.deepEqual(request.entity_ids, [ids.load_shedding, ids.burner_left]);
  const past = rangeWindows({ preset: 'custom', from: '2026-12-03', to: '2026-12-05' }, ZONE);
  assert.equal(detailsRequest([ids.load_shedding], past, NOW).end_time, new Date(at(6, 0, 0)).toISOString());
});

test('history starts at the first point when it comes after the request start', () => {
  const start = at(1, 18, 0);
  const p = (s, t) => ({ s, t });
  assert.equal(historyStart({ load_shedding: [p('off', start), p('on', at(3, 1, 0))] }, start), null);
  assert.equal(historyStart({ load_shedding: [p('off', start + 400)] }, start), null);
  assert.equal(historyStart({ load_shedding: [p('off', SINCE), p('on', at(3, 1, 0))] }, start - 30 * 864e5), SINCE);
  assert.equal(historyStart([p('off', SINCE)], start - 30 * 864e5), SINCE);
  assert.equal(historyStart({ load_shedding: [] }, start), null);
  assert.equal(historyStart({}, start), null);
  assert.equal(historyStart(undefined, start), null);
});

// What was planned and what heated in the design's week: a schedule every morning (seen by the recorder a few seconds
// late), evening schedules on Thursday and Friday, a late morning one on Saturday, a short one on Wednesday, timers on
// Sunday and Monday afternoon that overlap, and one running now.
const days7 = [2, 3, 4, 5, 6, 7, 8];
const PLAN = {
  gas: [
    [at(4, 6, 58), at(4, 7, 30)],
    [at(5, 12, 32), at(5, 13, 0)],
  ],
  electric: [
    [at(5, 11, 30), at(5, 12, 0)],
    [at(5, 12, 10), at(5, 12, 20)],
  ],
  schedule: [
    ...days7.map((d) => [at(d, 6, 0, 20), at(d, 8, 0, 40)]),
    [at(2, 16, 0), at(2, 16, 20)],
    [at(3, 21, 0), at(3, 22, 0)],
    [at(4, 21, 0), at(4, 22, 0)],
    [at(5, 11, 0), at(5, 13, 0)],
  ].sort((a, b) => a[0] - b[0]),
  timer: [
    [at(6, 14, 10), at(6, 14, 40)],
    [at(7, 13, 30), at(7, 15, 0)],
    [at(8, 9, 30), NOW],
  ],
};
const WEEK_RANGE = presetRange('week', NOW, ZONE);
const week = (episodes = WEEK, extra = {}) => view(WEEK_RANGE, episodes, { timeline: PLAN, ...extra });
const minutes = (h, m = 0) => h * 60 + m;

test('the week as the design: header, tiles, summary, days and episodes', () => {
  const v = week();
  assert.equal(v.rangeLabel, 'Wed, Dec 2 – Tue, Dec 8');
  assert.equal(v.atToday, true);
  assert.deepEqual(v.presets, [
    { key: 'today', label: 'Today', pressed: false },
    { key: 'week', label: '7 days', pressed: true },
    { key: 'month', label: '30 days', pressed: false },
    { key: 'custom', label: 'Custom', pressed: false },
  ]);
  assert.deepEqual(v.custom, { from: '2026-12-02', to: '2026-12-08', min: null, max: '2026-12-08', hint: null });
  assert.deepEqual([v.notice, v.empty, v.ongoing], [null, null, true]);
  assert.deepEqual(v.tiles, [
    { label: 'Episodes', value: '6', sub: '1 ongoing' },
    { label: 'Tries', value: '30', sub: '26 failed · 4 lit' },
    { label: 'Without gas', value: '4 h 19 m', sub: 'in 7 days' },
    { label: 'Longest', value: '1 h 30 m', sub: 'Sat, Dec 5' },
  ]);
  // Five days waited, 259 minutes between them.
  assert.equal(v.summary, 'Waited for gas on 5 of 7 days · 52 min on average');

  assert.deepEqual(
    v.days.map((d) => [d.label, d.waited, d.gasText, d.electricText]),
    [
      ['Today', 'Waited 32 min', '—', '—'],
      ['Mon 7', 'Waited 1 h 37 m', '—', '—'],
      ['Sun 6', 'No waiting', '—', '—'],
      ['Sat 5', 'Waited 1 h 30 m', '28 min', '40 min'],
      ['Fri 4', 'Waited 10 min', '32 min', '—'],
      ['Thu 3', 'Waited 30 min', '—', '—'],
      ['Wed 2', 'No waiting', '—', '—'],
    ],
  );
  assert.equal(v.days[1].key, String(at(7, 0, 0)));
  assert.deepEqual(v.days[0].now, { left: '42.57%' });
  assert.deepEqual([v.noHistory, v.scrolling, v.scrollNote], [null, false, null]);

  assert.deepEqual(v.zoom, {
    from: 0,
    to: 1440,
    zoomed: false,
    label: 'Whole day',
    short: 'Whole day',
    left: '0.00%',
    width: '100.00%',
    right: '100.00%',
    centre: '50.00%',
    half: '50.00%',
    small: false,
    valueNow: 0,
    valueText: 'Whole day',
  });
  assert.deepEqual(v.menu.kind, '');
  assert.deepEqual([v.menu.label, v.menu.swatch], ['Whole day', 'whole']);

  assert.deepEqual(
    v.episodes.map((e) => [plain(e.when), e.date, e.tries, e.duration, e.outcome, e.outcomeLabel]),
    [
      ['Today · 9:41 AM – now', 'Today', '3 tries so far · all failed', '32 min', 'ongoing', 'Ongoing'],
      ['Mon, Dec 7 · 10:05 – 11:12 PM', 'Mon, Dec 7', '7 tries · all failed', '1 h 7 m', 'stopped', 'Stopped trying'],
      ['Mon, Dec 7 · 2:20 – 2:50 PM', 'Mon, Dec 7', '4 tries · 3 failed', '30 min', 'lit', 'Lit'],
      ['Sat, Dec 5 · 11:02 AM – 12:32 PM', 'Sat, Dec 5', '10 tries · 9 failed', '1 h 30 m', 'lit', 'Lit'],
      ['Fri, Dec 4 · 6:48 – 6:58 AM', 'Fri, Dec 4', '2 tries · 1 failed', '10 min', 'lit', 'Lit'],
      ['Thu, Dec 3 · 9:15 – 9:45 PM', 'Thu, Dec 3', '4 tries · 3 failed', '30 min', 'lit', 'Lit'],
    ],
  );
  assert.deepEqual([v.episodes[0].key, plain(v.episodes[0].time)], [String(at(8, 9, 41)), '9:41 AM – now']);
  assert.deepEqual([v.total, v.listNote, v.none], [6, 'Newest first', null]);
});

test('the axis and grid follow the zoom window; the narrow layout keeps the wide labels', () => {
  const axis = (zoom, hass = HASS) => view(WEEK_RANGE, WEEK, { zoom, hass });
  const whole = axis();
  assert.deepEqual(
    whole.axis.map((a) => [a.label, a.wide]),
    [
      ['12 AM', true],
      ['3 AM', false],
      ['6 AM', true],
      ['9 AM', false],
      ['Noon', true],
      ['3 PM', false],
      ['6 PM', true],
      ['9 PM', false],
      ['12 AM', true],
    ],
  );
  assert.deepEqual(
    whole.axis.map((a) => [a.left, a.shift]).filter((_, i) => i % 4 === 0),
    [
      ['0.00%', '0'],
      ['50.00%', '-50%'],
      ['100.00%', '-100%'],
    ],
  );
  // Grid lines only inside the window.
  assert.deepEqual(
    whole.grid.map((g) => g.left),
    ['12.50%', '25.00%', '37.50%', '50.00%', '62.50%', '75.00%', '87.50%'],
  );
  // 5 – 7 AM: a mark every 15 minutes, labelled without AM/PM between the hours.
  const morning = axis({ from: 300, to: 420 });
  assert.deepEqual(
    morning.axis.map((a) => `${a.label}${a.wide ? '*' : ''}`),
    ['5 AM*', '5:15', '5:30*', '5:45', '6 AM*', '6:15', '6:30*', '6:45', '7 AM*'],
  );
  assert.equal(morning.grid.length, 7);
  // Steps by length: over 12 h every 3 h, over 6 h hourly, over 2.5 h every 30 min, over 1 h every 15, else 5. The
  // grid lines are the marks strictly inside the window.
  const gaps = (to) => axis({ from: 0, to }).grid.map((g) => Math.round((parseFloat(g.left) / 100) * to));
  assert.deepEqual(gaps(780), [180, 360, 540, 720]);
  assert.deepEqual(gaps(420), [60, 120, 180, 240, 300, 360]);
  assert.deepEqual(gaps(180), [30, 60, 90, 120, 150]);
  assert.deepEqual(gaps(90), [15, 30, 45, 60, 75]);
  assert.equal(gaps(60).length, 11);
  // Shorter: over 15 min every 5, over 5 every minute, over 2 every 30 s, over 1 every 15 s, over 24 s every 5 s,
  // else every second.
  const seconds = (to) =>
    axis({ from: 600, to: 600 + to }).grid.map((g) => Math.round((parseFloat(g.left) / 100) * to * 60));
  assert.deepEqual(seconds(20), [300, 600, 900]);
  assert.equal(seconds(10).length, 9);
  assert.deepEqual(seconds(3), [30, 60, 90, 120, 150]);
  assert.deepEqual(seconds(1.5), [15, 30, 45, 60, 75]);
  assert.deepEqual(seconds(0.5), [5, 10, 15, 20, 25]);
  assert.deepEqual(seconds(0.2), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  // Marks between minutes say the seconds; the hour keeps AM/PM.
  assert.deepEqual(
    axis({ from: 600, to: 603 }).axis.map((a) => `${a.label}${a.wide ? '*' : ''}`),
    ['10 AM*', '10:00:30', '10:01*', '10:01:30', '10:02*', '10:02:30', '10:03*'],
  );
  // A 24-hour clock shows every mark in full.
  const h24 = { ...HASS, locale: { ...HASS.locale, time_format: '24' } };
  assert.deepEqual(
    axis(undefined, h24).axis.map((a) => a.label),
    ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00', '00:00'],
  );
});

test('the zoom window follows the per-day figures, the summary and the episode list, never the tiles', () => {
  const v = week(WEEK, { zoom: { from: minutes(6), to: minutes(8) } });
  assert.deepEqual(v.zoom, {
    from: 360,
    to: 480,
    zoomed: true,
    label: '6 – 8 AM · 2 h',
    short: '6 – 8 AM',
    left: '25.00%',
    width: '8.33%',
    right: '33.33%',
    centre: '29.17%',
    half: '4.17%',
    small: false,
    valueNow: 360,
    valueText: '6 – 8 AM, 2 hours',
  });
  assert.deepEqual(v.tiles, week().tiles);
  assert.equal(v.summary, 'Waited for gas on 1 of 7 days in this window · 10 min on average');
  assert.deepEqual(
    v.days.map((d) => d.waited),
    ['No waiting', 'No waiting', 'No waiting', 'No waiting', 'Waited 10 min', 'No waiting', 'No waiting'],
  );
  assert.deepEqual(v.days[4].wait, [{ left: '40.00%', width: '8.33%' }]);
  assert.deepEqual(
    v.episodes.map((e) => e.date),
    ['Fri, Dec 4'],
  );
  assert.deepEqual([v.total, v.listNote, v.none], [6, '1 of 6 · newest first', null]);
  // Under 15 minutes the day figures and the summary go to the second: Friday waited 6:48 – 6:58 AM.
  const fine = week(WEEK, { zoom: { from: minutes(6, 57.5), to: minutes(7) } });
  assert.equal(fine.days[4].waited, 'Waited 30 s');
  assert.match(fine.days[4].spoken, /waited 30 seconds for gas/);
  assert.equal(fine.summary, 'Waited for gas on 1 of 7 days in this window · 30 s on average');
  // The window picked from the menu: it names the schedule.
  assert.deepEqual([v.menu.kind, v.menu.label, v.menu.swatch], ['Schedule', '6 – 8 AM', 'schedule']);

  // Nothing in the window: no waiting, and the list says so.
  const night = week(WEEK, { zoom: { from: minutes(3), to: minutes(5) } });
  assert.equal(night.summary, 'No waiting for gas in this window');
  assert.deepEqual([night.episodes, night.listNote], [[], '0 of 6 · newest first']);
  assert.equal(plain(night.none), 'No episodes between 3 – 5 AM.');
  assert.deepEqual([night.menu.kind, plain(night.menu.label), night.menu.swatch], ['Custom', '3 – 5 AM', 'custom']);

  // A window to midnight says both ends; an invalid one, or one under a second, is the whole day.
  const late = week(WEEK, { zoom: { from: minutes(22), to: minutes(24) } });
  assert.deepEqual([plain(late.zoom.label), late.episodes.length], ['10 PM – 12 AM · 2 h', 1]);
  assert.equal(week(WEEK, { zoom: { from: 600, to: 610 } }).zoom.zoomed, true);
  assert.equal(week(WEEK, { zoom: { from: 600, to: 600.01 } }).zoom.zoomed, false);
  assert.equal(week(WEEK, { zoom: null }).zoom.zoomed, false);
  // Under 15 minutes, to the second: the label, the spoken length, the bar's handles outside a small window.
  const short = week(WEEK, { zoom: { from: 600.5, to: 602.75 } }).zoom;
  assert.deepEqual(
    [plain(short.label), short.valueText, short.small, short.valueNow],
    ['10:00:30 – 10:02:45 AM · 2 m 15 s', '10:00:30 – 10:02:45 AM, 2 minutes 15 seconds', true, 601],
  );
});

test('an episode is listed when any part of it, on any shown day, overlaps the window', () => {
  const late = episode(at(6, 23, 30), at(7, 0, 40), 7, 'stopped');
  const listed = (from, to, episodes = [late]) => week(episodes, { zoom: { from, to } }).episodes.length;
  // Late on its first day, or in the small hours of the next.
  assert.equal(listed(minutes(23), minutes(24)), 1);
  assert.equal(listed(0, minutes(1)), 1);
  assert.equal(listed(minutes(1), minutes(23)), 0);
  // Touching an edge is not overlapping.
  assert.equal(listed(minutes(22, 30), minutes(23, 30)), 0);
  assert.equal(listed(minutes(0, 40), minutes(2)), 0);
  // An ongoing one runs to now; a wait under a minute counts as its minute.
  assert.equal(listed(minutes(10), minutes(11), [WEEK[5]]), 1);
  assert.equal(listed(minutes(10, 15), minutes(11), [WEEK[5]]), 0);
  const blip = episode(at(5, 14, 0, 10), at(5, 14, 0, 40), 1, 'stopped');
  assert.equal(listed(minutes(14), minutes(14, 30), [blip]), 1);
  assert.equal(listed(minutes(13, 30), minutes(14), [blip]), 0);

  // On a DST day the window covers the same share of the day as on the strip: the last hour of a 23-hour day.
  const berlin = { ...HASS, config: { time_zone: 'Europe/Berlin' } };
  const range = { preset: 'custom', from: '2026-03-28', to: '2026-03-30' };
  const windows = rangeWindows(range, 'Europe/Berlin');
  // 11:10 – 11:30 PM summer time on Sun 29 Mar: 22 h 10 min into the 23-hour day, inside its last 24th.
  const spring = episode(Date.UTC(2026, 2, 29, 21, 10), Date.UTC(2026, 2, 29, 21, 30), 2, 'stopped');
  const details = (zoom) =>
    detailsView({ episodes: [spring], range, windows, now: Date.UTC(2026, 2, 31), hass: berlin, zoom });
  assert.equal(details({ from: minutes(23), to: minutes(24) }).episodes.length, 1);
  assert.equal(details({ from: minutes(22), to: minutes(23) }).episodes.length, 0);
  // The window starts 22 h 2.5 min into that day, 7.5 of its 57.5 minutes before the wait.
  assert.deepEqual(details({ from: minutes(23), to: minutes(24) }).days[1].wait, [{ left: '13.04%', width: '34.78%' }]);
});

test('the Show menu: whole day, the schedule windows, then the timer windows', () => {
  const v = week(WEEK, { zoom: { from: minutes(13, 30), to: minutes(15) } });
  const options = v.menu.options.map((o) =>
    o.head ? o.head : [o.key, o.swatch, plain(o.label), o.note, o.from, o.to, o.selected],
  );
  assert.deepEqual(options, [
    ['whole', 'whole', 'Whole day', '24 hours', 0, 1440, false],
    'Schedule windows',
    // Seen a few seconds late, still 6 – 8 AM; on all seven days.
    ['schedule-360-480', 'schedule', '6 – 8 AM', 'every day', 360, 480, false],
    ['schedule-660-780', 'schedule', '11 AM – 1 PM', 'Sat 5', 660, 780, false],
    // 20 minutes: no minimum, so it stays 20.
    ['schedule-960-980', 'schedule', '4 – 4:20 PM', 'Wed 2', 960, 980, false],
    ['schedule-1260-1320', 'schedule', '9 – 10 PM', '2 days', 1260, 1320, false],
    'Timer windows',
    // The timer running now, widened to the half hour.
    ['timer-570-630', 'timer', '9:30 – 10:30 AM', 'Today', 570, 630, false],
    // Sunday's timer falls inside Monday's: one window for both.
    ['timer-810-900', 'timer', '1:30 – 3 PM', '2 days', 810, 900, true],
  ]);
  assert.deepEqual([v.menu.kind, plain(v.menu.label), v.menu.swatch], ['Timer', '1:30 – 3 PM', 'timer']);
  // The whole day selected by default; no headings without windows.
  const bare = view(WEEK_RANGE, WEEK);
  assert.deepEqual(bare.menu, {
    kind: '',
    label: 'Whole day',
    swatch: 'whole',
    options: [
      { key: 'whole', swatch: 'whole', label: 'Whole day', note: '24 hours', from: 0, to: 1440, selected: true },
    ],
  });
});

test('menu notes: every day, one day, N days, and none with one day shown', () => {
  const daily = (zoneDays, extra = {}) => ({
    gas: [],
    electric: [],
    schedule: zoneDays.map((d) => [at(d, 18, 0), at(d, 21, 0)]),
    timer: [],
    ...extra,
  });
  const notes = (range, plan) => view(range, [], { timeline: plan }).menu.options.filter((o) => o.key !== 'whole');
  const note = (range, plan) => notes(range, plan).find((o) => o.key)?.note;
  assert.equal(note(WEEK_RANGE, daily(days7)), 'every day');
  assert.equal(note(WEEK_RANGE, daily([3, 5, 7])), '3 days');
  assert.equal(note(WEEK_RANGE, daily([7])), 'Mon 7');
  assert.equal(note(presetRange('today', NOW, ZONE), daily([8])), '');
  assert.equal(note(WEEK_RANGE, daily([5, 6, 7, 8])), '4 days');
  // With history from Dec 5, only those four days are shown, so the same window is every day.
  const since = view(WEEK_RANGE, [], { timeline: daily([5, 6, 7, 8]), historyStart: at(5, 1, 0) });
  assert.equal(since.menu.options[2].note, 'every day');
  // A schedule still running (today, until now) joins the window of the other days that starts with it.
  const open = {
    ...daily([]),
    schedule: [...[5, 6, 7].map((d) => [at(d, 9, 0), at(d, 11, 0)]), [at(8, 9, 0), NOW]],
  };
  assert.deepEqual(
    notes(WEEK_RANGE, open).map((o) => (o.head ? o.head : [plain(o.label), o.note])),
    ['Schedule windows', ['9 – 11 AM', '4 days']],
  );
  // Timer notes keep the day with one day shown.
  const today = presetRange('today', NOW, ZONE);
  assert.equal(note(today, { ...daily([]), timer: [[at(8, 7, 0), at(8, 7, 20)]] }), 'Today');
});

test('the zoom bar shading counts the shown days in 15-minute buckets', () => {
  const { mini } = week();
  // Schedules: runs of buckets with the same share, past the recorder's lag (the morning one is seen 40 s late);
  // a whole-day bar, so the zoom does not change it.
  assert.deepEqual(mini.schedule.slice(0, 2), [
    { left: '25.00%', width: '8.33%', opacity: '1.00' },
    { left: '45.83%', width: '8.33%', opacity: '0.36' },
  ]);
  assert.deepEqual(mini, week(WEEK, { zoom: { from: 300, to: 420 } }).mini);
  // Heat (gas or electric) and waiting: one mark per bucket, stronger the more days had it.
  assert.deepEqual(mini.heat.slice(0, 3), [
    { left: '28.13%', opacity: '0.36' },
    { left: '29.17%', opacity: '0.36' },
    { left: '30.21%', opacity: '0.36' },
  ]);
  assert.ok(mini.heat.every((m) => m.opacity === '0.36'));
  assert.deepEqual(mini.wait.slice(0, 1), [{ left: '28.13%', opacity: '0.36' }]);
  const three = view(
    WEEK_RANGE,
    [1, 2, 3].map((d) => episode(at(d + 4, 7, 0), at(d + 4, 7, 10), 1, 'stopped')),
  );
  assert.deepEqual(three.mini.wait, [{ left: '29.17%', opacity: '0.57' }]);
  assert.deepEqual(view(WEEK_RANGE, []).mini, { schedule: [], heat: [], wait: [] });
});

test('a custom range in the past, as the design', () => {
  const v = view(customRange('2026-12-03', '2026-12-05', NOW, ZONE), WEEK);
  assert.equal(v.rangeLabel, 'Thu, Dec 3 – Sat, Dec 5');
  assert.equal(v.atToday, false);
  assert.equal(v.presets.find((p) => p.pressed).key, 'custom');
  assert.equal(v.ongoing, false);
  assert.deepEqual(v.tiles, [
    { label: 'Episodes', value: '3', sub: 'all lit' },
    { label: 'Tries', value: '16', sub: '13 failed · 3 lit' },
    { label: 'Without gas', value: '2 h 10 m', sub: 'in 3 days' },
    { label: 'Longest', value: '1 h 30 m', sub: 'Sat, Dec 5' },
  ]);
  assert.deepEqual(
    v.days.map((r) => [r.label, r.now, r.veil]),
    [
      ['Sat 5', null, null],
      ['Fri 4', null, null],
      ['Thu 3', null, null],
    ],
  );
  assert.equal(v.summary, 'Waited for gas on 3 of 3 days · 43 min on average');
  assert.deepEqual(
    v.episodes.map((e) => e.date),
    ['Sat, Dec 5', 'Fri, Dec 4', 'Thu, Dec 3'],
  );
});

test('30 days older than the history, as the design: notice, only days with history, scrolling and the hatch', () => {
  const v = view(presetRange('month', NOW, ZONE), MONTH, { historyStart: SINCE });
  assert.equal(v.rangeLabel, 'Mon, Nov 9 – Tue, Dec 8');
  assert.deepEqual(v.notice, {
    title: 'History starts Sun, Nov 29.',
    text: 'Home Assistant has no older history, so this shows Nov 29 – Dec 8 only.',
  });
  assert.deepEqual(v.custom, {
    from: '2026-11-09',
    to: '2026-12-08',
    min: '2026-11-29',
    max: '2026-12-08',
    hint: 'History is available from Sun, Nov 29.',
  });
  assert.deepEqual(v.tiles, [
    { label: 'Episodes', value: '8', sub: '1 ongoing' },
    { label: 'Tries', value: '38', sub: '32 failed · 6 lit' },
    { label: 'Without gas', value: '5 h 19 m', sub: 'since Nov 29' },
    { label: 'Longest', value: '1 h 30 m', sub: 'Sat, Dec 5' },
  ]);
  // Only the ten days from Nov 29 are drawn and counted.
  assert.equal(v.days.length, 10);
  assert.deepEqual([v.days[0].label, v.days[9].label], ['Today', 'Sun 29']);
  assert.equal(v.summary, 'Waited for gas on 7 of 10 days · 46 min on average');
  assert.equal(v.noHistory, 'No history before Sun, Nov 29');
  assert.deepEqual([v.scrolling, v.scrollNote], [true, '7 of 10 days in view · scroll for older days']);
  assert.deepEqual([v.episodes.length, v.episodes[7].date], [8, 'Mon, Nov 30']);
  // Up to 7 days do not scroll.
  assert.equal(view(presetRange('month', NOW, ZONE), WEEK, { historyStart: at(2, 9, 0) }).scrolling, false);
  assert.equal(view(presetRange('month', NOW, ZONE), WEEK).days.length, 30);
});

test('with no load shedding in range, the empty state replaces tiles and list but the graph stays', () => {
  const v = week([]);
  assert.deepEqual(v.empty, {
    title: 'No gas load shedding',
    text: 'No failed ignitions from Wed, Dec 2 to Tue, Dec 8.',
  });
  assert.deepEqual([v.tiles, v.episodes, v.total, v.none, v.ongoing], [[], [], 0, null, false]);
  assert.equal(v.days.length, 7);
  assert.equal(v.days[3].gasText, '28 min');
  assert.equal(v.summary, 'No waiting for gas');
  assert.equal(v.menu.options.length, 9);
  assert.equal(v.rangeLabel, 'Wed, Dec 2 – Tue, Dec 8');
  // An episode that ended before the range is not in it.
  assert.ok(week([episode(at(1, 20, 0), at(1, 20, 10), 1, 'stopped')]).empty);
  assert.equal(view(presetRange('today', NOW, ZONE), []).empty.text, 'No failed ignitions today.');
  assert.equal(
    view({ preset: 'today', from: '2026-12-06', to: '2026-12-06' }, []).empty.text,
    'No failed ignitions on Sun, Dec 6.',
  );
  // From the history start, when it is inside the range.
  const partial = week([], { historyStart: at(5, 9, 0) });
  assert.equal(partial.empty.text, 'No failed ignitions from Sat, Dec 5 to Tue, Dec 8.');
  assert.deepEqual(partial.notice, {
    title: 'History starts Sat, Dec 5.',
    text: 'Home Assistant has no older history, so this shows Dec 5 – Dec 8 only.',
  });
  assert.deepEqual([partial.days.length, partial.noHistory], [4, 'No history before Sat, Dec 5']);
});

test('a range wholly before the history has nothing to show', () => {
  const v = view({ preset: 'week', from: '2026-11-01', to: '2026-11-07' }, MONTH, { historyStart: SINCE });
  assert.deepEqual(v.empty, { title: 'No history for these days', text: 'History starts Sun, Nov 29.' });
  assert.deepEqual([v.notice, v.tiles, v.days, v.episodes, v.noHistory, v.summary], [null, [], [], [], null, null]);
  assert.equal(v.custom.min, '2026-11-29');
});

test('history starting today shows one day, its notice and the hatch', () => {
  const v = week(WEEK.slice(-1), { historyStart: at(8, 9, 0) });
  assert.equal(v.notice.text, 'Home Assistant has no older history, so this shows Dec 8 only.');
  assert.deepEqual(
    v.days.map((r) => r.label),
    ['Today'],
  );
  assert.equal(v.noHistory, 'No history before Tue, Dec 8');
  assert.equal(v.tiles[2].sub, 'since Dec 8');
  assert.equal(v.summary, 'Waited 32 min for gas today');
});

test('the summary sentence for one day', () => {
  const today = presetRange('today', NOW, ZONE);
  assert.equal(view(today, WEEK).summary, 'Waited 32 min for gas today');
  assert.equal(
    view(today, WEEK, { zoom: { from: 600, to: 720 } }).summary,
    'Waited 13 min for gas in this window today',
  );
  assert.equal(view(today, WEEK, { zoom: { from: 0, to: 300 } }).summary, 'No waiting for gas in this window today');
  assert.equal(view(today, []).summary, 'No waiting for gas today');
  const saturday = { preset: 'custom', from: '2026-12-05', to: '2026-12-05' };
  assert.equal(view(saturday, WEEK).summary, 'Waited 1 h 30 m for gas on Sat, Dec 5');
  assert.equal(
    view({ ...saturday, from: '2026-12-06', to: '2026-12-06' }, WEEK).summary,
    'No waiting for gas on Sun, Dec 6',
  );
});

test('the tiles word every mix of outcomes and the one-day ranges', () => {
  const tiles = (episodes, range = WEEK_RANGE) => view(range, episodes).tiles;
  const stopped = episode(at(3, 9, 0), at(3, 9, 10), 1, 'stopped');
  const lit = episode(at(4, 9, 0), at(4, 9, 20), 2, 'lit');
  assert.deepEqual(tiles([stopped]).slice(0, 2), [
    { label: 'Episodes', value: '1', sub: 'all stopped' },
    { label: 'Tries', value: '1', sub: 'all failed' },
  ]);
  assert.equal(tiles([stopped, lit, lit])[0].sub, '2 lit · 1 stopped');
  const today = presetRange('today', NOW, ZONE);
  assert.deepEqual(tiles([WEEK[5]], today)[2], { label: 'Without gas', value: '32 min', sub: 'today' });
  assert.equal(tiles([WEEK[5]], today)[3].sub, 'Today');
  const sunday = { preset: 'today', from: '2026-12-07', to: '2026-12-07' };
  assert.equal(tiles([WEEK[3]], sunday)[2].sub, 'in 1 day');
  // Longest uses the whole episode; without gas only the part in range.
  const across = episode(at(6, 23, 30), at(7, 1, 0), 9, 'stopped');
  assert.deepEqual(tiles([across], sunday).slice(2), [
    { label: 'Without gas', value: '1 h', sub: 'in 1 day' },
    { label: 'Longest', value: '1 h 30 m', sub: 'Sun, Dec 6' },
  ]);
  // Under a minute still says a minute.
  assert.equal(tiles([episode(at(4, 9, 0, 10), at(4, 9, 0, 40), 1, 'stopped')])[2].value, '1 min');
});

test('details durations agree with the clock times shown', () => {
  const short = episode(at(7, 14, 47, 5), at(7, 14, 50, 55), 1, 'lit');
  const v = view(WEEK_RANGE, [short]);
  assert.deepEqual(
    [plain(v.episodes[0].time), v.episodes[0].duration, v.tiles[2].value, v.tiles[3].value],
    ['2:47 – 2:50 PM', '3 min', '3 min', '3 min'],
  );
  assert.equal(episodeDetails(short, { hass: HASS, name: 'Geyser', now: NOW }).lasted, '3 min');
  // An ongoing episode counts to now.
  const ongoing = { ...WEEK[5], end: at(8, 10, 0) };
  assert.equal(view(WEEK_RANGE, [ongoing]).episodes[0].duration, '32 min');
});

test('the details follow the language, the 24-hour clock and the display zone', () => {
  const de = { ...HASS, locale: { ...HASS.locale, language: 'de', time_format: '24' } };
  const v = view(presetRange('month', NOW, ZONE), MONTH, { hass: de, historyStart: SINCE });
  assert.equal(v.rangeLabel, 'Mo., 9. Nov. – Di., 8. Dez.');
  // A date that ends with a period ends the sentence too.
  assert.equal(v.notice.title, 'History starts So., 29. Nov.');
  assert.equal(v.custom.hint, 'History is available from So., 29. Nov.');
  assert.equal(v.tiles[2].sub, 'since 29. Nov.');
  assert.equal(v.noHistory, 'No history before So., 29. Nov.');
  assert.equal(v.days[1].date, 'Mo., 7. Dez.');
  assert.equal(plain(v.episodes[3].time), '11:02 – 12:32');
  assert.equal(v.axis[2].label, '6:00');
  const zoomed = view(presetRange('week', NOW, ZONE), WEEK, { hass: de, zoom: { from: 300, to: 420 } });
  assert.equal(zoomed.zoom.label, '5:00 – 7:00 · 2 h');
  const big = view(presetRange('week', NOW, ZONE), [episode(at(3, 0, 0), at(3, 23, 0), 1234, 'stopped')], {
    hass: de,
  });
  assert.equal(big.tiles[1].value, '1.234');
  assert.equal(big.episodes[0].tries, '1.234 tries · all failed');
  // In UTC the same episodes fall five hours earlier.
  const utc = { ...HASS, config: { time_zone: 'UTC' } };
  const windows = rangeWindows(presetRange('week', NOW, 'UTC'), 'UTC');
  const u = detailsView({ episodes: WEEK, range: presetRange('week', NOW, 'UTC'), windows, now: NOW, hass: utc });
  assert.equal(plain(u.episodes[3].time), '6:02 – 7:32 AM');
  assert.equal(u.days[0].label, 'Today');
});

// Zoom bar dragging and keys

test('a press on the zoom bar resizes from an end, moves the window, or starts a new one, never snapped', () => {
  const width = 1440; // a pixel a minute
  const z = (from, to) => ({ from, to });
  // The whole day: its ends resize it, the end held where it was grabbed.
  let drag = zoomDrag(WHOLE_DAY, 5, width);
  assert.deepEqual(drag, { mode: 'edge', anchor: 1440, grab: 5 });
  assert.deepEqual(zoomDragTo(drag, 602, width), z(597, 1440));
  // Anywhere else on the whole day: a new window, once the drag has moved 4 px, either way, exactly where it is.
  drag = zoomDrag(WHOLE_DAY, 702, width);
  assert.deepEqual(drag, { mode: 'edge', anchor: 702, grab: 0, x: 702, fresh: true });
  assert.equal(zoomDragTo(drag, 705, width), null);
  assert.deepEqual(zoomDragTo(drag, 706, width), z(702, 706));
  assert.deepEqual(zoomDragTo(drag, 641.5, width), z(641.5, 702));
  assert.deepEqual(zoomDragTo(drag, 2000, width), z(702, 1440), 'never past midnight');
  assert.deepEqual(zoomDragTo(drag, -50, width), z(0, 702));

  const set = z(600, 720);
  // Within 9 px of an end: that end follows the drag; past the other end, it turns around it; on it, a second long.
  drag = zoomDrag(set, 606, width);
  assert.deepEqual(drag, { mode: 'edge', anchor: 720, grab: 6 });
  assert.deepEqual(zoomDragTo(drag, 540, width), z(534, 720));
  assert.deepEqual(zoomDragTo(drag, 900, width), z(720, 894));
  assert.deepEqual(zoomDragTo(drag, 726, width), z(720, 720 + 1 / 60));
  drag = zoomDrag(set, 729, width);
  assert.deepEqual(drag, { mode: 'edge', anchor: 600, grab: 9 });
  assert.deepEqual(zoomDragTo(drag, 500, width), z(491, 600));
  assert.deepEqual(zoomDragTo(zoomDrag(z(1380, 1440), 1440, width), 1400, width), z(1380, 1400));
  // Inside: moves it, kept inside the day.
  drag = zoomDrag(set, 660, width);
  assert.deepEqual(drag, { mode: 'move', offset: 60, length: 120 });
  assert.deepEqual(zoomDragTo(drag, 702.5, width), z(642.5, 762.5));
  assert.deepEqual(zoomDragTo(drag, 1440, width), z(1320, 1440));
  assert.deepEqual(zoomDragTo(drag, 0, width), z(0, 120));
  // Outside: a new window.
  assert.deepEqual(zoomDrag(set, 300, width), { mode: 'edge', anchor: 300, grab: 0, x: 300, fresh: true });
  // The end zone is pixels, whatever the width.
  assert.equal(zoomDrag(set, (600 / 1440) * 600 + 9, 600).mode, 'edge');
  assert.equal(zoomDrag(set, (600 / 1440) * 600 + 10, 600).mode, 'move');

  // A minute is drawn 12 px wide, centred on it (594.5 to 606.5 px): inside moves it, 9 px either side resizes it.
  const minute = z(600, 601);
  assert.deepEqual(zoomDrag(minute, 603, width), { mode: 'move', offset: 3, length: 1 });
  drag = zoomDrag(minute, 590, width);
  assert.deepEqual(drag, { mode: 'edge', anchor: 601, grab: -10 });
  assert.deepEqual(zoomDragTo(drag, 580, width), z(590, 601));
  drag = zoomDrag(minute, 610, width);
  assert.deepEqual(drag, { mode: 'edge', anchor: 600, grab: 9 });
  assert.deepEqual(zoomDragTo(drag, 620, width), z(600, 611));
  assert.equal(zoomDrag(minute, 580, width).fresh, true);
});

test('the keyboard moves, resizes, starts and clears the zoom window', () => {
  const z = (from, to) => ({ from, to });
  const set = z(1230, 1350);
  // The whole day: an arrow starts two hours at noon; Escape is not handled, so it closes the window.
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
    assert.deepEqual(zoomKey(WHOLE_DAY, key), z(720, 840));
    assert.deepEqual(zoomKey(WHOLE_DAY, key, true), z(720, 840));
  }
  for (const key of ['Escape', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', 'a']) {
    assert.equal(zoomKey(WHOLE_DAY, key), undefined, key);
  }
  for (const key of ['Delete', 'Backspace']) assert.deepEqual(zoomKey(WHOLE_DAY, key), WHOLE_DAY);
  // Moves by 15 minutes and by an hour, kept inside the day.
  assert.deepEqual(zoomKey(set, 'ArrowRight'), z(1245, 1365));
  assert.deepEqual(zoomKey(set, 'ArrowUp'), z(1245, 1365));
  assert.deepEqual(zoomKey(set, 'ArrowLeft'), z(1215, 1335));
  assert.deepEqual(zoomKey(set, 'PageUp'), z(1290, 1410));
  assert.deepEqual(zoomKey(set, 'PageDown'), z(1170, 1290));
  assert.deepEqual(zoomKey(z(1350, 1410), 'PageUp'), z(1380, 1440));
  assert.deepEqual(zoomKey(z(15, 60), 'PageDown'), z(0, 45));
  assert.deepEqual(zoomKey(z(0, 60), 'ArrowLeft'), z(0, 60));
  assert.deepEqual(zoomKey(set, 'Home'), z(0, 120));
  assert.deepEqual(zoomKey(set, 'End'), z(1320, 1440));
  // Shift: the end edge, at least a second long and up to midnight.
  assert.deepEqual(zoomKey(set, 'ArrowRight', true), z(1230, 1365));
  assert.deepEqual(zoomKey(set, 'ArrowLeft', true), z(1230, 1335));
  assert.deepEqual(zoomKey(z(600, 640), 'ArrowLeft', true), z(600, 625));
  assert.deepEqual(zoomKey(z(600, 610), 'ArrowLeft', true), z(600, 600 + 1 / 60));
  assert.deepEqual(zoomKey(z(1400, 1440), 'ArrowRight', true), z(1400, 1440));
  // Back to the whole day.
  for (const key of ['Escape', 'Delete', 'Backspace']) assert.deepEqual(zoomKey(set, key), WHOLE_DAY);
  assert.equal(zoomKey(set, 'Enter'), undefined);
});

test('a drag across the strips: the time under it in the zoom, never snapped, at least a second', () => {
  const z = (from, to) => ({ from, to });
  assert.equal(stripMinute(300, 1440, WHOLE_DAY), 300);
  assert.equal(stripMinute(360, 720, z(600, 720)), 660);
  assert.equal(stripMinute(-40, 720, z(600, 720)), 600, 'kept inside the zoom');
  assert.equal(stripMinute(900, 720, z(600, 720)), 720);
  assert.equal(stripMinute(300, 1440, z(600, 601)), 600.2083333333334, 'to a fraction of a second');
  // Exactly what was dragged, whichever way it went.
  assert.deepEqual(stripSelection(362.4, 433.7), z(362.4, 433.7));
  assert.deepEqual(stripSelection(433.7, 362.4), z(362.4, 433.7));
  assert.deepEqual(stripSelection(600, 600.5), z(600, 600.5));
  // Nothing at all grows to a second, the way the drag went.
  assert.deepEqual(stripSelection(5, 5), z(5, 5 + 1 / 60));
});

test('the selection as drawn: its place on the zoomed strip, cut to it, and its times', () => {
  const hass = HASS;
  assert.deepEqual(selectionView({ from: 360, to: 435 }, WHOLE_DAY, hass), {
    left: '25.00%',
    width: '5.21%',
    centre: '27.60%',
    label: '6 – 7:15 AM · 1 h 15 m',
  });
  // Under 15 minutes, to the second; whole minutes without them.
  assert.equal(selectionView({ from: 600.5, to: 602.75 }, WHOLE_DAY, hass).label, '10:00:30 – 10:02:45 AM · 2 m 15 s');
  assert.equal(selectionView({ from: 600, to: 600.75 }, WHOLE_DAY, hass).label, '10:00:00 – 10:00:45 AM · 45 s');
  assert.equal(selectionView({ from: 600, to: 603 }, WHOLE_DAY, hass).label, '10 – 10:03 AM · 3 min');
  assert.equal(selectionView({ from: 600.4, to: 615.4 }, WHOLE_DAY, hass).label, '10 – 10:15 AM · 15 min');
  // Grown past the shown window: cut to the strip.
  const view = selectionView({ from: 570, to: 600 }, { from: 580, to: 640 }, hass);
  assert.deepEqual([view.left, view.width], ['0.00%', '33.33%']);
  assert.equal(selectionView({ from: 1380, to: 1440 }, WHOLE_DAY, hass).label, '11 PM – 12 AM · 1 h');
});

// The episode window

test('the episode window, as the design', () => {
  const d = episodeDetails(WEEK[2], { hass: HASS, name: 'Ground Flr - Master bath', timeline: PLAN, now: NOW });
  const words = (text) => text && plain(text);
  assert.deepEqual(
    {
      ...d,
      started: words(d.started),
      ended: words(d.ended),
      during: { ...d.during, text: words(d.during.text) },
      electric: words(d.electric),
    },
    {
      title: 'Load shedding episode',
      subtitle: 'Ground Flr - Master bath · Sat, Dec 5',
      started: '11:02 AM · first try failed',
      ended: '12:32 PM',
      outcome: 'lit',
      outcomeLabel: 'Lit',
      during: { kind: 'schedule', text: 'Schedule · 11 AM – 1 PM' },
      lasted: '1 h 30 m',
      electric: '11:30 AM – 12:20 PM · 40 min',
      tries: '10 · 9 failed, 1 lit',
      chips: [
        ...['11:02', '11:12', '11:22', '11:32', '11:42', '11:52', '12:02', '12:12', '12:22'].map((time) => ({
          time,
          kind: 'failed',
        })),
        { time: '12:32', kind: 'lit' },
      ],
      note: 'After each failed try the geyser waits 10 minutes before trying gas again.',
    },
  );
});

test('During is the schedule or timer the episode overlaps most; a stop at its end is said', () => {
  const details = (e, plan = PLAN, now = NOW) => episodeDetails(e, { hass: HASS, name: 'Geyser', timeline: plan, now });
  const NOTE = 'After each failed try the geyser waits 10 minutes before trying gas again.';
  // 9 – 10 PM on Friday, stopped as the schedule ended.
  const evening = details(episode(at(4, 21, 0), at(4, 21, 59), 6, 'stopped'));
  assert.deepEqual([evening.during.kind, plain(evening.during.text)], ['schedule', 'Schedule · 9 – 10 PM']);
  assert.equal(evening.note, `${NOTE} It stopped when the schedule ended.`);
  assert.equal(evening.electric, null);
  // In Monday's timer, stopped when it ended.
  const timer = details(episode(at(7, 13, 40), at(7, 15, 1), 8, 'stopped'));
  assert.deepEqual([timer.during.kind, plain(timer.during.text)], ['timer', 'Timer · 1:30 – 3 PM']);
  assert.equal(timer.note, `${NOTE} It stopped when the timer ended.`);
  // Stopped well before the end, or lit at it: nothing more said.
  assert.equal(details(episode(at(4, 21, 0), at(4, 21, 30), 3, 'stopped')).note, NOTE);
  assert.equal(details(episode(at(4, 21, 0), at(4, 21, 59), 6, 'lit')).note, NOTE);
  // Equal overlap: the timer wins, as on the strip.
  const both = {
    gas: [],
    electric: [],
    schedule: [[at(6, 8, 0), at(6, 9, 30)]],
    timer: [[at(6, 9, 30), at(6, 11, 0)]],
  };
  assert.equal(details(episode(at(6, 9, 0), at(6, 10, 0), 6, 'stopped'), both).during.kind, 'timer');
  // Outside any schedule or timer, or without a timeline.
  assert.equal(details(episode(at(6, 3, 0), at(6, 3, 10), 1, 'stopped')).during, null);
  const bare = episodeDetails(WEEK[4], { hass: HASS, now: NOW });
  assert.deepEqual([bare.during, bare.electric, bare.note], [null, null, NOTE]);
  // Still running: the timer started at 9:30 and runs on; electric since 9:50 too.
  const ongoing = details(WEEK[5], { ...PLAN, electric: [[at(8, 9, 50), NOW]] });
  assert.equal(plain(ongoing.during.text), 'Timer · 9:30 AM – now');
  assert.equal(plain(ongoing.electric), '9:50 AM – now · 23 min');
});

test('the episode window words stopped, single and ongoing episodes', () => {
  const details = (e, extra = {}) => episodeDetails(e, { hass: HASS, name: 'Geyser', now: NOW, ...extra });
  const stopped = details(WEEK[4]);
  assert.deepEqual(
    [stopped.tries, plain(stopped.ended), stopped.outcomeLabel],
    ['7 · all failed', '11:12 PM', 'Stopped trying'],
  );
  assert.equal(stopped.chips.length, 7);
  assert.ok(stopped.chips.every((c) => c.kind === 'failed'));
  assert.equal(details(episode(at(6, 9, 0), at(6, 9, 10), 1, 'stopped')).tries, '1 · failed');
  const ongoing = details(WEEK[5]);
  assert.deepEqual(
    [ongoing.subtitle, ongoing.ended, ongoing.lasted, ongoing.tries, ongoing.outcome],
    ['Geyser · Today', 'Still trying', '32 min', '3 so far · all failed', 'ongoing'],
  );
  assert.equal(details({ ...WEEK[5], tries: 1, failed: 1 }).tries, '1 so far · failed');
  // Counting on to a later now.
  assert.equal(details(WEEK[5], { now: at(8, 10, 40, 30) }).lasted, '59 min');
  // More failures counted than waits seen: chips show the waits, the line the counter.
  const missed = details({ ...WEEK[3], failed: 5, tries: 6 });
  assert.equal(missed.tries, '6 · 5 failed, 1 lit');
  assert.equal(missed.chips.length, 4);
  // No name, no waits.
  const bare = episodeDetails({ ...WEEK[4], waitStarts: undefined, litAt: undefined }, { hass: HASS, now: NOW });
  assert.equal(bare.subtitle, 'Mon, Dec 7');
  assert.deepEqual(bare.chips, []);
});

test('chips drop AM/PM only; a 24-hour or prefixed clock stays as it is', () => {
  const chips = (locale) =>
    episodeDetails(WEEK[1], { hass: { ...HASS, locale: { ...HASS.locale, ...locale } }, now: NOW }).chips.map(
      (c) => c.time,
    );
  assert.deepEqual(chips({}), ['6:48', '6:58']);
  assert.deepEqual(chips({ time_format: '24' }), ['06:48', '06:58']);
  assert.deepEqual(chips({ language: 'de', time_format: '24' }), ['6:48', '6:58']);
  const ko = chips({ language: 'ko' });
  assert.ok(
    ko.every((t) => /^\D+\s?6:\d\d$/.test(t)),
    ko.join(),
  );
});
