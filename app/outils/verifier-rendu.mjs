#!/usr/bin/env node
/** Vérifie ce qu'un œil humain rate : débordement du cadre 343×585, cibles tactiles sous 62 px,
 *  paires de couleurs texte/fond sous 5:1 de contraste, texte tronqué, et — depuis la tâche 18 —
 *  un cadre qui ne réclame pas la hauteur de l'écran dans le moteur des tablettes cuisine et salon
 *  (Chrome 100, qui ignore `dvh` : ce script tourne sur un Chromium moderne, il ne peut voir ce
 *  défaut-là qu'en simulant l'ancien moteur, cf. `simulerMoteurSansDvh`). jsdom (utilisé par les
 *  129 tests unitaires du projet) ne calcule aucune vraie mise en page — ces défauts ont chacun
 *  déjà coûté un cycle de correction lors de la refonte Lovelace qui a précédé ce projet,
 *  découverts à l'œil sur la tablette plutôt qu'attrapés par une machine. Ce script ouvre les
 *  pages construites dans un vrai navigateur, au format exact de la dalle, et échoue si l'un de
 *  ces défauts est présent.
 *
 *  Usage :
 *    node outils/verifier-rendu.mjs             — vérifie les pages réelles + les modes principaux
 *    node outils/verifier-rendu.mjs --deploye   — idem, mais sur le bundle RÉELLEMENT déployé
 *                                                  dans config/www/wallpanel (l'état des trois
 *                                                  tablettes à cet instant, pas celui de `src/`)
 *    node outils/verifier-rendu.mjs --auto-test — preuve que le vérificateur sait détecter
 *                                                  chaque classe de défaut (fixtures en mémoire,
 *                                                  aucun réseau ni fichier touché)
 *
 *  Tâche 13 — QUEL CODE EST MESURÉ. Par défaut, ce script sert aux pages `salon/bureau/cuisine`
 *  un bundle construit À L'INSTANT depuis `src/` (esbuild, en mémoire, `write: false`), servi par
 *  interception de requête (`context.route`) à la place de `/local/wallpanel/wallpanel.js|css`.
 *  Les pages HTML, l'origine, la session et le websocket restent ceux de Home Assistant : seul le
 *  bundle est substitué. C'est délibéré et non négociable ici — `npm run build` écrit dans
 *  `config/www/wallpanel/`, le dossier réellement servi aux trois tablettes murales : le lancer
 *  DÉPLOIE en production. Un vérificateur ne déploie pas. `--deploye` désactive l'interception
 *  pour aller voir ce que les tablettes affichent vraiment aujourd'hui.
 *
 *  Nécessite une session Home Assistant : la page ne montre autre chose que l'écran « Session »
 *  que si `localStorage.hassTokens` contient un jeton valable, à la même origine que HA (les
 *  appels de `connexion.ts`/`demarrage.ts` sont tous relatifs). Le jeton est lu dans
 *  `data/.mcp.json` (jamais écrit dans `config/www/`, servi sans authentification) et injecté
 *  via `context.addInitScript`, avant tout script de la page. */
import { chromium } from 'playwright-core';
import { AFFICHES_PNG } from './affiches-essai.mjs';
import { autoTestCarteMedia } from './verifier-carte-media.mjs';
import { totalFautifsMouvement } from './verifier-rendu/evaluation.mjs';
import { verifierPagesReelles } from './verifier-rendu/real-pages.mjs';
import { autoTest } from './verifier-rendu/self-test.mjs';
import { autoTestContactInstantane, autoTestTactile } from './verifier-rendu/self-test-touch.mjs';
import { autoTestCadre } from './verifier-rendu/frame.mjs';
import { autoTestGardeFouMarques, autoTestMouvement } from './verifier-rendu/self-test-motion.mjs';
export { RESUME_LONG, JOUR_COURT } from './verifier-rendu/config.mjs';
export { MODES, pageDuMode } from './verifier-rendu/modes.mjs';
export { lireIdentifiants, fabriquerJetons } from './verifier-rendu/session.mjs';
export { analyserRendu } from './verifier-rendu/analysis.mjs';
export { jugerResultat } from './verifier-rendu/evaluation.mjs';
export {
  ATTENTE_MODE_MS, forcerRedessin, attendreEcranVivant, poserMode, pireDateRendue, lireBandeau,
  hauteurAvecPastille,
} from './verifier-rendu/page-driving.mjs';

export { AFFICHES_PNG };

// --- Point d'entrée -----------------------------------------------------------------------

