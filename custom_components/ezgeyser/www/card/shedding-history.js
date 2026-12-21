// Gas load shedding over the last few days, for the load shedding card: Home Assistant's recorded history of the
// geyser's waits, failed ignitions, flames, elements, temperatures, vacation and timer, turned into episodes (one
// unbroken stretch of 10-minute waits), into what heated and what was planned (timeline), and into a strip per day.
// Everything is worked out in the browser; the integration adds no entity.
import { clockTime, displayZone } from './schedule.js';

export const DAYS_SHOWN = 3;
export const HISTORY_KEYS = [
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
];

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY_MINUTES = 24 * 60;
// History starts this long before the oldest midnight, so a stretch already running then is seen from its start.
const LOOKBACK = 6 * HOUR;
// A failed retry starts the next wait within seconds; a longer gap, or a flame in it, starts a new episode.
const JOIN_GAP = 120 * SECOND;
// A flame this soon after the last wait ends means that retry lit.
const LIT_WITHIN = 60 * SECOND;
// The failure counter and the wait flag update from the same poll, but not in the same instant.
const COUNT_SLACK = 5 * SECOND;
// The narrowest bar, in % of the strip, so a short stretch stays visible when zoomed out.
const MIN_WIDTH = 0.35;
// The firmware's effective target: at or below 0 there is no heat demand; 0.01 is its two-decimal step.
const MIN_TARGET = 0.01;

export const WHOLE_DAY = { from: 0, to: DAY_MINUTES };
export const NO_TIMELINE = { gas: [], electric: [], schedule: [], timer: [] };

const dayFormats = new Map();

// The calendar day of `time` in `timeZone`, as UTC midnight of that date, so days compare and step as plain numbers.
export function calendarDay(time, timeZone) {
  const key = timeZone || '';
  let format = dayFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' });
    dayFormats.set(key, format);
  }
  const parts = Object.fromEntries(format.formatToParts(new Date(time)).map((p) => [p.type, p.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
}

// The first minute of `day` (from calendarDay) in `timeZone`. Searching for it, rather than subtracting an offset,
// stays right on DST days and where a change skips midnight itself. Offsets lie within -12 h and +14 h.
export function dayStart(day, timeZone) {
  let lo = (day - 15 * HOUR) / MINUTE;
  let hi = (day + 13 * HOUR) / MINUTE;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (calendarDay(mid * MINUTE, timeZone) >= day) hi = mid;
    else lo = mid;
  }
  return hi * MINUTE;
}

export function dayWindows(now, timeZone, count = DAYS_SHOWN) {
  const today = calendarDay(now, timeZone);
  const date = new Date(today);
  // Day i before today; Date.UTC rolls the date over month and year ends.
  const day = (i) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - i);
  const starts = Array.from({ length: count + 1 }, (_, i) => dayStart(day(i - 1), timeZone));
  return Array.from({ length: count }, (_, i) => ({ start: starts[i + 1], end: starts[i] }));
}

export function historyRequest(entityIds, days, now) {
  return {
    type: 'history/history_during_period',
    start_time: new Date(days[days.length - 1].start - LOOKBACK).toISOString(),
    end_time: new Date(now).toISOString(),
    entity_ids: entityIds.filter(Boolean),
    include_start_time_state: true,
    significant_changes_only: false,
    minimal_response: true,
    no_attributes: true,
  };
}

// Sorted by time with repeats of one state dropped: only changes matter here.
function collapse(points) {
  const sorted = points.filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  return sorted.filter((p, i) => i === 0 || p.s !== sorted[i - 1].s);
}

export function toSeries(response, ids) {
  return Object.fromEntries(
    HISTORY_KEYS.map((key) => {
      const states = (ids[key] && response?.[ids[key]]) || [];
      return [key, collapse(states.map((p) => ({ s: p.s, t: (p.lc ?? p.lu) * SECOND })))];
    }),
  );
}

export function withLive(series, ids, states) {
  let next = series;
  for (const key of HISTORY_KEYS) {
    const state = ids[key] && states[ids[key]];
    if (!state) continue;
    const points = series[key] || [];
    const last = points[points.length - 1];
    const changed = Date.parse(state.last_changed);
    if (!Number.isFinite(changed)) continue;
    if (last && changed <= last.t && state.state === last.s) continue;
    // A state whose change the browser's clock puts before the last point still comes after it.
    const t = last ? Math.max(changed, last.t) : changed;
    if (next === series) next = { ...series };
    next[key] = [...points, { s: state.state, t }];
  }
  return next;
}

// Times where either burner turns its flame on or off: the firmware's gas loop treats either input as flame.
function flameChanges(left = [], right = []) {
  const points = [...left.map((p) => ({ ...p, side: 0 })), ...right.map((p) => ({ ...p, side: 1 }))].sort(
    (a, b) => a.t - b.t,
  );
  const sides = [false, false];
  const changes = [];
  let lit = false;
  for (const p of points) {
    sides[p.side] = p.s === 'on';
    const on = sides[0] || sides[1];
    if (on !== lit) changes.push({ t: p.t, on });
    lit = on;
  }
  return changes;
}

// When a flame is first seen in [from, to]: `from` itself when it is already on; null when none is.
function flameIn(changes, from, to) {
  if (changes.filter((c) => c.t <= from).pop()?.on) return from;
  return changes.find((c) => c.on && c.t > from && c.t <= to)?.t ?? null;
}

