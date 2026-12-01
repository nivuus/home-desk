/** Checks of the banner pill and of the summary line. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { PARAMS_ANALYSE, RESUME_LONG } from './config.mjs';
import { evaluerPage } from './evaluation.mjs';
import { forcerRedessin } from './page-driving.mjs';

/** Revue tâche 15, constat CRITIQUE, PUIS TÂCHE 5 (roulement de chiffres) — TROIS TEMPÉRATURES
 *  EXTÉRIEURES SUCCESSIVES, AVEC UN REDESSIN ENTRE CHACUNE.
 *
 *  Historiquement, `animerNombres` (`src/mouvement.ts`, supprimée à la tâche 5) écrivait dans le
 *  `<span data-nombre>` du bandeau — et emportait au passage le commentaire-marqueur que `lit`
 *  place à l'intérieur de ce nœud, ce qui faisait lever le rendu SUIVANT et figeait l'écran
 *  jusqu'au prochain changement de gabarit. Le moteur de mouvement (`src/mouvement/moteur.ts`,
 *  rôle `chiffre`) élimine ce risque PAR CONSTRUCTION : il ne touche jamais au texte que `lit`
 *  rend dans `<span data-mvt="chiffre:dehors">`, seulement à des clones posés à côté (le calque de
 *  fantômes). Ce contrôle reste utile pour une raison différente : la RÉCONCILIATION
 *  (`comparer()`/`jouer()`, appelée à chaque peinture) peut, elle, encore lever sur un défaut
 *  futur — c'est ce qu'il continue de traquer, avec trois valeurs distinctes et un redessin entre
 *  chacune pour garantir qu'au moins une mutation de chiffre est réellement jouée.
 *
 *  Le roulement de chiffres est gouverné par le seul garde `estMasquee()` du MOTEUR (page masquée,
 *  `prefers-reduced-motion`) — depuis la tâche 1 du chantier grammaire, il n'existe plus de niveau
 *  par rôle qui pourrait, lui, dégrader ce roulement séparément (le régulateur de cadence a été
 *  retiré, cf. `src/mouvement.ts`) — contrairement à l'ancienne `animerNombres`, qui, elle,
 *  n'était appelée qu'hors de `niveau === 'aucun'`. */
/** Assez pour laisser l'aller-retour websocket de l'injection atteindre `dessiner()`/`peindre()`
 *  et le redessin qui en découle — le roulement lui-même (`ROULEMENT_MS`, 220 ms) n'a plus besoin
 *  d'être attendu : le moteur ne fait jamais dépendre le texte affiché d'une trame d'animation. */
export const ATTENTE_NOMBRE_MS = 400;

/** Ce qui est vérifié à la fin n'est pas la TRAJECTOIRE d'une animation (le moteur n'anime plus le
 *  texte, seulement `transform`/`opacity` sur des calques séparés) mais le fait que le DOM
 *  CONVERGE vers ce que `lit` a rendu — la seule chose qu'un défaut de réconciliation pourrait
 *  encore casser. On attend donc une convergence, jamais un délai fixe : le Chromium sans tête de
 *  cette machine peut rester lent ou interrompu un moment pendant ce contrôle (allers-retours
 *  `page.evaluate`, `analyserRendu` qui parcourt tout le DOM), et une attente trop courte
 *  rendrait ce contrôle intermittent pour une raison sans rapport avec le défaut surveillé. */
const LIMITE_NOMBRE_MS = 6_000;

export async function attendreNombre(page, attendu, limiteMs = LIMITE_NOMBRE_MS) {
  const debut = Date.now();
  let vu = null;
  while (Date.now() - debut < limiteMs) {
    vu = await page.evaluate(() => {
      const el = document.querySelector('.dehors [data-mvt="chiffre:dehors"]');
      return el ? (el.textContent || '').trim() : null;
    });
    if (vu === attendu) return vu;
    await page.waitForTimeout(200);
    // Un redessin de plus, exactement comme l'horloge de 20 s en produit un dans la maison. Sur
    // le code SAIN, la réconciliation le digère sans lever ; sur un code fautif, c'est lui qui
    // lève. Dans les deux cas il interroge la seule chose qui compte : l'écran est-il encore
    // capable de se redessiner ?
    await forcerRedessin(page);
  }
  return vu;
}