async function main() {
  let nav;
  try {
    nav = await chromium.launch({ headless: true });
  } catch (e) {
    console.error('Impossible de lancer Chromium via playwright-core.');
    console.error(`Détail : ${e.message}`);
    console.error('Un navigateur est peut-être manquant : `npx playwright install chromium` (télécharge');
    console.error('plusieurs centaines de Mo — à valider avant de lancer).');
    process.exitCode = 1;
    return;
  }
  try {
    if (process.argv.includes('--auto-test')) {
      // Deux classes de défauts distinctes, deux fonctions distinctes ; combinées ici pour que
      // `--auto-test` reste le point d'entrée unique « preuve que le vérificateur sait détecter
      // chaque défaut » (géométrie ET, depuis la tâche 15, fidélité du geste tactile).
      const codeGeometrie = await autoTest(nav);
      const codeCarteMedia = await autoTestCarteMedia(nav);
      const codeTactile = await autoTestTactile(nav);
      // Revue tâche 15 (I4) : la contrainte fondatrice du projet, vérifiée dans le moteur de
      // rendu plutôt que par l'ordre des règles dans un fichier texte.
      const codeContact = await autoTestContactInstantane(nav);
      // Tâche 18 : la hauteur du cadre, dans le moteur des tablettes cuisine/salon — le seul
      // contrôle de ce fichier qui mesure quelque chose que le Chromium local ne peut PAS voir
      // spontanément, puisqu'il connaît `dvh` et que les deux tiers du parc ne le connaissent pas.
      const codeCadre = await autoTestCadre(nav);
      // Revue finale (2026-08-06) : les trois défauts du moteur de mouvement qu'aucun des 676
      // tests unitaires ne pouvait voir, faute de cascade, de mise en page et de pixels sous
      // jsdom. Même rôle ici que le contrôle de cadre juste au-dessus : mesurer ce que le
      // navigateur fait RÉELLEMENT, jamais ce que le code croit lui demander.
      const codeMouvement = await autoTestMouvement(nav);
      // Tâche 8 : la preuve que le GARDE-FOU lui-même (posé dans `evaluerPage`, jamais mesuré par
      // `autoTestMouvement` ci-dessus — lui teste le MOTEUR, pas la surveillance de ses marques)
      // sait détecter une apparition sans marque. Nom distinct volontaire, RENOMMÉ à la revue
      // finale (I1) en `autoTestGardeFouMarques` : l'ancien `autoTestMarquesMouvement` se
      // confondait au premier coup d'œil avec `autoTestMouvement` ci-dessus, qui teste tout autre
      // chose (le moteur, pas la surveillance de ses marques).
      const codeGardeFouMarques = await autoTestGardeFouMarques(nav);
      process.exitCode = codeGeometrie || codeCarteMedia || codeTactile || codeContact || codeCadre
        || codeMouvement || codeGardeFouMarques;
    } else {
      process.exitCode = await verifierPagesReelles(nav, { deploye: process.argv.includes('--deploye') });
      // Tâche 8 (garde-fou) — MOTIF DE SORTIE INDÉPENDANT et ADDITIF, jamais un remplacement. Le
      // débordement cuisine de 125 px (`déborde : DIV, t, s`, pages `jour`/`temps réel`) est une
      // dette ANTÉRIEURE à tout ce chantier — établi aux tâches 3 et 7 (`git stash` jusqu'au commit
      // d'avant la tâche 1, même échec, cf. `progress.md`) — et reste hors périmètre : le corriger
      // n'est pas ce que cette tâche demande, et le rendre bloquant ferait échouer le script en
      // permanence pour une raison qui n'est pas la nôtre. Le motif qu'on INTRODUIT (un élément qui
      // apparaît ou disparaît sans `data-mvt`), lui, doit faire sortir le script en code non nul
      // PAR LUI-MÊME, sans dépendre de ce que `verifierPagesReelles` a décidé pour ses propres
      // raisons — qu'il rende 0 ou 1, un manque de marque force le code de sortie à 1.
      // Incohérence ASSUMÉE entre ces deux familles de contrôles du même script, à lever le jour où
      // le débordement cuisine sera traité.
      if (totalFautifsMouvement > 0) process.exitCode = 1;
    }
  } finally {
    await nav.close();
  }
}

// Garde d'entrée standard Node/ESM : `analyserRendu`/`jugerResultat` sont exportées (utile pour
// les prouver depuis un autre script sans jamais les recopier) — sans cette garde, le simple
// fait d'IMPORTER ce fichier lancerait un vrai navigateur et une vraie session HA en effet de
// bord, découvert en écrivant la preuve de détection de la tâche 10 elle-même.
//
// 2026-09-12 : `MODES`, `NEUTRE` (par `poserMode`), `JOUR_COURT`, `pageDuMode`, `AFFICHES_PNG`,
// `lireIdentifiants` et `fabriquerJetons` sont exportés à leur tour, pour `mesurer-hauteurs.mjs`.
// Ronde de correction 1 : `lireBandeau`, `hauteurAvecPastille`, `pireDateRendue`, `RESUME_LONG`,
// `forcerRedessin`, `attendreEcranVivant` et `ATTENTE_MODE_MS` les rejoignent — le bandeau est la
// SEULE hauteur du budget qui ne se dérive pas de `base.css`, et son pire cas (pastille à deux
// lignes, date la plus longue) ne s'atteint que par les instruments déjà écrits ici. En refaire
// une seconde paire dans l'autre outil aurait mesuré autre chose que ce que ce vérificateur
// rapporte depuis la tâche 15.
// Ce ne sont pas des commodités : `MODES` porte le PIRE CAS RÉEL de chaque mode (les états à
// injecter, la page où le mode est atteignable, le marqueur qui prouve qu'il est bien rendu),
// établi mesure après mesure depuis la tâche 13. Le recopier dans le second outil aurait donné
// deux tables qui disent la même chose — donc deux tables qui divergent, et un budget mesuré sur
// un pire cas qui n'est plus celui que ce vérificateur contrôle. Aucun comportement n'est changé
// ici : un `export` de plus ne s'exécute pas.
if (import.meta.url === `file://${process.argv[1]}`) await main();
