/** The real pages of each room, in every view, then the frame and mode passes. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { existsSync } from 'node:fs';
import { HAUTEUR, LARGEUR, PARAMS_ANALYSE, PIECES, SRC_APP, WWW_WALLPANEL } from './config.mjs';
import { MODES } from './modes.mjs';
import {
  bundlerApplication, fabriquerJetons, lireIdentifiants, policeResolue, poserInterceptions,
  urlPiece,
} from './session.mjs';
import { evaluerPage, jugerResultat, ligne } from './evaluation.mjs';
import { judgeRecipeView, prepareTestView } from './test-views.mjs';
import { budgetsTries, verifierModes } from './mode-checks.mjs';
import { verifierCadreSansDvh } from './frame.mjs';

export async function verifierPagesReelles(nav, { deploye = false } = {}) {
  const { url: HA_URL, token } = lireIdentifiants();
  const jetons = fabriquerJetons(HA_URL, token);

  // Tâche 13 : cf. le docstring de tête. Le bundle est construit ici, une seule fois, et servi
  // aux trois contextes par interception — jamais écrit dans `config/www/wallpanel/`.
  const bundle = deploye ? null : await bundlerApplication();
  console.log(policeResolue());
  console.log(deploye
    ? `Bundle mesuré : celui RÉELLEMENT DÉPLOYÉ dans ${WWW_WALLPANEL} (--deploye).`
    : `Bundle mesuré : construit à l'instant depuis ${SRC_APP} (esbuild, en mémoire), servi par `
      + 'interception — le déploiement de `config/www/wallpanel/` n\'est ni lu ni touché. '
      + '`--deploye` pour mesurer l\'inverse.');

  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  await ctx.addInitScript((j) => { localStorage.setItem('hassTokens', JSON.stringify(j)); }, jetons);
  await poserInterceptions(ctx, bundle);

  // Ronde de correction 1 : contexte SÉPARÉ pour la vue « temps réel », jamais partagé avec
  // `ctx`. Constaté à l'exécution (pas supposé) : `page.clock.install()` s'est révélé fuiter
  // au-delà de la page qui l'installe — une page « temps réel » ouverte APRÈS une page à horloge
  // figée dans le même `BrowserContext` héritait de l'heure truquée de cette dernière (rendu
  // identique à la vue « jour », 6 cibles, alors qu'il était réellement 0 h 39 du matin — piégé
  // en écrivant cette correction elle-même). Réordonner les vues n'aurait déplacé le problème
  // qu'à la deuxième pièce vérifiée (`bureau` après les vues figées de `salon`) ; seul un
  // contexte dont AUCUNE page n'installe jamais d'horloge truquée garantit qu'aucune fuite n'est
  // possible, quel que soit l'ordre.
  const ctxReel = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  await ctxReel.addInitScript((j) => { localStorage.setItem('hassTokens', JSON.stringify(j)); }, jetons);
  await poserInterceptions(ctxReel, bundle);

  const presentes = PIECES.filter((p) => existsSync(`${WWW_WALLPANEL}/${p}.html`));
  const absentes = PIECES.filter((p) => !presentes.includes(p));

  console.log(`Pages présentes vérifiées : ${presentes.join(', ') || '(aucune)'}`);
  if (absentes.length) {
    console.log(`Pages absentes, non vérifiées (créées aux tâches 11/12) : ${absentes.join(', ')}`);
  }
  if (!presentes.length) {
    console.error('Aucune page à vérifier.');
    return 1;
  }

  // Quatre vues par page : l'écran normal (« jour », commandes + ambiances), l'écran de nuit
  // (23 h → 5 h, cf. `contexte.ts`), « Toute la maison » (grille de tuiles, tâche 8) et une vue
  // « temps réel ». Sans forcer l'horloge du navigateur sur les trois premières, seule la vue
  // correspondant à l'heure réelle serait observable — hors service la nuit, où l'écran normal
  // ne serait jamais couvert. `sun.sun` reste réel (poussé par HA), seule l'heure affichée est
  // truquée pour la durée du contrôle.
  //
  // Tâche 11, ronde de correction 1 (CRITIQUE, relecteur) : `page.clock.install()` remplace
  // `setInterval`/`setTimeout` par des équivalents qui tolèrent n'importe quel récepteur — un
  // bug réel (`Illegal invocation`, cf. rapport tâche 11) où `connexion.ts`/`demarrage.ts`
  // appellent ces globales en accès propriété (`this.deps.intervalFn(...)`) était donc invisible
  // sur les trois vues à horloge figée ci-dessus, ET invisible à jsdom (qui n'implémente pas la
  // vérification de récepteur des méthodes natives — vérifié explicitement, pas supposé). La vue
  // « temps réel » ne fige RIEN : les vrais minuteurs tournent, avec les vraies valeurs par
  // défaut de `Connexion`/`demarrage.ts` (aucune injection, exactement le chemin qu'emprunte une
  // vraie tablette) — seul endroit de ce vérificateur où cette classe de défaut a une chance de
  // se manifester.
  const maintenant = new Date();
  const heureJour = new Date(maintenant); heureJour.setHours(14, 0, 0, 0);
  const heureNuit = new Date(maintenant); heureNuit.setHours(2, 0, 0, 0);
  // Tâche 10 bis : cinquième vue — le réglage du minuteur (`#minuteur`) est devenu une sous-vue
  // plein écran (arbitrage du propriétaire, 2026-08-03), au même titre que « Toute la maison »
  // et « Tâches » juste au-dessus : mesuré ici, avec les mêmes contrôles génériques (débordement,
  // cibles tactiles, contraste), plutôt que par le geste CDP dédié que la tâche 10 avait dû
  // écrire (`verifierReglageMinuteur`, supprimé) quand ce n'était encore qu'un état local
  // atteignable seulement au doigt. Naviguer directement vers l'URL suffit désormais, exactement
  // comme pour les deux autres sous-vues : `location.hash` seul décide de ce que `dessiner()`
  // rend, quelle que soit la pièce (`piece.minuteurs` n'intervient pas dans ce retour anticipé,
  // cf. `demarrage.ts`).
  const VUES = [
    { nom: 'jour (14 h, horloge forcée)', heure: heureJour, hash: '', figerHorloge: true },
    { nom: 'nuit (2 h, horloge forcée)', heure: heureNuit, hash: '', figerHorloge: true },
    { nom: 'toute la maison (14 h, #maison)', heure: heureJour, hash: '#maison', figerHorloge: true },
    { nom: 'réglage minuteur (14 h, #minuteur)', heure: heureJour, hash: '#minuteur', figerHorloge: true },
    { nom: 'temps réel (horloge NON figée, dépendances par défaut)', heure: null, hash: '', figerHorloge: false },
    // Cinq vues de la sous-vue `#recette`. Toutes injectent une recette synthétique
    // (`recetteEssai`, cf. la boucle ci-dessous) plutôt que d'envoyer `home_stock/recipe/get` à
    // l'instance : le planning de cette maison est vide la plupart du temps, et un contrôle qui
    // mesurerait alors un écran sans recette passerait à vide — voir le commentaire des fixtures
    // plus haut.
    //   'longue'   — la pire page du catalogue (454 caractères + image, celle qui DOIT déclencher
    //                `reScinder`) et son tag de minuteur inline, mesurées en une seule vue : ouvrir
    //                la recette suffit, la page longue est déjà celle affichée (page 0).
    //   'gaspacho' + `panneauIngredients` — le panneau ouvert sur 7 ingrédients
    //                (`INGREDIENTS_ESSAI_7`), en LECTURE depuis le lot 6 : plus aucun bouton de
    //                retrait par ligne, donc moins de cibles tactiles et moins de hauteur.
    //   'longue'   + `recetteReduite` — le bloc réduit de l'accueil, atteint en ouvrant PUIS en
    //                réduisant (même geste qu'un vrai appui, cf. la boucle ci-dessous), pour que
    //                `etape`/`total` soient bornés sur un état réellement peint.
    //   'brute'    — une description SANS bloc `.page-recipes` (plus aucune en production depuis
    //                le 2026-08-18 ; gardé comme contrôle de robustesse), donc une seule
    //                page ET une seule unité de premier niveau. Round 2 : structurellement
    //                INCOUPABLE par `reScinder` (`unites.length < 2`), mesure seule, aucun correctif.
    //                Round 3 : la subdivision (`subdiviserUnite`) corrige le cas — cette vue DOIT
    //                désormais passer, sans écrêtage (cf. `recetteEssaiBrute`).
    //   'brute-reelle' — la PIRE des 14 vraies descriptions sans bloc (208 caractères, texte pur,
    //                round 3) : documente que le cas COURANT, réellement atteint aujourd'hui, tient
    //                sur une seule page et n'est pas perturbé par la subdivision.
    { nom: 'recette (14 h, #recette)', heure: heureJour, hash: '#recette', figerHorloge: true,
      recetteEssai: 'longue' },
    { nom: 'recette — panneau ingrédients (7, #recette)', heure: heureJour, hash: '#recette',
      figerHorloge: true, recetteEssai: 'gaspacho', panneauIngredients: true },
    { nom: 'recette réduite (14 h, accueil)', heure: heureJour, hash: '', figerHorloge: true,
      recetteEssai: 'longue', recetteReduite: true },
    { nom: 'recette — description brute sans .page-recipes (#recette)', heure: heureJour,
      hash: '#recette', figerHorloge: true, recetteEssai: 'brute' },
    { nom: 'recette — pire description brute RÉELLE, 208 car. (#recette)', heure: heureJour,
      hash: '#recette', figerHorloge: true, recetteEssai: 'brute-reelle' },
    // The pantry view (spec 2026-09-28), on the synthetic stock `STOCK_ESSAI`: its entry level,
    // the batches of the fridge (five rows + "Suite › (3)"), and the sheet of the batch with the
    // longest name. Reached by the same presses as a real hand, never by setting internal state.
    { nom: 'garde-manger — entrée (#garde-manger)', heure: heureJour, hash: '#garde-manger',
      figerHorloge: true, stockEssai: 'entree' },
    { nom: 'garde-manger — lots du frigo, Suite (#garde-manger)', heure: heureJour,
      hash: '#garde-manger', figerHorloge: true, stockEssai: 'lots' },
    { nom: 'garde-manger — fiche, nom le plus long (#garde-manger)', heure: heureJour,
      hash: '#garde-manger', figerHorloge: true, stockEssai: 'fiche' },
  ];

  let fautes = 0;
  for (const piece of presentes) {
    console.log(`${piece} :`);
    for (const vue of VUES) {
      const page = await (vue.figerHorloge ? ctx : ctxReel).newPage();
      // Ronde de correction 1 : écoutée sur TOUTES les vues, pas seulement la vue « temps réel »
      // — une régression future pourrait très bien se manifester ailleurs. Avant ce correctif,
      // rien n'écoutait `pageerror` du tout : même l'exception réelle de la tâche 11 (qui SE
      // PRODUISAIT bel et bien, silencieusement, à chaque connexion réelle) n'aurait fait
      // échouer aucune vue.
      const erreursPage = [];
      page.on('pageerror', (err) => erreursPage.push(err.message));
      /** La pagination affichée par la VUE juste avant « Réduire » (sous-pages mesurées), relevée
       *  pour la seule vue `recetteReduite` — cf. son assertion plus bas. */
      let paginationVue = null;
      if (vue.figerHorloge) await page.clock.install({ time: vue.heure });
      try {
        // Les vues `recetteEssai` ont besoin de `?essai=1` — SANS lui, `__injecterRecette`
        // (`demarrage.ts`) n'existe tout simplement pas sur la page (posé sous cette garde), et
        // l'injection plus bas ne serait qu'un `?.()` muet sur `undefined`. Piégé À L'EXÉCUTION
        // (round 1 de la tâche 12) : la cuisine « réussissait » quand même, mais en mesurant le
        // planning RÉEL du foyer plutôt que le pire cas déterministe voulu — un faux positif
        // silencieux. Absent des AUTRES vues : `?essai=1` ne change que la
        // présence de ces points d'injection, jamais le rendu, mais autant rester au plus près de ce
        // qu'une vraie tablette charge (jamais ce paramètre) pour tout ce qui n'en a pas besoin.
        const essai = vue.recetteEssai || vue.stockEssai ? '?essai=1' : '';
        await page.goto(urlPiece(HA_URL, piece, `${essai}${vue.hash}`), { waitUntil: 'load', timeout: 20000 });
        await page.waitForTimeout(3500);   // laisse le websocket s'authentifier et pousser get_states
        paginationVue = await prepareTestView(page, vue);
        const r = await evaluerPage(page, PARAMS_ANALYSE);
        const jugement = jugerResultat(r);
        if (erreursPage.length) {
          jugement.ok = false;
          const detail = `erreur(s) de page : ${erreursPage.join(' | ')}`;
          jugement.raison = jugement.raison ? `${jugement.raison} ; ${detail}` : detail;
        }
        // Tâche 10 bis : preuve que la sous-vue atteinte est bien la bonne (même discipline que
        // le `marqueur` des MODES, cf. `MODES` plus haut) — sans elle, un défaut de câblage qui
        // laisserait `#minuteur` retomber sur l'écran normal passerait inaperçu (aucun débordement
        // à signaler sur un écran... normal).
        if (vue.hash === '#minuteur') {
          const atteint = await page.evaluate(() => document.querySelector('.mn-reglage') !== null);
          if (!atteint) {
            jugement.ok = false;
            const detail = "sous-vue non atteinte : .mn-reglage n'est pas rendu sur #minuteur";
            jugement.raison = jugement.raison ? `${jugement.raison} ; ${detail}` : detail;
          } else if (r.jeu !== null || r.marge < 0) {
            // Hauteur RÉELLEMENT demandée par le contenu, même calcul que le tableau « Budget de
            // hauteur par mode » ci-dessous (`reste`/`hauteur`) — imprimée ici, à part, puisque
            // cette sous-vue n'est plus un mode de `MODES` et ne rejoint donc plus ce tableau.
            const reste = r.marge < 0 ? r.marge : r.jeu;
            console.log(`      · budget de hauteur (comme les modes) : ${HAUTEUR - reste} px / `
              + `${HAUTEUR} px (reste ${reste} px)`);
          }
        }
        // The pantry: proof that the view AND the expected level were reached — an overflow check
        // on a screen that silently fell back home would pass on nothing.
        if (vue.stockEssai) {
          const atteint = await page.evaluate((niveau) => {
            const vueGm = document.querySelector('[data-mvt="vue:garde-manger"]');
            if (!vueGm) return false;
            if (niveau === 'fiche') return vueGm.querySelector('.pantry-fiche') !== null;
            if (niveau === 'lots') return (vueGm.textContent ?? '').includes('Suite › (3)');
            return (vueGm.textContent ?? '').includes('À consommer vite (1)');
          }, vue.stockEssai);
          if (!atteint) {
            jugement.ok = false;
            const detail = `garde-manger : niveau « ${vue.stockEssai} » non atteint`;
            jugement.raison = jugement.raison ? `${jugement.raison} ; ${detail}` : detail;
          }
        }
        // Tâche 12 (round 1, point 5) : les trois mesures étaient IMPRIMÉES mais jamais ASSERTÉES —
        // avec, en plus, un repli qui passait au vert quand le bouton de minuteur était absent. Ce
        // bloc lève désormais une VRAIE faute (`jugement.ok = false`) dès qu'une valeur mesurée
        // s'écarte de ce que la fixture DOIT produire, plat affiché INCLUS : sans cette assertion,
        // rien ne distingue une mesure de `PLAN_ESSAI_RECETTE`/`PLAN_ESSAI_GASPACHO` d'une mesure du
        // VRAI planning du foyer — c'était précisément le faux positif d'origine (round 0), et il
        // restait ouvert sur la cuisine (seule pièce où le vrai `chargerPlan()` tourne).
        const fauteRecette = (detail) => {
          jugement.ok = false;
          jugement.raison = jugement.raison ? `${jugement.raison} ; ${detail}` : detail;
        };
        await judgeRecipeView(page, vue, paginationVue, fauteRecette);
        console.log(ligne(vue.nom, r, jugement));
        if (!jugement.ok) fautes++;
      } catch (e) {
        console.log(`  ✗ ${vue.nom} — exception : ${e.message}`);
        fautes++;
      } finally {
        await page.close();
      }
    }
  }
  await ctx.close();
  await ctxReel.close();

  // Tâche 13 : les modes principaux, mesurés sur le salon — la pièce qui déclare tout ce qu'il
  // faut pour les six modes d'origine (sources, ouvrants, aspirateur). Tâche 10 : deux modes
  // (`previsions`, devenu `repas` à la tâche 14, et `minuteur`) se mesurent désormais en CUISINE
  // — le salon ne peut structurellement plus rendre son ancien `.prevision` (la voiture a pris sa
  // place par défaut) et ne déclare aucun minuteur. Tâche 14 : `agenda` s'y ajoute, seul mode
  // mesuré au BUREAU. `verifierModes` navigue réellement vers la bonne page pour chaque mode
  // (`pageDuMode`).
  // Tâche 18 : les mêmes pages, dans le moteur des tablettes cuisine et salon (Chrome 100, sans
  // `dvh`). Passe à part et non comme une sixième « vue » : ce n'est pas un état de l'application
  // qui est mesuré ici, c'est le MOTEUR — et la substitution de feuille de style vaut pour le
  // contexte entier, jamais pour une page au milieu des autres.
  console.log('');
  fautes += await verifierCadreSansDvh(nav, HA_URL, jetons, bundle, presentes, heureJour);
  console.log('');

  const modes = await verifierModes(nav, HA_URL, jetons, bundle);
  fautes += modes.fautes;

  console.log('');
  console.log('Budget de hauteur par mode (585 px, mesuré et non estimé) :');
  for (const b of budgetsTries(modes.budgets)) {
    console.log(`  ${String(b.mode).padEnd(11)} ${String(b.hauteur ?? '  ?').padStart(3)} px `
      + `— reste ${String(b.reste ?? '  ?').padStart(3)} px${b.atteint ? '' : '  (MODE NON ATTEINT)'}`);
  }

  console.log('');
  if (fautes) {
    console.error(`${fautes} vue(s)/mesure(s) en faute sur ${presentes.length} page(s) vérifiée(s).`);
    return 1;
  }
  console.log(`Rendu conforme sur les ${presentes.length} page(s) (${VUES.length} vues chacune) et sur les `
    + `${MODES.length} modes principaux.`);
  if (absentes.length) console.log(`Couverture partielle assumée : ${absentes.join(', ')} restent à vérifier une fois créées.`);
  return 0;
}
