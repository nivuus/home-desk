/** Settling a page, the motion-mark guard, and judging and printing one measured view. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { CONTRASTE_MIN } from './config.mjs';
import { analyserRendu } from './analysis.mjs';

/** Tâche 15 — NE JAMAIS MESURER UNE COULEUR PENDANT QU'ELLE BOUGE.
 *
 *  `.ambiance` et `.commande` (`base.css`) animent leur FOND sur 300 ms (`transition: background
 *  .3s`) alors que leur `color`, elle, n'a aucune transition et saute instantanément. À chaque
 *  bascule de palette (`.sombre` posée ou retirée : passage jour/soir, mode cinéma qui force la
 *  palette sombre, arrivée tardive de `sun.sun` dans `get_states`), il existe donc une fenêtre
 *  RÉELLE d'environ 200 ms où du texte blanc est peint sur un fond encore clair. Mesuré sur la
 *  page du salon, avec l'algorithme exact d'`analyserRendu` : 1,64:1 à +88 ms, 2,56:1 à +127 ms,
 *  4,24:1 à +166 ms, puis 6,60:1 à +203 ms, transition terminée.
 *
 *  CETTE FENÊTRE EXISTE VRAIMENT — on choisit de ne pas la mesurer, on ne prétend pas qu'elle
 *  n'existe pas. Pendant ~150 ms, les libellés d'ambiance (« Clair », « Cinéma », « Minuteur »)
 *  sont réellement illisibles sur la tablette. C'est un défaut visuel connu, antérieur à ce
 *  chantier, noté comme dette dans `rapports/tache-15-intermittence-rapport.md` : le corriger
 *  demande d'ajouter `color` à la transition de `base.css`, ce qui n'est pas du ressort d'un
 *  vérificateur. Ce qui EST de son ressort : ne pas transformer cette dette en verdict aléatoire.
 *  Avant ce garde, les fautes tombaient au hasard de l'instant où la bascule arrivait par rapport
 *  aux attentes fixes (450 ms après un mode, 3500 ms après un chargement) — des attentes qui
 *  parient sur la charge de Home Assistant (arrivée de `get_states` mesurée entre 1,2 s et 1,8 s,
 *  sans borne garantie). On attend donc l'ÉVÉNEMENT (la fin des animations) plutôt qu'un délai.
 *
 *  Rend `false` sur dépassement, jamais une exception : l'appelant le SIGNALE (une animation qui
 *  ne se termine pas en 1,5 s est une information, pas un détail à avaler).
 *
 *  M9 (revue finale) — LES MOTIFS ONT CHANGÉ, PAS LA VALEUR. Cette limite se justifiait par les
 *  `@keyframes glisser-entree-*` (0,22 s) et `bloc-entre` (0,32 s), toutes deux SUPPRIMÉES par la
 *  branche `moteur-mouvement` : le mouvement est passé en Web Animations API, ses durées vivent
 *  dans `src/mouvement/grammaire.ts`. La plus longue y est désormais le fondu de palette (0,6 s),
 *  suivi du croisement d'affiche (0,32 s, plafonné à 0,8 s d'attente de décodage) — le balayage
 *  (0,38 s) cité ici a été retiré tâche 3 du chantier grammaire (2026-08-22), sans que rien ne
 *  raccourcisse cette limite : elle restait déjà large avant lui. 1,5 s reste donc large pour
 *  tout. */
const LIMITE_ANIMATIONS_MS = 1_500;

export async function attendreAnimationsFinies(page, limiteMs = LIMITE_ANIMATIONS_MS) {
  try {
    await page.waitForFunction(
      // Tâche 7 (fondu de palette) : `getAnimations()` ne suffit pas seul. Vérifié en pratique
      // (diagnostic ponctuel, retiré) — une transition CSS déclenchée par `.fondu-palette` peut
      // encore jouer alors que la classe qui l'a déclenchée a DÉJÀ été retirée par son minuteur
      // (une transition, une fois démarrée, continue jusqu'à son terme même si la déclaration qui
      // l'a lancée disparaît en cours de route) — et inversement, `.fondu-palette` peut encore
      // être présente sur `<html>` alors que `getAnimations()` ne rapporte plus rien de "running"
      // pour autant (fenêtre entre la fin logique de la transition et le retrait de la classe par
      // le minuteur réel à 600 ms). Dans les deux cas, une mesure de contraste prise pendant cette
      // fenêtre peut tomber sur une couleur intermédiaire — l'ENTORSE que `basculerPalette`
      // (`moteur.ts`) introduit délibérément, mais qu'aucun contrôle de rendu ne doit jamais
      // capturer en plein vol. On attend donc EXPLICITEMENT l'absence de la classe, en plus de
      // l'absence d'animation en cours — le même choix que le brief de la tâche demande de
      // vérifier (« le minuteur », pas les couleurs) plutôt que d'affaiblir le contrôle lui-même.
      () => document.getAnimations().every((a) => a.playState !== 'running')
        && !document.documentElement.classList.contains('fondu-palette'),
      null, { timeout: limiteMs });
    return true;
  } catch {
    return false;
  }
}

