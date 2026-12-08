// The load shedding details window: one geyser's gas load shedding over a chosen range of days (today, 7 days, 30 days
// or a custom range of up to 31), its time-of-day filter, and the episode window over it. Works on the episodes of
// shedding-history.js; dates are 'YYYY-MM-DD' calendar dates in the display zone, times are milliseconds since the
// epoch, and a time-of-day filter is { from, to } in minutes after midnight.
import { clockTime, displayZone } from './schedule.js';
import { duration } from './load-shedding.js';
import {
  OUTCOME_LABELS,
  calendarDay,
  dayStart,
  episodesIn,
  historyRequest,
  joinTimes,
  minutesIn,
  percent,
  shownMinutes,
  shownSpan,
  spokenDuration,
  stripRows,
  summary,
  timeRange,
} from './shedding-history.js';

export const PRESETS = ['today', 'week', 'month', 'custom'];
export const PRESET_DAYS = { today: 1, week: 7, month: 30 };
export const MAX_DAYS = 31;
export const EPISODES_SHOWN = 6;

const PRESET_LABELS = { today: 'Today', week: '7 days', month: '30 days', custom: 'Custom' };
// Up to this many days the chart shows a strip per day, and the time-of-day filter with it; beyond, a bar per day.
export const STRIP_DAYS = 7;
// The time-of-day filter snaps to this many minutes, and is at least this long.
export const FILTER_STEP = 15;
// A drag this close to an edge of the filter, in pixels, moves that edge.
export const FILTER_EDGE = 10;
const DAY_MINUTES = 24 * 60;
// The filter an arrow key starts with: an hour from noon.
const FILTER_START = { from: 12 * 60, to: 13 * 60 };
// Round tops for the bar chart's scale, in hours.
const SCALE_HOURS = [1, 2, 3, 4, 6, 8, 12, 24];
// Axis labels: centres at least this far apart (in % of the chart); an end label hangs inwards from its end, so a label
// beside it keeps more room.
const AXIS_GAP = 18;
const AXIS_END_GAP = 25;
const NOTE = 'After each failed try the geyser waits 10 minutes before trying gas again.';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const HISTORY_MARGIN = 15 * MINUTE;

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

// Whether a range's chart has a strip per day, and so the time-of-day filter.
export const hasStrips = (current) => span(parseDate(current.from), parseDate(current.to)) <= STRIP_DAYS;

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

// The time-of-day filter. It applies only while the chart shows strips; a filter shorter than FILTER_STEP (a drag just
// begun, or a tap) is none.
export const activeFilter = (filter) => (filter && filter.to - filter.from >= FILTER_STEP ? filter : null);

const clamp = (value, lo, hi) => Math.min(Math.max(value, lo), hi);
const snap = (minutes) => clamp(Math.round(minutes / FILTER_STEP) * FILTER_STEP, 0, DAY_MINUTES);
// A filter moved to start at `from`, kept inside the day at the same length.
const moved = (filter, from) => {
  const length = filter.to - filter.from;
  const start = clamp(from, 0, DAY_MINUTES - length);
  return { from: start, to: start + length };
};

// The shown days on which an episode overlaps the filter, newest first as `windows`: each day's part of the axis, as
// its strip draws it, so on a DST day too an episode drawn inside the filter is one it finds. An episode that crosses
// midnight counts on each day it shows on; an ongoing one runs to now.
export function filterDays(episode, filter, windows, now) {
  const shown = shownSpan(episode, now);
  const end = Math.max(shown.end, shown.start + MINUTE);
  return windows.filter((day) => {
    const length = day.end - day.start;
    const from = day.start + (filter.from / DAY_MINUTES) * length;
    const to = day.start + (filter.to / DAY_MINUTES) * length;
    return shown.start < to && end > from;
  });
}

// A time `minutes` after midnight as the user's clock shows it; both ends of the day are 12 AM.
function dayTime(minutes, hass) {
  const utc = { locale: { ...hass.locale, time_zone: 'server' }, config: { time_zone: 'UTC' } };
  return clockTime(new Date(minutes * MINUTE), utc);
}

// '8:30 – 10:30 PM', or '11:30 AM – 1:00 PM'.
export const filterLabel = (filter, hass) => joinTimes(dayTime(filter.from, hass), dayTime(filter.to, hass));

