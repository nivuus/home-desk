/** Deterministic worst-case data injected into the recipe and pantry views. Part of `outils/verifier-rendu.mjs`, the entry point. */

// --- Recettes synthétiques pour `#recette` -------------------------------------------------
//
// `__injecterRecette` (posé dans `demarrage.ts` sous la même garde `?essai=1` qu'`__injecterRepas`)
// donne à ce vérificateur le CONTENU d'une recette (plat + description HTML + plan de décrément),
// c'est-à-dire ce que `home_stock/recipe/get` et `home_stock/meal/preview` rendraient — sans
// envoyer la moindre commande à l'instance.
//
// LOT 6 — POURQUOI CE POINT D'INJECTION EST INDISPENSABLE, ET NON UN CONFORT. Le planning de repas
// de cette maison est VIDE la plupart du temps. Sans injection, ce contrôle mesurerait un écran
// sans bloc et sans recette : il passerait à vide, en vert, sans rien contrôler. Un contrôle qui
// ne contrôle rien est pire que pas de contrôle. Le mécanisme est donc conservé de bout en bout
// (il l'était déjà pour l'ancienne source), et seuls ses NOMS et sa charge ont changé.
//
// Le texte ci-dessous est RECONSTITUÉ, pas copié depuis une base réelle : il reprend les deux caractéristiques mesurées et citées
// par le brief de la tâche — 454 caractères de texte visible + une image, la pire page du catalogue
// (« Œufs brouillés + tartines comté ») — et y ajoute un tag de
// minuteur AU MILIEU d'une phrase, comme les vraies recettes en portent (`MOTIF_TAG`,
// `src/recette.ts`). Une page courte ne prouverait ni le sous-découpage ni ce bouton inline.
//
// Le catalogue de recettes de la maison avait été RECOMPTÉ le 2026-08-17 : 87 recettes
// `normal`, dont 84 portent une description. Les commentaires de ce fichier qui disaient « 79 »
// (repris d'un brief) ont été corrigés ; ce nombre-là n'a jamais été mesuré.
//
// Nommés (round 1, point 5) : les mesures ci-dessous ASSERTENT que `.recette-titre` (ou `.mode-bloc
// .v` sur le bloc réduit) porte bien CE plat — sans ça, rien ne distingue une mesure de la fixture
// d'une mesure du VRAI planning du foyer (le faux positif d'origine, round 0 de cette tâche).
export const PLAT_ESSAI_LONGUE = 'Œufs brouillés + tartines comté';
export const PLAT_ESSAI_GASPACHO = 'Gaspacho + tartine chèvre';

/** Round 2 (revue, point c) : l'URL d'origine (une image servie par la source d'alors) répond 404 — la
 *  caractéristique « + une image » du pire cas, celle qui motive tout le sous-découpage, n'était
 *  donc JAMAIS exercée par ce contrôle. Un `data:` URI charge de façon synchrone et déterministe
 *  (aucun aller-retour réseau, jamais de cache à côté) — un PNG minimal valide (1×1 px, 68 octets),
 *  peu importe son contenu visuel : `.recette-img` (`width: 100%; max-height: 140px;
 *  object-fit: cover;`, `base.css`) l'étire à la largeur du conteneur puis le plafonne à 140 px,
 *  exactement le cas qui doit être mesuré. */
const IMAGE_ESSAI_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

/** `.recette-img { max-height: 140px }` (`base.css`) — À GARDER IDENTIQUE à cette règle CSS et à
 *  `HAUTEUR_MAX_IMG_PX` (`src/rendu/recette.ts`, qui force la même valeur pendant la mesure hors
 *  écran de `reScinder`) : c'est le plafond que ce contrôle vérifie sur l'écran RÉEL. */
export const HAUTEUR_MAX_IMG_PX = 140;

