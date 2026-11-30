// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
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
