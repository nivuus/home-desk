/** Checks of what moves with time: the progress rail, the timer countdown, animated numbers. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { HAUTEUR, LARGEUR } from './config.mjs';
import { ECHEANCES_MINUTEURS_MS } from './test-data.mjs';
import { poserInterceptions, urlPiece } from './session.mjs';
import {
  ATTENTE_MODE_MS, attendreEcranVivant, injecter, neutraliser, poserMode,
} from './page-driving.mjs';
import { ATTENTE_NOMBRE_MS, attendreNombre } from './banner-checks.mjs';

/** Revue tâche 15, constat I1 — LE RAIL AVANCE-T-IL VRAIMENT ? Le spec l'exige deux fois (« un
 *  rail fin qui AVANCE RÉELLEMENT, décompté côté navigateur entre deux mises à jour de
 *  `media_position` », puis « avance en continu ») et l'implémentation calculait `position /
 *  duree` au moment du rendu, sans jamais lire `media_position_updated_at` : le rail ne bougeait
 *  qu'au redessin, à partir d'une position que Home Assistant ne republie pas. Sans affiche — le
 *  cas YouTube, le plus fréquent ici — c'est pourtant lui, et lui seul, qui donne sa vie au bloc.
 *
 *  Deux mesures, et la seconde compte autant que la première :
 *   1. en lecture, `--progression` DOIT augmenter sans qu'aucun état ne soit poussé ;
 *   2. en pause, il DOIT se figer — un rail qui continue de courir pendant une pause ment.
 *  Aucune injection pendant l'échantillonnage : la position ne peut changer que si le navigateur
 *  la décompte.
 *
 *  ON ÉCHANTILLONNE, ON NE COMPARE PAS DEUX BORNES — défaut trouvé à l'exécution, pas supposé.
 *  Une simple différence début/fin est RACÉE : un redessin (l'horloge de 20 s, ou un état poussé
 *  par la vraie maison, qui continue de vivre pendant la mesure) recalcule l'ancre à partir de
 *  l'horloge MURALE, que ce contrôle fige par `setFixedTime` — le rail repart alors de sa
 *  position de base, et une lecture finale tombée juste après ressort LÉGÈREMENT INFÉRIEURE à la
 *  lecture initiale (observé : 0,49516 → 0,49436). Ce qu'on exige est donc « il monte quelque
 *  part dans la fenêtre » (au moins un couple consécutif croissant), et son inverse strict en
 *  pause (aucun). La VITESSE, elle, est déjà verrouillée à la seconde près, et sans course
 *  possible, par `tests/progression.test.ts`. */
const FENETRE_RAIL_MS = 4_500;   // ~4 tics du rail (PAS_PROGRESSION_MS = 1 s) : de la marge si un redessin en avale un
const ECHANTILLONS_RAIL = 12;

async function echantillonnerRail(page) {
  const valeurs = [];
  for (let i = 0; i < ECHANTILLONS_RAIL; i++) {
    valeurs.push(await page.evaluate(() => {
      const el = document.querySelector('.media .media-progression');
      return el ? Number.parseFloat(el.style.getPropertyValue('--progression')) : NaN;
    }));
    if (i < ECHANTILLONS_RAIL - 1) await page.waitForTimeout(FENETRE_RAIL_MS / ECHANTILLONS_RAIL);
  }
  return valeurs;
}

const croissances = (v) => v.filter((x, i) => i > 0 && x > v[i - 1]).length;

