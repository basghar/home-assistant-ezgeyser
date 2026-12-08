import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EPISODES_SHOWN,
  FILTER_STEP,
  MAX_DAYS,
  PRESETS,
  PRESET_DAYS,
  STRIP_DAYS,
  activeFilter,
  atToday,
  customRange,
  detailsRequest,
  detailsView,
  episodeDetails,
  filterDays,
  filterDrag,
  filterDragEnd,
  filterDragTo,
  filterKey,
  filterLabel,
  filterSummary,
  hasStrips,
  historyStart,
  presetRange,
  rangeWindows,
  shiftRange,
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
  detailsView({ episodes, range, windows: rangeWindows(range, ZONE), now: NOW, hass: HASS, ids, ...extra });

test('the presets, their lengths and the limits', () => {
  assert.deepEqual(PRESETS, ['today', 'week', 'month', 'custom']);
  assert.deepEqual(PRESET_DAYS, { today: 1, week: 7, month: 30 });
  assert.equal(MAX_DAYS, 31);
  assert.equal(EPISODES_SHOWN, 6);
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

test('the week as the design: header, tiles, strips and episodes', () => {
  const v = view(presetRange('week', NOW, ZONE), WEEK);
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
    { label: 'Without gas', value: '4 h 19 min', sub: 'in 7 days' },
    { label: 'Longest', value: '1 h 30 min', sub: 'Sat, Dec 5' },
  ]);

  assert.equal(v.chart.kind, 'strips');
  assert.deepEqual(
    v.chart.rows.map((r) => [r.label, r.tries, r.today, r.missing]),
    [
      ['Today', '3 tries', true, false],
      ['Mon 7', '11 tries', false, false],
      ['Sun 6', '—', false, false],
      ['Sat 5', '10 tries', false, false],
      ['Fri 4', '2 tries', false, false],
      ['Thu 3', '4 tries', false, false],
      ['Wed 2', '—', false, false],
    ],
  );
  const [today, monday] = v.chart.rows;
  assert.deepEqual(today.bands, [{ left: '40.35%', width: '2.22%', ongoing: true }]);
  assert.deepEqual(today.now, { left: '42.57%', futureWidth: '57.43%' });
  assert.deepEqual(monday.dots, [{ left: '61.81%' }]);
  assert.equal(monday.spoken, 'Mon 7, 2 load shedding episodes, 1 hour 37 minutes without gas');
  assert.equal(monday.key, String(at(7, 0, 0)));

  assert.deepEqual(
    v.episodes.map((e) => [e.when, plain(e.time), e.summary, e.duration, e.outcome, e.outcomeLabel]),
    [
      ['Today', '9:41 AM – now', '3 tries so far · all failed', '32 min', 'ongoing', 'Ongoing'],
      ['Mon, Dec 7', '10:05 – 11:12 PM', '7 tries · all failed', '1 h 7 min', 'stopped', 'Stopped trying'],
      ['Mon, Dec 7', '2:20 – 2:50 PM', '4 tries · 3 failed', '30 min', 'lit', 'Lit'],
      ['Sat, Dec 5', '11:02 AM – 12:32 PM', '10 tries · 9 failed', '1 h 30 min', 'lit', 'Lit'],
      ['Fri, Dec 4', '6:48 – 6:58 AM', '2 tries · 1 failed', '10 min', 'lit', 'Lit'],
      ['Thu, Dec 3', '9:15 – 9:45 PM', '4 tries · 3 failed', '30 min', 'lit', 'Lit'],
    ],
  );
  assert.equal(v.episodes[0].key, String(at(8, 9, 41)));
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
    { label: 'Without gas', value: '2 h 10 min', sub: 'in 3 days' },
    { label: 'Longest', value: '1 h 30 min', sub: 'Sat, Dec 5' },
  ]);
  assert.deepEqual(
    v.chart.rows.map((r) => [r.label, r.tries, r.now]),
    [
      ['Sat 5', '10 tries', null],
      ['Fri 4', '2 tries', null],
      ['Thu 3', '4 tries', null],
    ],
  );
  assert.deepEqual(
    v.episodes.map((e) => e.when),
    ['Sat, Dec 5', 'Fri, Dec 4', 'Thu, Dec 3'],
  );
});

