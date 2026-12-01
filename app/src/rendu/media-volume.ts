/** The volume row of the media card: a speaker, a thin bar the finger slides, the level.
 *
 *  The slide is relative (`stack/slide-bar.ts`): the bar's full width is the full scale and the
 *  finger's travel moves the level from where it was, so a tap never changes it. The row owns its
 *  gesture (`OWN_GESTURE_ATTR`): a contact that starts on it never swipes the card stack.
 *
 *  Two kinds of player, never mixed (spec 2026-10-23, "Volume"):
 *  - it publishes `volume_level` (bit `VOLUME_SET`): the level follows the finger AT ONCE (before
 *    Home Assistant answers, through a repaint), `volume_set` goes out at most every
 *    `THROTTLE_MS` while sliding, and the final level once on release;
 *  - it only steps (`VOLUME_STEP`, no level): each twentieth of the width the finger crosses is
 *    one `volume_up`/`volume_down`, and NO level is shown — never a gauge filled at an invented
 *    value. A slide counts from the middle of the scale, so one slide reaches ten steps either way.
 *  A settable player that publishes no level gets no row at all: sliding from an unknown level
 *  would invent one. */
import { html, type TemplateResult } from 'lit';
import type { SourceResolue } from '../media';
import { slideBar, type SlideHandlers } from '../stack/slide-bar';
import { icone } from './icones';
import { minuteurFnParDefaut } from '../minuteurs';

type Act = (domain: string, service: string, entity: string, data?: Record<string, unknown>) => void;

/** Steps per full scale: the level moves and snaps by whole 5 % steps. */
const GRID = 20;

/** One step up or down, snapped to the 5 % grid and clamped to [0, 1]. Snapping (not adding)
 *  keeps a level set elsewhere (42 %) from drifting off the grid forever, and the integer
 *  division leaves no float artefact (0.1 + 0.05 is 0.15000000000000002). */
export function stepVolume(level: number, direction: 1 | -1): number {
  const grid = level * GRID;
  // A level already on the grid moves one whole step; one between two steps lands on the next
  // one in the asked direction. The epsilon absorbs the float error of `level * GRID`.
  const next = direction > 0 ? Math.floor(grid + 1e-9) + 1 : Math.ceil(grid - 1e-9) - 1;
  return Math.min(GRID, Math.max(0, next)) / GRID;
}

/** The least time between two `volume_set` while the finger slides: a player (and the network
 *  to it) is never flooded, and the level still follows within a fraction of a second. Same
 *  cadence as the other continuous gestures (`geste.ts`, `INTERVALLE_MIN_MS`). */
const THROTTLE_MS = 150;

/** How long a released level waits for Home Assistant to reach it before the published level
 *  takes over again: a refused or clamped change must not leave an invented level on screen. */
export const PENDING_MS = 3000;

/** The level asked for, per entity, while the finger slides and then while Home Assistant has
 *  not reached it. The RENDER shows `level`, so a late echo of an intermediate value
 *  (every `volume_set` comes back as a state change and a redraw) never moves the shown level
 *  backwards, and the next slide starts from it. `sent`/`sentAt`: the last level sent and when
 *  (`sentAt` null: nothing sent by this entry yet). */
type Pending = {
  level: number; sliding: boolean; sent: number; sentAt: number | null;
  expiry?: ReturnType<typeof setTimeout>;
};
const pending = new Map<string, Pending>();

/** What the row shows: the pending level while sliding, or after the release until Home
 *  Assistant publishes it (then the published level again, so a later change made elsewhere
 *  shows at once) or until `PENDING_MS` runs out. */
function shownLevel(entity: string, published: number): number {
  const p = pending.get(entity);
  if (p === undefined) return published;
  if (!p.sliding && Math.abs(p.level - published) < 1e-6) {
    clearTimeout(p.expiry);
    pending.delete(entity);
    return published;
  }
  return p.level;
}

/** The slide in progress, at most one: one finger on one card (like the camera's `shown`,
 *  `cards/printer-camera.ts`). It is kept here, not in the handlers, because every move repaints
 *  and a repaint installs new handlers; and it names the player the slide STARTED on, because a
 *  repaint may hand the same track to another player mid-slide (another source took the card):
 *  the rest of the slide must neither be sent to that one nor strand the first one's level.
 *  - `level`: a settable player, its `pending` entry, and the trailing send armed while a level
 *    waits for the throttle window to close;
 *  - `steps`: a step-only player, the steps already sent by this slide. */
type Slide =
  | { kind: 'level'; entity: string; p: Pending; trailing?: ReturnType<typeof setTimeout> }
  | { kind: 'steps'; entity: string; sent: number };
/* ONE record for the whole screen: it assumes one volume bar on screen, which holds because a
   screen shows one media card (the stack shows one card at a time) and one finger slides it. */
let slide: Slide | null = null;

/** Where a step-only slide starts on its 0..1 scale: the middle, so it can go both ways. Its
 *  value is only a measure of the finger's travel, turned into whole steps; it is never shown. */
const STEP_ORIGIN = 0.5;

/** A settable player's slide starts from the level on screen: a level still pending, or the
 *  published one. */
