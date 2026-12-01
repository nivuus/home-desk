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
import { describe, it, expect, afterEach } from 'vitest';
import { RefusHA } from '../src/connexion';
import { vider } from './aides';
import { commandes, monterCuisine, viderApresHash, ouvrir, appuyer, envoyees } from './navigation-aides';

// Un hash laissé à '#maison' par un test contaminerait le premier `dessiner()` du suivant (dans
// ce même fichier, donc le même `window`/`location` jsdom) : `startScreen()` regarderait
// `location.hash` avant même que ce test n'ait rien posé lui-même.
afterEach(() => { location.hash = ''; });


// Lot 6 (2026-08-21) : la QUATRIÈME sous-vue, `#recette`, et tout le câblage qui la relie à
// `home_stock` — le bloc de l'accueil, l'ouverture au contact, la réduction qui garde l'étape, les
// minuteurs inline, la validation du repas. Rangée ici plutôt que dans `tests/demarrage.test.ts`
// parce que c'est d'abord une histoire de NAVIGATION : `#recette` est la seule sous-vue exemptée
// du retour de 45 s, et la seule dont la sortie principale (« Réduire ») laisse un état derrière
// elle.
describe('vue recette (#recette)', () => {

  it('affiche le repas suivant sur l accueil et l ouvre au contact', async () => {
    const m = await monterCuisine();
    expect(m.racine.textContent).toContain('Dîner');
    expect(m.racine.textContent).toContain('Bol lentilles');

    appuyer(m.racine, '.mode-bloc');
    await viderApresHash();
    expect(location.hash).toBe('#recette');
    expect(m.racine.querySelector('[data-mvt="vue:recette"]')).not.toBeNull();
    expect(m.racine.querySelector('.recette-pages')?.textContent).toBe('1/2');
  });

  it('ouvre la vue en envoyant recipe/get puis meal/preview, une fois chacun', async () => {
    const m = await monterCuisine();
    await ouvrir();
    expect(envoyees(m)).toEqual([
      { type: 'home_stock/recipe/get', recipe_id: 76 },
      { type: 'home_stock/meal/preview', meal_id: 139 },
    ]);
  });

  it('ne relit JAMAIS périodiquement', async () => {
    // La leçon de l'ancienne source (3,8 Mo/jour), tenue par un test plutôt que par un
    // commentaire. Aucun `setInterval` ne doit toucher au repas ni à la recette.
    const m = await monterCuisine();
    await ouvrir();
    for (const [fn] of m.intervalFn.mock.calls) (fn as () => void)();
    await vider();
    expect(envoyees(m)).toHaveLength(2);
  });

  it("n'appelle plus aucun service grocy", async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-ingredients');
    await vider();
    const domaines = m.appelerService.mock.calls.map((c: unknown[]) => c[0]);
    expect(domaines).not.toContain('grocy');
  });

  it('n arme PAS le retour de 45 s sur #recette, mais un repli de 30 min', async () => {
    const m = await monterCuisine();
    await ouvrir();
    const delais = m.minuteurFn.mock.calls.map((c: unknown[]) => c[1]);
    expect(delais).toContain(1_800_000);
    expect(delais).not.toContain(45_000);
  });

  // Le repli de 30 min RÉDUIT (il remet le hash à vide), il ne ferme pas : l'étape survit, et c'est
  // la péremption de 4 h (`src/recette-en-cours.ts`) qui finit par oublier — jamais ce minuteur.
  it('le repli de 30 min réduit sans oublier l étape', async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-suiv');
    await vider();
    const repli = m.minuteurFn.mock.calls.find((c: unknown[]) => c[1] === 1_800_000)?.[0] as
      (() => void) | undefined;
    expect(repli, 'le repli de 30 min doit avoir été armé').toBeDefined();
    repli!();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vider();
    expect(location.hash).toBe('');
    expect(m.racine.textContent).toContain('Étape 2/2');
  });

  it('réduit vers l accueil en gardant l étape, et le bloc la rouvre', async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-suiv');
    await vider();
    appuyer(m.racine, '.recette-reduire');
    await vider();
    expect(location.hash).toBe('');
    expect(m.racine.textContent).toContain('Étape 2/2');

    // Le bloc réduit rouvre la vue LÀ OÙ ON L'AVAIT LAISSÉE : c'est tout l'intérêt de « Réduire »
    // plutôt que « Terminer » — sans ça, revenir à sa recette coûterait de retrouver son étape.
    // Card-stack task 6: the reduced recipe is the recipe card; its primary button reopens the
    // view, on release like every card button (`cardPress`).
    const rouvrir = m.racine.querySelector('.carte[data-card^="recette:"] .bouton.primaire');
    expect(rouvrir, 'the recipe card must be drawn').not.toBeNull();
    for (const type of ['pointerdown', 'pointerup']) {
      rouvrir!.dispatchEvent(new PointerEvent(type, { clientX: 10, clientY: 10, pointerId: 1, bubbles: true }));
    }
    await viderApresHash();
    expect(m.racine.querySelector('[data-mvt="vue:recette"]')).not.toBeNull();
    expect(m.racine.querySelector('.recette-pages')?.textContent).toBe('2/2');
  });

  // --- « Terminer » : deux appuis, puis meal/validate ---

  it('« Terminer » ne valide RIEN au premier appui', async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    expect(envoyees(m).map((c) => c.type)).not.toContain('home_stock/meal/validate');
    // Et l'écran DIT ce que le second appui fera.
    expect(m.racine.textContent).toContain('le stock sera décrémenté');
  });

  it('« Terminer » confirmé envoie meal/validate avec une idempotency_key', async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    const validation = envoyees(m).find((c) => c.type === 'home_stock/meal/validate')!;
    expect(validation).toMatchObject({ meal_id: 139, portions_eaten: 1 });
    expect(typeof validation.idempotency_key).toBe('string');
    expect(location.hash).toBe('');
    expect(m.racine.textContent).not.toContain('Étape');
  });

  it("un refus serveur n'efface RIEN de l'écran et affiche le message français", async () => {
    // C'est tout l'intérêt d'écrire par websocket plutôt que par `appelerService`, qui est un
    // envoi sans réponse : sur un écran où l'on retire la ligne de façon optimiste, savoir que
    // l'écriture a échoué n'est pas un luxe.
    const m = await monterCuisine({ commandes: {
      ...commandes(),
      'home_stock/meal/validate': () => { throw new Error('Stock insuffisant.'); },
    } });
    await ouvrir();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    expect(m.racine.querySelector('[data-mvt="vue:recette"]')).not.toBeNull();
    expect(m.racine.textContent).toContain('Stock insuffisant.');
    expect(m.racine.querySelector('.recette-page')).not.toBeNull();
  });

  // MESURÉ le 2026-09-28 en production : la recette ouverte sous le repas 104, replanifié entre-temps
  // en 106 (même recette), gardait 104 ; « Terminer » était refusé (« Repas 104 introuvable. ») à
  // chaque appui et la tablette ne pouvait plus sortir du repas. Le repas n'est jamais RE-LIÉ au
  // suivant par sa recette : le lendemain midi était ce même curry, et c'est lui qui aurait été
  // validé à la place.
  const REPAS_REPLANIFIE = { day: '2026-08-17', slot: 'dinner', recipe_id: 76, meal_id: 141,
    missing_ingredients: 0 };

  it('un repas retiré du plan se dit, et « Terminer » ferme alors la recette sans rien valider', async () => {
    const m = await monterCuisine({ commandes: {
      ...commandes(),
      'home_stock/meal/validate': () => { throw new RefusHA('not_found', 'Repas 139 introuvable.'); },
    } });
    await ouvrir();
    await m.pousser('sensor.home_stock_next_meal', 'Bol lentilles', REPAS_REPLANIFIE);
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    expect(m.racine.textContent).toContain("Ce repas n'est plus au plan.");
    expect(m.racine.querySelector('.recette-page')).not.toBeNull();

    appuyer(m.racine, '.recette-terminer');
    await vider();
    const validations = envoyees(m).filter((c) => c.type === 'home_stock/meal/validate');
    expect(validations.map((c) => c.meal_id)).toEqual([139]);
    expect(location.hash).toBe('');
    expect(m.racine.querySelector('[data-mvt="vue:recette"]')).toBeNull();
  });

  it('un not_found sur le repas que le capteur annonce encore reste un refus affiché', async () => {
    // Deux sujets : le même refus, mais le capteur annonce TOUJOURS le repas 139 — l'introuvable
    // porte alors sur autre chose (une recette, un produit) et le repas reste à valider.
    const m = await monterCuisine({ commandes: {
      ...commandes(),
      'home_stock/meal/validate': () => { throw new RefusHA('not_found', 'Recette 76 introuvable.'); },
    } });
    await ouvrir();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    expect(m.racine.textContent).toContain('Recette 76 introuvable.');
    expect(m.racine.querySelector('[data-mvt="vue:recette"]')).not.toBeNull();
  });

  it('un autre refus, capteur passé à un autre repas, reste un refus affiché', async () => {
    // Troisième sujet : le capteur a avancé, mais le refus ne dit pas « introuvable » — le repas
    // 139 existe encore, il se valide toujours d'ici une fois le stock rétabli.
    const m = await monterCuisine({ commandes: {
      ...commandes(),
      'home_stock/meal/validate': () => { throw new RefusHA('invalid_value', 'Stock insuffisant.'); },
    } });
    await ouvrir();
    await m.pousser('sensor.home_stock_next_meal', 'Bol lentilles', REPAS_REPLANIFIE);
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    expect(m.racine.textContent).toContain('Stock insuffisant.');
    expect(m.racine.querySelector('[data-mvt="vue:recette"]')).not.toBeNull();
  });

  it("hors ligne, « Terminer » est refusé VISIBLEMENT et rien n'est mis en file", async () => {
    // Le panneau a une file parce qu'on scanne dans un magasin sans réseau ; une tablette murale
    // est à trois mètres du routeur, QUI EST le serveur HA. Rejouer une validation de repas une
    // heure plus tard, sans témoin, décrémenterait un stock à l'aveugle.
    const m = await monterCuisine();
    await ouvrir();
    m.silence(60_000);
    await vider();
    const avant = envoyees(m).length;
    appuyer(m.racine, '.recette-terminer');
    await vider();
    appuyer(m.racine, '.recette-terminer');
    await vider();
    expect(envoyees(m)).toHaveLength(avant);
    expect(m.racine.querySelector('.recette-terminer')!.className).toContain('inactif');
  });

  // REVUE FINALE (2026-08-17) : `listerMinuteurs` (`minuteur.ts`) trie les ACTIFS D'ABORD — donc
  // dès qu'aucun minuteur ne tourne, `vuesMinuteurs[0]` est un minuteur EN PAUSE, dont le restant
  // est FIGÉ. Le bloc l'affichait quand même, comme un décompte qui descend. Cas courant en
  // cuisine : une cuisson mise en pause le temps de goûter.
  it('n affiche AUCUN décompte quand le seul minuteur est en pause', async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-reduire');
    await m.pousser('timer.cuisine', 'paused', { remaining: '0:07:32', duration: '0:10:00' });
    await vider();
    expect(m.racine.textContent).toContain('Étape 1/2');
    expect(m.racine.textContent).not.toContain('07:32');
  });

  // Contre-épreuve : un minuteur en pause NE MASQUE PAS celui qui tourne réellement.
  it('reprend le décompte du minuteur qui tourne même quand un autre est en pause', async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-reduire');
    await m.pousser('timer.cuisine', 'paused', { remaining: '0:01:00', duration: '0:10:00' });
    await m.pousser('timer.cuisine_2', 'active',
      { finishes_at: new Date(2026, 7, 17, 14, 7, 32).toISOString(), duration: '0:10:00' });
    await vider();
    expect(m.racine.textContent).toContain('Étape 1/2 · 07:32');
  });

  it('la recette réduite prime sur le mode minuteur', async () => {
    const m = await monterCuisine();
    await ouvrir();
    appuyer(m.racine, '.recette-reduire');
    // Une commande connue de HA : sans elle, la grille serait vide quel que soit le mode
    // (`estUtilisable`, `rendu/corps.ts`) et l'assertion ci-dessous ne prouverait rien.
    await m.pousser('fan.purificateur_air', 'off', {});
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(2026, 7, 17, 14, 7, 32).toISOString(), duration: '0:10:00' });
    await vider();
    expect(m.racine.textContent).toContain('Étape 1/2 · 07:32');
    // Le mode `minuteur` n'affiche AUCUNE commande (630 px mesurés) : si la préséance de la recette
    // n'était pas câblée, lancer une cuisson viderait la grille en même temps qu'il ferait
    // disparaître le point de reprise.
    expect(m.racine.querySelectorAll('.commande').length).toBeGreaterThan(0);
  });
});
