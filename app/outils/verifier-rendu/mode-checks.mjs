/** Every main mode, measured on the page where it is reachable, with its height budget. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { AFFICHES_PNG } from '../affiches-essai.mjs';
import { attendreCarteTeintee, jugerCarte, mesurerCarteMedia } from '../verifier-carte-media.mjs';
import { HAUTEUR, JOUR_COURT, LARGEUR, PARAMS_ANALYSE } from './config.mjs';
import { MODES, pageDuMode } from './modes.mjs';
import { poserInterceptions, urlPiece } from './session.mjs';
import {
  attendreAnimationsFinies, evaluerPage, jugerResultat, mesurerImagesParSeconde,
} from './evaluation.mjs';
import {
  ATTENTE_MODE_MS, attendreEcranVivant, forcerRedessin, hauteurAvecPastille, injecter,
  lireBandeau, neutraliser, pireDateRendue, poserMode,
} from './page-driving.mjs';
import {
  verifierPastilleLongue, verifierPastilleSansRdv, verifierSyntheseSansEntretien,
} from './banner-checks.mjs';
import {
  verifierDecompteMinuteur, verifierNombresAnimes, verifierRailProgression,
} from './timing-checks.mjs';

/** Du plus serré au plus large : le mode le plus proche du plafond est celui qu'il faut lire en
 *  premier, pas celui qui vient en premier dans la liste. */
export function budgetsTries(budgets) {
  // Un budget non mesuré (`reste === null`) part en tête : c'est le plus alarmant des cas, pas le
  // plus large. Le trier comme un 0 le noierait au milieu des modes conformes.
  return [...budgets].sort((a, b) => (a.reste ?? -Infinity) - (b.reste ?? -Infinity));
}

