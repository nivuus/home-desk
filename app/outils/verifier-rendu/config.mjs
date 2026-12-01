/** Where the checker reads Home Assistant from, the panel size and the thresholds every check applies. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/* `NIVUUS_HA_DATA` : le repertoire de donnees de l'instance Home Assistant a
 * mesurer — celui qui porte `.mcp.json`, d'ou ce script tire l'URL et le jeton.
 * Il etait CODE EN DUR jusqu'au 2026-09-05, ce qui figeait cet outil sur une
 * seule machine et laissait un chemin de production dans du code suivi par git.
 * Exemple : NIVUUS_HA_DATA=<repertoire de donnees HA> node outils/verifier-rendu.mjs
 */
function racineDonnees() {
  const d = process.env.NIVUUS_HA_DATA;
  if (!d) {
    console.error('NIVUUS_HA_DATA n\'est pas defini : indiquez le repertoire '
      + 'de donnees de Home Assistant (celui qui contient .mcp.json).');
    process.exit(2);
  }
  return d.replace(/\/$/, '');
}
export const DATA = racineDonnees();

// Le bundle REELLEMENT DEPLOYE, celui que servent les tablettes (option
// --deploye). Surchargeable, avec pour defaut le chemin du socle home-manager :
// c'est la seule installation existante, et l'outil doit rester utilisable sans
// ceremonie. Il ne cite plus l'emplacement disparu le 2026-08-28.
export const WWW_WALLPANEL = process.env.NIVUUS_WWW_WALLPANEL
  ?? '/opt/nivuus/home-manager/config/www/wallpanel';
// Racine `src/` résolue par rapport à CE FICHIER, jamais un chemin absolu figé sur l'installation
// de production (contrairement à `DATA`/`WWW_WALLPANEL` ci-dessus, délibérément fixes : eux
// vérifient LA tablette réelle). Le contrôle tactile plus bas (tâche 15) doit au contraire rester
// vrai si tout le projet est copié ailleurs pour un essai — sinon la preuve « le vérificateur
// rougit sur une copie où le défaut est réintroduit » bundlerait par erreur le `geste.ts` de
// l'original resté intact, jamais celui de la copie modifiée.
export const SRC_APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

export const LARGEUR = 343;
export const HAUTEUR = 585;
export const CIBLE_MIN_PX = 62;
export const CONTRASTE_MIN = 5;

