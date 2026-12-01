// @vitest-environment jsdom
//
// A relative slide on a bar (`slideBar`): the finger's travel over the bar's width moves the value
// from where it was, never to where the finger landed. Handlers are bound by lit, as on a card, so
// a re-render between contact and release installs new ones.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { html, render } from 'lit';
import { dragValue, slideBar, type SlideHandlers } from '../src/stack/slide-bar';
import { SEUIL_PX, DELAI_SECOURS_MS } from '../src/geste';

const WIDTH = 311;
const pe = (type: string, x: number, y = 100, id = 1) =>
  new PointerEvent(type, { clientX: x, clientY: y, pointerId: id, bubbles: true });

let hote: HTMLElement;
let onMove: ReturnType<typeof vi.fn>;
let onEnd: ReturnType<typeof vi.fn>;

/** Renders the bar with fresh handlers (a lit re-render) and returns its element. */
function bar(start = 0.2): HTMLElement {
  const h: SlideHandlers = slideBar({ start: () => start, step: 0.05, onMove, onEnd });
  render(html`<div class="bar" @pointerdown=${h.onpointerdown} @pointermove=${h.onpointermove}
    @pointerup=${h.onpointerup} @pointercancel=${h.onpointercancel}></div>`, hote);
  const el = hote.querySelector<HTMLElement>('.bar')!;
  el.getBoundingClientRect = () => ({ width: WIDTH } as DOMRect);
  return el;
}

beforeEach(() => {
  hote = document.createElement('div');
  document.body.appendChild(hote);
  onMove = vi.fn(); onEnd = vi.fn();
});
afterEach(() => { hote.remove(); });

describe('dragValue', () => {
  it('a full width of travel reaches the end, whatever the start', () => {
    expect(dragValue(0.17, 311, 311, 0.05)).toBe(1);
  });
  it('travel past the start clamps at zero', () => {
    expect(dragValue(0.17, -400, 311, 0.05)).toBe(0);
  });
  it('snaps to the step with no float artefact', () => {
    expect(dragValue(0.1, 15.55, 311, 0.05)).toBe(0.15);
  });
  it('a bar with no width keeps the start', () => {
    expect(dragValue(0.5, 10, 0, 0.05)).toBe(0.5);
  });
  it('under half a step of travel keeps the start exactly, even off the grid', () => {
    expect(dragValue(0.17, 0, 311, 0.05)).toBe(0.17);
    expect(dragValue(0.17, 0.02 * 311, 311, 0.05)).toBe(0.17);
    expect(dragValue(0.17, -0.02 * 311, 311, 0.05)).toBe(0.17);
  });
  it('past half a step, the travel snaps to the grid', () => {
    expect(dragValue(0.17, 0.03 * 311, 311, 0.05)).toBe(0.2);
    expect(dragValue(0.17, -0.03 * 311, 311, 0.05)).toBe(0.15);
  });
});