export async function verifierModes(nav, HA_URL, jetons, bundle) {
  console.log('');
  console.log(`${MODES.length} modes principaux — budget de hauteur, cibles tactiles, contraste `
    + 'peint (salon, sauf `repas`/`entretien`/`minuteur` : cuisine, `agenda`/`entretien-bureau` : '
    + 'bureau, cf. `pageDuMode`) :');

  // Contexte SÉPARÉ, jamais partagé avec les vues précédentes : même raison que `ctxReel`
  // (ronde de correction 1 plus haut) — l'horloge d'une page se révèle capable de fuir sur les
  // suivantes du même contexte.
  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  await ctx.addInitScript((j) => { localStorage.setItem('hassTokens', JSON.stringify(j)); }, jetons);
  await poserInterceptions(ctx, bundle);

  const page = await ctx.newPage();
  const erreursPage = [];
  page.on('pageerror', (err) => erreursPage.push(err.message));

  // `setFixedTime` et NON `clock.install()` : `install` remplace aussi `requestAnimationFrame` et
  // `performance.now`, les deux instruments avec lesquels on mesure ici les images par seconde —
  // et les deux que `mouvement.ts` utilise en production. `setFixedTime` ne fige que `Date`, ce
  // qui suffit à obtenir la vue « jour » à n'importe quelle heure de lancement du contrôle
  // (`momentDuJour`, `contexte.ts`, bascule sur l'écran de nuit de 23 h à 5 h).
  //
  // ⚠️ AVERTISSEMENT À QUI AJOUTERA UN `setFixedTime` ICI (ronde de correction 2). Une version
  // antérieure de ce commentaire affirmait que figer l'heure « neutralise au passage la
  // surveillance du silence websocket ». C'est vrai du PREMIER figement seulement — l'heure ne
  // bouge plus, donc `Date.now() - lastMessageAt` reste nul. Ce n'est PAS vrai d'un CHANGEMENT
  // d'heure figée : passer du 7 mai au 13 septembre fait bondir `Date.now()` de quatre mois,
  // `Connexion` y lit un silence de quatre mois, franchit `SEUIL_MUET_MS` (30 s) et `dessiner()`
  // remplace le bloc central de TOUS les modes par `rendreHorsLigne()`, qui prime sur tout.
  // La surveillance ne se rétracte qu'au tic suivant de son intervalle de 5 s.
  //
  // C'est exactement cette croyance fausse qui a fait mesurer six modes sur un écran de panne
  // (cf. `attendreEcranVivant` plus bas, qu'il faut appeler après TOUT changement d'heure figée).
  // Le garde-fou qui a sauvé la mesure est le `marqueur` par mode : sous `horsLigne`, aucun des
  // quatre marqueurs n'existe, donc la mesure ressort en faute « mode non atteint » — jamais en
  // vert, jamais en chiffre faux publié sous le nom d'un mode.
  // `JOUR_COURT` est désormais au niveau du MODULE (tâche 10, pas seulement local à cette
  // fonction) : les `finishes_at` des minuteurs de `MODES` s'y ancrent, cf. son commentaire.
  await page.clock.setFixedTime(JOUR_COURT);

  let fautes = 0;
  const budgets = [];
  const cadences = [];
  let bandeau = null;

  try {
    await page.goto(urlPiece(HA_URL, 'salon', '?essai=1'), { waitUntil: 'load', timeout: 20000 });
    await page.waitForTimeout(3500);

    const injecteurPresent = await page.evaluate(() => typeof window.__injecter === 'function');
    if (!injecteurPresent) {
      console.error('  ✗ `window.__injecter` absent : le bundle servi ne contient pas le point '
        + "d'injection de la tâche 13 (`?essai=1`, `demarrage.ts`). Aucun mode n'est mesurable.");
      await ctx.close();
      return { fautes: 1, budgets, cadences, bandeau };
    }

    // --- Point de mesure 2 : `.date` peut-elle faire regonfler le bandeau ? ---
    // Si elle passe à la ligne, l'invariance de hauteur du bandeau — obtenue à la tâche 8 en
    // donnant la phrase à la colonne gauche — tombe. On la mesure, on ne l'estime pas : la date
    // la plus large est DÉRIVÉE par balayage (`pireDateRendue`) puis rendue par le chemin
    // nominal, via l'horloge, exactement comme un vrai jour de l'année.
    await neutraliser(page);
    await forcerRedessin(page);
    await page.waitForTimeout(ATTENTE_MODE_MS);
    const court = await lireBandeau(page);

    const pireDate = await pireDateRendue(page);
    const [an, mois, quantieme] = pireDate.quand;
    await page.clock.setFixedTime(new Date(an, mois, quantieme, 14, 0, 0));
    await forcerRedessin(page);
    await page.waitForTimeout(ATTENTE_MODE_MS);
    const long = await lireBandeau(page);
    // Le balayage passe par `Intl`, l'application par ses propres tables `JOURS`/`MOIS`
    // (`rendu/bandeau.ts`). Si les deux cessaient de s'accorder, on mesurerait des chaînes qui
    // n'existent pas — donc on le vérifie plutôt que de l'espérer.
    const accord = long?.texteDate === pireDate.texte;
    console.log(`  ${accord ? '·' : '✗'} pire date DÉRIVÉE sur ${pireDate.combinaisons} combinaisons `
      + `(28 ans de dates réelles) : « ${pireDate.texte} », ${pireDate.largeur} px dans `
      + `${pireDate.boite} px — marge ${Math.round((pireDate.boite - pireDate.largeur) * 10) / 10} px`
      + `${accord ? '' : ` — DÉSACCORD : l'application rend « ${long?.texteDate} », pas la chaîne mesurée`}`);
    if (!accord) fautes++;

    // --- Point de mesure 3 : le bandeau quand `.phrase` est absente ---
    // `sensor.capteur_humain_temperature` (le capteur intérieur du salon, `ecran.ts`) tombe
    // régulièrement en `unavailable` sur cette installation : `.phrase` disparaît alors et la
    // colonne gauche cesse de dominer la hauteur du bandeau, qui redevient dépendante du nombre
    // de lignes de la pastille en face. Dette ancienne, pas une régression de cette tâche : on la
    // mesure et on la rapporte, on ne la corrige pas ici.
    await injecter(page, [['sensor.capteur_humain_temperature', 'unavailable', {}]]);
    await page.waitForTimeout(ATTENTE_MODE_MS);
    const sansPhrase = await lireBandeau(page);
    const sansPhraseCourte = await hauteurAvecPastille(page, 'Demain');
    const sansPhraseLongue = await hauteurAvecPastille(page, '29° et des passages nuageux en fin de journée');
    await injecter(page, [['sensor.capteur_humain_temperature', '21.4', {}]]);
    await page.clock.setFixedTime(JOUR_COURT);   // on repart de la date courte pour les six modes
    await forcerRedessin(page);
    await page.waitForTimeout(ATTENTE_MODE_MS);
    const avecPhraseCourte = await hauteurAvecPastille(page, 'Demain');

    const avecPhraseLongue = await hauteurAvecPastille(page, '29° et des passages nuageux en fin de journée');

    bandeau = { pireDate, court, long, sansPhrase, sansPhraseCourte, sansPhraseLongue,
                avecPhraseCourte, avecPhraseLongue };

    const dateDeborde = long && court && (long.cap > court.cap || long.date > court.date + 4);
    // Ronde de correction 2 : la version précédente imprimait « X px de contenu dans Y px de
    // boîte » à partir de `scrollWidth`. Ça ne prouvait RIEN — `scrollWidth` d'un bloc ne peut
    // par construction jamais être inférieur à `clientWidth`, donc les deux chiffres étaient
    // toujours égaux et l'un d'eux se faisait passer pour une largeur de texte qu'il n'était pas.
    // La seule largeur de contenu réelle est celle que `pireDateRendue` mesure (ligne précédente
    // de la sortie). Ce qui se lit ici est donc ce que `scrollWidth` sait dire, et rien de plus :
    // y a-t-il, oui ou non, dépassement de la boîte.
    const deborde = long && long.contenuDate > long.boiteDate;
    console.log(`  ${dateDeborde ? '✗' : '✓'} bandeau, date longue — « ${long?.texteDate} » : `
      + `${deborde ? `DÉPASSE sa boîte (${long.contenuDate} px pour ${long.boiteDate} px)`
                   : `tient dans ses ${long?.boiteDate} px`}, `
      + `.date sur ${long?.date} px de haut (courte « ${court?.texteDate} » : ${court?.date} px) — `
      + `hauteur du bandeau ${court?.cap} px → ${long?.cap} px`);
    if (dateDeborde) {
      fautes++;
      console.log('      la date longue fait regonfler le bandeau : l\'invariance de hauteur de la tâche 8 tombe');
    }
    console.log(`  · bandeau sans .phrase (capteur intérieur unavailable) : ${sansPhrase?.cap} px `
      + `(avec phrase : ${court?.cap} px) — pastille 1 ligne ${sansPhraseCourte} px / 2 lignes `
      + `${sansPhraseLongue} px, soit ${sansPhraseLongue !== null && sansPhraseCourte !== null
        ? sansPhraseLongue - sansPhraseCourte : '?'} px de variation ; `
      + `avec phrase : ${avecPhraseCourte} px / ${avecPhraseLongue} px `
      + `(${avecPhraseLongue !== null && avecPhraseCourte !== null
        ? avecPhraseLongue - avecPhraseCourte : '?'} px). Dette connue, rapportée, non corrigée.`);

    // Toutes les manipulations d'horloge sont finies : on attend que la surveillance du silence
    // websocket se soit rétractée avant de mesurer quoi que ce soit du CORPS de l'écran (cf.
    // `attendreEcranVivant`). Sans ça, les six modes se mesurent sur un écran « Hors ligne ».
    const vivant = await attendreEcranVivant(page);
    if (!vivant) {
      console.log('  ✗ l\'écran ne revient pas d\'un état hors ligne après les changements '
        + "d'horloge : aucun mode n'est mesurable dans des conditions honnêtes.");
      fautes++;
    }

    // Revue tâche 15 (CRITIQUE) : posé AVANT la boucle des modes, délibérément. Sur le code
    // fautif, le premier redessin qui suit une animation lève, et TOUS les rendus suivants
    // lèvent à leur tour (`_$committedValue` reste bloqué) : les six modes ressortent alors en
    // faute eux aussi. C'est exactement ce que voit la tablette, et c'est le bon ordre de lecture
    // — un écran figé n'a plus de budget de hauteur à discuter.
    fautes += await verifierNombresAnimes(page);
    // Revue tâche 15 (I3) : posé ici, écran vivant et bandeau rendu, avant que la boucle des
    // modes ne remplace le bloc central — le bandeau, lui, est rendu dans tous les modes.
    fautes += await verifierPastilleLongue(page);

    // --- Points de mesure 1 et 4 : budget, cibles tactiles, contraste peint, par mode ---
    for (const mode of MODES) {
      await poserMode(page, HA_URL, mode);
      const r = await evaluerPage(page, PARAMS_ANALYSE);
      const jugement = jugerResultat(r);
      // Tâche 8 (moteur de mouvement) — aucun fantôme survivant : un clone resté dans
      // `#mvt-fantomes` est un artefact que personne ne peut faire disparaître sans recharger la
      // page (`GARDE_MS`, 500 ms, est censé le retirer inconditionnellement même si `finished` ne
      // se résout jamais — un survivant ICI, une seconde après le changement de mode, est donc un
      // vrai défaut, jamais une animation simplement en cours). Une seule `page` continue pour
      // toute la boucle des modes (contrairement à `VUES`, plus haut, qui recharge une page neuve
      // par vue) : c'est le seul endroit de ce vérificateur où un fantôme aurait le temps de
      // s'accumuler d'un mode au suivant.
      // LES DEUX CALQUES : un fantôme oublié dans `#mvt-fond` est le plus sournois des deux, parce
      // qu'il est INVISIBLE — `.corps` est opaque et le recouvre entièrement. Il n'en reste pas
      // moins un écran entier de nœuds morts que `racine.querySelector` retrouverait.
      await page.waitForTimeout(1000);
      const fantomes = await page.evaluate(
        () => document.querySelectorAll('#mvt-fantomes > *, #mvt-fond > *').length);
      if (fantomes > 0) {
        fautes++;
        console.log(`  ✗ mode ${mode.nom} : ${fantomes} fantôme(s) survivant(s) dans les calques de mouvement`);
      }
      const marqueurPresent = await page.evaluate((s) => document.querySelector(s) !== null, mode.marqueur);
      if (!marqueurPresent) {
        jugement.ok = false;
        const detail = `mode non atteint : ${mode.attendu} (${mode.marqueur}) n'est pas rendu`;
        jugement.raison = jugement.raison ? `${jugement.raison} ; ${detail}` : detail;
      }
      // Tâche 14, ronde de correction 1 : la même donnée ne doit jamais s'afficher deux fois sur
      // la tablette du bureau (bloc central ET pastille) — cf. `verifierPastilleSansRdv`.
      let sansDoublon = { ok: true, detail: '' };
      if (mode.nom === 'agenda' || mode.nom.startsWith('entretien')) {
        // Tâche 17 : le bloc de repli affiche le DÉTAIL de ce que la ligne de synthèse compte —
        // même règle, même contrôle, cf. `verifierSyntheseSansEntretien`.
        sansDoublon = mode.nom.startsWith('entretien')
          ? await verifierSyntheseSansEntretien(page, mode)
          : await verifierPastilleSansRdv(page, mode.evenementsInjecte?.[0]?.resume);
        if (!sansDoublon.ok) {
          jugement.ok = false;
          jugement.raison = jugement.raison ? `${jugement.raison} ; ${sansDoublon.detail}` : sansDoublon.detail;
        }
      }
      // Ce que le contenu DEMANDE : le cadre moins ce qu'il reste (le jeu avalé par `margin-top:
      // auto` sur `.xl`), plus ce qui dépasse quand il dépasse. Ronde de correction 1 : `jeu`
      // vaut `null` quand l'ancre `.corps > .xl` manque — la hauteur demandée est alors
      // INCONNUE, et un mode dont le budget n'a pas pu être mesuré est une faute, jamais un
      // « 585 px, reste 0 px » présenté comme conforme.
      const reste = r.marge < 0 ? r.marge : r.jeu;
      if (reste === null) {
        jugement.ok = false;
        const detail = 'budget non mesurable : `.corps > .xl` absent, le jeu restant est inconnu';
        jugement.raison = jugement.raison ? `${jugement.raison} ; ${detail}` : detail;
      }
      const hauteur = reste === null ? null : HAUTEUR - reste;
      budgets.push({ mode: mode.nom, hauteur, reste, cibles: r.cibles,
                     minCible: r.minCible, atteint: marqueurPresent,
                     clampes: r.clampes.map((c) => c.texte) });
      console.log(`  ${jugement.ok ? '✓' : '✗'} mode ${mode.nom} — hauteur demandée `
        + `${hauteur === null ? 'NON MESURABLE' : `${hauteur} px`} / `
        + `${HAUTEUR} px (reste ${reste === null ? '?' : `${reste} px`}), ${r.cibles} cible(s), plus petite `
        + `${r.minCible ?? 'aucune'} px${r.minCible === null ? '' : ` (plancher ${r.plancherMinCible} px)`}, pire contraste calculé `
        + `${r.pireContraste ? `${r.pireContraste.ratio}:1` : 'n/a'}`
        + `${r.animationsEnCours ? ', ⚠ une animation tournait encore à la mesure' : ''}`
        + `${r.clampes.length ? `, borné à 2 lignes (voulu) : ${r.clampes.map((c) => `« ${c.texte} »`).join(', ')}` : ''}`
        + `${mode.nom === 'agenda' && sansDoublon.ok ? ', pastille sans doublon du rendez-vous' : ''}`
        + `${mode.nom.startsWith('entretien') && sansDoublon.ok ? ', synthèse sans doublon de l\'entretien' : ''}`
        + `${jugement.ok ? '' : ` — ${jugement.raison}`}`);
      if (!jugement.ok) fautes++;
    }

    // Revue tâche 15 (I1) : le rail de progression, mesuré APRÈS la boucle des modes — il lui
    // faut la carte média à l'écran et plusieurs secondes d'horloge, deux choses qui n'ont rien à
    // faire au milieu d'un budget de hauteur.
    fautes += await verifierRailProgression(page, HA_URL, MODES.find((m) => m.nom === 'media'));

    // Tâche 10, step 3 du brief : le décompte des minuteurs doit DESCENDRE réellement, sans
    // injection — le tic d'une seconde câblé en tâche 8. Tâche 15 : il ne se mesure PLUS sur
    // `page` (dont l'horloge est figée, ce qui rendait le contrôle probabiliste — cf. son
    // docstring) mais sur une page dédiée à horloge réelle, qu'il ouvre et referme lui-même.
    fautes += await verifierDecompteMinuteur(nav, HA_URL, jetons, bundle);

    // Tâche 10 bis (arbitrage du propriétaire, 2026-08-03) : le réglage n'est plus un ÉTAT du
    // mode `minuteur` mais une VUE plein écran (`#minuteur`), au même titre que « Toute la
    // maison »/« Tâches » — il n'a donc plus sa place ici, dans la boucle des MODES. Il est
    // désormais mesuré comme telle, dans la boucle des VUES (cf. `VUES` dans
    // `verifierPagesReelles`, plus haut), avec les mêmes contrôles génériques (débordement,
    // cibles tactiles, contraste) que les deux autres sous-vues.

    // Carte média sur affiche intacte (refonte du 2026-10-23, `verifier-carte-media.mjs`) : les
    // deux modes qui la montrent, sur chacune des affiches d'essai. Les teintes se calculent
    // APRÈS la première peinture : on attend la carte teintée, puis la fin de son repeint.
    for (const mode of MODES.filter((m) => m.nom === 'media' || m.nom === 'cinema')) {
      const [entite, etat, attributs] = mode.etats.find((e) => e[2]?.entity_picture);
      for (const nom of AFFICHES_PNG.keys()) {
        await poserMode(page, HA_URL, mode);
        await injecter(page, [[entite, etat, {
          ...attributs, entity_picture: `/local/wallpanel/essai-affiche-${nom}.png` }]]);
        await page.waitForTimeout(ATTENTE_MODE_MS);
        const teintee = await attendreCarteTeintee(page);
        await attendreAnimationsFinies(page);
        const j = teintee ? jugerCarte(await mesurerCarteMedia(page, HAUTEUR))
          : { ok: false, reason: 'the card never showed its poster with ready tones' };
        if (!j.ok) fautes++;
        console.log(`  ${j.ok ? '✓' : '✗'} carte média, mode ${mode.nom}, affiche ${nom}${j.ok ? '' : ` — ${j.reason}`}`);
      }
    }

    // --- Point de mesure 5 : images par seconde, transition par transition ---
    // Chaque paire de modes CONSÉCUTIFS de `MODES` : on installe le premier, on laisse l'écran se
    // poser, puis on mesure pendant que le second prend sa place. La remise à zéro du premier
    // fait partie de la fenêtre mesurée — c'est bien ce qui se passe dans la maison : la
    // condition du mode A disparaît et celle du mode B apparaît.
    //
    // Tâche 10 : `repas` (ex-`previsions`)/`minuteur` se mesurent en cuisine, tâche 14 : `agenda`
    // au bureau, les six autres au salon (cf. `pageDuMode`) — l'ORDRE de `MODES` place les deux
    // modes cuisine adjacents en fin de tableau pour qu'un seul couple cuisine→cuisine (`repas` →
    // `minuteur`) soit un vrai morphing en place. `agenda`, seul mode bureau, encadré par des
    // modes salon/cuisine, ajoute nécessairement deux frontières de page de plus (`alerte` →
    // `agenda`, `agenda` → `repas`) — une paire qui change de page n'est PAS un vrai morphing en
    // place (aucune tablette ne passe du salon au bureau ou du bureau à la cuisine d'un geste) :
    // l'ignorer honnêtement vaut mieux qu'une mesure sans rapport avec un vrai écran.
    for (let i = 0; i + 1 < MODES.length; i++) {
      const depuis = MODES[i];
      const vers = MODES[i + 1];
      if (pageDuMode(depuis) !== pageDuMode(vers)) {
        console.log(`  · images/seconde ${depuis.nom} → ${vers.nom} : transition ignorée `
          + `(${pageDuMode(depuis)} → ${pageDuMode(vers)}, pages différentes — jamais un vrai `
          + 'morphing en place sur une tablette)');
        continue;
      }
      // REVUE FINALE : cette boucle ne pose QUE des états (`neutraliser` + `injecter`) — c'est ce
      // qui garde la fenêtre mesurée propre. Le mode `recette` ne s'atteint pas ainsi (il lui faut
      // une recette en cours, cf. `poserMode`) : mesurer cette paire chronométrerait une transition
      // qui n'a pas lieu, et le mode « depuis » serait lui-même faussé par la recette laissée en
      // cours. Ignorée en le DISANT, comme les paires qui changent de page.
      if (depuis.recetteReduite || vers.recetteReduite) {
        console.log(`  · images/seconde ${depuis.nom} → ${vers.nom} : transition ignorée `
          + '(le mode `recette` ne s\'atteint pas par une simple injection d\'états)');
        continue;
      }
      await poserMode(page, HA_URL, depuis);
      const m = await mesurerImagesParSeconde(page, async () => {
        await neutraliser(page);
        await injecter(page, vers.etats);
      });
      const fps = Math.round(m.fps * 10) / 10;
      cadences.push({ transition: `${depuis.nom} → ${vers.nom}`, fps, images: m.images,
                      ecoule: Math.round(m.ecoule) });
      const ok = fps >= 30;
      if (!ok) fautes++;
      console.log(`  ${ok ? '✓' : '✗'} images/seconde ${depuis.nom} → ${vers.nom} : ${fps} im/s `
        + `(${m.images} images en ${Math.round(m.ecoule)} ms, plancher 30)`);
    }

    if (erreursPage.length) {
      console.log(`  ✗ erreur(s) de page pendant la mesure des modes : ${erreursPage.join(' | ')}`);
      fautes++;
    }
  } catch (e) {
    console.log(`  ✗ exception pendant la mesure des modes : ${e.message}`);
    fautes++;
  } finally {
    await page.close();
    await ctx.close();
  }
  return { fautes, budgets, cadences, bandeau };
}