/** Les SEULS endroits où une troncature par `-webkit-line-clamp` est voulue, documentée, et donc
 *  non fautive. Une liste NOMMÉE, jamais un désarmement de la classe entière (ronde de correction
 *  1 de la tâche 13, relecteur) : le premier jet exemptait tout élément clampé, ce qui rendait
 *  muet le cas réellement dangereux — `.pastille .pv` reçoit `anniversaire.resume` et
 *  `proches[0].e.resume` (`agenda.ts`), c'est-à-dire des titres d'événements de calendrier de
 *  LONGUEUR LIBRE, dont les deux tiers peuvent disparaître sans que rien ne le signale.
 *
 *  - `.v.deux-lignes` : le titre de la carte média. Borne assumée et documentée dans `base.css`
 *    (« deux lignes maximum, jamais une : les titres YouTube sont longs — 71 caractères
 *    relevés »). Le cas nominal DÉPASSE ces deux lignes ; le compter comme faute condamnerait le
 *    vérificateur à rougir en permanence, donc à ne plus être lu.
 *  - `.pastille .pv` : Y A REJOINT `.v.deux-lignes` À LA REVUE DE LA TÂCHE 15, SUR MESURE ET NON
 *    SUR PRINCIPE. La tâche 13 l'en avait délibérément exclu (« un rendez-vous coupé au milieu
 *    est une information perdue »), et ce raisonnement se défendait tant que personne n'avait
 *    regardé ni la géométrie ni les vraies données. Les deux ont été mesurées :
 *
 *      · GÉOMÉTRIE. `.pastille .pv` dispose de 133 px (piste `minmax(0, 44%)` de `.cap`) sur
 *        deux lignes de 16,25 px, soit ~35 caractères. Passer le clamp à trois lignes porterait
 *        la colonne droite à ~127 px contre 121 px pour la colonne gauche : c'est ALORS elle qui
 *        fixerait la hauteur du bandeau, et l'invariance obtenue à la tâche 8 tomberait — pour
 *        6 px, sur un écran dont le mode le plus serré (`menage`) n'a que 3 px de reste. La
 *        troncature au-delà de ~35 caractères n'est donc pas un défaut réparable : c'est le
 *        plafond de place de cet emplacement.
 *      · DONNÉES RÉELLES. Les quatre calendriers de l'installation, relevés sur ±120 jours :
 *        109 résumés distincts, médiane 29 caractères, 9e décile 43, maximum 57 (« Meet-up Golf
 *        Innovation Auvergne 2026 | French Tech x CIC »). 22 sur 109 dépassent la capacité — un
 *        taux de RÉSUMÉS LONGS, pas un taux de rougissement : la pastille n'affiche un résumé de
 *        rendez-vous que dans les 3 h qui le précèdent (`FENETRE_MS`, `agenda.ts`), jamais en
 *        continu. Revue tâche 16 : les 44 anniversaires font en réalité 21 à 34 caractères
 *        (« Prénom Nom - Anniversaire »), donc AUCUN ne dépasse jamais la borne de ~35 caractères
 *        — ils ne sont jamais tronqués (les chiffres « 33 à 34 » et « frôlent la borne » d'une
 *        version antérieure de ce commentaire étaient faux, jamais mesurés).
 *
 *    Conséquence : maintenu en faute dure, ce contrôle exposait un risque de rougir estimé à ~1 %
 *    des exécutions (22/109 résumés longs, chacun visible seulement 3 h avant son rendez-vous, sur
 *    un calendrier qui n'en produit pas tous les jours — pas « un jour sur cinq » comme l'affirmait
 *    une version antérieure de ce commentaire, jamais mesurée), au hasard du calendrier de Maxime
 *    et au milieu d'une release sans rapport — la définition même du garde-fou qu'on finit par ne
 *    plus lire. Il est donc devenu une borne ÉDITORIALE nommée,
 *    comme le titre de la carte média, et le clamp Chromium l'annonce à l'écran par une ellipse
 *    (il ne « disparaît » pas en silence). Ce qui est vérifié à la place — et qui, lui, ne dépend
 *    plus du calendrier — est la GÉOMÉTRIE sous un pire cas INJECTÉ (`RESUME_LONG` ci-dessous,
 *    exactement comme le titre YouTube de 71 caractères l'est pour la carte média) :
 *    `verifierPastilleLongue` impose que le bandeau ne regonfle pas et qu'aucune troncature dure
 *    n'apparaisse ailleurs. Le fait que la pastille SOIT bornée reste imprimé à chaque exécution,
 *    jamais tu. */
// Ronde de correction 1 (tâche 10 bis, relecture) : `.synthese-texte` rejoint la liste — bornée à
// 2 lignes (`base.css`) depuis que le mode `voiture` a été mesuré à 590 px (63 px de plus que ce
// que cette même exécution rapportait) avec `cover.rideau_salon` ouvert en plus de l'état déjà
// injecté ci-dessous (batterie < 30 %) : un jour de rideau ouvert (automation quotidienne) et de
// liste d'entretien non vide suffit à porter cette ligne à 3 écarts, donc 3 lignes.
// Ronde de correction (2026-08-25) : `.commande .s` rejoint la liste. Le sous-titre de tuile était
// `white-space: nowrap` sans contrainte de largeur — la boîte interne de `.commande`, enfant de
// flex donc `min-width: auto`, s'élargissait à la min-content du texte (266 px pour une tuile de
// 150,5 px) et poussait la page cuisine 125 px hors du cadre, le texte étant au passage coupé NET.
// Borné à 2 lignes (`base.css`), il tient dans les 64 px de la tuile sans en changer la hauteur.
// Le pire cas réel est « Petit-déjeuner chèvre-tomates-pain complet » (42 caractères), sous la
// tuile « Recette » de la cuisine : deux lignes en montrent l'essentiel, l'ellipse dit le reste.
const CLAMPS_VOULUS = ['.v.deux-lignes', '.titre.deux-lignes', '.pastille .pv', '.synthese-texte', '.commande .s'];

