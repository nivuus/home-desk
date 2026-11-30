// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, html } from 'lit';
import { stepVolume, volumeRow, PENDING_MS } from '../src/rendu/media-volume';
import { holdRepeat } from '../src/hold-repeat';
import { SEUIL_PX, DELAI_SECOURS_MS } from '../src/geste';
import { OWN_GESTURE_ATTR } from '../src/stack/slide-bar';

describe('stepVolume', () => {
  it('stepVolume clamps at both ends and snaps to 5 %', () => {
    expect(stepVolume(0.98, 1)).toBe(1);
    expect(stepVolume(0.03, -1)).toBe(0);
    expect(stepVolume(0.42, 1)).toBe(0.45);
    expect(stepVolume(1, 1)).toBe(1);
    expect(stepVolume(0, -1)).toBe(0);
    expect(stepVolume(0.4, -1)).toBe(0.35);
  });

  it('never returns a float artefact', () => {
    // 0.1 + 0.05 is 0.15000000000000002 in binary floating point.
    expect(stepVolume(0.1, 1)).toBe(0.15);
    expect(stepVolume(0.7, 1)).toBe(0.75);
  });
});

describe('holdRepeat', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const OPTS = { delayMs: 400, everyMs: 200 };
  const ev = (type: string, id = 1) => new PointerEvent(type, { pointerId: id, bubbles: true });

  it('fires nothing before the delay, then once at the delay and every step after', () => {
    const el = document.body.appendChild(document.createElement('div'));
    const fire = vi.fn();
    const stop = holdRepeat(el, fire, OPTS, 1);
    vi.advanceTimersByTime(399);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1 + 200 * 3);
    expect(fire).toHaveBeenCalledTimes(4);
    stop();
    vi.advanceTimersByTime(2000);
    expect(fire).toHaveBeenCalledTimes(4);
  });

  it('hold repeat stops on its pointer\'s release (bubbling to the document), cancel and leave', () => {
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      const el = document.body.appendChild(document.createElement('div'));
      const fire = vi.fn();
      holdRepeat(el, fire, OPTS, 1);
      vi.advanceTimersByTime(600);
      const before = fire.mock.calls.length;
      expect(before, type).toBeGreaterThan(1);
      el.dispatchEvent(ev(type));
      vi.advanceTimersByTime(2000);
      expect(fire.mock.calls.length, type).toBe(before);
    }
  });

  it('another pointer\'s end events never end the hold', () => {
    const el = document.body.appendChild(document.createElement('div'));
    const fire = vi.fn();
    const end = vi.fn();
    holdRepeat(el, fire, OPTS, 1, end);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) el.dispatchEvent(ev(type, 9));
    vi.advanceTimersByTime(600);
    expect(fire).toHaveBeenCalledTimes(2);
    expect(end).not.toHaveBeenCalled();
    el.dispatchEvent(ev('pointerup', 1));
    expect(end).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('a release before the delay repeats nothing (the single step is the tap\'s, `cardPress`)', () => {
    const el = document.body.appendChild(document.createElement('div'));
    const fire = vi.fn();
    holdRepeat(el, fire, OPTS, 1);
    el.dispatchEvent(ev('pointerup'));
    vi.advanceTimersByTime(2000);
    expect(fire).not.toHaveBeenCalled();
  });

  it('a hold whose button leaves the DOM stops, and ends', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const fire = vi.fn();
    const end = vi.fn();
    holdRepeat(el, fire, OPTS, 1, end);
    vi.advanceTimersByTime(600);
    const before = fire.mock.calls.length;
    el.remove();                       // re-rendered away: it will never see its pointerup
    vi.advanceTimersByTime(2000);
    expect(fire.mock.calls.length).toBe(before);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('a release anywhere in the document, or a lost capture, ends the hold', () => {
    for (const [target, type] of [['document', 'pointerup'], ['document', 'pointercancel'],
                                  ['el', 'lostpointercapture']] as const) {
      const el = document.createElement('div');
      document.body.appendChild(el);
      const fire = vi.fn();
      const end = vi.fn();
      holdRepeat(el, fire, OPTS, 1, end);
      (target === 'document' ? document : el).dispatchEvent(ev(type));
      vi.advanceTimersByTime(2000);
      expect(fire, `${target} ${type}`).not.toHaveBeenCalled();
      expect(end, `${target} ${type}`).toHaveBeenCalledTimes(1);
      el.remove();
    }
  });
});

