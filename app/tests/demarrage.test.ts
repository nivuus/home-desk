// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect, vi } from 'vitest';
import { startWithScreen } from '../src/demarrage';
import { PALETTE_MS } from '../src/mouvement/grammaire';
import { Connexion } from '../src/connexion';
import type { Ecran } from '../src/screen-types';
import type { EvenementEtat } from '../src/connexion';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { connexionFactice, ecranVide as piece, stockageAvecSession, stockageSansSession, monterDemarrage, vider } from './aides';
import { ECRANS } from '../src/ecran';

describe('startScreen', () => {
  it('sans session ouverte sur la tablette, affiche le message de session plutôt qu une page vide', async () => {
    const racine = document.createElement('div');
    await startWithScreen(racine, piece, { stockage: stockageSansSession });
    expect(racine.textContent).toContain('Session');
    expect(racine.textContent).toContain('connecte-toi');
  });

  // Ronde de correction 1 (CRITIQUE) : avant ce correctif, un `connecter()` qui rejette (jeton
  // de rafraîchissement révoqué, ou simple coupure Wi-Fi — le serveur HA est aussi le point
  // d'accès de la maison) ne déclenchait aucun `render()` : `#app` restait vide, sans le
  // moindre message. `void startScreen()` en tête de fichier avalait le rejet silencieusement.
  it('si la connexion échoue au démarrage, affiche un écran d erreur — jamais une page vide', async () => {
    const racine = document.createElement('div');
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice('echec'),
      minuteurFn: vi.fn() as any,   // on ne veut pas qu une vraie nouvelle tentative parte ici
    });

    expect(racine.innerHTML.trim()).not.toBe('');
    expect(racine.textContent).toContain('Connexion impossible');
    expect(racine.textContent).not.toContain('Session');   // pas confondu avec l écran « pas de jeton »
  });

  it('programme une nouvelle tentative après échec, avec le repli exponentiel de delaiReconnexion', async () => {
    const racine = document.createElement('div');
    const minuteurFn = vi.fn();
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice('echec'),
      minuteurFn: minuteurFn as any,
    });

    expect(minuteurFn).toHaveBeenCalledTimes(1);
    const [rappel, delai] = minuteurFn.mock.calls[0];
    expect(delai).toBe(1000);   // delaiReconnexion(0)
    expect(typeof rappel).toBe('function');
  });

  it('une nouvelle tentative qui réussit efface l écran d erreur et dessine le bandeau', async () => {
    const racine = document.createElement('div');
    const minuteurFn = vi.fn();
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice('echec', 'succes'),
      intervalFn: vi.fn() as any,
      minuteurFn: minuteurFn as any,
      maintenant: () => new Date(2026, 7, 1, 10, 30),
    });
    expect(racine.textContent).toContain('Connexion impossible');

    // On déclenche nous-mêmes la tentative programmée, sans attendre le vrai délai.
    const rappelProgramme = minuteurFn.mock.calls[0][0] as () => void;
    await rappelProgramme();

    expect(racine.textContent).not.toContain('Connexion impossible');
    expect(racine.querySelector('.heure')?.textContent).toBe('10:30');
  });

  // Tâche 20 : correctif de la bande sombre visible sous la page sur les trois tablettes —
  // `html`/`body` (fond de secours de `base.css`) ne pouvaient jusqu'ici jamais suivre l'ambiance
  // (jour/soir/nuit) de `#app`, `.m3`/`.sombre` étant scopées à `racine`, un DESCENDANT dont les
  // propriétés personnalisées CSS n'héritent jamais vers ses ancêtres. Vérifié ici plutôt que
  // supposé (cf. règle 6 du contexte) : sans le miroir posé dans `startScreen()`, ce test rougirait,
  // `document.documentElement` ne portant alors ni `.m3` ni `.sombre`.
  it('pose .m3 sur <html> et y reflète .sombre en pleine nuit, en plus de racine', async () => {
    const racine = document.createElement('div');
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => connexionFactice('succes'),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 2, 0),   // 2 h du matin : nuit, cf. momentDuJour
    });

    expect(document.documentElement.classList.contains('m3')).toBe(true);
    expect(racine.classList.contains('sombre')).toBe(true);
    expect(document.documentElement.classList.contains('sombre')).toBe(true);
  });

  // Complément du test ci-dessus : le miroir doit aussi RETIRER `.sombre` de `<html>` en plein
  // jour, exactement comme sur `racine` — sans quoi une tablette qui bascule de la nuit au jour
  // garderait un fond sombre figé sous la page. Écrit après le test « nuit » ci-dessus, dans le
  // même fichier (un seul `document` jsdom partagé par tout le fichier, cf. l'en-tête) : il prouve
  // aussi qu'aucune classe ne fuit d'un test au suivant, pas seulement que `.sombre` peut être
  // posée.
  it('retire .sombre de <html> en plein jour, sans fuite depuis le test précédent', async () => {
    const racine = document.createElement('div');
    let emettre: ((e: EvenementEtat) => void) | undefined;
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
      maintenant: () => new Date(2026, 7, 1, 14, 0),   // 14 h, soleil levé plus bas -> jour
    });
    emettre!({ entity_id: 'sun.sun', state: 'above_horizon', attributes: {} });
    await vider();

    expect(racine.classList.contains('sombre')).toBe(false);
    expect(document.documentElement.classList.contains('sombre')).toBe(false);
    expect(document.documentElement.classList.contains('m3')).toBe(true);
  });

  // I4 (revue finale) — LA PALETTE NE SE BASCULE QU'UNE FOIS PAR ÉTAT, PAS DEUX FOIS PAR PEINTURE.
  // `dessiner()` appelait `basculerPalette(moment !== 'jour')` en tête, puis
  // `basculerPalette(true)` en mode cinéma, 129 lignes plus bas et sans `return` entre les deux.
  // En journée pendant un film, la garde interne `sombreCourant` ne tenait donc JAMAIS : chaque
  // redessin retirait `.sombre` puis la remettait, reposait `.fondu-palette` sur `<html>` et
  // `#app`, et armait DEUX minuteurs de 600 ms. Aucun flash visible (les deux bascules tombent
  // dans la même tâche JS), mais deux recalculs de style de tout l'arbre par peinture — et
  // surtout `.fondu-palette *` armée en quasi-permanence, c'est-à-dire la transition de couleur
  // PERMANENTE que `base.css` s'interdit explicitement. Ce test compte les fondus armés : sans la
  // fusion des deux appels, il en verrait deux de plus à chaque état poussé.
  it('en plein jour pendant un film, la palette ne se rebascule pas à chaque peinture', async () => {
    const { racine, pousser } = await monterDemarrage(ECRANS.salon);
    await pousser('sun.sun', 'above_horizon');                       // plein jour
    await pousser('media_player.televiseur_salon_3', 'on');           // écran allumé → mode cinéma
    expect(racine.classList.contains('sombre')).toBe(true);     // le film gagne sur le jour

    // Compté APRÈS que l'état « jour + film » est atteint : ce qui doit être nul, ce sont les
    // bascules SUIVANTES. `basculerPalette` est le seul écrivain de `.sombre` sur `racine`.
    const bascules = vi.spyOn(racine.classList, 'toggle');
    // Trois rafales de plus, telles qu'une soirée entière en produit par minute.
    await pousser('media_player.televiseur_salon_3', 'on');
    await pousser('sensor.capteur_humain_temperature', '21');
    await pousser('media_player.televiseur_salon_3', 'on');

    expect(bascules.mock.calls.filter(([classe]) => classe === 'sombre')).toEqual([]);
    expect(racine.classList.contains('sombre')).toBe(true);
    bascules.mockRestore();
  });

  // The palette fade's end goes through the screen's own timer, like every other timer of the
  // screen: on the engine's default `setTimeout` it outlived the mounted screen and fired after
  // the test environment was torn down (`document is not defined`).
  it('the palette fade is timed by the screen timer, not a bare setTimeout', async () => {
    const { racine, pousser, minuteurFn } = await monterDemarrage(ECRANS.salon);
    await pousser('sun.sun', 'above_horizon');
    await pousser('media_player.televiseur_salon_3', 'on');
    expect(racine.classList.contains('fondu-palette')).toBe(true);
    expect(minuteurFn.mock.calls.map(([, ms]) => ms)).toContain(PALETTE_MS);
  });

  // Ronde de correction 2 (CRITIQUE, récidive) : `createConnection` était appelé à chaque
  // tentative, donc une nouvelle instance de `Connexion` à chaque échec. `connecter()` arme un
  // `setInterval` de surveillance du silence *avant* la ligne qui peut lever (`rafraichir()`) ;
  // la garde `silenceArme` de la tâche 3 protège une instance contre un double armement, mais
  // rien ne protégeait contre des instances neuves — chaque tentative échouée laissait un
  // minuteur tourner pour toujours sur une instance abandonnée. Lors d'une coupure Wi-Fi
  // prolongée (repli plafonné à 30 s), ça fait près de 2 900 minuteurs par jour sur une
  // tablette à 130 Mo de libre. Ce test utilise la vraie classe `Connexion` (pas le double
  // `ConnexionLike` des autres tests, qui ne pose aucun minuteur et ne peut donc pas prouver la
  // fuite) avec un `fetchFn` qui refuse systématiquement le rafraîchissement, pour forcer
  // plusieurs tentatives échouées de suite.
  it('plusieurs tentatives échouées de suite ne posent qu un seul minuteur de silence (pas de fuite)', async () => {
    // The connection retries a failed attempt by itself (global `setTimeout`): a fake clock keeps
    // that retry from firing after the test, and lets the test count it.
    vi.useFakeTimers();
    const racine = document.createElement('div');
    const intervalFn = vi.fn();
    const minuteurFn = vi.fn();
    const fetchFn = vi.fn().mockResolvedValue({
      ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }),
    }) as any;
    // `expires: 0` : toujours considéré périmé, donc `rafraichir()` — et son échec — se
    // déclenchent à chaque tentative, sans dépendre de l'horloge réelle.
    const jetonsPerimes = { access_token: 'a', refresh_token: 'r', expires: 0, clientId: 'c' };
    const stockage = { getItem: () => JSON.stringify(jetonsPerimes), setItem: vi.fn() } as any;

    class FauxWebSocket {
      onmessage: ((ev: any) => void) | null = null;
      onclose: (() => void) | null = null;
      send() {}
      constructor(public url: string) {}
    }

    await startWithScreen(racine, piece, {
      stockage,
      createConnection: (j) => new Connexion(j, {
        fetchFn, intervalFn: intervalFn as any, stockage,
        origineWs: 'ws://test', WebSocketImpl: FauxWebSocket as any,
      }),
      minuteurFn: minuteurFn as any,
    });
    const timersAfterFirstFailure = vi.getTimerCount();

    // Six tentatives programmées de plus, déclenchées à la main sans attendre les délais réels
    // (6 plutôt que 5 : la dernière valeur de `delaiReconnexion` atteint déjà le plafond de
    // 30 s à l'essai précédent — il en faut une de plus pour observer le plafond *répété*,
    // pas seulement atteint une fois).
    for (let i = 0; i < 6; i++) {
      const dernierRappel = minuteurFn.mock.calls[minuteurFn.mock.calls.length - 1][0] as () => Promise<void>;
      await dernierRappel();
    }

    expect(minuteurFn).toHaveBeenCalledTimes(7);   // 1 tentative initiale + 6 relances, toutes en échec
    expect(fetchFn).toHaveBeenCalledTimes(7);      // une tentative de rafraîchissement par essai
    expect(intervalFn).toHaveBeenCalledTimes(1);   // un seul minuteur de silence, jamais réarmé
    expect(racine.textContent).toContain('Connexion impossible');   // toujours pas de page vide

    // Ronde de correction 3 (point mineur) : la progression des délais n'était affirmée que
    // pour le tout premier essai ailleurs dans ce fichier. Ici, sur une vraie série d'échecs :
    // ça croît (1 s → 2 s → 4 s → 8 s → 16 s → 30 s) puis ça plafonne (30 s de nouveau au
    // septième essai, pas 60 s) — exactement `delaiReconnexion(0..6)`, déjà couvert
    // isolément dans `connexion.test.ts` mais jamais exercé ici en conditions réelles de retry.
    const delais = minuteurFn.mock.calls.map(([, delai]) => delai);
    expect(delais).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    // Six more failed attempts leave no more pending timers than the first one did: the
    // connection keeps ONE pending retry of its own, never a chain per failure.
    expect(vi.getTimerCount()).toBe(timersAfterFirstFailure);
    vi.useRealTimers();
  });

  // Ronde de correction 3 (IMPORTANT) : `createConnection`, `cx.surChangement(...)` et
  // `etat.surMaj(...)` s'exécutaient hors de tout `try/catch` dans `startScreen()`. Si l'un des
  // trois lève — la fabrique par défaut ne le fait jamais en pratique, mais rien ne l'interdit
  // à un `createConnection` injecté, et le docblock de `startScreen()` promettait à tort qu'il ne
  // lève jamais — le rejet n'était rattrapé nulle part : `index.ts` appelle `startScreen()` en
  // oublie-et-continue, donc `#app` restait vide. Exactement la classe de bug de la ronde 1,
  // revenue trois lignes plus haut. Ce test force `createConnection` à lever pour le prouver.
  it('si l initialisation (createConnection) lève, affiche un écran d erreur — jamais une page vide', async () => {
    const racine = document.createElement('div');
    await startWithScreen(racine, piece, {
      stockage: stockageAvecSession,
      createConnection: () => { throw new Error('globale absente ou fabrique cassée'); },
      minuteurFn: vi.fn() as any,
    });

    expect(racine.innerHTML.trim()).not.toBe('');
    expect(racine.textContent).toContain('Connexion impossible');
    expect(racine.textContent).not.toContain('Session');
  });

  // Tâche 7 (câblage) : `tests/interaction.test.ts` prouve que `createPress` est correct pris
  // isolément, mais rien n'y prouve qu'il est réellement branché sur les tuiles rendues par
  // l'application — c'est exactement la classe de défaut qu'un test unitaire de la seule
  // fonction ne peut pas voir (le brief l'illustrait dans `index.ts`, où `etat`/`cx` n'existent
  // pas ; voir le commentaire dans `demarrage.ts`). Ce test simule un vrai appui sur la tuile DOM
  // rendue par `startScreen()` et vérifie de bout en bout : le service HA est appelé avec les bons
  // arguments, et la tuile prend la classe `actif`, sans attendre aucune réponse de HA (rien ici
  // ne fait avancer de promesse entre le geste et l'assertion).
  //
  // Tâche 13 (mise à jour) : `light.lumiere_salon` porte désormais une jauge de luminosité
  // (`descripteurJauge`, `jauge.ts`) — sur une tuile à jauge, la bascule ne part plus au contact
  // mais au relâchement, SI le doigt n'a pas dépassé le seuil de glissement entre-temps (cf.
  // `geste.ts`). Un `pointerdown` suivi d'un `pointerup` SANS aucun `pointermove` reproduit
  // exactement ce cas (un vrai tap, doigt immobile) : `enReglage` reste `false`, la bascule part
  // donc bien au `pointerup`, encore sans attendre HA — seul le moment exact du test a changé,
  // pas ce qu'il prouve.
  it('un appui sur une commande rendue appelle le service et repeint la tuile en actif, immédiatement', async () => {
    const racine = document.createElement('div');
    const pieceLumiere: Ecran = {
      nom: 'Salon', temperature: 'sensor.capteur_humain_temperature',
      ambiances: [],
      commandes: [{ libelle: 'Lumières', icone: 'bulb', entite: 'light.lumiere_salon',
                    service: ['light', 'toggle'] }],
      synthese: [],
      extrasMaison: [],
      sources: [], ouvrants: [],
    };
    const appelerService = vi.fn();
    let emettre: ((e: EvenementEtat) => void) | undefined;

    await startWithScreen(racine, pieceLumiere, {
      stockage: stockageAvecSession,
      createConnection: () => ({
        connecter: () => Promise.resolve(),
        prete: () => Promise.resolve(),
        followEntities: () => {}, surChangement: (cb) => { emettre = cb; },
        appelerService,
        surSilence: (_cb: (ms: number) => void) => {},
        listerTaches: async () => [],
      envoyerCommande: async () => { throw new Error('websocket indisponible'); },
      abonner: () => {},
      }),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 10, 30),
    });
    // Simule l'arrivée de l'état initial (comme le ferait le `get_states` du vrai websocket).
    emettre!({ entity_id: 'light.lumiere_salon', state: 'off', attributes: {} });
    await vider();

    const tuileAvant = racine.querySelector('.commande')!;
    expect(tuileAvant.className).not.toContain('actif');

    tuileAvant.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    // Tâche 13 : la bascule (tuile à jauge) part au relâchement, pas au contact — cf. commentaire
    // ci-dessus. Aucun `pointermove` entre les deux : le doigt n'a jamais bougé, c'est un appui.
    tuileAvant.dispatchEvent(new Event('pointerup', { bubbles: true }));

    expect(appelerService).toHaveBeenCalledWith('light', 'toggle', { entity_id: 'light.lumiere_salon' });
    // `await vider()` depuis la coalescence des redessins (`Etat.notifier`) : l'état optimiste est
    // écrit sur-le-champ, son rendu part à la microtâche suivante — donc toujours AVANT que le
    // navigateur ne peigne la frame, ce qui laisse le retour tactile perceptiblement immédiat.
    await vider();
    const tuileApres = racine.querySelector('.commande')!;
    expect(tuileApres.className).toContain('actif');
  });

  // Tâche 8 bis : `alerteActive` (`contexte.ts`) existait et était testée depuis la tâche 2 sans
  // jamais être appelée par `dessiner()` — exactement la classe de défaut qu'un test unitaire de
  // `rendreCorps` seul (cf. tests/corps.test.ts) ne peut pas voir, comme pour l'appui ci-dessus.
  // `vi.setSystemTime` fige `Date.now()` (utilisé À LA FOIS par
  // `Etat.appliquer` pour `changeLe` et par `lastMotion` pour « bouge à l'instant ») sur la
  // même valeur que `maintenant()` injecté, pour que les deux horloges ne divergent jamais —
  // sans ça, un `Date.now()` réel très éloigné de la date fixe utilisée ailleurs dans ce fichier
  // ferait paraître la maison calme depuis « des jours », et l'alerte se replierait aussitôt.
  it('une alerte transitoire prend le premier plan (branchement réel dans dessiner, pas seulement rendreCorps isolé)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 1, 14, 0));
    const fetchOriginal = globalThis.fetch;
    // `chargerMeteo()` avale toute erreur (règle 4 du brief) : un rejet suffit, `demain` reste
    // `undefined`, sans quoi il faudrait aussi mocker `fetch` pour qu'il réponde une prévision.
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('réseau indisponible dans ce test')) as any;
    try {
      const racine = document.createElement('div');
      let emettre: ((e: EvenementEtat) => void) | undefined;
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
        maintenant: () => new Date(),   // même horloge (figée) que Date.now() ci-dessus
      });

      // Porte déverrouillée (règle transitoire de `alertes.ts` — ronde de correction 1 : la
      // fenêtre a été retirée des règles, cf. `alertes.ts`, elle est ouverte par une automation
      // de la maison elle-même et n'est donc plus une alerte valide) + un capteur de mouvement à
      // `on` : la maison bouge encore, l'alerte reste au premier plan (cf. `alerteActive`).
      emettre!({ entity_id: 'lock.aqara_smart_lock_u200_lite', state: 'unlocked', attributes: {} });
      emettre!({ entity_id: 'binary_sensor.capteur_humain', state: 'on', attributes: {} });
      await vider();
      // Just unlocked: a departure, the lock relocks itself (`DELAI_SERRURE_MS`, `alertes.ts`).
      expect(racine.querySelector('.alerte')).toBeNull();

      // Still unlocked five minutes later: the relock did not happen, the alert takes the block.
      vi.setSystemTime(new Date(2026, 7, 1, 14, 5));
      emettre!({ entity_id: 'binary_sensor.capteur_humain', state: 'off', attributes: {} });
      emettre!({ entity_id: 'binary_sensor.capteur_humain', state: 'on', attributes: {} });
      await vider();

      expect(racine.querySelector('.alerte')?.textContent).toContain('Porte déverrouillée');
      expect(racine.querySelector('.demain')).toBeNull();
      expect(racine.querySelector('.media')).toBeNull();
    } finally {
      globalThis.fetch = fetchOriginal;
      vi.useRealTimers();
    }
  });

  // Tâche 6 (2026-08-02) : deux tests vivaient ici, « sans alerte, un média en cours prend la
  // place du bloc Demain » et « une alerte prend le pas sur un média en cours quand les deux sont
  // actifs à la fois » — ils prouvaient la priorité alerte > `mediaEnCours` dans `dessiner()`.
  // `mediaEnCours` a disparu (cf. `contexte.ts`) : `dessiner()` ne calcule plus jamais de bloc
  // média pour la tête d'écran, la carte média (`rendu/media.ts`) sera rebranchée proprement à la
  // tâche 12 avec le moteur de modes. Les deux tests, qui n'auraient plus rien à distinguer,
  // disparaissent avec elle.

  // Tâche 18 : consultation et cochage d'une tâche, de bout en bout — la ligne de synthèse ouvre
  // la vue, un premier appui l'arme (protection contre un appui accidentel, jamais un appui
  // long), un second la confirme réellement. Comme le test d'appui ci-dessus, ceci vérifie le
  // câblage réel dans `demarrage.ts` : ni `tests/cochage.test.ts` (logique pure) ni
  // `tests/taches.test.ts` (rendu isolé) ne peuvent prouver que les deux sont bien reliés.
  it('la ligne de synthese ouvre la vue Taches ; un appui arme, le second confirme et coche', async () => {
    const racine = document.createElement('div');
    const pieceAvecTaches: Ecran = {
      nom: 'Salon', temperature: 'sensor.capteur_humain_temperature',
      ambiances: [], commandes: [], extrasMaison: [],
      synthese: [
        { entite: 'todo.maintenance', operateur: '>', valeur: 0, texte: '{etat} tâche{s} d\'entretien' },
      ],
      sources: [], ouvrants: [],
    };
    const appelerService = vi.fn();
    await startWithScreen(racine, pieceAvecTaches, {
      stockage: stockageAvecSession,
      createConnection: () => ({
        connecter: () => Promise.resolve(),
        prete: () => Promise.resolve(),
        followEntities: () => {}, surChangement: () => {},
        appelerService,
        surSilence: (_cb: (ms: number) => void) => {},
        listerTaches: async () => [{ uid: 'u1', texte: 'Changer une pile' }],
        envoyerCommande: async () => { throw new Error('websocket indisponible'); },
        abonner: () => {},
      }),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 10, 30),
    });

    racine.querySelector('.synthese')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(location.hash).toBe('#taches');
    // jsdom déclenche son propre `hashchange` de façon asynchrone (une vraie macro-tâche) quand
    // `location.hash` change — trop tard pour de simples micro-tâches (`await Promise.resolve()`)
    // sous timers réels : on le déclenche nous-mêmes, comme le fait déjà `tests/navigation.test.ts`
    // et `tests/pannes.test.ts` (vue Taches hors ligne) pour la même raison.
    window.dispatchEvent(new Event('hashchange'));
    // `chargerTaches()` (déclenché par ce hashchange dans demarrage.ts) résout sur une promesse
    // déjà tenue par le double `listerTaches` ci-dessus : quelques micro-tâches suffisent.
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();

    const ligne = racine.querySelector('.ligne-tache')!;
    expect(ligne.querySelector('.t')?.textContent).toBe('Changer une pile');
    expect(ligne.className).not.toContain('armee');

    ligne.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(appelerService).not.toHaveBeenCalled();   // premier appui : armé, rien envoyé encore
    expect(racine.querySelector('.ligne-tache')!.className).toContain('armee');
    expect(racine.querySelector('.ligne-tache .s')?.textContent).toBe('Toucher pour confirmer');

    racine.querySelector('.ligne-tache')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(appelerService).toHaveBeenCalledWith(
      'todo', 'update_item', { entity_id: 'todo.maintenance', item: 'u1', status: 'completed' },
    );
    // Retrait optimiste immédiat : la tâche cochée disparaît sans attendre un rechargement complet.
    // Tâche 3 (moteur de mouvement) : la vue « Tâches » passe désormais par `moteur.peindre()`, qui
    // clone la ligne sortante dans `#mvt-fantomes` le temps de sa sortie animée — un
    // `racine.querySelector('.ligne-tache')` NU trouverait ce clone (seul survivant de cette
    // classe une fois le vrai contenu réécrit). Scopé à `.taches-liste` (le conteneur RÉEL,
    // jamais cloné lui-même — seule la ligne l'est), la question reste EXACTEMENT celle d'origine :
    // le contenu réellement rendu ne porte plus la ligne, immédiatement, sans attendre l'animation.
    expect(racine.querySelector('.taches-liste .ligne-tache')).toBeNull();
    expect(racine.querySelector('.taches-vide')?.textContent).toBe('Aucune tâche');

    location.hash = '';   // ne contamine pas le prochain test de ce fichier
  });
});