// The `on` stretches of the wait flag; any other state (off, unavailable, unknown) ends one. One still on runs to now.
function findWaits(points, now) {
  const waits = [];
  let start = null;
  for (const p of points) {
    if (p.s === 'on' && start === null) start = p.t;
    else if (p.s !== 'on' && start !== null) {
      waits.push({ start, end: p.t, open: false });
      start = null;
    }
  }
  if (start !== null) waits.push({ start, end: Math.max(now, start), open: true });
  return waits;
}

// Failures counted in [from, to]: the rises of the running total, each from the numeric value before it. A fall is a
// reset (a new device or lost totals), not a failure.
function failuresIn(points, from, to) {
  let previous = null;
  let failed = 0;
  for (const p of points) {
    const value = p.s === '' ? NaN : Number(p.s);
    if (!Number.isFinite(value)) continue;
    if (p.t > to) break;
    if (previous !== null && p.t >= from && value > previous) failed += value - previous;
    previous = value;
  }
  return Math.round(failed);
}

export function findEpisodes(series, now) {
  const flame = flameChanges(series.burner_left, series.burner_right);
  const groups = [];
  for (const wait of findWaits(series.load_shedding || [], now)) {
    const group = groups[groups.length - 1];
    const previous = group?.[group.length - 1];
    if (previous && wait.start - previous.end < JOIN_GAP && flameIn(flame, previous.end, wait.start) === null) {
      group.push(wait);
    } else groups.push([wait]);
  }

  return groups.map((waits, i) => {
    const start = waits[0].start;
    const last = waits[waits.length - 1];
    const lastWaitEnd = last.end;
    const counted = failuresIn(series.failed_ignitions || [], start - COUNT_SLACK, lastWaitEnd + COUNT_SLACK);
    const failed = counted || waits.length;
    const lit = last.open ? null : flameIn(flame, lastWaitEnd, lastWaitEnd + LIT_WITHIN);
    // The newest wait just ended without a flame: a retry is under way, and a failed one starts the next wait within
    // seconds, so it is still going until a flame lights or the join gap passes.
    const retrying = i === groups.length - 1 && lit === null && now - lastWaitEnd < JOIN_GAP;
    const outcome = last.open || retrying ? 'ongoing' : lit !== null ? 'lit' : 'stopped';
    const end = outcome === 'lit' ? lit : outcome === 'ongoing' ? Math.max(now, start) : lastWaitEnd;
    const tries = outcome === 'lit' ? failed + 1 : failed;
    // Each wait starts with a failed try; `litAt` is when the last try lit.
    const waitStarts = waits.map((w) => w.start);
    return { start, end, lastWaitEnd, waits: waits.length, failed, tries, outcome, waitStarts, litAt: lit };
  });
}

export const OUTCOME_LABELS = { lit: 'Lit', stopped: 'Stopped trying', ongoing: 'Ongoing' };

export const percent = (value) => `${value.toFixed(2)}%`;

// Two clock times as a range; a shared AM/PM (or other trailing word) is said once, at the end.
export function joinTimes(from, to) {
  const a = from.match(/^(.*\d)(\D+)$/);
  const b = to.match(/^(.*\d)(\D+)$/);
  return `${a && b && a[2] === b[2] ? a[1] : from} – ${to}`;
}

// A time `minutes` after midnight as the user's clock shows it, to the nearest minute (or second, with `seconds`); both
// ends of the day are 12 AM.
export function dayTime(minutes, hass, seconds = false) {
  const utc = { locale: { ...hass.locale, time_zone: 'server' }, config: { time_zone: 'UTC' } };
  const unit = seconds ? SECOND : MINUTE;
  return clockTime(new Date(Math.round((minutes * MINUTE) / unit) * unit), utc, seconds);
}

// A part of the day shorter than this many minutes is shown to the second: its times, its length, its time axis and
// the pointer. Anything longer is shown to the minute.
export const SECONDS_BELOW = 15;

// A 12-hour time on the hour without its minutes: '5 AM'. A 24-hour time stays as it is.
export const shortTime = (time) => time.replace(/^(\d{1,2}):00(?=\D)/, '$1');

// Clock times for both ends of an episode.
export function timeRange(episode, hass) {
  const from = clockTime(new Date(episode.start), hass);
  if (episode.outcome === 'ongoing') return `${from} – now`;
  return joinTimes(from, clockTime(new Date(episode.end), hass));
}

export function summary(episode, lang) {
  const number = new Intl.NumberFormat(lang);
  const tries = `${number.format(episode.tries)} ${episode.tries === 1 ? 'try' : 'tries'}`;
  if (episode.outcome === 'lit') return `${tries} · ${number.format(episode.failed)} failed`;
  const all = episode.tries === 1 ? 'failed' : 'all failed';
  return episode.outcome === 'ongoing' ? `${tries} so far · ${all}` : `${tries} · ${all}`;
}

export function spokenDuration(minutes) {
  const total = Math.max(1, Math.round(minutes));
  const words = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return words(rest, 'minute');
  return rest ? `${words(hours, 'hour')} ${words(rest, 'minute')}` : words(hours, 'hour');
}