/** The volume bar under the finger: the track is 400 px wide, so 20 px of travel is one 5 % step. */
const W = 400;
const STEP = W / 20;
const pe = (type: string, x: number, y = 100, id = 1): PointerEvent =>
  new PointerEvent(type, { clientX: x, clientY: y, pointerId: id, bubbles: true });

/** A tiny screen: `published` is what Home Assistant says, `repaint` re-renders like `dessiner`,
 *  `clock.t` is the throttle's clock. */
function mount(entity: string, published: number | undefined, parPas = false, width = W) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const state = { published };
  const clock = { t: 1_000_000 };
  const act = vi.fn();
  const repaint = (): void => {
    render(html`${volumeRow({ entite: entity, niveau: state.published, parPas }, act, repaint,
      () => clock.t)}`, host);
  };
  repaint();
  const track = (): HTMLElement => {
    const el = host.querySelector<HTMLElement>('.media-vol-piste')!;
    el.getBoundingClientRect = () => ({ width } as DOMRect);
    return el;
  };
  const shown = () => host.querySelector('.media-niveau-texte')?.textContent;
  const niveau = () => host.querySelector<HTMLElement>('.media-volume')!.style.getPropertyValue('--niveau');
  /** Down at x = 100, moves to each `100 + dx` (one clock step of `everyMs` apart), no release. */
  const slide = (dxs: number[], everyMs = 200) => {
    track().dispatchEvent(pe('pointerdown', 100));
    for (const dx of dxs) { clock.t += everyMs; track().dispatchEvent(pe('pointermove', 100 + dx)); }
  };
  const release = (dx: number) => track().dispatchEvent(pe('pointerup', 100 + dx));
  const sent = () => act.mock.calls.map((c) => [c[1], c[3]?.volume_level]);
  return { host, state, clock, act, repaint, track, shown, niveau, slide, release, sent };
}