export async function verifierRailProgression(page, HA_URL, modeMedia) {
  await poserMode(page, HA_URL, modeMedia);
  const enLecture = await echantillonnerRail(page);
  if (!enLecture.every(Number.isFinite)) {
    console.log('  ✗ rail de progression — aucune carte média à l\'écran, ou `--progression` absente');
    return 1;
  }

  // Mise en pause : le lecteur QUI PORTE la progression passe à `paused`, mêmes attributs.
  await injecter(page, [['media_player.ytube_music_player', 'paused', modeMedia.etats[0][2]]]);
  await page.waitForTimeout(ATTENTE_MODE_MS);
  const enPause = await echantillonnerRail(page);

  const monte = croissances(enLecture);
  const monteEnPause = croissances(enPause);
  const problemes = [];
  if (monte === 0) {
    problemes.push(`en lecture, le rail N'AVANCE JAMAIS sur ${ECHANTILLONS_RAIL} relevés en `
      + `${FENETRE_RAIL_MS} ms, sans aucune injection : ${enLecture.join(' → ')}`);
  }
  if (monteEnPause > 0) {
    problemes.push(`en PAUSE, le rail continue d'avancer (${monteEnPause} fois) : ${enPause.join(' → ')}`);
  }
  const ok = problemes.length === 0;
  const arrondi = (v) => Math.round(v * 1e5) / 1e5;
  console.log(`  ${ok ? '✓' : '✗'} rail de progression — en lecture ${monte}/${ECHANTILLONS_RAIL - 1} `
    + `relevés consécutifs en hausse (${arrondi(Math.min(...enLecture))} → `
    + `${arrondi(Math.max(...enLecture))} sur ${FENETRE_RAIL_MS} ms, sans aucune injection) ; `
    + `en pause ${monteEnPause}/${ECHANTILLONS_RAIL - 1} (figé à ${arrondi(enPause[0])})`
    + `${ok ? '' : ` — ${problemes.join(' ; ')}`}`);
  return ok ? 0 : 1;
}

const FENETRE_DECOMPTE_MS = 4_500;   // même fenêtre que `verifierRailProgression`, même raison
const ECHANTILLONS_DECOMPTE = 12;

/** `mm:ss` ou `h:mm:ss` (`formaterRestant`, `src/minuteur.ts`) → secondes, pour comparer
 *  numériquement plutôt que lexicographiquement (une comparaison de chaînes ne trahirait un
 *  passage d'heure — ex. `59:58` vs `1:00:02` — que par accident). `NaN` sur toute valeur
 *  inattendue, jamais une exception : un relevé illisible doit rater EXPLICITEMENT la preuve de
 *  décroissance, pas planter le contrôle. */
function parseMmSs(txt) {
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(String(txt ?? '').trim());
  if (!m) return NaN;
  return m[3] !== undefined
    ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
    : Number(m[1]) * 60 + Number(m[2]);
}

const decroissances = (v) => v.filter((x, i) => i > 0 && x < v[i - 1]).length;

/** Nombre de baisses EXIGÉES sur la fenêtre. Sur horloge réelle, le tic descend une fois par
 *  seconde (`PAS_PROGRESSION_MS`, `demarrage.ts`) : une fenêtre de 4,5 s traverse quatre frontières
 *  de seconde, et les 12 relevés (un toutes les 375 ms) ne peuvent en manquer aucune. Exiger 3
 *  laisse donc une frontière entière de marge — assez pour absorber un ordonnancement malchanceux,
 *  trop peu pour laisser passer un tic mort (qui en produit zéro). */
const BAISSES_MIN_DECOMPTE = 3;

