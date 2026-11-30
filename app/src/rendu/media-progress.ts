/** The progress row of the media card: an 8 px bar, the elapsed time left, the remaining time
 *  right — and, when the player can seek, a thumb the finger slides to seek.
 *
 *  The slide is relative (`stack/slide-bar.ts`): the bar's full width is the whole track and the
 *  finger's travel moves the position from where it was, in whole seconds, so a tap never seeks.
 *  It starts from the LIVE position at touch-down (the anchor moved on by the monotonic clock,
 *  `progression.ts`), never from the `media_position` Home Assistant published some time ago.
 *  While the finger slides, the bar and the times show the target; ONE `media_seek` goes out on
 *  release, and only when the target differs from where the slide started.
 *
 *  After the release the target stays on screen until Home Assistant publishes a position near
 *  it, or `PENDING_MS` runs out (a refused seek must not leave an invented position): without
 *  it, the bar would jump back to the old position until the player answers. While a target is
 *  shown, the row carries `GLISSE_ATTR` and the per-second tick (`writeProgress`) leaves it alone.
 *
 *  A player without `SEEK`, or a live stream (no duration), gets the bare bar: no thumb, no own
 *  gesture, so a contact on it swipes the card stack as anywhere else. */
import { html, type TemplateResult } from 'lit';
import type { SourceResolue } from '../media';
import { ancrerProgression, fractionAncree, secondesAncrees, type Ancre } from '../progression';
import { slideBar, type SlideHandlers } from '../stack/slide-bar';
import { horlogeMonotone } from '../boot/constants';
import { minuteurFnParDefaut } from '../minuteurs';
import { PENDING_MS } from './media-volume';
import { writeTime } from './minuteur';

type Act = (domain: string, service: string, entity: string, data?: Record<string, unknown>) => void;
type Progress = NonNullable<SourceResolue['progression']>;

/** Set on the progress row while it shows a seek target (sliding, or waiting for Home
 *  Assistant): the per-second tick must not write the live position over it. */
export const GLISSE_ATTR = 'data-glisse';

/** How near the published position must come to the target for the seek to count as reached.
 *  Wider than the drift a playing track builds while waiting (`PENDING_MS`, 3 s), narrow enough
 *  that a seek the player refused (the old position, far away) never passes for reached. */
export const SEEK_TOLERANCE_S = 5;

