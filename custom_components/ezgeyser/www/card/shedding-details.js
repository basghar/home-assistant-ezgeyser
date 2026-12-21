// The heating history window: one geyser's heating and gas load shedding over a chosen range of days (today, 7 days,
// 30 days or a custom range of up to 31), a strip per day zoomed to one part of the day, and the episode window. Works
// on the episodes and the timeline of shedding-history.js; dates are 'YYYY-MM-DD' calendar dates in the display zone,
// times are milliseconds since the epoch, and a zoom window is { from, to } in minutes after midnight.
import { clockTime, displayZone } from './schedule.js';
import {
  NO_TIMELINE,
  OUTCOME_LABELS,
  SECONDS_BELOW,
  WHOLE_DAY,
  calendarDay,
  clip,
  dayLabel,
  dayPart,
  dayRows,
  dayStart,
  dayTime,
  episodesIn,
  historyRequest,
  joinTimes,
  merge,
  minutesIn,
  overlap,
  percent,
  secondsDuration,
  shortDuration,
  shortTime as short,
  shownMinutes,
  spokenDuration,
  spokenSeconds,
  summary,
  timeRange,
  totalMs,
  waitSpan,
  wholeMinutes,
} from './shedding-history.js';

export { WHOLE_DAY };

export const PRESETS = ['today', 'week', 'month', 'custom'];
export const PRESET_DAYS = { today: 1, week: 7, month: 30 };
export const MAX_DAYS = 31;
// Episodes listed before "Show all N episodes"; fewer in the narrow layout.
export const EPISODES_SHOWN = 9;
export const EPISODES_SHOWN_NARROW = 5;
// Schedule windows in the Show menu snap outwards to this many minutes.
export const ZOOM_STEP = 5;
// The zoom window follows a drag exactly, never snapped, and is never shorter than a second.
export const ZOOM_MIN = 1 / 60;
// A press this close to an end of the zoom window, in pixels, grabs that end.
export const ZOOM_EDGE = 9;
// The zoom bar draws a window at least this many pixels wide, centred on where it is, so a short one can still be seen
// and grabbed. Under ZOOM_SMALL minutes its handles sit just outside it.
export const ZOOM_DRAWN = 12;
export const ZOOM_SMALL = 60;
// More days than this scroll inside a box this many days tall.
export const SCROLL_DAYS = 7;

const PRESET_LABELS = { today: 'Today', week: '7 days', month: '30 days', custom: 'Custom' };
const DAY_MINUTES = 24 * 60;
// The window an arrow key starts from the whole day: two hours from noon.
const ZOOM_START = { from: 12 * 60, to: 14 * 60 };
// The zoom bar's shading: the day in 15-minute buckets.
const BUCKET = 15;
// Timer windows in the Show menu are widened to the half hour.
const TIMER_SLOT = 30;
// The recorder sees a schedule or timer start or end a little after the geyser's clock does (the poll, and a device
// clock up to a couple of minutes off), so windows snap outwards only past this much.
const SNAP_SLACK = 2;
// A stopped episode that ends this close to the end of its schedule or timer stopped because it ended.
const ENDED_WITH = 2;
// An interval that ends this close to now is still running.
const OPEN_SLACK = 90 * 1000;
const NOTE = 'After each failed try the geyser waits 10 minutes before trying gas again.';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

// Calendar dates are UTC midnights (as calendarDay returns them) while worked on, and 'YYYY-MM-DD' outside.
const isoDate = (day) => new Date(day).toISOString().slice(0, 10);
function parseDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!match) return NaN;
  const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return isoDate(day) === text ? day : NaN;
}
const span = (from, to) => Math.round((to - from) / DAY) + 1;
const range = (preset, from, to) => ({ preset, from: isoDate(from), to: isoDate(to) });

export function presetRange(preset, now, timeZone) {
  const today = calendarDay(now, timeZone);
  const days = PRESET_DAYS[preset] ?? PRESET_DAYS.week;
  return range(PRESETS.includes(preset) ? preset : 'week', today - (days - 1) * DAY, today);
}

export function customRange(from, to, now, timeZone) {
  const today = calendarDay(now, timeZone);
  let a = parseDate(from);
  let b = parseDate(to);
  if (Number.isNaN(a) && Number.isNaN(b)) return { ...presetRange('week', now, timeZone), preset: 'custom' };
  if (Number.isNaN(a)) a = b;
  if (Number.isNaN(b)) b = a;
  if (a > b) [a, b] = [b, a];
  b = Math.min(b, today);
  a = Math.max(Math.min(a, b), b - (MAX_DAYS - 1) * DAY);
  return range('custom', a, b);
}

