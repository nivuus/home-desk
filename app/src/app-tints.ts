/** The background of a media card that has no picture, when the app that plays is known: a dark
 *  shade of the app's brand colour (owner's mockup `4b-youtube-sans-image`, 2026-11-30), so a
 *  YouTube video without a thumbnail still looks like YouTube instead of a theme-blue card.
 *
 *  The table is brand colours — data, not language: the key is the app name Home Assistant
 *  publishes (`app_name`), folded by NFC and `toLowerCase()` only, whatever its script.
 *
 *  Each seed is the brand's hue at HCT tone 15 with its chroma capped at 36 (the chroma floor of
 *  the tone palettes, `tones.ts`): the mockup's background sits at tone 12.5, its bar track at
 *  chroma ~37. Seeds are computed once from the brand colour named beside them and written out,
 *  so the card never depends on a conversion at run time. A seed this dark always takes the
 *  light text branch of `tonesOver`, with no dimming (tested: `tests/app-tints.test.ts`). */
import { Hct, TonalPalette, argbFromHex } from '@material/material-color-utilities';
import { MIN_CHROMA, tonesOver, type CardTones } from './tones';

/** App name (NFC, lower case) → seed. A `Map`: a plain object would answer `constructor`. */
export const APP_TINTS: ReadonlyMap<string, string> = new Map([
  ['youtube', '#48140d'],          // #ff0000
  ['youtube music', '#48140d'],    // #ff0000
  ['netflix', '#48130f'],          // #e50914
  ['plex', '#352200'],             // #e5a00d
  ['disney+', '#152155'],          // #113ccf
  ['prime video', '#00293a'],      // #00a8e1
  ['spotify', '#002d0e'],          // #1db954
  // A black-and-white brand: the grey seed has no hue of its own, so the palette's chroma floor
  // gives the discs the hue HCT assigns to grey (about 209°, a cold blue).
  ['canal+', '#262626'],           // #000000
  ['music assistant', '#00293f'],  // #03a9f4
]);

/** The key an app name is known by: NFC, then `toLowerCase()`, whatever its script. Shared by
 *  every rule that recognises an app (`tintFor`, `youtube-thumb.ts`). */
export function appKey(appli: string): string {
  return appli.normalize('NFC').toLowerCase();
}

/** The seed of the app named `appli`, or undefined when the app is unknown or unnamed. */
export function tintFor(appli: string | undefined): string | undefined {
  if (appli === undefined) return undefined;
  return APP_TINTS.get(appKey(appli));
}

/** Seeds are few and fixed: their tones are computed once each. */
const cache = new Map<string, CardTones>();

/** The card tones over a flat `seed`: the very rules of a poster (`tonesOver`), on a one-pixel
 *  image of that colour, so a tint card carries the same contrast guarantees as an image card. */
export function tintTones(seed: string): CardTones {
  const known = cache.get(seed);
  if (known !== undefined) return known;
  const argb = argbFromHex(seed);
  const hct = Hct.fromInt(argb);
  const palette = TonalPalette.fromHueAndChroma(hct.hue, Math.max(hct.chroma, MIN_CHROMA));
  const rgba = new Uint8ClampedArray([(argb >> 16) & 255, (argb >> 8) & 255, argb & 255, 255]);
  const tones = tonesOver(palette, rgba, 1, [{ x: 0, y: 0, w: 1, h: 1 }]);
  cache.set(seed, tones);
  return tones;
}
