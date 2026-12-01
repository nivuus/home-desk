/** The media card: the only photographic element of the whole application (rule 2 of the
 *  coherence spec — one image on screen, never two, which is what makes it a focal point).
 *
 *  It renders in the shared card frame (`card-frame.ts`): header `<room> · <app>`, title (two
 *  lines at most), subtitle; in the middle zone an 8 px progress bar with elapsed and remaining
 *  times (slid to seek when the player can: `rendu/media-progress.ts`), then the volume row (speaker, a bar the finger slides, level); the transport
 *  (previous and next as ghost icons, play/pause as the one disc) in the frame's three button slots. A row without data is not rendered and
 *  a transport button the player cannot honour leaves its slot empty: the card keeps its size,
 *  it never shows an empty box or a dead button.
 *
 *  Colours (spec 2026-10-23, "Couleurs"): with a readable poster (`ToneState` ready), the poster
 *  covers the whole card untouched — no veil, no reduced opacity, no gradient — and the tones
 *  derived from it (`tones.ts`) colour the text, the discs and the bars. No poster but a known
 *  app: the app's tint (`app-tints.ts`), a flat dark brand colour with tones from the same rules.
 *  Pending, unreadable, or no poster and no known app: theme colours, same layout, same solid
 *  discs (`mediaBackground`). */
import { html, type TemplateResult } from 'lit';
import type { SourceResolue } from '../media';
import { sourceKey } from '../media-choice';
import type { ToneState } from './poster-sampler';
import { renderCardFrame, type CardBackground, type CardButton, type CardFrame } from './card-frame';
import { tintFor, tintTones } from '../app-tints';
import { miniatureFor } from '../youtube-thumb';
import { S } from '../cards/strings';
import { volumeRow } from './media-volume';
import { progressRow } from './media-progress';
import { t } from '../i18n';

/** Filled once by `wireScreen` (`boot/wiring.ts`), same mechanism as `brancherAppui`. */
let agir: (domaine: string, service: string, entite: string, donnees?: Record<string, unknown>) => void =
  () => {};
/** Pins a remote source (by `sourceKey`) so that pausing it from here keeps the card on screen
 *  (`pickSource`, `media-choice.ts`). */
let epingler: (key: string) => void = () => {};
/** Repaints the screen (`dessiner`): the volume and progress rows show a slid value through a
 *  render, never by writing outside lit (`rendu/media-volume.ts`, `rendu/media-progress.ts`). */
let repeindre: () => void = () => {};
export function brancherMedia(fn: typeof agir, pin: (key: string) => void, repaint: () => void = () => {}) {
  agir = fn;
  epingler = pin;
  repeindre = repaint;
}

type Transport = 'precedent' | 'pause' | 'lecture' | 'suivant';
/** Read at render time, in the language of that render. */
const transportLabel = (name: Transport): string =>
  ({ precedent: S().previous, pause: S().pause, lecture: S().play, suivant: S().next })[name];   // policy: allow-fr (icon names)

function transportButton(
  name: Transport, entity: string, service: string, primary: boolean,
  before?: () => void,
): CardButton {
  // The motion key depends on no array index. Previous and next are keyed by their name; pause
  // and play are exclusive in ONE slot, whose node `lit` reuses: keyed apart, the swap read as an
  // exit (cloned from the node already showing the new icon) and an entry — a plain jump.
  // Play and pause share the middle slot: one key, and what it shows as its state.
  const middle = name === 'pause' || name === 'lecture';
  return {
    icon: name, label: transportLabel(name),
    ...(middle ? { mvt: 'detail:tr-middle', state: name } : { mvt: `detail:tr-${name}` }),
    act: () => { before?.(); agir('media_player', service, entity); },
    // Play/pause is the one disc; previous and next are ghost icons on the poster.
    ...(primary ? { primary: true as const } : { ghost: true as const }),
  };
}