export function shiftRange(current, direction, now, timeZone) {
  const today = calendarDay(now, timeZone);
  const from = parseDate(current.from);
  const days = span(from, parseDate(current.to));
  const to = Math.min(from + (Math.sign(direction) * days + days - 1) * DAY, today);
  return range(current.preset, to - (days - 1) * DAY, to);
}

export function rangeWindows(current, timeZone) {
  const from = parseDate(current.from);
  const to = parseDate(current.to);
  const starts = Array.from({ length: span(from, to) + 1 }, (_, i) => dayStart(to - (i - 1) * DAY, timeZone));
  return starts.slice(1).map((start, i) => ({ start, end: starts[i] }));
}

export const atToday = (current, now, timeZone) => current.to === isoDate(calendarDay(now, timeZone));

export const detailsRequest = (entityIds, windows, now) =>
  historyRequest(entityIds, windows, Math.min(now, windows[0].end));

// The first point of the load shedding series when it comes after the request's start (Home Assistant returns the state
// at the start time when it has one, so a later first point means older history is gone). Takes the series by card key
// or the load_shedding points themselves.
export function historyStart(series, requestStartMs) {
  const points = Array.isArray(series) ? series : series?.load_shedding || [];
  const first = points[0]?.t;
  return Number.isFinite(first) && first > requestStartMs + SECOND ? first : null;
}

// The zoom window

const clamp = (value, lo, hi) => Math.min(Math.max(value, lo), hi);
const isWhole = (zoom) => zoom.from <= 0 && zoom.to >= DAY_MINUTES;
// A usable zoom window: inside the day and at least ZOOM_MIN long; anything else is the whole day. Its ends can be
// any time, not only whole minutes.
function zoomOf(zoom) {
  const from = clamp(zoom?.from ?? 0, 0, DAY_MINUTES);
  const to = clamp(zoom?.to ?? DAY_MINUTES, 0, DAY_MINUTES);
  return to - from >= ZOOM_MIN ? { from, to } : { ...WHOLE_DAY };
}
// The minute of the day at `x` on the zoom bar, `width` px wide.
const barMinute = (x, width) => clamp((x / width) * DAY_MINUTES, 0, DAY_MINUTES);
// A window moved to start at `from`, kept inside the day at the same length.
function moved(zoom, from) {
  const length = zoom.to - zoom.from;
  const start = clamp(from, 0, DAY_MINUTES - length);
  return { from: start, to: start + length };
}
// [from, to] grown to at least ZOOM_MIN, forwards from `from` or backwards from `to`, and kept inside the day.
function atLeast(from, to, forward) {
  if (to - from >= ZOOM_MIN) return { from, to };
  const start = clamp(forward ? from : to - ZOOM_MIN, 0, DAY_MINUTES - ZOOM_MIN);
  return { from: start, to: start + ZOOM_MIN };
}

/**
 * A press on the zoom bar (the whole day, `width` pixels wide), `x` pixels from its left end. The window is where the
 * bar draws it: at least ZOOM_DRAWN px wide, centred on its place. Within ZOOM_EDGE of an end it resizes from the other
 * end, and inside a zoomed window it moves the window; a window too narrow for both moves from inside and resizes from
 * just outside. Anywhere else it starts a new window anchored there, which shows nothing until the drag has moved
 * SELECT_PX. An end is held where it was grabbed (`grab`, in minutes), so it never jumps to the pointer.
 */
export function zoomDrag(zoom, x, width) {
  const current = zoomOf(zoom);
  const minute = barMinute(x, width);
  const centre = ((current.from + current.to) / 2 / DAY_MINUTES) * width;
  const half = Math.max(ZOOM_DRAWN / 2, ((current.to - current.from) / DAY_MINUTES) * (width / 2));
  const [left, right] = [centre - half, centre + half];
  const edge = (anchor, end) => ({ mode: 'edge', anchor, grab: minute - end });
  const move = { mode: 'move', offset: minute - current.from, length: current.to - current.from };
  if (!isWhole(current) && right - left < 3 * ZOOM_EDGE) {
    if (x >= left && x <= right) return move;
    if (x >= left - ZOOM_EDGE && x < left) return edge(current.to, current.from);
    if (x > right && x <= right + ZOOM_EDGE) return edge(current.from, current.to);
  } else {
    if (Math.abs(x - left) <= ZOOM_EDGE) return edge(current.to, current.from);
    if (Math.abs(x - right) <= ZOOM_EDGE) return edge(current.from, current.to);
    if (x > left && x < right && !isWhole(current)) return move;
  }
  return { mode: 'edge', anchor: minute, grab: 0, x, fresh: true };
}

