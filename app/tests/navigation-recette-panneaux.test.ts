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
import { vider } from './aides';
import { DEUX_ETAPES, APERCU, ligne, commandes, monterCuisine, ouvrir, appuyer, envoyees } from './navigation-aides';

// Un hash laissé à '#maison' par un test contaminerait le premier `dessiner()` du suivant (dans
// ce même fichier, donc le même `window`/`location` jsdom) : `startScreen()` regarderait
// `location.hash` avant même que ce test n'ait rien posé lui-même.
afterEach(() => { location.hash = ''; });

describe('vue recette (#recette)', () => {

  describe('minuteurs inline', () => {
    /** Une étape qui porte un minuteur, écrit par `pagesDepuisEtapes` sous la forme
     *  `#Pâtes:600` — le motif que `pageAvecMinuteurs` scanne. */
    const AVEC_TAG = {
      recipe: { id: 76, name: 'Bol', servings: 2 },
      steps: [{ position: 1, title: null, image_url: null,
                instructions: [{ text: 'Cuire', timer_label: 'Pâtes', timer_seconds: 600 }] }],
      ingredients: [],
    };
    const monterAvecTag = () => monterCuisine({ commandes: commandes(AVEC_TAG) });

    it('démarre un minuteur inline sur le premier créneau libre', async () => {
      const m = await monterAvecTag();
      await m.pousser('timer.cuisine', 'idle', {});
      await ouvrir();
      appuyer(m.racine, '.recette-minuteur');
      expect(m.envoyerCommande).toHaveBeenCalledWith({
        type: 'call_service', domain: 'input_text', service: 'set_value',
        service_data: { entity_id: 'input_text.minuteur_cuisine_nom', value: 'Pâtes' },
      });
      await vider();
      expect(m.appelerService).toHaveBeenCalledWith('timer', 'start',
        { entity_id: 'timer.cuisine', duration: '00:10:00' });
    });

    // `rendreVueRecette` appelle `actions.minuteur(nom, secondes)` avec la durée du TAG même quand
    // un minuteur de ce nom tourne déjà (il ne connaît pas les créneaux) — c'est CE câblage qui
    // arbitre. Sans lui, un appui sur une cuisson en cours ouvrirait un second créneau à 10 min.
    it('un appui sur un minuteur EN MARCHE le met en pause, jamais un second créneau', async () => {
      const m = await monterAvecTag();
      await m.pousser('input_text.minuteur_cuisine_nom', 'Pâtes', {});
      await m.pousser('timer.cuisine', 'active',
        { finishes_at: new Date(2026, 7, 17, 14, 3, 20).toISOString(), duration: '0:10:00' });
      await m.pousser('timer.cuisine_2', 'idle', {});
      await ouvrir();
      appuyer(m.racine, '.recette-minuteur');
      expect(m.appelerService).toHaveBeenCalledWith('timer', 'pause',
        { entity_id: 'timer.cuisine' });
      expect(m.appelerService).not.toHaveBeenCalledWith('timer', 'start',
        expect.objectContaining({ entity_id: 'timer.cuisine_2' }));
    });

    // JAMAIS `timer.change` : Home Assistant refuse (`beyond duration`, HTTP 500) tout `change` qui
    // porterait le restant au-delà de la durée du dernier `start` — piège déjà payé dans ce projet.
    it('un appui sur un minuteur EN PAUSE le reprend par timer.start recalculé', async () => {
      const m = await monterAvecTag();
      await m.pousser('input_text.minuteur_cuisine_nom', 'Pâtes', {});
      await m.pousser('timer.cuisine', 'paused', { remaining: '0:03:20', duration: '0:10:00' });
      await ouvrir();
      appuyer(m.racine, '.recette-minuteur');
      expect(m.appelerService).toHaveBeenCalledWith('timer', 'start',
        { entity_id: 'timer.cuisine', duration: '00:03:20' });
      expect(m.appelerService).not.toHaveBeenCalledWith('timer', 'change', expect.anything());
    });
  });

  describe('panneau ingrédients', () => {
    it('affiche le plan de décrément, en lecture', async () => {
      const m = await monterCuisine({ commandes: commandes(
        DEUX_ETAPES(), APERCU([ligne('Lentilles', '200 g')])) });
      await ouvrir();
      appuyer(m.racine, '.recette-ingredients');
      await vider();
      expect(m.racine.textContent).toContain('Lentilles');
      expect(m.racine.textContent).toContain('200 g');
      expect(m.racine.querySelectorAll('.ing-retirer')).toHaveLength(0);
    });

    it('signale un ingrédient manquant à partir du statut de sa ligne', async () => {
      // `blocking` est une liste de MOTIFS (`["short"]`), jamais d'ingrédients : la mention se
      // pose sur la ligne qui porte `status: 'short'`, la seule qui sait de qui on parle.
      const m = await monterCuisine({ commandes: commandes(
        DEUX_ETAPES(),
        { ...APERCU([ligne('Feta', '100 g', 'short')]), blocking: ['short'] }) });
      await ouvrir();
      appuyer(m.racine, '.recette-ingredients');
      await vider();
      expect(m.racine.querySelector('.ing-stock.manque')?.textContent).toContain('manquant');
    });

    it("n'envoie AUCUNE commande à l'ouverture du panneau", async () => {
      // Le plan de décrément a été demandé UNE FOIS à l'ouverture de la vue, et il ne bouge pas
      // pendant qu'on cuisine.
      const m = await monterCuisine();
      await ouvrir();
      const avant = envoyees(m).length;
      appuyer(m.racine, '.recette-ingredients');
      await vider();
      expect(envoyees(m)).toHaveLength(avant);
    });

    // La rangée de flèches est PARTAGÉE (`rendu/recette.ts`) : panneau ouvert, elle pagine les
    // ingrédients, pas les étapes. Deux index distincts à porter ici — un seul les mélangerait.
    it('les flèches paginent les ingrédients quand le panneau est ouvert, jamais les étapes', async () => {
      const cinq = [1, 2, 3, 4, 5].map((n) => ligne(`Produit ${n}`, '1 g'));
      const m = await monterCuisine({ commandes: commandes(DEUX_ETAPES(), APERCU(cinq)) });
      await ouvrir();
      appuyer(m.racine, '.recette-ingredients');
      await vider();
      expect(m.racine.querySelector('.recette-pages')?.textContent).toBe('1/2');
      appuyer(m.racine, '.recette-suiv');
      await vider();
      expect(m.racine.querySelector('.recette-pages')?.textContent).toBe('2/2');
      expect(m.racine.textContent).toContain('Produit 5');

      // L'étape, elle, n'a pas bougé : on retrouve la page 1 en refermant le panneau.
      appuyer(m.racine, '.ing-fermer');
      await vider();
      expect(m.racine.querySelector('.recette-pages')?.textContent).toBe('1/2');
    });

    // Jeton de course : deux ouvertures peuvent se croiser (« Terminer » puis réouverture pendant
    // que les lectures de la précédente pendent). Sans jeton, la réponse la plus ANCIENNE, arrivée
    // en dernier, écraserait la vue avec les données d'une recette qui n'est plus affichée.
    it('ignore la réponse d une lecture périmée, même arrivée après la plus récente', async () => {
      const resolveurs: ((v: unknown) => void)[] = [];
      const m = await monterCuisine({ commandes: {
        ...commandes(),
        'home_stock/meal/preview': () => new Promise((r) => { resolveurs.push(r); }),
      } });
      await ouvrir();
      expect(resolveurs).toHaveLength(1);
      // On termine (deux appuis) puis on rouvre : la première lecture reste en vol.
      appuyer(m.racine, '.recette-terminer');
      await vider();
      appuyer(m.racine, '.recette-terminer');
      await vider();
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await vider();
      await ouvrir();
      expect(resolveurs).toHaveLength(2);

      resolveurs[1]!(APERCU([ligne('Nouvel ingrédient')]));
      await vider();
      resolveurs[0]!(APERCU([ligne('Ancien ingrédient')]));
      await vider();
      appuyer(m.racine, '.recette-ingredients');
      await vider();
      expect(m.racine.textContent).toContain('Nouvel ingrédient');
      expect(m.racine.textContent).not.toContain('Ancien ingrédient');
    });
  });
});
