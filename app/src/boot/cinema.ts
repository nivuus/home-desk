/** Cinema mode on a mounted screen: the `home_desk/ambient` subscription and the three cinema
 *  views (`cinema.ts` decides which). `dessiner()` (`boot/draw.ts`) paints them; the colours
 *  themselves never go through it.
 *
 *  The field is painted once, as a node whose gradient reads five custom properties
 *  (`--amb-0`…`--amb-4`, `styles/cinema.css`). Each colour frame then only writes those
 *  properties on the screen's root: no render, no motion engine, five times a second. The
 *  properties are registered as colours, so the field crosses from one frame to the next in a CSS
 *  transition as long as the integration's period, instead of stepping. */
import { html } from 'lit';
import { CINEMA } from '../ecran';
import { ambientFrom, ambientStops, type CinemaScreen } from '../cinema';
import { sourceKey } from '../media-choice';
import { ancrerProgression } from '../progression';
import { renderCardFrame } from '../rendu/card-frame';
import { rendreNuit } from '../rendu/nuit';
import { closeGuestWifi } from '../rendu/wifi-invites';
import { sourceFrame } from '../cards/media';
import { afterCardPaint, afterPlainCardPaint } from './card-tones';
import { horlogeMonotone } from './constants';
import { reveiller } from './timers';
import type { Frame } from './frame';
import type { ScreenState } from './state';

const AMBIENT = 'home_desk/ambient';

/** Subscribes once for the life of the page (`abonner` replays it on every reconnection). The
 *  integration polls the TV only while `CINEMA.mode` is on: it enforces the gate itself, since
 *  this subscription is never dropped. A frame repaints the screen only when colour comes or
 *  goes (the ambient field or the night screen); otherwise it only moves the colours. */
export function subscribeAmbient(s: ScreenState): void {
  s.cx.abonner({ type: AMBIENT, tv: CINEMA.tv, while_on: CINEMA.mode }, (event) => {
    const had = s.ambient !== null;
    s.ambient = ambientFrom(event);
    writeAmbient(s);
    if ((s.ambient !== null) !== had) s.dessiner();
  });
  // A hidden page writes no colour (the screen is off, nobody sees it): it catches up when shown.
  document.addEventListener('visibilitychange', () => writeAmbient(s));
}

function writeAmbient(s: ScreenState): void {
  if (s.ambient === null || document.hidden) return;
  ambientStops(s.ambient).forEach((colour, i) => s.racine.style.setProperty(`--amb-${i}`, colour));
}

/** Paints the cinema view `shown`. On the field and on the night screen a touch wakes the usual
 *  screen for `RETOUR_MS`, as on the night screen (`reveiller`); on the film card, its own
 *  buttons act (play resumes the film). */
export function paintCinema(s: ScreenState, f: Frame, shown: CinemaScreen): void {
  // Like the night screen: the guest Wi-Fi view shows a password, it is closed, never hidden.
  closeGuestWifi();
  if (shown.view === 'ambient') {
    s.ancreProgression = null;
    writeAmbient(s);
    s.moteur.peindre(html`<div class="cinema-ambient" data-mvt="vue:cinema-ambient" @pointerdown=${() => reveiller(s)}></div>`);
    return;
  }
  if (shown.view === 'night') {
    s.ancreProgression = null;
    s.moteur.peindre(html`${rendreNuit(s.etat, f.maintenant, s.piece, s.horsLigne, () => reveiller(s))}`);
    return;
  }
  const src = shown.source;
  const card = sourceFrame(`cinema:${sourceKey(src)}`, src, f, s, false);
  // The summary is Plex's text, shown as sent, in any language and direction.
  s.moteur.peindre(html`
    <div class="cinema-film" data-mvt="vue:cinema-film">
      ${renderCardFrame(card)}
      ${src.summary ? html`<p class="cinema-resume" dir="auto" data-mvt="detail:cinema-resume">${src.summary}</p>` : ''}
    </div>`);
  // The same after-paint duties as the stack's media card (`afterStackPaint`): the remaining time
  // keeps counting if play resumes before the next paint, and the poster's tones are measured.
  s.ancreProgression = ancrerProgression(src.progression, f.maintenantMs, horlogeMonotone());
  if (card.background.kind === 'image') afterCardPaint(s, card.key, card.background.url, card.tones);
  else afterPlainCardPaint(s, card.key);
}
