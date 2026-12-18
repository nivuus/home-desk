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
export type AmbientSide = 'left' | 'right';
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

// The TV measures its zones washed out (saturation 0.05 to 0.2 on most of a real film, 2026-12-17)
// and revives them for its own Ambilight; the tablets do the same, or the field reads as grey.
// Both curves are continuous, with no floor and no threshold: the hue of a nearly grey picture is
// noise, and forcing a least chroma on it made the field jump while the picture stood still (owner,
// 2026-12-18). What noise is left is smoothed by the transition of `styles/cinema.css`.
/** Slope of the saturation curve at grey: a faint tint comes out this much stronger, a saturated
 *  colour is left alone (0 stays 0, 1 stays 1). */
const VIVID = 9;
/** The same curve on the brightness: the TV measures its zones far darker than its own light shows
 *  them, and the tablets show the field at their least backlight. Black stays black. */
const LIFT = 25;

/** Raises `x` (0..1) by a factor `slope` near 0, less and less up to 1; 0 and 1 stay put. */
const raise = (x: number, slope: number): number => slope * x / (1 + (slope - 1) * x);

/** The colour of the field: one plain colour (owner, 2026-12-17), the revived mean of the zones on
 *  the `side` of the picture the screen stands on; of every zone when the screen has no side, or
 *  the TV no zone there. The mean is never rounded: at these levels one unit is a change of hue. */
export function ambientColour(frame: AmbientFrame, side: AmbientSide | undefined): string {
  const own = side === undefined ? [] : frame[side];
  const zones = own.length > 0 ? own : SIDES.flatMap((name) => frame[name]);
  const mean = [0, 1, 2].map((c) => zones.reduce((sum, zone) => sum + zone[c], 0) / zones.length);
  const max = Math.max(...mean);
  if (!(max > 0)) return 'rgb(0 0 0)';
  const value = 255 * raise(max / 255, LIFT);
  const saturation = 1 - Math.min(...mean) / max;
  // The raised saturation over the measured one; a grey has none to raise.
  const gain = saturation > 0 ? raise(saturation, VIVID) / saturation : 1;
  return `rgb(${mean.map((c) => Math.round(value * (1 - gain * (1 - c / max)))).join(' ')})`;
}
