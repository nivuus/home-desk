// @vitest-environment jsdom
/** The seek target's life after the finger (`rendu/media-progress.ts`): where a slide starts,
 *  when a released target gives way to Home Assistant, and what a track change does to it. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'lit';
import { progressRow, GLISSE_ATTR, SEEK_TOLERANCE_S } from '../src/rendu/media-progress';
import { PENDING_MS } from '../src/rendu/media-volume';
import type { SourceResolue } from '../src/media';

type Progress = NonNullable<SourceResolue['progression']>;
const TRACK: Progress = { position: 61, duree: 245, avance: false, entite: 'media_player.plex', peutChercher: true };

let hote: HTMLElement;
let act: ReturnType<typeof vi.fn>;
/** The monotonic clock the row reads, moved by the tests. */
let clock = 0;
/** What Home Assistant publishes now; every repaint renders it. */
let shown: Progress = TRACK;

function draw(p: Progress = shown): HTMLElement {
  shown = p;
  render(progressRow(p, 0, act, () => draw(), () => clock), hote);
  return hote.querySelector<HTMLElement>('.media-progression')!;
}
const piste = () => {
  const el = hote.querySelector<HTMLElement>('.media-seek-piste')!;
  el.getBoundingClientRect = () => ({ width: 2450 } as DOMRect);   // 10 px = 1 s of the track
  return el;
};
const ev = (type: string, x: number) => new PointerEvent(type, { clientX: x, clientY: 20, pointerId: 1 });
/** A slide of `seconds` of the track, released. */
function seek(seconds: number) {
  const dx = seconds * 10;
  piste().dispatchEvent(ev('pointerdown', 100));
  piste().dispatchEvent(ev('pointermove', 100 + dx));
  piste().dispatchEvent(ev('pointerup', 100 + dx));
}
const elapsed = () => hote.querySelector('.media-ecoule')!.textContent;

beforeEach(() => {
  vi.useFakeTimers();
  hote = document.createElement('div');
  act = vi.fn();
  clock = 0;
  shown = TRACK;
  draw();
});
afterEach(() => {
  vi.advanceTimersByTime(PENDING_MS);   // no target survives into the next test
  vi.useRealTimers();
});

describe('seek bar', () => {
  it('starts from the live position at touch-down, not the published one', () => {
    draw({ ...TRACK, avance: true });
    clock = 2000;                        // 2 s of playback since the render
    seek(10);
    expect(act.mock.calls).toEqual([['media_player', 'media_seek', 'media_player.plex', { seek_position: 73 }]]);
  });

  it('a released target stays until Home Assistant publishes a position near it', () => {
    seek(30);                            // 61 → 91 s
    expect(draw().hasAttribute(GLISSE_ATTR)).toBe(true);
    // The same publication as before the seek is not an answer, even near the target.
    expect(elapsed()).toBe('1:31');
    // A new publication far from the target (the old position again) is not one either.
    draw({ ...TRACK, position: 62 });
    expect(elapsed()).toBe('1:31');
    // Near it: the published position takes over, and the tick may move the row again.
    const row = draw({ ...TRACK, position: 91 + SEEK_TOLERANCE_S - 1 });
    expect(row.hasAttribute(GLISSE_ATTR)).toBe(false);
    expect(elapsed()).toBe('1:35');
  });

  it('a short seek is not taken as reached by the publication it started from', () => {
    seek(3);                             // 61 → 64 s: the old position is within the tolerance
    expect(draw().hasAttribute(GLISSE_ATTR)).toBe(true);
    expect(elapsed()).toBe('1:04');
  });

  it('a refused seek gives way to the published position after PENDING_MS', () => {
    seek(30);
    vi.advanceTimersByTime(PENDING_MS - 1);
    expect(elapsed()).toBe('1:31');
    vi.advanceTimersByTime(1);
    expect(elapsed()).toBe('1:01');
    expect(draw().hasAttribute(GLISSE_ATTR)).toBe(false);
  });

  it('a slide resumes from a target still waiting, and a tap keeps it waiting', () => {
    seek(30);
    seek(10);                            // from 91 s, not from 61 s
    expect(act.mock.lastCall).toEqual(['media_player', 'media_seek', 'media_player.plex', { seek_position: 101 }]);
    piste().dispatchEvent(ev('pointerdown', 100));
    piste().dispatchEvent(ev('pointerup', 100));
    expect(act).toHaveBeenCalledTimes(2);
    expect(elapsed()).toBe('1:41');
  });

  it('a slide brought back to its start seeks nothing and leaves no target', () => {
    piste().dispatchEvent(ev('pointerdown', 100));
    piste().dispatchEvent(ev('pointermove', 400));
    expect(elapsed()).toBe('1:31');
    piste().dispatchEvent(ev('pointermove', 100));
    piste().dispatchEvent(ev('pointerup', 100));
    expect(act).not.toHaveBeenCalled();
    expect(draw().hasAttribute(GLISSE_ATTR)).toBe(false);
    expect(elapsed()).toBe('1:01');
  });

  it('a track change under the finger sends nothing and shows no target on the new track', () => {
    draw();
    piste().dispatchEvent(ev('pointerdown', 100));
    piste().dispatchEvent(ev('pointermove', 400));
    const next: Progress = { ...TRACK, position: 5, duree: 300 };
    draw(next);
    expect(elapsed()).toBe('0:05');
    piste().dispatchEvent(ev('pointermove', 500));
    piste().dispatchEvent(ev('pointerup', 500));
    expect(act).not.toHaveBeenCalled();
    expect(draw(next).hasAttribute(GLISSE_ATTR)).toBe(false);
  });

  it('a player without SEEK draws the bare bar', () => {
    const row = draw({ ...TRACK, peutChercher: false });
    expect(hote.querySelector('.media-seek-piste')).toBeNull();
    expect(row.querySelector('.media-barre')).not.toBeNull();
    expect(row.hasAttribute('data-own-gesture')).toBe(false);
  });
});
