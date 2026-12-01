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
import { startWithScreen, type ConnexionLike } from '../src/demarrage';
import type { Ecran } from '../src/screen-types';
import { type EvenementEtat } from '../src/connexion';
import { ENTREE_MS, GARDE_MS } from '../src/mouvement/grammaire';

/** Délai « ceinture et bretelles » du moteur de mouvement (`moteur.ts`) : chaque traversée de vue
 *  pose un minuteur de retrait inconditionnel du fantôme sortant, EN PLUS de son retrait normal
 *  sur `finished` (une micro-tâche, déjà passée par `advanceTimersByTimeAsync(0)` ci-dessous). Ce
 *  second minuteur, lui, reste dans le registre des minuteurs factices jusqu'à échéance — sans
 *  effet visible (`calque.relacher` est idempotent) mais compté par `vi.getTimerCount()`. Les
 *  tests qui suivent avancent l'horloge de ce délai après CHAQUE traversée, avant de lire le
 *  compte : sans ça, ce filet de sécurité, sans rapport avec ce que ces tests vérifient (le
 *  dédoublonnage du retour automatique), s'ajouterait au compte et le fausserait. */
const GARDE_TRAVERSEE_MS = ENTREE_MS + GARDE_MS;

/** Revue finale (2026-08-06) — POURQUOI CES TESTS COMPTENT UN ÉCART ET NON UN NOMBRE ABSOLU.
 *
 *  Le compte de minuteurs factices n'appartient pas qu'à notre code : la mesure de cadence du
 *  moteur (`mesurer`, `src/mouvement.ts`) ouvre, à chaque verdict joué, une boucle
 *  `requestAnimationFrame` qui se referme quand `performance.now()` a avancé de la durée du
 *  verdict. Or `vi.useFakeTimers()` remplace `requestAnimationFrame` mais PAS `performance.now()` :
 *  la boucle est cadencée par l'horloge FACTICE et bornée par l'horloge RÉELLE. Combien de temps
 *  réel s'écoule pendant un `advanceTimersByTimeAsync(820)` dépend uniquement de la charge de la
 *  machine — la boucle est donc, ou n'est pas, encore vivante au moment où l'on compte.
 *
 *  Mesuré : la suite complète, exécutée dix fois d'affilée, faisait tomber ce compte de 1 à 2 sur
 *  environ la moitié des exécutions dès que la peinture s'alourdissait un peu (la revue finale y a
 *  ajouté un `getComputedStyle` par clone, cf. `figerTypographie`). En production, rien de tout
 *  cela n'existe : `requestAnimationFrame` et `performance.now()` y viennent de la même horloge.
 *
 *  Ce que ces tests doivent prouver — un retour armé à l'entrée, et JAMAIS un de plus quel que
 *  soit le nombre de contacts — se vérifie donc sur l'ÉCART : dix contacts rapprochés ne doivent
 *  rien ajouter au compte. Un empilement (le défaut réel, déjà payé trois fois par ce projet) le
 *  ferait bondir de dix. Que le retour ait bien été armé est prouvé séparément, plus bas, par le
 *  retour effectif à l'accueil au bout de 45 s. */
const CONTACTS_RAPPROCHES = 10;

const piece: Ecran = {
  nom: 'Salon', temperature: 'sensor.capteur_humain_temperature',
  ambiances: [], commandes: [], synthese: [], extrasMaison: [],
  sources: [], ouvrants: [],
};

const jetons = { access_token: 'a', refresh_token: 'r', expires: 0, clientId: 'c' };
const stockageAvecSession = { getItem: () => JSON.stringify(jetons), setItem: vi.fn() } as any;

function connexionFactice(): ConnexionLike {
  return {
    connecter: () => Promise.resolve(),
    prete: () => Promise.resolve(),
    followEntities: () => {}, surChangement: (_cb: (e: EvenementEtat) => void) => {},
    appelerService: vi.fn(),
    // Depuis la tâche 9, `ConnexionLike` porte aussi `surSilence` : aucun des tests de ce
    // fichier ne teste le grisage, donc pas besoin de faire autre chose que satisfaire le type.
    surSilence: (_cb: (ms: number) => void) => {},
    listerTaches: async () => [],
      envoyerCommande: async () => { throw new Error('websocket indisponible'); },
    abonner: () => {},
  };
}

// Un hash laissé à '#maison' par un test contaminerait le premier `dessiner()` du suivant (dans
// ce même fichier, donc le même `window`/`location` jsdom) : `startScreen()` regarderait
// `location.hash` avant même que ce test n'ait rien posé lui-même.
afterEach(() => { location.hash = ''; });

