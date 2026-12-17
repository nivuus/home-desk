/** What a wall screen shows in cinema mode (cinema spec 2026-12-17, lot 3). PURE: reads `Etat`
 *  and plain values, writes nothing.
 *
 *  - Out of cinema mode: nothing, the screen is drawn as usual.
 *  - The film plays: every screen becomes an ambient light, a colour field built from the TV's
 *    Ambilight zones (`home_desk/ambient`, pushed by the integration).
 *  - The film is paused: the screen whose own media source is the TV shows the film card
 *    (poster, title, summary, remaining time); the others show the night screen.
 *
 *  The night screen stands in whenever the chosen view has nothing true to show: no colour frame
 *  (the TV is dark or does not answer: the integration sends `null`), a pause with no film
 *  title to name, or the tablet offline (the night screen says so; colours or a card would freeze
 *  on stale data without a word).
 *
 *  No player state is ever read to decide: the pause comes from `CINEMA.pause` alone. The Cast
 *  player flaps through `buffering` on every seek and drops a held pause to `idle`; the screens
 *  must not flicker with it. */
import type { Etat } from './etat';
import { Hct, argbFromRgb } from '@material/material-color-utilities';
import { CINEMA } from './ecran';
import { MIN_CHROMA } from './tones';
import { entitiesOf, resoudreSource, type DeclarationSource, type SourceResolue } from './media';

/** One colour frame: each side's zones in order, `[r, g, b]` from 0 to 255. */
export type AmbientFrame = { left: number[][]; top: number[][]; right: number[][] };

export type CinemaScreen =
  | { view: 'ambient' }
  | { view: 'film'; source: SourceResolue }
  | { view: 'night' };

const SIDES = ['left', 'top', 'right'] as const;

export function cinemaOn(etat: Etat): boolean {
  return etat.lire(CINEMA.mode)?.etat === 'on';
}

/** `sources` are the screen's OWN declarations: a TV merely on in another room never makes this
 *  screen the film's. */
export function cinemaScreen(
  etat: Etat, sources: DeclarationSource[], frame: AmbientFrame | null, horsLigne: boolean,
): CinemaScreen | null {
  if (!cinemaOn(etat)) return null;
  if (horsLigne) return { view: 'night' };
  if (etat.lire(CINEMA.pause)?.etat !== 'on') return frame === null ? { view: 'night' } : { view: 'ambient' };
  const tv = sources.find((decl) => entitiesOf(decl).has(CINEMA.tv));
  const source = tv === undefined ? null : resoudreSource(etat, tv);
  // A title that is only the app's name (a player that dropped its metadata, `resoudreSource`)
  // names no film: no card rather than a card titled "Plex".
  const named = source !== null && source.titre !== '' && source.titre !== source.app;
  return named ? { view: 'film', source } : { view: 'night' };
}

const isPixel = (p: unknown): p is number[] =>
  Array.isArray(p) && p.length === 3 && p.every((c) => typeof c === 'number' && Number.isFinite(c));

/** A `home_desk/ambient` event as a frame, or `null` when it carries no colour: the `null` a dark
 *  TV sends reaches the subscriber as `{}` (`Connexion`), and anything malformed is no colour. */
export function ambientFrom(event: Record<string, unknown>): AmbientFrame | null {
  const sides = SIDES.map((side) => event[side]);
  if (!sides.every((zones) => Array.isArray(zones) && zones.every(isPixel))) return null;
  const [left, top, right] = sides as number[][][];
  return left.length + top.length + right.length === 0 ? null : { left, top, right };
}

// The TV measures its zones washed out (saturation 0.2 at most on a real film, 2026-12-17) and
// revives them for its own Ambilight; the tablets do the same, or the field reads as grey (owner).
/** Below this chroma a picture is grey: kept as it is (a fade to black stays black). */
const GREY_CHROMA = 2;
/** How much the measured chroma is raised, and the least a coloured field shows: `MIN_CHROMA`
 *  (`tones.ts`), the chroma below which a poster's tones are not taken as a colour either. */
const VIVID = 4;
/** The least tone of a coloured field: below it the gamut leaves no room for a marked colour
 *  (a teal at tone 30 tops out near chroma 29), and it reads as grey on the panels. */
const MIN_TONE = 40;
/** The brightest a coloured field is raised to find its chroma: past it, a dark room lights up. */
const MAX_TONE = 60;

/** The colour of the field: one plain colour (owner, 2026-12-17), each zone weighted by its own
 *  chroma so that the coloured zones lead over the grey ones, then revived in HCT (same hue,
 *  chroma raised, tone floored). */
export function ambientColour(frame: AmbientFrame): string {
  const zones = [...frame.left, ...frame.top, ...frame.right];
  if (zones.length === 0) return 'rgb(0 0 0)';
  const weights = zones.map(([r, g, b]) => Hct.fromInt(argbFromRgb(r, g, b)).chroma + 1);
  const total = weights.reduce((a, w) => a + w, 0);
  const [r, g, b] = [0, 1, 2].map((c) => Math.round(zones.reduce((a, z, k) => a + z[c] * weights[k], 0) / total));
  const mean = Hct.fromInt(argbFromRgb(r, g, b));
  if (mean.chroma < GREY_CHROMA) return `rgb(${r} ${g} ${b})`;
  const chroma = Math.max(mean.chroma * VIVID, MIN_CHROMA);
  // The panel's gamut caps the chroma of each hue by tone (a teal tops out near 34.5 at tone 40):
  // the darkest tone from the floor up to MAX_TONE that holds the chroma, else the most coloured.
  let vivid = Hct.from(mean.hue, chroma, Math.max(mean.tone, MIN_TONE));
  for (let tone = vivid.tone; tone <= MAX_TONE && vivid.chroma < chroma - 0.5; tone += 2) {
    const next = Hct.from(mean.hue, chroma, tone);
    if (next.chroma > vivid.chroma) vivid = next;
  }
  const argb = vivid.toInt();
  return `rgb(${(argb >> 16) & 255} ${(argb >> 8) & 255} ${argb & 255})`;
}