/** Revue tâche 15, constat I3 — LA PASTILLE, AVEC SON PROPRE PIRE CAS PLUTÔT QUE LE CALENDRIER DU
 *  JOUR. Le contrôle de troncature sur `.pastille .pv` était décoratif : son texte vient des
 *  calendriers de Maxime, et la vérification passait simplement parce qu'il n'y avait aucun
 *  événement cette nuit-là. On injecte donc le pire résumé RÉELLEMENT relevé (`RESUME_LONG`),
 *  par substitution dans le DOM rendu — même technique, déjà documentée, que
 *  `hauteurAvecPastille` : `pastilleBandeau` (`agenda.ts`) est nourrie par des calendriers et une
 *  prévision météo réels, qu'aucune injection d'entité ne peut piloter.
 *
 *  Ce qui est EXIGÉ ici ne dépend plus du calendrier :
 *   1. la hauteur du bandeau ne bouge pas — l'invariance de la tâche 8, sous le pire texte ;
 *   2. aucune troncature DURE n'apparaît (le clamp de la pastille est une borne nommée, cf.
 *      `CLAMPS_VOULUS` ; si un autre élément se met à couper du texte, il reste fautif).
 *  Ce qui est RAPPORTÉ sans être exigé : le fait que la pastille soit effectivement bornée à deux
 *  lignes sur ce texte — l'exemption reste visible à chaque exécution, jamais silencieuse. */