/** Tâche 12 (round 1, point 4) — même patron que `CLAMPS_VOULUS` ci-dessus, pour le contrôle
 *  générique `overflow: hidden` (`analyserRendu`) : une exemption se NOMME, elle ne se déduit pas
 *  d'un mécanisme CSS. `.heure` est la SEULE trouvée à l'exécution — son `overflow: hidden` est
 *  documenté et VOULU (`base.css`, tâche 13) : il masque le chiffre sortant du roulement animé
 *  (`.chiffre`, `transform`), pas une troncature de contenu. Les quelques pixels mesurés en trop
 *  (glyphe vs `line-height: 1`) n'ont jamais rien caché de lisible. */
const OVERFLOW_VOULUS = ['.heure'];

/** Le pire résumé d'événement RÉELLEMENT présent dans les calendriers de l'installation (relevé
 *  ±120 jours autour du 2026-08-03 : 109 résumés distincts, celui-ci est le plus long à 57
 *  caractères). Injecté par `verifierPastilleLongue`, exactement comme le titre YouTube de 71
 *  caractères l'est pour la carte média : un pire cas MESURÉ, jamais un pire cas imaginé. */
export const RESUME_LONG = 'Meet-up Golf Innovation Auvergne 2026 | French Tech x CIC';

/** Revue tâche 15, constat I2 — LE CONTRÔLE DE CIBLE NE MESURAIT QUE LA HAUTEUR, alors que le
 *  défaut historique pour lequel il a été construit agissait EN LARGEUR. Les boutons de transport
 *  de la carte média (revue de la tâche 6) étaient tombés à ~57 px sous le `flex-shrink` par
 *  défaut : `flex-shrink` rétrécit un enfant flex sur l'axe PRINCIPAL, ici horizontal. Un
 *  `.media-bouton` à 57 × 62 ressortait donc vert.
 *
 *  Le plancher de largeur ne peut PAS être uniforme : la plupart de ces cibles n'ont aucune
 *  largeur déclarée (elles la tiennent d'une grille ou d'un `flex: 1`). On le pose donc
 *  UNIQUEMENT là où la largeur est fixée par une déclaration CSS, avec la valeur de cette
 *  déclaration — un plancher qui vérifie ce que le CSS PROMET, jamais un chiffre inventé.
 *
 *  COUVERT (largeur déclarée) :
 *    `.disque` 62 px — the card frame's buttons, discs `width: 62px; height: 62px`, `flex: none`
 *    (`cards.css`). The media card's volume discs are gone (media card UX, 2026-11-30): the
 *    volume is a slide bar now, measured in HEIGHT only (`PLANCHERS_HAUTEUR` below).
 *    `.carte.media .disque.primaire` 76 px — the media card's play/pause disc (`media.css`,
 *    `width: 76px`), listed BEFORE `.disque` because the first matching selector wins.
 *  NON COUVERT (aucune largeur déclarée, donc aucun plancher honnête à poser) :
 *    `.ambiance`/`.commande`/`.tuile` (pistes de grille `1fr`), `.xl` (pleine largeur),
 *    `.mode-action` (largeur dictée par son libellé et son `padding`). Pour celles-là, le seul
 *    garde-fou reste le débordement du cadre, déjà en place. */