// What the summary over the filtered episodes says: how many on how many days, the time without gas, and when they
// started, as clock times of day.
export function filterSummary(matches, { hass, now }) {
  if (!matches.length) return { title: 'No episodes in this time', text: 'Drag a wider range, or clear the filter.' };
  const lang = hass.locale?.language || 'en';
  const number = new Intl.NumberFormat(lang);
  const timeZone = displayZone(hass);
  const days = new Set(matches.flatMap((m) => m.days.map((day) => day.start))).size;
  const minutes = matches.reduce((sum, m) => sum + shownMinutes(m.episode, now), 0);
  const starts = matches
    .map((m) => ({ time: m.episode.start, minute: minuteOfDay(m.episode.start, timeZone) }))
    .sort((a, b) => a.minute - b.minute);
  const first = starts[0];
  const last = starts[starts.length - 1];
  const at = (time) => clockTime(new Date(time), hass);
  const started =
    first.minute === last.minute
      ? `started at ${at(first.time)}`
      : `started between ${at(first.time)} and ${at(last.time)}`;
  return {
    title: `${plural(number, matches.length, 'episode', 'episodes')} on ${plural(number, days, 'day', 'days')}`,
    text: `${duration(minutes, lang)} without gas · ${started}`,
  };
}

const minuteFormats = new Map();
function minuteOfDay(time, timeZone) {
  const key = timeZone || '';
  let format = minuteFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    minuteFormats.set(key, format);
  }
  const parts = Object.fromEntries(format.formatToParts(new Date(time)).map((p) => [p.type, p.value]));
  return (Number(parts.hour) % 24) * 60 + Number(parts.minute);
}

// The filter after a key on the slider: undefined when the key does nothing (so it keeps its usual meaning, such as
// Escape closing the window when there is no filter), null when it clears the filter. Without a filter an arrow starts
// one an hour long at noon. Left and right move it 15 minutes (with Shift, the end edge), Page Up and Page Down an
// hour, Home and End to either end of the day; Escape, Delete and Backspace clear it.
export function filterKey(filter, key, shift = false) {
  const arrow = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[key];
  const current = activeFilter(filter);
  if (!current) return arrow ? { ...FILTER_START } : undefined;
  if (['Escape', 'Delete', 'Backspace'].includes(key)) return null;
  if (arrow && shift) {
    return { from: current.from, to: clamp(current.to + arrow * FILTER_STEP, current.from + FILTER_STEP, DAY_MINUTES) };
  }
  if (arrow) return moved(current, current.from + arrow * FILTER_STEP);
  if (key === 'PageUp' || key === 'PageDown') return moved(current, current.from + (key === 'PageUp' ? 60 : -60));
  if (key === 'Home') return moved(current, 0);
  if (key === 'End') return moved(current, DAY_MINUTES);
  return undefined;
}

// A drag on the strips, `x` pixels into a `width` wide axis. Near an edge of the filter it moves that edge (the other
// stays put), inside the filter it moves the whole filter, and anywhere else it starts a new one there.
export function filterDrag(filter, x, width) {
  const minute = snap((x / width) * DAY_MINUTES);
  const current = activeFilter(filter);
  if (current) {
    const left = (current.from / DAY_MINUTES) * width;
    const right = (current.to / DAY_MINUTES) * width;
    if (Math.abs(x - left) <= FILTER_EDGE) return { mode: 'edge', anchor: current.to, filter: current };
    if (Math.abs(x - right) <= FILTER_EDGE) return { mode: 'edge', anchor: current.from, filter: current };
    if (x > left && x < right) return { mode: 'move', offset: minute - current.from, filter: current };
  }
  return { mode: 'new', anchor: minute, filter: { from: minute, to: minute } };
}

// The filter as the drag reaches `x`: snapped to 15 minutes, and never past either end of the day.
export function filterDragTo(drag, x, width) {
  const minute = snap((x / width) * DAY_MINUTES);
  if (drag.mode === 'move') return moved(drag.filter, minute - drag.offset);
  return { from: Math.min(drag.anchor, minute), to: Math.max(drag.anchor, minute) };
}

// The filter a drag leaves: none when shorter than 15 minutes, so a tap outside the filter clears it.
export const filterDragEnd = (filter) => activeFilter(filter);

// The pill over the filter: two flex spacers around it, as wide as the axis before and after the filter's middle, that
// shrink by the same amount (each one's shrink factor times its width is the axis width), so the pill is centred on the
// middle; near either end the spacer there stops at nothing and the other gives way, so the pill stays over the axis.
function pillSpacers(middle) {
  const flex = (share) => `0 ${(1 / share).toFixed(3)} ${percent(share * 100)}`;
  return { before: flex(middle), after: flex(1 - middle) };
}

