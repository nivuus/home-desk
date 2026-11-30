/** The largest change of visibility a correct frame can show, derived from the motion grammar.
 *
 *  Every fade the engine plays is one of the grammar's durations on one of its two opacity
 *  curves. The steepest 16 ms slice over every such pair is the most one fade moves a state in
 *  one frame (0.54 today: `EFFET` over `FADE_OUT_MS`, an over-estimate, since that pair is not
 *  played). Anything beyond it was not drawn by a fade: it popped. Read from `grammaire.ts`, so a
 *  faster fade added there loosens the bound with it. */
import { CROISEMENT_MS, DETAIL_MS, EFFET, EFFET_SORTIE, ENTREE_MS, FADE_IN_MS, FADE_OUT_MS,
         ROULEMENT_MS, SORTIE_MS } from '../src/mouvement/grammaire';

const FADES_MS = [CROISEMENT_MS, DETAIL_MS, ENTREE_MS, FADE_IN_MS, FADE_OUT_MS, ROULEMENT_MS, SORTIE_MS];
const CURVES = [EFFET, EFFET_SORTIE];

/** `cubic-bezier(x1, y1, x2, y2)` as a function of progress, solved by bisection on x. */
export function bezier(css: string): (x: number) => number {
  const m = /cubic-bezier\(([^)]*)\)/.exec(css);
  if (m === null) throw new Error(`not a cubic-bezier: ${css}`);
  const [x1, y1, x2, y2] = m[1].split(',').map(Number);
  const at = (p1: number, p2: number, s: number) => 3 * p1 * s * (1 - s) ** 2 + 3 * p2 * s ** 2 * (1 - s) + s ** 3;
  return (x) => {
    let lo = 0; let hi = 1;
    for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (at(x1, x2, mid) < x) lo = mid; else hi = mid; }
    return at(y1, y2, (lo + hi) / 2);
  };
}

/** The steepest change of `curve` over `frameMs`, for a fade lasting `durationMs`. */
export function steepestSlice(curve: string, durationMs: number, frameMs: number): number {
  const f = bezier(curve);
  const p = (t: number) => Math.min(1, Math.max(0, t / durationMs));
  let max = 0;
  for (let t = -frameMs; t <= durationMs; t += 0.5) max = Math.max(max, Math.abs(f(p(t + frameMs)) - f(p(t))));
  return max;
}

export function frameBound(frameMs: number): number {
  let max = 0;
  for (const c of CURVES) for (const d of FADES_MS) max = Math.max(max, steepestSlice(c, d, frameMs));
  return max;
}
