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
 *  not reached it. Kept by entity, not in the handlers: every move repaints, and a repaint
 *  installs new handlers. The RENDER shows `level`, so a late echo of an intermediate value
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

/** A settable player's bar. */
function settable(act: Act, repaint: () => void, entity: string, published: number,
  now: () => number): SlideHandlers {
  const send = (p: Pending, level: number): void => {
    p.sent = level;
    p.sentAt = now();
    act('media_player', 'volume_set', entity, { volume_level: level });
  };
  return slideBar({
    step: 1 / GRID,
    // The slide starts from the level on screen: a level still pending, or the published one.
    start: () => {
      const p = pending.get(entity);
      if (p !== undefined) {
        clearTimeout(p.expiry);
        p.sliding = true;
        return p.level;
      }
      pending.set(entity, { level: published, sliding: true, sent: published, sentAt: null });
      return published;
    },
    onMove: (v) => {
      const p = pending.get(entity);
      if (p === undefined) return;
      p.level = v;
      if (v !== p.sent && (p.sentAt === null || now() - p.sentAt >= THROTTLE_MS)) send(p, v);
      repaint();
    },
    onEnd: (v) => {
      const p = pending.get(entity);
      if (p === undefined || !p.sliding) return;
      p.sliding = false;
      p.level = v;
      if (v !== p.sent) send(p, v);
      if (p.sentAt === null) {
        // A tap, or a slide that changed nothing: nothing was asked, nothing waits for HA.
        pending.delete(entity);
      } else {
        p.expiry = setTimeout(() => {
          if (pending.get(entity) === p) pending.delete(entity);
          repaint();
        }, PENDING_MS);
      }
      repaint();
    },
  });
}

/** The steps already sent by the slide in progress, per step-only entity (kept out of the
 *  handlers for the same reason as `pending`). */
const stepsSent = new Map<string, number>();

/** Where a step-only slide starts on its 0..1 scale: the middle, so it can go both ways. */
const STEP_ORIGIN = 0.5;

/** A step-only player's bar: the slide's value is only a measure of the finger's travel, turned
 *  into whole steps; it is never shown. */
function stepOnly(act: Act, entity: string): SlideHandlers {
  return slideBar({
    step: 1 / GRID,
    start: () => { stepsSent.set(entity, 0); return STEP_ORIGIN; },
    onMove: (v) => {
      const target = Math.round((v - STEP_ORIGIN) * GRID);
      const done = stepsSent.get(entity) ?? 0;
      const service = target > done ? 'volume_up' : 'volume_down';
      for (let i = 0; i < Math.abs(target - done); i++) act('media_player', service, entity);
      stepsSent.set(entity, target);
    },
    onEnd: () => { stepsSent.delete(entity); },
  });
}

const percent = (level: number): string => `${Math.round(level * 100)} %`;

/** The track takes the finger: its width is the full scale (`slideBar` measures it). */
function track(h: SlideHandlers, level: boolean): TemplateResult {
  return html`<div class="media-vol-piste" data-mvt="detail:volume"
    @pointerdown=${h.onpointerdown} @pointermove=${h.onpointermove}
    @pointerup=${h.onpointerup} @pointercancel=${h.onpointercancel}
    >${level ? html`<div class="media-vol-plein"></div><div class="media-vol-pouce"></div>` : ''}</div>`;
}

/* `data-own-gesture` is `OWN_GESTURE_ATTR` (`stack/slide-bar.ts`), written out because lit binds
   no attribute NAME; the tests read it through the constant. It sits on the whole row, so a
   finger that lands on the speaker or the level next to the bar does not swipe the card either. */
const speaker = html`<span class="media-vol-icone">${icone('volume')}</span>`;

export function volumeRow(
  v: SourceResolue['volume'], act: Act, repaint: () => void,
  // Injectable like `geste.ts`'s clock: the throttle reads it, never a timer.
  now: () => number = Date.now,
): TemplateResult | '' {
  if (v === undefined) return '';
  if (v.parPas) {
    return html`<div class="media-volume" data-own-gesture>
      ${speaker}${track(stepOnly(act, v.entite), false)}
    </div>`;
  }
  if (v.niveau === undefined) return '';
  const level = shownLevel(v.entite, v.niveau);
  return html`<div class="media-volume" data-own-gesture style="--niveau:${level}">
    ${speaker}${track(settable(act, repaint, v.entite, v.niveau, now), true)}
    <div class="media-niveau-texte" data-tone-box>${percent(level)}</div>
  </div>`;
}