// --- Tâche 8 (garde-fou du chantier grammaire du mouvement, 2026-08-22) --------------------
//
// La tâche 7 a posé 24 marques `data-mvt` dans huit fichiers de rendu. Rien n'empêchait jusqu'ici
// un futur bloc de repartir SANS marque — et le trou se serait refermé en silence : un élément non
// marqué ne produit ni erreur ni verdict, seulement une apparition ou une disparition sèche que
// personne ne surveille. Ce contrôle compare deux relevés du DOM et signale tout élément qui entre
// ou sort sans porter, lui ou un de ses ancêtres, `data-mvt`.

/** Éléments volontairement hors du relevé — liste COURTE et NOMMÉE, jamais élargie pour faire
 *  taire une faute réelle (la bonne réponse à un élément signalé est de lui poser sa marque) :
 *   - `#mvt-fantomes`/`#mvt-fond` : les CALQUES DE CLONES du moteur de mouvement lui-même
 *     (`mouvement/moteur.ts`). Leurs enfants sont des doublons temporaires d'éléments déjà marqués
 *     ailleurs dans `#app` — les compter créerait un doublon de faute, jamais un vrai trou.
 *   - `video`, `img` : aucun de ces deux tags n'est un rôle de la grammaire `data-mvt`
 *     (vue/bloc/tuile/ligne/chiffre/detail, cf. `src/mouvement/marques.ts`) — ce sont des éléments
 *     MÉDIA terminaux, jamais un nœud que `lit` réconcilie lui-même. L'exclusion porte sur le
 *     conteneur ENTIER (le tag lui-même, donc toute sa descendance avec : `el.matches(s)` coupe la
 *     récursion avant même le test sur les classes) — pas seulement sur un contenu interne
 *     hypothétique. Aucun `<video>`/`<img>` à classe n'existe aujourd'hui dans ce projet (les seuls
 *     vivaient dans les scènes codées en dur, retirées le 2026-09-28) : cette entrée reste une
 *     garde défensive pour un futur média, pas la couverture d'un cas réel actuel. */
const EXCLUS_MOUVEMENT = ['#mvt-fantomes', '#mvt-fond', 'video', 'img'];

/** Relève, sous `#app`, la liste des éléments porteurs de classes — chacun avec sa SIGNATURE (le
 *  chemin d'indices depuis `#app` plus ses classes triées, REPRIS séparément dans `chemin` pour
 *  les comparaisons d'ancêtre de `comparerSignatures`), et `marque` (l'élément porte-t-il LUI-MÊME
 *  `data-mvt`, sans remonter aux ancêtres — cf. I1 ci-dessous, où remonter était précisément le
 *  défaut). Deux nœuds distincts au même endroit avec les mêmes classes sont, pour ce contrôle, LE
 *  MÊME élément — c'est le comportement voulu, puisque `lit` réutilise ses nœuds en place plutôt
 *  que d'en recréer un à chaque redessin. */
export async function releverSignatures(page) {
  return page.evaluate((exclus) => {
    const app = document.getElementById('app');
    if (app === null) return [];
    const out = [];
    const marche = (el, chemin) => {
      if (exclus.some((s) => el.matches(s))) return;
      if (el.classList.length > 0) {
        out.push({
          sig: `${chemin}|${[...el.classList].sort().join('.')}`,
          chemin,
          marque: el.hasAttribute('data-mvt'),
          classes: [...el.classList].join('.'),
        });
      }
      [...el.children].forEach((e, i) => marche(e, `${chemin}/${i}`));
    };
    [...app.children].forEach((e, i) => marche(e, `${i}`));
    return out;
  }, EXCLUS_MOUVEMENT);
}