function startLevel(entity: string, published: number): Slide {
  let p = pending.get(entity);
  if (p !== undefined) {
    clearTimeout(p.expiry);
    p.sliding = true;
  } else {
    p = { level: published, sliding: true, sent: published, sentAt: null };
    pending.set(entity, p);
  }
  return { kind: 'level', entity, p };
}

/** The handlers of a volume track. Only `start` belongs to the render that saw the contact;
 *  the moves and the end act on `slide`, whichever render's handlers receive them. */
function bar(start: () => Slide, act: Act, repaint: () => void, now: () => number,
  minuteurFn: typeof setTimeout): SlideHandlers {
  const send = (s: Slide & { kind: 'level' }, level: number): void => {
    clearTimeout(s.trailing);
    s.trailing = undefined;
    s.p.sent = level;
    s.p.sentAt = now();
    act('media_player', 'volume_set', s.entity, { volume_level: level });
  };
  /** A level held back by the throttle goes out when its window closes, so a finger that pauses
   *  hears the level it sees without having to move or lift. */
  const trail = (s: Slide & { kind: 'level' }, waitMs: number): void => {
    if (s.trailing !== undefined) return;
    s.trailing = minuteurFn(() => {
      s.trailing = undefined;
      if (slide === s && s.p.level !== s.p.sent) send(s, s.p.level);
    }, waitMs);
  };
  return slideBar({
    step: 1 / GRID,
    start: () => {
      slide = start();
      return slide.kind === 'level' ? slide.p.level : STEP_ORIGIN;
    },
    onMove: (v) => {
      const s = slide;
      if (s === null) return;
      if (s.kind === 'steps') {
        const target = Math.round((v - STEP_ORIGIN) * GRID);
        const service = target > s.sent ? 'volume_up' : 'volume_down';
        for (let i = 0; i < Math.abs(target - s.sent); i++) act('media_player', service, s.entity);
        s.sent = target;
        return;
      }
      s.p.level = v;
      if (v !== s.p.sent) {
        const waitMs = s.p.sentAt === null ? 0 : THROTTLE_MS - (now() - s.p.sentAt);
        if (waitMs <= 0) send(s, v);
        else trail(s, waitMs);
      }
      repaint();
    },
    onEnd: (v) => {
      const s = slide;
      slide = null;
      if (s === null || s.kind === 'steps') return;
      clearTimeout(s.trailing);
      s.trailing = undefined;
      const { entity, p } = s;
      p.sliding = false;
      p.level = v;
      if (v !== p.sent) send(s, v);
      if (p.sentAt === null) {
        // A tap, or a slide that changed nothing: nothing was asked, nothing waits for HA.
        if (pending.get(entity) === p) pending.delete(entity);
      } else {
        p.expiry = setTimeout(() => {
          if (pending.get(entity) === p) pending.delete(entity);
          repaint();
        }, PENDING_MS);
      }
      repaint();
    },
  }, minuteurFn);
}

const percent = (level: number): string => `${Math.round(level * 100)}\u00a0%`;

/** The track takes the finger: its width is the full scale (`slideBar` measures it). */
function track(h: SlideHandlers, level: boolean): TemplateResult {
  return html`<div class="media-vol-piste"
    @pointerdown=${h.onpointerdown} @pointermove=${h.onpointermove}
    @pointerup=${h.onpointerup} @pointercancel=${h.onpointercancel}
    >${level ? html`<div class="media-vol-plein"></div><div class="media-vol-pouce"></div>` : ''}</div>`;
}

/* `data-own-gesture` is `OWN_GESTURE_ATTR` (`stack/slide-bar.ts`), written out because lit binds
   no attribute NAME; the tests read it through the constant. It sits on the whole row, so a
   finger that lands on the speaker or the level next to the bar does not swipe the card either.
   The motion mark sits on the row too (like `detail:media-progression`), so the speaker, the bar
   and the level enter and leave as one detail; a slide moves no marked element. */
/* The speaker is drawn straight on the poster, so it is a tone box like a text: the tones are
   computed for the pixels under it and the render check measures it at the text's 5:1. */
const speaker = html`<span class="media-vol-icone" data-tone-box>${icone('volume')}</span>`;

export function volumeRow(
  v: SourceResolue['volume'], act: Act, repaint: () => void,
  // Injectable like `geste.ts`'s clock: the throttle measures its window with it.
  now: () => number = Date.now,
  // Injectable like `slideBar`'s: the trailing send and the slide's safety net.
  minuteurFn: typeof setTimeout = minuteurFnParDefaut,
): TemplateResult | '' {
  if (v === undefined) return '';
  if (v.parPas) {
    return html`<div class="media-volume" data-own-gesture data-mvt="detail:volume">
      ${speaker}${track(bar(() => ({ kind: 'steps', entity: v.entite, sent: 0 }),
        act, repaint, now, minuteurFn), false)}
    </div>`;
  }
  if (v.niveau === undefined) return '';
  const published = v.niveau;
  const level = shownLevel(v.entite, published);
  return html`<div class="media-volume" data-own-gesture data-mvt="detail:volume" style="--niveau:${level}">
    ${speaker}${track(bar(() => startLevel(v.entite, published),
      act, repaint, now, minuteurFn), true)}
    <div class="media-niveau-texte" data-tone-box>${percent(level)}</div>
  </div>`;
}