export async function verifierPastilleLongue(page) {
  const mesure = await page.evaluate((texte) => {
    const pv = document.querySelector('.pastille .pv');
    const cap = document.querySelector('.cap');
    if (!pv || !cap) return null;
    // Même correctif que `hauteurAvecPastille` ci-dessus (revue tâche 16, constat parqué (a), puis
    // tâche 5 bis) : tous les nœuds texte descendants de `.pv` (pas seulement ses enfants directs
    // — depuis le commit 5b15870, une prévision météo met `28°` dans un `<span class="val">` et
    // la queue de phrase dans un nœud frère, cf. le commentaire détaillé dans `hauteurAvecPastille`)
    // sont mutés en `.data`, jamais remplacés via `pv.textContent`, pour ne pas éjecter les
    // marqueurs de `lit`. `avant` porte maintenant un TABLEAU (un par nœud), plus une seule
    // chaîne, pour que la restauration plus bas puisse rendre exactement ce qu'elle a trouvé.
    const marcheur = document.createTreeWalker(pv, NodeFilter.SHOW_TEXT);
    const noeuds = [];
    let n;
    while ((n = marcheur.nextNode())) noeuds.push(n);
    if (noeuds.length === 0) return null;

    // Hors du span accent, comme `hauteurAvecPastille` : le pire cas doit s'afficher en couleur
    // de texte normale, pas en couleur accent.
    const cible = noeuds.find((nd) => !nd.parentElement?.closest('.val')) ?? noeuds[0];

    const avant = noeuds.map((nd) => nd.data);
    const hauteurCourte = Math.round(cap.getBoundingClientRect().height);
    noeuds.forEach((nd) => { nd.data = ''; });   // vide tout : `28°` ne doit pas coller au pire cas
    cible.data = texte;
    return { avant, hauteurCourte, hauteurLongue: Math.round(cap.getBoundingClientRect().height) };
  }, RESUME_LONG);

  if (mesure === null) {
    // `pastilleBandeau` rend `null` quand ni anniversaire, ni rendez-vous proche, ni prévision du
    // lendemain — c'est-à-dire quand `weather.maison` est indisponible, un état NORMAL sur cette
    // installation (cf. `rendu/bandeau.ts`). En faire une faute recréerait très exactement le
    // rouge aléatoire que ce constat existe pour supprimer. On le dit, on ne le sanctionne pas.
    console.log('  · pastille, pire résumé injecté — aucune pastille à l\'écran '
      + '(weather.maison indisponible et aucun événement) : contrôle non exercé cette fois-ci.');
    return 0;
  }

  const r = await evaluerPage(page, PARAMS_ANALYSE);
  // Le texte substitué est rendu à la place de celui de `lit` : on le remet avant de rendre la
  // main, comme `hauteurAvecPastille`. Le prochain `dessiner()` le réécrirait de toute façon.
  // Même correctif (a) : mutation des nœuds texte, jamais `pv.textContent`. `mesure.avant` est
  // désormais un tableau (un par nœud texte descendant, cf. plus haut) — on le réapplique dans le
  // même ordre de parcours que celui qui l'a produit (même `TreeWalker`, même DOM entre les deux
  // appels : rien n'a redessiné `.pastille` entre-temps).
  await page.evaluate((valeurs) => {
    const pv = document.querySelector('.pastille .pv');
    if (!pv) return;
    const marcheur = document.createTreeWalker(pv, NodeFilter.SHOW_TEXT);
    const noeuds = [];
    let n;
    while ((n = marcheur.nextNode())) noeuds.push(n);
    noeuds.forEach((nd, i) => { nd.data = valeurs[i] ?? nd.data; });
  }, mesure.avant);

  const bornee = (r.clampes ?? []).some((c) => String(c.element).includes('pv'));
  const problemes = [];
  if (mesure.hauteurLongue > mesure.hauteurCourte) {
    problemes.push(`le bandeau regonfle de ${mesure.hauteurCourte} px à ${mesure.hauteurLongue} px `
      + '— l\'invariance de hauteur de la tâche 8 tombe sur un résumé de calendrier ordinaire');
  }
  if (r.tronques.length) {
    problemes.push(`troncature DURE ailleurs : ${r.tronques.map((t) => `« ${t.texte} »`).join(', ')}`);
  }
  const ok = problemes.length === 0;
  console.log(`  ${ok ? '✓' : '✗'} pastille, pire résumé RÉEL injecté (${RESUME_LONG.length} car., `
    + `« ${RESUME_LONG} ») — bandeau ${mesure.hauteurCourte} px → ${mesure.hauteurLongue} px, `
    + `${bornee ? 'borné à 2 lignes (voulu, ellipse visible à l\'écran)' : 'tient sans être borné'}`
    + `${ok ? '' : ` — ${problemes.join(' ; ')}`}`);
  return ok ? 0 : 1;
}

/** Ronde de correction 1 (coordinateur, tâche 14) : preuve, dans un vrai navigateur, que le
 *  rendez-vous affiché EN GRAND dans le bloc central du mode `agenda` (bureau) n'apparaît PAS
 *  une seconde fois dans la pastille du bandeau. `masquerRdv` (`pastilleBandeau`, `agenda.ts`,
 *  câblé par `demarrage.ts` sur `piece.blocDefaut === 'agenda'`) doit avoir fait céder la
 *  pastille sur cette seule donnée — jamais l'anniversaire du jour, que ce contrôle ne touche pas
 *  (`rendreProchainRdv` ne le montre jamais, rien à dédoublonner de ce côté, cf. son docstring).
 *
 *  Ce défaut a été trouvé DANS CETTE MÊME TÂCHE : le premier jet plaçait `evenementsInjecte`
 *  (mode `agenda`, `MODES`) à l'intérieur de la fenêtre de 3 h de la pastille (`FENETRE_MS`) sans
 *  qu'aucune assertion ne regarde `.pastille` — la fonctionnalité était donc « prouvée » exactement
 *  dans l'état qui contient le défaut. Ce contrôle ferme cet angle mort : le résumé injecté est
 *  cherché littéralement dans `.pastille .pv`, pas seulement dans le budget de hauteur. */