// The window as the drag reaches `x`: exactly where it is dragged, inside the day and at least ZOOM_MIN long; null
// while a new window's drag is still under SELECT_PX (the window shown stays as it was).
export function zoomDragTo(drag, x, width) {
  const minute = barMinute(x, width);
  if (drag.mode === 'move') return moved({ from: 0, to: drag.length }, minute - drag.offset);
  if (drag.fresh && Math.abs(x - drag.x) < SELECT_PX) return null;
  const at = clamp(minute - (drag.grab ?? 0), 0, DAY_MINUTES);
  return atLeast(Math.min(drag.anchor, at), Math.max(drag.anchor, at), at >= drag.anchor);
}

/**
 * The window after a key on the zoom bar (role="slider"); undefined when the key does nothing, so it keeps its usual
 * meaning (Escape with the whole day shown closes the window). Left and Right move it 15 minutes (with Shift, the end
 * edge, keeping ZOOM_MIN), Page Up and Page Down an hour, Home and End to either end of the day; Escape, Delete and
 * Backspace go back to the whole day. From the whole day an arrow starts a two-hour window at noon.
 */
export function zoomKey(zoom, key, shift = false) {
  const current = zoomOf(zoom);
  const arrow = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[key];
  if (key === 'Escape') return isWhole(current) ? undefined : { ...WHOLE_DAY };
  if (key === 'Delete' || key === 'Backspace') return { ...WHOLE_DAY };
  if (isWhole(current)) return arrow ? { ...ZOOM_START } : undefined;
  if (arrow && shift) {
    return { from: current.from, to: clamp(current.to + arrow * 15, current.from + ZOOM_MIN, DAY_MINUTES) };
  }
  if (arrow) return moved(current, current.from + arrow * 15);
  if (key === 'PageUp' || key === 'PageDown') return moved(current, current.from + (key === 'PageUp' ? 60 : -60));
  if (key === 'Home') return moved(current, 0);
  if (key === 'End') return moved(current, DAY_MINUTES);
  return undefined;
}

// Selecting on the day strips

// A press on a strip that moves this many pixels becomes a selection; less stays a hover (or a click).
export const SELECT_PX = 4;

// The minute of the day under `x` on a strip `width` px wide that shows `zoom`, kept inside it and not snapped.
export function stripMinute(x, width, zoom) {
  const current = zoomOf(zoom);
  return clamp(current.from + (x / width) * (current.to - current.from), current.from, current.to);
}

// The window a drag across the strips selects, from the minute pressed (`anchor`) to the one reached, exactly, never
// snapped (at least ZOOM_MIN long, grown the way the drag went). Releasing it zooms to just this.
export function stripSelection(anchor, minute) {
  return atLeast(Math.min(anchor, minute), Math.max(anchor, minute), minute >= anchor);
}

// The selection as drawn over strips showing `zoom`: its place as percentages of the strip (cut to it), and its label,
// '5:10 – 7:20 AM · 2 h 10 m', or to the second when short: '10:05:20 – 10:07:40 AM · 2 m 20 s'.
export function selectionView(selection, zoom, hass) {
  const current = zoomOf(zoom);
  const at = (minutes) => clamp(((minutes - current.from) / (current.to - current.from)) * 100, 0, 100);
  const left = at(selection.from);
  const right = at(selection.to);
  return {
    left: percent(left),
    width: percent(right - left),
    centre: percent((left + right) / 2),
    label: `${zoomRange(selection, hass)} · ${zoomLength(selection, hass.locale?.language || 'en')}`,
  };
}

// Times of day

// Whether the clock adds a word (AM/PM) after the time.
const hasPeriod = (time) => /\d\D+$/.test(time);

// Whether a part of the day is shown to the second.
const inSeconds = (zoom) => zoom.to - zoom.from < SECONDS_BELOW;

