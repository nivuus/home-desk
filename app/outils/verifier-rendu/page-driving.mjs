/** Driving a live page: injecting states, setting a mode, reading the banner. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { JOUR_COURT } from './config.mjs';
import { recetteEssaiReduite } from './test-data.mjs';
import { NEUTRE, pageDuMode } from './modes.mjs';
import { estSurPage, urlPiece } from './session.mjs';

// --- Tâche 13 : budget par mode, contraste peint, images par seconde ----------------------

// M9 (revue finale) : le motif d'origine était « le morphing (`bloc-entre`, .32s) doit s'être posé
// avant la mesure ». Cette `@keyframes` a disparu avec la branche `moteur-mouvement` — l'entrée
// d'un bloc est désormais jouée en Web Animations API (`ENTREE_MS`, 320 ms, plus jusqu'à 120 ms de
// cascade). La valeur reste donc juste, sa justification devait être réécrite.
export const ATTENTE_MODE_MS = 450;   // 320 ms d'entrée + la cascade, arrondis à la trame supérieure

export async function injecter(page, etats) {
  for (const [id, valeur, attributs = {}, ilYaMs = 0] of etats) {
    await page.evaluate(([i, v, a, age]) => window.__injecter(i, v, a, age),
      [id, valeur, attributs, ilYaMs]);
  }
}

export const neutraliser = (page) => injecter(page, NEUTRE);

/** Redessine sans rien changer d'observable : une entité que ni `ecran.ts` ni aucune règle ne
 *  consulte. `Etat.appliquer` notifie ses abonnés, donc `dessiner()` repasse — c'est tout ce
 *  qu'on veut quand seule l'horloge a bougé. */
export const forcerRedessin = (page) =>
  page.evaluate(() => window.__injecter('sensor.verificateur_de_rendu', 'ok', {}));

/** Attend que l'écran soit RÉELLEMENT vivant — ni bandeau « Hors ligne », ni voile `.muet`.
 *
 *  Ronde de correction 1, défaut trouvé à l'exécution et non supposé : changer l'heure figée
 *  (`clock.setFixedTime`) pour rendre une autre date fait bondir `Date.now()` de plusieurs mois.
 *  `Connexion` calcule son silence en `Date.now() - lastMessageAt` : le bond franchit d'un coup
 *  `SEUIL_MUET_MS` (30 s), `horsLigne` passe à vrai et `dessiner()` remplace ALORS le bloc central
 *  de TOUS les modes par `rendreHorsLigne()` — il prime sur tout, c'est sa raison d'être. La
 *  surveillance ne se rétracte qu'au tic suivant de son intervalle de 5 s : entre les deux, la
 *  boucle des modes mesure un écran de panne en croyant mesurer six modes.
 *
 *  C'est une course, pas une erreur systématique — le premier jet l'avait gagnée, celui-ci l'a
 *  perdue, et les six modes sont ressortis « non atteint ». Le `marqueur` a fait son travail (une
 *  faute, jamais un chiffre faux), mais un vérificateur ne doit pas créer lui-même la condition
 *  qu'il dénonce. On attend donc explicitement que l'écran soit revenu, plutôt que d'espérer que
 *  les temporisations suffisent.
 *
 *  À noter : le bandeau (`.cap`, `.date`) est rendu dans les deux cas — les mesures de date de
 *  `pireDateRendue`/`lireBandeau` restent donc valides même pendant cette fenêtre. */
export async function attendreEcranVivant(page, limiteMs = 15_000) {
  const debut = Date.now();
  while (Date.now() - debut < limiteMs) {
    const vivant = await page.evaluate(() =>
      document.querySelector('.hors-ligne') === null
      && !document.getElementById('app').classList.contains('muet')
      // `#app .corps`, jamais `#app > .corps` (2026-08-28) : l'accueil rend son corps sous
      // `.ecran`, sa racine de vue. L'écran de nuit, lui, ne rend toujours aucun `.corps` — la
      // garantie que ce sélecteur porte est intacte.
      && document.querySelector('#app .corps') !== null);
    if (vivant) return true;
    await page.waitForTimeout(500);
    await forcerRedessin(page);
  }
  return false;
}

