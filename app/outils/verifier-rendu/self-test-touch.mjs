/** The self-test of the touch gesture and of the instant contact feedback. Part of `outils/verifier-rendu.mjs`, the entry point. */
import esbuild from 'esbuild';
import { HAUTEUR, LARGEUR, SRC_APP } from './config.mjs';
import { bundlerApplication } from './session.mjs';

// --- Contrôle tactile (tâche 15) : la jauge suit-elle vraiment le doigt ? ------------------
//
// POURQUOI ce contrôle existe, distinct de tout le reste du fichier : un après-midi entier
// passé par le propriétaire à essayer de régler la luminosité au doigt, en échec sur quatre
// essais, pendant que les 185 tests unitaires ET ce vérificateur (dans son état d'avant cette
// tâche) déclaraient tout conforme. Trois causes cumulées, dont la plus profonde : le WebView de
// la tablette émet PLUSIEURS `pointerdown` au cours d'un même glissement physique (un seul doigt,
// posé une seule fois — vérifié sur les relevés d'appels de service du 2026-08-02, pas supposé).
// `createGesture` (`geste.ts`) s'en protège par une garde : un `pointerdown` supplémentaire pendant
// un geste déjà en cours est ignoré, pour ne jamais réinitialiser le point de référence
// (`xDepart`/`valeurDepart`) en cours de route.
//
// Aucun filet existant ne pouvait voir ça : jsdom (129 tests unitaires du projet) ne simule
// aucun geste tactile réel, et ce vérificateur, jusqu'ici, ne pilotait qu'une souris (`page.click`
// implicite des tests Playwright classiques — jamais utilisé ici non plus, en fait : ce fichier
// n'avait *jamais* posé le doigt sur une tuile avant cette tâche). Un contrôle qui se contenterait
// de compter les appels de service serait lui aussi passé à côté du défaut du jour : le geste
// cassé envoyait bien des commandes, juste toutes à la même valeur (ou une valeur incohérente
// avec l'amplitude parcourue) — c'est la VALEUR réglée, pas le nombre d'appels, qui doit être
// vérifiée.
//
// Choix d'architecture : un vrai Chromium (`hasTouch: true`, gestes tactiles envoyés via
// `Input.dispatchTouchEvent` du protocole CDP — la même API qui pilote un vrai doigt, pas des
// `PointerEvent` fabriqués à la main dans `page.evaluate`), mais sur des FIXTURES en mémoire
// (même esprit que `autoTest` ci-dessus : « aucun réseau ni fichier touché »), pas sur les pages
// déployées de `verifierPagesReelles`. Un glissement réel sur une VRAIE tuile de la maison
// appellerait un VRAI service Home Assistant (`light.turn_on`, `cover.set_cover_position`...) à
// chaque exécution de routine de ce script — inacceptable sur une maison habitée. Les fixtures
// bundlent en revanche `geste.ts`/`jauge.ts`/`etat.ts` TELS QUELS depuis `SRC_APP` (via esbuild,
// déjà une dépendance de dev du projet) : c'est le vrai code défendu qui est exercé, jamais une
// réécriture séparée qui pourrait dériver de lui sans qu'on s'en aperçoive.
const TUILE_LARGEUR = 160;   // même convention que `tests/geste-aides.ts` (fonction `tuile()`)
const TUILE_HAUTEUR = 64;
const TUILE_GAUCHE = 20;
const TUILE_HAUT = 20;
const TUILE_Y = TUILE_HAUT + TUILE_HAUTEUR / 2;
const SERRURE_HAUT = TUILE_HAUT + TUILE_HAUTEUR + 20;
const SERRURE_Y = SERRURE_HAUT + TUILE_HAUTEUR / 2;

/** Bundle `createGesture` (`geste.ts`) et `Etat` (`etat.ts`) EN MÉMOIRE depuis `SRC_APP` — jamais
 *  écrit sur disque (`write: false`), jamais un import direct de ces `.ts` par ce script `.mjs`
 *  (Node ne saurait pas les charger sans transpilation). `jauge.ts` est entraîné dans le bundle
 *  par l'import réel de `geste.ts` (pas listé ici séparément) : c'est le graphe d'imports RÉEL du
 *  projet qui décide, pas une liste maintenue à la main qui pourrait oublier un fichier. */