/** Tâche 15 — CE CONTRÔLE A SA PROPRE PAGE, À HORLOGE RÉELLE, ET IL EXIGE LA MONOTONIE.
 *
 *  Ce qu'il mesurait avant, et pourquoi c'était un tirage au sort (diagnostic d'intermittence du
 *  2026-08-03, `rapports/diagnostic-intermittence.md`). Il partageait la page des MODES, dont
 *  l'horloge est FIGÉE (`page.clock.setFixedTime`, indispensable au budget de hauteur : il faut la
 *  vue « jour » quelle que soit l'heure de lancement). Or le websocket, lui, reste RÉEL : chaque
 *  état poussé par la vraie maison — température, présence, n'importe quoi — rappelle `dessiner()`,
 *  qui RÉ-ANCRE `ancresMinuteurs` sur `restantPublie(e, Date.now())`. Sur une horloge figée, ce
 *  ré-ancrage recalcule exactement la valeur de DÉPART et efface d'un coup ce que le tic monotone
 *  (`performance.now`, jamais figé) avait fait descendre. Mesuré au `MutationObserver` : le tic
 *  écrivait bien 15 fois en 15 s, à la seconde près, mais les VALEURS faisaient des dents de scie
 *  (12:33, 12:32, 12:34, 12:34, 12:33, 12:34…) — 4 baisses en 15 s au lieu de 15. Sur une fenêtre
 *  de 4,5 s, l'espérance tombe à ~1,2 baisse : cinq exécutions réelles ont rendu 2, 2, 1, 1 et 1
 *  baisse sur 11 couples. Le contrôle passait donc en permanence à UN ÉVÉNEMENT de l'échec, et
 *  échouait pour de bon dès que le trafic de la maison se densifiait — « décompte figé, 0/11 »,
 *  sur un produit parfaitement sain. Un seuil dans le bruit ne mesure rien : il tire à pile ou
 *  face.
 *
 *  Le remède n'est pas une tolérance plus large, c'est de SUPPRIMER LA CAUSE. Une page dédiée,
 *  sans aucun trucage d'horloge (même patron que `ctxReel` dans `verifierPagesReelles`, et pour
 *  la même raison : une horloge truquée contamine ce qu'on croit mesurer) : le ré-ancrage y
 *  recalcule une valeur À JOUR, donc jamais supérieure à la précédente, exactement comme sur une
 *  tablette. Mesuré dans ces conditions : 10 baisses en 12 s, aucune remontée, monotone. On peut
 *  alors exiger ce que le produit doit vraiment tenir — **aucune remontée, et au moins
 *  `BAISSES_MIN_DECOMPTE` baisses** — au lieu de mendier « au moins une, quelque part ».
 *
 *  Prix payé, assumé : les échéances doivent être ancrées sur l'horloge du NAVIGATEUR
 *  (`ECHEANCES_MINUTEURS_MS`, calculées dans la page), et la vue de nuit devient atteignable — un
 *  contrôle lancé entre 23 h et 5 h tombe sur `rendreNuit`, qui n'affiche aucun minuteur. On
 *  réveille alors l'écran comme un doigt le ferait (`reveiller`, `demarrage.ts`), ce qui exerce au
 *  passage le chemin « minuteur en cours sur écran réveillé » (tâche 9). Le tic d'un décompte ne
 *  dépend d'aucune des mesures figées des MODES : rien ne l'obligeait à vivre sur leur page.
 *
 *  Le minuteur EN PAUSE (`data-minuteur="2"`) reste à un contrôle STRICT (zéro variation) :
 *  `restantAncre` ignore l'horloge pour une ancre figée (`a.fige`), donc un ré-ancrage relit la
 *  MÊME `remaining` HA à chaque fois — rien ne peut légitimement le faire bouger. */