// '5 – 7 AM', '11 AM – 1:30 PM', to the nearest minute; a short window to the second ('10:05:20 – 10:07:40 AM')
// unless both its ends are whole minutes. A window to midnight says both ends in full ('10 PM – 12 AM').
function zoomRange(zoom, hass) {
  const whole = (minutes) => Math.round(minutes * 60) % 60 === 0;
  const seconds = inSeconds(zoom) && !(whole(zoom.from) && whole(zoom.to));
  const time = (minutes) => (seconds ? dayTime(minutes, hass, true) : short(dayTime(minutes, hass)));
  const [from, to] = [time(zoom.from), time(zoom.to)];
  return zoom.to >= DAY_MINUTES ? `${from} – ${to}` : joinTimes(from, to);
}

// A window's length: '2 h 10 m', or to the second when short: '2 m 20 s', '40 s', '3 min'.
const zoomLength = (zoom, lang) =>
  inSeconds(zoom) ? secondsDuration(zoom.to - zoom.from, lang) : shortDuration(zoom.to - zoom.from, lang);

// The same, for screen readers: '2 minutes 20 seconds'.
const spokenLength = (zoom) =>
  inSeconds(zoom) ? spokenSeconds(zoom.to - zoom.from) : spokenDuration(zoom.to - zoom.from);

// The same for two moments: '6 – 9 PM'.
const clockRange = (from, to, hass) =>
  joinTimes(short(clockTime(new Date(from), hass)), short(clockTime(new Date(to), hass)));

// An axis label, a mark `second` seconds after midnight: the hour as '6 AM' (noon as 'Noon'), other marks without
// AM/PM ('5:15', and '5:15:30' between minutes); a 24-hour clock in full.
function axisLabel(second, hass) {
  const minutes = second / 60;
  const time = dayTime(minutes, hass, second % 60 !== 0);
  if (!hasPeriod(time)) return time;
  if (second % 3600) return time.match(/^(.*\d)\D+$/)[1];
  return minutes === 12 * 60 ? 'Noon' : short(time);
}

// The marks' spacing and the labelled ones', in seconds, by the window's length in minutes: closer together the
// shorter the window, down to a second.
const AXIS_STEPS = [
  [720, 10800, 21600],
  [360, 3600, 7200],
  [150, 1800, 3600],
  [60, 900, 1800],
  [SECONDS_BELOW, 300, 900],
  [5, 60, 300],
  [2, 30, 60],
  [1, 15, 30],
  [0.4, 5, 15],
  [0, 1, 5],
];

// The time axis and the grid for a zoom window: marks closer together the shorter the window; the narrow layout labels
// only every other one or so (`wide: true` are the ones it keeps). Marks are whole seconds.
function axisMarks(zoom, hass) {
  const length = zoom.to - zoom.from;
  const [, step, labelStep] = AXIS_STEPS.find(([longer]) => length > longer) ?? AXIS_STEPS[AXIS_STEPS.length - 1];
  const [from, to] = [zoom.from * 60, zoom.to * 60];
  const marks = [];
  for (let s = Math.ceil(from / step - 1e-9) * step; s <= to + 1e-9; s += step) marks.push(s);
  const at = (s) => ((s - from) / (to - from)) * 100;
  return {
    axis: marks.map((s) => {
      const p = at(s);
      return {
        left: percent(p),
        shift: p < 2 ? '0' : p > 98 ? '-100%' : '-50%',
        label: axisLabel(s, hass),
        wide: s % labelStep === 0,
      };
    }),
    grid: marks.filter((s) => s > from && s < to).map((s) => ({ left: percent(at(s)) })),
  };
}

// The Show menu

// Each shown day's intervals as minutes of that day (in proportion to its length), with whether each still runs.
function dayMinutes(intervals, days, now) {
  return days.flatMap((day) => {
    const length = day.end - day.start;
    const minute = (time) => ((time - day.start) / length) * DAY_MINUTES;
    return clip(intervals, day.start, day.end).map(([s, e]) => ({
      from: minute(s),
      to: minute(e),
      day,
      open: e >= now - OPEN_SLACK,
    }));
  });
}

// [from, to] snapped outwards to `step`, past SNAP_SLACK, and at least ZOOM_MIN long.
function widen(from, to, step) {
  const a = clamp(Math.floor((from + SNAP_SLACK) / step) * step, 0, DAY_MINUTES);
  const b = clamp(Math.ceil((to - SNAP_SLACK) / step) * step, 0, DAY_MINUTES);
  return atLeast(a, Math.max(a, b), true);
}

