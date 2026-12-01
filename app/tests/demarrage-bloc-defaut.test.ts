// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect, vi } from 'vitest';
import type { Ecran } from '../src/screen-types';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { monterDemarrage, vider } from './aides';
import { ECRANS } from '../src/ecran';


// Tâche 14 (2026-08-03) : les six prochaines heures disparaissent partout, remplacées par ce qui
// est prévu à manger (cuisine) et le prochain rendez-vous du jour (bureau) — cf. `ecran.ts`
// (`blocDefaut`), `rendu/defaut.ts`. Preuve de bout en bout à travers `startScreen()`, comme
// `describe('voiture au salon')` ci-dessus le fait pour la voiture ; le rendu pur des deux
// fonctions est couvert par `tests/defaut.test.ts`.
//
/** Lot 6 (2026-08-21) : le repas vient des ATTRIBUTS de `sensor.home_stock_next_meal`. Un dîner le
 *  jour de l'horloge par défaut de `monterDemarrage` (1er août 2026, 14 h), donc étiqueté « Dîner »
 *  et non « Demain, dîner ». `recipe_id: null` : ces tests-ci parlent du BLOC, pas de la recette
 *  (`tests/navigation.test.ts` couvre la vue). */
const POULET: [string, string, Record<string, unknown>][] = [[
  'sensor.home_stock_next_meal', 'Poulet rôti',
  { day: '2026-08-01', slot: 'dinner', recipe_id: null, meal_id: 7, missing_ingredients: 0 },
]];
describe('bloc par défaut : repas et agenda', () => {
  it('cuisine : affiche le repas suivant, lu dans les attributs du capteur', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { etats: POULET });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Dîner');
    expect(m.racine.querySelector('.mode-bloc .v')?.textContent).toBe('Poulet rôti');
    expect(m.racine.querySelector('.voiture')).toBeNull();
    expect(m.racine.querySelector('.prevision')).toBeNull();
  });

  // Relevé de terrain : le planning de repas est VIDE sur l'installation réelle
  // au moment de cette tâche — ce n'est donc pas un cas limite théorique. Jamais un plat inventé :
  // l'écran se resserre, aucun conteneur vide (`.mode-bloc` absent, pas seulement son contenu).
  it('cuisine : sans plan de repas, aucun bloc central (l\'écran se resserre)', async () => {
    const m = await monterDemarrage(ECRANS.cuisine);
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
    expect(m.racine.querySelector('.voiture')).toBeNull();
    expect(m.racine.querySelector('.prevision')).toBeNull();
  });

  // Ronde de correction 1 (coordinateur, tâche 14) : ce rendez-vous à 16 h 30, deux heures et
  // demie après l'horloge par défaut de `monterDemarrage` (14 h), tombe DÉLIBÉRÉMENT dans la
  // fenêtre de 3 h de la pastille (`FENETRE_MS`, `agenda.ts`) — c'est le cas le plus courant,
  // celui qui a exactement révélé la duplication au premier passage de cette tâche (le bloc ET la
  // pastille montraient « Réunion client » en même temps). `.pastille` doit donc rester ABSENTE de
  // cette donnée : `masquerRdv` (posé dans `demarrage.ts` sur `agencement.blocDefaut === 'agenda'`)
  // fait céder la pastille sur les rendez-vous, jamais le bloc central, qui reste seul propriétaire
  // de cette information sur cet écran.
  it('bureau : affiche le rendez-vous dans le bloc central, jamais aussi dans la pastille', async () => {
    const m = await monterDemarrage(ECRANS.bureau, {
      reseau: { calendriers: { 'calendar.famille': [
        { resume: 'Réunion client', debut: '2026-08-01T16:30:00' },
      ] } },
    });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Rendez-vous');
    expect(m.racine.querySelector('.mode-bloc .v')?.textContent).toBe('16:30 — Réunion client');
    // La pastille ne répète ni l'heure ni le résumé — dans cet état (pas d'anniversaire, aucune
    // prévision quotidienne fournie par ce test), elle n'a d'ailleurs plus rien à montrer du tout.
    expect(m.racine.querySelector('.pastille')).toBeNull();
    expect(m.racine.querySelector('.pastille .pv')?.textContent).not.toBe('Réunion client');
  });

  it('bureau : sans rendez-vous restant aujourd\'hui, aucun bloc central', async () => {
    const m = await monterDemarrage(ECRANS.bureau);
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
  });

  // Contre-épreuve : `masquerRdv` ne coupe pas plus large que nécessaire — un anniversaire du
  // jour reste annoncé par la pastille au bureau, puisque `rendreProchainRdv` ne le montre jamais
  // (pas d'heure, cf. son docstring, `rendu/defaut.ts`) : rien à dédoublonner de ce côté.
  it('bureau : un anniversaire du jour reste annoncé par la pastille, jamais coupé', async () => {
    const m = await monterDemarrage(ECRANS.bureau, {
      reseau: { calendriers: { 'calendar.anniversaires': [
        { resume: 'Anniversaire de Soraya', debut: '2026-08-01' },
      ] } },
    });
    expect(m.racine.querySelector('.pastille .pt')?.textContent).toBe('Aujourd\'hui');
    expect(m.racine.querySelector('.pastille .pv')?.textContent).toBe('Anniversaire de Soraya');
  });

  it("n'arme plus AUCUN intervalle de 15 minutes pour le repas", async () => {
    // La preuve du gain : le repas vient d'un attribut d'entité, donc il arrive par
    // `subscribe_events` — déjà souscrit, déjà coalescé. Le rappel de 15 min qui vivait ici
    // coûtait 3,8 Mo de trafic HTTP par jour sur une Fire 7 à 130 Mo de libre. Si l'intervalle
    // revient un jour, ce test le dit.
    //
    // La cuisine et le bureau en gardent trois (météo, agenda, tâches), le salon deux : c'est
    // exactement UN de moins qu'avant ce lot pour la cuisine, et rien de changé ailleurs.
    const quartsDHeure = (m: { intervalFn: ReturnType<typeof vi.fn> }) =>
      m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 15 * 60_000).length;
    const cuisine = await monterDemarrage(ECRANS.cuisine, { etats: POULET });
    const bureau = await monterDemarrage(ECRANS.bureau);
    expect(quartsDHeure(cuisine)).toBe(3);
    expect(quartsDHeure(bureau)).toBe(3);
  });

  it("redessine le bloc quand le capteur change d'état", async () => {
    // Le bloc suit la maison à la seconde, sans qu'aucun minuteur ne s'en mêle.
    const m = await monterDemarrage(ECRANS.cuisine);
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
    await m.pousser(...POULET[0]);
    expect(m.racine.querySelector('.mode-bloc .v')?.textContent).toBe('Poulet rôti');
    await m.pousser('sensor.home_stock_next_meal', 'unavailable', {});
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
  });

  it("n'envoie AUCUNE commande websocket pour afficher le repas", async () => {
    // Garde-fou : afficher le bloc ne coûte RIEN sur le réseau. `listerTaches` (vue « Tâches »)
    // reste une commande à part, comptée ailleurs.
    const m = await monterDemarrage(ECRANS.cuisine, { etats: POULET });
    expect(m.racine.querySelector('.mode-bloc .v')?.textContent).toBe('Poulet rôti');
    // The weather and calendar loaders use the same channel at start-up; nothing else may.
    const commands = m.envoyerCommande.mock.calls.map((c: any[]) => c[0] as Record<string, unknown>);
    expect(commands.filter((c) => c.type !== 'call_service')).toEqual([]);
    expect(commands.map((c) => c.domain).sort()).toEqual(['calendar', 'calendar', 'calendar', 'calendar', 'weather']);
  });
});