async function bundlerGeste() {
  const resultat = await esbuild.build({
    stdin: {
      contents: `export { createGesture } from './geste.ts'; export { Etat } from './etat.ts';`,
      resolveDir: SRC_APP,
      loader: 'ts',
    },
    bundle: true, write: false, format: 'iife', globalName: 'GesteModule', target: 'es2020',
  });
  return resultat.outputFiles[0].text;
}

/** Gabarit de fixture : une tuile À jauge (`#tuile`, ex. « Lumières ») et une tuile SANS jauge
 *  (`#serrure`, même dispatcher `createGesture`, mais `descripteurJauge` y rend `null` puisque
 *  `lock.*` n'est reconnu par aucun des quatre domaines de `jauge.ts`) — les deux branches réelles
 *  du `if (!d)` dans `geste.ts`, sur la même page. */
function fixtureGeste(codeBundle) {
  return `<!doctype html><html><body>
    <div id="tuile" class="commande jauge"
         style="position:absolute;left:${TUILE_GAUCHE}px;top:${TUILE_HAUT}px;
                width:${TUILE_LARGEUR}px;height:${TUILE_HAUTEUR}px;touch-action:none;"></div>
    <div id="serrure" class="commande"
         style="position:absolute;left:${TUILE_GAUCHE}px;top:${SERRURE_HAUT}px;
                width:${TUILE_LARGEUR}px;height:${TUILE_HAUTEUR}px;touch-action:none;"></div>
    <script>${codeBundle}</script>
  </body></html>`;
}

/** Câble le bundle réel sur la fixture : `light.lumiere_salon` (à jauge) et
 *  `lock.aqara_smart_lock_u200_lite` (sans jauge, entité réelle de la maison, cf. CLAUDE.md) —
 *  deux identifiants réels du projet, pas des noms inventés. `window.__appels` recueille les VRAIS
 *  appels de service (la valeur envoyée, pas seulement leur nombre) ; `window.__bascules` compte
 *  les appels à `surBascule`, le callback d'appui simple. */
async function pageGeste(ctx, codeBundle, etatTuile) {
  const page = await ctx.newPage();
  await page.setContent(fixtureGeste(codeBundle));
  await page.evaluate((etatTuile) => {
    window.__appels = [];
    window.__bascules = 0;
    const cx = { appelerService: (d, s, donnees) => window.__appels.push([d, s, donnees]) };
    const etat = {
      estUtilisable: () => true,
      lire: (id) => (id === 'light.lumiere_salon' ? etatTuile : { etat: 'locked', attributs: {} }),
    };
    const geste = window.GesteModule.createGesture(etat, cx, () => false);
    document.getElementById('tuile').addEventListener('pointerdown', (ev) =>
      geste(ev, 'light.lumiere_salon', () => { window.__bascules++; }));
    document.getElementById('serrure').addEventListener('pointerdown', (ev) =>
      geste(ev, 'lock.aqara_smart_lock_u200_lite', () => { window.__bascules++; }));
  }, etatTuile);
  return page;
}

/** Glissement RÉEL, protocole CDP (`Input.dispatchTouchEvent`, la même API que pour un vrai
 *  doigt) — AVEC un contact fantôme injecté à mi-course, à quelques pixels du contact réel : la
 *  reproduction fidèle de « le WebView émet plusieurs pointerdown au cours d'un même glissement »
 *  (docstring de tête), pas un cas d'école ajouté à part. C'est ce fantôme qui fait la différence
 *  entre un contrôle qui aurait pu rester vert sur le défaut du jour et un qui rougit vraiment :
 *  sans lui, un seul contact continu ne réexerce jamais la garde anti-redémarrage. */