export function recetteEssaiLongue() {
  // Le tag de minuteur est posé AU MILIEU du premier `<p>`, le cas de PRODUCTION (round 1 de cette
  // tâche le plaçait ENTRE deux `<p>` pour contourner un défaut alors présent dans `reScinder`, qui
  // recomposait du HTML déjà peint — corrigé depuis : `reScinder` repart désormais toujours de la
  // SOURCE (`decouperEnUnites`, `rendu/recette-scinder.ts`), un tag survit à la coupe quelle que soit sa
  // position. Contourner le cas de production ne mesurait plus le cas réel ni l'interlignage autour
  // du bouton — exactement ce que cette mesure doit prouver.
  const page =
    '<h3>Œufs brouillés, tartines de comté</h3>'
    + '<p>Faire chauffer une noisette de beurre dans une poêle antiadhésive à feu doux. Casser '
    + 'les œufs dans un bol, saler, poivrer, battre à la fourchette. Verser dans la poêle '
    + '#Œufs:180 et remuer sans arrêt à la spatule, en raclant le fond, retirer du feu dès que '
    + 'le mélange reste encore légèrement coulant.</p>'
    + `<img src="${IMAGE_ESSAI_PNG}">`
    + '<p>Griller les tranches de pain, les tartiner de beurre puis de comté. Servir aussitôt '
    + 'les œufs à côté des tartines chaudes, avec un peu de ciboulette ciselée.</p>';
  return { plat: PLAT_ESSAI_LONGUE, description: page };
}

/** Recette RÉELLE du planning citée par le propriétaire pour la mesure du panneau d'ingrédients
 *  (7 lignes, cf. `INGREDIENTS_ESSAI_7` ci-dessous). Page courte et sans tag : cette fixture sert
 *  UNIQUEMENT à nommer la recette pour ce contrôle, pas à mesurer les étapes. */
export function recetteEssaiGaspacho() {
  return { plat: PLAT_ESSAI_GASPACHO, description: '<p>Mixer, filtrer, servir frais.</p>',
           ingredients: INGREDIENTS_ESSAI_7 };
}

export const PLAT_ESSAI_BRUTE = 'Velouté de légumes racines';
export const PLAT_ESSAI_BRUTE_REELLE = 'Crevettes poêlées à l\'ail et au citron';

/** ⚠️ CE CAS N'EXISTE PLUS EN PRODUCTION (2026-08-18) — il reste mesuré exprès.
 *  Une passe de mise en page (2026-08-18) avait doté
 *  les 87 recettes `normal` de blocs `.page-recipes` : le compte est passé de 14
 *  sur 84 décrites à ZÉRO, et `verifier_recettes.py` le maintient à zéro. Mais
 *  RIEN n'empêche d'écrire demain une description à la main, et c'est
 *  précisément ce que fait le propriétaire depuis toujours ; le jour où il le
 *  refera, ce chemin doit encore tenir. On garde donc la fixture comme contrôle
 *  de ROBUSTESSE, sans plus prétendre décrire le catalogue.
 *
 *  Ce que le chemin fait : `decouperPages` (`src/recette.ts`) rend alors TOUTE la
 *  description comme une seule page, et si
 *  cette description est elle-même une seule unité de premier niveau (pas de `<p>`/`<h3>` séparés,
 *  juste un bloc de texte continu — un mode d'écriture plausible pour qui n'a jamais utilisé les
 *  blocs `.page-recipes`), `reScinder` ne pouvait STRUCTURELLEMENT pas la couper
 *  (`unites.length < 2`, `rendu/recette.ts`) — un texte assez long restait écrêté en silence.
 *  Reconstitué (768 caractères, plus long que la pire page À BLOCS du catalogue) : un seul `<p>`,
 *  sans balise de séparation, pour reproduire fidèlement ce motif.
 *
 *  Round 3 (revue) : le propriétaire a vérifié les 14 descriptions sans bloc d'alors — 41 à
 *  208 caractères, sans aucune balise enfant, largement sous cette fixture (3,7× la pire réelle).
 *  Le défaut était donc LATENT, pas atteint aujourd'hui — mais corrigé quand même (une longue peut
 *  arriver demain, l'échec était silencieux, et ce vérificateur ne protège jamais la production sur
 *  ce point puisqu'il ne mesure que des fixtures). `reScinder` subdivise désormais une unité seule
 *  trop haute (`subdiviserUnite`, phrases puis mots) : cette fixture doit maintenant PASSER, sans
 *  écrêtage — c'est elle qui prouve le correctif. */
