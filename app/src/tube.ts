/** The cathode-ray tube transition: the picture collapses to a line in the middle of the screen,
 *  or springs from it. Used twice — for an animation pushed with `transition: 'tube'`
 *  (`boot/animation.ts`) and for the whole wall when its screen is turned off and back on
 *  (`boot/screen-tube.ts`). Drawn here, with `clip-path`, never baked into a medium: a wall
 *  tablet decodes a film's first and last frames late or not at all, and those were exactly the
 *  frames that held this transition.
 *
 *  The durations are the DeLorean design's (2026-08-21): the black springs to the edges in
 *  220 ms and collapses back in 300 ms. Neither a fade (read as a display bug) nor a cut
 *  (brutal): both were tried and rejected then. */
import { EFFET, EFFET_SORTIE } from './mouvement/grammaire';

export const TUBE_OUVERTURE_MS = 220;
export const TUBE_FERMETURE_MS = 300;

/** The picture reduced to a 2 px line across the middle. */
export const LIGNE = 'inset(calc(50% - 1px) 0px)';
export const PLEIN = 'inset(0px)';

/** Opens `el` from the line. The returned animation holds its last frame until cancelled. */
export function ouvrirTube(el: Element): Animation {
  return el.animate([{ clipPath: LIGNE }, { clipPath: PLEIN }],
    { duration: TUBE_OUVERTURE_MS, easing: EFFET, fill: 'forwards' });
}

/** Collapses `el` to the line. The returned animation holds its last frame until cancelled. */
export function fermerTube(el: Element): Animation {
  return el.animate([{ clipPath: PLEIN }, { clipPath: LIGNE }],
    { duration: TUBE_FERMETURE_MS, easing: EFFET_SORTIE, fill: 'forwards' });
}
