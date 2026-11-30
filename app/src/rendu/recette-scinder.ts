/** Re-splitting of a recipe page that overflows its zone, and the bookkeeping that maps the
 *  resulting sub-pages back to the pages the owner wrote.
 *
 *  Split out of `rendu/recette.ts`, which renders the recipe view: this module measures source
 *  units off-screen through the same painting path (`pageAvecMinuteurs`), decides where to cut
 *  (`scinderSelonHauteur`) and never recomposes from painted HTML. */
import { html, render } from 'lit';
import { MOTIF_TAG } from '../recette';
import { scinderSelonHauteur } from '../scinder';
import { pageAvecMinuteurs, type ContexteMinuteurs } from './recette';

/** Découpe le HTML SOURCE (celui qui porte encore les tags `#nom:secondes`, AVANT
 *  `pageAvecMinuteurs`) en unités de premier niveau — un élément OU un nœud texte, jamais du HTML
 *  déjà peint. `DOMParser` (comme `decouperPages`/`assainir`, `src/recette.ts`) traite chaque
 *  enfant direct de `<body>` : un élément devient son `outerHTML` (le tag qu'il contient, s'il en a
 *  un, reste en clair dedans — `pageAvecMinuteurs` le retrouvera au prochain rendu) ; un nœud texte
 *  devient son `textContent` tel quel (c'est LUI qui porte un tag posé ENTRE deux balises, hors de
 *  tout élément). Les nœuds texte purement blancs (mise en forme du HTML source) sont écartés : ils
 *  ne contribuent aucune hauteur ni aucun contenu, seulement du bruit dans la liste d'unités. */