// Schedule windows: the same window on several days is one, with the days it was on. A schedule still running has no
// end yet, so it joins a window of another day that starts with it.
function scheduleWindows(schedule, days, now) {
  const groups = [];
  const add = ({ from, to, day }) => {
    const group = groups.find((g) => g.from === from && g.to === to);
    if (group) group.days.add(day);
    else groups.push({ from, to, days: new Set([day]) });
  };
  const found = dayMinutes(schedule, days, now).map((x) => ({ ...x, ...widen(x.from, x.to, ZOOM_STEP) }));
  found.filter((x) => !x.open).forEach(add);
  for (const x of found.filter((y) => y.open)) {
    const group = groups.find((g) => g.from === x.from && g.to >= x.to);
    if (group) group.days.add(x.day);
    else add(x);
  }
  return groups.sort((a, b) => a.from - b.from || a.to - b.to);
}

// Timer windows: the timers of the shown days, merged where they overlap (on any day), widened to the half hour.
function timerWindows(timer, days, now) {
  const blocks = dayMinutes(timer, days, now).sort((a, b) => a.from - b.from);
  const merged = [];
  for (const t of blocks) {
    const last = merged[merged.length - 1];
    if (last && t.from < last.to) {
      last.to = Math.max(last.to, t.to);
      last.days.add(t.day);
    } else merged.push({ from: t.from, to: t.to, days: new Set([t.day]) });
  }
  const windows = [];
  for (const m of merged) {
    const w = widen(m.from, m.to, TIMER_SLOT);
    const same = windows.find((x) => x.from === w.from && x.to === w.to);
    if (same) m.days.forEach((d) => same.days.add(d));
    else windows.push({ ...w, days: m.days });
  }
  return windows.sort((a, b) => a.from - b.from || a.to - b.to);
}

function menuView(zoom, timeline, days, { hass, now, lang, timeZone, number }) {
  const label = (w) => zoomRange(w, hass);
  const one = (set) => dayLabel([...set][0], now, lang, timeZone);
  const count = (set) => `${number.format(set.size)} days`;
  const windows = [
    { kind: '', swatch: 'whole', key: 'whole', label: 'Whole day', note: '24 hours', ...WHOLE_DAY },
    ...scheduleWindows(timeline.schedule, days, now).map((w) => ({
      kind: 'Schedule',
      swatch: 'schedule',
      key: `schedule-${w.from}-${w.to}`,
      label: label(w),
      note:
        days.length === 1
          ? ''
          : w.days.size === days.length
            ? 'every day'
            : w.days.size === 1
              ? one(w.days)
              : count(w.days),
      from: w.from,
      to: w.to,
    })),
    ...timerWindows(timeline.timer, days, now).map((w) => ({
      kind: 'Timer',
      swatch: 'timer',
      key: `timer-${w.from}-${w.to}`,
      label: label(w),
      note: w.days.size === 1 ? one(w.days) : count(w.days),
      from: w.from,
      to: w.to,
    })),
  ];
  const chosen = windows.find((w) => w.from === zoom.from && w.to === zoom.to);
  const options = [];
  windows.forEach((w, i) => {
    if (w.kind && w.kind !== windows[i - 1].kind) {
      options.push({ head: w.kind === 'Schedule' ? 'Schedule windows' : 'Timer windows' });
    }
    const { key, swatch, label: text, note, from, to } = w;
    options.push({ key, swatch, label: text, note, from, to, selected: w === chosen });
  });
  return chosen
    ? { kind: chosen.kind, label: chosen.label, swatch: chosen.swatch, options }
    : { kind: 'Custom', label: label(zoom), swatch: 'custom', options };
}

// The zoom bar's shading: for each 15-minute bucket of the day, the share of the shown days that heated (gas or
// electric) or waited in it, and runs of buckets a schedule covered (more than the recorder's lag, as in the menu). It
// always shows the whole day.
function miniView(timeline, waits, days) {
  const buckets = DAY_MINUTES / BUCKET;
  const share = (intervals, slack = 0) =>
    Array.from({ length: buckets }, (_, k) => {
      const zoom = { from: k * BUCKET, to: (k + 1) * BUCKET };
      const hit = days.filter((day) => {
        const { from, to } = dayPart(day, zoom);
        return intervals.some((list) => totalMs(clip(list, from, to)) > slack);
      }).length;
      return days.length ? hit / days.length : 0;
    });
  const opacity = (s) => (0.25 + 0.75 * s).toFixed(2);
  const left = (k) => percent((k / buckets) * 100);
  const marks = (shares) => shares.flatMap((s, k) => (s ? [{ left: left(k), opacity: opacity(s) }] : []));

  const schedule = [];
  share([timeline.schedule], SNAP_SLACK * MINUTE).forEach((s, k, all) => {
    if (!s) return;
    const last = schedule[schedule.length - 1];
    if (last && last.end === k && all[k - 1] === s) last.end = k + 1;
    else schedule.push({ start: k, end: k + 1, s });
  });
  return {
    schedule: schedule.map((r) => ({
      left: left(r.start),
      width: percent(((r.end - r.start) / buckets) * 100),
      opacity: opacity(r.s),
    })),
    heat: marks(share([timeline.gas, timeline.electric])),
    wait: marks(share([waits])),
  };
}

