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
import { ENTREE_MS, GARDE_MS, PALETTE_MS } from '../src/mouvement/grammaire';
import { vider } from './aides';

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
  it('entre 23h et 5h, l ecran de nuit remplace le bandeau et le corps', async () => {
    const racine = document.createElement('div');
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice(),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 23, 30),
    });

    expect(racine.querySelector('.nuit')).not.toBeNull();
    expect(racine.querySelector('.corps')).toBeNull();
    expect(racine.querySelector('.hn')?.textContent).toBe('23:30');
  });

  it('en journee, l ecran normal (bandeau + corps) reste affiche', async () => {
    const racine = document.createElement('div');
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice(),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 14, 0),
    });

    expect(racine.querySelector('.nuit')).toBeNull();
    expect(racine.querySelector('.corps')).not.toBeNull();
  });

  // 2026-08-28 — DÉFAUT MESURÉ SUR LA TABLETTE CUISINE. Une traversée de vue ne fait glisser que
  // l'élément marqué `data-mvt="vue:…"`, et ne garde en fond que le clone de celui qu'on quitte
  // (`moteur.ts`, verdict `traversee`). Tant que cette marque vivait sur `.corps` SEUL, le bandeau
  // — son frère, hors de la marque — était simplement retiré par `lit` au premier rendu de la
  // sous-vue : l'heure disparaissait NET au début du geste, et la bande de 121 px qu'elle occupe
  // restait vide pendant les 320 ms de l'ouverture de `#minuteur` (reproduit dans un vrai
  // Chromium, capture à 40 ms). L'accueil se déclare donc au moteur par une racine unique qui
  // contient les DEUX, `.ecran` : ce que le clone de fond montre est alors l'écran entier, tel
  // qu'il était.
  it('l accueil se declare au moteur par UNE racine de vue qui contient le bandeau ET le corps',
     async () => {
    const racine = document.createElement('div');
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice(),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 14, 0),
    });

    const vue = racine.querySelector('[data-mvt="vue:accueil"]');
    expect(vue, 'aucune racine de vue « accueil »').not.toBeNull();
    expect(vue!.querySelector('.cap'), 'le bandeau est hors de la vue : il sautera')
      .not.toBeNull();
    expect(vue!.querySelector('.corps')).not.toBeNull();
    // Et rien d'autre en enfant direct de la racine : un frère non marqué sauterait pareil.
    // `Array.from`, jamais un spread : `HTMLCollection` n'est itérable qu'avec `lib: DOM.Iterable`,
    // que la compilation du build (`rollup-plugin-typescript`) n'active pas — vitest passe par
    // esbuild, qui ne type-vérifie rien, donc l'avertissement ne se voit qu'au `npm run build`.
    expect(Array.from(racine.children).filter((e) => e.classList.contains('cap')))
      .toHaveLength(0);
  });

  // Ronde de correction 1 (IMPORTANT, relecteur) : inversé par rapport à la première version de
  // cette tâche, qui faisait primer un hash `#maison` déjà posé sur l'écran de nuit. En pratique
  // ce hash résiduel ne peut venir que d'une navigation antérieure (l'écran de nuit lui-même n'a
  // aucun bouton pour l'atteindre, cf. `rendu/nuit.ts`) : le cas d'usage central de l'écran de
  // nuit — ne réveiller personne en traversant le salon — prime sur ce résidu.
  it('l ecran de nuit prime sur un hash « #maison » deja pose (residu d une navigation anterieure)', async () => {
    const racine = document.createElement('div');
    location.hash = '#maison';   // état résiduel, posé AVANT le démarrage de cette instance
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice(),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 23, 30),
    });

    expect(racine.querySelector('.nuit')).not.toBeNull();
    expect(racine.querySelector('.grille')).toBeNull();
  });

  // Ronde de correction 1 (IMPORTANT, relecteur) : c'est LE scénario que la première version ne
  // couvrait pas. `dessiner()` est aussi rappelée toutes les 20 s par l'horloge (`d.intervalFn`),
  // sans qu'aucun contact n'ait eu lieu — c'est ce rappel qui doit faire reprendre la main à
  // l'écran de nuit dès que le moment bascule, pas seulement le retour automatique à 45 s (qui
  // aurait laissé jusqu'à 45 s de grille à 9 tuiles sur fond clair dans une pièce déjà passée en
  // pleine nuit).
  it('si l heure bascule en nuit pendant que « Toute la maison » est ouverte, l ecran de nuit reprend la main sans attendre le retour automatique', async () => {
    const racine = document.createElement('div');
    let maintenant = new Date(2026, 7, 1, 22, 58);
    const intervalFn = vi.fn();
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice(),
      intervalFn: intervalFn as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => maintenant,
    });

    location.hash = '#maison';
    window.dispatchEvent(new Event('hashchange'));
    expect(racine.querySelector('.grille')).not.toBeNull();
    expect(racine.querySelector('.nuit')).toBeNull();

    // Le rappel de l'horloge des 20 s (`d.intervalFn(dessiner, 20_000)`), déclenché à la main
    // sans dépendre d'un vrai minuteur : c'est lui qui fait avancer l'horloge affichée même sans
    // aucun changement d'entité ni aucun contact.
    const rappelHorloge = intervalFn.mock.calls.find(([, delai]) => delai === 20_000)?.[0] as
      (() => void) | undefined;
    expect(rappelHorloge, 'd.intervalFn(dessiner, 20_000) doit avoir été armé par startScreen()').toBeDefined();

    maintenant = new Date(2026, 7, 1, 23, 0);   // l'heure bascule, aucun contact entre-temps
    rappelHorloge!();
    // The whole-house view dissolves into the night screen: its clone lives in `#mvt-fantomes`
    // for the length of that fade, until the test double's animation concludes.
    await vider();

    expect(racine.querySelector('.nuit')).not.toBeNull();
    expect(racine.querySelector('.grille')).toBeNull();
  });

  // Piège critique (déjà payé 3 fois dans ce projet, cf. `interaction.ts`) : c'est le NOMBRE de
  // minuteurs vivants qui prouve le dédoublonnage, pas la valeur finale — deux minuteurs
  // identiques (toujours 45 s ici) peuvent très bien retomber sur le même résultat par
  // coïncidence sans que l'un n'ait jamais annulé l'autre.
  it('des contacts rapproches sur « Toute la maison » n arment jamais plus d un retour a la fois, et il ramene bien a l accueil apres 45s', async () => {
    vi.useFakeTimers();
    // `chargerMeteo()` (déclenché par `startScreen()`) appelle le `fetch` global réel (undici) :
    // sous timers factices, son mécanisme interne de délai pose lui-même un minuteur, ce qui
    // fausserait `vi.getTimerCount()` sans rapport avec ce que ce test vérifie. Un rejet
    // immédiat suffit : `chargerMeteo` avale toute erreur (règle 4 du brief, cf. `demarrage.ts`).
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

      // jsdom déclenche ici son propre `hashchange` de façon asynchrone (mais réelle) quand
      // `location.hash` change dans le corps du test : `advanceTimersByTimeAsync(0)` le laisse
      // s'exécuter avant d'inspecter quoi que ce soit.
      location.hash = '#maison';
      await vi.advanceTimersByTimeAsync(0);
      expect(racine.querySelector('.grille')).not.toBeNull();
      // Traversée accueil → « Toute la maison » : laisse le filet de sécurité du fantôme sortant
      // (cf. `GARDE_TRAVERSEE_MS` en tête de fichier) s'éteindre avant de compter, sans quoi il
      // s'ajouterait au minuteur de retour que ce test veut isoler.
      await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
      // Le hashchange a armé le retour (cf. `CONTACTS_RAPPROCHES` en tête de fichier pour la
      // raison de l'écart plutôt que d'un compte absolu).
      const enVol = vi.getTimerCount();
      expect(enVol).toBeGreaterThanOrEqual(1);

      // Dix contacts rapprochés (l'utilisateur qui parcourt les tuiles) : chacun doit annuler
      // le minuteur du précédent, jamais en empiler un de plus.
      for (let i = 0; i < CONTACTS_RAPPROCHES; i++) document.dispatchEvent(new Event('pointerdown'));
      expect(vi.getTimerCount()).toBe(enVol);

      await vi.advanceTimersByTimeAsync(45_000);
      // Vérifié isolément : jsdom ne déclenche pas son `hashchange` automatique quand
      // `location.hash` est modifié depuis l'intérieur d'un callback de minuteur factice
      // (limitation de l'interaction jsdom/`vi.useFakeTimers`, pas de notre code — un vrai
      // navigateur le fait toujours, en dehors de tout timer factice). On le déclenche donc
      // nous-mêmes ici, une seule fois, pour vérifier ce qu'un vrai navigateur ferait : que
      // notre propre écouteur (posé par `demarrage.ts`) redessine bien l'accueil quand le
      // minuteur ramène le hash à ''.
      window.dispatchEvent(new Event('hashchange'));
      // Traversée retour « Toute la maison » → accueil : encore une garde à laisser s'éteindre
      // avant de vérifier que la vue sortante ne laisse plus rien derrière elle.
      await vi.advanceTimersByTimeAsync(GARDE_TRAVERSEE_MS);
      expect(location.hash).toBe('');
      expect(racine.querySelector('.grille')).toBeNull();
      expect(racine.querySelector('.corps')).not.toBeNull();   // revenu à l'accueil (jour ici)
      // Pas d'assertion `getTimerCount() === 0` ici : la même limitation jsdom/fake-timers
      // laisse un minuteur interne « fantôme » posé par jsdom lui-même (pas par notre code, cf.
      // ci-dessus) après un changement de hash déclenché depuis un callback factice — vérifié
      // isolément avec un simple `setTimeout(() => { location.hash = ''; }, ...)` sans aucun
      // code applicatif : le compte ne redescend jamais à 0 dans ce cas précis, y compris quand
      // AUCUN écouteur n'est branché dessus. L'invariant « jamais plus d'un minuteur vivant » —
      // celui que ce test existe pour prouver — est déjà démontré ci-dessus (compte à 1, pas 11,
      // après les dix contacts rapprochés) ; il n'a pas besoin d'être re-démontré après un
      // retour dont l'artefact fausserait justement la mesure.
    } finally {
      globalThis.fetch = fetchOriginal;
      vi.useRealTimers();
    }
  });

  it('un contact hors de « Toute la maison » n arme jamais de retour (rien a annuler)', async () => {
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
      // 14 h sans `sun.sun` poussé : `soleilLeve` vaut faux, donc le tout premier `dessiner()`
      // voit un moment `soir` (`momentDuJour`) et bascule la palette sombre — un minuteur de
      // fondu (`PALETTE_MS`, tâche 7) est donc déjà en vol au montage, sans aucun rapport avec le
      // retour automatique que ce test vérifie. On le laisse s'éteindre avant de compter.
      await vi.advanceTimersByTimeAsync(PALETTE_MS);

      // Écart, jamais compte absolu (cf. `CONTACTS_RAPPROCHES` en tête de fichier) : une boucle de
      // mesure de cadence peut très bien être encore en vol ici, et elle n'a rien à voir avec le
      // retour automatique. Ce que ce test prouve, c'est que cinq contacts hors sous-vue
      // n'ajoutent AUCUN minuteur — un retour armé à tort en ferait apparaître un.
      const enVol = vi.getTimerCount();
      for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('pointerdown'));
      expect(vi.getTimerCount()).toBe(enVol);
    } finally {
      globalThis.fetch = fetchOriginal;
      vi.useRealTimers();
    }
  });

  // Deuxième piège déjà payé dans ce projet (cf. commentaire `interaction.ts`) : un écouteur
  // posé à CHAQUE rendu, plutôt qu'une fois pour toute la durée de vie de la page, s'accumule
  // silencieusement — invisible sur l'état final, visible seulement en comptant les poses.
  it('les ecouteurs hashchange et pointerdown ne sont poses qu une seule fois, meme apres plusieurs redessins', async () => {
    const racine = document.createElement('div');
    const posesWindow = vi.spyOn(window, 'addEventListener');
    const posesDocument = vi.spyOn(document, 'addEventListener');
    let emettre: ((e: EvenementEtat) => void) | undefined;

    try {
      await startWithScreen(racine, piece, {
        stockage: stockageAvecSession,
        createConnection: () => ({
          connecter: () => Promise.resolve(),
          prete: () => Promise.resolve(),
          followEntities: () => {}, surChangement: (cb) => { emettre = cb; },
          appelerService: vi.fn(),
          surSilence: (_cb: (ms: number) => void) => {},
          listerTaches: async () => [],
      envoyerCommande: async () => { throw new Error('websocket indisponible'); },
      abonner: () => {},
        }),
        intervalFn: vi.fn() as any,
        minuteurFn: vi.fn() as any,
        maintenant: () => new Date(2026, 7, 1, 14, 0),
      });

      const nbHashchange = () => posesWindow.mock.calls.filter(([type]) => type === 'hashchange').length;
      const nbPointerdown = () => posesDocument.mock.calls.filter(([type]) => type === 'pointerdown').length;
      expect(nbHashchange()).toBe(1);
      // Two, each set once: the sub-view return (`boot/wiring.ts`) and the touch that reopens a
      // collapsed wall (`boot/screen-tube.ts`).
      expect(nbPointerdown()).toBe(2);

      // Plusieurs redessins supplémentaires, déclenchés par de vrais changements d'état (comme
      // le ferait le websocket HA en continu) : aucun ne doit reposer un écouteur.
      emettre!({ entity_id: 'light.lumiere_salon', state: 'on', attributes: {} });
      emettre!({ entity_id: 'light.lumiere_salon', state: 'off', attributes: {} });
      emettre!({ entity_id: 'light.lumiere_salon', state: 'on', attributes: {} });

      expect(nbHashchange()).toBe(1);
      expect(nbPointerdown()).toBe(2);
    } finally {
      posesWindow.mockRestore();
      posesDocument.mockRestore();
    }
  });
});