// The chart's filter: where it is and what it says, or the hint when there is none.
function filterView(filter, matches, { hass, now }) {
  if (!filter) return { label: null, valueText: 'No time filter', from: null, to: null };
  const label = filterLabel(filter, hass);
  const middle = (filter.from + filter.to) / 2 / DAY_MINUTES;
  return {
    label,
    valueText: `Showing episodes between ${label}`,
    clearLabel: `Clear time filter ${label}`,
    from: filter.from,
    to: filter.to,
    left: percent((filter.from / DAY_MINUTES) * 100),
    width: percent(((filter.to - filter.from) / DAY_MINUTES) * 100),
    pill: pillSpacers(middle),
    summary: filterSummary(matches, { hass, now }),
  };
}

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

// The smallest round top at or above the busiest day.
function scale(maxMinutes, lang) {
  const top = SCALE_HOURS.find((h) => h * 60 >= maxMinutes) ?? SCALE_HOURS[SCALE_HOURS.length - 1];
  const hours = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  return { minutes: top * 60, top: `${hours.format(top)} h`, middle: `${hours.format(top / 2)} h` };
}

// Date labels under the bars: both ends, the history start when it is inside, and the middle day when there is room.
function barAxis(days, labelOf, historyIndex) {
  const n = days.length;
  const centre = (i) => ((i + 0.5) / n) * 100;
  const middles = [];
  const fits = (i) =>
    i > 0 &&
    i < n - 1 &&
    centre(i) >= AXIS_END_GAP &&
    centre(i) <= 100 - AXIS_END_GAP &&
    middles.every((j) => Math.abs(centre(i) - centre(j)) >= AXIS_GAP);
  if (historyIndex !== null && fits(historyIndex)) middles.push(historyIndex);
  const middle = Math.floor((n - 1) / 2);
  if (fits(middle)) middles.push(middle);
  middles.sort((a, b) => a - b);
  return [
    { label: labelOf(0), left: '0%', shift: '0' },
    ...middles.map((i) => ({ label: labelOf(i), left: percent(centre(i)), shift: '-50%' })),
    { label: labelOf(n - 1), left: '100%', shift: '-100%' },
  ];
}