// Words

function formats(hass, now) {
  const lang = hass.locale?.language || 'en';
  const timeZone = displayZone(hass);
  const number = new Intl.NumberFormat(lang);
  const today = calendarDay(now, timeZone);
  // A calendar date as 'Sat, Dec 5', or 'Dec 5' when short.
  const date = (day, short) =>
    new Date(day).toLocaleDateString(lang, {
      ...(short ? {} : { weekday: 'short' }),
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  // The day a time falls on: 'Today' or 'Sat, Dec 5'.
  const when = (time) => {
    const day = calendarDay(time, timeZone);
    return day === today ? 'Today' : date(day);
  };
  return { lang, timeZone, number, today, date, when, day: (time) => calendarDay(time, timeZone) };
}

// A sentence ends with one period, also after a date that ends with one ('29. Nov.').
const sentence = (text) => (text.endsWith('.') ? text : `${text}.`);
const plural = (number, n, one, many) => `${number.format(n)} ${n === 1 ? one : many}`;

function episodesTile(episodes, number) {
  const count = (outcome) => episodes.filter((e) => e.outcome === outcome).length;
  const [ongoing, lit, stopped] = [count('ongoing'), count('lit'), count('stopped')];
  let sub;
  if (ongoing) sub = `${number.format(ongoing)} ongoing`;
  else if (!stopped) sub = 'all lit';
  else if (!lit) sub = 'all stopped';
  else sub = `${number.format(lit)} lit · ${number.format(stopped)} stopped`;
  return { label: 'Episodes', value: number.format(episodes.length), sub };
}

function triesTile(episodes, number) {
  const tries = episodes.reduce((sum, e) => sum + e.tries, 0);
  const failed = episodes.reduce((sum, e) => sum + e.failed, 0);
  const lit = episodes.filter((e) => e.outcome === 'lit').length;
  return {
    label: 'Tries',
    value: number.format(tries),
    sub: lit ? `${number.format(failed)} failed · ${number.format(lit)} lit` : 'all failed',
  };
}

// The sentence beside "By day": how many of the shown days waited for gas in the zoom window, and how long on average.
function summarySentence(rows, zoom, f) {
  if (!rows.length) return null;
  const zoomed = !isWhole(zoom);
  const length = (m) => (inSeconds(zoom) ? secondsDuration(m, f.lang) : shortDuration(m, f.lang));
  const late = rows.filter((r) => r.minutes.wait > 0);
  const inThis = zoomed ? ' in this window' : '';
  const average = late.length ? late.reduce((sum, r) => sum + r.minutes.wait, 0) / late.length : 0;
  if (rows.length === 1) {
    const day = rows[0].today ? 'today' : `on ${rows[0].date}`;
    return late.length ? `Waited ${length(average)} for gas${inThis} ${day}` : `No waiting for gas${inThis} ${day}`;
  }
  if (!late.length) return `No waiting for gas${inThis}`;
  const days = `${f.number.format(late.length)} of ${f.number.format(rows.length)} days`;
  return `Waited for gas on ${days}${inThis} · ${length(average)} on average`;
}

/**
 * Everything the history window shows for a range. `zoom` is the part of the day shown (the whole day by default);
 * the per-day figures, the summary sentence and the episode list follow it, the tiles never do. Only days with history
 * are drawn: a window that ends at or before `historyStart` is missing.
 */
export function detailsView({
  episodes,
  timeline = NO_TIMELINE,
  range: current,
  windows,
  now,
  hass,
  historyStart: since = null,
  zoom: asked = WHOLE_DAY,
}) {
  const f = formats(hass, now);
  const { number } = f;
  const zoom = zoomOf(asked);
  const zoomed = !isWhole(zoom);
  const from = parseDate(current.from);
  const to = parseDate(current.to);
  const rangeStart = windows[windows.length - 1].start;
  const rangeEnd = windows[0].end;
  const historyDay = since === null ? null : f.day(since);
  // History begins inside the range, or only after it.
  const partial = since !== null && since > rangeStart && since < rangeEnd;
  const none = since !== null && since >= rangeEnd;
  const shownFrom = partial ? Math.max(from, historyDay) : from;
  const days = windows.filter((day) => since === null || day.end > since);

  const inRange = none ? [] : episodesIn(episodes, rangeStart, rangeEnd);
  const rows = dayRows({ episodes: inRange, timeline, days, now, hass, zoom });
  const waits = merge(inRange.map((e) => waitSpan(e, now)));
  const zoomText = zoomRange(zoom, hass);
  const { axis, grid } = axisMarks(zoom, hass);

  const view = {
    rangeLabel: from === to ? f.date(from) : `${f.date(from)} – ${f.date(to)}`,
    atToday: to === f.today,
    presets: PRESETS.map((key) => ({ key, label: PRESET_LABELS[key], pressed: key === current.preset })),
    custom: {
      from: current.from,
      to: current.to,
      min: historyDay === null ? null : isoDate(historyDay),
      max: isoDate(f.today),
      hint: historyDay === null ? null : sentence(`History is available from ${f.date(historyDay)}`),
    },
    notice: null,
    empty: null,
    ongoing: inRange.some((e) => e.outcome === 'ongoing'),
    tiles: [],
    summary: summarySentence(rows, zoom, f),
    days: rows,
    noHistory: days.length > 0 && days.length < windows.length ? `No history before ${f.date(historyDay)}` : null,
    scrolling: rows.length > SCROLL_DAYS,
    scrollNote:
      rows.length > SCROLL_DAYS
        ? `${number.format(SCROLL_DAYS)} of ${number.format(rows.length)} days in view · scroll for older days`
        : null,
    zoom: {
      from: zoom.from,
      to: zoom.to,
      zoomed,
      label: zoomed ? `${zoomText} · ${zoomLength(zoom, f.lang)}` : 'Whole day',
      short: zoomed ? zoomText : 'Whole day',
      left: percent((zoom.from / DAY_MINUTES) * 100),
      width: percent(((zoom.to - zoom.from) / DAY_MINUTES) * 100),
      right: percent((zoom.to / DAY_MINUTES) * 100),
      // The window as the bar draws it: at least ZOOM_DRAWN px wide, centred on its place.
      centre: percent(((zoom.from + zoom.to) / 2 / DAY_MINUTES) * 100),
      half: percent(((zoom.to - zoom.from) / 2 / DAY_MINUTES) * 100),
      small: zoomed && zoom.to - zoom.from < ZOOM_SMALL,
      valueNow: Math.round(zoom.from),
      valueText: zoomed ? `${zoomText}, ${spokenLength(zoom)}` : 'Whole day',
    },
    axis,
    grid,
    menu: menuView(zoom, timeline, days, { hass, now, ...f }),
    mini: miniView(timeline, waits, days),
    episodes: [],
    total: inRange.length,
    listNote: 'Newest first',
    none: null,
  };

  if (partial) {
    const shown = historyDay === to ? f.date(to, true) : `${f.date(historyDay, true)} – ${f.date(to, true)}`;
    view.notice = {
      title: sentence(`History starts ${f.date(historyDay)}`),
      text: `Home Assistant has no older history, so this shows ${shown} only.`,
    };
  }
  if (none) {
    view.empty = { title: 'No history for these days', text: sentence(`History starts ${f.date(historyDay)}`) };
    return view;
  }
  if (!inRange.length) {
    let text;
    if (shownFrom === to)
      text = to === f.today ? 'No failed ignitions today.' : sentence(`No failed ignitions on ${f.date(to)}`);
    else text = sentence(`No failed ignitions from ${f.date(shownFrom)} to ${f.date(to)}`);
    view.empty = { title: 'No gas load shedding', text };
    return view;
  }

  const total = minutesIn(inRange, rangeStart, rangeEnd, now);
  let withoutSub;
  if (partial) withoutSub = `since ${f.date(historyDay, true)}`;
  else if (windows.length === 1 && to === f.today) withoutSub = 'today';
  else withoutSub = `in ${plural(number, windows.length, 'day', 'days')}`;
  const longest = inRange.reduce((a, b) => (shownMinutes(b, now) > shownMinutes(a, now) ? b : a));
  view.tiles = [
    episodesTile(inRange, number),
    triesTile(inRange, number),
    { label: 'Without gas', value: shortDuration(Math.max(1, total), f.lang), sub: withoutSub },
    { label: 'Longest', value: shortDuration(shownMinutes(longest, now), f.lang), sub: f.when(longest.start) },
  ];

  // An episode is listed when any part of it, on any shown day, overlaps the zoom window in that day's clock.
  const parts = days.map((day) => dayPart(day, zoom));
  const matched = inRange.filter((e) => {
    const [s, e2] = waitSpan(e, now);
    return parts.some((p) => s < p.to && e2 > p.from);
  });
  view.episodes = matched
    .sort((a, b) => b.start - a.start)
    .map((e) => {
      const date = f.when(e.start);
      const time = timeRange(e, hass);
      return {
        key: String(e.start),
        when: `${date} · ${time}`,
        date,
        time,
        tries: summary(e, f.lang),
        duration: shortDuration(shownMinutes(e, now), f.lang),
        outcome: e.outcome,
        outcomeLabel: OUTCOME_LABELS[e.outcome],
      };
    });
  if (zoomed) view.listNote = `${number.format(matched.length)} of ${number.format(inRange.length)} · newest first`;
  if (!matched.length) view.none = sentence(`No episodes between ${zoomText}`);
  return view;
}

// The episode window

// A clock time without its trailing AM/PM (or other word): '11:02'. A 24-hour time stays as it is.
function chipTime(time, hass) {
  const text = clockTime(new Date(time), hass);
  return text.match(/^(.*\d)\D+$/)?.[1] ?? text;
}

function triesText(episode, number) {
  const tries = number.format(episode.tries);
  if (episode.outcome === 'lit') return `${tries} · ${number.format(episode.failed)} failed, 1 lit`;
  const all = episode.tries === 1 ? 'failed' : 'all failed';
  return episode.outcome === 'ongoing' ? `${tries} so far · ${all}` : `${tries} · ${all}`;
}

// The schedule or timer interval the episode overlaps most (a timer wins a tie, as it wins over a schedule).
function duringOf(start, end, timeline) {
  let best = null;
  for (const kind of ['timer', 'schedule']) {
    for (const [s, e] of timeline[kind]) {
      const ms = overlap(start, end, s, e);
      if (ms > 0 && (!best || ms > best.ms)) best = { kind, start: s, end: e, ms };
    }
  }
  return best;
}

export function episodeDetails(episode, { hass, name, timeline = NO_TIMELINE, now }) {
  const f = formats(hass, Number.isFinite(now) ? now : episode.end);
  const ongoing = episode.outcome === 'ongoing';
  const end = ongoing && Number.isFinite(now) ? Math.max(episode.end, now) : episode.end;
  const at = (time) => clockTime(new Date(time), hass);
  const running = (time) => Number.isFinite(now) && time >= now - OPEN_SLACK;
  const chips = [
    ...(episode.waitStarts || []).map((t) => ({ time: chipTime(t, hass), kind: 'failed' })),
    ...(episode.litAt != null ? [{ time: chipTime(episode.litAt, hass), kind: 'lit' }] : []),
  ];

  const found = duringOf(episode.start, Math.max(end, episode.start + MINUTE), timeline);
  const word = found && (found.kind === 'timer' ? 'Timer' : 'Schedule');
  const during = found && {
    kind: found.kind,
    text: `${word} · ${
      running(found.end) ? `${short(at(found.start))} – now` : clockRange(found.start, found.end, hass)
    }`,
  };

  const electric = clip(timeline.electric, episode.start, end);
  let electricText = null;
  if (electric.length) {
    const first = electric[0][0];
    const last = electric[electric.length - 1][1];
    const until = ongoing && running(last) ? `${at(first)} – now` : joinTimes(at(first), at(last));
    electricText = `${until} · ${shortDuration(wholeMinutes(totalMs(electric)), f.lang)}`;
  }

  const endedWith =
    episode.outcome === 'stopped' && found && Math.abs(episode.end - found.end) <= ENDED_WITH * MINUTE
      ? ` It stopped when the ${found.kind} ended.`
      : '';
  return {
    title: 'Load shedding episode',
    subtitle: [name, f.when(episode.start)].filter(Boolean).join(' · '),
    started: `${at(episode.start)} · first try failed`,
    ended: ongoing ? 'Still trying' : at(episode.end),
    outcome: episode.outcome,
    outcomeLabel: OUTCOME_LABELS[episode.outcome],
    during,
    lasted: shortDuration(shownMinutes(episode, now), f.lang),
    electric: electricText,
    tries: triesText(episode, f.number),
    chips,
    note: NOTE + endedWith,
  };
}
