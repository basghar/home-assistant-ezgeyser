// Gas load shedding over the last few days, for the load shedding card: Home Assistant's recorded history of the
// load-shedding, failed-ignition and flame entities, turned into episodes (one unbroken stretch of 10-minute waits) and
// into what the card shows for each day. Everything is worked out in the browser; the integration adds no entity.
import { clockTime, displayZone } from './schedule.js';
import { duration } from './load-shedding.js';

export const DAYS_SHOWN = 3;
export const HISTORY_KEYS = ['load_shedding', 'failed_ignitions', 'burner_left', 'burner_right'];

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// History starts this long before the oldest midnight, so a stretch already running then is seen from its start.
const LOOKBACK = 6 * HOUR;
// A failed retry starts the next wait within seconds; a longer gap, or a flame in it, starts a new episode.
const JOIN_GAP = 120 * SECOND;
// A flame this soon after the last wait ends means that retry lit.
const LIT_WITHIN = 60 * SECOND;
// The failure counter and the wait flag update from the same poll, but not in the same instant.
const COUNT_SLACK = 5 * SECOND;
// The narrowest band, so a single 10-minute wait stays visible on a day-wide strip.
const MIN_BAND = 14 * MINUTE;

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

// One strip per day, newest first (as `days`), for the episodes already inside the days. `dimmed(episode)`, when given,
// says which episodes the strips fade (the details window's time-of-day filter).
export function stripRows({ episodes, days, now, hass, dimmed = () => false }) {
  const lang = hass.locale?.language || 'en';
  const timeZone = displayZone(hass);
  const oldest = days[days.length - 1];
  return days.map((day) => {
    const length = day.end - day.start;
    const at = (time) => ((time - day.start) / length) * 100;
    const today = now >= day.start && now < day.end;
    const label = dayLabel(day, now, lang, timeZone);

    const here = episodesIn(episodes, day.start, day.end);
    const bands = here.map((e) => {
      const left = at(Math.max(e.start, day.start));
      const width = Math.max(at(Math.min(e.end, day.end)) - left, (MIN_BAND / length) * 100);
      const band = {
        left: percent(left),
        width: percent(Math.min(width, 100 - left)),
        ongoing: e.outcome === 'ongoing',
      };
      return dimmed(e) ? { ...band, dim: true } : band;
    });
    const dots = here
      .filter((e) => e.outcome === 'lit' && e.end >= day.start && e.end < day.end)
      .map((e) => (dimmed(e) ? { left: percent(at(e.end)), dim: true } : { left: percent(at(e.end)) }));
    const nowAt = at(now);

    const listed = episodes
      .filter((e) => (day === oldest ? e.start < day.end : e.start >= day.start && e.start < day.end))
      .sort((a, b) => b.start - a.start)
      .map((e) => ({
        range: timeRange(e, hass),
        summary: summary(e, lang),
        duration: duration(shownMinutes(e, now), lang),
        outcome: e.outcome,
        outcomeLabel: OUTCOME_LABELS[e.outcome],
      }));

    const minutes = minutesIn(here, day.start, day.end, now);
    const count = `${here.length} load shedding episode${here.length === 1 ? '' : 's'}`;
    return {
      key: String(day.start),
      label,
      today,
      bands,
      dots,
      now: today ? { left: percent(nowAt), futureWidth: percent(100 - nowAt) } : null,
      episodes: listed,
      spoken: here.length ? `${label}, ${count}, ${spokenDuration(minutes)} without gas` : `${label}, no load shedding`,
    };
  });
}

export function overviewView({ episodes, days, now, hass }) {
  const lang = hass.locale?.language || 'en';
  const oldest = days[days.length - 1];
  const newest = days[0];
  // Only episodes inside the shown days; one that ended before the oldest midnight is not shown at all.
  const shown = episodesIn(episodes, oldest.start, newest.end);
  const rows = stripRows({ episodes: shown, days, now, hass });
  // The shown spans clipped to the days, so the total agrees with the durations listed.
  const minutes = minutesIn(shown, oldest.start, newest.end, now);
  return { rows, totalMs: minutes * MINUTE, total: minutes ? duration(minutes, lang) : null };
}