export function recetteEssaiBrute() {
  // Round 4 (revue) : `#Cuisson courgettes:1500` — un NOM DE TAG ESPACÉ, un des noms réels cités
  // par le propriétaire (62 des 98 tags du catalogue en portent un, la norme, pas l'exception). Posé
  // ICI, dans la fixture qui passe par `subdiviserUnite` (celle qui n'a AUCUN bloc `.page-recipes`,
  // donc une seule unité de premier niveau, forcément subdivisée en phrases/mots) : c'est le seul
  // des trois fixtures `#recette` dont le tag traverse RÉELLEMENT `decouperEnPhrases`/
  // `decouperEnMots` — `recetteEssaiLongue` (« longue ») a plusieurs unités de premier niveau et ne
  // passe jamais par cette subdivision-là, même avec un tag dedans.
  const description =
    '<p>Éplucher et couper en dés 2 pommes de terre, 1 carotte et 1 poireau. '
    + 'Faire revenir le poireau émincé dans une noix de beurre à feu doux pendant 5 minutes, '
    + 'sans le laisser colorer. Ajouter les pommes de terre et la carotte, couvrir d\'eau à hauteur, '
    + 'saler et laisser #Cuisson courgettes:1500 mijoter à couvert, jusqu\'à ce que les légumes '
    + 's\'écrasent facilement à la fourchette. Mixer le tout avec un mixeur plongeant jusqu\'à obtenir '
    + 'une texture bien lisse, ajouter un trait de crème fraîche et rectifier l\'assaisonnement selon '
    + 'le goût. Servir bien chaud avec des croûtons dorés à la poêle et un peu de ciboulette ciselée '
    + 'par-dessus, ou laisser refroidir puis réserver au réfrigérateur pour le lendemain — cette soupe '
    + 'se garde sans problème deux à trois jours dans une boîte hermétique.</p>';
  return { plat: PLAT_ESSAI_BRUTE, description };
}

/** Round 3 (revue) : la PIRE des 14 descriptions sans bloc `.page-recipes` d'alors faisait 208
 *  caractères, sans aucune balise enfant (texte pur — reproduit ici SANS wrapper `<p>`, exactement
 *  telle quelle). Documente que le cas COURANT (le seul atteint en production aujourd'hui)
 *  n'est pas perturbé par le nouveau découpage : une seule page, aucun écrêtage. Texte reconstitué
 *  (209 caractères, longueur réelle), pas copié d'une base réelle. */
export function recetteEssaiBruteReelle() {
  const description =
    'Faire chauffer l\'huile dans une poêle. Ajouter l\'ail émincé et le persil haché, '
    + 'puis les crevettes décortiquées. Cuire 3 minutes à feu vif, saler, poivrer, arroser d\'un '
    + 'filet de citron et servir immédiatement.';
  return { plat: PLAT_ESSAI_BRUTE_REELLE, description };
}

/** Le PIRE CAS du bloc RÉDUIT (mode `recette` de `MODES`, plus bas) : la même page longue que
 *  `recetteEssaiLongue` — la recette ouverte puis réduite doit être ouvrable, donc porter une vraie
 *  description — mais sous le nom de plat LE PLUS LONG, celui déjà retenu pour le mode `repas`
 *  (`.mode-bloc .v` est clampé à 2 lignes, `base.css`). Mesurer le bloc réduit sous un nom court
 *  laisserait croire à un budget que le contenu réel peut faire sauter. */
const PLAT_ESSAI_REDUITE =
  'Poulet rôti aux herbes de Provence et salade de quinoa aux légumes grillés';

export function recetteEssaiReduite() {
  return { ...recetteEssaiLongue(), plat: PLAT_ESSAI_REDUITE };
}

