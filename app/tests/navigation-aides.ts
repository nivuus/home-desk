/** The kitchen recipe view's fixtures, shared by the `navigation-recette*.test.ts` suites: moved
 *  unchanged out of `describe('vue recette (#recette)')` in `navigation.test.ts`. */
import { expect } from 'vitest';
import { ECRANS } from '../src/ecran';
import { monterDemarrage, vider, type OptionsMontage } from './aides';

export const MIDI = () => new Date(2026, 7, 17, 14, 0);

/** L'état du capteur, tel que `home_stock` le publie : le plat dans l'ÉTAT, tout le reste dans
 *  les attributs. `day` tombe le même jour que l'horloge des tests, sinon l'étiquette devient
 *  « Demain, dîner » — ce que ces tests ne cherchent pas à prouver (c'est `tests/repas.test.ts`). */
export const REPAS: [string, string, Record<string, unknown>][] = [[
  'sensor.home_stock_next_meal', 'Bol lentilles',
  { day: '2026-08-17', slot: 'dinner', recipe_id: 76, meal_id: 139, missing_ingredients: 0 },
]];

/** Ce que `home_stock/recipe/get` rend : la recette et ses étapes déjà imbriquées. Deux étapes
 *  ⇒ deux pages, comme les deux blocs `.page-recipes` de l'ancienne fixture. */
export const DEUX_ETAPES = (puce = 'Mélanger') => ({
  recipe: { id: 76, name: 'Bol lentilles', servings: 2 },
  steps: [
    { position: 1, title: 'Préparer', image_url: null,
      instructions: [{ text: puce, timer_label: null, timer_seconds: null }] },
    { position: 2, title: 'Servir', image_url: null,
      instructions: [{ text: 'Dresser', timer_label: null, timer_seconds: null }] },
  ],
  ingredients: [],
});

/** Ce que `home_stock/meal/preview` rend : le plan de décrément, calculé SANS RIEN ÉCRIRE. */
export const APERCU = (lignes: unknown[] = []) => ({
  meal_id: 139, day: '2026-08-17', slot_key: 'dinner',
  recipe: { id: 76, name: 'Bol lentilles', servings: 2 },
  servings: 2, factor: 1, lines: lignes, by_hand: [], dish: null, blocking: [],
});

export const ligne = (nom: string, label = '200 g', status = 'ok') => (
  { ingredient_id: 1, label, product_id: 9, product_name: nom, status,
    needed: 200, available: 500, raw_text: `${label} de ${nom}`, batches: [] });

export const commandes = (recette: unknown = DEUX_ETAPES(), apercu: unknown = APERCU()) => ({
  'home_stock/recipe/get': () => recette,
  'home_stock/meal/preview': () => apercu,
  'home_stock/meal/validate': () => ({ meal_id: 139 }),
  call_service: () => null,
});

/** Un montage de cuisine avec un repas planifié et les trois commandes doublées — le cas
 *  nominal de toute cette suite. */
export const monterCuisine = (options: Partial<OptionsMontage> = {}) =>
  monterDemarrage(ECRANS.cuisine, {
    maintenant: MIDI, etats: REPAS, commandes: commandes(), ...options,
  });

/** MESURÉ : jsdom ne déclenche son propre `hashchange` qu'à la MACROtâche suivante — `vider()`
 *  (micro-tâches seules, cf. `tests/aides.ts`) ne suffit donc pas quand c'est le RENDU qui écrit
 *  `location.hash` (le bloc de l'accueil, `rendu/defaut.ts`). Les tests qui posent le hash
 *  eux-mêmes dispatchent l'événement à la main, comme partout ailleurs dans ce fichier. */
export const viderApresHash = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, 0));
  await vider();
};
export const ouvrir = async (): Promise<void> => {
  location.hash = '#recette';
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await vider();
};
export const appuyer = (racine: HTMLElement, selecteur: string): void => {
  const el = racine.querySelector(selecteur);
  expect(el, `${selecteur} doit être rendu`).not.toBeNull();
  el!.dispatchEvent(new Event('pointerdown'));
};
/** Les commandes `home_stock/*` réellement parties, dans l'ordre. */
export const envoyees = (m: { envoyerCommande: { mock: { calls: unknown[][] } } }) =>
  m.envoyerCommande.mock.calls.map((c) => c[0] as Record<string, unknown>)
    // The weather and calendar loaders share the same channel (`call_service`), not this view.
    .filter((c) => String(c.type).startsWith('home_stock/'));
