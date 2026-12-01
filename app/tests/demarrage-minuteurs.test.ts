// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect, vi } from 'vitest';
import { niveauDemande } from '../src/mouvement';
import type { Ecran } from '../src/screen-types';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { monterDemarrage, vider } from './aides';
import { ECRANS } from '../src/ecran';


// Tâche 7 (câblage) : les tâches 1 à 6 ont construit la logique pure (`minuteur.ts`), le rendu
// (`rendu/minuteur.ts`), la déclaration des slots (`ecran.ts`) et la priorité du mode
// (`modes.ts`) — mais rien ne les reliait encore. Comme pour l'appui sur une commande ou le
// cochage d'une tâche plus haut dans ce fichier, c'est le seul niveau où l'on peut prouver que
// le geste réel sur le DOM aboutit au bon appel de service `timer.*`.
/** Presses the displayed card's button `i` (0, 1, 2): down then up in place, as a card button acts
 *  on release (`cardPress`, `rendu/card-frame.ts`). */
function boutonCarte(racine: HTMLElement, i: number): void {
  const el = racine.querySelectorAll('.carte .actions > *')[i];
  expect(el?.classList.contains('bouton'), `card button ${i} must be drawn`).toBe(true);
  for (const type of ['pointerdown', 'pointerup']) {
    el.dispatchEvent(new PointerEvent(type, { clientX: 10, clientY: 10, pointerId: 1, bubbles: true }));
  }
}

