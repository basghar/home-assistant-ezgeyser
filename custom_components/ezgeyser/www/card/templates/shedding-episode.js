// The episode window's markup, a second <dialog> over the details window: when the episode started and ended, how
// long it lasted, its tries (one chip per try) and the 10-minute note, then History and Close. `episode` is
// episodeDetails() (shedding-details.js).
import { html } from '../html.js';
import { PATHS } from '../icons.js';
import { OUTCOME_ICONS, svg } from './shedding-overview.js';

const fact = (label, value, className = 'fact') =>
  html`<div class="${className}"><dt>${label}</dt><dd>${value}</dd></div>`;

// A failed try is a cross and a lit one a tick; screen readers hear the word.
const tryChip = (chip) => html`
  <li class="try ${chip.kind}">
    ${svg(chip.kind === 'lit' ? PATHS.check : PATHS.close, 'try-icon', 2.6)}${chip.time}
    <span class="visually-hidden">, ${chip.kind === 'lit' ? 'lit' : 'failed'}</span>
  </li>`;

// The window itself takes the first focus, so the close button isn't highlighted on open; Tab reaches the buttons.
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
          ${fact(
            'Ended',
            html`${episode.ended}<span class="outcome ${episode.outcome}">${svg(
              OUTCOME_ICONS[episode.outcome],
              'outcome-icon',
              2.2,
            )}${episode.outcomeLabel}</span>`,
            'fact ended',
          )}
          ${fact('Lasted', episode.lasted)}
          ${fact('Tries', episode.tries, chips.length > 0 ? 'fact with-chips' : 'fact')}
        </dl>
        ${chips.length > 0 && html`<ul class="tries" aria-label="Tries">${chips.map(tryChip)}</ul>`}
        <p class="episode-note">${episode.note}</p>
      </div>
      <div class="episode-actions">
        <button type="button" class="text-button" data-episode-history>History</button>
        <button type="button" class="tonal-button" data-close-episode>Close</button>
      </div>
    </div>`;
}
