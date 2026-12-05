// The worst case the stacking and footer rules measure (see layout-fit.js), with the card's own classes, in a hidden
// element: the widest reading and second line on the left; the target, an event a week ahead and two icon-only mode chips
// on the right; and the widest footer line once every step applies: the status chip with its heat icons alone (its word
// goes whole), an Unknown mode pill without its word, then Wi-Fi, cloud and clock. Apart from it, the status chip with
// every word it can say on top of each other, so the footer counts the widest, "↻ 10 min", as the Android app does.
import { html } from '../html.js';
import { icon, wifiIcon } from '../icons.js';

export const SAMPLE = html`
  <div class="left">
    <div class="tank"></div>
    <div class="readings">
      <div class="reading"><span class="number">88.8</span><span class="unit">°C</span></div>
      <div class="secondary">Bottom 88.8°C</div>
    </div>
  </div>
  <div class="right">
    <span class="line">${icon('temperature')}<span>Target</span><span class="value">72.5°C</span></span>
    <span class="line">
      ${icon('calendarClock')}<span>12:30 PM</span><span class="day-badge">+7</span>
      <span class="quiet">→</span><span class="value">72.5°</span>
    </span>
    <div class="modes"><span class="chip">${icon('rocket')}</span><span class="chip">${icon('beach')}</span></div>
  </div>
  <div class="footer">
    <div class="start">
      <div class="heat-status">
        <div class="sources"><div class="heat-control"></div><div class="heat-control"></div></div>
      </div>
      <span class="mode"><span class="quiet">Unknown</span></span>
    </div>
    <div class="status">
      <span class="wifi">${wifiIcon('good')}</span>
      <span class="cloud">${icon('cloud')}</span>
      <span class="clock">${icon('clockAlert')}</span>
    </div>
  </div>
  <div class="heat-status chip-words">
    <div class="sources"><div class="heat-control"></div><div class="heat-control"></div></div>
    <span class="state-text">
      <span class="words">
        <span class="activity shed countdown">${icon('retry')}<span>10\u202Fmin</span></span>
        <span class="activity shed">Retrying</span>
        <span class="activity">Heating</span>
        <span class="activity">Idle</span>
      </span>
    </span>
  </div>`;