describe('minuteurs de cuisine', () => {
  const cuisine = ECRANS.cuisine;

  // `monterCuisine()` ne surcharge pas `maintenant` : l'horloge interne de l'écran reste donc
  // celle par défaut de `monterDemarrage` (1er août 2026, 14 h, cf. `tests/aides.ts`), PAS
  // `Date.now()` réel. Un `finishes_at` construit à partir de `Date.now()` (l'horloge MURALE, la
  // seule que `restantPublie`, `src/minuteur.ts`, sait lire) diverge donc de cette horloge interne
  // d'autant de temps que le calendrier réel a avancé depuis cette date fixe — déjà plus de 45 h
  // au moment d'écrire ce test. Même piège, déjà documenté et corrigé plus haut dans ce fichier
  // pour l'alerte transitoire (`vi.setSystemTime`) : ici, plus simple, `finishes_at` est calculé
  // depuis cette même horloge fixe plutôt que depuis l'horloge réelle, ce qui rend le test stable
  // quel que soit le jour où la suite est exécutée.
  const MAINTENANT_FIXE = new Date(2026, 7, 1, 14, 0).getTime();

  async function monterCuisine(options: Parameters<typeof monterDemarrage>[1] = {}) {
    const m = await monterDemarrage(cuisine, options);
    await m.pousser('timer.cuisine', 'idle', {});
    await m.pousser('timer.cuisine_2', 'idle', {});
    await m.pousser('timer.cuisine_3', 'idle', {});
    return m;
  }

  it('rend la tuile d\'entrée sur une pièce qui déclare des minuteurs', async () => {
    const m = await monterCuisine();
    expect(m.racine.querySelector('[data-minuteur-entree]')).not.toBeNull();
  });

  it('n\'en rend aucune sur une pièce qui n\'en déclare pas', async () => {
    const m = await monterDemarrage(ECRANS.salon);
    expect(m.racine.querySelector('[data-minuteur-entree]')).toBeNull();
  });

  // Tâche 10 bis (arbitrage du propriétaire, 2026-08-03) : le réglage mesurait 718 px dans le
  // bloc central (−133 px) — il devient donc une sous-vue plein écran, exactement comme
  // « Toute la maison »/« Tâches » (`#minuteur`, `estSousVue`). Conséquence directe : plus de
  // bandeau, plus de rangée de commandes, plus de ligne de synthèse pendant qu'il est ouvert.
  it('ouvre le réglage en plein écran, pas dans le bloc central', async () => {
    const m = await monterCuisine();
    m.racine.querySelector<HTMLElement>('[data-minuteur-entree]')!
      .dispatchEvent(new Event('pointerdown'));
    expect(location.hash).toBe('#minuteur');
    expect(m.racine.querySelector('.mn-reglage')).not.toBeNull();
    // Tâche 3 (moteur de mouvement) : cette entrée est désormais une TRAVERSÉE de vue — l'accueil
    // sortant est poussé, cloné le temps de son animation dans `#mvt-fantomes` (cf. `moteur.ts`).
    // `vider()` laisse cette animation se conclure (le clone d'`Element.animate` du double de test
    // résout `finished` en une micro-tâche) AVANT de vérifier que le contenu RÉEL ne porte plus
    // rien de l'accueil — sans quoi le clone, seul survivant de ces classes, ferait échouer les
    // trois assertions suivantes alors que la vue réellement rendue est déjà correcte.
    await vider();
    // Plein écran : ni bandeau (`.cap`), ni rangée de commandes, ni ligne de synthèse.
    expect(m.racine.querySelector('.commandes')).toBeNull();
    expect(m.racine.querySelector('.cap')).toBeNull();
    expect(m.racine.querySelector('.synthese')).toBeNull();
    location.hash = '';
  });

  it('règle la durée et l\'étiquette, puis démarre le premier slot libre', async () => {
    const m = await monterCuisine({ commandes: { call_service: () => null } });
    m.racine.querySelector<HTMLElement>('[data-minuteur-entree]')!
      .dispatchEvent(new Event('pointerdown'));

    m.racine.querySelector<HTMLElement>('[data-action="plus"]')!
      .dispatchEvent(new Event('pointerdown'));
    m.racine.querySelectorAll<HTMLElement>('.mn-etiquette')[0]
      .dispatchEvent(new Event('pointerdown'));
    m.racine.querySelector<HTMLElement>('[data-action="demarrer"]')!
      .dispatchEvent(new Event('pointerdown'));

    expect(m.envoyerCommande).toHaveBeenCalledWith({
      type: 'call_service', domain: 'input_text', service: 'set_value',
      service_data: { entity_id: 'input_text.minuteur_cuisine_nom', value: 'Pâtes' },
    });
    expect(m.appelerService).toHaveBeenCalledWith('input_number', 'set_value',
      { entity_id: 'input_number.duree_minuteur_cuisine', value: 12 });
    await vider();
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'start',
      { entity_id: 'timer.cuisine', duration: '00:12:00' });
  });

  // Measured on the kitchen tablet (2026-11-13): started before its label was written, the timer
  // card came in as « N° 1 » and swapped to its label 160 ms later — a flicker between two states.
  it('ne démarre le minuteur qu\'une fois son étiquette écrite par Home Assistant', async () => {
    let ecrire: (v: unknown) => void = () => {};
    const m = await monterCuisine({
      commandes: { call_service: () => new Promise((r) => { ecrire = r; }) },
    });
    m.racine.querySelector<HTMLElement>('[data-minuteur-entree]')!
      .dispatchEvent(new Event('pointerdown'));
    m.racine.querySelectorAll<HTMLElement>('.mn-etiquette')[0]
      .dispatchEvent(new Event('pointerdown'));
    m.racine.querySelector<HTMLElement>('[data-action="demarrer"]')!
      .dispatchEvent(new Event('pointerdown'));
    await vider();
    expect(m.appelerService).not.toHaveBeenCalledWith('timer', 'start', expect.anything());
    ecrire(null);
    await vider();
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'start',
      { entity_id: 'timer.cuisine', duration: '00:07:00' });
  });

  it('démarre quand même le minuteur si l\'étiquette n\'a pas pu être écrite', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = await monterCuisine();   // `call_service` not doubled: the command rejects
    m.racine.querySelector<HTMLElement>('[data-minuteur-entree]')!
      .dispatchEvent(new Event('pointerdown'));
    m.racine.querySelector<HTMLElement>('[data-action="demarrer"]')!
      .dispatchEvent(new Event('pointerdown'));
    await vider();
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'start',
      { entity_id: 'timer.cuisine', duration: '00:07:00' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('input_text.minuteur_cuisine_nom'));
    warn.mockRestore();
  });

  it('revient à l\'accueil après avoir démarré', async () => {
    const m = await monterCuisine();
    m.racine.querySelector<HTMLElement>('[data-minuteur-entree]')!
      .dispatchEvent(new Event('pointerdown'));
    m.racine.querySelector<HTMLElement>('[data-action="demarrer"]')!
      .dispatchEvent(new Event('pointerdown'));
    expect(location.hash).toBe('');
    await vider();
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'start',
      { entity_id: 'timer.cuisine', duration: '00:07:00' });
  });

  // Card-stack task 6: the list's « Nouveau » left with the timer block. Under the timer card the
  // Ambiance row drops and the entry tile takes the first place of the controls grid: it is the
  // one way in, and opens the same full screen (`actions.ouvrir()`).
  it('under the timer card, the entry tile in the grid opens the same full screen', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 60_000).toISOString() });
    await m.pousser('timer.cuisine_2', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 60_000).toISOString() });
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]')).not.toBeNull();
    m.racine.querySelector<HTMLElement>('.commandes [data-minuteur-entree]')!
      .dispatchEvent(new Event('pointerdown'));
    expect(location.hash).toBe('#minuteur');
    location.hash = '';
  });

  // Tâche 10 bis, remplaçant du garde-fou `if (reglageMinuteur && !slotLibre) reglageMinuteur =
  // false` (supprimé avec l'état local) : si le dernier emplacement se remplit PENDANT que la
  // sous-vue reste ouverte (minuteur vocal), `ouvrir()` n'aurait de toute façon pas pu s'ouvrir à
  // cet instant, et `startScreen()` refuse déjà tout seul (`premierSlotLibre === null`). Aucun appel
  // de service ne doit en sortir.
  it('« Démarrer » ne fait rien si le dernier emplacement se remplit pendant que le réglage est ouvert', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 60_000).toISOString() });
    await m.pousser('timer.cuisine_2', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 60_000).toISOString() });
    m.racine.querySelector<HTMLElement>('[data-minuteur-entree]')!
      .dispatchEvent(new Event('pointerdown'));
    expect(location.hash).toBe('#minuteur');

    await m.pousser('timer.cuisine_3', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 60_000).toISOString() });
    m.racine.querySelector<HTMLElement>('[data-action="demarrer"]')!
      .dispatchEvent(new Event('pointerdown'));
    expect(m.appelerService).not.toHaveBeenCalledWith('timer', 'start', expect.anything());
    location.hash = '';
  });

  it('rend deux commandes pendant qu\'un minuteur tourne : la carte gravit l\'échelle', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 60_000).toISOString() });
    // Card-stack plan, task 1: the timer is a `carte`, which the ladder fits with two controls at
    // 585 px (it used to be a 215 px block that left none). Task 6: the Ambiance row dropped, the
    // entry tile is the first of the two places.
    const places = m.racine.querySelectorAll('.commandes .commande');
    expect(places).toHaveLength(2);
    expect(places[0].hasAttribute('data-minuteur-entree')).toBe(true);
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]')).not.toBeNull();
  });

  it('affiche le décompte dès qu\'un minuteur tourne, et le retire à la fin', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]')).not.toBeNull();
    await m.pousser('timer.cuisine', 'idle', {});
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]')).toBeNull();
    expect(m.racine.querySelector('.prevision, .corps')).not.toBeNull();
  });

  it('rallonge par timer.start avec une durée recalculée, jamais timer.change', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
    boutonCarte(m.racine, 0);                                        // the card's « +1 min »
    // 300 s restantes + 60 s = 6 min. `timer.change` échouerait ici côté HA (relevé en tâche 1).
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'start',
      { entity_id: 'timer.cuisine', duration: '00:06:00' });
    expect(m.appelerService).not.toHaveBeenCalledWith('timer', 'change', expect.anything());
  });

  // Tâche 10 bis : la fermeture après 45 s d'inactivité n'est plus un mécanisme propre au
  // réglage (`armerFermetureReglage`, supprimé) — c'est désormais le retour automatique GÉNÉRIQUE
  // des sous-vues (`estSousVue`/`armerRetour`), déjà prouvé pour `#maison`/`#taches` et étendu à
  // `#minuteur` par `tests/navigation.test.ts`. Un test qui le re-prouverait ici ne ferait que
  // rejouer le même mécanisme sous un autre nom.

  // Ronde de correction 1 (revue du coordinateur) : `ancresMinuteurs` était posée APRÈS les trois
  // retours anticipés de `dessiner()` (nuit, « Toute la maison », « Tâches ») — jamais recalculée
  // sur ces trois chemins, donc figée sur la dernière carte d'un rendu « normal » alors que le bloc
  // des minuteurs a disparu du DOM.
  //
  // Tâche 8 : le pont `__ancresMinuteurs` qui servait à observer cette carte de l'extérieur (avant
  // que quoi que ce soit ne la consulte) est retiré — son propre lecteur, le tic d'une seconde,
  // rend la preuve observable directement dans le DOM, la vraie preuve : `.minuteurs` disparaît, et
  // le tic appelé APRÈS ce changement de vue ne lève pas et ne réintroduit aucun temps (branche
  // défensive de `tictacMinuteurs` — le bloc a changé entre deux tics, cf. son commentaire).
  it('vide la carte des ancres de minuteur en sortant vers une sous-vue', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]')).not.toBeNull();

    location.hash = '#maison';
    window.dispatchEvent(new Event('hashchange'));
    // Tâche 3 : traversée de vue accueil → « Toute la maison » — même raison qu'au test « ouvre le
    // réglage en plein écran » ci-dessus, l'accueil sortant (minuteur compris) survit le temps
    // d'une micro-tâche dans `#mvt-fantomes`.
    await vider();
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]')).toBeNull();

    const tic = m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 1000).map((c: any[]) => c[0]);
    expect(() => { for (const t of tic) t(); }).not.toThrow();
    expect(m.racine.querySelector('.mn-temps')).toBeNull();

    location.hash = '';   // ne contamine pas le prochain test de ce fichier
  });

  // Ronde de correction 1 (revue du coordinateur) : `!slotLibre` seul confondait « saturé » (trois
  // minuteurs en cours) et « aucun état `timer.*` encore connu » (chargement de la page, silence
  // après un redémarrage HA) sous la même apparence grisée/inerte — un bouton dont l'inertie ne
  // s'explique pas est le bouton mort que ce projet traque partout. `monterCuisine()` pousse
  // volontairement les trois `idle` d'emblée (aucun des autres tests ne voit donc ce troisième
  // état) : celui-ci monte la pièce SANS pousser aucun état de `timer.*`.
  it('la tuile reste normale tant qu\'aucun état de minuteur n\'est encore connu (pas encore saturée)', async () => {
    const m = await monterDemarrage(cuisine);
    const tuile = m.racine.querySelector<HTMLElement>('[data-minuteur-entree]')!;
    expect(tuile).not.toBeNull();
    expect(tuile.className).not.toContain('inactif');
  });

  it('pause un minuteur en marche', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
    boutonCarte(m.racine, 1);
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'pause', { entity_id: 'timer.cuisine' });
  });

  // `reprendre` est le seul appel de ce fichier dont la justesse tient à l'ABSENCE d'un argument :
  // `timer.start` SANS `duration` reprend un minuteur en pause là où il s'était arrêté ; avec une
  // `duration`, HA le relancerait de zéro. Une régression qui ajouterait `{ duration: … }` par
  // symétrie avec `start`/`ajuster` (qui, eux, EN passent une) romprait ce comportement sans
  // qu'aucun autre test ne le voie.
  it('reprend un minuteur en pause SANS repartir de zéro (aucune duration)', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'paused', { remaining: '00:02:00' });
    boutonCarte(m.racine, 1);
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'start', { entity_id: 'timer.cuisine' });
  });

  it('annule un minuteur', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
    boutonCarte(m.racine, 2);
    expect(m.appelerService).toHaveBeenCalledWith('timer', 'cancel', { entity_id: 'timer.cuisine' });
  });

  // `fermer` n'a AUCUN point d'entrée DOM aujourd'hui : `rendreReglageMinuteur` (`rendu/minuteur.ts`,
  // gelé à 149 lignes/6 fonctions depuis la revue de tâche 6, cf. brief) ne l'appelle nulle part —
  // seule la fermeture temporisée des 45 s (déjà testée plus haut) referme réellement le réglage
  // dans ce fichier. Un test qui « couvrirait » `fermer` ici ne ferait donc que rejouer ce même
  // mécanisme sous un autre nom, sans jamais passer par `actions.fermer()` : ça resterait vert même
  // si son corps était vidé. Signalé tel quel au rapport plutôt que fabriquer un test complaisant.

  // Tâche 8 : le tic d'une seconde qui fait DESCENDRE le décompte entre deux redessins — Home
  // Assistant ne republie `timer.cuisine` qu'à ses changements d'état, jamais seconde par
  // seconde. `finishes_at` est calculé depuis `MAINTENANT_FIXE` (l'horloge injectée à
  // `monterDemarrage`, cf. plus haut), jamais `Date.now()` réel — même piège déjà documenté pour
  // les autres tests de ce describe : un `finishes_at` calé sur l'horloge murale réelle
  // diverge de l'horloge fixe de plusieurs dizaines d'heures, et `restantS` initial serait alors
  // n'importe quoi plutôt que les 300 s attendues.
  it('fait descendre le temps sans redessiner', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
    const avant = m.racine.querySelector('.mn-temps')!.textContent;

    const tic = m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 1000).map((c: any[]) => c[0]);
    expect(tic.length).toBeGreaterThan(0);
    const depart = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(depart + 10_000);
    for (const t of tic) t();

    expect(m.racine.querySelector('.mn-temps')!.textContent).not.toBe(avant);
    expect(m.racine.querySelector('.mn-temps')!.textContent).toBe('04:50');
    vi.mocked(performance.now).mockRestore();
  });

  it('ne touche à rien quand le minuteur est en pause', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'paused', { remaining: '0:05:00' });
    const tic = m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 1000).map((c: any[]) => c[0]);
    const depart = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(depart + 30_000);
    for (const t of tic) t();
    expect(m.racine.querySelector('.mn-temps')!.textContent).toBe('05:00');
    vi.mocked(performance.now).mockRestore();
  });

  // Tâche 15 (arbitrage du propriétaire, 2026-08-03) — LE PENDANT EXACT, ET VOLONTAIREMENT
  // CONTRAIRE, DE « mouvement=aucun (URL) : le tic n'écrit pas --progression » (describe
  // `tictacProgression — les trois refus`, plus haut dans ce fichier). Les deux tics partageaient
  // ce refus ; le décompte ne le partage plus. La parité que ce projet a voulue entre les deux
  // tics est rompue ICI, délibérément, et les deux tests doivent rester lisibles côte à côte pour
  // que personne ne « rétablisse la cohérence » en six mois sans savoir ce qu'il défait :
  //   · rail média figé sous `mouvement=aucun`     → ne ment à personne (la chanson avance quand même) ;
  //   · décompte figé sous `mouvement=aucun`       → ment (il fait croire qu'il reste du temps).
  // Tâche 8 (moteur de mouvement) : `niveauInitial` (`demarrage.ts`) ne descend plus tout seul en
  // cours de route — c'était vrai avant cette tâche (l'ancien `niveau`/`degrader` global). Ce
  // qu'il reste à prouver ici est donc plus modeste qu'avant : que l'URL demandée par ce test
  // parse bien en `aucun` (`niveauDemande`, `src/mouvement.ts`) — sans quoi ce test resterait vert
  // même si `?mouvement=aucun` n'était jamais lu, et ne prouverait alors plus rien du tout. La
  // preuve plus FORTE, que `demarrage.ts` CONSOMME bien cette valeur, est déjà apportée par le
  // test jumeau du rail (describe `tictacProgression`, plus haut) : les deux tics partagent la
  // MÊME lecture de `niveauInitial`, il n'y a pas besoin de la reprouver deux fois.
  it('mouvement=aucun (URL) : le décompte descend QUAND MÊME, contrairement au rail média', async () => {
    // `niveauDemande` lit `location.href` une seule fois, à la construction de `startScreen()` : le
    // paramètre doit être posé AVANT de monter (même précaution que le test jumeau du rail).
    const avantUrl = location.href;
    window.history.pushState({}, '', '/?mouvement=aucun');
    try {
      expect(niveauDemande(location.href, false),
        'l\'URL doit parser en aucun : sinon ce test ne mesure pas ce qu\'il croit').toBe('aucun');
      const m = await monterCuisine();
      await m.pousser('timer.cuisine', 'active',
        { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
      const avant = m.racine.querySelector('.mn-temps')!.textContent;

      const tic = m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 1000).map((c: any[]) => c[0]);
      expect(tic.length).toBeGreaterThan(0);
      const depart = performance.now();
      vi.spyOn(performance, 'now').mockReturnValue(depart + 10_000);
      for (const t of tic) t();

      expect(m.racine.querySelector('.mn-temps')!.textContent).not.toBe(avant);
      expect(m.racine.querySelector('.mn-temps')!.textContent).toBe('04:50');
      vi.mocked(performance.now).mockRestore();
    } finally {
      window.history.pushState({}, '', avantUrl);
    }
  });

  it('ne fait rien quand la page est masquée', async () => {
    const m = await monterCuisine();
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(MAINTENANT_FIXE + 300_000).toISOString() });
    const avant = m.racine.querySelector('.mn-temps')!.textContent;
    // Correction (relecture tâche 9) : la ligne posait `hidden` en propriété PROPRE sur
    // `document` (l'instance, seule façon de neutraliser un accesseur non-configurable côté
    // jsdom), mais le nettoyage restaurait un descripteur sur `Document.prototype` — jamais
    // touché — au lieu de retirer cette propriété propre. `document` est un SEUL objet jsdom
    // partagé par tous les tests de ce fichier (pas un par test) : la propriété posée ici
    // survivait donc à ce test, `document.hidden` restant bloqué à `true` pour tout le reste
    // du fichier — silencieusement, jusqu'à ce que la suite « réveil de l'écran de nuit » (tâche
    // 9), qui appelle elle aussi `document.hidden` via un vrai tic, en hérite et rougisse pour une
    // raison qui n'a rien à voir avec son propre code.
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      const depart = performance.now();
      vi.spyOn(performance, 'now').mockReturnValue(depart + 30_000);
      const tic = m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 1000).map((c: any[]) => c[0]);
      for (const t of tic) t();
      expect(m.racine.querySelector('.mn-temps')!.textContent).toBe(avant);
      vi.mocked(performance.now).mockRestore();
    } finally {
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });
});

