/** Pointer fixtures shared by `geste.test.ts` and `geste-robustesse.test.ts`: moved unchanged
 *  out of `geste.test.ts`. */
import { vi } from 'vitest';

export const ev = (id: string, etat: string, attributes: Record<string, unknown> = {}) =>
  ({ entity_id: id, state: etat, attributes });

/** Élément DOM réel (pour que `addEventListener`/`dispatchEvent` fonctionnent normalement),
 *  avec une géométrie contrôlée — jsdom ne calcule aucune vraie mise en page (`getBoundingClientRect`
 *  y est toujours nul), donc la surcharger est la seule façon de tester la conversion position →
 *  valeur sans un vrai navigateur (cf. `outils/verifier-rendu.mjs`, qui teste ça séparément dans
 *  un vrai Chromium). Largeur 160px, cohérente avec une tuile `.commande`/`.tuile` réelle.
 *  `setPointerCapture`/`releasePointerCapture` : absentes de jsdom (vérifié directement) —
 *  ajoutées ici comme espions pour prouver leur usage (règle du brief : « utilise la capture de
 *  pointeur »), sans quoi `createGesture` s'appuierait silencieusement sur son repli `?.()`. */
export function tuile(): HTMLElement & { setPointerCapture: ReturnType<typeof vi.fn>; releasePointerCapture: ReturnType<typeof vi.fn> } {
  const el = document.createElement('div') as any;
  el.getBoundingClientRect = () => ({ left: 0, right: 160, width: 160, top: 0, bottom: 64, height: 64, x: 0, y: 0, toJSON() {} });
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();
  document.body.appendChild(el);
  return el;
}

export const descendre = (el: HTMLElement, x: number, y = 0) =>
  ({ currentTarget: el, clientX: x, clientY: y, pointerId: 7 }) as unknown as PointerEvent;
export const lacher = () => new PointerEvent('pointerup', { pointerId: 7, bubbles: true });