export async function verifierDecompteMinuteur(nav, HA_URL, jetons, bundle) {
  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  await ctx.addInitScript((j) => { localStorage.setItem('hassTokens', JSON.stringify(j)); }, jetons);
  await poserInterceptions(ctx, bundle);
  const page = await ctx.newPage();
  const erreursPage = [];
  page.on('pageerror', (err) => erreursPage.push(err.message));

  try {
    await page.goto(urlPiece(HA_URL, 'cuisine', '?essai=1'), { waitUntil: 'load', timeout: 20000 });
    await page.waitForTimeout(3500);

    // LE RÉVEIL D'ABORD, `attendreEcranVivant` ENSUITE — l'ordre inverse est un faux échec
    // nocturne garanti, et c'est l'ordre qui avait été écrit en premier : `attendreEcranVivant`
    // exige `#app .corps`, que l'écran de nuit ne rend PAS (il rend `.nuit`, cf. `rendreNuit`).
    // Entre 23 h et 5 h, il aurait donc bouclé quinze secondes puis déclaré l'écran mort, sur une
    // cuisine parfaitement vivante. Trouvé en vérifiant ce chemin dans un vrai navigateur plutôt
    // qu'en le supposant.
    //
    // Entre 23 h et 5 h, l'écran de nuit est le rendu NORMAL (`momentDuJour` ne lit que l'heure,
    // jamais `sun.sun`, dans cette plage) et ne porte aucun minuteur : on le réveille exactement
    // comme un doigt (`@pointerdown` sur `.nuit`, cf. `reveiller` dans `demarrage.ts`), puis on
    // mesure sur l'écran réveillé — les 45 s de `RETOUR_MS` couvrent largement les ~6 s de relevé,
    // et le chemin « minuteur en cours sur écran réveillé » (tâche 9) est exercé au passage.
    const reveille = await page.evaluate(() => {
      const nuit = document.querySelector('.nuit');
      if (!nuit) return false;
      nuit.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      return true;
    });
    if (reveille) await page.waitForTimeout(ATTENTE_MODE_MS);

    if (!await attendreEcranVivant(page)) {
      console.log('  ✗ décompte minuteur — l\'écran de la cuisine ne devient pas vivant : rien à mesurer');
      return 1;
    }

    await neutraliser(page);
    // Échéances ancrées DANS LA PAGE, sur son propre `Date.now()` : c'est la seule horloge que
    // `restantPublie` (`src/minuteur.ts`) sait lire, et elle n'est pas truquée ici.
    await page.evaluate((decalages) => {
      const maintenant = Date.now();
      window.__injecter('timer.cuisine', 'active',
        { finishes_at: new Date(maintenant + decalages[0]).toISOString() });
      window.__injecter('input_text.minuteur_cuisine_nom', 'Pâtes', {});
      window.__injecter('timer.cuisine_2', 'active',
        { finishes_at: new Date(maintenant + decalages[1]).toISOString() });
      window.__injecter('input_text.minuteur_cuisine_2_nom', 'Four', {});
      window.__injecter('timer.cuisine_3', 'paused', { remaining: '0:03:20' });
      window.__injecter('input_text.minuteur_cuisine_3_nom', '', {});
    }, ECHEANCES_MINUTEURS_MS);
    await page.waitForTimeout(ATTENTE_MODE_MS);

    // Même discipline que le `marqueur` des MODES : on prouve qu'on mesure la bonne chose avant de
    // publier un chiffre sous son nom. Sans ça, un écran resté sur un autre mode rendrait
    // `$eval` en exception, donc « exception pendant la mesure » plutôt que le vrai diagnostic.
    if (!await page.evaluate(() => document.querySelector('.mn-temps[data-minuteur="0"]') !== null)) {
      console.log('  ✗ décompte minuteur — la liste des minuteurs n\'est pas rendue en cuisine '
        + '(mode non atteint) : aucun décompte à mesurer');
      return 1;
    }

    const brutMarche = [];
    const brutPause = [];
    for (let i = 0; i < ECHANTILLONS_DECOMPTE; i++) {
      brutMarche.push(await page.$eval('.mn-temps[data-minuteur="0"]', (n) => n.textContent));
      brutPause.push(await page.$eval('.mn-temps[data-minuteur="2"]', (n) => n.textContent));
      if (i < ECHANTILLONS_DECOMPTE - 1) await page.waitForTimeout(FENETRE_DECOMPTE_MS / ECHANTILLONS_DECOMPTE);
    }
    const marche = brutMarche.map(parseMmSs);

    const baisse = decroissances(marche);
    const remontees = marche.filter((x, i) => i > 0 && x > marche[i - 1]).length;
    const pauseBouge = brutPause.some((t) => t !== brutPause[0]);

    const problemes = [];
    if (marche.some((x) => Number.isNaN(x))) {
      problemes.push(`relevé illisible (format inattendu) parmi : ${brutMarche.join(' → ')}`);
    } else {
      // La monotonie d'abord : une remontée sur une horloge réelle n'est plus du bruit
      // d'échantillonnage, c'est un décompte qui REVIENT EN ARRIÈRE — un défaut à part entière.
      if (remontees > 0) {
        problemes.push(`décompte qui REMONTE ${remontees} fois sur une horloge réelle : `
          + `${brutMarche.join(' → ')}`);
      }
      if (baisse < BAISSES_MIN_DECOMPTE) {
        problemes.push(`décompte trop lent ou arrêté : ${baisse} baisse(s) sur `
          + `${ECHANTILLONS_DECOMPTE - 1} couples en ${FENETRE_DECOMPTE_MS} ms, `
          + `${BAISSES_MIN_DECOMPTE} exigées (le tic vaut 1 s) : ${brutMarche.join(' → ')}`);
      }
    }
    if (pauseBouge) {
      problemes.push(`minuteur en pause qui bouge : ${brutPause.join(' → ')}`);
    }
    if (erreursPage.length) {
      problemes.push(`erreur(s) de page : ${erreursPage.join(' | ')}`);
    }
    const ok = problemes.length === 0;
    console.log(`  ${ok ? '✓' : '✗'} décompte minuteur (page dédiée, horloge RÉELLE`
      + `${reveille ? ', écran de nuit réveillé' : ''}) — ${baisse} baisse(s) et ${remontees} `
      + `remontée(s) sur ${ECHANTILLONS_DECOMPTE - 1} couples `
      + `(${brutMarche[0]} → ${brutMarche[brutMarche.length - 1]} sur ${FENETRE_DECOMPTE_MS} ms, `
      + `sans aucune injection ; exigé : 0 remontée et ≥ ${BAISSES_MIN_DECOMPTE} baisses) ; `
      + `en pause figé à « ${brutPause[0]} »${ok ? '' : ` — ${problemes.join(' ; ')}`}`);
    return ok ? 0 : 1;
  } catch (e) {
    console.log(`  ✗ décompte minuteur — exception : ${e.message}`);
    return 1;
  } finally {
    await ctx.close();
  }
}