// Tâche 17 (2026-08-03) : le repli des deux blocs ci-dessus vers les tâches d'entretien. Constat
// de terrain : la cuisine (aucun plat planifié) et le bureau (agenda vide le soir)
// laissaient ~185 px et ~175 px de fond nu — les deux cas les plus COURANTS, pas des cas limites.
// Preuve de bout en bout à travers `startScreen()`, comme `describe('bloc par défaut …')` ci-dessus ;
// le rendu pur du bloc est couvert par `tests/defaut.test.ts`.
describe('repli du bloc par défaut vers l\'entretien', () => {
  /** Les tâches d'entretien telles que `chargerTaches` les charge : `todo.maintenance` est
   *  déclaré dans la `synthese` des trois pièces (`ecran.ts`), donc présent dans
   *  `roomTodoLists` (`cochage.ts`) — aucune requête de plus à câbler, le cache est déjà là. */
  const ENTRETIEN = {
    'todo.maintenance': [
      { uid: 'a', texte: 'Purificateur — filtre à remplacer' },
      { uid: 'b', texte: 'Arroser Plante Télévision' },
    ],
  };

  it('cuisine : sans plan de repas, l\'entretien prend le bloc central', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { taches: ENTRETIEN });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 2 tâches');
    expect(m.racine.querySelector('.mode-bloc .v')?.textContent)
      .toContain('Purificateur — filtre à remplacer');
  });

  it('bureau : sans rendez-vous restant aujourd\'hui, l\'entretien prend le bloc central', async () => {
    const m = await monterDemarrage(ECRANS.bureau, { taches: ENTRETIEN });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 2 tâches');
  });

  // Le repas et le rendez-vous gardent la priorité : le repli ne les remplace jamais, il occupe la
  // place qu'ils laissent vide.
  it('cuisine : un plat planifié prime sur l\'entretien', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { taches: ENTRETIEN, etats: POULET });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Dîner');
  });

  it('bureau : un rendez-vous du jour prime sur l\'entretien', async () => {
    const m = await monterDemarrage(ECRANS.bureau, {
      taches: ENTRETIEN,
      reseau: { calendriers: { 'calendar.famille': [
        { resume: 'Réunion client', debut: '2026-08-01T16:30:00' },
      ] } },
    });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Rendez-vous');
  });

  // Le trou résiduel, assumé et documenté (rapport de tâche 17) : ni repas, ni rendez-vous, ni
  // tâche d'entretien → aucun bloc central, l'écran se resserre comme avant cette tâche.
  it('cuisine : rien à montrer nulle part, aucun bloc central (l\'écran se resserre)', async () => {
    const m = await monterDemarrage(ECRANS.cuisine);
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
  });

  it('salon : la voiture garde son bloc, jamais remplacée par l\'entretien', async () => {
    const m = await monterDemarrage(ECRANS.salon, { taches: ENTRETIEN });
    expect(m.racine.querySelector('.voiture')).not.toBeNull();
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
  });

  // --- Garde anti-doublon (règle du projet : jamais la même donnée deux fois sur un écran) ---
  //
  // La décision suit ce qui est RÉELLEMENT affiché à cet instant, jamais la pièce : trois cas, le
  // même écran, trois verdicts différents.
  it('la synthèse cesse d\'annoncer l\'entretien quand le bloc central l\'affiche', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { taches: ENTRETIEN });
    await m.pousser('todo.maintenance', '2', {});
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 2 tâches');
    expect(m.racine.querySelector('.synthese .ecart')?.textContent).not.toContain('entretien');
  });

  it('la synthèse garde sa mention quand le repas occupe le bloc central', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { taches: ENTRETIEN, etats: POULET });
    await m.pousser('todo.maintenance', '2', {});
    expect(m.racine.querySelector('.synthese .ecart')?.textContent).toContain('2 tâches d\'entretien');
  });

  // Relecture finale du plan 2 (I4) — QUATRIÈME cas, créé par la tâche 3 : la composition est
  // devenue une DONNÉE, donc « le bloc central calculé » n'est plus « le bloc central rendu ».
  // Un agencement qui omet la zone `blocCentral` ne place RIEN au centre — `rendreCorps` ignore
  // le `TemplateResult` reçu. `entretienAffiche` ne regardait que `blocCentral === replEntretien`,
  // vrai ici : la synthèse taisait « 2 tâches d'entretien » au motif d'un bloc que personne ne
  // voit, c'est-à-dire qu'elle effaçait la SEULE trace restante de cette information.
  it('la synthese garde sa mention quand l agencement n affiche aucun bloc central', async () => {
    const sansBloc: Ecran = {
      ...ECRANS.cuisine,
      agencement: { ...ECRANS.cuisine.agencement!,
                    zones: ['ambiances', 'commandes', 'synthese'] },
    };
    const m = await monterDemarrage(sansBloc, { taches: ENTRETIEN });
    await m.pousser('todo.maintenance', '2', {});
    expect(m.racine.querySelector('[data-zone="blocCentral"]')).toBeNull();
    expect(m.racine.querySelector('.synthese .ecart')?.textContent)
      .toContain("2 tâches d'entretien");
  });

  // Une carte (ici le ménage) confisque le bloc central : l'entretien n'est PLUS
  // affiché nulle part, donc la synthèse doit le reprendre. C'est exactement ce qu'un masquage posé
  // sur la pièce (et non sur le rendu réel) ferait disparaître à tort.
  it('la synthèse reprend sa mention dès qu\'un mode prioritaire confisque le bloc', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { taches: ENTRETIEN });
    await m.pousser('todo.maintenance', '2', {});
    await m.pousser('vacuum.aspirateur_cuisine', 'cleaning', { battery_level: 80 });
    expect(m.racine.querySelector('.carte[data-card^="aspirateur:"]')).not.toBeNull();
    expect(m.racine.querySelector('.synthese .ecart')?.textContent).toContain('2 tâches d\'entretien');
  });

  // --- Fraîcheur ---
  //
  // `chargerTaches` n'était rappelée qu'à l'entrée sur la vue « Tâches » (tâche 18) : suffisant
  // pour une vue qu'on ouvre à la demande, plus du tout pour une donnée affichée en PERMANENCE sur
  // l'accueil. Même cadence que la météo, l'agenda et le repas (15 min), et uniquement pour les
  // deux pièces qui peuvent réellement afficher ce bloc — le salon (voiture) n'y gagnerait qu'une
  // commande websocket de plus sur une Fire 7 à 130 Mo de libre.
  const rafraichissements = (m: { intervalFn: ReturnType<typeof vi.fn> }) =>
    m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 15 * 60_000).length;

  it('rafraîchit les tâches toutes les 15 min en cuisine et au bureau, jamais au salon', async () => {
    const salon = await monterDemarrage(ECRANS.salon);
    const bureau = await monterDemarrage(ECRANS.bureau);
    // Salon : météo + agenda. Bureau et cuisine : + tâches. Lot 6 : la cuisine en avait un
    // QUATRIÈME (le plan de repas) — il a disparu avec la source, le repas arrivant désormais par
    // `subscribe_events`.
    expect(rafraichissements(salon)).toBe(2);
    expect(rafraichissements(bureau)).toBe(3);
    const cuisine = await monterDemarrage(ECRANS.cuisine);
    expect(rafraichissements(cuisine)).toBe(3);
  });

  it('le rappel de 15 min recharge réellement les tâches affichées', async () => {
    const taches: Record<string, { uid: string; texte: string }[]> = { 'todo.maintenance': [] };
    const m = await monterDemarrage(ECRANS.bureau, { taches });
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
    // La liste change dans Home Assistant pendant que l'écran est allumé, sans qu'aucun contact
    // n'ait lieu : seul ce rappel périodique peut le voir.
    taches['todo.maintenance'] = [{ uid: 'a', texte: 'Purificateur — filtre à remplacer' }];
    const rappels = m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 15 * 60_000);
    for (const [fn] of rappels) fn();
    await vider();
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 1 tâche');
  });

  // --- Ronde de correction (relecture indépendante de la tâche 17) : D1, la fraîcheur du COMPTE ---
  //
  // Le titre du bloc annonce un nombre de tâches tiré du CACHE (`taches['todo.maintenance']`),
  // alors que la ligne de synthèse qu'il fait taire (`masquerEntretien`) comptait l'`{etat}` de
  // l'entité, poussé en direct par le websocket. Un quart d'heure d'écart entre les deux : la
  // synchronisation horaire de `todo.maintenance` ferme deux tâches sur trois à 14 h 02, l'état
  // passe à 1 immédiatement, et l'écran continue d'afficher « Entretien — 3 tâches » avec deux
  // résumés fantômes jusqu'à 14 h 15 — pendant que la seule valeur juste (l'écart de synthèse) a
  // justement été masquée. Le remède : l'état poussé DÉCLENCHE le rechargement des libellés.
  it('un changement d\'état de todo.maintenance recharge les libellés sans attendre le quart d\'heure', async () => {
    const taches: Record<string, { uid: string; texte: string }[]> = {
      'todo.maintenance': [
        { uid: 'a', texte: 'Purificateur — filtre à remplacer' },
        { uid: 'b', texte: 'Arroser Plante Télévision' },
        { uid: 'c', texte: 'Mises à jour manuelles à installer' },
      ],
    };
    const m = await monterDemarrage(ECRANS.cuisine, { taches });
    await m.pousser('todo.maintenance', '3', {});
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 3 tâches');

    // 14 h 02 : la synchronisation horaire ferme deux tâches. HA pousse l'état AVANT que quoi que
    // ce soit ne redemande la liste — c'est exactement l'instant du défaut.
    taches['todo.maintenance'] = [{ uid: 'a', texte: 'Purificateur — filtre à remplacer' }];
    await m.pousser('todo.maintenance', '1', {});
    await vider();
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 1 tâche');
    expect(m.racine.querySelector('.mode-bloc .v')?.textContent)
      .not.toContain('Arroser Plante Télévision');
  });

  it('un état identique republié ne relance aucune requête (jamais de boucle de rechargement)', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, {
      taches: { 'todo.maintenance': [{ uid: 'a', texte: 'Purificateur — filtre à remplacer' }] },
    });
    const appels = () => m.listerTaches.mock.calls.filter((c: any[]) => c[0] === 'todo.maintenance').length;
    await m.pousser('todo.maintenance', '1', {});
    await vider();
    const apresPremier = appels();
    // Rafraîchissement massif après reconnexion (`get_states`) : la MÊME valeur est republiée. Un
    // rechargement à chaque état reçu, plutôt qu'à chaque état CHANGÉ, ferait ici une requête de
    // plus par état poussé par la maison entière.
    await m.pousser('todo.maintenance', '1', {});
    await m.pousser('todo.maintenance', '1', {});
    await vider();
    expect(appels()).toBe(apresPremier);
  });

  it('salon : un changement de todo.maintenance ne relance rien (le bloc n\'y est jamais rendu)', async () => {
    const m = await monterDemarrage(ECRANS.salon, {
      taches: { 'todo.maintenance': [{ uid: 'a', texte: 'Purificateur — filtre à remplacer' }] },
    });
    const avant = m.listerTaches.mock.calls.length;
    await m.pousser('todo.maintenance', '4', {});
    await vider();
    // La voiture occupe son bloc central en toutes circonstances : la liste n'y est affichée
    // nulle part, et la vue « Tâches » se recharge déjà à chaque entrée. Une commande websocket
    // de plus à chaque synchronisation horaire, pour rien, sur une Fire 7 à 130 Mo de libre.
    expect(m.listerTaches.mock.calls.length).toBe(avant);
    expect(m.racine.querySelector('.synthese .ecart')?.textContent).toContain('4 tâches d\'entretien');
  });

  // --- D2 : le cochage optimiste doit valoir pour le bloc autant que pour la vue ---
  //
  // La vue « Tâches » retire immédiatement une tâche cochée (`cochage.estMasquee`, retrait
  // optimiste) ; le bloc central recevait le cache BRUT. Après un cochage en cuisine et le retour
  // automatique à l'accueil 45 s plus tard, l'écran annonçait donc toujours trois tâches et citait
  // celle qui venait d'être cochée — pendant que la synthèse, elle, était masquée. Même liste,
  // deux comptes, sur la même tablette.
  it('une tâche cochée dans la vue Tâches disparaît aussi du bloc central', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, {
      taches: {
        'todo.maintenance': [
          { uid: 'a', texte: 'Purificateur — filtre à remplacer' },
          { uid: 'b', texte: 'Arroser Plante Télévision' },
          { uid: 'c', texte: 'Mises à jour manuelles à installer' },
        ],
      },
    });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 3 tâches');

    location.hash = '#taches';
    // jsdom déclenche son propre `hashchange` de façon asynchrone : on le déclenche nous-mêmes,
    // comme le fait déjà le test de cochage de bout en bout plus haut dans ce fichier.
    window.dispatchEvent(new Event('hashchange'));
    await vider();
    const lignes = Array.from(m.racine.querySelectorAll('.ligne-tache'));
    const ligne = lignes.find((l) => l.querySelector('.t')?.textContent === 'Purificateur — filtre à remplacer')!;
    ligne.dispatchEvent(new Event('pointerdown', { bubbles: true }));   // arme
    m.racine.querySelectorAll('.ligne-tache')[lignes.indexOf(ligne)]
      .dispatchEvent(new Event('pointerdown', { bubbles: true }));      // confirme et coche
    await vider();

    // Retour automatique à l'accueil (45 s) : le bloc central redevient visible.
    location.hash = '';
    window.dispatchEvent(new Event('hashchange'));
    await vider();
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 2 tâches');
    expect(m.racine.querySelector('.mode-bloc .v')?.textContent)
      .not.toContain('Purificateur — filtre à remplacer');
  });

  // --- D4 : le bloc doit obéir au mode invités, comme la ligne de synthèse qu'il remplace ---
  //
  // `todo.maintenance` est déclaré `perso: true` dans les trois pièces (`ecran.ts`) : sous
  // `input_boolean.mode_invites`, son écart disparaît de la synthèse (`rendu/corps.ts`). Le bloc
  // central l'affichait pourtant EN GRAND et EN DÉTAIL au milieu de l'écran — exactement la donnée
  // que ce modulateur existe pour cacher, et davantage qu'avant la tâche 17. Conséquence assumée :
  // sous mode invités, sans repas ni rendez-vous, le trou de ~170 px revient. C'est le
  // comportement d'avant la tâche 17 ; le propriétaire n'a pas arbitré autre chose.
  it('mode invités : le bloc d\'entretien s\'efface en cuisine (donnée perso), le trou revient', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { taches: ENTRETIEN });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 2 tâches');
    await m.pousser('input_boolean.mode_invites', 'on', {});
    // Le bloc d'entretien disparaît réellement de la mise en page (aucun repli), mais le moteur de
    // mouvement (`src/mouvement/moteur.ts`) anime sa sortie sur un CLONE dans `#mvt-fantomes` — un
    // artefact visuel voulu, qui survit au-delà du redessin déclenché par `pousser()`.
    // `vider()` laisse ce clone se relâcher avant de vérifier son absence.
    await vider();
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
    expect(m.racine.querySelector('.synthese .ecart')?.textContent ?? '').not.toContain('entretien');
  });

  it('mode invités : le bloc d\'entretien s\'efface au bureau aussi', async () => {
    const m = await monterDemarrage(ECRANS.bureau, { taches: ENTRETIEN });
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Entretien — 2 tâches');
    await m.pousser('input_boolean.mode_invites', 'on', {});
    // Cf. commentaire du test jumeau (cuisine, juste au-dessus) : le clone de sortie du moteur de
    // mouvement met une microtâche à se relâcher.
    await vider();
    expect(m.racine.querySelector('.mode-bloc')).toBeNull();
  });

  // Le repas, lui, n'est pas `perso` : il reste affiché devant des invités — le modulateur ne
  // vide pas le bloc central, il n'en retire que ce qui ne regarde que Maxime.
  it('mode invités : le repas du jour garde sa place', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { taches: ENTRETIEN, etats: POULET });
    await m.pousser('input_boolean.mode_invites', 'on', {});
    expect(m.racine.querySelector('.mode-bloc .t')?.textContent).toBe('Dîner');
  });
});