const PLANCHERS_LARGEUR = {
  '.carte.media .disque.primaire': 76,
  '.disque': CIBLE_MIN_PX,
  // Tâche 10 — minuteurs et voiture. `.mn-bouton` (pause/lecture/annuler) et `.mn-etiquette`
  // (choix rapide d'un aliment) déclarent chacun `min-width: 62px` dans `base.css` : le CSS
  // PROMET 62, donc le plancher vaut 62, exactement le même principe que `.media-bouton`
  // ci-dessus. `.mn-etiquette` n'a JAMAIS été exemptée (arbitrage du propriétaire, 2026-08-03,
  // cf. `base.css` : « 62 px comme tout le reste ») — l'omettre ici aurait rendu cette
  // exigence invérifiable, un désarmement silencieux déguisé en oubli.
  //
  // NON COUVERTS, et volontairement : `.mn-nouveau`, `.mn-ligne` et `.vt-bouton` (mesurés en
  // HAUTEUR seulement, cf. `cibles` plus bas) n'ont aucune largeur déclarée dans `base.css` —
  // ils tiennent leur largeur de leur conteneur (`.minuteurs`/`.voiture`, tous deux en
  // `flex-direction: column`, donc `stretch` par défaut). Même situation que `.ambiance`/
  // `.commande`/`.tuile`/`.xl` juste au-dessus : leur poser un plancher inventé rougirait sur
  // une largeur qui n'a jamais été promise par quoi que ce soit.
  '.mn-bouton': CIBLE_MIN_PX,
  '.mn-etiquette': CIBLE_MIN_PX,
};

/** Height floors that differ from `CIBLE_MIN_PX`, each the value its CSS declares — the same
 *  rule as `PLANCHERS_LARGEUR`: a floor checks what the CSS PROMISES, never an invented number.
 *  The media card's slide bars (`media.css`, `min-height: 44px`): the volume track and the seek
 *  track are thin bars whose 44 px touch band the spec sets (media card UX, 2026-11-30; global
 *  constraint "bars >= 44 px tall"). Every other target keeps `CIBLE_MIN_PX`. They declare no
 *  width (`flex: 1` / the column's width), so no width floor: the frame overflow check is their
 *  only width guard. The bare `.media-barre` (a player that cannot seek) takes no finger and is
 *  not a target. */
const PLANCHERS_HAUTEUR = {
  '.media-vol-piste': 44,
  '.media-seek-piste': 44,
};

export const PARAMS_ANALYSE = {
  cibleMin: CIBLE_MIN_PX, contrasteMin: CONTRASTE_MIN, clampsVoulus: CLAMPS_VOULUS,
  planchersLargeur: PLANCHERS_LARGEUR, planchersHauteur: PLANCHERS_HAUTEUR,
  overflowVoulus: OVERFLOW_VOULUS,
};

// Les trois tablettes visées à terme (tâches 11 et 12) — seul `salon` existe pour l'instant.
export const PIECES = ['salon', 'bureau', 'cuisine'];

