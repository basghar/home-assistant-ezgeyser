// The episode window's markup, a second <dialog> over the history window: when the episode started and ended (with its
// outcome), the schedule or timer it fell in, how long it lasted, whether electric took over, its tries (one label per
// try) and the 10-minute note. Only the × closes it. `episode` is episodeDetails() (shedding-details.js).
import { html } from '../html.js';
import { PATHS } from '../icons.js';
import { outcomeLabel, svg } from './shedding-overview.js';

const fact = (label, value, className = 'fact') =>
  html`<div class="${className}"><dt>${label}</dt><dd>${value}</dd></div>`;

// A value with its colour key before it: the schedule or timer tint, or the electric bar.
const keyed = (kind, text) => html`<span class="fact-key ${kind}"></span>${text}`;

// A failed try is a cross and a lit one a tick; screen readers hear the word.
const tryChip = (chip) => html`
  <li class="try ${chip.kind}">
    ${svg(chip.kind === 'lit' ? PATHS.check : PATHS.close, 'try-icon', 2.8)}${chip.time}
    <span class="visually-hidden">, ${chip.kind === 'lit' ? 'lit' : 'failed'}</span>
  </li>`;

// The window itself takes the first focus, so the close button isn't highlighted on open; Tab reaches it.
export function episodeWindow(episode) {
  const chips = episode.chips || [];
  return html`
    <div class="episode-sheet" tabindex="-1" autofocus>
      <div class="episode-head">
        <div class="episode-titles">
          <h2 class="episode-title" id="episode-title">${episode.title}</h2>
          <div class="episode-subtitle">${episode.subtitle}</div>
        </div>
        <button type="button" class="close-button" data-close-episode aria-label="Close">
          ${svg(PATHS.close, 'close-icon')}
        </button>
      </div>
      <div class="facts">
        <dl>
          ${fact('Started', episode.started)}
          ${fact('Ended', html`${episode.ended}${outcomeLabel(episode)}`, 'fact ended')}
          ${episode.during && fact('During', keyed(episode.during.kind, episode.during.text), 'fact keyed')}
          ${fact('Lasted', episode.lasted)}
          ${episode.electric && fact('Electric took over', keyed('electric', episode.electric), 'fact keyed')}
          ${fact('Tries', episode.tries, chips.length > 0 ? 'fact with-chips' : 'fact')}
        </dl>
        ${chips.length > 0 && html`<ul class="tries" aria-label="Tries">${chips.map(tryChip)}</ul>`}
        <p class="episode-note">${episode.note}</p>
      </div>
    </div>`;
}