async function glisserAvecFantome(cdp, y, xDepart, xIntermediaire, xFinal) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xDepart, y, id: 0 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: xIntermediaire, y, id: 0 }] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: xIntermediaire, y, id: 0 }, { x: xIntermediaire + 3, y: y + 1, id: 1 }],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: xFinal, y, id: 0 }, { x: xIntermediaire + 3, y: y + 1, id: 1 }],
  });
  // Les deux contacts se terminent ENSEMBLE (relevé du doigt) : la libération d'un seul des deux
  // points d'une paire active s'est révélée ambiguë à l'usage (constaté à l'exécution en
  // construisant ce contrôle) — terminer les deux d'un coup evite toute hypothèse non vérifiée
  // sur cette sémantique-là du protocole.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Un appui simple : contact puis relâchement immédiat, sans mouvement — sous le seuil de
 *  glissement par construction (aucun déplacement du tout). */
async function tap(cdp, x, y) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

export async function autoTestTactile(nav) {
  console.log("Auto-test tactile — la jauge suit-elle vraiment le doigt (pas seulement « une commande est-elle partie ») :");
  const codeBundle = await bundlerGeste();
  const ctx = await nav.newContext({ viewport: { width: 343, height: 585 }, hasTouch: true });
  let echecs = 0;

  const cas = async (nom, verifier) => {
    const { ok, detail } = await verifier();
    console.log(`  ${ok ? '✓' : '✗'} ${nom}${detail ? ` — ${detail}` : ''}`);
    if (!ok) echecs++;
  };

  // A. Glissement vers la DROITE sur une lumière éteinte (0 %) : la valeur doit monter, d'une
  // amplitude cohérente avec les ~90 px parcourus sur une tuile de 160 px (dx/largeur × plage).
  await cas('glissement à droite augmente la valeur, amplitude cohérente', async () => {
    const page = await pageGeste(ctx, codeBundle,
      { etat: 'off', attributs: { supported_color_modes: ['hs'], brightness: 0 } });
    const cdp = await ctx.newCDPSession(page);
    await glisserAvecFantome(cdp, TUILE_Y, TUILE_GAUCHE + 15, TUILE_GAUCHE + 35, TUILE_GAUCHE + 105);
    const appels = await page.evaluate(() => window.__appels);
    await page.close();
    const v = appels.at(-1)?.[2]?.brightness_pct;
    const attendu = Math.round((90 / TUILE_LARGEUR) * 99);   // 0 % de départ, plage 1–100
    const ok = typeof v === 'number' && v > 0 && Math.abs(v - attendu) <= 5;
    return { ok, detail: `valeur finale ${v}%, attendue ~${attendu}% (${JSON.stringify(appels)})` };
  });

  // B. Glissement vers la GAUCHE sur une lumière à 90 % : la valeur doit descendre, même
  // exigence d'amplitude cohérente, symétrique du cas A.
  await cas('glissement à gauche diminue la valeur, amplitude cohérente', async () => {
    const page = await pageGeste(ctx, codeBundle,
      { etat: 'on', attributs: { supported_color_modes: ['hs'], brightness: Math.round(0.9 * 255) } });
    const cdp = await ctx.newCDPSession(page);
    await glisserAvecFantome(cdp, TUILE_Y, TUILE_GAUCHE + 145, TUILE_GAUCHE + 125, TUILE_GAUCHE + 55);
    const appels = await page.evaluate(() => window.__appels);
    await page.close();
    const v = appels.at(-1)?.[2]?.brightness_pct;
    const depart = 90;
    const attendu = Math.round(depart - (90 / TUILE_LARGEUR) * 99);
    const ok = typeof v === 'number' && v < depart && Math.abs(v - attendu) <= 5;
    return { ok, detail: `valeur finale ${v}%, attendue ~${attendu}% (départ ${depart}%)` };
  });

  // C. Glissement sur une tuile SANS jauge (serrure) : aucun réglage, un seul basculement —
  // immédiat, comme avant la tâche 13 (cf. `geste.ts`, branche `if (!d)`).
  await cas("glissement sur une tuile sans jauge ne règle rien, seul l'appui bascule", async () => {
    const page = await pageGeste(ctx, codeBundle,
      { etat: 'off', attributs: { supported_color_modes: ['hs'], brightness: 0 } });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: TUILE_GAUCHE + 15, y: SERRURE_Y, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: TUILE_GAUCHE + 140, y: SERRURE_Y, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const appels = await page.evaluate(() => window.__appels);
    const bascules = await page.evaluate(() => window.__bascules);
    await page.close();
    const ok = appels.length === 0 && bascules === 1;
    return { ok, detail: `${appels.length} appel(s) de réglage, ${bascules} basculement(s) (attendu 0 / 1)` };
  });

  // D. Appui simple (sans déplacement) sur une tuile À jauge : bascule toujours, aucun réglage —
  // condition non négociable du brief (« un simple appui continue de basculer »).
  await cas('appui simple sur une tuile à jauge bascule, sans déclencher de réglage', async () => {
    const page = await pageGeste(ctx, codeBundle,
      { etat: 'off', attributs: { supported_color_modes: ['hs'], brightness: 0 } });
    const cdp = await ctx.newCDPSession(page);
    await tap(cdp, TUILE_GAUCHE + 15, TUILE_Y);
    const appels = await page.evaluate(() => window.__appels);
    const bascules = await page.evaluate(() => window.__bascules);
    await page.close();
    const ok = appels.length === 0 && bascules === 1;
    return { ok, detail: `${appels.length} appel(s) de réglage, ${bascules} basculement(s) (attendu 0 / 1)` };
  });

  await ctx.close();
  console.log('');
  if (echecs) {
    console.error(`${echecs} cas d'auto-test tactile non détecté(s) comme attendu : la jauge ne suit pas fidèlement le doigt.`);
    return 1;
  }
  console.log('Auto-test tactile réussi : direction, amplitude, absence de réglage sans jauge et appui simple sont '
    + 'tous vérifiés par un vrai geste tactile (CDP), contact fantôme compris — pas seulement un décompte d\'appels.');
  return 0;
}