/** Tâche 13 — LES MODES PRINCIPAUX (`modePrincipal`, `src/modes.ts`), chacun avec l'état à
 *  pousser dans l'application pour l'atteindre. Le budget de hauteur ne se compte PAS une fois
 *  pour toutes : la carte média fait 153 px de plancher là où le bloc de prévisions qu'elle
 *  remplace en fait moitié moins. Chaque mode doit tomber sous 585 px pour son propre compte —
 *  c'est CETTE vérification-ci qui le prouve, jamais le tableau du spec (qui estimait le mode
 *  média à 572 px sans l'avoir jamais mesuré).
 *
 *  Les états ne sont jamais poussés par Home Assistant : le vérificateur ne change rien dans la
 *  vraie maison. Ils sont injectés DANS la page, par le même chemin que le websocket
 *  (`Etat.appliquer`), via `window.__injecter` — posé par `demarrage.ts` sous la garde `?essai=1`.
 *
 *  `marqueur` : ce qui PROUVE que le mode visé est bien celui qui est rendu. Sans lui, une
 *  télévision réellement allumée dans le salon (le websocket est vivant, la maison continue de
 *  pousser ses états pendant la mesure) ferait rapporter la hauteur du mode cinéma sous le nom
 *  d'un autre — une mesure fausse présentée comme vraie, le pire résultat possible ici.
 *  `ilYaMs` (4e élément d'un état) antidate `changeLe` : cf. `__injecter` dans `demarrage.ts`.
 *
 *  `pages` (tâche 10, DÉCISION D'ARCHITECTURE non prévue par le brief — signalée dans le rapport
 *  de tâche) : absent = testé au SALON, comme les six modes d'origine (`pageDuMode`, plus bas).
 *  Jusqu'à la tâche 9 bis, mesurer les six modes au salon suffisait : `ecran.ts` n'y déclare rien
 *  que le salon ne possède pas. Deux faits changent la donne :
 *    - `minuteur` n'existe QU'en cuisine (seule pièce à déclarer `piece.minuteurs`) — le salon ne
 *      peut structurellement jamais rendre `.minuteurs`, quel que soit l'état injecté ;
 *    - `voiture` a pris la place PAR DÉFAUT du salon (`piece.blocDefaut` est un fait STATIQUE de
 *      `ecran.ts`, jamais dérivé d'un état HA) : `.prevision` n'y apparaîtra donc plus JAMAIS,
 *      quoi qu'on injecte — d'ailleurs `.prevision` n'existe plus DU TOUT depuis la tâche 14
 *      (les six prochaines heures ont disparu partout). Mesurer `repas`/`agenda` (son successeur,
 *      cf. `MODES`) au salon serait un « mode non atteint » permanent, pas une régression
 *      détectée — exactement le faux échec que ce contrôle doit éviter.
 *  Le vérificateur navigue donc réellement vers `${pages[0]}.html` quand un mode le demande (cf.
 *  `allerSurPage`), et neutralise/réattend un écran vivant après coup — même discipline que le
 *  `page.goto` initial. `pages` reste un TABLEAU (fidèle au brief), mais seul son premier élément
 *  sert : une seule pièce suffit à mesurer un mode, HA n'ayant que trois pages au total. */
export const AERATION_ANCIENNETE_MS = 11 * 60_000;   // > AERATION_MS (10 min, `modes.ts`)

// Horloge figée pour toute la mesure des modes : 2026-05-07 14 h, un jeudi ordinaire (cf. son
// usage détaillé dans `verifierModes`). Hissée au niveau du module (et non plus locale à
// `verifierModes`, où elle vivait avant la tâche 10) : les états `minuteur` ci-dessous ancrent
// leur `finishes_at` SUR cette même horloge, jamais sur `Date.now()` réel du process Node — une
// horloge murale que rien ne fige côté Node, à des mois de la date figée côté navigateur. Un
// `finishes_at` calculé sur `Date.now() + 754_000` (l'écriture initiale envisagée) aurait donc
// affiché un décompte de plusieurs MOIS au lieu de 754 s : exactement l'erreur que la tâche 8 a
// déjà commise puis corrigée (« le brief se trompait — Date.now() réel contre l'horloge figée »,
// cf. `progress.md`) — et qui recommençait ici si elle n'était pas corrigée avant même d'écrire
// le premier test.
export const JOUR_COURT = new Date(2026, 4, 7, 14, 0, 0);   // jeudi 7 mai — une date courte ordinaire

/** Tâche 14 : ISO LOCAL (sans « Z »/décalage), comme `start.dateTime` d'un événement de
 *  calendrier HA avec heure. `toISOString()` ne convient PAS ici : il convertit en UTC, ce
 *  qu'`estCeJour` (`src/agenda.ts`) compare ensuite TEXTUELLEMENT à la date locale de l'horloge
 *  figée (`JOUR_COURT`) — sur un hôte dont le fuseau recule assez (ex. UTC-8), 16 h 45 locales
 *  franchirait minuit en UTC et `estCeJour` verrait le mauvais jour, quelle que soit l'heure
 *  wall-clock réellement visée. Utilisée pour `evenementsInjecte` (mode `agenda`) uniquement :
 *  `finishes_at` (mode `minuteur`, plus bas) reste en `toISOString()` — une simple différence de
 *  millisecondes, jamais comparée textuellement par date, n'a pas ce piège. */
export function isoLocal(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
