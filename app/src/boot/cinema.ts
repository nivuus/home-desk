/** Cinema mode on a mounted screen: the `home_desk/ambient` subscription and the three cinema
 *  views (`cinema.ts` decides which). `dessiner()` (`boot/draw.ts`) paints them; the colours
 *  themselves never go through it.
 *
 *  The field is painted once, as a node whose background reads one custom property (`--amb`,
 *  `styles/cinema.css`). Each colour frame then only writes that property on the screen's root:
 *  no render, no motion engine, five times a second. The property is registered as a colour, so
 *  the field crosses from one colour to the next in a CSS transition (`styles/cinema.css`), instead
 *  of stepping. */
import { html } from 'lit';
import { CINEMA } from '../ecran';
import { ambientFrom, ambientColour, type CinemaScreen } from '../cinema';
import { sourceKey } from '../media-choice';
import { ancrerProgression } from '../progression';
import { renderCardFrame, urlSure } from '../rendu/card-frame';
import { rendreNuit } from '../rendu/nuit';
import { closeGuestWifi } from '../rendu/wifi-invites';
import { sourceFrame } from '../cards/media';
import { posterOf } from '../rendu/media';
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
  s.racine.style.setProperty('--amb', ambientColour(s.ambient, CINEMA.sides.get(s.piece.nom)));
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
  const media = sourceFrame(`cinema:${sourceKey(src)}`, src, f, s, false);
  // The media card, grown to the whole frame: its blurred poster fills the screen, the poster
  // itself stands whole in the middle (a background, `contain`: never cropped, never in the
  // tone measure), then a few lines of the summary and the card's own progress and buttons. The
  // summary is Plex's text, shown as sent, in any language and direction; it is a tone box like
  // every text on a poster card, so it reads on the blur without a plate.
  // The sharp poster needs no tones (no text is read on it): it shows from the first paint, while
  // the blurred background waits for its tones like every poster card (`imageToPaint`).
  const poster = posterOf(src);
  const card = {
    ...media,
    className: `${media.className ?? ''} cinema-film-card`,
    middle: html`
      ${poster !== undefined
        ? html`<div class="cinema-affiche" style="background-image:url('${urlSure(poster)}')"></div>`
        : ''}
      ${src.summary
        ? html`<p class="cinema-resume" dir="auto" data-tone-box data-mvt="detail:cinema-resume">${src.summary}</p>`
        : ''}
      ${media.middle}`,
  };
  s.moteur.peindre(html`
    <div class="cinema-film" data-mvt="vue:cinema-film">${renderCardFrame(card)}</div>`);
  // The same after-paint duties as the stack's media card (`afterStackPaint`): the remaining time
  // keeps counting if play resumes before the next paint, and the poster's tones are measured.
  s.ancreProgression = ancrerProgression(src.progression, f.maintenantMs, horlogeMonotone());
  if (card.background.kind === 'image') afterCardPaint(s, card.key, card.background.url, card.tones);
  else afterPlainCardPaint(s, card.key);
}