describe('volumeRow: a settable player, a thin bar the finger slides', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.advanceTimersByTime(PENDING_MS + DELAI_SECOURS_MS); vi.useRealTimers(); });

  it('shows a speaker, a track with its fill and thumb, and the level; the row owns its gesture', () => {
    const m = mount('media_player.render', 0.17);
    const row = m.host.querySelector<HTMLElement>('.media-volume')!;
    expect(row.hasAttribute(OWN_GESTURE_ATTR)).toBe(true);
    expect(row.getAttribute('data-mvt')).toBe('detail:volume');
    expect(row.querySelector('.media-vol-icone svg')).not.toBeNull();
    expect(row.querySelector('.media-vol-piste .media-vol-plein')).not.toBeNull();
    expect(row.querySelector('.media-vol-piste .media-vol-pouce')).not.toBeNull();
    expect(m.shown()).toBe('17\u00a0%');
    expect(m.niveau()).toBe('0.17');
    expect(row.querySelector('.media-pas')).toBeNull();
  });

  it('a quarter of the width from 0.17 shows 0.40 at once and sends it', () => {
    const m = mount('media_player.quarter', 0.17);
    m.slide([W / 4]);
    expect(m.shown()).toBe('40\u00a0%');
    expect(m.niveau()).toBe('0.4');
    expect(m.sent()).toEqual([['volume_set', 0.4]]);
    m.release(W / 4);
    expect(m.sent()).toEqual([['volume_set', 0.4]]);   // the release adds nothing: 0.4 was sent
  });

  it('sends at most once per 150 ms while sliding, and the final value once on release', () => {
    const m = mount('media_player.throttle', 0.2);
    m.slide([STEP, 2 * STEP, 3 * STEP, 4 * STEP], 50);   // 0.25 at t, 0.3 at +50, 0.35 at +100, 0.4 at +150
    expect(m.sent()).toEqual([['volume_set', 0.25], ['volume_set', 0.4]]);
    m.clock.t += 10;
    m.track().dispatchEvent(pe('pointermove', 100 + 5 * STEP));   // 0.45, 10 ms later: held back
    expect(m.shown()).toBe('45\u00a0%');
    expect(m.act).toHaveBeenCalledTimes(2);
    m.release(5 * STEP);
    expect(m.sent()).toEqual([['volume_set', 0.25], ['volume_set', 0.4], ['volume_set', 0.45]]);
  });

  it('a slide back to the start within the throttle still sends the start on release', () => {
    const m = mount('media_player.back', 0.4);
    m.slide([STEP, 0], 50);                      // 0.45 sent, 0.4 held back
    m.release(0);
    expect(m.sent()).toEqual([['volume_set', 0.45], ['volume_set', 0.4]]);
  });

  it('a tap, or a vertical slide, sends nothing and keeps the level', () => {
    const m = mount('media_player.tap', 0.4);
    m.track().dispatchEvent(pe('pointerdown', 100));
    m.track().dispatchEvent(pe('pointerup', 102));
    m.track().dispatchEvent(pe('pointerdown', 100, 100));
    m.track().dispatchEvent(pe('pointermove', 100, 100 + SEUIL_PX * 3));
    m.track().dispatchEvent(pe('pointerup', 100, 100 + SEUIL_PX * 3));
    expect(m.act).not.toHaveBeenCalled();
    expect(m.shown()).toBe('40\u00a0%');
    m.state.published = 0.2;                     // changed elsewhere: shows at once
    m.repaint();
    expect(m.shown()).toBe('20\u00a0%');
  });

  it('off the grid, a vertical slide past the threshold sends nothing and keeps the level', () => {
    const m = mount('media_player.off-grid-vertical', 0.17);
    m.track().dispatchEvent(pe('pointerdown', 100, 100));
    m.track().dispatchEvent(pe('pointermove', 101, 100 + SEUIL_PX * 3));
    m.track().dispatchEvent(pe('pointerup', 101, 100 + SEUIL_PX * 3));
    expect(m.act).not.toHaveBeenCalled();
    expect(m.shown()).toBe('17\u00a0%');
  });

  it('off the grid, a horizontal drift past the threshold but under half a step sends nothing', () => {
    // 600 px wide: half a step is 15 px, more than the threshold.
    const m = mount('media_player.off-grid-drift', 0.17, false, 600);
    m.slide([SEUIL_PX + 2]);
    m.release(SEUIL_PX + 2);
    expect(m.act).not.toHaveBeenCalled();
    expect(m.shown()).toBe('17\u00a0%');
  });

  it('a finger that pauses inside the throttle gets its level sent when the window closes', () => {
    const m = mount('media_player.trailing', 0.2);
    m.slide([STEP, 2 * STEP], 50);               // 0.25 sent, 0.3 held back 50 ms later
    expect(m.sent()).toEqual([['volume_set', 0.25]]);
    m.clock.t += 100;
    vi.advanceTimersByTime(100);                 // the window closes 150 ms after the first send
    expect(m.sent()).toEqual([['volume_set', 0.25], ['volume_set', 0.3]]);
    vi.advanceTimersByTime(1000);
    m.release(2 * STEP);                         // 0.3 already sent: nothing more
    expect(m.act).toHaveBeenCalledTimes(2);
  });

  it('a release inside the window cancels the trailing send: the release sends once', () => {
    const m = mount('media_player.trailing-release', 0.2);
    m.slide([STEP, 2 * STEP], 50);
    m.release(2 * STEP);
    vi.advanceTimersByTime(1000);
    expect(m.sent()).toEqual([['volume_set', 0.25], ['volume_set', 0.3]]);
  });

  it('an echo of an intermediate value does not move the shown level back, nor lose the drag', () => {
    const m = mount('media_player.echo', 0.2);
    m.slide([STEP, 4 * STEP]);                   // 0.25 then 0.4, both sent
    m.state.published = 0.25;                    // HA echoes the first, late
    m.repaint();
    expect(m.shown()).toBe('40\u00a0%');
    m.clock.t += 200;
    m.track().dispatchEvent(pe('pointermove', 100 + 6 * STEP));
    expect(m.sent()[m.sent().length - 1]).toEqual(['volume_set', 0.5]);
    m.release(6 * STEP);
    m.state.published = 0.4;                     // the second echo, after the release
    m.repaint();
    expect(m.shown()).toBe('50\u00a0%');
  });

  it('a refused change falls back to the published level after PENDING_MS', () => {
    const m = mount('media_player.refused', 0.17);
    m.slide([W / 4]);
    m.release(W / 4);
    m.repaint();                                 // HA republishes 0.17: refused
    expect(m.shown()).toBe('40\u00a0%');
    vi.advanceTimersByTime(PENDING_MS);
    expect(m.shown()).toBe('17\u00a0%');
    expect(m.niveau()).toBe('0.17');
  });

  it('once HA reaches the target, its later values show at once', () => {
    const m = mount('media_player.reaches', 0.2);
    m.slide([4 * STEP]);
    m.release(4 * STEP);
    m.state.published = 0.4;
    m.repaint();
    m.state.published = 0.1;                     // someone else turns it down
    m.repaint();
    expect(m.shown()).toBe('10\u00a0%');
  });

  it('a second slide before HA answers starts from the level asked, not the stale one', () => {
    const m = mount('media_player.again', 0.2);
    m.slide([4 * STEP]);
    m.release(4 * STEP);                         // 0.4 asked, HA still says 0.2
    m.slide([STEP]);
    expect(m.sent()[m.sent().length - 1]).toEqual(['volume_set', 0.45]);
    m.release(STEP);
  });

  it('a release that never comes ends the slide at the safety delay; the level then falls back', () => {
    const m = mount('media_player.lost-up', 0.2);
    m.slide([STEP, 2 * STEP], 50);               // 0.25 sent, 0.3 held back
    vi.advanceTimersByTime(DELAI_SECOURS_MS);
    expect(m.sent()).toEqual([['volume_set', 0.25], ['volume_set', 0.3]]);
    vi.advanceTimersByTime(PENDING_MS);
    expect(m.shown()).toBe('20\u00a0%');
  });
});