/** Fonction PURE (aucun effet de bord, aucun accès page) : c'est elle que l'auto-test exerce
 *  directement, pour prouver la détection sans le bruit du formatage de rapport.
 *
 *  I1 (revue finale) — RÉÉCRITE. L'ancienne version confiait `couvert` à `el.closest('[data-mvt]')`
 *  dans `releverSignatures`, qui S'INCLUT et remonte TOUS les ancêtres — or chaque racine de vue
 *  porte une marque (`vue:accueil`, `vue:nuit`…), donc TOUT descendant d'une vue était « couvert »
 *  inconditionnellement, marque immobile ou pas. Seul le bandeau (sans racine marquée au-dessus de
 *  lui) était réellement surveillé ; l'auto-test passait quand même parce que sa fixture posait
 *  l'élément fautif en enfant DIRECT de `#app`, une forme que l'application ne produit jamais.
 *
 *  Alignée maintenant sur la vraie règle d'imbrication de `sousUnAncetre` (`src/mouvement/diff.ts`) :
 *  un élément qui apparaît ou disparaît est innocent SEULEMENT si un ANCÊTRE STRICT figure LUI
 *  AUSSI parmi les éléments qui apparaissent ou disparaissent DANS LA MÊME DIFFÉRENCE et porte sa
 *  propre marque — jamais parce qu'un ancêtre quelconque, immobile, porte une marque quelque part
 *  au-dessus. C'est cet ancêtre-là, en train de bouger LUI-MÊME, dont le verdict (entrée/sortie)
 *  anime tout son sous-arbre d'un coup ; un ancêtre marqué mais stable dans cette différence ne
 *  produit aucun verdict et ne couvre donc rien. `entrantes`/`sortantes` sont calculées à part
 *  (jamais mélangées) : leurs `chemin` viennent de DEUX documents différents à deux instants
 *  différents, un chemin positionnel ne veut rien dire d'un relevé à l'autre. */
export function comparerSignatures(avant, apres) {
  const cle = (x) => x.sig;
  const setA = new Set(avant.map(cle));
  const setB = new Set(apres.map(cle));
  const sortantes = avant.filter((x) => !setB.has(cle(x)));
  const entrantes = apres.filter((x) => !setA.has(cle(x)));
  const estAncetreStrict = (a, b) => a.chemin !== b.chemin && b.chemin.startsWith(`${a.chemin}/`);
  const couvert = (x, ensemble) =>
    x.marque || ensemble.some((a) => a.marque && estAncetreStrict(a, x));
  return [...sortantes.filter((x) => !couvert(x, sortantes)),
          ...entrantes.filter((x) => !couvert(x, entrantes))].map((x) => x.classes);
}

/** Le contrôle INTÉGRÉ AU RAPPORT (formatage + impression), au-dessus de la fonction pure
 *  ci-dessus. `page` sert uniquement à nommer la page en faute dans le message — pratique quand la
 *  boucle des modes navigue entre salon/cuisine/bureau. */
async function verifierMarquesMouvement(page, etatA, etatB) {
  const fautifs = comparerSignatures(etatA, etatB);
  if (fautifs.length > 0) {
    let chemin = 'page inconnue';
    try { chemin = new URL(page.url()).pathname; } catch { /* page fermée entre-temps : on garde le repli */ }
    console.error(`  ✗ MOUVEMENT (${chemin}) — ${fautifs.length} élément(s) apparaissent ou `
      + `disparaissent sans marque : ${fautifs.join(', ')}`);
    console.error('    Poser data-mvt="<rôle>:<clé>" dans le gabarit correspondant '
      + '(rôles : vue, bloc, tuile, ligne, chiffre, detail).');
  }
  return fautifs;
}

// Compteur GLOBAL, séparé de tout `fautes` local à un contrôle : c'est lui, et lui seul, qui décide
// du code de sortie propre à CE garde-fou (cf. `main()`). Le dernier relevé de signatures est gardé
// PAR PAGE (clé faible : une page fermée libère son entrée) ET PAR CHEMIN — `poserMode` navigue
// réellement d'une pièce à l'autre (`allerSurPage`, `page.goto`) pour la moitié des modes ; un tel
// rechargement remplace le document ENTIER, où tout élément est « nouveau » sans qu'aucun `data-mvt`
// ne soit en cause — ce n'est pas une réconciliation `lit`, c'est un tout autre document. On ne
// compare donc JAMAIS deux relevés pris de part et d'autre d'un `page.goto` : le premier relevé
// après une navigation ne fait que poser la référence, rien n'est signalé avant le second.
export let totalFautifsMouvement = 0;
const dernieresSignaturesMouvement = new WeakMap();

