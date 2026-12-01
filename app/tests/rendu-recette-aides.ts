/** The recipe view's fixtures, shared by `rendu-recette.test.ts` and
 *  `rendu-recette-scinder.test.ts`: moved unchanged out of `rendu-recette.test.ts`. */
import { render } from 'lit';
import { vi } from 'vitest';
import { rendreVueRecette, type VueRecette } from '../src/rendu/recette';

export const BASE: VueRecette = {
  etiquette: 'Dîner · 20 h', plat: 'Bol lentilles',
  pages: ['<p>garde</p>', '<h3>Étape 1</h3><ol><li>Mélanger</li></ol>', '<p>fin</p>'],
  page: 1, panneauOuvert: false, horsLigne: false, minuteurs: [], slotLibre: true,
  armee: () => false, pageIngredients: 0,
};

/** Le jeu d'actions complet, en espions. Une seule fabrique : ajouter une action au type ne doit
 *  demander qu'UNE correction dans ce fichier. */
export function actionsFactices() {
  return { page: vi.fn(), reduire: vi.fn(), terminer: vi.fn(), ouvrirPanneau: vi.fn(),
           fermerPanneau: vi.fn(), minuteur: vi.fn(), pageIngredients: vi.fn() };
}

export function peindre(v: VueRecette = BASE): HTMLElement {
  const hote = document.createElement('div');
  render(rendreVueRecette(v), hote);
  return hote;
}