// `filter` is the time-of-day filter, or null; it applies only to strips.
export function detailsView({
  episodes,
  range: current,
  windows,
  now,
  hass,
  historyStart: since = null,
  filter = null,
}) {
  const f = formats(hass, now);
  const { number } = f;
  const from = parseDate(current.from);
  const to = parseDate(current.to);
  const days = windows.length;
  const rangeStart = windows[days - 1].start;
  const rangeEnd = windows[0].end;
  const historyDay = since === null ? null : f.day(since);
  // History begins inside the range, or only after it.
  const partial = since !== null && since > rangeStart && since < rangeEnd;
  const none = since !== null && since >= rangeEnd;
  const shownFrom = partial ? Math.max(from, historyDay) : from;

  const rangeLabel = from === to ? f.date(from) : `${f.date(from)} – ${f.date(to)}`;
  const view = {
    rangeLabel,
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
    ongoing: false,
    tiles: [],
    chart: null,
    // The time-of-day filter, while the chart shows strips (filterView); null with bars or nothing to show.
    filter: null,
    episodes: [],
  };

  if (partial) {
    const shown = historyDay === to ? f.date(to, true) : `${f.date(historyDay, true)} – ${f.date(to, true)}`;
    view.notice = {
      title: sentence(`History starts ${f.date(historyDay)}`),
      text: `Older days have no recorded history, so this shows ${shown} only.`,
    };
  }

  const inRange = none ? [] : episodesIn(episodes, rangeStart, rangeEnd);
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

  view.ongoing = inRange.some((e) => e.outcome === 'ongoing');

  const total = Math.max(1, minutesIn(inRange, rangeStart, rangeEnd, now));
  let withoutSub;
  if (partial) withoutSub = `since ${f.date(historyDay, true)}`;
  else if (days === 1 && to === f.today) withoutSub = 'today';
  else withoutSub = `in ${plural(number, days, 'day', 'days')}`;
  const longest = inRange.reduce((a, b) => (shownMinutes(b, now) > shownMinutes(a, now) ? b : a));
  view.tiles = [
    episodesTile(inRange, number),
    triesTile(inRange, number),
    { label: 'Without gas', value: duration(total, f.lang), sub: withoutSub },
    { label: 'Longest', value: duration(shownMinutes(longest, now), f.lang), sub: f.when(longest.start) },
  ];

  const missing = (day) => since !== null && day.end <= since;
  let listed = inRange;
  if (days <= STRIP_DAYS) {
    // The filter fades the episodes outside it in the strips, and lists only those inside it.
    const time = activeFilter(filter);
    const matches = time
      ? inRange
          .map((episode) => ({ episode, days: filterDays(episode, time, windows, now) }))
          .filter((m) => m.days.length)
      : [];
    const found = new Set(matches.map((m) => m.episode));
    if (time) listed = matches.map((m) => m.episode);
    view.filter = filterView(time, matches, { hass, now });
    const dimmed = (e) => Boolean(time) && !found.has(e);
    const rows = stripRows({ episodes: inRange, days: windows, now, hass, dimmed }).map((row, i) => {
      const day = windows[i];
      const tries = inRange
        .filter((e) => e.start >= day.start && e.start < day.end)
        .reduce((sum, e) => sum + e.tries, 0);
      return { ...row, tries: tries ? plural(number, tries, 'try', 'tries') : '—', missing: missing(day) };
    });
    view.chart = { kind: 'strips', rows };
  } else {
    const oldestFirst = [...windows].reverse();
    const minutes = oldestFirst.map((day) => minutesIn(inRange, day.start, day.end, now));
    const top = scale(Math.max(...minutes), f.lang);
    const bars = oldestFirst.map((day, i) => {
      const label = f.when(day.start + (day.end - day.start) / 2);
      const gone = missing(day);
      let spoken;
      if (gone) spoken = `${label}, no history`;
      else if (minutes[i]) spoken = `${label}, ${spokenDuration(minutes[i])} without gas`;
      else spoken = `${label}, no load shedding`;
      return {
        key: String(day.start),
        height: percent(Math.min(100, (minutes[i] / top.minutes) * 100)),
        ongoing: inRange.some((e) => e.outcome === 'ongoing' && e.start < day.end && shownSpan(e, now).end > day.start),
        missing: gone,
        spoken,
      };
    });
    const gone = bars.filter((b) => b.missing).length;
    const historyIndex = partial ? Math.round((historyDay - from) / DAY) : null;
    view.chart = {
      kind: 'bars',
      bars,
      scale: { top: top.top, middle: top.middle },
      axis: barAxis(oldestFirst, (i) => f.date(from + i * DAY, true), historyIndex),
      noHistory: gone ? { width: percent((gone / days) * 100) } : null,
    };
  }

  view.episodes = [...listed]
    .sort((a, b) => b.start - a.start)
    .map((e) => ({
      key: String(e.start),
      when: f.when(e.start),
      time: timeRange(e, hass),
      summary: summary(e, f.lang),
      duration: duration(shownMinutes(e, now), f.lang),
      outcome: e.outcome,
      outcomeLabel: OUTCOME_LABELS[e.outcome],
    }));
  return view;
}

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

export function episodeDetails(episode, { hass, name, ids = {}, now }) {
  const f = formats(hass, Number.isFinite(now) ? now : episode.end);
  const ongoing = episode.outcome === 'ongoing';
  const end = ongoing && Number.isFinite(now) ? Math.max(episode.end, now) : episode.end;
  const at = (time) => clockTime(new Date(time), hass);
  const chips = [
    ...(episode.waitStarts || []).map((t) => ({ time: chipTime(t, hass), kind: 'failed' })),
    ...(episode.litAt != null ? [{ time: chipTime(episode.litAt, hass), kind: 'lit' }] : []),
  ];
  const params = new URLSearchParams({
    entity_id: [ids.load_shedding, ids.burner_left, ids.burner_right].filter(Boolean).join(','),
    start_date: new Date(episode.start - HISTORY_MARGIN).toISOString(),
    end_date: new Date(end + HISTORY_MARGIN).toISOString(),
  });
  return {
    title: 'Load shedding episode',
    subtitle: [name, f.when(episode.start)].filter(Boolean).join(' · '),
    started: `${at(episode.start)} · first try failed`,
    ended: ongoing ? 'Still trying' : at(episode.end),
    outcome: episode.outcome,
    outcomeLabel: OUTCOME_LABELS[episode.outcome],
    lasted: duration(shownMinutes(episode, now), f.lang),
    tries: triesText(episode, f.number),
    chips,
    note: NOTE,
    historyUrl: `/history?${params}`,
  };
}