/** Tâche 10 — change de page RÉELLEMENT (`page.goto`) quand un mode le demande (`pages`, cf.
 *  `MODES`), et seulement alors : un `goto` vers la page déjà chargée redéclencherait tout le
 *  cycle de démarrage pour rien (nouvelle connexion websocket, nouvelle attente). Après une
 *  navigation, on refait exactement ce que fait le premier `page.goto` de `verifierModes` :
 *  attendre que la page se charge et s'authentifie, refixer l'horloge (l'API Clock de Playwright
 *  n'est PAS documentée comme survivant à une navigation — la refixer ici est bon marché et évite
 *  d'en dépendre), puis attendre un écran réellement vivant (`attendreEcranVivant`) — une page qui
 *  vient de charger traverse elle aussi la fenêtre où le websocket n'a pas encore poussé son
 *  premier `get_states`, exactement comme au tout premier chargement. */
async function allerSurPage(page, HA_URL, nomPage) {
  let actuelle;
  try { actuelle = new URL(page.url()); } catch { actuelle = null; }
  if (estSurPage(actuelle, nomPage)) return;
  await page.goto(urlPiece(HA_URL, nomPage, '?essai=1'), { waitUntil: 'load', timeout: 20000 });
  await page.waitForTimeout(3500);
  await page.clock.setFixedTime(JOUR_COURT);
  await attendreEcranVivant(page);
}