test('30 days older than the history, as the design: notice, bars, scale, axis and the hatched days', () => {
  const v = view(presetRange('month', NOW, ZONE), MONTH, { historyStart: SINCE });
  assert.equal(v.rangeLabel, 'Mon, Nov 9 – Tue, Dec 8');
  assert.deepEqual(v.notice, {
    title: 'History starts Sun, Nov 29.',
    text: 'Older days have no recorded history, so this shows Nov 29 – Dec 8 only.',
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
    { label: 'Without gas', value: '5 h 19 min', sub: 'since Nov 29' },
    { label: 'Longest', value: '1 h 30 min', sub: 'Sat, Dec 5' },
  ]);

  const { chart } = v;
  assert.equal(chart.kind, 'bars');
  assert.equal(chart.bars.length, 30);
  assert.equal(chart.bars[0].key, String(atIn(11, 9, 0, 0)));
  // Minutes per day from Nov 29, on a 2-hour scale.
  const minutes = [0, 40, 20, 0, 30, 10, 90, 0, 97, 32];
  assert.deepEqual(
    chart.bars.map((b) => b.height),
    [...Array(20).fill('0.00%'), ...minutes.map((m) => `${((m / 120) * 100).toFixed(2)}%`)],
  );
  assert.deepEqual(
    chart.bars.map((b) => b.missing),
    [...Array(20).fill(true), ...Array(10).fill(false)],
  );
  assert.deepEqual(
    chart.bars.map((b) => b.ongoing),
    [...Array(29).fill(false), true],
  );
  assert.equal(chart.bars[0].spoken, 'Mon, Nov 9, no history');
  assert.equal(chart.bars[20].spoken, 'Sun, Nov 29, no load shedding');
  assert.equal(chart.bars[28].spoken, 'Mon, Dec 7, 1 hour 37 minutes without gas');
  assert.equal(chart.bars[29].spoken, 'Today, 32 minutes without gas');
  assert.deepEqual(chart.scale, { top: '2 h', middle: '1 h' });
  assert.deepEqual(chart.axis, [
    { label: 'Nov 9', left: '0%', shift: '0' },
    { label: 'Nov 23', left: '48.33%', shift: '-50%' },
    { label: 'Nov 29', left: '68.33%', shift: '-50%' },
    { label: 'Dec 8', left: '100%', shift: '-100%' },
  ]);
  assert.deepEqual(chart.noHistory, { width: '66.67%' });
  // All eight listed, newest first; the window shows the first six.
  assert.equal(v.episodes.length, 8);
  assert.equal(v.episodes[7].when, 'Mon, Nov 30');
});

test('the bar scale is a round number of hours above the busiest day', () => {
  const tops = [5, 60, 61, 150, 200, 300, 400, 600, 800, 1500].map(
    (m) =>
      view(presetRange('month', NOW, ZONE), [episode(at(2, 0, 0), at(2, 0, 0) + m * 60000, 1, 'stopped')]).chart.scale,
  );
  assert.deepEqual(
    tops.map((s) => s.top),
    ['1 h', '1 h', '2 h', '3 h', '4 h', '6 h', '8 h', '12 h', '24 h', '24 h'],
  );
  assert.deepEqual(
    tops.map((s) => s.middle),
    ['0.5 h', '0.5 h', '1 h', '1.5 h', '2 h', '3 h', '4 h', '6 h', '12 h', '12 h'],
  );
  // A day never draws past the top; the long episode covers Dec 2 whole and spills into Dec 3.
  const long = view(presetRange('month', NOW, ZONE), [episode(at(2, 0, 0), at(3, 1, 0), 1, 'stopped')]);
  assert.deepEqual(
    long.chart.bars.slice(23, 25).map((b) => b.height),
    ['100.00%', '4.17%'],
  );
});