// The part of [start, end) inside [from, to), in milliseconds.
export const overlap = (start, end, from, to) => Math.max(0, Math.min(end, to) - Math.max(start, from));

const floorMinute = (time) => Math.floor(time / MINUTE) * MINUTE;

// An episode as its clock times show it: both ends cut to the minute, so "2:47 – 2:50 PM" lasts 3 minutes whatever the
// seconds. An ongoing one runs to `now` when given.
export function shownSpan(episode, now) {
  const end = episode.outcome === 'ongoing' && Number.isFinite(now) ? Math.max(episode.end, now) : episode.end;
  return { start: floorMinute(episode.start), end: floorMinute(end) };
}

// The minutes an episode's duration says: whole minutes between its shown times, at least 1.
export function shownMinutes(episode, now) {
  const span = shownSpan(episode, now);
  return Math.max(1, Math.round((span.end - span.start) / MINUTE));
}

// Minutes of the episodes' shown spans inside [from, to).
export function minutesIn(episodes, from, to, now) {
  const ms = episodes.reduce((sum, e) => {
    const span = shownSpan(e, now);
    return sum + overlap(span.start, span.end, from, to);
  }, 0);
  return Math.round(ms / MINUTE);
}

// Episodes inside [from, to): overlapping it, or starting in it (one that started and ended at `from` included).
export const episodesIn = (episodes, from, to) =>
  episodes.filter((e) => e.start < to && (e.end > from || e.start >= from));

// A day's label: 'Today', or the short weekday and day number ('Mon 7') in `lang`.
export function dayLabel(day, now, lang, timeZone) {
  if (now >= day.start && now < day.end) return 'Today';
  const date = new Date(day.start + (day.end - day.start) / 2);
  const number = new Intl.NumberFormat(lang);
  return `${date.toLocaleDateString(lang, { weekday: 'short', timeZone })} ${number.format(
    Number(new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone }).format(date)),
  )}`;
}

// Intervals: [start, end] pairs in milliseconds.

