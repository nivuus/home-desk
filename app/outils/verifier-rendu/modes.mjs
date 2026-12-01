/** The main modes: the worst real case each one is measured on, and the neutral state behind it. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { AERATION_ANCIENNETE_MS, JOUR_COURT, isoLocal } from './config.mjs';
import { ECHEANCES_MINUTEURS_MS } from './test-data.mjs';

export const MODES = [
  {
    // Le bloc par défaut du SALON depuis la tâche 9 bis (demande du propriétaire) : niveau,
    // autonomie, état le plus « parlant » (clim > charge > branchée), bouton de clim. Pas de
    // `pages` : le salon est déjà le défaut de `pageDuMode`, comme les cinq modes qui suivent.
    nom: 'voiture',
    etats: [
      ['sensor.peugeot_e208_batterie_niveau', '21', {}],
      ['sensor.peugeot_e208_batterie_autonomie', '52', {}],
      ['binary_sensor.peugeot_e208_batterie_branchee', 'on', {}],
      ['binary_sensor.peugeot_e208_batterie_en_charge', 'on', {}],
      // Pire cas de libellé (le plus long, « Clim en marche » — cf. `libelleEtat`, `rendu/voiture.ts`).
      ['binary_sensor.peugeot_e208_pre_conditionnement', 'on', {}],
      // Ronde de correction 1 (tâche 10 bis, relecture) : le pire cas ATTEIGNABLE de `.synthese`
      // pour ce mode, pas l'état du moment. `cover.rideau_salon` ouvert toute la journée par
      // automation et `todo.maintenance` rarement vide sont deux réalités ORDINAIRES du salon,
      // pas des extrêmes — cumulées à la batterie < 30 % déjà injectée ci-dessus (« voiture à
      // brancher »), elles portent la ligne de synthèse à trois écarts actifs simultanément.
      // Bornée à 2 lignes par `.synthese-texte` (`base.css`) : ce qui est mesuré ici prouve que le
      // budget tient MÊME quand le clamp est réellement engagé, pas seulement en théorie.
      ['cover.rideau_salon', 'open', {}],
      ['todo.maintenance', '3', {}],
    ],
    marqueur: '.voiture', attendu: 'le bloc voiture (batterie, autonomie, clim)',
  },
  {
    nom: 'media',
    etats: [
      ['media_player.ytube_music_player', 'playing', {
        // 71 caractères : la longueur réellement relevée sur un titre YouTube Music (cf.
        // `.carte .titre.deux-lignes`, borné à 2 lignes). Le pire cas, pas un cas moyen.
        media_title: 'Un titre de chanson assez long pour tenir sur deux lignes entières',
        media_artist: 'Un artiste au nom lui aussi passablement long',
        entity_picture: '/local/wallpanel/essai-affiche-claire.png',
        media_position: 61, media_duration: 245,
        // Revue tâche 15 (I1) : l'instant du relevé, sans lequel le rail ne peut pas être
        // décompté côté navigateur (`progression.ts`). Injecté ici pour que le chemin de
        // résolution soit réellement exercé — c'est `verifierRailProgression` qui vérifie
        // ensuite que le rail AVANCE.
        media_position_updated_at: '2026-05-07T13:59:00+02:00',
        // PAUSE(1) + VOLUME_SET(4) + PRECEDENT(16) + SUIVANT(32) + PLAY(16384) : la carte la plus
        // chargée que ce lecteur puisse produire — 3 boutons de transport ET la rangée de volume.
        supported_features: 450495, volume_level: 0.5,
      }],
    ],
    marqueur: '.media', attendu: 'la carte média',
  },
  {
    nom: 'cinema',
    etats: [
      // `allumee` du salon (`ecran.ts`) : c'est CETTE entité, et elle seule, qui allume le mode.
      ['media_player.televiseur_salon_3', 'on', { app_name: 'Plex', supported_features: 153529 }],
      ['media_player.plex_plex_for_android_tv_uhd_google_tv_stick', 'playing', {
        media_title: 'Les trois Mousquetaires : Milady', media_series_title: 'Ash vs Evil Dead',
        entity_picture: '/local/wallpanel/essai-affiche-claire.png',
        media_position: 8, media_duration: 1545, supported_features: 131584,
      }],
      ['media_player.televiseur_salon', 'on', { volume_level: 0.4, supported_features: 152461 }],
    ],
    marqueur: '.media', attendu: 'la carte média en palette sombre forcée',
  },
  {
    nom: 'menage',
    // Ronde de correction 2 : 100 et NON 62. `.mode-bloc .v` est en `overflow: hidden;
    // text-overflow: ellipsis`, et le pire libellé atteignable est « En cours · 100 % » — le
    // pourcentage à trois chiffres est le cas où le texte est le plus large, donc celui où le
    // niveau de batterie disparaît le premier. À 62, le contrôle quotidien mesurait 129,6 px sur
    // ~144 disponibles et CONTOURNAIT le pire cas, qui n'existait plus que dans un commentaire.
    // Un vérificateur qui n'exerce pas le cas limite qu'il a lui-même documenté ne le garde pas.
    etats: [['vacuum.aspirateur_cuisine', 'cleaning', { battery_level: 100 }]],
    // Card-stack task 6: the vacuum is a stack card, its base button in the card's actions.
    marqueur: '.carte[data-card^="aspirateur:"]', attendu: 'the vacuum card and its base button',
  },
  {
    nom: 'aeration',
    etats: [
      ['binary_sensor.porte_balcon_s_ouverture', 'on',
       { friendly_name: 'Porte balcon (S) Ouverture' }, AERATION_ANCIENNETE_MS],
      ['climate.radiateur', 'heat', { temperature: 21 }],
    ],
    marqueur: '.carte[data-card^="aeration:"]', attendu: 'the airing card',
  },
  {
    nom: 'alerte',
    etats: [
      ['lock.aqara_smart_lock_u200_lite', 'unlocked', {}],
      // `lastMotion` (`alertes.ts`) : sans mouvement récent, une alerte se replie sur la
      // ligne de synthèse au lieu d'occuper le bloc central (`alerteActive`, `contexte.ts`).
      ['binary_sensor.tablette_salon_mouvement', 'on', {}],
    ],
    marqueur: '.alerte', attendu: 'le bloc alerte',
  },
  {
    // Tâche 14 (2026-08-03) : les six prochaines heures ont disparu — la cuisine reçoit
    // désormais « ce qui est prévu à manger » (`renderNextMeal`, `rendu/defaut.ts`), à la place de
    // l'ancien mode `previsions` que ce tableau mesurait ici (même page, même position, cf. le
    // commentaire au-dessus de `MODES` : la cuisine est aussi la seule pièce déjà visitée pour
    // `minuteur` juste après — les deux restent volontairement ADJACENTS, un seul changement de
    // page pour les deux).
    //
    // `etats` engage le pire cas RÉEL de `.synthese` : 3 des 4 écarts de la cuisine (fenêtre
    // ouverte, distributeur en défaut, entretien), même méthode que le mode `voiture` plus haut
    // (3 sur 4, pas les 4 — cf. ronde de correction 1, tâche 10 bis) pour engager le plafond à
    // 2 lignes de `.synthese-texte` sans dépendre de l'état réel de la maison au moment du
    // contrôle.
    //
    // `repasInjecte` : le repas vient d'un attribut d'entité (`sensor.home_stock_next_meal`)
    // depuis le lot 6 — donc `__injecter` pourrait techniquement le poser. Il reste injecté ICI, et
    // c'est délibéré : le planning de cette maison est VIDE la plupart du temps, et un contrôle qui
    // mesurerait alors un écran SANS bloc passerait à vide. Le pire cas de hauteur est le PLAT LE
    // PLUS LONG (`.mode-bloc .v` est clampé à 2 lignes, `base.css`) sous l'étiquette la plus longue
    // (« Demain, petit-déjeuner ») : mesurer avec ça prouve que ce budget ne peut PAS gonfler avec
    // le contenu, jamais un hasard optimiste. `recetteId` non nul : c'est ce qui rend le bloc
    // touchable ET fait apparaître la tuile « Recette » de la grille (`recetteOuvrable`), donc le
    // pire cas de la grille en même temps que celui du bloc.
    // Lot 6 : la cuisine passe de QUATRE à CINQ entrées de synthèse. `etats` en engage QUATRE (le
    // pire cas atteignable — la fontaine reste au repos, c'est aussi une règle d'`alertes.ts` et
    // l'allumer ferait basculer l'écran en mode `alerte` au hasard de qui passe devant). C'est le
    // point de vigilance chiffré du lot : `.synthese-texte` est borné à 2 lignes
    // (`-webkit-line-clamp`) et chaque écart supplémentaire coûtait +16 px avant ce plafond — c'est
    // ce qui avait fait déborder le mode voiture (574 → 590 px).
    nom: 'repas', pages: ['cuisine'],
    etats: [
      ['binary_sensor.fenetre_c_ouverture', 'on', {}],
      ['binary_sensor.distributeur_de_croquettes_alimentation', 'on', {}],
      ['todo.maintenance', '3', {}],
      ['todo.home_stock_expirations', '3', {}],
    ],
    repasInjecte: {
      etiquette: 'Demain, petit-déjeuner',
      plat: 'Poulet rôti aux herbes de Provence et salade de quinoa aux légumes grillés',
      mealId: 88801, recetteId: 88901, manquants: 0,
    },
    marqueur: '.mode-bloc', attendu: 'le bloc du repas suivant',
  },
  {
    // Tâche 14 : le bureau reçoit le prochain rendez-vous du jour (`rendreProchainRdv`,
    // `rendu/defaut.ts`) — PREMIÈRE fois que ce tableau visite le bureau (les six modes d'origine
    // se mesurent au salon, `previsions`/`minuteur` en cuisine). `etats` engage les TROIS écarts
    // de `.synthese` du bureau (todo.travail, qualité de l'air, entretien) — son plafond réel,
    // pas 3 sur 4 comme cuisine/salon : le bureau n'en déclare que trois au total (`ecran.ts`).
    //
    // `evenementsInjecte` : même raison que `repasInjecte` ci-dessus — un rendez-vous n'arrive
    // jamais par un état HA (`chargerAgenda` fait une requête REST `/api/calendars/...`), posé via
    // `__injecterEvenements`. Un résumé long (le pire cas atteignable, `.mode-bloc .v` en
    // `nowrap`/ellipsis comme `repasInjecte`) sur `JOUR_COURT` + 2 h 45, avant le
    // `AERATION_ANCIENNETE_MS` du mode `aeration` mais après `neutraliser` (aucun ouvrant ouvert
    // ici, donc sans effet sur le mode atteint).
    nom: 'agenda', pages: ['bureau'],
    etats: [
      ['todo.travail', '4', {}],
      ['sensor.purificateur_air_pm2_5', '42', {}],
      ['todo.maintenance', '3', {}],
    ],
    evenementsInjecte: [{
      resume: 'Réunion de suivi de projet avec le client, en visioconférence',
      debut: isoLocal(new Date(JOUR_COURT.getTime() + 2 * 3_600_000 + 45 * 60_000)),
      estAnniversaire: false,
    }],
    marqueur: '.mode-bloc', attendu: 'le bloc « Rendez-vous »',
  },
  {
    // Tâche 17 (2026-08-03) : LE REPLI des deux blocs ci-dessus, mesuré pour son propre compte —
    // et ce n'est pas un cas limite. Les deux modes `repas`/`agenda` ne sont atteignables ici que
    // parce qu'on leur INJECTE de quoi s'afficher ; sur les vraies tablettes, le planning de repas
    // est vide en permanence et l'agenda l'est dès la fin de l'après-midi. C'est donc ce mode-ci
    // que les écrans de la cuisine et du bureau rendent la plupart du temps, celui dont le budget
    // de hauteur méritait le moins d'être laissé à l'estime.
    //
    // `repasInjecte: null` : le repas est VIDÉ délibérément (et non « laissé au hasard du
    // planning ») — c'est cette absence qui fait tomber `renderNextMeal` sur `undefined` et
    // donne la main au repli. Même méthode que `NEUTRE` pour les états : on ne mesure pas un mode en
    // espérant que la maison veuille bien être dans le bon état.
    //
    // `tachesInjectees` : les TROIS PIRES résumés réellement produits par `maintenance_plan()`
    // (`config/custom_templates/maintenance.jinja`) — 46, 34 et 33 caractères. Le pire cas MESURÉ
    // dans la source, jamais un libellé court supposé ; c'est lui qui engage réellement le clamp
    // à 2 lignes de `.v.deux-lignes` et prouve que la hauteur du bloc ne peut PAS gonfler avec le
    // nombre de tâches.
    //
    // `etats` : le pire cas de `.synthese` ATTEIGNABLE DANS CET ÉTAT, qui n'est plus celui du mode
    // `repas`. Deux des trois autres écarts de la cuisine sont engagés ; le quatrième
    // (`binary_sensor.eversweet_3_pro_uvc_niveau_d_eau`) reste volontairement au repos, exactement
    // comme dans le mode `repas` plus haut : c'est aussi une RÈGLE D'ALERTE (« Fontaine »,
    // `alertes.ts`), et l'allumer ferait basculer l'écran en mode `alerte` dès que la tablette de
    // la cuisine détecte un mouvement — le bloc mesuré ne serait plus celui qu'on croit, au hasard
    // de qui passe devant l'écran pendant le contrôle.
    //
    // Ronde de correction (relecture, défaut D3) : `todo.maintenance` VAUT DÉSORMAIS `3` ICI. La
    // version précédente le laissait à `0` (cf. `NEUTRE`) en le justifiant par « son écart est de
    // toute façon masqué » — un raisonnement qui se mordait la queue et qui MESURAIT UN ÉTAT
    // IMPOSSIBLE : cet écran affiche trois tâches d'entretien, donc l'entité vaut trois, pas zéro.
    // Conséquence directe : `verifierSyntheseSansEntretien` était TAUTOLOGIQUE — avec l'entité à
    // `0` et un seuil `> 0` (`ecran.ts`), l'écart ne pouvait structurellement pas apparaître, et
    // le contrôle ressortait vert que `masquerEntretien` (`rendu/corps.ts`) fonctionne, soit
    // retiré, ou soit câblé à l'envers. Il ne peut réellement échouer qu'à partir d'ici.
    // La hauteur mesurée ne bouge pas pour autant (le masquage retire cet écart du rendu) : c'est
    // précisément ce que ce mode doit prouver.
    nom: 'entretien', pages: ['cuisine'],
    etats: [
      ['binary_sensor.fenetre_c_ouverture', 'on', {}],
      ['binary_sensor.distributeur_de_croquettes_alimentation', 'on', {}],
      ['todo.maintenance', '3', {}],
    ],
    repasInjecte: null,
    tachesInjectees: { 'todo.maintenance': [
      { uid: '1', texte: 'Aspirateur RDC — brosse principale à remplacer' },
      { uid: '2', texte: 'Mises à jour manuelles à installer' },
      { uid: '3', texte: 'Purificateur — filtre à remplacer' },
    ] },
    marqueur: '.mode-bloc', attendu: 'le bloc « Entretien »',
  },
  {
    // Le même repli au BUREAU : même bloc, mais atteint par l'autre porte (`blocDefaut: 'agenda'`
    // et un agenda vide) et sur une ligne de synthèse différente (`todo.travail` + qualité de
    // l'air, l'entretien étant masqué). Les deux pièces sont mesurées, et non une seule extrapolée
    // à l'autre : c'est le budget de `.synthese` qui diffère entre elles, pas le bloc.
    // `todo.maintenance` à `3` pour la même raison qu'en cuisine (cf. défaut D3 ci-dessus) : sans
    // lui, le contrôle anti-doublon de ce mode ne peut pas échouer, donc ne prouve rien.
    nom: 'entretien-bureau', pages: ['bureau'],
    etats: [
      ['todo.travail', '4', {}],
      ['sensor.purificateur_air_pm2_5', '42', {}],
      ['todo.maintenance', '3', {}],
    ],
    evenementsInjecte: [],
    tachesInjectees: { 'todo.maintenance': [
      { uid: '1', texte: 'Aspirateur étage — brosse principale à remplacer' },
      { uid: '2', texte: 'Mises à jour manuelles à installer' },
      { uid: '3', texte: 'Purificateur — filtre à remplacer' },
    ] },
    marqueur: '.mode-bloc', attendu: 'le bloc « Entretien »',
  },
  {
    nom: 'minuteur', pages: ['cuisine'],
    etats: [
      // Trois minuteurs : le pire cas de hauteur, et le seul où « Nouveau » disparaît.
      // `finishes_at` ancré sur `JOUR_COURT` (l'horloge FIGÉE du navigateur pendant cette mesure),
      // jamais sur `Date.now()` réel de Node — cf. le commentaire de `JOUR_COURT` ci-dessus.
      ['timer.cuisine', 'active',
       { finishes_at: new Date(JOUR_COURT.getTime() + ECHEANCES_MINUTEURS_MS[0]).toISOString() }],
      ['input_text.minuteur_cuisine_nom', 'Pâtes', {}],
      ['timer.cuisine_2', 'active',
       { finishes_at: new Date(JOUR_COURT.getTime() + ECHEANCES_MINUTEURS_MS[1]).toISOString() }],
      ['input_text.minuteur_cuisine_2_nom', 'Four', {}],
      ['timer.cuisine_3', 'paused', { remaining: '0:03:20' }],
      ['input_text.minuteur_cuisine_3_nom', '', {}],
    ],
    // Card-stack task 6: three timers are one timer card, the most urgent, and « +2 ».
    marqueur: '.carte[data-card^="minuteur:"]', attendu: 'the timer card, two more timers counted',
  },
  {
    // A single running timer: the same timer card (card-stack task 6), without « +N ». The solo
    // block and its steps row left with the timer mode; kept as a scenario so the card is
    // measured alone as well.
    nom: 'minuteur-solo', mode: 'minuteur', pages: ['cuisine'],
    etats: [
      ['timer.cuisine', 'active',
       { finishes_at: new Date(JOUR_COURT.getTime() + ECHEANCES_MINUTEURS_MS[0]).toISOString() }],
      ['input_text.minuteur_cuisine_nom', 'Pâtes', {}],
      ['timer.cuisine_2', 'idle', {}],
      ['timer.cuisine_3', 'idle', {}],
    ],
    marqueur: '.carte[data-card^="minuteur:"]', attendu: 'the timer card, alone',
  },
  {
    // REVUE FINALE (2026-08-17) : le mode `recette` était le SEUL `ModePrincipal` (`src/modes.ts`)
    // absent de ce tableau — donc le seul dont la hauteur n'était pas mesurée pour son propre
    // compte, alors que l'en-tête de ce fichier l'exige de « chaque mode ». La sous-vue `#recette`
    // et le bloc réduit étaient bien peints par `VUES` (plus haut), mais aucun budget n'en sortait :
    // pas de ligne dans `budgets`, pas de contrôle de cible tactile PAR MODE, rien.
    //
    // Placé EN DERNIER, et c'est structurel : `recetteReduite` laisse une recette EN COURS derrière
    // elle (c'est tout l'objet de « Réduire », cf. `fermerRecette`/`reduire`, `demarrage.ts`), et
    // `neutraliser` ne peut pas la défaire — elle ne vit dans aucune entité Home Assistant. Un mode
    // placé après verrait donc `modePrincipal` rendre `recette` à sa place. La boucle
    // « images/seconde » plus bas ignore explicitement la paire qui y mène, pour la même raison.
    //
    // `etats` : le même pire cas de `.synthese` que les modes `repas`/`entretien` de la cuisine
    // (3 des 4 écarts), plus UN MINUTEUR ACTIF — le mode `recette` prime sur `minuteur`
    // (`modePrincipal`), et le décompte du plus urgent est repris DANS le bloc (`· 12:34`), donc
    // c'est bien la forme la plus large de `.t` qu'on mesure ici. `finishes_at` ancré sur
    // `JOUR_COURT`, l'horloge FIGÉE de cette mesure, comme le mode `minuteur` ci-dessus.
    nom: 'recette', pages: ['cuisine'],
    etats: [
      ['binary_sensor.fenetre_c_ouverture', 'on', {}],
      ['binary_sensor.distributeur_de_croquettes_alimentation', 'on', {}],
      ['todo.maintenance', '3', {}],
      ['timer.cuisine', 'active',
       { finishes_at: new Date(JOUR_COURT.getTime() + ECHEANCES_MINUTEURS_MS[0]).toISOString() }],
      ['input_text.minuteur_cuisine_nom', 'Œufs', {}],
    ],
    recetteReduite: true,
    marqueur: '[data-mvt="bloc:recette"]', attendu: 'le bloc de la recette réduite',
  },
];

/** La page HA sur laquelle un mode doit être posé pour être atteignable — cf. le commentaire de
 *  `pages` au-dessus de `MODES`. Absent = salon, inchangé depuis la tâche 13. */