function transportButtons(s: SourceResolue, remote: boolean):
  [CardButton?, CardButton?, CardButton?] {
  const t = s.transport;
  if (t === undefined) return [undefined, undefined, undefined];
  // PAUSE and PLAY are two distinct `supported_features` bits (`CAP`, `media.ts`): the pause
  // button only while playing AND `peutPause`, the play button only when stopped AND
  // `peutLecture` — never a button resting on the other capability. Pausing a source of another
  // room pins it, or it would leave the card (paused is not `active`) under the finger.
  const middle = t.enLecture && t.peutPause
    ? transportButton('pause', t.entite, 'media_pause', true,
        remote ? () => epingler(sourceKey(s)) : undefined)
    : !t.enLecture && t.peutLecture ? transportButton('lecture', t.entite, 'media_play', true)
    : undefined;
  return [
    t.peutPrecedent ? transportButton('precedent', t.entite, 'media_previous_track', false) : undefined,
    middle,
    t.peutSuivant ? transportButton('suivant', t.entite, 'media_next_track', false) : undefined,
  ];
}

/** The picture the card shows: the player's own poster, else the YouTube thumbnail once found
 *  (`youtube-thumb.ts`) — asked only when the player gives none. Read by `mediaFrame` for the
 *  background and by the stack card (`cards/media.ts`) for its tones, so both see one picture. */
export function posterOf(s: SourceResolue): string | undefined {
  return s.affiche ?? miniatureFor(s.app, s.titre, s.sousTitre);   // policy: allow-fr (legacy `SourceResolue` fields)
}

/** What the card is drawn on, from the poster and the app alone: the poster when there is one,
 *  else the app's tint when the app is known, else the theme. */
export function mediaBackground(poster: string | undefined, app: string | undefined): CardBackground {
  if (poster !== undefined) return { kind: 'image', url: poster };
  const color = tintFor(app);
  return color !== undefined ? { kind: 'tint', color, tones: tintTones(color) } : { kind: 'theme' };
}

/** The room, then what plays there: the app, or the source's own name when there is no app or
 *  when the title already IS the app (a player with no metadata, whose title fell back on its
 *  `app_name`, `media.ts`): the app is never named twice. Text from Home Assistant, compared
 *  exactly and never translated nor transformed (`dir="auto"` on the label). */
function mediaLabel(s: SourceResolue): string {
  const what = s.app !== undefined && s.app !== s.titre ? s.app : s.nom;
  return s.piece ? `${s.piece}${t().separator}${what}` : what;
}

export function rendreCarteMedia(
  s: SourceResolue, maintenantMs: number, tones: ToneState, remote = false,
): TemplateResult {
  return renderCardFrame(mediaFrame(s, maintenantMs, tones, remote));
}

/** The media card as a stack frame (`rendu/stack.ts`); `rendreCarteMedia` draws it alone. */
export function mediaFrame(
  s: SourceResolue,
  // The wall clock, passed in and never read implicitly: it catches up with the time elapsed
  // since Home Assistant read `media_position`, so that the FIRST paint is already right; the
  // tick then moves the bar on the monotonic clock (see `progression.ts`).
  maintenantMs: number,
  tones: ToneState,
  /** The source plays in another room (`pickSource`): pausing it pins it. */
  remote = false,
): CardFrame {
  // The whole block is keyed `bloc:media`: a new track is a CONTENT CHANGE under the same key
  // (a mutation the engine crosses), never an exit plus an entry. `data-mvt-etat` carries the
  // title, folded back on `s.nom` for a player that publishes no metadata.
  return {
    key: `media:${sourceKey(s)}`,
    className: 'media',
    label: mediaLabel(s),
    title: s.titre,
    ...(s.sousTitre ? { subtitle: s.sousTitre } : {}),
    middle: html`${progressRow(s.progression, maintenantMs, agir, () => repeindre())}${volumeRow(s.volume, agir, () => repeindre())}`,
    buttons: transportButtons(s, remote),
    background: mediaBackground(posterOf(s), s.app),
    tones,
    motion: { block: 'bloc:media', state: s.titre || s.nom, subtitle: 'detail:media-sous' },
  };
}
