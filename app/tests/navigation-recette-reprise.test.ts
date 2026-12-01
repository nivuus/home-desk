// @vitest-environment jsdom
//
// Câblage de navigation posé par la tâche 8 dans `demarrage.ts` (pas `index.ts` : `dessiner()`
// vit dans la fermeture de `startScreen()`, cf. commentaire de tête de `demarrage.ts` — le brief
// l'illustrait dans `index.ts`, qui n'a jamais accès à `etat`/`piece`/`cx`). Quatre choses à
// prouver, qu'un test au niveau de `rendreNuit`/`rendreMaison` seuls ne peut pas voir :
//   1. l'écran de nuit remplace bandeau+corps entre 23 h et 5 h, et prime sur TOUT le reste, y
//      compris un hash `#maison` déjà posé (ronde de correction 1 : la première version faisait
//      l'inverse — voir ci-dessous et le commentaire dans `demarrage.ts`) ;
//   1bis. si l'heure bascule en nuit *pendant* que la vue « Toute la maison » est ouverte (par
//      exemple via le rappel de l'horloge des 20 s, sans aucun contact), l'écran de nuit reprend
//      la main immédiatement, sans attendre les 45 s du retour automatique ;
//   2. le retour automatique à 45 s n'arme jamais plus d'un minuteur à la fois, quel que soit
//      le nombre de contacts rapprochés (piège payé 3 fois dans ce projet, cf. `interaction.ts`) ;
//   3. les écouteurs `hashchange`/`pointerdown` sont posés une seule fois par la durée de vie de
//      la page, jamais une fois par redessin (deuxième piège déjà payé dans ce projet).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ECRANS } from '../src/ecran';
import { CLE_RECETTE } from '../src/recette-en-cours';
import { monterDemarrage, vider } from './aides';
import { MIDI, REPAS, commandes, monterCuisine, ouvrir, appuyer, envoyees } from './navigation-aides';

const jetons = { access_token: 'a', refresh_token: 'r', expires: 0, clientId: 'c' };

// Un hash laissé à '#maison' par un test contaminerait le premier `dessiner()` du suivant (dans
// ce même fichier, donc le même `window`/`location` jsdom) : `startScreen()` regarderait
// `location.hash` avant même que ce test n'ait rien posé lui-même.
afterEach(() => { location.hash = ''; });

describe('vue recette (#recette)', () => {

  // --- Persistance et reprise ---
  //
  // Android tue régulièrement Fully sur ces Fire 7 — au redémarrage, une recette en cours non
  // périmée doit revenir avec SON étape, sinon perdre l'app au milieu d'une cuisson coûte l'étape,
  // exactement ce que ce lot existe pour éviter.

  const stockageAvecEtape = (majLe: number) => ({
    getItem: (cle: string) => (cle === CLE_RECETTE
      ? JSON.stringify({ uid: '139', page: 1, majLe })
      : JSON.stringify(jetons)),
    setItem: vi.fn(), removeItem: vi.fn(),
  }) as any;

  it('restaure l étape en cours au premier état du capteur', async () => {
    const m = await monterCuisine({ stockage: stockageAvecEtape(MIDI().getTime() - 60_000) });
    // Sur l'accueil : le bloc RÉDUIT, pas le repas suivant — la recette est toujours « en cours ».
    expect(m.racine.textContent).toContain('Étape 2/2');
    expect(m.racine.textContent).not.toContain('Dîner');
  });

  // Un capteur muet AU MONTAGE ne doit pas consommer la reprise : au démarrage d'une tablette, les
  // entités mettent ~70 s à revenir, et perdre l'étape pour ça serait perdre une cuisson.
  it('reprend l étape au premier état reçu, même si le capteur était muet au démarrage', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, {
      maintenant: MIDI, commandes: commandes(),
      stockage: stockageAvecEtape(MIDI().getTime() - 60_000),
      etats: [['sensor.home_stock_next_meal', 'unavailable', {}]],
    });
    expect(m.racine.textContent).not.toContain('Étape');

    await m.pousser(...REPAS[0]);
    await vider();
    expect(m.racine.textContent).toContain('Étape 2/2');
  });

  // Symétrique du précédent : un état périmé (plus de 4 h, `PEREMPTION_MS`) n'est pas une recette
  // en cours, c'est un écran resté allumé sur le dîner de la veille.
  it('ignore une étape périmée et repart du repas suivant', async () => {
    const m = await monterCuisine({ stockage: stockageAvecEtape(MIDI().getTime() - 5 * 3_600_000) });
    expect(m.racine.textContent).toContain('Dîner');
    expect(m.racine.textContent).not.toContain('Étape');
  });

  // Redémarrage PENDANT que la vue était ouverte : aucun `hashchange` n'a lieu au chargement d'une
  // page dont le hash est déjà posé. Sans reprise ici, l'écran resterait sur l'accueil avec un
  // `#recette` collé au hash — et le bloc ne pourrait même plus rouvrir la recette (reposer le
  // même hash n'émet aucun événement) : un contact mort, ce que ce projet traque partout.
  it('reprend la vue au chargement quand le hash est déjà #recette, et ne laisse jamais un hash mort', async () => {
    location.hash = '#recette';
    const avec = await monterCuisine();
    expect(avec.racine.querySelector('[data-mvt="vue:recette"]')).not.toBeNull();

    // Rien à ouvrir (aucun repas planifié) : le hash est nettoyé plutôt que laissé sur une vue
    // impossible.
    location.hash = '#recette';
    const sans = await monterDemarrage(ECRANS.cuisine, {
      maintenant: MIDI,
      etats: [['sensor.home_stock_next_meal', '', { day: null, slot: null }]],
    });
    await vider();
    expect(sans.racine.querySelector('[data-mvt="vue:recette"]')).toBeNull();
    expect(location.hash).toBe('');
  });

  // Un composant plus ancien que ce bundle ne publie pas `meal_id` : la recette reste consultable,
  // elle n'est simplement pas validable — et on ne demande pas un aperçu qu'on ne pourrait pas
  // obtenir.
  it('sans meal_id : la recette s ouvre, aucun meal/preview, « Terminer » ferme sans valider', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, {
      maintenant: MIDI, commandes: commandes(),
      etats: [['sensor.home_stock_next_meal', 'Bol lentilles',
               { day: '2026-08-17', slot: 'dinner', recipe_id: 76 }]],
    });
    await ouvrir();
    expect(m.racine.querySelector('[data-mvt="vue:recette"]')).not.toBeNull();
    expect(envoyees(m).map((c) => c.type)).toEqual(['home_stock/recipe/get']);
    appuyer(m.racine, '.recette-terminer');
    await vider();
    expect(envoyees(m).map((c) => c.type)).not.toContain('home_stock/meal/validate');
    expect(location.hash).toBe('');
  });
});
