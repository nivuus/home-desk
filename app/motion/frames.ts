/** What the person in front of the tablet sees, frame by frame, and the rules it must obey.
 *
 *  Pure functions over the samples taken by `motion/probe.js`, kept apart from the browser so
 *  that each rule is unit tested on frames built by hand (`tests/motion-frames.test.ts`): a rule
 *  that has never been seen failing proves nothing. */

export type Box = { x: number; y: number; w: number; h: number };

/** One element that can show content: a live motion mark or a ghost. `id` is the mark and the
 *  state it shows (`data-mvt|data-mvt-etat`); a ghost carries the id of the mark it was cloned
 *  from. `rank` orders the layers bottom to top; `within` lists the `key`s of the layers this one
 *  is drawn inside. */
export type Layer = {
  key: number; within: number[]; id: string; rank: number; ghost: boolean; opaque: boolean;
  alpha: number; box: Box;
};

export type Sample = {
  t: number;
  viewport: { w: number; h: number };
  layers: Layer[];
  ghosts: number;
  running: number;
};

/** How much of each state a frame shows, from 0 to 1, by id, and which ids the live page still
 *  draws (the others are only on screen through ghosts). */
export type Frame = { t: number; seen: Map<string, number>; live: Set<string> };

const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h);

function intersection(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The share of `of` that `by` covers. */
const coverage = (by: Box, of: Box) => (area(of) === 0 ? 0 : intersection(by, of) / area(of));

/** How visible each layer is: its own opacity, the share of it inside the viewport, and what the
 *  opaque GHOSTS stacked above it leave of it. Ids shown by several layers keep the most visible
 *  one: the same state drawn twice is not seen twice as much.
 *
 *  Only ghosts cover: a ghost is the engine laying an old state over the screen, which is what
 *  makes a state vanish and come back. Two live elements overlapping are two tiles crossing in
 *  flight — movement, not a state shown twice — and a layer is never covered by its own content
 *  (a card by its buttons, a ghost of a view by the marks inside it). */
export function frameOf(s: Sample): Frame {
  const screen: Box = { x: 0, y: 0, w: s.viewport.w, h: s.viewport.h };
  const layers = [...s.layers].sort((a, b) => a.rank - b.rank);
  const seen = new Map<string, number>();
  layers.forEach((l, i) => {
    let w = l.alpha * coverage(screen, l.box);
    for (const above of layers.slice(i + 1)) {
      if (above.ghost && above.opaque && !above.within.includes(l.key)) {
        w *= 1 - above.alpha * coverage(above.box, l.box);
      }
    }
    seen.set(l.id, Math.max(seen.get(l.id) ?? 0, w));
  });
  return { t: s.t, seen, live: new Set(s.layers.filter((l) => !l.ghost).map((l) => l.id)) };
}

export type Comeback = { id: string; fellAt: number; cameBackAt: number; low: number; high: number };

/** The screen never goes back. A state is REPLACED once it is on screen while the live page no
 *  longer draws it — its mark shows another state, or is gone; a state first seen through a ghost
 *  was replaced before the recording began. From then on, once it has faded by `delta` from its
 *  highest point, it must not come back by `delta` from its lowest: an earlier state uncovered on
 *  screen (a newer ghost dissolving over an older one), or the layout itself going back (two
 *  blocks taking turns). Both are the flicker the tablets showed.
 *
 *  A replaced state may still rise before it falls: a swap already crossing towards it goes on
 *  while the next one starts, which moves the screen forward. A live state is never judged: one
 *  passing under a ghost in flight is moving, not going back. A scenario whose INPUT goes back to
 *  an earlier state cannot be judged by this rule. */
export function comebacks(frames: Frame[], delta = 0.15): Comeback[] {
  const ids = new Set(frames.flatMap((f) => [...f.seen.keys()]));
  const found: Comeback[] = [];
  for (const id of ids) {
    let replaced = false; let peak = 0; let low = Infinity; let fellAt = NaN;
    for (const f of frames) {
      const v = f.seen.get(id) ?? 0;
      if (!replaced) {
        if (f.live.has(id)) { peak = v; continue; }
        // Seen, but not drawn live: only a ghost shows it, and ghosts only show older states.
        if (v === 0) continue;
        replaced = true;
      }
      if (Number.isNaN(fellAt)) {
        peak = Math.max(peak, v);
        if (v <= peak - delta) { fellAt = f.t; low = v; }
        continue;
      }
      low = Math.min(low, v);
      if (v >= low + delta) { found.push({ id, fellAt, cameBackAt: f.t, low, high: v }); break; }
    }
  }
  return found;
}

export type Jump = { id: string; at: number; from: number; to: number };

/** Nothing appears or vanishes at once: between two frames, no state's visibility changes by more
 *  than `bound` — what the grammar's steepest fades can move in one frame (`motion/bound.ts`). */
export function jumps(frames: Frame[], bound: number): Jump[] {
  const found: Jump[] = [];
  for (let i = 1; i < frames.length; i++) {
    const ids = new Set([...frames[i - 1].seen.keys(), ...frames[i].seen.keys()]);
    for (const id of ids) {
      const from = frames[i - 1].seen.get(id) ?? 0;
      const to = frames[i].seen.get(id) ?? 0;
      if (Math.abs(to - from) > bound) found.push({ id, at: frames[i].t, from, to });
    }
  }
  return found;
}

/** Readable dump of one id's visibility over time, for failure messages. */
export function trace(frames: Frame[], id: string): string {
  return frames.map((f) => `${Math.round(f.t)}:${(f.seen.get(id) ?? 0).toFixed(2)}`).join(' ');
}