/** Tâche 17 — LE MÊME ANGLE MORT, DE L'AUTRE CÔTÉ DE L'ÉCRAN. `verifierPastilleSansRdv`
 *  ci-dessous existe parce qu'un budget de hauteur vert ne dit rien d'une donnée écrite deux fois.
 *  Le bloc « Entretien » pose exactement le même risque, et sur un voisin plus proche encore : la
 *  ligne de synthèse, à trois pixels sous lui, annonce « 3 tâches d'entretien » tant que
 *  `masquerEntretien` (`rendu/corps.ts`) n'est pas posé. Un `masquerEntretien` câblé à l'envers
 *  (ou plus posé du tout) ne changerait NI la hauteur, NI le contraste, NI aucune cible tactile :
 *  ce contrôle est le seul qui puisse le voir.
 *
 *  Vérifie TROIS choses, jamais deux : sa propre prémisse (ci-dessous), le bloc EST bien celui de
 *  l'entretien (sinon on validerait le masquage sur un écran qui n'affiche pas ce bloc — le cas où
 *  il est fautif), et l'écart correspondant a bien disparu de `.synthese`.
 *
 *  Ronde de correction (relecture, défaut D3) : CE CONTRÔLE ÉTAIT TAUTOLOGIQUE. Les deux seuls
 *  modes qui l'appellent laissaient `todo.maintenance` à `'0'` (`NEUTRE`) ; l'entrée de synthèse
 *  déclarant `operateur: '>' valeur: 0` (`ecran.ts`), l'écart ne pouvait STRUCTURELLEMENT pas
 *  apparaître, et l'assertion « la synthèse ne parle pas d'entretien » ressortait verte que
 *  `masquerEntretien` marche, soit retiré, ou soit câblé à l'envers — précisément l'angle mort que
 *  la docstring ci-dessus revendiquait d'être seule à voir. Corrigé en injectant `'3'` dans les
 *  deux modes ; et pour qu'un futur nettoyage de `MODES` ne puisse pas rendre ce contrôle
 *  tautologique À NOUVEAU en silence, sa prémisse est désormais VÉRIFIÉE ICI, à partir du mode
 *  lui-même : sans compteur d'entretien strictement positif à l'écran, il n'y a rien à masquer,
 *  donc rien à prouver — et c'est une faute, pas un succès. */
export async function verifierSyntheseSansEntretien(page, mode) {
  const injecte = (mode.etats ?? []).find(([id]) => id === 'todo.maintenance');
  if (!(Number(injecte?.[1] ?? 0) > 0)) {
    return { ok: false, detail: 'contrôle sans objet : `todo.maintenance` n\'est pas injecté > 0 par '
      + `le mode « ${mode.nom} », l'écart de synthèse ne peut pas apparaître et le masquage ne prouve rien` };
  }
  const vu = await page.evaluate(() => ({
    titre: document.querySelector('.mode-bloc .t')?.textContent?.trim() ?? null,
    ecart: document.querySelector('.synthese .ecart')?.textContent ?? '',
  }));
  if (!vu.titre?.startsWith('Entretien')) {
    return { ok: false, detail: `le bloc central n'est pas celui de l'entretien (« ${vu.titre} »)` };
  }
  const ok = !vu.ecart.includes('entretien');
  return {
    ok,
    detail: ok ? '' : `la synthèse répète les tâches déjà détaillées par le bloc central (« ${vu.ecart} »)`,
  };
}

export async function verifierPastilleSansRdv(page, resume) {
  if (!resume) return { ok: true, detail: '' };
  const pv = await page.evaluate(() => document.querySelector('.pastille .pv')?.textContent ?? null);
  const ok = pv === null || !pv.includes(resume);
  return {
    ok,
    detail: ok ? '' : `la pastille répète le rendez-vous déjà affiché dans le bloc central (« ${pv} »)`,
  };
}