test('axis labels never crowd: the history start and the middle appear only with room', () => {
  const axis = (range, since) => view(range, MONTH, { historyStart: since }).chart.axis;
  const labels = (a) => a.map((x) => x.label);
  const month = presetRange('month', NOW, ZONE);
  // Without a history start: both ends and the middle.
  assert.deepEqual(labels(axis(month, null)), ['Nov 9', 'Nov 23', 'Dec 8']);
  // History starting near an end, or next to the middle, drops the label that would crowd.
  assert.deepEqual(labels(axis(month, atIn(12, 6, 9, 0))), ['Nov 9', 'Nov 23', 'Dec 8']);
  assert.deepEqual(labels(axis(month, atIn(11, 10, 9, 0))), ['Nov 9', 'Nov 23', 'Dec 8']);
  assert.deepEqual(labels(axis(month, atIn(11, 26, 9, 0))), ['Nov 9', 'Nov 26', 'Dec 8']);
  assert.deepEqual(labels(axis(month, atIn(11, 16, 9, 0))), ['Nov 9', 'Nov 16', 'Nov 23', 'Dec 8']);
  assert.deepEqual(labels(axis(month, atIn(11, 15, 9, 0))), ['Nov 9', 'Nov 23', 'Dec 8']);
  // Short ranges keep the ends and the middle; every pair stays apart.
  for (const days of [8, 10, 14, 20, 31]) {
    const range = customRange(`2026-${days > 8 ? '11' : '12'}-01`, '2026-12-08', NOW, ZONE);
    const windows = rangeWindows(customRange(range.from, range.to, NOW, ZONE), ZONE);
    for (const since of [null, SINCE, atIn(12, 3, 9, 0), atIn(12, 5, 9, 0)]) {
      const a = axis(range, since);
      const centres = a.map((x) => parseFloat(x.left));
      assert.equal(a[0].left, '0%');
      assert.equal(a[a.length - 1].left, '100%');
      for (let i = 1; i < a.length - 1; i++) {
        assert.ok(centres[i] >= 25 && centres[i] <= 75, `${windows.length} days: ${a[i].label}`);
        if (i > 1) assert.ok(centres[i] - centres[i - 1] >= 18, `${windows.length} days: ${labels(a)}`);
      }
    }
  }
  assert.deepEqual(axis(customRange('2026-11-29', '2026-12-08', NOW, ZONE), null), [
    { label: 'Nov 29', left: '0%', shift: '0' },
    { label: 'Dec 3', left: '45.00%', shift: '-50%' },
    { label: 'Dec 8', left: '100%', shift: '-100%' },
  ]);
});

test('with no load shedding in range, the empty state says so', () => {
  const v = view(presetRange('week', NOW, ZONE), []);
  assert.deepEqual(v.empty, {
    title: 'No gas load shedding',
    text: 'No failed ignitions from Wed, Dec 2 to Tue, Dec 8.',
  });
  assert.deepEqual([v.tiles, v.chart, v.episodes, v.ongoing], [[], null, [], false]);
  assert.equal(v.rangeLabel, 'Wed, Dec 2 – Tue, Dec 8');
  // An episode that ended before the range is not in it.
  assert.ok(view(presetRange('week', NOW, ZONE), [episode(at(1, 20, 0), at(1, 20, 10), 1, 'stopped')]).empty);
  assert.equal(view(presetRange('today', NOW, ZONE), []).empty.text, 'No failed ignitions today.');
  assert.equal(
    view({ preset: 'today', from: '2026-12-06', to: '2026-12-06' }, []).empty.text,
    'No failed ignitions on Sun, Dec 6.',
  );
  // From the history start, when it is inside the range.
  const partial = view(presetRange('week', NOW, ZONE), [], { historyStart: at(5, 9, 0) });
  assert.equal(partial.empty.text, 'No failed ignitions from Sat, Dec 5 to Tue, Dec 8.');
  assert.deepEqual(partial.notice, {
    title: 'History starts Sat, Dec 5.',
    text: 'Older days have no recorded history, so this shows Dec 5 – Dec 8 only.',
  });
});

test('a range wholly before the history has nothing to show', () => {
  const v = view({ preset: 'week', from: '2026-11-01', to: '2026-11-07' }, MONTH, { historyStart: SINCE });
  assert.deepEqual(v.empty, { title: 'No history for these days', text: 'History starts Sun, Nov 29.' });
  assert.deepEqual([v.notice, v.tiles, v.chart, v.episodes], [null, [], null, []]);
  assert.equal(v.custom.min, '2026-11-29');
});

test('history starting today shows one day; the strip days before it are marked', () => {
  const v = view(presetRange('week', NOW, ZONE), WEEK.slice(-1), { historyStart: at(8, 9, 0) });
  assert.equal(v.notice.text, 'Older days have no recorded history, so this shows Dec 8 only.');
  assert.deepEqual(
    v.chart.rows.map((r) => r.missing),
    [false, true, true, true, true, true, true],
  );
  assert.equal(v.tiles[2].sub, 'since Dec 8');
});

test('the tiles word every mix of outcomes and the one-day ranges', () => {
  const tiles = (episodes, range = presetRange('week', NOW, ZONE)) => view(range, episodes).tiles;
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
    { label: 'Without gas', value: '1 h 0 min', sub: 'in 1 day' },
    { label: 'Longest', value: '1 h 30 min', sub: 'Sun, Dec 6' },
  ]);
  // Under a minute still says a minute.
  assert.equal(tiles([episode(at(4, 9, 0, 10), at(4, 9, 0, 40), 1, 'stopped')])[2].value, '1 min');
});