export function pageDuMode(mode) {
  return mode.pages ? mode.pages[0] : 'salon';
}

/** Remise à zéro AVANT chaque mode. Sans elle, `menage` resterait vrai pendant `aeration` (il le
 *  précède dans l'ordre de priorité de `modePrincipal`) et le mode mesuré ne serait pas celui
 *  qu'on croit. Couvre aussi les entités que la VRAIE maison peut avoir laissées actives au
 *  moment du contrôle (une télévision réellement allumée, une porte réellement déverrouillée) :
 *  sans ça, `repas` serait inatteignable un soir de film.
 *
 *  Tâche 10 — trois entrées CUISINE ajoutées, indispensables depuis que `previsions` (devenu
 *  `repas` à la tâche 14) et `minuteur` s'y mesurent réellement (`pages: ['cuisine']`, cf.
 *  `MODES`) :
 *    - `binary_sensor.fenetre_c_ouverture` : l'ouvrant de la cuisine (`ecran.ts`). Sans lui,
 *      une fenêtre RÉELLEMENT ouverte plus de 10 min ferait basculer `repas` sur `aeration`
 *      à la mesure — même raison que les deux portes du salon juste au-dessus.
 *    - `timer.cuisine`/`_2`/`_3` à `idle` : sans eux, un minuteur RÉELLEMENT actif dans la vraie
 *      cuisine (quelqu'un fait cuire quelque chose pendant que ce script tourne) ferait basculer
 *      `repas` sur `minuteur` — et à l'inverse, un minuteur resté actif d'une exécution
 *      précédente fausserait le pire cas du mode `minuteur` lui-même (trois helpers déjà occupés
 *      au moment où l'état voulu est injecté). `idle` et non `unavailable`/absent : c'est l'état
 *      RÉEL d'un minuteur au repos (`listerMinuteurs`, `src/minuteur.ts`), celui qu'un vérificateur
 *      doit reproduire plutôt qu'un état qui n'existe jamais en pratique.
 *
 *  Ronde de correction 1 (tâche 10 bis, relecture) : deux entrées de plus, `cover.rideau_salon` et
 *  `todo.maintenance` — NI L'UNE NI L'AUTRE ne décide d'un MODE (`modePrincipal`, `modes.ts` n'en
 *  lit aucune des deux), donc rien ici ne les neutralisait avant cette ronde : elles alimentent
 *  UNIQUEMENT `.synthese` (`ligneSynthese`, `rendu/corps.ts`), lue en direct sur la vraie maison
 *  pour TOUS les modes mesurés au salon/bureau/cuisine (« partout », cf. `ecran.ts`). Sans elles,
 *  chaque exécution mesurait un `.synthese` de hauteur différente selon l'état réel du rideau et
 *  de la liste d'entretien AU MOMENT PRÉCIS du contrôle — un budget qui change d'une exécution à
 *  l'autre sans qu'aucun code n'ait changé, exactement le défaut qui a laissé passer `voiture` à
 *  574 px alors que 590 px étaient atteignables le jour même. Le pire cas RÉEL de `.synthese`
 *  n'est plus laissé au hasard de la maison : il est injecté À LA MAIN, nommément, dans `MODES`
 *  (modes `voiture`/`repas`/`agenda`, tâche 14 — les seuls qui en ont besoin, `menage`/`aeration`/
 *  `media`/`cinema`/`alerte`/`minuteur` remplaçant de toute façon le bloc central par autre chose).
 *
 *  Tâche 14 : `vacuum.aspirateur_chambre` ajouté — PREMIÈRE entité neutralisée pour le BUREAU,
 *  visité pour la première fois par ce tableau (mode `agenda`). Sans elle, un aspirateur
 *  RÉELLEMENT en train de nettoyer l'étage ferait basculer le bureau sur `menage` au lieu de
 *  `defaut`, même défaut de principe que `vacuum.aspirateur_cuisine` ci-dessous pour la cuisine.
 *
 *  Tâche 17 bis (relecture, défaut D4) : `input_boolean.mode_invites` rejoint la liste. Il ne
 *  décide d'aucun MODE non plus, mais il RETIRE désormais du contenu — les écarts `perso` de
 *  `.synthese` (déjà) et, depuis le correctif D4, le bloc de repli « Entretien » lui-même. Une
 *  soirée où le propriétaire l'a laissé sur `on` aurait fait ressortir les deux modes `entretien`
 *  en « mode non atteint », sans qu'aucune ligne de code n'ait changé — exactement le hasard de la
 *  maison que ce tableau existe pour éliminer. `off` est aussi son état de repos réel. */