// Tâche 9 : le réveil de l'écran de nuit — un état local à `demarrage.ts`, câblé sur le geste
// que `rendreNuit` (tâche 9) vient d'accepter (`surReveil`, posé sur le conteneur `.nuit`
// entier). Câblage réel, même niveau de preuve que les suites « minuteurs de cuisine » et
// « appui sur une commande » plus haut dans ce fichier : ni un test unitaire de `rendreNuit`
// seul, ni un test isolé d'un futur `armerReveil`, ne peuvent prouver que les deux sont reliés.
/** Relecture finale du plan 2 (M7) — LE CORRECTIF AMONT DU MODE MINUTEUR, QUI N'AVAIT AUCUN TEST.
 *
 *  La tâche 5 a corrigé `demarrage.ts` : `rangeeAmbiance` valait `piece.ambiances.length > 0`,
 *  alors que le gabarit garde la rangée sur `piece.ambiances.length || tuileMinuteur`
 *  (`rendu/corps.ts`). Les deux ne disaient pas la même chose — une pièce sans ambiance déclarée
 *  mais avec des minuteurs rendait 97 px de rangée que `combien` n'avait pas budgétés, soit
 *  558 + 64 + 8 = 630 px dans un cadre de 585.
 *
 *  Ce correctif ne retenait RIEN : le ramener à `piece.ambiances.length > 0` laissait la suite
 *  entièrement verte. Il existe pour une configuration qui n'existe pas encore — « des minuteurs
 *  sans ambiance » — exactement le genre de cas que le commentaire de `corps.ts` avait nommé sans
 *  que personne ne l'exerce. Ce test l'exerce, au niveau du CONTEXTE (le côté rendu, lui, est déjà
 *  tenu par `corps.test.ts > une tuile minuteur seule suffit à garder la rangée`).
 *
 *  Comment il est observable, puisque `rangeeAmbiance` n'est jamais exporté : par le nombre de
 *  commandes. Card-stack plan, task 1: the timer is a `carte`, which climbs the ladder, so at
 *  585 px both values of `rangeeAmbiance` end on the same two controls and no row. On a screen
 *  tall enough to keep the row (688 px: `combien('carte', true, 688)` is 2, `combien('carte',
 *  false, 688)` is 4, `tests/budget.test.ts`) a kitchen without ambiances but with its three
 *  `minuteurs` pays for its row and renders TWO controls; without the fix it would render four,
 *  spending places the row already takes. */