export async function poserMode(page, HA_URL, mode) {
  await allerSurPage(page, HA_URL, pageDuMode(mode));
  await neutraliser(page);
  await injecter(page, mode.etats);
  // Le repas est INJECTÉ plutôt que lu dans le capteur, et l'agenda ne peut pas l'être autrement
  // (`/api/calendars/...` est une requête REST, hors de portée de `__injecter`). `demarrage.ts`
  // pose donc, sous la même garde `?essai=1`, deux points d'injection dédiés
  // (`__injecterRepas`/`__injecterEvenements`) — jamais un appel aux vrais calendriers.
  //
  // Lot 6 : le repas POURRAIT venir de `__injecter` (c'est un attribut d'entité maintenant). Il
  // reste injecté ici parce que le planning de cette maison est vide la plupart du temps : sans
  // injection, ce mode se mesurerait sur un écran sans bloc, en vert, sans rien contrôler.
  // `!== undefined` et non un simple test de vérité : `null` est une valeur SIGNIFIANTE ici (« aucun
  // repas suivant »), c'est elle qui donne la main au bloc de repli. Un `if (mode.repasInjecte)`
  // laisserait ce mode mesurer le vrai planning de l'instant du contrôle.
  if (mode.repasInjecte !== undefined) {
    await page.evaluate((suivant) => window.__injecterRepas(suivant), mode.repasInjecte);
  }
  if (mode.evenementsInjecte) {
    await page.evaluate((evs) => window.__injecterEvenements(evs), mode.evenementsInjecte);
  }
  // Tâche 17 : même raison que les deux précédents — `todo/item/list` est une commande websocket,
  // pas un état, donc hors de portée de `__injecter`. Sans ce troisième point, le bloc de repli se
  // mesurerait sur la VRAIE liste d'entretien de la maison à l'instant du contrôle (3 tâches
  // aujourd'hui, 0 demain) : un budget qui change sans qu'aucun code n'ait changé.
  for (const [entite, items] of Object.entries(mode.tachesInjectees ?? {})) {
    await page.evaluate(([e, it]) => window.__injecterTaches(e, it), [entite, items]);
  }
  // REVUE FINALE (2026-08-17) : le mode `recette` (le bloc RÉDUIT de l'accueil). Il ne s'atteint
  // par AUCUNE entité Home Assistant — il faut une recette réellement en cours, donc le MÊME chemin
  // qu'un doigt : injecter un plan, ouvrir la vue, appuyer sur « Réduire ». Jamais un raccourci vers
  // l'état interne : c'est ce parcours-là qui doit tenir dans le budget, pas un état fabriqué.
  if (mode.recetteReduite) {
    await page.evaluate((r) => window.__injecterRecette?.(r), recetteEssaiReduite());
    await page.evaluate(() => { location.hash = '#recette'; });
    await page.waitForTimeout(400);
    await page.click('.recette-reduire');
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(ATTENTE_MODE_MS);
}

/** LA PIRE DATE, DÉRIVÉE — jamais affirmée. Ronde de correction 1 : le premier jet retenait
 *  « mercredi 30 septembre » sur un littéral commenté « la plus longue de l'année ». C'était faux
 *  (153,6 px), et le vrai pire cas — trouvé par balayage — est plus large de près de 5 px. Une
 *  affirmation non vérifiée déguisée en constante est exactement ce que ce projet a déjà payé
 *  plusieurs fois : le vérificateur la calcule donc lui-même, à chaque exécution.
 *
 *  Balayage de VINGT-HUIT ans de dates réelles : c'est le cycle complet du calendrier grégorien
 *  hors règles séculaires, donc toute combinaison (jour de semaine, quantième, mois) atteignable
 *  y figure au moins une fois. Les chaînes sont dédupliquées (~2 500 distinctes) et mesurées avec
 *  le style RÉEL de `.date`, dans la police RÉELLEMENT résolue par ce navigateur.
 *
 *  `Intl` plutôt qu'une copie des tables `JOURS`/`MOIS` de `rendu/bandeau.ts` : deux tables qui
 *  disent la même chose finissent par diverger. Le format est vérifié identique à celui rendu par
 *  l'application (`accord`, plus bas) — si un jour il cessait de l'être, on le saurait au lieu de
 *  mesurer des chaînes qui n'existent pas. */
export async function pireDateRendue(page) {
  return page.evaluate(() => {
    const ref = document.querySelector('.date');
    if (!ref) return null;
    const style = getComputedStyle(ref);
    const sonde = document.createElement('span');
    sonde.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;left:-9999px;`
      + `font:${style.font};letter-spacing:${style.letterSpacing};`;
    document.body.appendChild(sonde);

    const format = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const distinctes = new Map();   // chaîne → date qui la produit
    const depart = new Date(2026, 0, 1);
    for (let i = 0; i < 28 * 366; i++) {
      const d = new Date(depart.getFullYear(), depart.getMonth(), depart.getDate() + i);
      const texte = format.format(d);
      if (!distinctes.has(texte)) distinctes.set(texte, [d.getFullYear(), d.getMonth(), d.getDate()]);
    }

    let pire = null;
    for (const [texte, quand] of distinctes) {
      sonde.textContent = texte;
      const largeur = sonde.getBoundingClientRect().width;
      if (!pire || largeur > pire.largeur) pire = { texte, quand, largeur };
    }
    sonde.remove();
    return {
      texte: pire.texte, quand: pire.quand,
      largeur: Math.round(pire.largeur * 10) / 10,
      boite: ref.clientWidth,
      combinaisons: distinctes.size,
      police: style.fontFamily,
    };
  });
}

export function lireBandeau(page) {
  return page.evaluate(() => {
    const cap = document.querySelector('.cap');
    if (!cap) return null;
    const h = (s) => {
      const e = document.querySelector(s);
      return e ? Math.round(e.getBoundingClientRect().height) : null;
    };
    const date = document.querySelector('.date');
    return {
      cap: Math.round(cap.getBoundingClientRect().height),
      gauche: h('.cap .gauche'), droite: h('.cap .droite'),
      phrase: h('.phrase'), pastille: h('.pastille'), date: h('.date'),
      largeurGauche: document.querySelector('.cap .gauche')
        ? Math.round(document.querySelector('.cap .gauche').getBoundingClientRect().width) : null,
      texteDate: date ? date.textContent.trim() : null,
      contenuDate: date ? Math.round(date.scrollWidth) : null,
      boiteDate: date ? Math.round(date.clientWidth) : null,
    };
  });
}

/** Mesure la hauteur du bandeau avec un texte de pastille imposé. La pastille vient de
 *  `pastilleBandeau` (`agenda.ts`), nourrie par des calendriers et une prévision météo réels :
 *  aucune injection d'entité ne peut la piloter. On substitue donc le TEXTE dans le DOM rendu et
 *  on relit la mise en page — c'est une mesure de la vraie CSS sur le vrai gabarit, pas une
 *  estimation, mais elle est bien obtenue par substitution et pas par le chemin nominal. */
export async function hauteurAvecPastille(page, texte) {
  return page.evaluate((t) => {
    const pv = document.querySelector('.pastille .pv');
    if (!pv) return null;
    // Revue tâche 16, constat parqué (a) — JAMAIS `pv.textContent = …` : `.pastille .pv` est émis
    // par `lit` (`agenda.ts`), qui place DANS ce nœud le commentaire-marqueur de son `ChildPart`.
    // `textContent` l'efface, exactement le défaut critique que `animerNombres`
    // (`src/mouvement.ts`) a appris à ne plus commettre — mais ici, dans l'INSTRUMENT qui certifie
    // ce correctif : si la pastille survit à la boucle des six modes après cet appel, la mesure
    // suivante lève sur un `ChildPart` sans parent, et fait passer un écran mort pour un défaut de
    // mise en page. On mute donc les NŒUDS TEXTE existants (`.data`), qui laissent les marqueurs
    // intacts.
    //
    // Tâche 5 bis — un seul nœud texte direct ne suffit plus depuis le commit 5b15870
    // (`valeurPastille`, `rendu/bandeau.ts`) : quand la pastille est une prévision météo,
    // `.pv` contient désormais `<span class="val">28°</span>" et du soleil"` — DEUX nœuds texte
    // porteurs chacun d'un marqueur `lit` (un dans le span, un frère juste après), et le premier
    // au sens de `childNodes` est la QUEUE de la phrase, pas le tout. Un `[...pv.childNodes].find`
    // s'arrêtait sur ce premier nœud et laissait « 28° » intact devant le pire cas injecté, qui
    // se retrouvait mesuré avec un préfixe qu'il n'est pas censé porter (plus long que ce que le
    // contrôle prétend vérifier — un contrôle trop sévère, jamais trop laxiste : « 28° » + pire
    // cas ne peut que faire lever une hauteur qui aurait été acceptée pour le pire cas seul).
    // Un `TreeWalker` descend AUSSI dans le span, là où `childNodes` s'arrête à sa frontière.
    const marcheur = document.createTreeWalker(pv, NodeFilter.SHOW_TEXT);
    const noeuds = [];
    let n;
    while ((n = marcheur.nextNode())) noeuds.push(n);
    if (noeuds.length === 0) return null;   // rien de rendu par lit ici : rien à substituer

    // Le pire cas est placé dans un nœud EN DEHORS de `<span class="val">` (le préfixe
    // température coloré) — pas pour une raison de couleur (ce contrôle-ci ne lit qu'une
    // `getBoundingClientRect().height`, la couleur peinte lui est indifférente), mais pour rester
    // COHÉRENT avec `verifierPastilleLongue` ci-dessous, qui mute le même DOM par le même chemin
    // et, elle, en a réellement besoin : son scan de contraste tourne sur le DOM muté, et un pire
    // cas injecté dans le span y serait mesuré dans la couleur accent au lieu du texte normal.
    // Deux fonctions, un seul choix de nœud, pour ne pas avoir à justifier deux fois pourquoi la
    // mutation diffère d'un contrôle à l'autre. Repli sur le premier nœud si jamais tout `.pv`
    // finissait un jour dans le span (n'arrive pas aujourd'hui, cf. `valeurPastille` : la queue de
    // phrase reste toujours hors du span).
    const cible = noeuds.find((nd) => !nd.parentElement?.closest('.val')) ?? noeuds[0];

    const valeursAvant = noeuds.map((nd) => nd.data);
    noeuds.forEach((nd) => { nd.data = ''; });   // vide tout : `28°` ne doit pas coller au pire cas
    cible.data = t;
    const h = Math.round(document.querySelector('.cap').getBoundingClientRect().height);
    noeuds.forEach((nd, i) => { nd.data = valeursAvant[i]; });
    return h;
  }, texte);
}
