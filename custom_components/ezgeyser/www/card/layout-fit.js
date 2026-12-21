// The adaptive steps, from natural widths measured with every text at full length (see `_fitLayout` in the card). Text
// never shrinks or wraps. The row stacks by the Android app's rule, whatever the card shows: iff the fixed worst case of
// SAMPLE does not fit side by side, so cards of the same width always share a layout and height. The footer wraps by
// the same kind of rule: the end group takes its own line iff SAMPLE's footer line does not fit, and the mode pill too
// iff its start does not. The mode chips lose their words if the card's own row does not fit; the footer's first line
// drops the status chip's word whole (the tint or the outline already says it), then the mode pill's word, stopping at
// the first step that fits. The word counts as wide as the widest the chip can say (SAMPLE's, "↻ 10 min"), so cards of
// a width keep or drop it alike and a countdown never makes it come and go, as in the Android app.

const ROW_GAP = 10;

export const FIT_NONE = { chipsIcons: false, stacked: false, footerLines: 1, footerStep: 0 };

export function fitLayout(m) {
  const stacked = m.sampleLeft + ROW_GAP + m.sampleRight > m.width;
  const chipsIcons = (stacked ? 0 : m.left + ROW_GAP) + m.right > m.width;
  const footerLines = m.sampleFooter > m.width ? (m.sampleStart > m.width ? 3 : 2) : 1;

  // A chip without a word (a lone flame) has nothing to drop.
  const stateWord = m.stateWord > 0 ? Math.max(m.stateWord, m.sampleWord || 0) : 0;
  // On its own line the mode pill always drops its word (see `fitClasses`), which saves nothing on the first line.
  let footer = m.footer - m.stateWord + stateWord - (footerLines > 1 ? m.status : 0) - (footerLines > 2 ? m.mode : 0);
  let footerStep = 0;
  for (const saving of [stateWord, footerLines > 2 ? 0 : m.modeWord]) {
    if (footer <= m.width) break;
    footer -= saving;
    footerStep += 1;
  }
  const fit = { chipsIcons, stacked, footerLines, footerStep };
  if (m.swings > m.width) fit.swingStep = m.swings - m.period > m.width ? 2 : 1;
  return fit;
}

export function fitClasses(fit) {
  return [
    fit.swingStep >= 1 && 'short-swings',
    fit.swingStep >= 2 && 'compact-swings',
    fit.chipsIcons && 'chips-icons',
    fit.stacked && 'stacked',
    fit.footerLines >= 2 && 'wrap-status',
    fit.footerLines >= 3 && 'wrap-mode',
    fit.footerStep >= 1 && 'no-state-word',
    (fit.footerStep >= 2 || fit.footerLines >= 3) && 'no-mode-word',
  ]
    .filter(Boolean)
    .join(' ');
}

const width = (element) => element?.getBoundingClientRect().width || 0;
const rightOf = (root, selector) => root.querySelector(selector)?.getBoundingClientRect().right || 0;

// The worst case's widths, from the hidden sample (templates/sample.js); null until it has been laid out.
export function measureSample(sample) {
  const size = {
    sampleLeft: width(sample.querySelector('.left')),
    sampleRight: width(sample.querySelector('.right')),
    sampleFooter: width(sample.querySelector('.footer')),
    sampleStart: width(sample.querySelector('.footer .start')),
    // The widest status word with its divider, measured as the card's (see `measureCard`).
    sampleWord: Math.max(0, rightOf(sample, '.chip-words .state-text') - rightOf(sample, '.chip-words .sources')),
  };
  return size.sampleLeft ? size : null;
}

// The card's own widths, and what each footer step would save. The card must carry the `measure` class.
export function measureCard(card) {
  const rect = (selector) => card.querySelector(selector)?.getBoundingClientRect();
  const widthOf = (selector) => rect(selector)?.width || 0;
  const leftOf = (selector) => rect(selector)?.left || 0;
  const rightOf = (selector) => rect(selector)?.right || 0;
  return {
    swings: widthOf('.swing-button'),
    period: widthOf('.period'),
    left: widthOf('.left'),
    right: widthOf('.right'),
    footer: widthOf('.footer'),
    // The status chip's word with its divider and the space before it: where the chip's word ends, less where its icons
    // end. A chip without a word saves nothing.
    stateWord: Math.max(0, rightOf('.state-text') - rightOf('.heat-status .sources')),
    // The mode word's saving includes its divider and the space after it: where the value starts, less where it starts.
    modeWord: leftOf('.mode-word + span') - leftOf('.mode-word'),
    // What wrapping takes off the first line, each with the gap before it: the end group, and the whole mode pill.
    status: rightOf('.footer') - rightOf('.start'),
    mode: rightOf('.mode') - rightOf('.start > :nth-last-child(2)'),
  };
}