describe('minuteurs sans ambiance : le contexte budgète la rangée que le gabarit rend', () => {
  const cuisineSansAmbiance: Ecran = { ...ECRANS.cuisine, ambiances: [], hauteurUtile: 688 };

  it('garde la rangée Ambiance pour la seule tuile minuteur, et lui fait payer sa place', async () => {
    const m = await monterDemarrage(cuisineSansAmbiance, {
      etats: [
        ['light.hotte', 'off'],
        ['cover.rideau_cuisine', 'closed', { current_position: 0 }],
        ['todo.home_stock_shopping', '5'],
        ['sensor.home_stock_next_meal', '2'],
        ['timer.cuisine', 'paused', { remaining: '0:05:00', duration: '0:10:00' }],
      ],
    });
    // Le gabarit rend bien la rangée, sur la seule tuile minuteur (aucune ambiance déclarée).
    const groupe = m.racine.querySelector<HTMLElement>('.groupe');
    expect(groupe, 'la rangée Ambiance doit exister pour la tuile minuteur seule').not.toBeNull();
    expect(groupe!.style.getPropertyValue('--ambiances')).toBe('1');
    expect(m.racine.querySelector('[data-minuteur-entree]')).not.toBeNull();
    // And the context budgeted it: a card under an Ambiance row, hence two controls.
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]'),
           'the timer card must be drawn').not.toBeNull();
    expect(m.racine.querySelectorAll('.commande')).toHaveLength(2);
  });
});