// Sorted, with overlapping and touching intervals joined, and empty ones dropped.
export function merge(intervals) {
  const sorted = intervals.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

// The parts of the intervals inside [from, to).
export const clip = (intervals, from, to) =>
  intervals.map(([s, e]) => [Math.max(s, from), Math.min(e, to)]).filter(([s, e]) => e > s);

// The parts of the intervals outside every cut.
export const minus = (intervals, cuts) =>
  cuts.reduce(
    (rest, [a, b]) =>
      rest.flatMap(([s, e]) =>
        [
          [s, Math.min(e, a)],
          [Math.max(s, b), e],
        ].filter(([x, y]) => y > x),
      ),
    intervals,
  );

export const totalMs = (intervals) => intervals.reduce((sum, [s, e]) => sum + e - s, 0);

// The stretches where `wanted(state)` holds. Any other state (off, unknown, unavailable, not a number) ends one; one
// still running at the end of the history runs to now.
function stretches(points = [], wanted, now) {
  const found = [];
  let start = null;
  for (const p of points) {
    const on = wanted(p.s);
    if (on && start === null) start = p.t;
    else if (!on && start !== null) {
      found.push([start, p.t]);
      start = null;
    }
  }
  if (start !== null) found.push([start, Math.max(now, start)]);
  return found;
}

const toNumber = (state) => (state === '' || state === null || state === undefined ? NaN : Number(state));
const isOn = (state) => state === 'on';
const timerRuns = (state) => toNumber(state) > 0;

// The firmware's effective target in °C, from a state in the sensor's unit (Home Assistant may show °F or K).
function targetCelsius(state, unit) {
  const n = toNumber(state);
  if (unit === '°F') return ((n - 32) * 5) / 9;
  if (unit === 'K') return n - 273.15;
  return n;
}

// When a schedule wanted heat: the effective target says there is demand, vacation does not hold it back, and no timer
// runs (a running timer sets the target itself, and wins over a schedule).
function scheduleStretches(series, now, unit) {
  const points = ['target', 'vacation', 'timer']
    .flatMap((key) => (series[key] || []).map((p) => ({ ...p, key })))
    .sort((a, b) => a.t - b.t);
  const state = {};
  const changes = points.map((p) => {
    state[p.key] = p.s;
    const wanted =
      targetCelsius(state.target, unit) >= MIN_TARGET && state.vacation !== 'on' && !timerRuns(state.timer);
    return { s: wanted, t: p.t };
  });
  return stretches(changes, Boolean, now);
}

/**
 * What heated and what was planned, from the history series by card key: gas while either burner is on, electric
 * while either element is on, a timer while its minutes left are above 0, and a schedule as scheduleStretches says.
 * A missing entity leaves its layer empty.
 *
 * @param unit  the target sensor's unit of measurement (the history has no attributes); °C when not given
 * @param temperature  the selected tank sensor and the units of the two recorded temperature series
 * @returns     merged heating and plan intervals, plus the selected temperature changes
 */
export function timeline(series, now, unit, temperature = {}) {
  const { key = 'bottom', topUnit = '°C', bottomUnit = '°C' } = temperature;
  const bottom = { key: 'bottom', points: series.bottom || [], unit: bottomUnit };
  const top = { key: 'top', points: series.top || [], unit: topUnit };
  const either = (a, b) => merge([...stretches(series[a], isOn, now), ...stretches(series[b], isOn, now)]);
  return {
    gas: either('burner_left', 'burner_right'),
    electric: either('element_1', 'element_2'),
    schedule: merge(scheduleStretches(series, now, unit)),
    timer: merge(stretches(series.timer, timerRuns, now)),
    temperature: key === 'none' ? null : key === 'top' ? top : bottom,
    bottom,
  };
}

// Whole minutes in a span of milliseconds: at least 1 when there is any.
export const wholeMinutes = (ms) => (ms > 0 ? Math.max(1, Math.round(ms / MINUTE)) : 0);

// A duration as the design writes it: '40 min', '1 h', '1 h 5 m'. Whole minutes, at least 1 when above 0.
export function shortDuration(minutes, lang) {
  const total = minutes > 0 ? Math.max(1, Math.round(minutes)) : 0;
  const format = new Intl.NumberFormat(lang);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${format.format(rest)} min`;
  return rest ? `${format.format(hours)} h ${format.format(rest)} m` : `${format.format(hours)} h`;
}

// A duration to the second, for a part of the day shorter than SECONDS_BELOW: '2 m 20 s', '40 s', '3 min'.
export function secondsDuration(minutes, lang) {
  const format = new Intl.NumberFormat(lang);
  const total = minutes > 0 ? Math.max(1, Math.round(minutes * 60)) : 0;
  const [m, s] = [Math.floor(total / 60), total % 60];
  if (!m) return `${format.format(s)} s`;
  return s ? `${format.format(m)} m ${format.format(s)} s` : `${format.format(m)} min`;
}

// The same, for screen readers: '2 minutes 20 seconds'.
export function spokenSeconds(minutes) {
  const words = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const total = Math.max(1, Math.round(minutes * 60));
  const [m, s] = [Math.floor(total / 60), total % 60];
  if (!m) return words(s, 'second');
  return s ? `${words(m, 'minute')} ${words(s, 'second')}` : words(m, 'minute');
}

// The part of `day` a zoom window ({ from, to } in minutes after midnight) shows. The minutes map onto the day in
// proportion to its length, so on a DST day the window still covers the same share of the strip.
export function dayPart(day, zoom = WHOLE_DAY) {
  const length = day.end - day.start;
  return {
    from: day.start + (zoom.from / DAY_MINUTES) * length,
    to: day.start + (zoom.to / DAY_MINUTES) * length,
  };
}

// Last recorded state at a time, or -1 before the first. Zooming and pointing both use the value in effect then.
function readingIndex(points, time) {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (points[mid].t <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

const temperatureText = (value, unit, lang) =>
  `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value)}${unit}`;

// Each recorded value holds until the next change. Clip first so only the visible readings set the scale.
// An unknown state breaks the line, and today's line stops at now even when the window extends beyond it.
function temperatureSpans(points, { from, to }, now) {
  const end = Math.min(to, now);
  const spans = [];
  let low = Infinity;
  let high = -Infinity;
  for (let i = Math.max(0, readingIndex(points, from)); i < points.length && points[i].t < end; i++) {
    const start = Math.max(from, points[i].t);
    const stop = Math.min(end, points[i + 1]?.t ?? end);
    const value = toNumber(points[i].s);
    if (stop <= start || !Number.isFinite(value)) continue;
    spans.push({ start, stop, value });
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return { spans, low, high };
}

// Every day uses the same vertical scale, including days further down the scroll box. The SVG's y=0 is the top.
function temperatureLines(sensor, windows, now, lang) {
  if (!sensor?.points.length) return windows.map(() => null);
  const days = windows.map((part) => temperatureSpans(sensor.points, part, now));
  const low = Math.min(...days.map((day) => day.low));
  const high = Math.max(...days.map((day) => day.high));
  if (low > high) return windows.map(() => null);
  const format = (n) => temperatureText(n, sensor.unit, lang);
  const range = (min, max) => (min === max ? format(min) : `${format(min)} – ${format(max)}`);
  const scale = range(low, high);
  return days.map(({ spans, low: min, high: max }, index) => {
    if (!spans.length) return null;
    const { from, to } = windows[index];
    const x = (t) => +(((t - from) / (to - from)) * 100).toFixed(3);
    const path = spans
      .map(({ start, stop, value }, i) => {
        const y = high === low ? 50 : +(((high - value) / (high - low)) * 100).toFixed(2);
        const move = spans[i - 1]?.stop === start ? `V${y}` : `M${x(start)} ${y}`;
        return `${move}H${x(stop)}`;
      })
      .join('');
    return { key: sensor.key, path, range: range(min, max), scale };
  });
}

// An episode's wait as the strips draw it: its shown span, at least a minute long, so a short one is still found.
export function waitSpan(episode, now) {
  const span = shownSpan(episode, now);
  return [span.start, Math.max(span.end, span.start + MINUTE)];
}

// A day's date: 'Today', or 'Mon, Dec 7' in `lang`.
export function dayDate(day, now, lang, timeZone) {
  if (now >= day.start && now < day.end) return 'Today';
  const date = new Date(day.start + (day.end - day.start) / 2);
  return date.toLocaleDateString(lang, { weekday: 'short', month: 'short', day: 'numeric', timeZone });
}

function episodeRow(episode, hass, now) {
  const lang = hass.locale?.language || 'en';
  return {
    key: String(episode.start),
    range: timeRange(episode, hass),
    summary: summary(episode, lang),
    duration: shortDuration(shownMinutes(episode, now), lang),
    outcome: episode.outcome,
    outcomeLabel: OUTCOME_LABELS[episode.outcome],
  };
}

/**
 * One strip per day, newest first (as `days`), drawn for the zoom window: positions are percent strings of the window,
 * and every layer is cut to it. Back to front: schedule and timer bands (a timer wins over a schedule), the wait with a
 * tick per failed try, gas, electric, the temperature line and today's veil over the future with a line at now.
 */
export function dayRows({ episodes, timeline: plan = NO_TIMELINE, days, now, hass, zoom = WHOLE_DAY }) {
  const lang = hass.locale?.language || 'en';
  const timeZone = displayZone(hass);
  if (!days.length) return [];
  const oldest = days[days.length - 1];
  // Only episodes inside the shown days; one that ended before the oldest midnight is not shown at all.
  const shown = episodesIn(episodes, oldest.start, days[0].end);
  const waits = merge(shown.map((e) => waitSpan(e, now)));
  const tries = shown.flatMap((e) => e.waitStarts ?? [e.start]);
  const schedule = minus(plan.schedule, plan.timer);
  const windows = days.map((day) => dayPart(day, zoom));
  const temperatures = temperatureLines(plan.temperature, windows, now, lang);
  const fine = zoom.to - zoom.from < SECONDS_BELOW;
  const amount = (ms) => (fine ? ms / MINUTE : wholeMinutes(ms));
  const write = (m) => (fine ? secondsDuration(m, lang) : shortDuration(m, lang));
  const say = (m) => (fine ? spokenSeconds(m) : spokenDuration(m));

  return days.map((day, index) => {
    const { from, to } = windows[index];
    const at = (time) => ((time - from) / (to - from)) * 100;
    const place = ([s, e]) => {
      const width = Math.max(at(e) - at(s), MIN_WIDTH);
      return { left: percent(Math.max(0, Math.min(at(s), 100 - width))), width: percent(width) };
    };
    const inside = (intervals) => clip(intervals, from, to);
    const today = now >= day.start && now < day.end;
    const label = dayLabel(day, now, lang, timeZone);

    const wait = inside(waits);
    const gas = inside(plan.gas);
    const electric = inside(plan.electric);
    const temperature = temperatures[index];
    // Whole minutes, or exact (and said to the second) in a zoom shorter than SECONDS_BELOW.
    const minutes = {
      wait: amount(totalMs(wait)),
      gas: amount(totalMs(gas)),
      electric: amount(totalMs(electric)),
    };
    const spoken = (m) => (m ? say(m) : 'none');

    const listed = shown
      .filter((e) => (day === oldest ? e.start < day.end : e.start >= day.start && e.start < day.end))
      .sort((a, b) => b.start - a.start)
      .map((e) => episodeRow(e, hass, now));

    return {
      key: String(day.start),
      label,
      date: dayDate(day, now, lang, timeZone),
      today,
      bands: [
        ...inside(schedule).map((x) => ({ ...place(x), kind: 'schedule' })),
        ...inside(plan.timer).map((x) => ({ ...place(x), kind: 'timer' })),
      ],
      wait: wait.map(place),
      ticks: tries.filter((t) => t >= from && t < to).map((t) => ({ left: percent(at(t)) })),
      gas: gas.map(place),
      electric: electric.map(place),
      temperature,
      veil: today && now < to ? place([Math.max(now, from), to]) : null,
      now: today && now > from && now < to ? { left: percent(at(now)) } : null,
      minutes,
      waited: minutes.wait ? `Waited ${write(minutes.wait)}` : 'No waiting',
      gasText: minutes.gas ? write(minutes.gas) : '—',
      electricText: minutes.electric ? write(minutes.electric) : '—',
      spoken:
        `${label}: ${minutes.wait ? `waited ${say(minutes.wait)} for gas` : 'no waiting for gas'}, ` +
        `gas ${spoken(minutes.gas)}, electric ${spoken(minutes.electric)}` +
        (temperature ? `, ${temperature.key} temperature ${temperature.range}` : ''),
      episodes: listed,
    };
  });
}

// The dashboard card: the shown days whole, and the time spent waiting over all of them (the days' figures added up, so
// the footer agrees with them).
export function overviewView({ episodes, timeline: plan = NO_TIMELINE, days, now, hass }) {
  const lang = hass.locale?.language || 'en';
  const rows = dayRows({ episodes, timeline: plan, days, now, hass });
  const minutes = rows.reduce((sum, row) => sum + row.minutes.wait, 0);
  return { rows, total: minutes ? shortDuration(minutes, lang) : null };
}

// Pointing at a strip (hover, or press and slide on touch): a line at the time under the pointer on every shown day, and
// on the pointed day a pop-up saying what was happening then. Near where something starts or ends, or a try failed, the
// line snaps to that moment. The card and the history window keep the pointer as { day: the day's key, minute: after
// midnight, snap: the edge it snapped to ({ time, what }, from snapAt) or null, flip: the pop-up goes below the strip,
// slack: ms that equal 3 px, touch: where a finger presses, { x, y } px from the strip's top left, or null for a mouse }.
// A finger's pop-up is never below the strip: touchPlacement puts it above the finger, or beside it.

// An event this close to the pointer, in pixels, counts as under it, so a short bar can still be hit.
export const POINT_SLACK_PX = 3;
// The pop-up's room: 8 px between it and the strip, and in the history's scroll box it goes below a strip less than
// 150 px below the box's top.
export const POPUP_GAP = 8;
export const POPUP_FLIP_PX = 150;
// A finger covers what is under it and around it: by touch the pop-up's bottom stays this far above the touch point,
// or, beside the finger, its near side this far from it. Never below the finger, where the hand is.
export const TOUCH_CLEAR_Y = 48;
export const TOUCH_CLEAR_X = 32;
// The pointer snaps to an edge this close, in pixels; to a failed try only where the tries of its episode are at least
// TICK_SNAP_PX apart on screen, so the time between them can still be pointed at.
export const SNAP_PX = 6;
export const TICK_SNAP_PX = 24;
// Where a pixel is more than this many minutes, the pointed time rounds to 5 minutes; otherwise to the minute, or to
// the second in a part of the day shorter than SECONDS_BELOW.
const FINE_LIMIT = 2;
const COARSE_STEP = 5;
const WAIT_ENDS = { lit: 'then lit', stopped: 'stopped trying', ongoing: 'ongoing' };

/**
 * The minute after midnight under a pointer `x` px from the left of a strip `width` px wide that shows `zoom`: rounded
 * to 5 minutes where a pixel is more than 2 minutes (always with `coarse`, as on the dashboard card), to the second
 * in a zoom shorter than SECONDS_BELOW, otherwise to the minute, and kept inside the zoom window.
 */
export function pointerMinute(x, width, zoom = WHOLE_DAY, coarse = false) {
  const length = zoom.to - zoom.from;
  const perPx = length / width;
  const step = coarse || perPx > FINE_LIMIT ? COARSE_STEP : length < SECONDS_BELOW ? 1 / 60 : 1;
  const minute = Math.round((zoom.from + x * perPx) / step) * step;
  return Math.min(zoom.to, Math.max(zoom.from, minute));
}

// The milliseconds that POINT_SLACK_PX pixels stand for on `day`'s strip, `width` px wide, showing `zoom`.
export function pointSlack(day, width, zoom = WHOLE_DAY) {
  const { from, to } = dayPart(day, zoom);
  return width > 0 ? (POINT_SLACK_PX * (to - from)) / width : 0;
}

/**
 * Where the pointer can snap on `day`'s strip showing `zoom`: the start and end of each schedule, timer, wait (the
 * episode), gas and electric interval, and each failed try (the wait's ticks), inside the shown window. An end still
 * open at now is none. The edges in one minute are one point, at the first of them, whose words say all of them in the
 * order timer or schedule, wait, try, gas, electric ('wait ended, gas started'; an episode's start is its first try:
 * 'wait started, try 1 failed'). `gap` is how far apart, in ms, the point's tries are from the other tries of their
 * episode; Infinity when it holds a start or an end, which always snap.
 *
 * @returns [{ time, what, gap }], sorted by time
 */
export function snapPoints({ day, zoom = WHOLE_DAY, episodes = [], timeline: plan = NO_TIMELINE, now, hass }) {
  const lang = hass.locale?.language || 'en';
  const number = new Intl.NumberFormat(lang);
  const { from, to } = dayPart(day, zoom);
  const edges = [];
  const add = (time, order, what, gap = Infinity) => {
    if (time >= from && time <= to) edges.push({ time, order, what, gap });
  };
  const intervals = (list, order, word, ended = 'ended') => {
    for (const [s, e] of list) {
      add(s, order, `${word} started`);
      if (e < now) add(e, order, `${word} ${ended}`);
    }
  };
  intervals(plan.timer, 0, 'timer');
  intervals(plan.schedule, 0, 'schedule');
  for (const episode of episodes) {
    add(episode.start, 1, 'wait started');
    if (episode.outcome !== 'ongoing') add(episode.end, 1, 'wait ended');
    const tries = episode.waitStarts ?? [episode.start];
    tries.forEach((t, i) => {
      const gap = Math.min(i > 0 ? t - tries[i - 1] : Infinity, i < tries.length - 1 ? tries[i + 1] - t : Infinity);
      add(t, 2, `try ${number.format(i + 1)} failed`, gap);
    });
  }
  intervals(plan.gas, 3, 'gas', 'stopped');
  intervals(plan.electric, 4, 'electric', 'stopped');

  const points = [];
  for (const edge of edges.sort((a, b) => a.time - b.time)) {
    const last = points[points.length - 1];
    if (last && floorMinute(last.time) === floorMinute(edge.time)) last.edges.push(edge);
    else points.push({ time: edge.time, edges: [edge] });
  }
  return points.map(({ time, edges: here }) => ({
    time,
    what: [...new Set(here.sort((a, b) => a.order - b.order).map((e) => e.what))].join(', '),
    gap: Math.max(...here.map((e) => e.gap)),
  }));
}

/**
 * The snap point (from snapPoints) a pointer `x` px from the left of a strip `width` px wide snaps to: the nearest
 * within 6 px, leaving out tries less than 24 px from their neighbours; null when none is, and the pointer moves freely.
 * `part` is the strip's window ({ from, to } in ms, from dayPart).
 *
 * @returns { time, what } or null
 */
export function snapAt(points, x, width, part) {
  if (!(width > 0)) return null;
  const perPx = (part.to - part.from) / width;
  let best = null;
  let distance = SNAP_PX;
  for (const point of points) {
    if (point.gap < TICK_SNAP_PX * perPx) continue;
    const d = Math.abs((point.time - part.from) / perPx - x);
    if (d < distance || (!best && d === distance)) [best, distance] = [point, d];
  }
  return best && { time: best.time, what: best.what };
}

// Whole minutes between two moments as their clock times show them, at least 1.
const shownLength = (start, end) => Math.max(1, Math.round((floorMinute(end) - floorMinute(start)) / MINUTE));

// An event's clock times as the pop-up says them: '6:00 – 6:20 PM', or '6 – 9 PM' when `short`. An end on another day
// names it ('11 PM – Mon 1 AM'), as does a start; one still open ends in 'now'.
function eventRange(start, end, { day, hass, open, short }) {
  const lang = hass.locale?.language || 'en';
  const timeZone = displayZone(hass);
  const time = (t) => {
    const text = clockTime(new Date(t), hass);
    return short ? shortTime(text) : text;
  };
  const weekday = (t) => new Date(t).toLocaleDateString(lang, { weekday: 'short', timeZone });
  const before = start < day.start;
  const from = before ? `${weekday(start)} ${time(start)}` : time(start);
  if (open) return `${from} – now`;
  if (end > day.end) return `${from} – ${weekday(end)} ${time(end)}`;
  return before ? `${from} – ${time(end)}` : joinTimes(from, time(end));
}

/**
 * What is under `time` on `day`'s strip (which shows `part` of it, { from, to } in ms), one row per thing, in this
 * order: the timer or else the schedule (when the time is inside it), the wait for gas (the episode: its times, length,
 * failed tries and how it ended), heating on gas, heating on electric. The wait, gas and electric also count within
 * `slack` ms of the time; of several, the one the time is inside, else the nearest. Only events on the strip count, and
 * each row gives the whole event's times. Today's future has nothing yet. A `snapped` time is an edge (snapAt): what
 * starts or ends in its minute counts as under it, the end included.
 *
 * @returns [{ kind: 'timer' | 'schedule' | 'wait' | 'gas' | 'electric', title, sub }]
 */
export function pointRows({
  time,
  day,
  part,
  episodes = [],
  timeline: plan = NO_TIMELINE,
  now,
  hass,
  slack = 0,
  snapped = false,
}) {
  if (now >= day.start && now < day.end && time > now) return [];
  const lang = hass.locale?.language || 'en';
  const number = new Intl.NumberFormat(lang);
  const shown = part || { from: day.start, to: day.end };
  const range = (start, end, open, short = false) => eventRange(start, end, { day, hass, open, short });
  // The pointed span: the time, or a snapped edge's whole minute, where an end counts as well as a start.
  const minute = floorMinute(time);
  const misses = snapped
    ? (s, e, near) => minute + MINUTE <= s - near || minute > e + near
    : (s, e, near) => time < s - near || time >= e + near;
  const find = (list, span, near) => {
    let best = null;
    let distance = Infinity;
    for (const item of list) {
      const [s, e] = span(item);
      if (s >= shown.to || e <= shown.from || misses(s, e, near)) continue;
      const d = time < s ? s - time : time >= e ? time - e : -1;
      if (d < distance) [best, distance] = [item, d];
    }
    return best;
  };
  const same = (x) => x;
  const rows = [];

  const timer = find(plan.timer, same, 0);
  const planned = timer || find(plan.schedule, same, 0);
  if (planned) {
    rows.push({
      kind: timer ? 'timer' : 'schedule',
      title: timer ? 'Timer' : 'Schedule',
      sub: range(planned[0], planned[1], planned[1] >= now, true),
    });
  }

  const episode = find(episodes, (e) => waitSpan(e, now), slack);
  if (episode) {
    const failed = episode.failed ?? episode.waitStarts?.length ?? 1;
    rows.push({
      kind: 'wait',
      title: `Waiting for gas · ${WAIT_ENDS[episode.outcome]}`,
      sub: [
        range(episode.start, episode.end, episode.outcome === 'ongoing'),
        shortDuration(shownMinutes(episode, now), lang),
        `${number.format(failed)} failed ${failed === 1 ? 'try' : 'tries'}`,
      ].join(' · '),
    });
  }

  for (const [kind, title] of [
    ['gas', 'Heating on gas'],
    ['electric', 'Heating on electric'],
  ]) {
    const run = find(plan[kind], same, slack);
    if (run) {
      const open = run[1] >= now;
      const length = shortDuration(shownLength(run[0], open ? now : run[1]), lang);
      rows.push({ kind, title, sub: `${range(run[0], run[1], open)} · ${length}` });
    }
  }
  return rows;
}

/**
 * The pointer as the strips draw it: `point` from the card or the window, on `days` (their windows) showing `zoom`.
 * `at` is the line's place on every strip (percent of the strip), `head` the day as its strip names it and the time,
 * and `edge`, when the pointer snapped to one, what is there: the pop-up's head says 'Sat 12 · 6:20 PM · wait ended,
 * gas started'.
 *
 * @returns { day, at, head, temperature, edge, rows, snapped, flip, touch }, or null when the day is not shown
 */
export function pointView({ point, days, episodes, timeline: plan = NO_TIMELINE, now, hass, zoom = WHOLE_DAY }) {
  const day = point && days.find((d) => String(d.start) === point.day);
  if (!day) return null;
  const lang = hass.locale?.language || 'en';
  const part = dayPart(day, zoom);
  const { snap } = point;
  const time = snap ? snap.time : day.start + (point.minute / DAY_MINUTES) * (day.end - day.start);
  const label = dayLabel(day, now, lang, displayZone(hass));
  // The tooltip always reports the bottom sensor, independently of the graph selector.
  const sensor = plan.bottom;
  // The pointer can round to the right edge. Use the last state inside the strip, before the next window starts.
  const at = Math.min(time, part.to - 1);
  const value = sensor && at <= now ? toNumber(sensor.points[readingIndex(sensor.points, at)]?.s) : NaN;
  return {
    day: point.day,
    temperature: Number.isFinite(value) ? temperatureText(value, sensor.unit, lang) : null,
    at: snap
      ? percent(((snap.time - part.from) / (part.to - part.from)) * 100)
      : percent(((point.minute - zoom.from) / (zoom.to - zoom.from)) * 100),
    head: `${label} · ${
      snap ? clockTime(new Date(snap.time), hass) : dayTime(point.minute, hass, zoom.to - zoom.from < SECONDS_BELOW)
    }`,
    edge: snap ? snap.what : null,
    rows: pointRows({
      time,
      day,
      part,
      episodes,
      timeline: plan,
      now,
      hass,
      slack: point.slack ?? 0,
      snapped: Boolean(snap),
    }),
    snapped: Boolean(snap),
    flip: Boolean(point.flip) && !point.touch,
    touch: Boolean(point.touch),
  };
}

/**
 * Where the pop-up's centre goes, in px from the strip's left: on the line at `x`, but at least `edge` px and half the
 * pop-up's `popupWidth` from either end of the strip (`width` px), so it stays inside; centred on a strip too narrow.
 */
export function popupCentre(x, width, popupWidth, edge) {
  const half = Math.max(edge, popupWidth / 2);
  if (width <= 2 * half) return width / 2;
  return Math.min(width - half, Math.max(half, x));
}

/**
 * Whether the pop-up goes below its strip: `strip` and `box` are { top, bottom } in px, `box` the part that shows it
 * (the scroll box, the card, the window), `height` the pop-up's. Above, unless the strip is in the history's scroll box
 * less than 150 px below its top (`scrollBox`); and the other side when the pop-up does not fit on that one but fits
 * there, or has more room there. So it is never cut off where it can be helped.
 */
export function popupBelow({ strip, box, height, scrollBox = false }) {
  const above = strip.top - box.top - POPUP_GAP;
  const below = box.bottom - strip.bottom - POPUP_GAP;
  const want = scrollBox && strip.top - box.top < POPUP_FLIP_PX;
  if ((want ? below : above) >= height) return want;
  if ((want ? above : below) >= height) return !want;
  return below > above;
}

/**
 * Where the pop-up goes for a finger at `touch` ({ x, y } px) on a strip (`strip`: { left, top, right, bottom }), for a
 * pop-up `size` ({ width, height }) that must stay inside `bounds` (the card, or the history's scroll box or window,
 * which clip it). Above the strip, centred on the line as with a mouse (popupCentre, with `edge`, at `line` px from
 * the strip's left; the touch point when not given), with its bottom at least 48 px above the touch point and 8 px
 * above the strip. Where that doesn't fit, beside the finger at 32 px from it: on the left when the touch is in the
 * right half of `bounds`, else on the right, or on the other side when that has more room and this one is narrower
 * than the pop-up; as wide as the room allows (the caller sets that width, measures the height again and asks again),
 * and as near the touch point's height as `bounds` allow.
 *
 * @returns { side: 'above' | 'left' | 'right', left, top, width } in the coordinates given
 */
export function touchPlacement({ touch, strip, size, bounds, line = touch.x - strip.left, edge = 0 }) {
  const bottom = Math.min(touch.y - TOUCH_CLEAR_Y, strip.top - POPUP_GAP);
  if (bottom - size.height >= bounds.top) {
    const centre = strip.left + popupCentre(line, strip.right - strip.left, size.width, edge);
    return { side: 'above', left: centre - size.width / 2, top: bottom - size.height, width: size.width };
  }
  const room = {
    left: touch.x - TOUCH_CLEAR_X - bounds.left,
    right: bounds.right - touch.x - TOUCH_CLEAR_X,
  };
  let side = touch.x > (bounds.left + bounds.right) / 2 ? 'left' : 'right';
  const other = side === 'left' ? 'right' : 'left';
  if (room[side] < size.width && room[other] > room[side]) side = other;
  const width = Math.max(0, Math.min(size.width, room[side]));
  const top = Math.max(bounds.top, Math.min(bounds.bottom - size.height, touch.y - size.height / 2));
  return {
    side,
    left: side === 'left' ? touch.x - TOUCH_CLEAR_X - width : touch.x + TOUCH_CLEAR_X,
    top,
    width,
  };
}