// `analyserRendu` est sérialisée telle quelle par Playwright (fonction transmise à
// `page.evaluate`) : aucune fermeture sur ce module Node, tout lui arrive par `params`.
// Tâche 15 : l'attente des animations est posée ICI, dans le seul point de passage de toutes les
// mesures de rendu, plutôt que recopiée sur chacun de ses cinq appelants — un appelant qui
// l'oublierait rouvrirait exactement la fenêtre que ce garde ferme.
// Tâche 8 : le garde-fou de marques de mouvement est branché ICI, au même point de passage unique,
// pour la même raison — tout scénario qui appelle `evaluerPage` deux fois de suite sur la MÊME page
// hérite automatiquement de la surveillance, présent et futur, sans avoir à y penser à chaque appel.
//
// LIMITE DE COUVERTURE ASSUMÉE, conséquence directe de ce branchement unique : un scénario qui
// n'appelle `evaluerPage` qu'UNE SEULE FOIS par page — c'est le cas de la boucle `VUES` plus bas
// (`verifierPagesReelles`, une page NEUVE par vue, un seul appel en fin de vue) — n'a structurellement
// rien à comparer au premier appel (aucun `precedent` dans la `WeakMap`). Toute transition interne à
// CETTE vue survenue AVANT cet unique appel (ouvrir le panneau ingrédients, réduire la recette,
// cf. les `page.click(...)` de la boucle `VUES`) n'est donc jamais diffée par ce garde-fou : un
// bloc mal marqué qui n'apparaîtrait QUE dans ce genre de transition resterait un angle mort. Ce
// n'est pas un oubli, c'est le prix du point de passage unique (aucun appel dédié à ajouter à
// chaque scénario) — mais si un lecteur futur se demande pourquoi un bloc mal marqué n'a pas été
// détecté ici, la réponse est celle-ci, pas un bug de `releverSignatures`/`comparerSignatures`.
export async function evaluerPage(page, params) {
  const posee = await attendreAnimationsFinies(page);
  const r = await page.evaluate(analyserRendu, params);
  let chemin = null;
  try { chemin = new URL(page.url()).pathname; } catch { /* page fermée entre-temps */ }
  const signatures = await releverSignatures(page);
  const precedent = dernieresSignaturesMouvement.get(page);
  if (precedent && precedent.chemin === chemin) {
    // Le retour n'est PAS lu par les appelants : la détection passe par la console
    // (`verifierMarquesMouvement`), le comptage par `totalFautifsMouvement` — jamais par une
    // propriété du résultat d'`evaluerPage`, qu'aucun des cinq appelants n'inspecte pour ça.
    const fautifsMouvement = await verifierMarquesMouvement(page, precedent.signatures, signatures);
    totalFautifsMouvement += fautifsMouvement.length;
  }
  dernieresSignaturesMouvement.set(page, { chemin, signatures });
  return { ...r, animationsEnCours: !posee };
}

// --- Tâche 13 : les images par seconde ----------------------------------------------------

/** Compte les images RÉELLEMENT peintes pendant une transition, côté navigateur. Le système de
 *  mouvement (`src/mouvement.ts`) a été construit contre l'avis du spec initial, avec obligation
 *  de mesurer plutôt que de supposer : cette fonction est ce qui remplace la supposition.
 *
 *  Ce qu'elle mesure honnêtement : la cadence du Chromium de LA MACHINE QUI VÉRIFIE, pas celle
 *  d'une Fire 7. C'est un plafond, jamais une garantie de terrain — ce qui reste utile : une
 *  transition qui saccade déjà ici saccadera à coup sûr là-bas. Depuis la tâche 1 du chantier
 *  grammaire, il n'existe plus de mesure de terrain sur les tablettes elles-mêmes : le régulateur
 *  qui dégradait le niveau tout seul sous 30 im/s a été retiré (cf. `src/mouvement.ts`) — cette
 *  fonction-ci, ponctuelle et hors production, est désormais la SEULE mesure de cadence du
 *  projet. */
export async function mesurerImagesParSeconde(page, declencher, dureeMs = 600) {
  await page.evaluate(() => {
    window.__mvt = { images: 0, debut: performance.now(), actif: true };
    const compter = () => {
      if (!window.__mvt.actif) return;
      window.__mvt.images += 1;
      requestAnimationFrame(compter);
    };
    requestAnimationFrame(compter);
  });
  await declencher();
  await page.waitForTimeout(dureeMs);
  return page.evaluate(() => {
    window.__mvt.actif = false;
    const ecoule = performance.now() - window.__mvt.debut;
    return { fps: (window.__mvt.images / ecoule) * 1000, images: window.__mvt.images, ecoule };
  });
}