/** 7 lignes — le cas RÉEL de « Gaspacho + tartine chèvre » relevé sur le planning (2026-08-17).
 *  Recompté le 2026-08-17 : sur les 73 recettes du catalogue qui portaient au
 *  moins un ingrédient, 34 dépassent `MAX_LIGNES_ING` (4, `rendu/recette.ts`) et se paginent donc,
 *  et 9 dépassent 7 — c'est ce dernier chiffre que la version précédente de ce commentaire
 *  attribuait par erreur au seuil de 4. Injecté via `__injecterRecette`. Noms/quantités
 *  reconstitués, pas copiés.
 *
 *  LOT 6 : la forme est celle d'une ligne de `home_stock/meal/preview` telle que le panneau la LIT
 *  (`LigneIngredient`, `rendu/recette.ts`) — `label` déjà mis en forme par le composant
 *  (`display_amount`), et `manque` pour `status === 'short'`. Deux lignes manquantes sur sept :
 *  le rendu bascule de l'une à l'autre, et une fixture uniforme n'exercerait qu'une moitié de la
 *  règle. */
const INGREDIENTS_ESSAI_7 = [
  { nom: 'Tomates', quantite: '800 g', manque: false },
  { nom: 'Concombre', quantite: '½ concombre', manque: false },
  { nom: 'Poivron rouge', quantite: '1 pièce', manque: true },
  { nom: 'Oignon nouveau', quantite: '1 pièce', manque: false },
  { nom: 'Ail', quantite: '1 gousse', manque: false },
  { nom: 'Pain de campagne', quantite: '4 tranches', manque: false },
  { nom: 'Fromage de chèvre frais', quantite: '120 g', manque: true },
];

/** Les deux échéances du pire cas « trois minuteurs » (12:34 et 25:00 restantes), en millisecondes
 *  DEPUIS l'instant d'ancrage — jamais des dates figées. Deux consommateurs les lisent, et ils
 *  n'ancrent PAS sur la même horloge : le mode `minuteur` de `MODES` les pose sur `JOUR_COURT`
 *  (l'horloge figée de la mesure de budget), `verifierDecompteMinuteur` les pose sur l'horloge
 *  RÉELLE du navigateur (cf. son commentaire, tâche 15). Écrire les échéances deux fois à la main
 *  ferait diverger silencieusement le pire cas mesuré de celui décompté. */
export const ECHEANCES_MINUTEURS_MS = [754_000, 1_500_000];

/** Synthetic stock of the pantry view (`#garde-manger`, spec 2026-09-28), injected through
 *  `__injecterStock` (`boot/test-hooks.ts`, `?essai=1` only) — never the house's real stock, whose
 *  size changes every day. Worst cases on purpose: eight batches in ONE aisle of the fridge (the
 *  location opens straight on its batches, and the sixth row becomes "Suite › (3)"), the longest
 *  product name of the real stock measured on 2026-09-28 rounded up, a past date, a soon date,
 *  pieces and grams, and two empty locations to grey out. Invented names, no real data. */
export const STOCK_ESSAI = (() => {
  const lot = (id, nom, reste, unite, dlc) => ({
    id, remaining: reste, best_before: dlc, product_id: id, product_name: nom, base_unit: unite,
    location_id: 1, location_name: 'Frigo', location_position: 1,
    aisle_id: 5, aisle_name: 'Crémerie', aisle_position: 5,
  });
  return {
    batches: [
      lot(1, 'Yaourt nature au lait entier de brebis, pot familial', 350, 'g', '2026-01-02'),
      lot(2, 'Crème fraîche épaisse', 20, 'ml', '2099-12-30'),
      lot(3, 'Œufs plein air', 6, 'piece', '2099-12-31'),
      lot(4, 'Beurre doux', 250, 'g', null),
      lot(5, 'Fromage blanc', 500, 'g', '2099-11-01'),
      lot(6, 'Lait demi-écrémé', 1000, 'ml', '2099-10-01'),
      lot(7, 'Emmental râpé', 200, 'g', '2099-09-01'),
      lot(8, 'Mozzarella', 1, 'piece', '2099-08-01'),
    ],
    locations: [
      { id: 1, name: 'Frigo', position: 1 }, { id: 2, name: 'Congélateur', position: 2 },
      { id: 3, name: 'Placard', position: 3 }, { id: 4, name: 'Autre', position: 4 },
    ],
    soon: ['2'],
  };
})();