// --- Revue tâche 15 (I4) : le retour au contact est-il RÉELLEMENT instantané ? --------------
//
// C'est LA contrainte fondatrice du projet : ce projet existe parce que le propriétaire croyait
// ses appuis ignorés. Elle a déjà été cassée une fois en silence — à la tâche 10, un bloc CSS de
// mouvement (`.mvt-complet .commande`, spécificité 0-2-0) déclaré TROIS LIGNES trop bas
// l'emportait sur `.commande:active` (0-2-0 aussi) pour la propriété `transition` : un appui
// glissait sur 0,2 à 0,3 s au lieu de sauter, en `complet` (le défaut) ET en `aucun` (censé être
// le plus prudent des trois).
//
// Elle n'était protégée que par un test qui LIT L'ORDRE DES RÈGLES dans `base.css`
// (`tests/mouvement.test.ts`). Ce test garde son intérêt (il rougit vite, sans navigateur), mais
// jsdom ne calcule aucune cascade : ici, on demande au moteur de rendu la `transition-duration`
// EFFECTIVE, l'élément réellement enfoncé — un défaut de spécificité qu'un test qui lit du texte
// ne peut par construction pas voir.
//
// Tâche 8 (moteur de mouvement) : il n'y a plus « les trois niveaux » à boucler. `transform` et
// `opacity` sont désormais animés par le moteur via la Web Animations API, jamais par une
// transition CSS — la cascade de `.commande`/`.commande:active` ne dépend donc plus du tout d'une
// classe `mvt-*` posée sur `#app` (retirées de `base.css` cette même tâche) : il n'existe plus
// qu'UNE cascade à mesurer, pas trois variantes. `NIVEAUX_MOUVEMENT`/la boucle par niveau ont
// disparu avec elle — garder une boucle qui pose des classes que plus aucune règle ne lit aurait
// fait passer ce contrôle sans plus rien exercer de réel.
//
// Sur une FIXTURE et jamais sur une page réelle : appuyer sur une vraie tuile de la maison
// appellerait un vrai service Home Assistant (`light.turn_on`, `cover.set_cover_position`…) à
// chaque exécution de routine — inacceptable sur une maison habitée, et rédhibitoire à 2 h du
// matin. La fixture porte en revanche la VRAIE feuille de style, bundlée depuis `src/` par le
// même esbuild que l'application (`bundlerApplication`) : c'est bien la cascade défendue qui est
// mesurée, pas une réécriture. Aucun écouteur JS n'y est posé, donc l'appui ne déclenche rien.

