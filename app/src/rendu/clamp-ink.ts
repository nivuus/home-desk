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
 *  lose their ink. Measured on Chromium 119 (the tablets' WebView) and 148.
 *
 *  When it is recomputed: after every paint (`boot/draw.ts`) for an element whose text or box
 *  changed, when a font finishes loading (`boot/wiring.ts`, every element), and when a clamped
 *  element changes size (a `ResizeObserver` on each one,
 *  re-measuring that element alone), which covers a line break moved by anything outside
 *  `dessiner()`. An element whose text does not overflow its clamp hides nothing.
 *
 *  Not covered, accepted: the motion engine's ghost clones (`mouvement/`) are copies of the DOM
 *  and carry no highlight, so a title crossing in a 320 ms swap may show the marks during it; an
 *  engine without the API (Chrome < 105) keeps the plain clamp. */

/** The highlight name, the one `cards.css` styles. */
export const CLAMP_HIGHLIGHT = 'clamp-hidden';

/** The clamped elements: every two-line clamp of the app (`cards.css`, `base.css`). */
const CLAMPED = '.deux-lignes';

/** The line of a character, or null when it has no box (collapsed white space). */
export type LineOfChar = (node: Text, offset: number) => number | null;

/** The first index whose character HAS a box on line `clamp` or beyond, or -1. A character without
 *  a box never starts the hidden part: it has no ink, and deciding it from its neighbours could
 *  only push the start earlier, onto the kept lines. Pure, for the tests. */
export function hiddenStart(lines: readonly (number | null)[], clamp: number): number {
  return lines.findIndex((line) => line !== null && line >= clamp);
}

/** The range of `el`'s text past its `clamp` lines, across all its text nodes, or null. Measures
 *  characters in order and stops at the first hidden one: what follows it is hidden whatever its
 *  line, so it is never measured. */
export function hiddenRange(el: Element, clamp: number, lineOf: LineOfChar): Range | null {
  const nodes = textNodes(el);
  for (const node of nodes) {
    for (let offset = 0; offset < node.length; offset++) {
      if (hiddenStart([lineOf(node, offset)], clamp) < 0) continue;
      const range = document.createRange();
      range.setStart(node, offset);
      const last = nodes[nodes.length - 1];
      range.setEnd(last, last.length);
      return range;
    }
  }
  return null;
}

function textNodes(el: Element): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) nodes.push(n as Text);
  return nodes;
}

/** The laid-out line of each character of `el`, counted from its content top in its own line
 *  height, in screen pixels (a running motion transform scales both alike); null when the element
 *  cannot be measured. */
function measuredLines(el: HTMLElement): LineOfChar | null {
  const style = getComputedStyle(el);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (!Number.isFinite(lineHeight) || lineHeight <= 0 || el.offsetHeight === 0) return null;
  const box = el.getBoundingClientRect();
  const scale = box.height / el.offsetHeight;
  const top = box.top + (Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop)) * scale;
  const probe = document.createRange();
  return (node, offset) => {
    probe.setStart(node, offset);
    probe.setEnd(node, offset + 1);
    const r = probe.getClientRects()[0];
    return r === undefined ? null : Math.floor(((r.top + r.bottom) / 2 - top) / (lineHeight * scale));
  };
}

/** What `el` hides now: null when its text fits its clamp. */
function rangeFor(el: HTMLElement): Range | null {
  const clamp = Number.parseInt(getComputedStyle(el).webkitLineClamp, 10);
  if (!Number.isInteger(clamp) || clamp <= 0 || el.scrollHeight <= el.clientHeight) return null;
  const lineOf = measuredLines(el);
  return lineOf === null ? null : hiddenRange(el, clamp, lineOf);
}

const same = (a: Range | undefined, b: Range | null): boolean => (a === undefined ? b === null
  : b !== null && a.startContainer === b.startContainer && a.startOffset === b.startOffset
    && a.endContainer === b.endContainer && a.endOffset === b.endOffset);

/** The hidden range of each clamped element on screen, the highlight's whole content. */
const hidden = new Map<HTMLElement, Range>();
/** The clamped elements watched, released once they leave the document. */
const observed = new Set<HTMLElement>();
let observer: ResizeObserver | undefined;

/** What a clamp's line breaks depend on, besides the font: its text nodes (lit may replace one,
 *  which a kept range would still point into), their text, and its box. */
type Layout = { nodes: Text[]; texts: string[]; w: number; h: number; sh: number };

/** The layout each clamped element was last measured in. */
const measuredIn = new Map<HTMLElement, Layout>();

function layoutOf(el: HTMLElement): Layout {
  const nodes = textNodes(el);
  return { nodes, texts: nodes.map((n) => n.data), w: el.clientWidth, h: el.clientHeight, sh: el.scrollHeight };
}

const sameLayout = (a: Layout | undefined, b: Layout): boolean => a !== undefined
  && a.w === b.w && a.h === b.h && a.sh === b.sh && a.nodes.length === b.nodes.length
  && a.nodes.every((n, i) => n === b.nodes[i] && a.texts[i] === b.texts[i]);

/** Measures `el` again, unless its layout is the one already measured and `remeasure` is false;
 *  true when what it hides changed. */
function update(el: HTMLElement, remeasure: boolean): boolean {
  if (!el.isConnected) {
    measuredIn.delete(el);
  } else {
    const layout = layoutOf(el);
    if (!remeasure && sameLayout(measuredIn.get(el), layout)) return false;
    measuredIn.set(el, layout);
  }
  const next = el.isConnected ? rangeFor(el) : null;
  if (same(hidden.get(el), next)) return false;
  if (next === null) hidden.delete(el);
  else hidden.set(el, next);
  return true;
}

function publish(): void {
  CSS.highlights.set(CLAMP_HIGHLIGHT, new Highlight(...hidden.values()));
}

const supported = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS
  && typeof Highlight === 'function';

/** Paints transparent, under `root`, the text of every clamped element past its clamp, and
 *  watches each one's size so a later line break is followed without a paint. An element whose
 *  text and box are those it was last measured in is not measured again: a paint that changed
 *  nothing costs no layout read per character. `remeasure` measures every one regardless: a
 *  font that finished loading moves line breaks without changing either. */
export function hideClampedInk(root: ParentNode, remeasure = false): void {
  if (!supported()) return;
  if (observer === undefined && typeof ResizeObserver === 'function') {
    observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const e of entries) changed = update(e.target as HTMLElement, true) || changed;
      if (changed) publish();
    });
  }
  let changed = false;
  for (const el of Array.from(observed)) {
    if (el.isConnected) continue;
    observed.delete(el);
    observer?.unobserve(el);
    measuredIn.delete(el);
    changed = hidden.delete(el) || changed;
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(CLAMPED))) {
    if (!observed.has(el)) { observed.add(el); observer?.observe(el); }
    changed = update(el, remeasure) || changed;
  }
  if (changed) publish();
}
