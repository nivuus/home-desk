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
import { CINEMA } from './ecran';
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

function average(zones: number[][]): number[] | null {
  if (zones.length === 0) return null;
  return [0, 1, 2].map((c) => Math.round(zones.reduce((sum, p) => sum + p[c], 0) / zones.length));
}

/** The five colours of the field, left to right: the left side, the top in three thirds, the
 *  right side, each the mean of its zones. A part the TV did not report takes the mean of all. */
export function ambientStops(frame: AmbientFrame): string[] {
  const third = (i: number) => frame.top.filter((_, j) => Math.floor((j * 3) / frame.top.length) === i);
  const all = average([...frame.left, ...frame.top, ...frame.right]) ?? [0, 0, 0];
  return [frame.left, third(0), third(1), third(2), frame.right]
    .map((zones) => average(zones) ?? all)
    .map(([r, g, b]) => `rgb(${r} ${g} ${b})`);
}