test('details durations agree with the clock times shown', () => {
  const short = episode(at(7, 14, 47, 5), at(7, 14, 50, 55), 1, 'lit');
  const v = view(presetRange('week', NOW, ZONE), [short]);
  assert.deepEqual(
    [plain(v.episodes[0].time), v.episodes[0].duration, v.tiles[2].value, v.tiles[3].value],
    ['2:47 – 2:50 PM', '3 min', '3 min', '3 min'],
  );
  assert.equal(episodeDetails(short, { hass: HASS, name: 'Geyser', ids, now: NOW }).lasted, '3 min');
  // An ongoing episode counts to now.
  const ongoing = { ...WEEK[5], end: at(8, 10, 0) };
  assert.equal(view(presetRange('week', NOW, ZONE), [ongoing]).episodes[0].duration, '32 min');
});

test('per-day tries count the episodes that started that day', () => {
  const across = episode(at(6, 23, 30), at(7, 1, 0), 9, 'stopped');
  const rows = view(presetRange('week', NOW, ZONE), [across]).chart.rows;
  assert.deepEqual(
    rows.slice(1, 3).map((r) => [r.label, r.tries, r.bands.length]),
    [
      ['Mon 7', '—', 1],
      ['Sun 6', '9 tries', 1],
    ],
  );
  const one = view(presetRange('week', NOW, ZONE), [episode(at(6, 9, 0), at(6, 9, 10), 1, 'stopped')]);
  assert.equal(one.chart.rows[2].tries, '1 try');
});

test('the details follow the language, the 24-hour clock and the display zone', () => {
  const de = { ...HASS, locale: { ...HASS.locale, language: 'de', time_format: '24' } };
  const v = view(presetRange('month', NOW, ZONE), MONTH, { hass: de, historyStart: SINCE });
  assert.equal(v.rangeLabel, 'Mo., 9. Nov. – Di., 8. Dez.');
  // A date that ends with a period ends the sentence too.
  assert.equal(v.notice.title, 'History starts So., 29. Nov.');
  assert.equal(v.custom.hint, 'History is available from So., 29. Nov.');
  assert.equal(v.tiles[2].sub, 'since 29. Nov.');
  assert.equal(v.chart.axis[0].label, '9. Nov.');
  assert.equal(plain(v.episodes[3].time), '11:02 – 12:32');
  const big = view(presetRange('week', NOW, ZONE), [episode(at(3, 0, 0), at(3, 23, 0), 1234, 'stopped')], {
    hass: de,
  });
  assert.equal(big.tiles[1].value, '1.234');
  assert.equal(big.episodes[0].summary, '1.234 tries · all failed');
  const scale = view(presetRange('month', NOW, ZONE), [episode(at(2, 0, 0), at(2, 2, 30), 1, 'stopped')], {
    hass: de,
  }).chart.scale;
  assert.deepEqual(scale, { top: '3 h', middle: '1,5 h' });
  // In UTC the same episodes fall five hours earlier.
  const utc = { ...HASS, config: { time_zone: 'UTC' } };
  const windows = rangeWindows(presetRange('week', NOW, 'UTC'), 'UTC');
  const u = detailsView({ episodes: WEEK, range: presetRange('week', NOW, 'UTC'), windows, now: NOW, hass: utc });
  assert.equal(plain(u.episodes[3].time), '6:02 – 7:32 AM');
  assert.equal(u.chart.rows[0].label, 'Today');
});

test('the episode window, as the design', () => {
  const d = episodeDetails(WEEK[2], { hass: HASS, name: 'Ground Flr - Master bath', ids, now: NOW });
  assert.deepEqual(
    { ...d, started: plain(d.started), ended: plain(d.ended) },
    {
      title: 'Load shedding episode',
      subtitle: 'Ground Flr - Master bath · Sat, Dec 5',
      started: '11:02 AM · first try failed',
      ended: '12:32 PM',
      outcome: 'lit',
      outcomeLabel: 'Lit',
      lasted: '1 h 30 min',
      tries: '10 · 9 failed, 1 lit',
      chips: [
        ...['11:02', '11:12', '11:22', '11:32', '11:42', '11:52', '12:02', '12:12', '12:22'].map((time) => ({
          time,
          kind: 'failed',
        })),
        { time: '12:32', kind: 'lit' },
      ],
      note: 'After each failed try the geyser waits 10 minutes before trying gas again.',
      historyUrl:
        '/history?entity_id=binary_sensor.geyser_gas_load_shedding%2Cbinary_sensor.geyser_heating_burner_1%2Cbinary_sensor.geyser_heating_burner_2' +
        '&start_date=2026-12-05T05%3A47%3A00.000Z&end_date=2026-12-05T07%3A47%3A00.000Z',
    },
  );
  const url = new URL(d.historyUrl, 'http://ha.local');
  assert.equal(url.pathname, '/history');
  assert.deepEqual(url.searchParams.get('entity_id').split(','), [
    ids.load_shedding,
    ids.burner_left,
    ids.burner_right,
  ]);
  assert.equal(url.searchParams.get('start_date'), new Date(at(5, 10, 47)).toISOString());
});

