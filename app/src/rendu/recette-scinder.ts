/** Re-splitting of a recipe page that overflows its zone, and the bookkeeping that maps the
 *  resulting sub-pages back to the pages the owner wrote.
 *
 *  Split out of `rendu/recette.ts`, which renders the recipe view: this module measures source
 *  units off-screen through the same painting path as the view, decides where to cut, and never
 *  recomposes from painted HTML. */
import { html, render } from 'lit';
import { MOTIF_TAG } from '../recette';
import { scinderSelonHauteur as splitByHeight } from '../scinder'; // policy: allow-fr (legacy name of scinder.ts)
import { pageAvecMinuteurs as paintWithTimers, type ContexteMinuteurs as TimerContext } from './recette'; // policy: allow-fr (legacy names of recette.ts)

/** Splits the SOURCE HTML (the one that still carries the `#name:seconds` tags, BEFORE they are
 *  painted as timer buttons) into top-level units: an element OR a text node, never painted HTML.
 *  `DOMParser` (like `decouperPages`/`assainir` in `src/recette.ts`) walks every direct child of
 *  `<body>`: an element becomes its `outerHTML` (a tag inside it stays in clear and is found again
 *  at the next paint); a text node becomes its `textContent` as is (it is what carries a tag placed
 *  BETWEEN two elements). Whitespace-only text nodes (source formatting) are dropped: they add no
 *  height and no content, only noise in the list of units. */