export function decouperEnUnites(html: string): string[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return Array.from(doc.body.childNodes)
    // Round 2 (revue) : un nœud qui n'est NI élément NI texte (un commentaire `<!-- -->`, écrit à la
    // main dans une description comme n'importe quel autre HTML de ce fichier) n'a pas
    // d'`outerHTML` — `(n as Element).outerHTML` y vaut `undefined`, et `.filter(s => s.trim())`
    // levait alors une `TypeError` sur `undefined.trim`. Reproduit dans un vrai Chromium sur
    // `<p>A</p><!-- note --><p>B</p>` : la peinture de l'écran LEVAIT, le pire mode de défaillance de
    // ce projet (un écran mural qui plante plutôt qu'un contenu simplement écrêté). Filtré ICI, avant
    // le `.map`, plutôt que rattrapé après : un nœud ignoré ne porte de toute façon aucune hauteur ni
    // aucun contenu affichable — il n'a jamais eu sa place dans la liste d'unités.
    .filter((n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.ELEMENT_NODE)
    .map((n) => (n.nodeType === Node.TEXT_NODE ? (n.textContent ?? '') : (n as Element).outerHTML))
    .filter((s) => s.trim() !== '');
}

/** Plafond de `.recette-img` (`max-height`, `base.css`) — À GARDER IDENTIQUE à cette règle CSS. */
const HAUTEUR_MAX_IMG_PX = 140;

/** Peint `source` HORS ÉCRAN, par le MÊME chemin que la peinture réelle (`pageAvecMinuteurs`, donc
 *  un tag `#nom:secondes` y devient un vrai bouton), dans un conteneur qui reprend la largeur et la
 *  classe `.recette-page` de la vraie zone (même typographie, mêmes paddings — cf. leurs règles
 *  dans `base.css`) mais AUCUNE contrainte de hauteur : c'est justement la hauteur qu'on mesure.
 *  `v` ne sert qu'à `boutonMinuteur` (état encours/inactif, décompte) — la hauteur d'un bouton ne
 *  dépend d'aucun des deux (min-height fixe), seule sa PRÉSENCE compte pour cette mesure. Détruit
 *  son conteneur avant de rendre : rien ne doit rester dans le document au-delà de cet appel. */
function mesurerHorsEcran(source: string, v: ContexteMinuteurs, largeurPx: number): number {
  const conteneur = document.createElement('div');
  conteneur.className = 'recette-page';
  conteneur.style.cssText =
    `position:absolute; visibility:hidden; pointer-events:none; left:-9999px; top:0; `
    + `width:${largeurPx}px; height:auto; overflow:visible;`;
  document.body.appendChild(conteneur);
  try {
    render(html`${pageAvecMinuteurs(source, v)}`, conteneur);
    // Round 2 (revue) : une `<img>` tout juste posée dans le DOM n'a encore AUCUNE hauteur avant que
    // le réseau ne l'ait chargée (0 px mesurés à la première passe, 140 après chargement, cf. le
    // rapport de revue) — la mesure devenait alors dépendante de l'état du cache navigateur, pas du
    // contenu. Ce n'est pas un cas de bord : la quasi-totalité des pages du catalogue porte une
    // image. On force donc chaque `.recette-img` à son PLAFOND CSS (`max-height`, jamais dépassé,
    // cf. `HAUTEUR_MAX_IMG_PX`) avant de mesurer : une borne CONSERVATRICE — au pire la coupe tombe
    // un peu tôt (une image réelle plus petite que 140 px laisserait un peu de marge), jamais trop
    // tard, et le résultat ne dépend plus jamais du réseau.
    conteneur.querySelectorAll('img').forEach((img) => {
      (img as HTMLElement).style.height = `${HAUTEUR_MAX_IMG_PX}px`;
    });
    return conteneur.offsetHeight;
  } finally {
    render(html``, conteneur);
    document.body.removeChild(conteneur);
  }
}

/** Sous-découpe la page RÉELLEMENT peinte si elle dépasse la place disponible.
 *
 *  M1 (revue tâche 12, round 1) — NE RECOMPOSE JAMAIS DEPUIS DU HTML PEINT. La première version
 *  mesurait `zone.children` (le DOM déjà rendu par `pageAvecMinuteurs`) et recollait leur
 *  `outerHTML` : un tag `#nom:secondes` y avait déjà disparu, remplacé par le `<span
 *  class="recette-minuteur">` peint — recoller CE span produisait un bouton mort (sans
 *  `@pointerdown`, décompte figé) dès qu'une page contenant un tag était sous-découpée, exactement
 *  le cas que cette tâche cible. Et `zone.children` ignore les nœuds texte : un tag posé ENTRE deux
 *  balises (donc porté par un nœud texte de premier niveau) disparaissait purement et simplement de
 *  `pagesRecette` à la prochaine peinture.
 *
 *  Cette version repart TOUJOURS de la SOURCE (`pages[page]`, qui porte encore les tags) :
 *  `decouperEnUnites` la découpe en unités de premier niveau (éléments ET nœuds texte),
 *  `mesurerHorsEcran` peint CHAQUE unité isolément pour connaître sa vraie hauteur (mesure DOM :
 *  jsdom rend 0 partout, ce contrôle n'est donc vérifiable que par `outils/verifier-rendu.mjs`),
 *  `scinderSelonHauteur` (tâche 4) décide où couper, et les GROUPES DE CHAÎNES SOURCE (jamais de
 *  HTML peint) sont recollés. Un tag survit donc à la coupe : la page recomposée est re-peinte par
 *  le chemin normal (`rendreVueRecette` → `pageAvecMinuteurs`) à la prochaine `dessiner()`, qui lui
 *  fabrique un bouton vivant, comme n'importe quelle autre page.
 *
 *  Rend les pages recalculées (à mémoriser par l'appelant) ou `null` si rien ne change : sans ce
 *  `null`, chaque peinture relancerait une peinture, en boucle.
 *
 *  `mesurer` est injectable (par défaut `mesurerHorsEcran`) : jsdom rend 0 partout (aucune vraie
 *  mise en page), donc les tests unitaires de cette fonction ne peuvent porter que sur sa LOGIQUE de
 *  regroupement — en substituant un `mesurer` de test qui rend des hauteurs contrôlées — jamais sur
 *  la mesure réelle, qui ne peut être jugée que par `outils/verifier-rendu.mjs` (cf. son en-tête).
 *
 *  Round 3 (revue) — UNE UNITÉ SEULE QUI DÉBORDE EST SUBDIVISÉE, JAMAIS LAISSÉE TELLE QUELLE.
 *  Mesuré sur les 14 recettes du catalogue sans bloc `.page-recipes` (round 2) : leur description
 *  brute forme alors une seule unité, structurellement incoupable pour ce fichier AVANT ce
 *  correctif — un texte assez long y était écrêté en silence, sans le moindre signal, le pire mode
 *  de défaillance de ce projet. Deux points d'entrée mènent à `subdiviserUnite` : `unites.length < 2`
 *  (toute la page est une seule unité) et un GROUPE d'une seule unité encore trop haute après
 *  `scinderSelonHauteur` (la règle « un élément seul reste seul plutôt qu'une page vide », inchangée
 *  — seul son SORT change désormais). Dans les deux cas, la garantie de terminaison déjà validée par
 *  la revue (le nombre de pages croît strictement à chaque appel réussi) reste vraie : la
 *  subdivision ne réussit qu'en produisant AU MOINS 2 morceaux pour l'unité concernée (sinon elle
 *  échoue et cette unité reste seule, comme avant), donc `morceaux.length` ne peut que croître ou
 *  rester égal à `groupes.length` — jamais descendre en dessous. */
export function reScinder(
  racine: ParentNode, pages: string[], page: number, v: ContexteMinuteurs,
  mesurer: MesureFn = mesurerHorsEcran,
): string[] | null {
  const zone = racine.querySelector('.recette-page') as HTMLElement | null;
  if (!zone) return null;
  if (zone.scrollHeight <= zone.clientHeight) return null;
  const unites = decouperEnUnites(pages[page] ?? '');
  const dispo = zone.clientHeight;
  const largeur = zone.clientWidth;

  if (unites.length < 2) {
    // Toute la page est une seule unité (le cas des 14 recettes sans `.page-recipes`, round 2) :
    // rien à REGROUPER, mais elle peut encore être SUBDIVISÉE en elle-même.
    const sousUnites = subdiviserUnite(unites[0] ?? '', dispo, mesurer, v, largeur);
    if (sousUnites.length < 2) return null;   // insubdivisible (par ex. un seul mot géant) : filet
    return [...pages.slice(0, page), ...sousUnites, ...pages.slice(page + 1)];
  }

  const hauteurs = unites.map((u) => mesurer(u, v, largeur));
  const groupes = scinderSelonHauteur(hauteurs, dispo);
  if (groupes.length < 2) return null;
  const morceaux = groupes.flatMap((g) => {
    // Une unité SEULE plus haute que `dispo` (`scinderSelonHauteur` la laisse alors seule sur son
    // groupe, cf. son commentaire) : on tente de la subdiviser avant de l'accepter telle quelle.
    if (g.length === 1 && hauteurs[g[0]] > dispo) {
      const sous = subdiviserUnite(unites[g[0]], dispo, mesurer, v, largeur);
      if (sous.length >= 2) return sous;
    }
    return [g.map((i) => unites[i]).join('')];
  });
  if (morceaux.length < 2) return null;
  return [...pages.slice(0, page), ...morceaux, ...pages.slice(page + 1)];
}

type MesureFn = (source: string, v: ContexteMinuteurs, largeurPx: number) => number;

/** Extrait la balise ENVELOPPANTE d'une unité (`<p>…</p>`, `<h3>…</h3>`…) et son texte intérieur —
 *  SANS son balisage interne (round 3, limite ASSUMÉE et consignée pour la revue finale : un
 *  `<strong>`/`<em>` imbriqué ne survit pas à une subdivision, exactement le même « round-trip non
 *  exact » déjà noté au round 2). Une unité SANS balise enveloppante simple (un nœud texte brut, ou
 *  une balise qui ne s'ouvre/ferme pas proprement autour de tout son contenu — `<img>` par exemple)
 *  rend `ouvre`/`ferme` vides : la subdivision travaille alors directement sur le texte brut. `null`
 *  quand l'unité n'a NI texte exploitable NI balise simple (ex. `<img>` seule) : rien de sûr à
 *  subdiviser, `subdiviserUnite` l'accepte alors telle quelle. */
function decomposerBalise(unite: string): { ouvre: string; ferme: string; texte: string } | null {
  const brut = unite.trim();
  if (!brut.startsWith('<')) return { ouvre: '', ferme: '', texte: unite };
  const m = /^(<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>)([\s\S]*)<\/\2>\s*$/.exec(brut);
  if (!m) return null;
  const [, ouvre, tag, interieur] = m;
  const doc = new DOMParser().parseFromString(`<body>${interieur}</body>`, 'text/html');
  return { ouvre, ferme: `</${tag}>`, texte: doc.body.textContent ?? '' };
}

/** Les plages `[début, fin)` occupées par chaque occurrence de `MOTIF_TAG` dans `texte`. Round 4
 *  (revue) — AUCUNE coupe (phrase ou mot) ne doit jamais tomber À L'INTÉRIEUR de l'une d'elles :
 *  `MOTIF_TAG` (`#([^#\n]+?):(\d+)`, `src/recette.ts`) autorise TOUT caractère dans le nom d'un tag
 *  sauf `#` et le saut de ligne — espaces ET ponctuation de fin de phrase comprises. Vérifié par le
 *  propriétaire, puis recompté le 2026-08-17 : 62 des 98 VRAIS tags du catalogue
 *  (ceux du scan hors balise, cf. `pageAvecMinuteurs` — et non les 102 correspondances du scan naïf,
 *  qui comptent en plus 4 faux positifs d'attribut) ont une espace dans leur nom
 *  (« Cabillaud face 1 », « Crêpe face 1 »…) — la norme, pas l'exception. Une coupe par mots naïve
 *  romprait un tel tag en plusieurs mots, dont AUCUN ne matcherait plus `MOTIF_TAG` au prochain
 *  rendu (`pageAvecMinuteurs`) : le tag redevient du texte nu, exactement la classe « bouton mort »
 *  que le round 1 avait déjà fermée pour la RECOMPOSITION de pages — rouverte ici par la
 *  SUBDIVISION du round 3, faute d'avoir vérifié le format réel des tags avant d'écrire la coupe. */
function plagesDeTags(texte: string): { debut: number; fin: number }[] {
  return Array.from(texte.matchAll(MOTIF_TAG))
    .map((m) => ({ debut: m.index ?? 0, fin: (m.index ?? 0) + m[0].length }));
}

/** Découpe `texte` à chaque occurrence de `separateur` (un `RegExp` global), sauf celles qui
 *  tomberaient ENTIÈREMENT à l'intérieur d'une plage de tag (`plagesDeTags`) — ces frontières-là sont
 *  ignorées, comme si elles n'existaient pas, laissant le texte de part et d'autre dans le MÊME
 *  segment (donc le tag, lui, intact). Une frontière pile au bord d'un tag (juste avant `#`, juste
 *  après les chiffres) reste autorisée : elle ne mord sur rien. */
function decouperAuxSeparateurs(texte: string, separateur: RegExp): string[] {
  const plages = plagesDeTags(texte);
  const segments: string[] = [];
  let debut = 0;
  for (const m of texte.matchAll(separateur)) {
    const debutSep = m.index ?? 0;
    const finSep = debutSep + m[0].length;
    if (plages.some((p) => debutSep >= p.debut && finSep <= p.fin)) continue;   // couperait un tag
    segments.push(texte.slice(debut, debutSep));
    debut = finSep;
  }
  segments.push(texte.slice(debut));
  return segments.filter((s) => s !== '');
}

/** Frontières de PHRASES : après un `.`, `!` ou `?` suivi d'une espace — la ponctuation reste
 *  attachée à la phrase qui précède (une consigne coupée entre deux phrases reste lisible), l'espace
 *  elle-même est consommée par la coupe et reconstituée au recollage (`grouperParHauteur`, séparateur
 *  `' '`). Jamais à l'intérieur d'un tag (`decouperAuxSeparateurs`) : `MOTIF_TAG` n'interdit `.`/`!`/
 *  `?` nulle part dans un nom, même si aucun des 98 tags réels observés n'en porte aujourd'hui —
 *  cette coupe-ci ne suppose rien, elle vérifie. */
function decouperEnPhrases(texte: string): string[] {
  return decouperAuxSeparateurs(texte, /(?<=[.!?])\s+/g);
}

/** Frontières de MOTS : dernier recours, quand une phrase unique est déjà trop haute à elle seule —
 *  jamais de coupe à l'intérieur d'un mot, et jamais à l'intérieur d'un tag (`decouperAuxSeparateurs`)
 *  — c'est ICI que la casse du round 3 se produisait : un tag à nom espacé, encore entier après la
 *  coupe par phrases (aucune ponctuation de fin de phrase dedans), se faisait rompre par la coupe
 *  par mots, qui ne connaissait pas `MOTIF_TAG`. */
function decouperEnMots(texte: string): string[] {
  return decouperAuxSeparateurs(texte, /\s+/g);
}

/** Regroupe des segments (phrases ou mots) dans `ouvre…ferme`, en mesurant la hauteur CUMULÉE au fil
 *  de l'eau (jamais la hauteur d'un segment isolé — le texte réel s'enchaîne dans le même bloc, sa
 *  hauteur ne se déduit pas d'une somme de hauteurs mesurées séparément, contrairement aux unités de
 *  premier niveau de `reScinder`). Un seul segment qui dépasse déjà `dispo` à lui seul reste seul sur
 *  son groupe (même filet que `scinderSelonHauteur`) : le groupe résultant compte alors 1, signalant
 *  à l'appelant qu'il faut retenter à un grain plus fin (ou abandonner). */
function grouperParHauteur(
  segments: string[], ouvre: string, ferme: string, dispo: number,
  mesurer: MesureFn, v: ContexteMinuteurs, largeur: number,
): string[] {
  if (segments.length === 0) return [`${ouvre}${ferme}`];
  const groupes: string[] = [];
  let courant = '';
  for (const segment of segments) {
    const essai = courant ? `${courant} ${segment}` : segment;
    if (courant !== '' && mesurer(`${ouvre}${essai}${ferme}`, v, largeur) > dispo) {
      groupes.push(`${ouvre}${courant}${ferme}`);
      courant = segment;
    } else {
      courant = essai;
    }
  }
  groupes.push(`${ouvre}${courant}${ferme}`);
  return groupes;
}

/** Subdivise une unité SOURCE trop haute pour tenir seule dans `dispo`, d'abord aux frontières de
 *  phrases, à défaut (une phrase unique interminable) aux frontières de mots — jamais au milieu d'un
 *  mot. Rend `[unite]` (échec, l'appelant l'accepte alors telle quelle, comme avant ce correctif)
 *  quand ni l'un ni l'autre ne produit plus d'un morceau — un seul mot géant, par exemple. Le
 *  balisage enveloppant de l'unité, s'il en avait un, est préservé sur CHAQUE morceau (`<p>` reste
 *  `<p>`, jamais du texte nu) — cf. `decomposerBalise`. */
function subdiviserUnite(
  unite: string, dispo: number, mesurer: MesureFn, v: ContexteMinuteurs, largeur: number,
): string[] {
  const decompose = decomposerBalise(unite);
  if (!decompose) return [unite];
  const { ouvre, ferme, texte } = decompose;
  const parPhrases = grouperParHauteur(decouperEnPhrases(texte), ouvre, ferme, dispo, mesurer, v, largeur);
  if (parPhrases.length >= 2) return parPhrases;
  const parMots = grouperParHauteur(decouperEnMots(texte), ouvre, ferme, dispo, mesurer, v, largeur);
  return parMots.length >= 2 ? parMots : [unite];
}

/** Étend une table `pageSourceIndex` (`demarrage.ts`) pour suivre une sous-découpe : `reScinder`
 *  vient de remplacer `pages[page]` par plusieurs sous-pages (`pages.length` valait `longueurAvant`,
 *  vaut maintenant `longueurApres`) — les nouvelles héritent TOUTES du MÊME index de page SOURCE que
 *  la page dont elles sont issues, jamais un nouvel index. C'est cette table que `memoriserRecette`
 *  (`demarrage.ts`) consulte pour PERSISTER un index qui survit à un redémarrage : au redémarrage,
 *  `pagesRecette` est reconstruite depuis les pages source grossières (`decouperPages`), jamais
 *  depuis une sous-découpe qui dépend d'une mesure DOM absente du stockage — persister l'index FIN
 *  ferait reprendre sur la mauvaise étape dès qu'une coupe a eu lieu avant l'écriture.
 *
 *  Pure, sans DOM : testable directement, contrairement à `reScinder` lui-même. */
export function etendreIndexSource(
  index: number[], page: number, longueurAvant: number, longueurApres: number,
): number[] {
  const ajoutees = longueurApres - longueurAvant + 1;
  return [...index.slice(0, page), ...Array(ajoutees).fill(index[page]), ...index.slice(page + 1)];
}

/** Le « Étape N/T » du bloc RÉDUIT (`rendreRecetteReduite`, `rendu/defaut.ts`), compté en pages
 *  SOURCE — celles que le propriétaire a écrites — et jamais en sous-pages.
 *
 *  REVUE FINALE (2026-08-17) : `demarrage.ts` annonçait `pagesRecette.length`, c'est-à-dire la
 *  version SOUS-DÉCOUPÉE, et affichait donc « Étape 2/4 » sur une recette de 3 étapes — un total qui
 *  change avec la hauteur du texte peint. Le spec (§4) est explicite : « une "étape" est une page de
 *  la recette, jamais un découpage propre à l'app ». `index` (`pageSourceIndex`, `demarrage.ts`) est
 *  la table qui porte la correspondance, et elle a TOUJOURS la même longueur que `pagesRecette`
 *  (posée par identité à l'ouverture, étendue par `etendreIndexSource` ci-dessus, qui rend
 *  exactement `longueurApres` entrées) : le bornage de la page lue se fait donc sur `index` lui-même.
 *
 *  Pure, sans DOM, pour la même raison qu'`etendreIndexSource` : `reScinder` ne peut être exercée
 *  que par `outils/verifier-rendu.mjs` (jsdom ne mesure aucune hauteur), mais le COMPTE, lui, se
 *  vérifie ici. `index` vide (description vide, aucune page) rend « 1/1 », jamais « 0/1 » ni
 *  « 1/0 ». */
export function etapeSource(index: number[], page: number): { etape: number; total: number } {
  const total = Math.max(1, new Set(index).size);
  const lue = Math.max(0, Math.min(page, index.length - 1));
  return { etape: Math.min((index[lue] ?? lue) + 1, total), total };
}