export async function verifierNombresAnimes(page) {
  let leve = null;
  for (const t of [18, 19, 20]) {
    try {
      await injecter(page, [['weather.maison', 'cloudy', { temperature: t }]]);
    } catch (e) {
      leve = `${t}° : ${String(e.message).split('\n')[0]}`;
      break;
    }
    await page.waitForTimeout(ATTENTE_NOMBRE_MS);
  }
  let affiche = null;
  if (!leve) {
    try {
      affiche = await attendreNombre(page, '20°');
    } catch (e) {
      // Un `forcerRedessin` qui lève pendant l'attente est le MÊME défaut, une trame plus tard :
      // le rendu est cassé pour de bon.
      leve = `redessin forcé : ${String(e.message).split('\n')[0]}`;
    }
  }

  const problemes = [];
  if (leve) problemes.push(`le redessin a LEVÉ — ${leve}`);
  else if (affiche !== '20°') problemes.push(`le bandeau affiche « ${affiche} » au lieu de « 20° »`);
  // Tâche 15 : ce que ce contrôle protège vraiment — le redessin qui lève et fige l'écran pour de
  // bon — reste exercé quel que soit le niveau de mouvement : les trois injections et leurs
  // redessins ont bien lieu, et le rôle `chiffre` du moteur (tâche 5) est gouverné par SON SEUL
  // garde (`estMasquee()`, page masquée/`prefers-reduced-motion`) — contrairement à l'ancienne
  // `animerNombres`, qu'un niveau `aucun` coupait. Depuis la tâche 1 du chantier grammaire, il
  // n'existe plus de dégradation par mesure de cadence du tout : le niveau est fixé une fois pour
  // toutes au montage (`niveauDemande`, `src/mouvement.ts`) — rien à rapporter ici, il n'y a plus
  // rien qui bouge en cours de route.
  const ok = problemes.length === 0;
  console.log(`  ${ok ? '✓' : '✗'} chiffres animés — 3 températures extérieures successives, un `
    + `redessin entre chaque`
    + `${ok ? ` : le bandeau suit jusqu'à « ${affiche} », aucun rendu en échec` : ` — ${problemes.join(' ; ')}`}`);
  return ok ? 0 : 1;
}