/** `m:ss`, or `h:mm:ss` from one hour on — whole seconds, rounded down like any player. */
export function formatMediaTime(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** The remaining time carries a true minus sign (U+2212), as in the approved mockup. */
const remaining = (a: Ancre, elapsed: number): string =>
  `−${formatMediaTime(a.duree - Math.floor(elapsed))}`;

/** The per-second tick (`tictacProgression`, `boot/timers.ts`): rewrites the elapsed and
 *  remaining times and, when `moveRail`, the bar — from the SAME anchor at the SAME instant, so
 *  the text and the bar never disagree. The one exception is `?mouvement=aucun` (`moveRail`
 *  false): the times keep moving and the bar waits for the next `dessiner()`. No `lit` render:
 *  the times are written into their existing text nodes (`writeTime`) and the bar through
 *  `--progression` on the progress row; the next `dessiner()` rewrites the exact values anyway.
 *  A row showing a seek target (`GLISSE_ATTR`) is left alone: the target is what it must show. */
export function writeProgress(card: HTMLElement, a: Ancre, horlogeMs: number, moveRail: boolean): void {
  const rail = card.querySelector<HTMLElement>('.media-progression');
  if (rail?.hasAttribute(GLISSE_ATTR)) return;
  const elapsed = secondesAncrees(a, horlogeMs);
  const e = card.querySelector<HTMLElement>('.media-ecoule');
  const r = card.querySelector<HTMLElement>('.media-reste');
  if (e) writeTime(e, formatMediaTime(elapsed));
  if (r) writeTime(r, remaining(a, elapsed));
  if (moveRail && rail) rail.style.setProperty('--progression', String(fractionAncree(a, horlogeMs)));
}

/** The seek target on screen, at most one (one media card, one finger). `fraction` is the
 *  target as a fraction of `duree`; `published` is what Home Assistant had published when the
 *  target was set, so only a NEW publication can count as reaching it. */
type Pending = {
  entity: string; duree: number; fraction: number; sliding: boolean; published: string;
  expiry?: ReturnType<typeof setTimeout>;
};
let pending: Pending | null = null;

/** The slide in progress: the track it started on (a repaint may show another track mid-slide,
 *  which must neither receive this seek nor show its target), its starting value, and whether it
 *  resumed a target still waiting for Home Assistant. Kept here, not in the handlers, because
 *  every move repaints and a repaint installs new handlers. */
type Slide = { entity: string; duree: number; start: number; resumed: boolean };
let slide: Slide | null = null;

const publication = (p: Progress): string => `${p.position}|${p.majLe ?? ''}`;
const sameTrack = (t: { entity: string; duree: number }, p: Progress): boolean =>
  t.entity === p.entite && t.duree === p.duree;

function drop(): void {
  if (pending !== null) clearTimeout(pending.expiry);
  pending = null;
}

/** The target the row shows, or null for the live position. A target of another track is
 *  dropped once no finger holds it; a released one is dropped as soon as Home Assistant
 *  publishes a position near it. `live` is the live position at this render, in seconds. */
function shownTarget(p: Progress, live: number): number | null {
  const t = pending;
  if (t === null) return null;
  if (!sameTrack(t, p)) {
    if (!t.sliding) drop();
    return null;
  }
  if (!t.sliding && publication(p) !== t.published
    && Math.abs(live - t.fraction * t.duree) <= SEEK_TOLERANCE_S) {
    drop();
    return null;
  }
  return t.fraction;
}

/** The handlers of the seek track. `liveFraction` is the live position at touch-down. */
function seekBar(p: Progress, liveFraction: () => number, act: Act, repaint: () => void,
  minuteurFn: typeof setTimeout): SlideHandlers {
  const wait = (t: Pending): void => {
    t.sliding = false;
    clearTimeout(t.expiry);
    t.expiry = minuteurFn(() => {
      if (pending !== t) return;
      pending = null;
      repaint();
    }, PENDING_MS);
  };
  return slideBar({
    // Whole seconds: under half a second of travel nothing moves.
    step: 1 / p.duree,
    start: () => {
      const resumed = pending !== null && sameTrack(pending, p);
      if (resumed) {
        clearTimeout(pending!.expiry);
        pending!.sliding = true;
      } else drop();
      slide = { entity: p.entite, duree: p.duree, start: resumed ? pending!.fraction : liveFraction(), resumed };
      return slide.start;
    },
    onMove: (v) => {
      const s = slide;
      if (s === null || !sameTrack(s, p)) return;
      if (pending === null) {
        pending = { entity: s.entity, duree: s.duree, fraction: v, sliding: true, published: publication(p) };
      } else pending.fraction = v;
      repaint();
    },
    onEnd: (v) => {
      const s = slide;
      slide = null;
      if (s === null) return;
      if (!sameTrack(s, p)) {
        // The track changed under the finger: this target means nothing on the new one.
        drop();
      } else if (v !== s.start && pending !== null) {
        pending.fraction = v;
        act('media_player', 'media_seek', s.entity, { seek_position: Math.round(v * s.duree) });
        wait(pending);
      } else if (s.resumed && pending !== null) {
        // A tap on a target still waiting: it keeps waiting.
        pending.fraction = s.start;
        wait(pending);
      } else drop();   // a tap, or a slide brought back to its start: nothing asked
      repaint();
    },
  }, minuteurFn);
}

/* `data-own-gesture` is `OWN_GESTURE_ATTR` (`stack/slide-bar.ts`), on the whole row like the
   volume's, so a finger that lands on the times next to the bar does not swipe the card either.
   `--progression` lives on the row: the bar reads it, and the one-second tick moves it there. */
export function progressRow(
  p: SourceResolue['progression'],
  // The wall clock of the render (`mediaFrame`): it catches up with the time since Home
  // Assistant read `media_position`, so that the first paint is already right.
  maintenantMs: number,
  act: Act,
  repaint: () => void,
  // The monotonic clock, injectable: the live position at touch-down is read on it.
  horloge: () => number = horlogeMonotone,
  // Injectable like `slideBar`'s: the pending target's expiry and the slide's safety net.
  minuteurFn: typeof setTimeout = minuteurFnParDefaut,
): TemplateResult | '' {
  if (p === undefined) return '';
  const now = horloge();
  const live = ancrerProgression(p, maintenantMs, now);
  if (live === null) return '';
  const target = p.peutChercher ? shownTarget(p, secondesAncrees(live, now)) : null;
  // A target is shown as a frozen anchor: the bar and the times read it like the live one. In
  // whole seconds, the unit it is sought in: `183 / 245 * 245` must not read 3:02.
  const a: Ancre = target === null ? live
    : { secondes: Math.round(target * live.duree), duree: live.duree, avance: false, ancreMs: now };
  const elapsed = secondesAncrees(a, now);
  const bar = p.peutChercher
    ? track(seekBar(p, () => fractionAncree(live, horloge()), act, repaint, minuteurFn))
    : html`<div class="media-barre"><div class="media-barre-plein"></div></div>`;
  return html`<div class="media-progression" style="--progression:${fractionAncree(a, now)}"
    data-mvt="detail:media-progression" ?data-own-gesture=${p.peutChercher}
    ?data-glisse=${target !== null}>
    ${bar}
    <div class="media-temps">
      <span class="media-ecoule" data-tone-box>${formatMediaTime(elapsed)}</span>
      <span class="media-reste" data-tone-box>${remaining(a, elapsed)}</span>
    </div>
  </div>`;
}

/** The track takes the finger: its width is the whole track (`slideBar` measures it). */
function track(h: SlideHandlers): TemplateResult {
  return html`<div class="media-seek-piste"
    @pointerdown=${h.onpointerdown} @pointermove=${h.onpointermove}
    @pointerup=${h.onpointerup} @pointercancel=${h.onpointercancel}
    ><div class="media-seek-plein"></div><div class="media-seek-pouce"></div></div>`;
}
