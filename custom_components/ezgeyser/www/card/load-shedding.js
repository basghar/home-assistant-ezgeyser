// Gas load shedding: after a failed ignition the geyser waits 10 minutes, then retries gas. The badge names it, the
// status chip strikes the flame and, while nothing heats, counts down to the retry. Everything here is worked out in the
// browser from the shipped entities, so the countdown adds no history.
import { clockTime } from './schedule.js';
import { celsius, numeric } from './states.js';

// The firmware's wait, and the longest the card keeps the load-shedding look through a retry.
export const WAIT_MINUTES = 10;
export const RETRY_MS = 10000;

export const NOT_TRACKED = { on: null, retry: null, offAt: null };

const MINUTE = 60000;

export function retryTime(state) {
  if (!state || ['unknown', 'unavailable', ''].includes(state.state)) return null;
  const time = Date.parse(state.state);
  return Number.isFinite(time) ? time : null;
}

// Minutes to the retry, rounded up like the firmware's lsMin: 1 to 10. A retry time just past still waits (the
// integration's time can be up to a minute late), so it reads 1.
export function retryMinutes(retry, now) {
  if (retry === null) return null;
  return Math.min(WAIT_MINUTES, Math.max(1, Math.ceil((retry - now) / MINUTE)));
}

// Whether the geyser wants heat, so a wait that ends is a retry: a target above 0, and vacation off unless a timer runs
// (a running timer's end is the next event). With no demand, the end of a wait (target 0, a timer cancelled) lights
// nothing.
export function hasDemand(states) {
  const target = celsius(states.target);
  const timer = states.next_event?.attributes?.timer_end === true;
  return target !== null && Math.abs(target) >= 0.01 && (states.vacation?.state !== 'on' || timer);
}

const flame = (states) => states.burner_left?.state === 'on' || states.burner_right?.state === 'on';

/**
 * Follows load shedding from one render to the next. "Retrying" starts only when the card itself saw the flag go from on
 * to off while there is demand, never after a page load or a reconnect, and ends at once when a flame sensor reads on,
 * the flag returns, demand goes, or 10 s have passed since the flag went off. Once ended it stays ended.
 *
 * @param memory  what the previous call returned (NOT_TRACKED at first)
 * @returns       { memory, retrying }; memory.retry is the last retry time seen while waiting
 */
export function trackRetry(memory, states, now) {
  const state = states.load_shedding;
  if (state?.state === 'on') {
    return { memory: { on: true, retry: retryTime(states.gas_retry) ?? memory.retry, offAt: null }, retrying: false };
  }
  if (state?.state !== 'off') return { memory: NOT_TRACKED, retrying: false };
  let offAt = memory.offAt;
  if (memory.on === true) {
    // The flag's own change time, which the browser may only see a moment later; never in the future.
    const changed = Date.parse(state.last_changed);
    offAt = Number.isFinite(changed) ? Math.min(changed, now) : now;
  }
  const retrying = offAt !== null && now - offAt < RETRY_MS && hasDemand(states) && !flame(states);
  return { memory: { on: false, retry: memory.retry, offAt: retrying ? offAt : null }, retrying };
}

// Milliseconds until what the card shows changes on its own: the end of a retry, or the countdown's next minute.
export function nextChange(memory, retrying, now) {
  if (retrying) return memory.offAt + RETRY_MS - now;
  if (memory.on && memory.retry !== null && memory.retry - now > MINUTE) return ((memory.retry - now) % MINUTE) + 1;
  return null;
}

const minutesWords = (n) => `${n} minute${n === 1 ? '' : 's'}`;

export function duration(minutes, lang) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const format = new Intl.NumberFormat(lang);
  return hours ? `${format.format(hours)} h ${total % 60} min` : `${total} min`;
}

/**
 * What the card says about load shedding; null when it shows none. `retry` is the retry time while waiting, or the
 * last one seen while retrying.
 *
 * @param states  the current states, by the card's key
 */
export function loadSheddingView({ states, retrying, retry, now, hass, name }) {
  if (states.load_shedding?.state !== 'on' && !retrying) return null;
  const lang = hass.locale?.language || 'en';
  const at = (time) => clockTime(new Date(time), hass);
  const minutes = retrying ? null : retryMinutes(retry, now);
  const time = minutes === null ? null : at(retry);
  // When the last try failed, the retry time less the wait; not during a retry, as the Android app.
  const failed = time === null ? null : at(retry - WAIT_MINUTES * MINUTE);
  // What heats, as the Android app judges it: the electric backup when gas + backup has switched to electric (the
  // effective source is electric); the elements of hybrid, or of Boost, otherwise.
  const elements = states.element_1?.state === 'on' || states.element_2?.state === 'on';
  const heats = !elements ? 'none' : states.source?.state === 'electric' ? 'backup' : 'electric';
  const when = minutes === null ? '' : minutesWords(minutes);

  let chipLabel;
  if (retrying) chipLabel = 'Retrying gas ignition.';
  else if (heats === 'none') chipLabel = `Not heating. Gas unavailable${when && `, retrying in ${when}`}.`;
  else if (heats === 'backup')
    chipLabel = `Heating with electric backup. Gas unavailable${when && `, retrying in ${when}`}.`;
  else chipLabel = `Heating on electric. Gas is waiting${when && `: retrying in ${when}`}.`;

  const backupHint = time ? ` At ${time} it switches back to gas and tries again.` : '';
  const heating = {
    none: {
      glyphs: ['shed'],
      text: 'Nothing',
      hint: 'No heat until a try lights. The geyser can’t sense gas, so it tries again every 10 minutes.',
    },
    backup: {
      glyphs: ['shed', 'arrow', 'electric'],
      text: 'Electric backup',
      hint: `The elements heat while gas waits.${backupHint}`,
    },
    electric: {
      glyphs: ['shed', 'electric'],
      text: 'Electric',
      hint: `The elements heat while gas waits.${time ? ` At ${time} it tries gas again.` : ''}`,
    },
  }[heats];

  const failures = numeric(states.failed_ignitions);
  const shedTime = numeric(states.shedding_time);
  return {
    retrying,
    minutes,
    heats,
    chipLabel,
    // The badge: alone, it names load shedding; among other issues, it is listed first.
    label: retrying
      ? 'Gas load shedding. Retrying gas ignition.'
      : time
        ? `Gas load shedding. Retrying in ${when}, at ${time}.`
        : 'Gas load shedding.',
    tip: retrying
      ? 'Gas load shedding · retrying'
      : time
        ? `Gas load shedding · retry ${time} (in ${minutes} min)`
        : 'Gas load shedding',
    listTip: retrying
      ? 'Gas load shedding (retrying)'
      : time
        ? `Gas load shedding (retry ${time})`
        : 'Gas load shedding',
    // The details window.
    when: failed ? `${name} · last try failed ${failed}` : name,
    next: retrying ? 'Retrying' : time ? `${time} · in ${minutes} min` : null,
    heating,
    failures: failures === null ? null : new Intl.NumberFormat(lang).format(Math.round(failures)),
    shedTime: shedTime === null ? null : duration(shedTime, lang),
  };
}