function fixtureContact(css) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
    <body><div id="app" class="m3" style="width:${LARGEUR}px;height:${HAUTEUR}px;">
      <div class="corps">
        <div class="commandes">
          <div class="commande" id="tuile"><div><div class="t">Lumières</div></div></div>
        </div>
      </div>
    </div></body></html>`;
}

/** Toutes les durées déclarées valent-elles zéro ? `transition-duration` rend une liste
 *  (« 0s, 0s, 0s ») : une seule valeur non nulle suffit à faire glisser le retour. */
const toutesNulles = (duree) =>
  String(duree).split(',').every((d) => parseFloat(d) === 0);

export async function autoTestContactInstantane(nav) {
  console.log('Auto-test du retour au contact — `transition-duration` EFFECTIVE lue dans le moteur '
    + 'de rendu (jamais un ordre de règles dans un fichier) :');
  const { css } = await bundlerApplication();
  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  const page = await ctx.newPage();
  await page.setContent(fixtureContact(css));
  const cdp = await ctx.newCDPSession(page);
  const boite = await page.evaluate(() => {
    const r = document.getElementById('tuile').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });

  let echecs = 0;
  try {
    // AU REPOS d'abord — la contre-épreuve sans laquelle tout ce contrôle serait creux : si la
    // feuille de style ne s'appliquait pas (mauvais sélecteur, CSS non chargé), les durées
    // seraient nulles PARTOUT et le contrôle passerait en ne mesurant rien. La tuile garde au
    // repos ses transitions de `background`/`border-radius` (`.commande`, `base.css`) : c'est
    // seulement le CONTACT qui doit être instantané.
    const repos = await page.evaluate(() => {
      const el = document.getElementById('tuile');
      return { duree: getComputedStyle(el).transitionDuration };
    });

    // Doigt posé, et MAINTENU pendant la lecture : `:active` ne se simule pas depuis le JS.
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: boite.x, y: boite.y, button: 'left', clickCount: 1,
    });
    const actif = await page.evaluate(() => {
      const el = document.getElementById('tuile');
      return {
        matche: el.matches(':active'),
        duree: getComputedStyle(el).transitionDuration,
        proprietes: getComputedStyle(el).transitionProperty,
        // La couche d'état (`::after`, l'accusé de réception peint au contact) doit sauter
        // elle aussi : c'est ELLE que l'œil voit en premier.
        dureeCouche: getComputedStyle(el, '::after').transitionDuration,
      };
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: boite.x, y: boite.y, button: 'left', clickCount: 1,
    });

    const problemes = [];
    if (!actif.matche) problemes.push('la tuile n\'est pas passée en :active — mesure sans valeur');
    if (toutesNulles(repos.duree)) {
      problemes.push(`AU REPOS la durée est déjà nulle (${repos.duree}) : la feuille de style ne `
        + 's\'applique pas, ce contrôle ne mesure rien');
    }
    if (!toutesNulles(actif.duree)) {
      problemes.push(`transition-duration AU CONTACT = ${actif.duree} (sur ${actif.proprietes}) `
        + '— le retour glisse au lieu de sauter');
    }
    if (!toutesNulles(actif.dureeCouche)) {
      problemes.push(`couche d'état ::after au contact = ${actif.dureeCouche}`);
    }
    const ok = problemes.length === 0;
    if (!ok) echecs++;
    console.log(`  ${ok ? '✓' : '✗'} .commande:active — durée ${actif.duree} `
      + `(couche ::after ${actif.dureeCouche} ; au repos ${repos.duree}, non nulle comme attendu)`
      + `${ok ? '' : ` — ${problemes.join(' ; ')}`}`);
  } finally {
    await page.close();
    await ctx.close();
  }

  console.log('');
  if (echecs) {
    console.error('le retour au contact n\'est PAS instantané : la contrainte fondatrice du '
      + 'projet est cassée.');
    return 1;
  }
  console.log('Auto-test du retour au contact réussi : la tuile enfoncée a une `transition-duration` '
    + 'effective nulle — couche d\'état comprise — alors qu\'elle est non nulle au repos (preuve que '
    + 'la feuille de style est bien appliquée et que la mesure a un sens).');
  return 0;
}