describe('navigation (nuit / toute la maison)', () => {

  // Tâche 18 : la vue « Tâches » est une deuxième « sous-vue » (au même titre que « Toute la
  // maison »), avec exactement les mêmes règles de retour automatique — même minuteur partagé,
  // jamais un empilement, jamais deux minuteurs concurrents en passant de l'une à l'autre.
  describe('vue Taches : memes regles de retour automatique et de glissement lateral que Toute la maison', () => {
    it('entrer sur #taches arme le retour a 45s (un seul minuteur), des contacts rapproches ne l empilent jamais', async () => {
      vi.useFakeTimers();
      const fetchOriginal = globalThis.fetch;
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('réseau indisponible dans ce test')) as any;
      try {
        const racine = document.createElement('div');
        await startWithScreen(racine, piece, {
          stockage: stockageAvecSession,
          createConnection: () => connexionFactice(),
          intervalFn: vi.fn() as any,
          minuteurFn: setTimeout,
          maintenant: () => new Date(2026, 7, 1, 14, 0),
        });

        location.hash = '#taches';
        await vi.advanceTimersByTimeAsync(0);
        expect(racine.querySelector('.taches-liste')).not.toBeNull();
        // Traversée accueil → « Tâches » : cf. `GARDE_TRAVERSEE_MS` en tête de fichier.
        await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
        // Écart, jamais compte absolu : cf. `CONTACTS_RAPPROCHES` en tête de fichier.
        const enVol = vi.getTimerCount();
        expect(enVol).toBeGreaterThanOrEqual(1);   // le hashchange a armé le retour

        for (let i = 0; i < CONTACTS_RAPPROCHES; i++) document.dispatchEvent(new Event('pointerdown'));
        expect(vi.getTimerCount()).toBe(enVol);   // dédoublonné, jamais empilé

        await vi.advanceTimersByTimeAsync(45_000);
        window.dispatchEvent(new Event('hashchange'));   // même limitation jsdom/fake-timers que le test « Toute la maison » ci-dessus
        // Traversée retour « Tâches » → accueil : cf. `GARDE_TRAVERSEE_MS` en tête de fichier.
        await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
        expect(location.hash).toBe('');
        expect(racine.querySelector('.taches-liste')).toBeNull();
        expect(racine.querySelector('.corps')).not.toBeNull();
      } finally {
        globalThis.fetch = fetchOriginal;
        vi.useRealTimers();
      }
    });

    // Tâche 10 bis : le réglage du minuteur (`#minuteur`) devient une troisième sous-vue plein
    // écran, exactement au même titre que « Toute la maison »/« Tâches » — même patron EXACT que
    // le test « #taches » ci-dessus, seul le hash et le marqueur DOM changent.
    it('entrer sur #minuteur arme le retour a 45s (un seul minuteur), des contacts rapproches ne l empilent jamais', async () => {
      vi.useFakeTimers();
      const fetchOriginal = globalThis.fetch;
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('réseau indisponible dans ce test')) as any;
      try {
        const racine = document.createElement('div');
        await startWithScreen(racine, piece, {
          stockage: stockageAvecSession,
          createConnection: () => connexionFactice(),
          intervalFn: vi.fn() as any,
          minuteurFn: setTimeout,
          maintenant: () => new Date(2026, 7, 1, 14, 0),
        });

        location.hash = '#minuteur';
        await vi.advanceTimersByTimeAsync(0);
        expect(racine.querySelector('.mn-reglage')).not.toBeNull();
        // Traversée accueil → réglage minuteur : cf. `GARDE_TRAVERSEE_MS` en tête de fichier.
        await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
        // Écart, jamais compte absolu : cf. `CONTACTS_RAPPROCHES` en tête de fichier.
        const enVol = vi.getTimerCount();
        expect(enVol).toBeGreaterThanOrEqual(1);   // le hashchange a armé le retour

        for (let i = 0; i < CONTACTS_RAPPROCHES; i++) document.dispatchEvent(new Event('pointerdown'));
        expect(vi.getTimerCount()).toBe(enVol);   // dédoublonné, jamais empilé

        await vi.advanceTimersByTimeAsync(45_000);
        window.dispatchEvent(new Event('hashchange'));   // même limitation jsdom/fake-timers que le test « Toute la maison » ci-dessus
        // Traversée retour réglage minuteur → accueil : cf. `GARDE_TRAVERSEE_MS` en tête de fichier.
        await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
        expect(location.hash).toBe('');
        expect(racine.querySelector('.mn-reglage')).toBeNull();
        expect(racine.querySelector('.corps')).not.toBeNull();
      } finally {
        globalThis.fetch = fetchOriginal;
        vi.useRealTimers();
      }
    });

    // Piège déjà payé trois fois dans ce projet, par trois portes différentes (cf.
    // `interaction.ts`) : passer d'une sous-vue à l'autre SANS repasser par l'accueil ne doit
    // jamais laisser deux minuteurs de retour vivants en même temps.
    //
    // Re-revue — SEUL SITE DU FICHIER OÙ L'ÉCART NE SUFFIT PAS. Partout ailleurs, les deux lectures
    // du compte encadrent des `dispatchEvent` synchrones : aucune horloge ne tourne entre elles,
    // donc aucune boucle de mesure de cadence ne peut naître ni mourir dans l'intervalle. Ici, il y
    // a une navigation ENTIÈRE entre les deux — deux `advanceTimersByTimeAsync`, et une seconde
    // traversée qui ouvre sa propre fenêtre de mesure. L'écart restait donc racé DANS LES DEUX
    // SENS (cf. `CONTACTS_RAPPROCHES` en tête de fichier pour la cause).
    //
    // On ne compte donc plus « les minuteurs » mais LES RETOURS : `startScreen` reçoit déjà son
    // `minuteurFn` du test, et `armerRetour` (`demarrage.ts`) annule le précédent par
    // `clearTimeout` global avant d'en reposer un. Enregistrer les deux bouts donne le nombre exact
    // de retours vivants, sans rien devoir à l'horloge réelle — et c'est une assertion PLUS
    // proche du sujet que le compte global qu'elle remplace.
    const armerDesRetours = () => {
      const poses: { id: unknown; ms: number }[] = [];
      const annules = new Set<unknown>();
      let clearOriginal: typeof clearTimeout | undefined;
      return {
        poser: ((cb: () => void, ms: number) => {
          const id = setTimeout(cb, ms);
          poses.push({ id, ms });
          return id;
        }) as unknown as typeof setTimeout,
        brancherAnnulations() {
          clearOriginal = globalThis.clearTimeout;
          globalThis.clearTimeout = ((id: never) => {
            annules.add(id);
            return clearOriginal!(id);
          }) as typeof clearTimeout;
        },
        debrancher() { if (clearOriginal) globalThis.clearTimeout = clearOriginal; },
        /** Les retours automatiques ARMÉS et pas encore annulés. `RETOUR_MS` est le seul délai de
         *  45 s posé par `demarrage.ts` : aucun autre minuteur ne peut être confondu avec lui. */
        retoursVivants: () => poses.filter((m) => m.ms === 45_000 && !annules.has(m.id)).length,
      };
    };

    it('passer de #maison a #taches sans repasser par l accueil ne double jamais le minuteur de retour', async () => {
      vi.useFakeTimers();
      const armes = armerDesRetours();
      const fetchOriginal = globalThis.fetch;
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('réseau indisponible dans ce test')) as any;
      try {
        const racine = document.createElement('div');
        await startWithScreen(racine, piece, {
          stockage: stockageAvecSession,
          createConnection: () => connexionFactice(),
          intervalFn: vi.fn() as any,
          minuteurFn: armes.poser,
          maintenant: () => new Date(2026, 7, 1, 14, 0),
        });
        armes.brancherAnnulations();

        location.hash = '#maison';
        await vi.advanceTimersByTimeAsync(0);
        // Traversée accueil → « Toute la maison » : cf. `GARDE_TRAVERSEE_MS` en tête de fichier.
        await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
        expect(armes.retoursVivants()).toBe(1);

        location.hash = '#taches';
        await vi.advanceTimersByTimeAsync(0);
        // Deuxième traversée, « Toute la maison » → « Tâches », même garde à laisser s'éteindre.
        await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
        // Le second retour a REMPLACÉ le premier : toujours UN SEUL vivant, jamais deux.
        expect(armes.retoursVivants()).toBe(1);
      } finally {
        armes.debrancher();
        globalThis.fetch = fetchOriginal;
        vi.useRealTimers();
      }
    });

    // Tâche 18 : glissement latéral entre l'accueil et une sous-vue (contrainte du propriétaire —
    // « le passage était brutal »). Tâche 3 (moteur de mouvement) : le sens n'est plus posé à la
    // main par `demarrage.ts` (`.entree-droite`/`.entree-gauche`, périmées) — c'est le moteur qui
    // le déduit lui-même de la clé `data-mvt="vue:…"` de la vue entrante (`comparer()`,
    // `diff.ts`). Ce test ne prouve donc plus qu'une classe est posée, mais que la vue rendue se
    // déclare bien au moteur — le jugement du SENS de la poussée revient à
    // `tests/moteur.test.ts` (`creerMoteur — traversée de vue`) et, à l'œil, à
    // `outils/verifier-rendu.mjs` sur la tablette réelle.
    it('la vue « Toute la maison » se déclare comme telle au moteur', async () => {
      const racine = document.createElement('div');
      await startWithScreen(racine, piece, {
        stockage: stockageAvecSession,
        createConnection: () => connexionFactice(),
        intervalFn: vi.fn() as any,
        minuteurFn: vi.fn() as any,
        maintenant: () => new Date(2026, 7, 1, 14, 0),
      });

      location.hash = '#maison';
      window.dispatchEvent(new Event('hashchange'));
      expect(racine.querySelector('[data-mvt="vue:maison"]')).not.toBeNull();
    });
  });
});