export function jugerResultat(r) {
  if (r.erreur) return { ok: false, raison: r.erreur };
  const problemes = [];
  // En premier, avant la géométrie : un écran d'erreur/session bien formé (sans débordement, aux
  // bons contrastes) resterait sinon jugé conforme pour la mauvaise raison — cf. commentaire de
  // `ecranIndisponible` dans `analyserRendu`.
  if (r.ecranIndisponible) {
    problemes.push('écran de repli affiché à la place du contenu attendu (« Connexion impossible » ou « Session »)');
  }
  if (r.debords.length) problemes.push(`déborde : ${r.debords.join(', ')}`);
  // Judged per target against its own floor, never `minCible` against one uniform floor: a 44 px
  // slide bar is correct, a 44 px disc is not. One group per floor, smallest faulty height first.
  if (r.ciblesFautives.length) {
    const parPlancher = new Map();
    for (const c of r.ciblesFautives) parPlancher.set(c.plancher, [...(parPlancher.get(c.plancher) ?? []), c]);
    problemes.push('cible trop petite (' + [...parPlancher].map(([plancher, cs]) =>
      `${Math.min(...cs.map((c) => c.h))} px < ${plancher} px : ${cs.map((c) => c.classe).join(', ')}`).join(' ; ') + ')');
  }
  // Revue tâche 15 (I2) : le défaut historique agissait en LARGEUR (`flex-shrink` sur l'axe
  // principal), et rien ne la mesurait. Message distinct de « trop petite » : les deux ne se
  // corrigent pas au même endroit du CSS.
  if (r.largeursFautives && r.largeursFautives.length) {
    problemes.push('cible trop étroite ('
      + r.largeursFautives.map((c) => `${c.classe} ${c.l}×${c.h} px, largeur déclarée ${c.plancher} px`).join(' ; ')
      + ')');
  }
  if (r.contrastesFautifs.length) {
    // Tâche 15 : le seul cas où un contraste fautif peut ne PAS être un défaut de couleur est
    // celui d'une mesure prise pendant une transition de fond encore en cours (cf.
    // `attendreAnimationsFinies`). Le garde le rend très improbable, mais quand il a lui-même
    // renoncé (dépassement de sa limite), le lecteur doit le savoir AVANT de partir corriger une
    // couleur qui n'a rien fait de mal.
    problemes.push(`contraste insuffisant (pire ${r.pireContraste.ratio}:1 sur « ${r.pireContraste.texte} », ${r.contrastesFautifs.length} paire(s) < ${CONTRASTE_MIN}:1)`
      + (r.animationsEnCours ? ' — ⚠ MESURÉ PENDANT UNE ANIMATION ENCORE EN COURS : à confirmer avant de conclure à un défaut de couleur' : ''));
  }
  if (r.tronques.length) {
    // `ecrete` (tâche 12, round 1, point 4) : présent seulement sur le contrôle générique
    // `overflow: hidden` — précise combien de pixels sont masqués, l'information qui aurait
    // manqué pour diagnostiquer directement les deux fautes CSS trouvées à la première mesure.
    problemes.push(`texte tronqué (${r.tronques.map((t) => `« ${t.texte} »${t.ecrete ? ` [${t.ecrete}]` : ''}`).join(', ')})`);
  }
  return { ok: problemes.length === 0, raison: problemes.join(' ; ') };
}

export function ligne(nomVue, r, jugement) {
  const marque = jugement.ok ? '✓' : '✗';
  const base = r.erreur
    ? `erreur — ${r.erreur}`
    : `marge ${r.marge} px (droite ${r.margeDroite} px), ${r.cibles} cible(s), plus petite ${r.minCible ?? 'aucune'} px${r.minCible === null ? '' : ` (plancher ${r.plancherMinCible} px)`}, pire contraste ${r.pireContraste ? r.pireContraste.ratio + ':1' : 'n/a'}`;
  // Ronde de correction 1 : les troncatures VOULUES sont imprimées ici aussi, pas seulement dans
  // la boucle des modes. Sans cette ligne, les douze vues de pages réelles (trois pièces × quatre
  // vues) étaient totalement muettes sur un texte clampé et coupé : ni fautif, ni rapporté. Une
  // exemption doit rester visible, sinon elle devient un angle mort silencieux.
  const bornes = r.clampes && r.clampes.length
    ? `, borné à 2 lignes (voulu) : ${r.clampes.map((c) => `« ${c.texte} »`).join(', ')}`
    : '';
  // Tâche 15 : imprimé même quand tout est vert — une animation qui tourne encore après
  // `LIMITE_ANIMATIONS_MS` rend TOUTES les couleurs de cette mesure suspectes, pas seulement
  // celles qui rougissent.
  const bouge = r.animationsEnCours ? ', ⚠ une animation tournait encore à la mesure' : '';
  const detail = jugement.ok ? '' : ` — ${jugement.raison}`;
  return `  ${marque} ${nomVue} — ${base}${bornes}${bouge}${detail}`;
}
