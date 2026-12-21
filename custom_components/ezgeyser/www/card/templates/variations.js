// The live variation entities already carry the ranked incidents. Recorder only has the peak and counts.
import { html } from '../html.js';
import { icon } from '../icons.js';
import { clockTime, displayZone } from '../schedule.js';

export function variationButton(probes) {
  if (!probes.length) return null;
  const peaks = probes.map((p) => p.name + ' ' + p.label).join(', ');
  return html`
      <button class="entity-button swing-button" data-action="variations" aria-haspopup="dialog"
              aria-label="Open temperature swings over the last 24 hours. ${peaks}">
        ${icon('pulse')}<span>Swings<span class="period"> · 24 h</span></span>
        <span class="peaks">${probes.map((p) => html`<span>${p.name} <b>${p.label}</b></span>`)}</span>
        ${icon('chevron')}
      </button>`;
}

function when(value, hass) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.toLocaleDateString(hass.locale?.language || 'en', {
    day: 'numeric',
    month: 'short',
    timeZone: displayZone(hass),
  });
  return day + ' · ' + clockTime(date, hass, true);
}

const words = (value) =>
  String(value)
    .replaceAll('_', ' ')
    .replace(/([a-z])([12])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
const list = (values) => (Array.isArray(values) && values.length ? values.map(words).join(', ') : null);
const row = (label, value) => value != null && html`<div class="row"><dt>${label}</dt><dd>${value}</dd></div>`;
const effects = {
  held: 'Held steady',
  median_suppressed: 'Removed by median',
  attenuated: 'Reduced',
  smoothed: 'Smoothed',
  passed: 'Passed through',
  invalid: 'Sensor fault',
  unfiltered: 'Unfiltered',
};

function incident(event, rank, probe, hass, number) {
  const temp = (value) => (Number.isFinite(value) ? number.format(value) + ' ' + probe.unit : null);
  const seconds = (value) =>
    Number.isFinite(value)
      ? value.toLocaleString(hass.locale?.language || 'en', { maximumFractionDigits: 2 }) + ' s'
      : null;
  const sequence =
    Array.isArray(event.sequence) && event.sequence.length ? event.sequence : [event.minimum, event.maximum];
  const points = sequence.filter(Number.isFinite).map((v) => number.format(v));
  const extreme = (value, time) => temp(value) && [temp(value), when(time, hass)].filter(Boolean).join(' · ');
  const display = [event.display_before, event.display_after].map(temp);
  return html`
    <details data-incident="${probe.key}-${event.time || rank}">
      <summary>
        <span class="rank">${rank}</span>
        <span class="swing-data">
          <span class="swing-title"><b>${temp(event.variation)}</b><span>${list(event.flags)}</span></span>
          ${points.length > 0 && html`<span class="sequence" dir="ltr">${points.join(event.sequence?.length ? ' → ' : ' – ')} ${probe.unit}</span>`}
          <span>${when(event.time, hass)}</span>
        </span>
        ${icon('chevron')}
      </summary>
      <dl>
        ${row('Outcome', event.resolution ? words(event.resolution) : 'In progress')}
        ${row('Duration', seconds(event.duration_seconds))}
        ${row('Affected readings', event.samples)}
        ${row('Starting reading', temp(event.baseline))}
        ${row('Lowest', extreme(event.minimum, event.minimum_at))}
        ${row('Highest', extreme(event.maximum, event.maximum_at))}
        ${row('Time between extremes', seconds(event.seconds_between_extremes))}
        ${row('Largest deviation', temp(event.deviation))}
        ${row('Latest reading', temp(event.ending))}
        ${row('Filter', event.filter_mode && words(event.filter_mode))}
        ${row('Outlier decision', event.decision && words(event.decision))}
        ${row('Rejected readings', event.rejected_samples)}
        ${row('Display effect', event.display_effect && (effects[event.display_effect] || words(event.display_effect)))}
        ${row('Displayed', display.some(Boolean) ? display.map((v) => v || 'Unknown').join(' → ') : null)}
        ${row('Equipment changes', list(event.equipment_changes))}
      </dl>
    </details>`;
}

export function variationDetails(probes, probe, hass) {
  const a = probe.attributes;
  const number = new Intl.NumberFormat(hass.locale?.language || 'en', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const ranked = [1, 2, 3].filter((rank) => Number.isFinite(a['top_' + rank]?.variation));
  const counts = [
    ['spikes', 'Spikes'],
    ['dips', 'Dips'],
    ['dropouts', 'Dropouts'],
    ['excessive_noise', 'Excessive noise'],
  ];
  return html`
    <div class="sheet swing-sheet" tabindex="-1" autofocus>
      <header>
        <h2 id="details-title">Temperature swings</h2>
        <button class="icon-button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <p class="when">Last ${a.retention_hours ?? 24} hours · ${a.window_seconds ?? 60}-second window</p>
      <div class="probes" role="group" aria-label="Tank sensor">
        ${probes.map(
          (p) => html`
          <button class="entity-button" data-probe="${p.key}" aria-pressed="${String(p === probe)}">
            ${p.name} <b>${p.label}</b>
          </button>`,
        )}
      </div>
      <div class="incident-counts">
        <strong>${a.total_incidents ?? '—'} ${a.total_incidents === 1 ? 'incident' : 'incidents'}</strong>
        <span>${a.rejected_samples ?? '—'} ${a.rejected_samples === 1 ? 'reading' : 'readings'} rejected</span>
      </div>
      <div class="breakdown">
        ${counts.map(([key, label]) => html`<span>${label} <b>${a[key] ?? '—'}</b></span>`)}
      </div>
      ${a.last_incident && html`<p class="when">Latest incident · ${when(a.last_incident, hass)}</p>`}
      ${
        ranked.length
          ? html`
        <h3>Largest swings</h3>
        ${ranked.map((rank) => incident(a['top_' + rank], rank, probe, hass, number))}`
          : html`<p>${probe.magnitude > 0 ? 'Incident details unavailable.' : 'No swings met the ranking threshold.'}</p>`
      }
      <footer>
        <button class="text-button" data-entity="${probe.key}">Sensor details</button>
        <button class="filled-button" data-close>Close</button>
      </footer>
    </div>`;
}