test('the episode window words stopped, single and ongoing episodes', () => {
  const details = (e, extra = {}) => episodeDetails(e, { hass: HASS, name: 'Geyser', ids, now: NOW, ...extra });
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
  // Counting on to a later now; the history ends 15 minutes after it.
  const later = details(WEEK[5], { now: at(8, 10, 40, 30) });
  assert.equal(later.lasted, '59 min');
  assert.equal(
    new URL(later.historyUrl, 'http://x').searchParams.get('end_date'),
    new Date(at(8, 10, 55, 30)).toISOString(),
  );
  // More failures counted than waits seen: chips show the waits, the line the counter.
  const missed = details({ ...WEEK[3], failed: 5, tries: 6 });
  assert.equal(missed.tries, '6 · 5 failed, 1 lit');
  assert.equal(missed.chips.length, 4);
  // No name, no waits, no ids.
  const bare = episodeDetails({ ...WEEK[4], waitStarts: undefined, litAt: undefined }, { hass: HASS, now: NOW });
  assert.equal(bare.subtitle, 'Mon, Dec 7');
  assert.deepEqual(bare.chips, []);
  assert.ok(bare.historyUrl.startsWith('/history?entity_id=&start_date='));
});

test('chips drop AM/PM only; a 24-hour or prefixed clock stays as it is', () => {
  const chips = (locale) =>
    episodeDetails(WEEK[1], { hass: { ...HASS, locale: { ...HASS.locale, ...locale } }, ids, now: NOW }).chips.map(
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

// The time-of-day filter

const WEEK_RANGE = presetRange('week', NOW, ZONE);
const WEEK_WINDOWS = rangeWindows(WEEK_RANGE, ZONE);
const minutes = (h, m = 0) => h * 60 + m;

test('the filter comes with the strips: up to 7 days', () => {
  assert.equal(STRIP_DAYS, 7);
  assert.equal(FILTER_STEP, 15);
  assert.equal(hasStrips(presetRange('today', NOW, ZONE)), true);
  assert.equal(hasStrips(WEEK_RANGE), true);
  assert.equal(hasStrips(customRange('2026-12-01', '2026-12-07', NOW, ZONE)), true);
  assert.equal(hasStrips(customRange('2026-11-30', '2026-12-07', NOW, ZONE)), false);
  assert.equal(hasStrips(presetRange('month', NOW, ZONE)), false);
  // Shorter than 15 minutes (a drag just begun) is no filter.
  assert.equal(activeFilter({ from: 600, to: 600 }), null);
  assert.equal(activeFilter(null), null);
  assert.deepEqual(activeFilter({ from: 600, to: 615 }), { from: 600, to: 615 });
});

test('an episode matches on each shown day where any part of it overlaps the filter', () => {
  const days = (e, from, to) => filterDays(e, { from, to }, WEEK_WINDOWS, NOW).map((d) => d.start);
  const evening = episode(at(7, 22, 5), at(7, 23, 12), 7, 'stopped');
  assert.deepEqual(days(evening, minutes(20, 30), minutes(22, 30)), [WEEK_WINDOWS[1].start]);
  // Touching an edge is not overlapping.
  assert.deepEqual(days(evening, minutes(23, 15), minutes(24)), []);
  assert.deepEqual(days(evening, minutes(21), minutes(22)), []);
  assert.deepEqual(days(evening, minutes(23), minutes(23, 15)), [WEEK_WINDOWS[1].start]);
  // Crossing midnight: it counts on the first day in the late evening and on the next in the small hours.
  const late = episode(at(6, 23, 30), at(7, 0, 40), 7, 'stopped');
  assert.deepEqual(days(late, minutes(23), minutes(24)), [WEEK_WINDOWS[2].start]);
  assert.deepEqual(days(late, 0, minutes(1)), [WEEK_WINDOWS[1].start]);
  assert.deepEqual(days(late, 0, minutes(24)), [WEEK_WINDOWS[1].start, WEEK_WINDOWS[2].start]);
  assert.deepEqual(days(late, minutes(1), minutes(23)), []);
  // Ongoing: up to now (10:13), and no further.
  const ongoing = episode(at(8, 9, 41), NOW, 3, 'ongoing');
  assert.deepEqual(days(ongoing, minutes(10), minutes(10, 15)), [WEEK_WINDOWS[0].start]);
  assert.deepEqual(days(ongoing, minutes(10, 15), minutes(11)), []);
  assert.deepEqual(filterDays(ongoing, { from: minutes(10, 15), to: minutes(11) }, WEEK_WINDOWS, at(8, 10, 30)), [
    WEEK_WINDOWS[0],
  ]);
  // A wait under a minute still counts as its minute.
  const blip = episode(at(5, 14, 0, 10), at(5, 14, 0, 40), 1, 'stopped');
  assert.deepEqual(days(blip, minutes(14), minutes(14, 15)), [WEEK_WINDOWS[3].start]);
});

test('the filter label says a shared AM/PM once', () => {
  const label = (from, to, hass = HASS) => plain(filterLabel({ from, to }, hass));
  assert.equal(label(minutes(20, 30), minutes(22, 30)), '8:30 – 10:30 PM');
  assert.equal(label(minutes(11, 30), minutes(13)), '11:30 AM – 1:00 PM');
  assert.equal(label(0, minutes(1)), '12:00 – 1:00 AM');
  assert.equal(label(minutes(23), minutes(24)), '11:00 PM – 12:00 AM');
  assert.equal(label(0, minutes(24)), '12:00 – 12:00 AM');
  // The user's 24-hour clock, whatever the display zone.
  const h24 = { ...HASS, locale: { ...HASS.locale, time_format: '24' }, config: { time_zone: 'Pacific/Auckland' } };
  assert.equal(label(minutes(20, 30), minutes(22, 30), h24), '20:30 – 22:30');
});

test('the summary counts the episodes and the days, the time without gas and when they started', () => {
  const summary = (episodes, filter) =>
    filterSummary(
      episodes.map((e) => ({ episode: e, days: filterDays(e, filter, WEEK_WINDOWS, NOW) })),
      { hass: HASS, now: NOW },
    );
  const plainSummary = (s) => ({ title: s.title, text: plain(s.text) });
  const three = [
    episode(at(7, 21, 9), at(7, 22, 8), 6, 'stopped'),
    episode(at(6, 21, 0), at(6, 22, 3), 7, 'stopped'),
    episode(at(5, 21, 0), at(5, 21, 51), 5, 'stopped'),
  ];
  assert.deepEqual(plainSummary(summary(three, { from: minutes(20, 30), to: minutes(22, 30) })), {
    title: '3 episodes on 3 days',
    text: '2 h 53 min without gas · started between 9:00 PM and 9:09 PM',
  });
  assert.deepEqual(plainSummary(summary(three.slice(1), { from: minutes(20, 30), to: minutes(22, 30) })), {
    title: '2 episodes on 2 days',
    text: '1 h 54 min without gas · started at 9:00 PM',
  });
  // One episode across midnight, found on both days.
  const late = [episode(at(6, 23, 30), at(7, 0, 40), 7, 'stopped')];
  assert.deepEqual(plainSummary(summary(late, { from: minutes(23), to: minutes(24) })), {
    title: '1 episode on 1 day',
    text: '1 h 10 min without gas · started at 11:30 PM',
  });
  assert.equal(summary(late, { from: 0, to: minutes(24) }).title, '1 episode on 2 days');
  assert.deepEqual(filterSummary([], { hass: HASS, now: NOW }), {
    title: 'No episodes in this time',
    text: 'Drag a wider range, or clear the filter.',
  });
});

test('the keyboard moves, resizes, starts and clears the filter', () => {
  const f = (from, to) => ({ from: minutes(...from), to: minutes(...to) });
  const set = f([20, 30], [22, 30]);
  // No filter: an arrow starts an hour at noon; other keys do nothing (Escape still closes the window).
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
    assert.deepEqual(filterKey(null, key), f([12], [13]));
  }
  for (const key of ['Escape', 'Delete', 'Backspace', 'PageUp', 'Home', 'End', 'a']) {
    assert.equal(filterKey(null, key), undefined);
  }
  assert.deepEqual(filterKey({ from: 600, to: 600 }, 'ArrowRight'), f([12], [13]), 'a drag just begun is none');
  // Moves by 15 minutes and by an hour, kept inside the day.
  assert.deepEqual(filterKey(set, 'ArrowRight'), f([20, 45], [22, 45]));
  assert.deepEqual(filterKey(set, 'ArrowLeft'), f([20, 15], [22, 15]));
  assert.deepEqual(filterKey(set, 'PageUp'), f([21, 30], [23, 30]));
  assert.deepEqual(filterKey(set, 'PageDown'), f([19, 30], [21, 30]));
  assert.deepEqual(filterKey(f([22], [23, 30]), 'PageUp'), f([22, 30], [24]));
  assert.deepEqual(filterKey(f([0, 15], [1]), 'PageDown'), f([0], [0, 45]));
  assert.deepEqual(filterKey(f([0], [1]), 'ArrowLeft'), f([0], [1]));
  assert.deepEqual(filterKey(set, 'Home'), f([0], [2]));
  assert.deepEqual(filterKey(set, 'End'), f([22], [24]));
  // Shift: the end edge, at least 15 minutes long and up to midnight.
  assert.deepEqual(filterKey(set, 'ArrowRight', true), f([20, 30], [22, 45]));
  assert.deepEqual(filterKey(set, 'ArrowLeft', true), f([20, 30], [22, 15]));
  assert.deepEqual(filterKey(f([20, 30], [20, 45]), 'ArrowLeft', true), f([20, 30], [20, 45]));
  assert.deepEqual(filterKey(f([23], [24]), 'ArrowRight', true), f([23], [24]));
  for (const key of ['Escape', 'Delete', 'Backspace']) assert.equal(filterKey(set, key), null);
  assert.equal(filterKey(set, 'Enter'), undefined);
});

test('a drag starts, moves or resizes the filter, snapped to 15 minutes', () => {
  const width = 1440; // a pixel a minute
  // Anywhere without a filter: a new one from there, as far as the drag goes (either way).
  let drag = filterDrag(null, 1237, width);
  assert.deepEqual([drag.mode, drag.filter], ['new', { from: 1230, to: 1230 }]);
  assert.deepEqual(filterDragTo(drag, 1352, width), { from: 1230, to: 1350 });
  assert.deepEqual(filterDragTo(drag, 1100, width), { from: 1095, to: 1230 });
  assert.deepEqual(filterDragTo(drag, 2000, width), { from: 1230, to: 1440 }, 'never past midnight');
  // A tap leaves none.
  assert.equal(filterDragEnd(drag.filter), null);
  assert.deepEqual(filterDragEnd({ from: 1230, to: 1245 }), { from: 1230, to: 1245 });
  const set = { from: 1230, to: 1350 };
  // Inside: moves it, kept in the day.
  drag = filterDrag(set, 1290, width);
  assert.equal(drag.mode, 'move');
  assert.deepEqual(filterDragTo(drag, 1320, width), { from: 1260, to: 1380 });
  assert.deepEqual(filterDragTo(drag, 1440, width), { from: 1320, to: 1440 });
  assert.deepEqual(filterDragTo(drag, 0, width), { from: 0, to: 120 });
  // Within 10 px of an edge: that edge moves, the other stays.
  drag = filterDrag(set, 1222, width);
  assert.equal(drag.mode, 'edge');
  assert.deepEqual(filterDragTo(drag, 1180, width), { from: 1185, to: 1350 });
  drag = filterDrag(set, 1358, width);
  assert.deepEqual(filterDragTo(drag, 1400, width), { from: 1230, to: 1395 });
  // Dragged past the other edge, it turns around it.
  assert.deepEqual(filterDragTo(drag, 1100, width), { from: 1095, to: 1230 });
  // Outside: a new one, dropping the old.
  drag = filterDrag(set, 600, width);
  assert.deepEqual([drag.mode, drag.filter], ['new', { from: 600, to: 600 }]);
  // The edge zone is pixels, whatever the width.
  assert.equal(filterDrag(set, (1230 / 1440) * 300 + 9, 300).mode, 'edge');
});

test('the filtered week: faded strips, the pill, the chip and summary, and every match listed', () => {
  const evenings = [
    ...WEEK,
    episode(at(6, 21, 9), at(6, 21, 59), 5, 'stopped'),
    episode(at(2, 20, 0), at(2, 20, 50), 5, 'stopped'),
    episode(at(4, 21, 0), at(4, 21, 30), 3, 'lit'),
  ];
  const plainView = view(WEEK_RANGE, evenings);
  // Without a filter: the hint, the first 6.
  assert.deepEqual(plainView.filter, { label: null, valueText: 'No time filter', from: null, to: null });
  assert.equal(plainView.episodes.length, 9);
  assert.ok(plainView.chart.rows.every((r) => r.bands.every((b) => !b.dim) && r.dots.every((d) => !d.dim)));

  const v = view(WEEK_RANGE, evenings, { filter: { from: minutes(20, 30), to: minutes(22, 30) } });
  const filter = { ...v.filter, label: plain(v.filter.label) };
  assert.deepEqual(filter, {
    label: '8:30 – 10:30 PM',
    valueText: plain(`Showing episodes between ${v.filter.label}`),
    clearLabel: v.filter.clearLabel,
    from: 1230,
    to: 1350,
    left: '85.42%',
    width: '8.33%',
    pill: { before: '0 1.116 89.58%', after: '0 9.600 10.42%' },
    summary: v.filter.summary,
  });
  assert.equal(plain(v.filter.valueText), 'Showing episodes between 8:30 – 10:30 PM');
  assert.equal(plain(v.filter.clearLabel), 'Clear time filter 8:30 – 10:30 PM');
  assert.deepEqual(
    { title: v.filter.summary.title, text: plain(v.filter.summary.text) },
    { title: '5 episodes on 5 days', text: '3 h 47 min without gas · started between 8:00 PM and 10:05 PM' },
  );
  // Every match, newest first; no "Show all" cut.
  assert.deepEqual(
    v.episodes.map((e) => [e.when, plain(e.time)]),
    [
      ['Mon, Dec 7', '10:05 – 11:12 PM'],
      ['Sun, Dec 6', '9:09 – 9:59 PM'],
      ['Fri, Dec 4', '9:00 – 9:30 PM'],
      ['Thu, Dec 3', '9:15 – 9:45 PM'],
      ['Wed, Dec 2', '8:00 – 8:50 PM'],
    ],
  );
  // The strips fade the others, their flame dots too; the tiles stay the whole range's.
  const [today, monday] = v.chart.rows;
  assert.deepEqual(today.bands, [{ left: '40.35%', width: '2.22%', ongoing: true, dim: true }]);
  assert.deepEqual(
    monday.bands.map((b) => Boolean(b.dim)),
    [true, false],
  );
  assert.deepEqual(monday.dots, [{ left: '61.81%', dim: true }]);
  assert.deepEqual(v.tiles, plainView.tiles);

  // Nothing in the filter.
  const none = view(WEEK_RANGE, evenings, { filter: { from: minutes(3), to: minutes(5) } });
  assert.deepEqual(none.episodes, []);
  assert.equal(none.filter.summary.title, 'No episodes in this time');
  assert.ok(none.chart.rows.every((r) => r.bands.every((b) => b.dim)));
  // A drag just begun is no filter yet.
  assert.equal(view(WEEK_RANGE, evenings, { filter: { from: 600, to: 600 } }).filter.label, null);
  // Bars and the empty state have no filter.
  const month = view(presetRange('month', NOW, ZONE), MONTH, { filter: { from: 1230, to: 1350 } });
  assert.equal(month.chart.kind, 'bars');
  assert.equal(month.filter, null);
  assert.equal(month.episodes.length, MONTH.length);
  assert.equal(view(WEEK_RANGE, [], { filter: { from: 1230, to: 1350 } }).filter, null);
});

test('the pill spacers centre it on the filter and keep it over the axis', () => {
  const pill = (from, to) => view(WEEK_RANGE, WEEK, { filter: { from, to } }).filter.pill;
  assert.deepEqual(pill(690, 750), { before: '0 2.000 50.00%', after: '0 2.000 50.00%' });
  assert.deepEqual(pill(0, 60), { before: '0 48.000 2.08%', after: '0 1.021 97.92%' });
  // Each spacer's shrink factor times its share is the same, so both give way alike.
  for (const [from, to] of [
    [0, 15],
    [1230, 1350],
    [1425, 1440],
  ]) {
    const [b, a] = [pill(from, to).before, pill(from, to).after].map((flex) => flex.split(' ').map(parseFloat));
    assert.ok(Math.abs(b[1] * b[2] - a[1] * a[2]) < 1, `${from}–${to}`);
  }
});
