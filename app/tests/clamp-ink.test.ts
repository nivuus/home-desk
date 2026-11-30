// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { firstHiddenIndex, hideClampedInk } from '../src/rendu/clamp-ink';

/** Lines of a text as the browser would break it: `breaks` are the indices that start a line. */
const linesAt = (breaks: number[]) => (i: number) => breaks.filter((b) => b <= i).length;

describe('firstHiddenIndex', () => {
  it('finds the first index of the line past the clamp', () => {
    // Line 0: 0-9, line 1: 10-19, line 2: 20-…
    expect(firstHiddenIndex(30, linesAt([10, 20]), 2)).toBe(20);
    expect(firstHiddenIndex(30, linesAt([10, 20]), 1)).toBe(10);
  });

  it('gives the length when every index is on a kept line', () => {
    expect(firstHiddenIndex(15, linesAt([10]), 2)).toBe(15);
    expect(firstHiddenIndex(0, linesAt([]), 2)).toBe(0);
  });

  it('a whole text past the clamp starts at 0', () => {
    expect(firstHiddenIndex(5, () => 3, 2)).toBe(0);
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