describe('volumeRow: a slide belongs to the player it started on', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.advanceTimersByTime(PENDING_MS + DELAI_SECOURS_MS); vi.useRealTimers(); });

  it('a repaint onto another player mid-slide neither sends to it nor strands the first level', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const act = vi.fn();
    const row = (entite: string, niveau: number) => render(html`${volumeRow(
      { entite, niveau, parPas: false }, act, () => {}, () => 0)}`, host);
    const track = () => {
      const el = host.querySelector<HTMLElement>('.media-vol-piste')!;
      el.getBoundingClientRect = () => ({ width: W } as DOMRect);
      return el;
    };
    row('media_player.first', 0.2);
    track().dispatchEvent(pe('pointerdown', 100));
    track().dispatchEvent(pe('pointermove', 100 + 2 * STEP));     // 0.3 to the first player
    row('media_player.second', 0.6);                              // the same track, another player
    track().dispatchEvent(pe('pointermove', 100 + 4 * STEP));
    track().dispatchEvent(pe('pointerup', 100 + 4 * STEP));
    expect(act.mock.calls.map((c) => [c[2], c[3].volume_level])).toEqual([
      ['media_player.first', 0.3], ['media_player.first', 0.4]]);
    vi.advanceTimersByTime(PENDING_MS);
    row('media_player.first', 0.2);                               // HA refused: 0.2 shows again
    expect(host.querySelector('.media-niveau-texte')!.textContent).toBe('20\u00a0%');
  });
});

describe('volumeRow: a step-only player never shows a level', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.advanceTimersByTime(DELAI_SECOURS_MS); vi.useRealTimers(); });

  it('a speaker and a bare track: no fill, no thumb, no percentage', () => {
    const m = mount('media_player.tv-render', undefined, true);
    const row = m.host.querySelector<HTMLElement>('.media-volume')!;
    expect(row.hasAttribute(OWN_GESTURE_ATTR)).toBe(true);
    expect(row.querySelector('.media-vol-icone svg')).not.toBeNull();
    expect(row.querySelector('.media-vol-piste')).not.toBeNull();
    expect(row.querySelector('.media-vol-plein, .media-vol-pouce, .media-niveau-texte')).toBeNull();
    expect(row.style.getPropertyValue('--niveau')).toBe('');
  });

  it('three twentieths of the width send three volume_up', () => {
    const m = mount('media_player.tv-up', undefined, true);
    m.slide([STEP, 2 * STEP, 3 * STEP]);
    m.release(3 * STEP);
    expect(m.sent()).toEqual(Array(3).fill(['volume_up', undefined]));
    expect(m.act.mock.calls.every((c) => c[2] === 'media_player.tv-up' && c.length === 3)).toBe(true);
  });

  it('two twentieths back send two volume_down, even crossed in one move', () => {
    const m = mount('media_player.tv-down', undefined, true);
    m.slide([-2 * STEP]);
    m.release(-2 * STEP);
    expect(m.sent()).toEqual(Array(2).fill(['volume_down', undefined]));
  });

  it('a slide that turns back sends the way back', () => {
    const m = mount('media_player.tv-back', undefined, true);
    m.slide([3 * STEP, STEP]);
    m.release(STEP);
    expect(m.sent()).toEqual([...Array(3).fill(['volume_up', undefined]),
      ...Array(2).fill(['volume_down', undefined])]);
  });

  it('a tap sends nothing, and the next slide counts from zero', () => {
    const m = mount('media_player.tv-tap', undefined, true);
    m.slide([STEP]);
    m.release(STEP);
    m.track().dispatchEvent(pe('pointerdown', 100));
    m.track().dispatchEvent(pe('pointerup', 102));
    m.slide([STEP]);
    m.release(STEP);
    expect(m.sent()).toEqual(Array(2).fill(['volume_up', undefined]));
  });
});
