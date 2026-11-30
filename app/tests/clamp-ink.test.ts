// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hiddenRange, hiddenStart, hideClampedInk, type LineOfChar } from '../src/rendu/clamp-ink';

describe('hiddenStart', () => {
  it('finds the first character with a box past the clamp', () => {
    expect(hiddenStart([0, 0, 1, 1, 2, 2], 2)).toBe(4);
    expect(hiddenStart([0, 0, 1, 1, 2, 2], 1)).toBe(2);
  });

  it('nothing past the clamp: -1', () => {
    expect(hiddenStart([0, 0, 1, 1], 2)).toBe(-1);
    expect(hiddenStart([], 2)).toBe(-1);
  });

  it('a character without a box never starts the hidden part', () => {
    expect(hiddenStart([0, 1, null, null, 2], 2)).toBe(4);
    expect(hiddenStart([0, 1, null], 2)).toBe(-1);
  });
});

/** `el` holding `parts` as separate text nodes (lit leaves several, around its markers). */
function element(parts: string[]): HTMLElement {
  const el = document.createElement('div');
  for (const p of parts) el.appendChild(document.createTextNode(p));
  return el;
}

/** Lines given per text node and per character, `null` for a character with no box. */
const linesOf = (el: HTMLElement, table: (number | null)[][]): LineOfChar => (node, offset) =>
  table[Array.from(el.childNodes).indexOf(node)][offset];

describe('hiddenRange', () => {
  // Review finding: a node whose characters had no box was taken as hidden, and the range ran
  // to the end of the last node — lines 1 and 2 painted transparent.
  it('a whitespace-only node before the text and a collapsed trailing space hide nothing', () => {
    const el = element(['  ', 'Un titre ', 'court ']);
    const lineOf = linesOf(el, [
      [null, null],                                     // whitespace-only, collapsed
      [0, 0, 0, 0, 0, 0, 0, 0, 0],
      [1, 1, 1, 1, 1, null],                            // collapsed trailing space
    ]);
    expect(hiddenRange(el, 2, lineOf)).toBeNull();
  });

  it('a node whose tail has no box does not start the range: the next node with a box does', () => {
    const el = element(['ligne un ', '  ', 'ligne deux trois']);
    const lineOf = linesOf(el, [
      [0, 0, 0, 0, 0, 0, 0, 0, null],
      [null, null],
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
    ]);
    const r = hiddenRange(el, 2, lineOf)!;
    expect(r.startContainer).toBe(el.childNodes[2]);
    expect(r.startOffset).toBe(11);
    expect(r.endContainer).toBe(el.childNodes[2]);
    expect(r.endOffset).toBe(16);
    expect(r.toString()).toBe('trois');
  });

  it('the range runs across the following nodes to the end of the text', () => {
    const el = element(['un deux ', 'trois', ' quatre']);
    const lineOf = linesOf(el, [
      [0, 0, 0, 1, 1, 1, 1, 1],
      [2, 2, 2, 2, 2],
      [null, 3, 3, 3, 3, 3, 3],
    ]);
    expect(hiddenRange(el, 2, lineOf)!.toString()).toBe('trois quatre');
  });
});

describe('hideClampedInk', () => {
  // jsdom has neither layout nor the Custom Highlight API: the paint goes on untouched.
  it('is a no-op where the Custom Highlight API is missing', () => {
    document.body.innerHTML = '<div class="titre deux-lignes">Un titre</div>';
    expect(() => hideClampedInk(document.body)).not.toThrow();
    expect(document.body.innerHTML).toBe('<div class="titre deux-lignes">Un titre</div>');
  });
});

// Final review, finding 9: every character of every clamped title was measured on every paint.
describe('hiddenRange — measures no further than it needs', () => {
  it('stops at the first hidden character', () => {
    const el = element(['un deux ', 'trois quatre cinq']);
    const table = [[0, 0, 0, 1, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]];
    const calls: [number, number][] = [];
    const lineOf: LineOfChar = (node, offset) => {
      const i = Array.from(el.childNodes).indexOf(node);
      calls.push([i, offset]);
      return table[i][offset];
    };
    expect(hiddenRange(el, 2, lineOf)!.toString()).toBe('trois quatre cinq');
    expect(calls).toHaveLength(9);
    expect(calls.at(-1)).toEqual([1, 0]);
  });
});

describe('hideClampedInk — measures only what may have moved', () => {
  const LINE_PX = 20;
  /** Five characters per line: the line of a character is its offset / 5. */
  let rects: ReturnType<typeof vi.fn>;
  let highlights: Map<string, unknown>;

  beforeEach(() => {
    highlights = new Map();
    vi.stubGlobal('CSS', { highlights });
    vi.stubGlobal('Highlight', class { ranges: Range[]; constructor(...r: Range[]) { this.ranges = r; } });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} });
    vi.spyOn(window, 'getComputedStyle').mockReturnValue(
      { webkitLineClamp: '2', lineHeight: `${LINE_PX}px`, borderTopWidth: '0', paddingTop: '0' } as CSSStyleDeclaration);
    rects = vi.fn(function (this: Range) {
      const top = Math.floor(this.startOffset / 5) * LINE_PX;
      return [{ top, bottom: top + LINE_PX }];
    });
    (Range.prototype as unknown as { getClientRects: unknown }).getClientRects = rects;
  });
  afterEach(() => {
    document.body.innerHTML = '';
    hideClampedInk(document.body);   // releases the elements left
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A laid-out two-line clamp holding `text`, overflowing it. */
  function clamped(text: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'titre deux-lignes';
    el.textContent = text;
    for (const [k, v] of Object.entries({ offsetHeight: 40, clientHeight: 40, scrollHeight: 60, clientWidth: 200 })) {
      Object.defineProperty(el, k, { configurable: true, value: v });
    }
    el.getBoundingClientRect = () => ({ top: 0, height: 40 }) as DOMRect;
    document.body.appendChild(el);
    return el;
  }

  it('a paint that changed nothing measures nothing', () => {
    clamped('aaaa bbbb cccc');
    hideClampedInk(document.body);
    expect(rects.mock.calls.length).toBeGreaterThan(0);
    rects.mockClear();
    hideClampedInk(document.body);
    expect(rects).not.toHaveBeenCalled();
  });

  it('a changed text, a replaced node or a new width is measured again', () => {
    const el = clamped('aaaa bbbb cccc');
    hideClampedInk(document.body);
    rects.mockClear();
    (el.firstChild as Text).data = 'aaaa bbbb dddd';
    hideClampedInk(document.body);
    expect(rects).toHaveBeenCalled();
    rects.mockClear();
    el.replaceChildren(document.createTextNode('aaaa bbbb dddd'));
    hideClampedInk(document.body);
    expect(rects).toHaveBeenCalled();
    rects.mockClear();
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 180 });
    hideClampedInk(document.body);
    expect(rects).toHaveBeenCalled();
  });

  it('a font that finished loading measures again, though no size changed', () => {
    clamped('aaaa bbbb cccc');
    hideClampedInk(document.body);
    rects.mockClear();
    hideClampedInk(document.body, true);
    expect(rects).toHaveBeenCalled();
  });

  it('the highlight still holds the hidden text after a paint that measured nothing', () => {
    clamped('aaaa bbbb cccc');
    hideClampedInk(document.body);
    hideClampedInk(document.body);
    const h = highlights.get('clamp-hidden') as { ranges: Range[] };
    expect(h.ranges.map(String)).toEqual(['cccc']);
  });
});
