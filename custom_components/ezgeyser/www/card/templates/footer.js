// Row 3: the heat status chip and the mode pill, then the connectivity icons at the end.
import { html } from '../html.js';
import { HEAT_GLYPHS, icon, wifiIcon } from '../icons.js';
import { WIFI, linkLabel } from '../status.js';

function heatLabel(kind, first, second, count, known) {
  if (!known) return `${kind === 'gas' ? 'Burner' : 'Elements'} status unknown`;
  if (kind === 'gas') {
    if (first && second) return 'Burner both sides on';
    if (first) return 'Burner left side on';
    if (second) return 'Burner right side on';
    return 'Burner off';
  }
  if (count === 1) return `Element ${first || second ? 'on' : 'off'}`;
  return `Element 1 ${first ? 'on' : 'off'}, element 2 ${second ? 'on' : 'off'}`;
}

// A flame or bolt over one bar per burner side or element (a single bar for a single element). The two bars leave a clear
// 3-unit gap between their round caps. While gas load shedding, the flame is struck through (`struck`), with the line of
// the badge's struck flame drawn at the glyph's scale, as in the Android app.
export function heatIcon(kind, first, second, count, known = true, struck = false) {
  const on = known && (first || second);
  const label = heatLabel(kind, first, second, count, known);
  const bar = (x1, x2, active) => html`<path d="M${x1} 21H${x2}" class="segment ${known && active ? 'lit' : ''}"/>`;
  const bars = count === 1 ? bar(4.3, 19.7, on) : [bar(4.3, 9.2, first), bar(14.8, 19.7, second)];
  return html`
    <svg class="heat ${kind} ${on ? 'on' : ''}${struck ? ' shed' : ''}" viewBox="0 0 24 24" role="img"
         aria-label="${label}">
      <title>${label}</title>
      <g transform="translate(3.6 .5) scale(.7)">
        <path class="glyph" d="${HEAT_GLYPHS[kind]}"/>${struck && html`<path class="strike" d="M4 4l16 16"/>`}
      </g>
      ${bars}
    </svg>`;
}

// Each heat icon, with its bars, is one button that opens the History page for its sensors.
function heatControl(kind, [first, second], count, known, struck = false) {
  const action = kind === 'gas' ? 'flame-history' : 'electric-history';
  const label =
    kind === 'gas'
      ? 'left and right flame sensor history'
      : count === 1
        ? 'electric element history'
        : 'both electric elements history';
  return html`
    <button class="entity-button heat-control" data-action="${action}" aria-label="Open ${label}" title="Open ${label}">
      ${heatIcon(kind, first, second, count, known, struck)}
    </button>`;
}

// One chip for the heat icons and the state word: outlined while idle, lone flame or unknown (icons only), a slight red
// while heating. The border stays, transparent, so tinting never changes the chip's size. The word, after a divider, is
// Heating or Idle; a lone flame has none, its half-lit icon says it, and the footer drops the word whole when it does not
// fit (see layout-fit.js). The chip's label carries the full state for screen readers, so the word itself is hidden from
// them. The configured source is the mode pill.
//
// While gas load shedding the flame is struck through. If nothing heats the chip is amber and its word is the countdown
// to the retry, "↻ 7 min" (or Retrying), with a narrow space before "min" so "10 min" still fits a 156 px card; if the
// elements heat it stays red Heating. Then the word opens the load shedding details. The layout rules measure every word
// at the widest the chip can say (the sample's, see layout-fit.js), so it never comes and goes as the minutes change.
function stateWord(heat) {
  const shed = heat.shed;
  if (shed?.amber) {
    if (shed.retrying) return html`<span class="activity shed">Retrying</span>`;
    if (shed.minutes === null) return null;
    return html`<span class="activity shed countdown">${icon('retry')}<span>${shed.minutes}\u202Fmin</span></span>`;
  }
  return heat.word && html`<span class="activity ${heat.heating ? 'heating' : ''}">${heat.word}</span>`;
}

function heatStatus(heat) {
  const label = heat.known ? html` role="group" aria-label="${heat.activity}"` : '';
  const content = heat.known && stateWord(heat);
  const word =
    content &&
    (heat.shed
      ? html`
          <button class="state-text entity-button" data-action="load-shedding" aria-haspopup="dialog"
                  aria-label="Open gas load shedding details" title="${heat.activity}">${content}</button>`
      : html`<span class="state-text" aria-hidden="true">${content}</span>`);
  const tint = heat.shed?.amber ? ' tint-shed' : heat.tinted ? ' tint-heating' : '';
  return html`
    <div class="heat-status${tint}"${label}>
      <div class="sources">
        ${heatControl('gas', heat.burners, 2, heat.known, Boolean(heat.shed))}
        ${heatControl('electric', heat.elements, heat.elementCount, heat.known)}
      </div>
      ${word}
    </div>`;
}

const modeGlyph = (kind, allowed) => html`
  <svg class="mode-icon ${allowed ? 'allowed' : ''}" viewBox="0 0 24 24" aria-hidden="true">
    <path d="${HEAT_GLYPHS[kind]}"/>
  </svg>`;

// The configured heat source: flame and bolt, allowed or not, both for hybrid. An unknown source says so in words,
// rather than as two not-allowed icons that read like a mode.
function modePill(mode) {
  if (!mode) return '';
  const value = mode.known
    ? html`<span class="mode-icons">${modeGlyph('gas', mode.gas)}${modeGlyph('electric', mode.electric)}</span>`
    : html`<span class="quiet">Unknown</span>`;
  return html`
    <button class="mode entity-button" data-entity="source" aria-label="${mode.label}. Open heating source details"
            title="${mode.label}">
      <span class="mode-word">Mode</span>${value}
    </button>`;
}

const connectivityItem = (key, label, title, content, warn) => html`
  <button class="${key} entity-button ${warn ? 'warn' : ''}" data-entity="${key}"
          aria-label="${label}. Open ${title} details" title="${label}">${content}</button>`;

function connectivityItems(link) {
  const items = [];
  if (link.level) {
    const label = `Wi-Fi ${WIFI[link.level].label}`;
    items.push(connectivityItem('wifi', label, 'Wi-Fi signal', wifiIcon(link.level), link.level === 'very_weak'));
  }
  if (link.cloud !== null) {
    const label = `Cloud ${link.cloud ? 'online' : 'offline'}`;
    items.push(
      connectivityItem('cloud', label, 'cloud connection', icon(link.cloud ? 'cloud' : 'cloudOff'), !link.cloud),
    );
  }
  if (link.clockOff) items.push(connectivityItem('clock', 'Clock off', 'device clock', icon('clockAlert'), true));
  if (!items.length) return '';
  return html`<div class="status" role="group" aria-label="${linkLabel(link)}">${items}</div>`;
}

export function footer(view) {
  if (view.stale) {
    return html`
      <div class="footer">
        <div class="start">
          <span class="activity">
            ${view.lastUpdated ? `Last available ${view.lastUpdated}` : 'No previous values available'}
          </span>
        </div>
      </div>`;
  }
  return html`
    <div class="footer">
      <div class="start">${heatStatus(view.heat)}${modePill(view.mode)}</div>
      ${connectivityItems(view.link)}
    </div>`;
}
