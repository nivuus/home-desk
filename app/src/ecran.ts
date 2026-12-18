import type { Ecran } from './screen-types';

export const ECRANS: Record<'salon' | 'bureau' | 'cuisine', Ecran> = {
  salon: {
    nom: 'Salon',
    temperature: 'sensor.capteur_humain_temperature',
    // VIDE depuis le 2026-08-29, demande du propriétaire : les trois scènes (Clair/Chill/Cinéma)
    // quittent la tablette. Ce n'est pas un retrait sec, c'est un ARBITRAGE DE BUDGET — la rangée
    // rendait ~100 px (72 px de tuiles + l'étiquette + la gouttière de 8 px), soit très exactement
    // la deuxième rangée de commandes (64 + 10 px) que le salon n'avait plus les moyens de payer.
    // C'est ce qui permet d'afficher Lumières, Porte, Rideau et Chauffage EN MÊME TEMPS, dans tous
    // les modes du jour, et donc de tenir « rideau et ouverture/fermeture porte tout le temps
    // affichés » sans agrandir quoi que ce soit. Le mécanisme est dans `modes.ts`
    // (`rangeeAmbiance`), le retrait complet de la rangée — étiquette comprise — dans
    // `rendu/corps.ts`. Les trois scènes restent dans Home Assistant : elles ne sont plus ici.
    ambiances: [],
    // Cinq déclarées, jamais cinq affichées : `ordreCommandes` (`modes.ts`) en prend deux ou
    // quatre selon le mode. Ambilight n'existe ici que pour le mode cinéma — il ne remonte dans
    // aucun autre ordre, donc n'encombre jamais l'accueil courant.
    commandes: [
      { libelle: 'Lumières', icone: 'bulb', entite: 'light.lumiere_salon', service: ['light', 'toggle'] },
      { libelle: 'Chauffage', icone: 'flame', entite: 'climate.radiateur' },
      // Épinglée (demande du propriétaire, 2026-08-04) : la porte reste affichée dans tous les
      // modes du jour — la tablette du salon est à l'entrée, ouvrir ou verrouiller ne doit jamais
      // demander de passer par « Toute la maison ». La nuit ne la montre pas non plus : l'écran de
      // nuit ne rend AUCUNE commande (`rendu/nuit.ts`), c'est l'exception voulue.
      // Ce qu'elle coûte, mesuré sur les modes à deux places : le Chauffage en média et en
      // voiture, les Lumières en cinéma (arbitrage explicite — pendant un film, c'est l'Ambilight
      // qu'on règle ; les lumières restent à un appui dans « Toute la maison »).
      { libelle: 'Porte', icone: 'porte', entite: 'lock.aqara_smart_lock_u200_lite',
        service: ['script', 'turn_on'], cible: 'script.serrure_tap_ouvrir_ou_verrouiller',
        epingle: true, haute: true },
      // Épinglé depuis le 2026-08-29, à la demande du propriétaire (« il faudrait que rideau, et
      // ouverture/fermeture porte soient tout le temps affichés »). Avant cette date, la tuile
      // était DÉCLARÉE mais jamais rendue : le salon vivait en mode `voiture`, à deux places, et
      // les deux revenaient aux Lumières et à la Porte épinglée — le rideau ne réapparaissait
      // qu'au-delà de 28 °C, par le modulateur `chaleur`. Le bouton n'était donc pas cassé : il
      // n'était plus à l'écran. Deux épingles pour quatre places ne coûtent plus rien à personne
      // en mode courant (l'ordre déclaré les contient déjà) ; en cinéma, c'est le Chauffage qui
      // cède, jamais l'Ambilight qu'on cherche pendant un film.
      { libelle: 'Rideau', icone: 'rideau', entite: 'cover.rideau_salon',
        service: ['script', 'turn_on'], cible: 'script.toggle_rideau_salon',
        epingle: true },
      { libelle: 'Ambilight', icone: 'bulb', entite: 'light.televiseur_ambilight',
        service: ['light', 'toggle'] },
    ],
    // Ordre d'exclusivité : la musique passe devant la télé (relevé de l'ancien montage,
    // `_lecteur_media` dans `tools/wallpanel/rooms.py`). Une seule carte à l'écran, toujours.
    sources: [
      {
        nom: 'Musique',
        titre: ['media_player.musique_salon'],
        sousTitre: ['media_player.musique_salon'],
        affiche: ['media_player.musique_salon'],
        progression: ['media_player.musique_salon'],
        transport: ['media_player.musique_salon'],
        volume: ['media_player.musique_salon'],
      },
      {
        nom: 'Multiroom',
        titre: ['media_player.musique_maison'],
        sousTitre: ['media_player.musique_maison'],
        affiche: ['media_player.musique_maison'],
        progression: ['media_player.musique_maison'],
        transport: ['media_player.musique_maison'],
        volume: ['media_player.musique_maison'],
      },
      {
        // Quatre entités pour un seul téléviseur. Relevé sur l'installation le 2026-08-02 :
        // aucune ne sait tout faire, et la répartition change selon l'application lancée.
        nom: 'Télévision',
        allumee: { entite: 'media_player.televiseur_salon_3', etats: ['on', 'playing', 'paused'] },
        titre: ['media_player.plex_plex_for_android_tv_uhd_google_tv_stick',
                'media_player.televiseur_salon_2', 'media_player.televiseur_salon_3'],
        sousTitre: ['media_player.plex_plex_for_android_tv_uhd_google_tv_stick',
                    'media_player.televiseur_salon_2', 'media_player.televiseur_salon_3'],
        affiche: ['media_player.plex_plex_for_android_tv_uhd_google_tv_stick',
                  'media_player.televiseur_salon_2'],
        progression: ['media_player.plex_plex_for_android_tv_uhd_google_tv_stick',
                      'media_player.televiseur_salon_2'],
        transport: ['media_player.televiseur_salon_3', 'media_player.televiseur_salon_2'],
        // Le Philips en premier : SEULE entité de la TV à déclarer VOLUME_SET et à porter un
        // `volume_level`. Le stick ne sait que monter/descendre.
        volume: ['media_player.televiseur_salon', 'media_player.televiseur_salon_3'],
      },
    ],
    ouvrants: ['binary_sensor.porte_entree_s_ouverture', 'binary_sensor.porte_balcon_s_ouverture'],
    aspirateur: 'vacuum.aspirateur_cuisine',
    // `perso: true` = masqué sous le modulateur `invites`. Une porte déverrouillée reste
    // affichée (c'est une information de sécurité qui concerne tout le monde dans la pièce) ;
    // la voiture et les tâches d'entretien ne regardent que Maxime.
    synthese: [
      { entite: 'lock.aqara_smart_lock_u200_lite', operateur: '!=', valeur: 'locked', texte: 'porte déverrouillée' },
      { entite: 'cover.rideau_salon', operateur: '==', valeur: 'open', texte: 'rideau ouvert' },
      { entite: 'sensor.peugeot_e208_batterie_niveau', operateur: '<', valeur: 30, texte: 'voiture à brancher', perso: true },
      { entite: 'todo.maintenance', operateur: '>', valeur: 0, texte: '{etat} tâche{s} d\'entretien', perso: true },
      // Lot 6 : LA SEULE chose que le garde-manger apporte au salon. Cette tablette est à l'entrée
      // (c'est pour ça que « Porte » y est épinglée) : « 3 produits à consommer » y est utile au
      // moment précis où l'on part faire les courses. La répétition ENTRE tablettes est permise —
      // la règle « pas de donnée en double » s'applique PAR tablette.
      // `horsTaches` : la vue « Tâches » du salon n'en hérite PAS (cf. le docstring du champ).
      { entite: 'todo.home_stock_expirations', operateur: '>', valeur: 0,
        texte: '{etat} produit{s} à consommer', perso: true, horsTaches: true },
    ],
    extrasMaison: [],
    listesTachesExtra: [],
    voiture: {
      batterie: 'sensor.peugeot_e208_batterie_niveau',
      autonomie: 'sensor.peugeot_e208_batterie_autonomie',
      branchee: 'binary_sensor.peugeot_e208_batterie_branchee',
      enCharge: 'binary_sensor.peugeot_e208_batterie_en_charge',
      clim: 'binary_sensor.peugeot_e208_pre_conditionnement',
      demarrerClim: 'button.peugeot_e208_demarrer_pre_conditionnement',
      arreterClim: 'button.peugeot_e208_arreter_pre_conditionnement',
    },
    agencement: {
      zones: ['ambiances', 'commandes', 'blocCentral', 'synthese'],
      // Le salon n'a pas de minuteur (aucun `minuteurs` déclaré) ni de recette : les deux modes
      // sont retirés de la liste plutôt que laissés à une condition qui ne peut pas se déclencher.
      // Déclarer ce que l'écran fait est plus lisible que déduire ce qu'il ne fait pas.
      modes: ['alerte', 'menage', 'cinema', 'media', 'aeration', 'voiture', 'defaut'],
      modulateurs: ['invites', 'chaleur'],
      blocDefaut: 'voiture',
      note: 'Écran d\'entrée. La voiture occupe le bloc central.',
    },
  },
  bureau: {
    nom: 'Bureau',
    temperature: 'sensor.capteur_temperature_2',
    ambiances: [
      { libelle: 'Travail', icone: 'sofa', entite: 'light.bureau', service: ['light', 'turn_on'] },
      { libelle: 'Bandeau', icone: 'moon', entite: 'light.bandeau_led_bureau', service: ['light', 'toggle'] },
      { libelle: 'Éteindre', icone: 'film', entite: 'light.bureau', service: ['light', 'turn_off'] },
    ],
    // Tâche 19 (2026-08-03, choix du propriétaire) : QUATRE commandes, contre deux jusqu'ici.
    // `combien()` (`screen-budget.ts`) en affiche quatre en mode `defaut` : avec deux déclarées, le bureau
    // ne rendait qu'une seule rangée là où le salon en rend deux, d'où ~93 px de vide au milieu de
    // l'écran (mesuré tâche 18 — 74 px de rangée plus la gouttière de 10 px, moins ce que la
    // colonne se resserre). La rangée manquante est le remède retenu ; ni `combien()` ni le clamp
    // à 2 lignes de la synthèse n'ont été touchés. Budget mesuré après : 574 px sur 585, la valeur
    // que le projet sert déjà à `voiture` et `menage`.
    // Order: the two original ones stay first, the two added ones follow. `ordreCommandes` only
    // raises « Chauffage » here (`media` mode), already first — so no useful command falls out of
    // the cut to two, checked in `tests/modes-ordre.test.ts`.
    commandes: [
      { libelle: 'Chauffage', icone: 'flame', entite: 'climate.radiateur' },
      { libelle: 'Chambre', icone: 'bulb', entite: 'light.lumiere_chambre', service: ['light', 'toggle'] },
      // Dreo DR-HTF009S de la chambre. `fan.toggle` en direct : contrairement à Porte/Rideau du
      // salon, aucun script HA ne porte de logique de bascule pour cet appareil — il n'y a rien à
      // centraliser ailleurs, donc pas de `cible`.
      { libelle: 'Ventilateur', icone: 'ventilateur', entite: 'fan.chambre_ventilateur_tour',
        service: ['fan', 'toggle'] },
      // Fenêtre de toit MANUELLE : il n'existe aucun actionneur, donc AUCUN `service` — une tuile
      // d'état pure, la première de l'application. `Bouton.service` étant facultatif, rien n'a eu
      // à changer dans le modèle ; ce qui a changé est le rendu (`rendu/corps.ts` marque une tuile
      // qui ne déclenche rien de la classe `inerte`, et `base.css` lui retire tout accusé de
      // réception au contact — règle du propriétaire : une tuile qui n'agit pas ne répond pas au
      // doigt). Aucun doublon : le bureau ne déclare aucun ouvrant (`ouvrants: []` ci-dessous,
      // donc pas de mode `aeration` ici) et sa synthèse ne parle pas du Velux.
      { libelle: 'Velux', icone: 'fenetre', entite: 'binary_sensor.velux_ch_ouverture' },
    ],
    sources: [
      {
        nom: 'Musique',
        titre: ['media_player.musique_salon'],
        sousTitre: ['media_player.musique_salon'],
        affiche: ['media_player.musique_salon'],
        progression: ['media_player.musique_salon'],
        transport: ['media_player.musique_salon'],
        volume: ['media_player.musique_salon'],
      },
      {
        nom: 'Multiroom',
        titre: ['media_player.musique_maison'],
        sousTitre: ['media_player.musique_maison'],
        affiche: ['media_player.musique_maison'],
        progression: ['media_player.musique_maison'],
        transport: ['media_player.musique_maison'],
        volume: ['media_player.musique_maison'],
      },
    ],
    ouvrants: [],
    aspirateur: 'vacuum.aspirateur_chambre',
    synthese: [
      { entite: 'todo.travail', operateur: '>', valeur: 0, texte: '{etat} tâche{s} de travail', perso: true },
      { entite: 'sensor.purificateur_air_pm2_5', operateur: '>', valeur: 35,
        texte: 'air à surveiller au-delà de 35 µg/m³ de particules fines' },
      { entite: 'todo.maintenance', operateur: '>', valeur: 0, texte: '{etat} tâche{s} d\'entretien', perso: true },
    ],
    extrasMaison: [],
    listesTachesExtra: [],
    agencement: {
      zones: ['ambiances', 'commandes', 'blocCentral', 'synthese'],
      // No timer, no recipe, no car. `aeration` removed too: `ouvrants`
      // is empty, the condition cannot fire.
      modes: ['alerte', 'menage', 'cinema', 'media', 'defaut'],
      modulateurs: ['invites', 'chaleur'],
      // Tâche 14 (2026-08-03, blocs par défaut) : le prochain rendez-vous du jour
      // (rendreProchainRdv, rendu/defaut.ts), à la place des six prochaines heures — c'est au
      // bureau qu'on regarde son agenda.
      blocDefaut: 'agenda',
      note: 'C\'est au bureau qu\'on regarde son agenda.',
    },
  },
  cuisine: {
    nom: 'Cuisine',
    temperature: 'sensor.capteur_temperature',
    // Remaniée le 2026-08-29 (« on ne voit pas l'état de la lumière hotte sur tablette cuisine ») :
    // la Hotte et le Rideau descendent dans `commandes`, seules tuiles qui appellent `etiquette()`
    // et portent le fond `actif` — cette rangée-ci ne rend QU'une icône et un libellé, par
    // conception (c'est une rangée de scènes, cf. `rendu/corps.ts`). Elle garde exactement trois
    // tuiles : l'échange se fait à hauteur constante, 574 px mesurés, jamais un pixel de plus.
    //
    // Le Purificateur et « Aspirer ici » montent en échange, et c'est le seul choix qui tenait :
    // la vue « Toute la maison » de la cuisine est DÉJÀ pleine à 10/10 tuiles (les 9 communes plus
    // le scanner, budget 585 px, cf. tâche 12) — y descendre le purificateur aurait coûté une
    // rangée entière là-bas. Ce qu'il perd ici est son étiquette « Arrêté » ; c'est le prix,
    // assumé. « Aspirer ici » ne perd rien : lanceur d'action, il n'a jamais affiché d'état
    // (cf. `etiquette`, `rendu/corps.ts`).
    ambiances: [
      { libelle: 'Cuisine', icone: 'sofa', entite: 'light.lumiere_cuisine', service: ['light', 'toggle'] },
      { libelle: 'Purificateur', icone: 'purificateur', entite: 'fan.purificateur_air',
        service: ['fan', 'toggle'] },
      { libelle: 'Aspirer ici', icone: 'aspirateur', entite: 'vacuum.aspirateur_cuisine',
        service: ['script', 'turn_on'], cible: 'script.aspirateur_cuisine' },
    ],
    // Tâche 19 (2026-08-03, choix du propriétaire) : QUATRE commandes, contre deux jusqu'ici —
    // même raison qu'au bureau ci-dessus (une seule rangée rendue sur les deux que `combien()`
    // autorise en mode `defaut`, d'où ~93 px de vide au milieu de l'écran). 500 → 574 px mesurés.
    // Aucun réordonnancement d'`ordreCommandes` ne cite un libellé déclaré ici : dans les modes à
    // deux commandes (`media`), la coupe rend « Courses » et « Recette », exactement comme avant.
    commandes: [
      // Lot 6 : `vue: '#taches'` est le seul enrichissement FONCTIONNEL de cette tâche. Jusqu'ici
      // la tuile affichait un compte sur lequel on ne pouvait rien faire, et la vue « Tâches » ne
      // s'atteignait qu'en touchant la ligne de synthèse. Une navigation interne ne coûte aucun
      // appel HA et supprime un cul-de-sac.
      // Hotte et Rideau EN TÊTE depuis le 2026-08-29 : les quatre places de `combien('defaut')`
      // (`modes.ts`) sont prises dans l'ordre déclaré, ce qui garantit les deux tuiles demandées
      // par le propriétaire sans toucher au budget ni à `modes.ts`. Ce sont aussi les deux seules
      // de cette pièce dont l'état se lit de loin et change souvent — leur place est là où une
      // tuile écrit ce qu'elle est.
      // `bulb` et non l'ancien `moon` : `light.hotte` EST une lumière, et « moon » ne lui venait
      // que de son ancien rang dans la rangée de scènes (Clair/Chill/Cinéma prêtaient leurs trois
      // icônes génériques aux trois tuiles de la cuisine, quel qu'en soit l'appareil).
      { libelle: 'Hotte', icone: 'bulb', entite: 'light.hotte', service: ['light', 'toggle'] },
      // `cible` plutôt que `cover.toggle` (la déclaration d'avant cette date) : `cover.toggle`
      // se résout en `open_cover`/`close_cover`, que ces moteurs Zigbee n'exécutent PAS jusqu'au
      // bout — mesuré sur l'installation le 2026-08-29, `open_cover` s'arrête à mi-course et y
      // reste. Toute l'installation les contourne par `set_cover_position` (les automatisations
      // portent la note « workaround bug ZHA open_cover » depuis des mois), et c'est ce que fait
      // `script.toggle_rideau_cuisine`. Même patron que Porte/Rideau du salon : la logique de
      // bascule vit à UN seul endroit, celui qui la porte déjà pour toute la maison.
      // Le GLISSEMENT n'avait pas ce défaut et n'a pas changé : `descripteurRideau` (`jauge.ts`)
      // appelle déjà `cover.set_cover_position`. Seul l'appui simple était câblé de travers.
      // `rideau` et non l'ancien `film` : même héritage que la hotte ci-dessus, et c'est déjà
      // l'icône que le salon donne à la sienne — le même objet ne se dessine pas de deux façons
      // d'une tablette à l'autre.
      { libelle: 'Rideau', icone: 'rideau', entite: 'cover.rideau_cuisine',
        service: ['script', 'turn_on'], cible: 'script.toggle_rideau_cuisine' },
      // Garde-manger (spec 2026-09-28) takes the place of the "Courses" tile, at the same grid slot.
      // It opens the pantry view, where a batch is taken out of stock, fully or partly, eaten,
      // thrown away or expired; its `entite` is the list of batches to eat soon, read by that view.
      // Shopping stays reachable from the Tasks view, as one of the room's extra task lists.
      { libelle: 'Garde-manger', icone: 'jar', entite: 'todo.home_stock_expirations',
        vue: '#garde-manger', absenceNommee: 'Garde-manger non installé' },
      // Tâche 8 bis : demande explicite du propriétaire, jamais rendue accessible jusqu'ici.
      // Ouvre la vue `#recette` de l'app. `entite` est l'indicateur de disponibilité déjà exploité
      // par le masquage générique de `rendu/corps.ts` : `home_stock` non chargé (entrée absente,
      // base verrouillée) ⇒ le capteur passe `unavailable` ⇒ la tuile disparaît, comme toute autre
      // commande dont l'entité est muette.
      { libelle: 'Recette', icone: 'book', entite: 'sensor.home_stock_next_meal', vue: '#recette',
        absenceNommee: 'Garde-manger non installé' },
    ],
    sources: [
      {
        nom: 'Musique',
        titre: ['media_player.musique_cuisine'],
        sousTitre: ['media_player.musique_cuisine'],
        affiche: ['media_player.musique_cuisine'],
        progression: ['media_player.musique_cuisine'],
        transport: ['media_player.musique_cuisine'],
        volume: ['media_player.musique_cuisine'],
      },
      {
        nom: 'Multiroom',
        titre: ['media_player.musique_maison'],
        sousTitre: ['media_player.musique_maison'],
        affiche: ['media_player.musique_maison'],
        progression: ['media_player.musique_maison'],
        transport: ['media_player.musique_maison'],
        volume: ['media_player.musique_maison'],
      },
    ],
    ouvrants: ['binary_sensor.fenetre_c_ouverture'],
    aspirateur: 'vacuum.aspirateur_cuisine',
    synthese: [
      { entite: 'binary_sensor.fenetre_c_ouverture', operateur: '==', valeur: 'on', texte: 'fenêtre ouverte' },
      { entite: 'binary_sensor.distributeur_de_croquettes_alimentation', operateur: '==', valeur: 'on',
        texte: 'distributeur en défaut' },
      { entite: 'binary_sensor.eversweet_3_pro_uvc_niveau_d_eau', operateur: '==', valeur: 'on',
        texte: 'fontaine à remplir' },
      { entite: 'todo.maintenance', operateur: '>', valeur: 0, texte: '{etat} tâche{s} d\'entretien', perso: true },
      // Lot 6 : la CINQUIÈME entrée, et une seule — la ligne n'affiche qu'un nombre borné d'écarts,
      // une sixième ferait tomber l'une des existantes selon l'ordre de déclaration, une
      // information qui disparaîtrait en silence.
      //
      // `todo.` rather than `binary_sensor.`: the state of a `todo` entity is the NUMBER of items
      // not checked off, and a count is what one reads from afar. `roomTodoLists` (`cochage.ts`)
      // collects every `todo.` entry of `synthese` into the Tasks view; since the pantry screen
      // (spec 2026-09-28) the kitchen opts out with `horsTaches`, like the living room: a batch is
      // taken out of stock in the pantry view, with its quantity and reason — checking it off here
      // emptied it whole, with no reason at all.
      //
      // Declared AFTER `todo.maintenance`: the summary line shows its gaps in declaration order,
      // and a best-before date comes before a purchase — one has a deadline, the other does not.
      //
      // Jamais une ALERTE : `alertes.ts` exige un écart *anormal* ET *traitable en quelques minutes
      // depuis la maison*. Une DLC échoue aux deux, elle dure des jours.
      { entite: 'todo.home_stock_expirations', operateur: '>', valeur: 0,
        texte: '{etat} produit{s} à consommer', perso: true, horsTaches: true },
    ],
    // Arbitrage du coordinateur (tâche 8 bis) : le scanner n'a de sens qu'en cuisine, donc
    // ni dans `TOUTE_LA_MAISON` (partagée par les 3 tablettes — le salon n'a rien à scanner) ni
    // dans `commandes` ci-dessus (grille 2 colonnes : un 3e bouton ajoute une rangée entière,
    // ~74px, que l'accueil cuisine n'a plus dans son budget de 585px). La vue « Toute la maison »
    // a la place. Lot 6 : le lien vise le PANNEAU `home_stock` (`/home-stock`), qui porte le
    // scanner de codes-barres ET tout le reste du garde-manger ; `entite` réutilise le même
    // indicateur de disponibilité que « Recette ».
    extrasMaison: [
      { libelle: 'Scanner', icone: 'scan', entite: 'sensor.home_stock_next_meal',
        lien: '/home-stock', absenceNommee: 'Garde-manger non installé' },
    ],
    // The guest Wi-Fi tile is the 11th entry of this room's "Toute la maison", one more than the
    // 585 px budget holds: the kitchen gives up "Rideau cuisine", which is within reach anyway.
    // Mirrors the live sub-entry, where it is edited from the options flow.
    masquesMaison: ['cover.rideau_cuisine'],
    // Seule pièce avec un extra : la liste de courses (cf. docstring du champ sur `Ecran`
    // ci-dessus). La liste des DLC, elle, arrive automatiquement par `synthese`.
    listesTachesExtra: ['todo.home_stock_shopping'],
    minuteurs: [
      { timer: 'timer.cuisine', nom: 'input_text.minuteur_cuisine_nom' },
      { timer: 'timer.cuisine_2', nom: 'input_text.minuteur_cuisine_2_nom' },
      { timer: 'timer.cuisine_3', nom: 'input_text.minuteur_cuisine_3_nom' },
    ],
    etiquettesMinuteur: ['Pâtes', 'Four', 'Riz', 'Œufs', 'Thé'],
    // Tâche 12 : « Aspirer ici » (74 px mesurés sur 150,5 px utiles par tuile, police de repli du
    // navigateur — Roboto, la police réelle des tablettes, est plus compacte, cf. rapport de
    // tâche 12) pour ne jamais se confondre avec « Aspirateur » (nettoyage complet, salon/bureau)
    // ni avec la tuile « Cuisine » (lumière) déjà présente dans cette même grille.
    aspirateurMaison: { libelle: 'Aspirer ici', icone: 'aspirateur', entite: 'vacuum.aspirateur_cuisine',
      service: ['script', 'turn_on'], cible: 'script.aspirateur_cuisine' },
    agencement: {
      zones: ['ambiances', 'commandes', 'blocCentral', 'synthese'],
      // La seule pièce où l'on fait cuire quelque chose : seule à porter `minuteur` et `recette`.
      modes: ['alerte', 'recette', 'minuteur', 'menage', 'cinema', 'media', 'aeration', 'defaut'],
      modulateurs: ['invites', 'chaleur'],
      // Tâche 14 (2026-08-03, blocs par défaut) : ce qui est prévu à manger (rendreRepasSuivant,
      // rendu/defaut.ts), à la place des six prochaines heures — c'est en cuisine qu'on cuisine.
      blocDefaut: 'repas',
      note: 'C\'est en cuisine qu\'on cuisine.',
    },
  },
};

/** Cinema mode, house-wide (cinema spec 2026-12-17, lot 3). `mode` is on for the whole session,
 *  started by the TV launcher's cinema button; `pause` is on while the film is paused and is the
 *  ONLY pause the tablets read: the Cast player flaps through `buffering` on every seek and drops
 *  a held pause to `idle`. `tv` is the TV's own player (`philips_js`): the integration reads its
 *  Ambilight colours through it, and the screen whose own media source names it is the one that
 *  shows the film card during a pause. `sides` is the side of the picture each screen stands on,
 *  by screen name (owner, 2026-12-18): its ambient field takes the Ambilight zones of that side. */
export const CINEMA = {
  mode: 'input_boolean.mode_cinema',
  pause: 'input_boolean.cinema_paused',
  tv: 'media_player.televiseur_salon',
  sides: new Map<string, 'left' | 'right'>([['Salon', 'left'], ['Bureau', 'left'], ['Cuisine', 'right']]),
} as const;
