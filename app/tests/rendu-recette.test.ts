// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { brancherRecette, rendreVueRecette, type VueRecette } from '../src/rendu/recette';

import { BASE, actionsFactices, peindre } from './rendu-recette-aides';

describe('rendreVueRecette', () => {
  it('marque la vue pour le moteur de mouvement', () => {
    expect(peindre().querySelector('[data-mvt="vue:recette"]')).not.toBeNull();
  });

  it('affiche l_étiquette du repas, le plat et le numéro de page', () => {
    const hote = peindre();
    expect(hote.textContent).toContain('Dîner · 20 h');
    expect(hote.textContent).toContain('Bol lentilles');
    expect(hote.querySelector('.recette-pages')?.textContent?.trim()).toBe('2/3');
  });

  it('rend le contenu de la page courante, assaini', () => {
    const hote = peindre({ ...BASE, pages: ['<p style="color:#555">gris</p>'], page: 0 });
    expect(hote.querySelector('.recette-page')?.innerHTML).not.toContain('color');
    expect(hote.textContent).toContain('gris');
  });

  it('appelle page() sur les flèches, jamais un swipe', () => {
    const actions = actionsFactices();
    brancherRecette(actions);
    const hote = peindre();
    hote.querySelector('.recette-prec')!.dispatchEvent(new Event('pointerdown'));
    hote.querySelector('.recette-suiv')!.dispatchEvent(new Event('pointerdown'));
    expect(actions.page).toHaveBeenNthCalledWith(1, 0);
    expect(actions.page).toHaveBeenNthCalledWith(2, 2);
  });

  it('désactive la flèche précédente sur la première page et la suivante sur la dernière', () => {
    expect(peindre({ ...BASE, page: 0 }).querySelector('.recette-prec')!.className)
      .toContain('inactif');
    expect(peindre({ ...BASE, page: 2 }).querySelector('.recette-suiv')!.className)
      .toContain('inactif');
  });

  it('propose Réduire et Terminer, deux sorties distinctes', () => {
    const actions = actionsFactices();
    brancherRecette(actions);
    const hote = peindre();
    hote.querySelector('.recette-reduire')!.dispatchEvent(new Event('pointerdown'));
    hote.querySelector('.recette-terminer')!.dispatchEvent(new Event('pointerdown'));
    expect(actions.reduire).toHaveBeenCalledOnce();
    expect(actions.terminer).toHaveBeenCalledOnce();
  });

  const AVEC_TAG = {
    ...BASE,
    pages: ['<ol><li>Cuire #Pâtes:600 puis égoutter</li></ol>'],
    page: 0, minuteurs: [], slotLibre: true,
  };

  it('remplace un tag par un bouton de minuteur et retire le texte du tag', () => {
    const hote = peindre(AVEC_TAG);
    const bouton = hote.querySelector('.recette-minuteur');
    expect(bouton?.textContent).toContain('10:00');
    expect(hote.textContent).not.toContain('#Pâtes:600');
    expect(hote.textContent).toContain('Cuire');
  });

  it('démarre le minuteur avec le nom du tag', () => {
    const actions = actionsFactices();
    brancherRecette(actions);
    peindre(AVEC_TAG).querySelector('.recette-minuteur')!.dispatchEvent(new Event('pointerdown'));
    expect(actions.minuteur).toHaveBeenCalledWith('Pâtes', 600);
  });

  it('affiche le décompte publié par HA quand ce minuteur tourne', () => {
    const hote = peindre({ ...AVEC_TAG, minuteurs: [{ nom: 'Pâtes', restantS: 452, actif: true }] });
    const bouton = hote.querySelector('.recette-minuteur');
    expect(bouton?.textContent).toContain('07:32');
    expect(bouton?.className).toContain('encours');
  });

  // REVUE FINALE (2026-08-17) : `encours` peint le bouton comme un décompte VIVANT (fond
  // `--md-primary`, `base.css`). Un minuteur EN PAUSE porte un restant FIGÉ : le peindre ainsi
  // affiche un mensonge — même défaut, même correctif que le décompte du bloc réduit.
  it('n_affiche PAS un minuteur en pause comme un décompte vivant', () => {
    const hote = peindre({ ...AVEC_TAG, minuteurs: [{ nom: 'Pâtes', restantS: 452, actif: false }] });
    const bouton = hote.querySelector('.recette-minuteur');
    // Le restant reste vrai — c'est bien ce qu'il reste à cette cuisson, et un appui la reprend.
    expect(bouton?.textContent).toContain('07:32');
    expect(bouton?.className).not.toContain('encours');
    // Toujours pas grisé : il reste touchable (reprise), contrairement au cas « aucun créneau ».
    expect(bouton?.className).not.toContain('inactif');
  });

  it('grise le bouton quand les trois créneaux sont pris', () => {
    const hote = peindre({ ...AVEC_TAG, slotLibre: false });
    expect(hote.querySelector('.recette-minuteur')!.className).toContain('inactif');
  });

  it('ignore un tag tombé dans un attribut (cas réel : #888;font-size dans un style) et garde le texte', () => {
    const hote = peindre({
      ...BASE, page: 0,
      pages: ['<p style="color:#888;font-size:14px">Cuire</p>'],
    });
    expect(hote.querySelector('.recette-minuteur')).toBeNull();
    expect(hote.textContent).toContain('Cuire');
  });

  it('ne transforme que le vrai tag quand un faux positif d_attribut et un tag de texte coexistent', () => {
    const hote = peindre({
      ...BASE, page: 0,
      pages: ['<p style="color:#888;font-size:14px">Cuire #Pâtes:600</p>'],
    });
    const boutons = hote.querySelectorAll('.recette-minuteur');
    expect(boutons.length).toBe(1);
    expect(boutons[0].textContent).toContain('10:00');
  });

  it('un < isolé dans le texte (« 3 < 5 ») ne bascule pas en mode balise et n_avale pas le tag suivant', () => {
    const hote = peindre({
      ...BASE, page: 0,
      pages: ['<p>Cuire #Pates:600 puis attendre 3 < 5 puis #Riz:300</p>'],
    });
    const boutons = hote.querySelectorAll('.recette-minuteur');
    expect(boutons.length).toBe(2);
    expect(hote.textContent).toContain('3 < 5');
  });

  it('un > entre guillemets dans un attribut ne termine pas la balise prématurément', () => {
    const hote = peindre({
      ...BASE, page: 0,
      pages: ['<img alt="a > b">Cuire #Pâtes:600'],
    });
    const boutons = hote.querySelectorAll('.recette-minuteur');
    expect(boutons.length).toBe(1);
    expect(hote.querySelector('img')?.getAttribute('alt')).toBe('a > b');
  });

  // --- Le panneau d'ingrédients, en LECTURE (lot 6, 2026-08-21) ---
  //
  // Le geste « retirer cet ingrédient » a DISPARU et n'est pas remplacé. La spec ne laisse que
  // trois gestes à la tablette, et celui-là n'en fait pas partie : retirer une quantité est un
  // CHOIX (combien, sur quel lot), et tout geste qui demande un choix vit dans le panneau et
  // seulement là. Un bouton en moins, c'est de la hauteur en moins — jamais un problème de budget.
  const AVEC_PANNEAU: VueRecette = {
    ...BASE, page: 0, minuteurs: [], slotLibre: true, panneauOuvert: true,
    armee: () => false,
    ingredients: [
      { nom: 'Lentilles', quantite: '200 g', manque: false },
      { nom: 'Feta', quantite: '100 g', manque: true },
    ],
  };

  it('affiche les ingrédients en LECTURE, sans bouton de retrait', () => {
    const hote = peindre(AVEC_PANNEAU);
    expect(hote.querySelectorAll('.ing-ligne')).toHaveLength(2);
    expect(hote.querySelectorAll('.ing-retirer')).toHaveLength(0);
    expect(hote.querySelectorAll('.ing-tout')).toHaveLength(0);
    expect(hote.textContent).not.toContain('Retirer');
  });

  it('liste chaque ingrédient avec sa quantité lisible', () => {
    const lignes = peindre(AVEC_PANNEAU).querySelectorAll('.ing-ligne');
    expect(lignes[0].textContent).toContain('Lentilles');
    expect(lignes[0].textContent).toContain('200 g');
  });

  it('signale un ingrédient manquant, et seulement lui', () => {
    const lignes = peindre(AVEC_PANNEAU).querySelectorAll('.ing-ligne');
    expect(lignes[0].querySelector('.ing-stock')).toBeNull();
    expect(lignes[1].querySelector('.ing-stock')!.textContent).toContain('manquant');
  });

  it('dit « Aucun ingrédient » plutôt que de rendre un panneau vide', () => {
    const hote = peindre({ ...AVEC_PANNEAU, ingredients: [] });
    expect(hote.textContent).toContain('Aucun ingrédient');
  });

  // Tâche 7 (mouvement, 2026-08-22) : couverture — le message « Aucun ingrédient » et la pastille
  // « manquant » portent chacun leur marque, pour que le moteur (`src/mouvement/moteur.ts`) anime
  // leur apparition/disparition plutôt que de les faire sauter sec.
  it('« Aucun ingrédient » porte une marque de mouvement', () => {
    const hote = peindre({ ...AVEC_PANNEAU, ingredients: [] });
    expect(hote.querySelector('.ing-vide')?.getAttribute('data-mvt')).toBe('detail:ing-vide');
  });

  it('la pastille « manquant » est marquée par sa position DANS LA PAGE, pas par un identifiant '
    + 'produit — LigneIngredient n\'en porte aucun', () => {
    const lignes = peindre(AVEC_PANNEAU).querySelectorAll('.ing-ligne');
    // Lentilles (index 0) n'est pas en manque, donc pas de .ing-stock du tout ; Feta (index 1)
    // l'est, et porte l'index de SA position dans `visibles` — ici 1, la même que son rang.
    expect(lignes[1].querySelector('.ing-stock.manque')?.getAttribute('data-mvt'))
      .toBe('detail:manque-1');
  });

  // Cas réel du planning (mesuré 2026-08-17) : 7 ingrédients — le budget réel de `.ing-liste`
  // (~325 px, la zone de contenu MOINS `.ing-actions` et son gap) ne tient que 4 lignes de 62 px
  // avec leurs écarts (4×62 + 3×8 = 272 px), le panneau doit donc paginer à 4, pas à 5.
  const SEPT_INGREDIENTS = Array.from({ length: 7 }, (_, n) => (
    { nom: `Ingrédient ${n}`, quantite: '1 g', manque: false }
  ));

  it('pagine à 4 ingrédients par page (7 ingrédients → 4 puis 3, indicateur 1/2)', () => {
    const page0 = peindre({ ...AVEC_PANNEAU, ingredients: SEPT_INGREDIENTS, pageIngredients: 0 });
    expect(page0.querySelectorAll('.ing-ligne')).toHaveLength(4);
    expect(page0.querySelector('.recette-pages')?.textContent?.trim()).toBe('1/2');

    const page1 = peindre({ ...AVEC_PANNEAU, ingredients: SEPT_INGREDIENTS, pageIngredients: 1 });
    expect(page1.querySelectorAll('.ing-ligne')).toHaveLength(3);
    expect(page1.querySelector('.recette-pages')?.textContent?.trim()).toBe('2/2');
  });

  it('bascule à 2 pages dès 5 ingrédients (4 puis 1)', () => {
    const CINQ = Array.from({ length: 5 }, (_, n) => (
      { nom: `Ingrédient ${n}`, quantite: '1 g', manque: false }
    ));
    const page0 = peindre({ ...AVEC_PANNEAU, ingredients: CINQ, pageIngredients: 0 });
    expect(page0.querySelectorAll('.ing-ligne')).toHaveLength(4);
    const page1 = peindre({ ...AVEC_PANNEAU, ingredients: CINQ, pageIngredients: 1 });
    expect(page1.querySelectorAll('.ing-ligne')).toHaveLength(1);
  });

  it('borne un pageIngredients hors bornes à la dernière page valide, sans panneau blanc', () => {
    const hote = peindre({ ...AVEC_PANNEAU, pageIngredients: 3 });
    expect(hote.querySelectorAll('.ing-ligne')).toHaveLength(2);
    expect(hote.textContent).not.toContain('Aucun ingrédient');
    expect(hote.querySelector('.recette-pages')?.textContent?.trim()).toBe('1/1');
  });

  it('les flèches paginent les ingrédients (pageIngredients, pas page) quand le panneau est ouvert', () => {
    const actions = actionsFactices();
    brancherRecette(actions);
    const hote = peindre({ ...AVEC_PANNEAU, ingredients: SEPT_INGREDIENTS, pageIngredients: 1 });
    hote.querySelector('.recette-prec')!.dispatchEvent(new Event('pointerdown'));
    expect(actions.pageIngredients).toHaveBeenCalledWith(0);
    expect(actions.page).not.toHaveBeenCalled();
  });

  it('les flèches paginent les étapes (page) quand le panneau est fermé', () => {
    const actions = actionsFactices();
    brancherRecette(actions);
    peindre().querySelector('.recette-suiv')!.dispatchEvent(new Event('pointerdown'));
    expect(actions.page).toHaveBeenCalled();
    expect(actions.pageIngredients).not.toHaveBeenCalled();
  });

  // --- « Terminer » : irréversible, donc deux appuis et un libellé qui dit la vérité ---

  it('le second appui de « Terminer » porte « le stock sera décrémenté »', () => {
    // Un libellé générique sur un geste irréversible est un piège. Ce test est la seule chose qui
    // empêche qu'il redevienne générique. La phrase vit dans `.etiquette`, sur toute la largeur :
    // la coller dans une colonne de grille sur trois la ferait passer à quatre lignes, donc
    // grandir le cadre — et le lot n'ajoute pas un pixel.
    const arme = peindre({ ...BASE, armee: (c: string) => c === 'terminer' });
    expect(arme.querySelector('.etiquette')!.textContent)
      .toContain('le stock sera décrémenté');
    expect(arme.querySelector('.recette-terminer')!.textContent).toContain('Confirmer');
  });

  it('au repos, « Terminer » ne parle pas de stock', () => {
    const hote = peindre();
    expect(hote.textContent).not.toContain('décrémenté');
    expect(hote.querySelector('.recette-terminer')!.textContent).toContain('Terminer');
  });

  it("un seul emplacement armé à la fois : le rendu n'arme rien lui-même", () => {
    // C'est `demarrage.ts` qui porte l'armement (`createArming`, une instance par page) : ce
    // rendu ne fait que demander l'action et afficher l'état qu'on lui donne.
    const actions = actionsFactices();
    brancherRecette(actions);
    const hote = peindre();
    hote.querySelector('.recette-terminer')!.dispatchEvent(new Event('pointerdown'));
    hote.querySelector('.recette-terminer')!.dispatchEvent(new Event('pointerdown'));
    expect(actions.terminer).toHaveBeenCalledTimes(2);
  });

  it('hors ligne, « Terminer » est refusé VISIBLEMENT', () => {
    const actions = actionsFactices();
    brancherRecette(actions);
    const hote = peindre({ ...BASE, horsLigne: true });
    const bouton = hote.querySelector('.recette-terminer')!;
    expect(bouton.className).toContain('inactif');
    bouton.dispatchEvent(new Event('pointerdown'));
    expect(actions.terminer).not.toHaveBeenCalled();
  });

  it("affiche un refus serveur sans rien effacer de l'écran", () => {
    // Tout l'intérêt d'écrire par websocket plutôt que par `appelerService`, qui est un envoi
    // sans réponse : savoir que l'écriture a échoué n'est pas un luxe.
    const hote = peindre({ ...BASE, message: 'Stock insuffisant.' });
    expect(hote.querySelector('.etiquette')!.textContent).toContain('Stock insuffisant.');
    expect(hote.querySelector('.recette-page')).not.toBeNull();
    expect(hote.querySelector('.recette-actions')).not.toBeNull();
  });

  it('aucun geste : ni swipe, ni appui long, rien que des pointerdown sur des boutons', () => {
    const hote = peindre();
    const source = rendreVueRecette(BASE).strings.join('');
    for (const interdit of ['touchstart', 'touchmove', 'pointermove', 'contextmenu', 'dblclick']) {
      expect(source).not.toContain(interdit);
    }
    expect(hote.querySelectorAll('[data-mvt="vue:recette"]')).toHaveLength(1);
  });
});