export const NEUTRE = [
  ['media_player.ytube_music_player', 'off'],
  ['media_player.maison', 'off'],
  ['media_player.televiseur_salon', 'off'],
  ['media_player.televiseur_salon_2', 'off'],
  ['media_player.televiseur_salon_3', 'off'],
  ['media_player.plex_plex_for_android_tv_uhd_google_tv_stick', 'off'],
  ['vacuum.aspirateur_cuisine', 'docked'],
  ['vacuum.aspirateur_chambre', 'docked'],
  ['binary_sensor.porte_balcon_s_ouverture', 'off'],
  ['binary_sensor.porte_entree_s_ouverture', 'off'],
  ['binary_sensor.fenetre_c_ouverture', 'off'],
  ['climate.radiateur', 'off'],
  ['lock.aqara_smart_lock_u200_lite', 'locked'],
  ['binary_sensor.tablette_salon_mouvement', 'off'],
  ['binary_sensor.distributeur_de_croquettes_probleme', 'off'],
  ['binary_sensor.distributeur_de_croquettes_alimentation', 'off'],
  ['binary_sensor.eversweet_3_pro_uvc_niveau_d_eau', 'off'],
  ['timer.cuisine', 'idle'],
  ['timer.cuisine_2', 'idle'],
  ['timer.cuisine_3', 'idle'],
  ['cover.rideau_salon', 'closed'],
  ['todo.maintenance', '0'],
  ['todo.travail', '0'],
  ['input_boolean.mode_invites', 'off'],
  ['sensor.purificateur_air_pm2_5', '10'],
  // Tâche 19 (2026-08-03) : les trois entités des quatre tuiles ajoutées à la cuisine et au bureau
  // (la quatrième, `vacuum.aspirateur_cuisine`, est déjà neutralisée plus haut). Aucune ne décide
  // d'un MODE — le bureau ne déclare aucun ouvrant, donc le Velux ne peut pas déclencher
  // `aeration`, et aucune règle d'`alertes.ts` ne les cite. Elles sont neutralisées pour la même
  // raison que `cover.rideau_salon`/`todo.maintenance` l'ont été à la tâche 10 bis : elles
  // CHANGENT LE RENDU MESURÉ (libellé de la tuile, et surtout sa couleur — `.commande.actif` porte
  // un fond `tertiary-container`, donc un contraste différent de la tuile au repos), et sans elles
  // chaque exécution mesurerait un écran différent selon que le propriétaire a laissé son
  // purificateur en marche ou son Velux ouvert au moment du contrôle. `on` partout, jamais `off` :
  // c'est l'état où les libellés sont les plus LONGS (« En marche » contre « Arrêté », « Ouvert »
  // contre « Fermé ») et où la tuile est colorée — le pire cas des deux contrôles, pas un cas
  // moyen. Contre-épreuve du rendu à l'arrêt : `tests/corps-commandes.test.ts`, tâche 19.
  ['fan.purificateur_air', 'on'],
  ['fan.chambre_ventilateur_tour', 'on'],
  ['binary_sensor.velux_ch_ouverture', 'on'],
  // LOT 6 — LES TROIS ENTITÉS `home_stock` DE LA CUISINE, ET POURQUOI ELLES SONT ICI.
  //
  // Ce contrôle ouvre les pages contre l'instance RÉELLE : les entités qu'il ne neutralise pas
  // arrivent telles que la maison les publie à l'instant du contrôle. Les entités de l'ancienne
  // source existaient sur cette instance, donc les tuiles « Courses » et « Recette » étaient
  // rendues — par accident, jamais par construction. Celles-ci n'existent que si `home_stock` est
  // chargé : sans neutralisation, le premier contrôle après cette bascule a mesuré 500 px au lieu
  // de 574 px pour le mode `repas` — le filtre générique de `rendu/corps.ts` avait simplement
  // masqué deux tuiles, et le contrôle est passé au vert en mesurant un écran plus petit que le
  // vrai. UN CONTRÔLE QUI NE CONTRÔLE RIEN EST PIRE QUE PAS DE CONTRÔLE.
  //
  // Aucune ne décide d'un MODE : `alertes.ts` ne cite aucune d'elles (une DLC échoue à ses deux
  // critères d'admission, cf. la spec du lot 6). `todo.home_stock_expirations` vaut `0` ICI — pas
  // d'écart par défaut — et les modes qui veulent le pire cas de `.synthese` le poussent à `3`.
  // `sensor.home_stock_next_meal` porte un état SANS `recipe_id` : rien à ouvrir, donc aucune
  // commande `home_stock/*` envoyée à l'instance par la simple neutralisation.
  ['todo.home_stock_shopping', '5'],
  ['todo.home_stock_expirations', '0'],
  ['sensor.home_stock_next_meal', 'Repas neutre'],
];
