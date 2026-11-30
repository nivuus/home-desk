/** The rules of the motion bench (`motion/frames.ts`, `motion/bound.ts`), each seen failing on
 *  frames built by hand before it is trusted to pass on the real screen. */
import { describe, it, expect } from 'vitest';
import { comebacks, frameOf, jumps, type Frame, type Layer, type Sample } from '../motion/frames';
import { bezier, frameBound, steepestSlice } from '../motion/bound';
import { EFFET } from '../src/mouvement/grammaire';

/** Frames 16 ms apart; each row maps an id to its visibility, `*` marking it live. */
function frames(...rows: Record<string, number | `${number}*`>[]): Frame[] {
  return rows.map((row, i) => {
    const seen = new Map<string, number>();
    const live = new Set<string>();
    for (const [id, v] of Object.entries(row)) {
      const text = String(v);
      if (text.endsWith('*')) live.add(id);
      seen.set(id, Number.parseFloat(text));
    }
    return { t: i * 16, seen, live };
  });
}

const box = { x: 0, y: 0, w: 100, h: 50 };
function layer(over: Partial<Layer>): Layer {
  return { key: 0, within: [], id: 'a', rank: 0, ghost: false, opaque: true, alpha: 1, box, ...over };
}
const sample = (layers: Layer[]): Sample =>
  ({ t: 0, viewport: { w: 400, h: 400 }, layers, ghosts: 0, running: 0 });

describe('comebacks', () => {
  it('flags a replaced state that faded and then came back', () => {
    const f = frames({ a: '1*' }, { a: 0.6, b: '0.4*' }, { a: 0.1, b: '0.9*' }, { a: 0.4, b: '0.6*' });
    expect(comebacks(f)).toEqual([{ id: 'a', fellAt: 16, cameBackAt: 48, low: 0.1, high: 0.4 }]);
  });

  it('lets a replaced state rise before it falls: the previous swap still moving forward', () => {
    const f = frames({ a: '0.1*' }, { a: 0.3, b: '0*' }, { a: 0.35, b: '0.3*' }, { a: 0.1, b: '0.9*' }, { a: 0, b: '1*' });
    expect(comebacks(f)).toEqual([]);
  });

  it('judges a state first seen through a ghost: it was replaced before the recording began', () => {
    const f = frames({ a: 0.97, b: '0.03*' }, { a: 0.02, b: '0.1*' }, { a: 0.2, b: '0.3*' });
    expect(comebacks(f).map((c) => c.id)).toEqual(['a']);
  });

  it('never judges a live state, even one passing under a ghost', () => {
    const f = frames({ a: '1*' }, { a: '0.2*' }, { a: '1*' });
    expect(comebacks(f)).toEqual([]);
  });

  it('flags a layout going back: a block gone from the page that is drawn live again', () => {
    const f = frames({ media: '1*' }, { media: 0.5, alert: '0.5*' }, { media: 0, alert: '1*' }, { media: '1*', alert: 0 });
    expect(comebacks(f).map((c) => c.id)).toEqual(['media']);
  });
});

describe('jumps', () => {
  it('flags a state that appears or vanishes within one frame', () => {
    const f = frames({ a: 0.03, b: '0.97*' }, { a: 0.97, b: '0.02*' });
    expect(jumps(f, 0.54).map((j) => j.id).sort()).toEqual(['a', 'b']);
  });

  it('accepts a fade that stays under the bound', () => {
    const f = frames({ a: '0*' }, { a: '0.5*' }, { a: '1*' });
    expect(jumps(f, 0.54)).toEqual([]);
  });
});

describe('frameOf', () => {
  it('lets an opaque ghost above cover a state, in proportion to its opacity and coverage', () => {
    const f = frameOf(sample([
      layer({ key: 0, id: 'old', rank: 1 }),
      layer({ key: 1, id: 'new', rank: 2, ghost: true, alpha: 0.5, box: { ...box, w: 50 } }),
    ]));
    expect(f.seen.get('old')).toBeCloseTo(0.75);
    expect(f.live).toEqual(new Set(['old']));
  });

  it('never lets a layer be covered by its own content, by a transparent ghost or by a live layer', () => {
    const f = frameOf(sample([
      layer({ key: 0, id: 'card', rank: 1 }),
      layer({ key: 1, id: 'button', rank: 2, within: [0] }),
      layer({ key: 2, id: 'text', rank: 3, ghost: true, opaque: false }),
      layer({ key: 3, id: 'tile', rank: 4, ghost: false }),
    ]));
    expect(f.seen.get('card')).toBe(1);
  });

  it('counts only the share of a layer inside the viewport', () => {
    const f = frameOf(sample([layer({ box: { x: 350, y: 0, w: 100, h: 50 } })]));
    expect(f.seen.get('a')).toBeCloseTo(0.5);
  });
});

describe('frameBound', () => {
  it('solves a cubic-bezier: ends fixed, a linear curve stays linear', () => {
    const f = bezier(EFFET);
    expect(f(0)).toBeCloseTo(0);
    expect(f(1)).toBeCloseTo(1);
    expect(bezier('cubic-bezier(0, 0, 1, 1)')(0.3)).toBeCloseTo(0.3);
  });

  it('is the steepest single slice of the grammar\'s fades: a linear 160 ms fade moves 0.1 per 16 ms', () => {
    expect(steepestSlice('cubic-bezier(0, 0, 1, 1)', 160, 16)).toBeCloseTo(0.1);
    const bound = frameBound(16);
    expect(bound).toBeGreaterThan(0.2);
    // Under 1, or the rule could never fail.
    expect(bound).toBeLessThan(0.9);
  });
});