export function decouperEnUnites(source: string): string[] {
  const doc = new DOMParser().parseFromString(`<body>${source}</body>`, 'text/html');
  return Array.from(doc.body.childNodes)
    // Review round 2: a node that is NEITHER an element NOR text (an `<!-- -->` comment, written by
    // hand in a description like any other HTML) has no `outerHTML`, and the `.trim()` below threw a
    // `TypeError` on `undefined`. Reproduced in a real Chromium on `<p>A</p><!-- note --><p>B</p>`:
    // painting the screen THREW, the worst failure of this project (a wall screen that crashes
    // rather than content merely clipped). Filtered HERE, before the `.map`: such a node carries no
    // height and nothing displayable, it never belonged in the list of units.
    .filter((n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.ELEMENT_NODE)
    .map((n) => (n.nodeType === Node.TEXT_NODE ? (n.textContent ?? '') : (n as Element).outerHTML))
    .filter((s) => s.trim() !== '');
}

/** Ceiling of `.recette-img` (`max-height`, `base.css`). KEEP IDENTICAL to that CSS rule. */
const IMAGE_MAX_HEIGHT_PX = 140;

type Measure = (source: string, v: TimerContext, widthPx: number) => number;

/** Paints `source` OFF-SCREEN through the SAME path as the real paint (a `#name:seconds` tag
 *  becomes a real button), in a container that takes the width and the `.recette-page` class of the
 *  real zone (same typography, same paddings, see `base.css`) but NO height constraint: the height
 *  is what is measured. `v` only serves the timer buttons, whose height depends on neither of its
 *  fields (fixed min-height): only their PRESENCE matters here. Removes its container before
 *  returning: nothing stays in the document past this call. */
function measureOffscreen(source: string, v: TimerContext, widthPx: number): number {
  const container = document.createElement('div');
  container.className = 'recette-page';
  container.style.cssText =
    `position:absolute; visibility:hidden; pointer-events:none; left:-9999px; top:0; `
    + `width:${widthPx}px; height:auto; overflow:visible;`;
  document.body.appendChild(container);
  try {
    render(html`${paintWithTimers(source, v)}`, container);
    // Review round 2: an `<img>` just put in the DOM has NO height until the network has loaded it
    // (0 px on the first pass, 140 after loading), so the measure depended on the browser cache,
    // not on the content, and nearly every page of the catalog carries an image. Each image is
    // forced to its CSS CEILING before measuring: a CONSERVATIVE bound, the cut may fall a little
    // early, never too late, and the result never depends on the network.
    container.querySelectorAll('img').forEach((img) => {
      (img as HTMLElement).style.height = `${IMAGE_MAX_HEIGHT_PX}px`;
    });
    return container.offsetHeight;
  } finally {
    render(html``, container);
    document.body.removeChild(container);
  }
}

/** Re-splits the page ACTUALLY painted when it overflows the available room.
 *
 *  Task 12 review, round 1: NEVER RECOMPOSES FROM PAINTED HTML. The first version measured
 *  `zone.children` (the DOM already painted) and glued their `outerHTML` back together: a
 *  `#name:seconds` tag had already been replaced by its painted `<span class="recette-minuteur">`,
 *  and gluing THAT span back produced a dead button (no `@pointerdown`, frozen countdown) as soon
 *  as a page holding a tag was re-split. And `zone.children` ignores text nodes: a tag placed
 *  BETWEEN two elements simply vanished at the next paint.
 *
 *  This version ALWAYS starts again from the SOURCE (`pages[page]`, which still carries the tags):
 *  `decouperEnUnites` splits it into top-level units, `measureOffscreen` paints EACH unit alone to
 *  learn its real height (a DOM measure: jsdom renders 0 everywhere, so only
 *  `outils/verifier-rendu.mjs` can check it), `splitByHeight` decides where to cut, and GROUPS OF
 *  SOURCE STRINGS (never painted HTML) are glued back. A tag survives the cut: the recomposed page
 *  is painted by the normal path at the next draw, which makes it a live button.
 *
 *  Returns the recomputed pages (for the caller to keep), or `null` when nothing changes: without
 *  that `null`, every paint would trigger another paint, in a loop.
 *
 *  `measure` is injectable (`measureOffscreen` by default): with jsdom, unit tests can only cover
 *  the GROUPING logic, with a measure that returns controlled heights.
 *
 *  Review round 3: A SINGLE UNIT THAT OVERFLOWS IS SUBDIVIDED, NEVER LEFT AS IS. Measured on the 14
 *  recipes of the catalog without a `.page-recipes` block: their raw description forms one single
 *  unit, which a long enough text clipped silently, without any signal. Two entry points lead to
 *  `subdivideUnit`: `units.length < 2` (the whole page is one unit) and a GROUP of a single unit
 *  still too tall after `splitByHeight`. In both cases termination holds: a subdivision only
 *  succeeds with AT LEAST 2 pieces, so the number of pages grows strictly on every successful call. */
export function reScinder(
  root: ParentNode, pages: string[], page: number, v: TimerContext,
  measure: Measure = measureOffscreen,
): string[] | null {
  const zone = root.querySelector('.recette-page') as HTMLElement | null;
  if (!zone) return null;
  if (zone.scrollHeight <= zone.clientHeight) return null;
  const units = decouperEnUnites(pages[page] ?? '');
  const room = zone.clientHeight;
  const width = zone.clientWidth;

  if (units.length < 2) {
    // The whole page is one unit (the 14 recipes without `.page-recipes`): nothing to GROUP, but it
    // can still be SUBDIVIDED in itself.
    const pieces = subdivideUnit(units[0] ?? '', room, measure, v, width);
    if (pieces.length < 2) return null;   // cannot be subdivided (one giant word, say): safety net
    return [...pages.slice(0, page), ...pieces, ...pages.slice(page + 1)];
  }

  const heights = units.map((u) => measure(u, v, width));
  const groups = splitByHeight(heights, room);
  if (groups.length < 2) return null;
  const chunks = groups.flatMap((g) => {
    // A SINGLE unit taller than `room` (`splitByHeight` then leaves it alone in its group): try to
    // subdivide it before accepting it as is.
    if (g.length === 1 && heights[g[0]] > room) {
      const pieces = subdivideUnit(units[g[0]], room, measure, v, width);
      if (pieces.length >= 2) return pieces;
    }
    return [g.map((i) => units[i]).join('')];
  });
  if (chunks.length < 2) return null;
  return [...pages.slice(0, page), ...chunks, ...pages.slice(page + 1)];
}

/** The WRAPPING element of a unit (`<p>…</p>`, `<h3>…</h3>`…) and its inner text, WITHOUT its inner
 *  markup (review round 3, an ACCEPTED limit: a nested `<strong>`/`<em>` does not survive a
 *  subdivision). A unit WITHOUT a simple wrapping element (raw text, or an element that does not
 *  open and close cleanly around all its content) gets empty `open`/`close`: the subdivision then
 *  works on the raw text. `null` when the unit has NEITHER usable text NOR a simple element (a lone
 *  `<img>`): nothing safe to subdivide, `subdivideUnit` keeps it as is. */
function unwrapElement(unit: string): { open: string; close: string; text: string } | null {
  const trimmed = unit.trim();
  if (!trimmed.startsWith('<')) return { open: '', close: '', text: unit };
  const m = /^(<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>)([\s\S]*)<\/\2>\s*$/.exec(trimmed);
  if (!m) return null;
  const [, open, tag, inner] = m;
  const doc = new DOMParser().parseFromString(`<body>${inner}</body>`, 'text/html');
  return { open, close: `</${tag}>`, text: doc.body.textContent ?? '' };
}

/** The `[start, end)` ranges each `MOTIF_TAG` match takes in `text`. Review round 4: NO cut
 *  (sentence or word) may ever fall INSIDE one of them. `MOTIF_TAG` (`#([^#\n]+?):(\d+)`,
 *  `src/recette.ts`) allows ANY character in a tag name but `#` and newline, spaces and sentence
 *  punctuation included. Counted on 2026-08-17: 62 of the 98 REAL tags of the catalog have a space
 *  in their name, the norm rather than the exception. A naive word cut would break such a tag into
 *  words of which NONE matches `MOTIF_TAG` at the next paint: the tag becomes plain text, the
 *  "dead button" class round 1 had already closed for page RECOMPOSITION. */
function tagRanges(text: string): { start: number; end: number }[] {
  return Array.from(text.matchAll(MOTIF_TAG))
    .map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
}

/** Cuts `text` at every match of `separator` (a global `RegExp`), except those falling ENTIRELY
 *  inside a tag range (`tagRanges`): those boundaries are ignored, leaving the text on both sides in
 *  the SAME segment, and the tag intact. A boundary right at the edge of a tag (just before `#`,
 *  just after the digits) stays allowed: it bites into nothing. */
function splitAtSeparators(text: string, separator: RegExp): string[] {
  const ranges = tagRanges(text);
  const segments: string[] = [];
  let start = 0;
  for (const m of text.matchAll(separator)) {
    const sepStart = m.index ?? 0;
    const sepEnd = sepStart + m[0].length;
    if (ranges.some((r) => sepStart >= r.start && sepEnd <= r.end)) continue;   // would cut a tag
    segments.push(text.slice(start, sepStart));
    start = sepEnd;
  }
  segments.push(text.slice(start));
  return segments.filter((s) => s !== '');
}

/** SENTENCE boundaries: after `.`, `!` or `?` followed by whitespace. The punctuation stays with the
 *  sentence before it; the whitespace is consumed by the cut and restored when gluing
 *  (`groupByHeight`, separator `' '`). Never inside a tag (`splitAtSeparators`): `MOTIF_TAG` forbids
 *  `.`/`!`/`?` nowhere in a name, so this cut assumes nothing, it checks. */
function splitIntoSentences(text: string): string[] {
  return splitAtSeparators(text, /(?<=[.!?])\s+/g);
}

/** WORD boundaries: the last resort, when a single sentence is already too tall on its own. Never
 *  inside a word, never inside a tag (`splitAtSeparators`): this is where round 3 broke, a tag with
 *  a spaced name, still whole after the sentence cut, was broken by a word cut that did not know
 *  `MOTIF_TAG`. */
function splitIntoWords(text: string): string[] {
  return splitAtSeparators(text, /\s+/g);
}

/** Groups segments (sentences or words) inside `open…close`, measuring the CUMULATED height as it
 *  goes (never the height of a segment alone: running text flows in one block, its height is not a
 *  sum of separately measured heights, unlike the top-level units of `reScinder`). A single segment
 *  already taller than `room` stays alone in its group (same net as `splitByHeight`): the result
 *  then counts 1, telling the caller to try a finer grain, or give up. */
function groupByHeight(
  segments: string[], open: string, close: string, room: number,
  measure: Measure, v: TimerContext, width: number,
): string[] {
  if (segments.length === 0) return [`${open}${close}`];
  const groups: string[] = [];
  let current = '';
  for (const segment of segments) {
    const candidate = current ? `${current} ${segment}` : segment;
    if (current !== '' && measure(`${open}${candidate}${close}`, v, width) > room) {
      groups.push(`${open}${current}${close}`);
      current = segment;
    } else {
      current = candidate;
    }
  }
  groups.push(`${open}${current}${close}`);
  return groups;
}

/** Subdivides a SOURCE unit too tall to fit alone in `room`: at sentence boundaries first, failing
 *  that (one endless sentence) at word boundaries, never mid-word. Returns `[unit]` (failure: the
 *  caller keeps it as is) when neither gives more than one piece, a single giant word for instance.
 *  The unit's wrapping element, if any, is kept on EACH piece (`<p>` stays `<p>`, never plain text),
 *  see `unwrapElement`. */
function subdivideUnit(
  unit: string, room: number, measure: Measure, v: TimerContext, width: number,
): string[] {
  const unwrapped = unwrapElement(unit);
  if (!unwrapped) return [unit];
  const { open, close, text } = unwrapped;
  const bySentence = groupByHeight(splitIntoSentences(text), open, close, room, measure, v, width);
  if (bySentence.length >= 2) return bySentence;
  const byWord = groupByHeight(splitIntoWords(text), open, close, room, measure, v, width);
  return byWord.length >= 2 ? byWord : [unit];
}

/** Extends a `pageSourceIndex` table (`demarrage.ts`) to follow a re-split: `reScinder` has just
 *  replaced `pages[page]` with several sub-pages (`pages.length` was `lengthBefore`, is now
 *  `lengthAfter`). The new ones ALL inherit the SAME source page index as the page they come from,
 *  never a new index. `memoriserRecette` (`demarrage.ts`) reads this table to PERSIST an index that
 *  survives a restart: on restart the pages are rebuilt from the coarse source pages, never from a
 *  re-split that depends on a DOM measure storage does not hold, so persisting the FINE index would
 *  resume on the wrong step as soon as a cut happened before the write.
 *
 *  Pure, without DOM: testable directly, unlike `reScinder` itself. */
export function etendreIndexSource(
  index: number[], page: number, lengthBefore: number, lengthAfter: number,
): number[] {
  const added = lengthAfter - lengthBefore + 1;
  return [...index.slice(0, page), ...Array(added).fill(index[page]), ...index.slice(page + 1)];
}

/** The "Step N/T" of the COLLAPSED block (`rendreRecetteReduite`, `rendu/defaut.ts`), counted in
 *  SOURCE pages, the ones the owner wrote, never in sub-pages.
 *
 *  Final review (2026-08-17): `demarrage.ts` announced the length of the RE-SPLIT pages, and so
 *  showed "Step 2/4" on a 3-step recipe, a total that changed with the height of the painted text.
 *  The spec (§4) is explicit: a step is a page of the recipe, never a cut of the app's own. `index`
 *  (`pageSourceIndex`, `demarrage.ts`) holds the mapping and ALWAYS has the same length as the
 *  pages (identity on opening, extended by `etendreIndexSource` above, which returns exactly
 *  `lengthAfter` entries): the page read is therefore bounded on `index` itself.
 *
 *  Pure, without DOM, for the same reason as `etendreIndexSource`: `reScinder` can only be
 *  exercised by `outils/verifier-rendu.mjs` (jsdom measures no height), but the COUNT is checked
 *  here. An empty `index` (empty description, no page) gives "1/1", never "0/1" nor "1/0". */
export function etapeSource(index: number[], page: number): { etape: number; total: number } {
  const total = Math.max(1, new Set(index).size);
  const read = Math.max(0, Math.min(page, index.length - 1));
  return { etape: Math.min((index[read] ?? read) + 1, total), total };
}
