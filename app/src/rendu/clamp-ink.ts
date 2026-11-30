/** The ink of the lines a `-webkit-line-clamp` hides, kept off the screen.
 *
 *  Chromium lays out AND paints the lines past the clamp; `overflow: hidden` only clips them at
 *  the box, which ends exactly at the last kept line box. A glyph whose ink rises above its own
 *  line box (an accented capital in some fonts, stacked marks in Vietnamese, Thai or Tibetan, any
 *  tall glyph) therefore paints the first hidden line's marks INSIDE the box, over the bottom of
 *  the last kept line: "TROMPÉ" on a hidden third line showed its accent as a dash under the
 *  second. How far ink rises depends on the font and the glyph, never on a language, and the band
 *  it lands in is also where the kept line's own descenders and marks below are drawn, so no clip
 *  edge can separate the two.
 *
 *  So the text past the clamp is painted transparent through a custom highlight (CSS Custom
 *  Highlight API, `::highlight(clamp-hidden)` in `cards.css`): the layout, the line count and the
 *  ellipsis are untouched, the DOM that `lit` owns is never modified, and only the hidden lines
 *  lose their ink. Recomputed after every paint (`boot/draw.ts`) and when a font finishes
 *  loading; the ranges follow the text nodes, so a stale one is replaced on the next paint.
 *  An engine without the API (Chrome < 105) keeps the plain clamp: the marks may show there. */

/** The highlight name, the one `cards.css` styles. */
export const CLAMP_HIGHLIGHT = 'clamp-hidden';

/** The clamped elements: every two-line clamp of the app (`cards.css`, `base.css`). */
const CLAMPED = '.deux-lignes';

/** The first index in `[0, length)` whose line (`lineOf`, monotonic in the logical order, as line
 *  breaking is) is `clamp` or beyond; `length` when every index is on a kept line. Pure, for the
 *  tests: jsdom lays nothing out. */
export function firstHiddenIndex(length: number, lineOf: (i: number) => number, clamp: number): number {
  let lo = 0;
  let hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lineOf(mid) >= clamp) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The ranges of `el`'s text past its `clamp` lines, or none. Lines are counted from the
 *  element's content top in its own line height, in screen pixels (a running motion transform
 *  scales both alike). A character with no box (collapsed white space) takes the line of the next
 *  one that has one. */
function hiddenRanges(el: HTMLElement, clamp: number): Range[] {
  const style = getComputedStyle(el);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (!Number.isFinite(lineHeight) || lineHeight <= 0 || el.offsetHeight === 0) return [];
  const box = el.getBoundingClientRect();
  const scale = box.height / el.offsetHeight;
  const top = box.top + (Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop)) * scale;
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) nodes.push(n as Text);
  const probe = document.createRange();
  const lineOf = (node: Text, i: number): number => {
    for (let j = i; j < node.length; j++) {
      probe.setStart(node, j);
      probe.setEnd(node, j + 1);
      const r = probe.getClientRects()[0];
      if (r !== undefined) return Math.floor(((r.top + r.bottom) / 2 - top) / (lineHeight * scale));
    }
    return Number.POSITIVE_INFINITY;   // nothing laid out after `i` in this node
  };
  for (const node of nodes) {
    if (node.length === 0) continue;
    const at = firstHiddenIndex(node.length, (i) => lineOf(node, i), clamp);
    if (at === node.length) continue;
    const range = document.createRange();
    range.setStart(node, at);
    const last = nodes[nodes.length - 1];
    range.setEnd(last, last.length);
    return [range];
  }
  return [];
}

/** Paints transparent, under `root`, the text of every clamped element past its clamp. */
export function hideClampedInk(root: ParentNode): void {
  if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight !== 'function') return;
  const ranges: Range[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(CLAMPED))) {
    const clamp = Number.parseInt(getComputedStyle(el).webkitLineClamp, 10);
    if (Number.isInteger(clamp) && clamp > 0) ranges.push(...hiddenRanges(el, clamp));
  }
  CSS.highlights.set(CLAMP_HIGHLIGHT, new Highlight(...ranges));
}