describe('slideBar', () => {
  it('a tap ends at the start, unmoved, and never moves', () => {
    const el = bar(0.2);
    el.dispatchEvent(pe('pointerdown', 100));
    el.dispatchEvent(pe('pointermove', 100 + SEUIL_PX - 2));
    el.dispatchEvent(pe('pointerup', 100 + SEUIL_PX - 2));
    expect(onMove).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(0.2, false);
  });

  it('half a width of travel adds half, wherever the finger landed', () => {
    const el = bar(0.2);
    el.dispatchEvent(pe('pointerdown', 10));
    el.dispatchEvent(pe('pointermove', 10 + WIDTH / 2));
    el.dispatchEvent(pe('pointerup', 10 + WIDTH / 2));
    expect(onMove).toHaveBeenLastCalledWith(0.7);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(0.7, true);
  });

  it('a second pointerdown mid-drag, with another pointer id, changes nothing', () => {
    const el = bar(0.2);
    el.dispatchEvent(pe('pointerdown', 100, 100, 1));
    el.dispatchEvent(pe('pointermove', 100 + WIDTH / 4, 100, 1));
    el.dispatchEvent(pe('pointerdown', 300, 101, 9));      // the WebView's phantom contact
    el.dispatchEvent(pe('pointermove', 0, 101, 9));
    el.dispatchEvent(pe('pointerup', 0, 101, 9));
    expect(onEnd).not.toHaveBeenCalled();
    el.dispatchEvent(pe('pointermove', 100 + WIDTH / 2, 100, 1));
    el.dispatchEvent(pe('pointerup', 100 + WIDTH / 2, 100, 1));
    expect(onMove).toHaveBeenLastCalledWith(0.7);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(0.7, true);
  });

  it('a drag survives a re-render between contact and release, ending on the new handlers', () => {
    const el = bar(0.2);
    el.dispatchEvent(pe('pointerdown', 100));
    const [firstMove, firstEnd] = [onMove, onEnd];
    onMove = vi.fn(); onEnd = vi.fn();
    bar(0.9);                                                // lit re-renders, new handlers
    el.dispatchEvent(pe('pointermove', 100 + WIDTH / 2));
    el.dispatchEvent(pe('pointerup', 100 + WIDTH / 2));
    expect(onMove).toHaveBeenLastCalledWith(0.7);            // from the start read at contact
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(0.7, true);
    expect(firstMove).not.toHaveBeenCalled();
    expect(firstEnd).not.toHaveBeenCalled();
  });

  it('a cancel ends the drag once, where it was', () => {
    const el = bar(0.2);
    el.dispatchEvent(pe('pointerdown', 100));
    el.dispatchEvent(pe('pointermove', 100 + WIDTH / 2));
    el.dispatchEvent(pe('pointercancel', 100 + WIDTH / 2));
    el.dispatchEvent(pe('pointerup', 100 + WIDTH / 2));
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(0.7, true);
  });

  it('a drag whose release never comes ends DELAI_SECOURS_MS after its last move, and frees the bar', () => {
    vi.useFakeTimers();
    try {
      const el = bar(0.2);
      el.dispatchEvent(pe('pointerdown', 100));
      vi.advanceTimersByTime(DELAI_SECOURS_MS - 1);
      el.dispatchEvent(pe('pointermove', 100 + WIDTH / 2));  // release lost by the WebView
      vi.advanceTimersByTime(DELAI_SECOURS_MS - 1);          // counted from the last move
      expect(onEnd).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(onEnd).toHaveBeenCalledWith(0.7, true);
      el.dispatchEvent(pe('pointerup', 100 + WIDTH / 2));    // the late release adds nothing
      expect(onEnd).toHaveBeenCalledTimes(1);
      el.dispatchEvent(pe('pointerdown', 100));
      el.dispatchEvent(pe('pointerup', 100));
      expect(onEnd).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it('a drag that keeps moving is never cut by the safety delay', () => {
    vi.useFakeTimers();
    try {
      const el = bar(0.2);
      el.dispatchEvent(pe('pointerdown', 100));
      for (let s = 1; s <= 8; s++) {                         // an 8 s scrub, one move a second
        vi.advanceTimersByTime(1_000);
        el.dispatchEvent(pe('pointermove', 100 + (WIDTH / 16) * s));
      }
      expect(onEnd).not.toHaveBeenCalled();
      el.dispatchEvent(pe('pointerup', 100 + WIDTH / 2));
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(onEnd).toHaveBeenCalledWith(0.7, true);
      vi.advanceTimersByTime(DELAI_SECOURS_MS);
      expect(onEnd).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('a finished drag leaves no timer behind', () => {
    vi.useFakeTimers();
    try {
      const avant = vi.getTimerCount();
      const el = bar(0.2);
      el.dispatchEvent(pe('pointerdown', 100));
      el.dispatchEvent(pe('pointermove', 100 + WIDTH / 2));
      el.dispatchEvent(pe('pointerup', 100 + WIDTH / 2));
      expect(vi.getTimerCount()).toBe(avant);
    } finally { vi.useRealTimers(); }
  });
});
