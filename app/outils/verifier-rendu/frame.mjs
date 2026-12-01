/** The frame height in the tablets' engine without `dvh`, self-tested and measured on the real pages. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { HAUTEUR, LARGEUR } from './config.mjs';
import {
  bundlerApplication, poserInterceptions, simulerMoteurSansDvh, urlPiece,
} from './session.mjs';

// --- Tâche 18 : le cadre remplit-il l'écran DANS UN MOTEUR SANS `dvh` ? ---------------------
//
// LE DÉFAUT RÉEL, resté invisible dix-sept tâches durant. `#app { height: 100dvh }` était déclaré
// sans repli. En Chrome 100 (cuisine et salon, cf. `simulerMoteurSansDvh`) la déclaration est
// jetée, `height` retombe à `auto`, `#app` prend la hauteur de son CONTENU, et `.xl
// { margin-top: auto }` n'a plus aucun espace à absorber : le bouton « Toute la maison » flotte
// au milieu au lieu d'être ancré en bas. Mesuré sur les pages déployées, cadre 343×585 : le haut
// de `.xl` tombait à 417,7 px en cuisine et 502,9 px au salon, contre 510,9 px au bureau (Chrome
// 119, seul écran où `dvh` existe). Rien ne le signalait : `html, body { overflow: hidden }` ne
// produit aucune barre de défilement, aucun débordement, aucun texte tronqué — les quatre familles
// de défauts que ce fichier savait voir. Il n'y avait que du vide, et le vide ne rougit pas.
//
// CE QUE CE CONTRÔLE EXIGE, en permanence et dans les DEUX moteurs : `#app` occupe exactement la
// hauteur du viewport de mise en page (`document.documentElement.clientHeight`), le document ne
// déborde pas sous la zone visible, et `.xl` est ancré à son pied. Trois conditions, parce que la
// correction naïve (`height: 100vh` en repli) réparerait la première en cassant la deuxième si le
// WebView devait mesurer `vh` plus grand que sa zone visible — remplacer un bouton qui flotte par
// un bas d'écran rogné EN SILENCE (`overflow: hidden`) serait pire que le défaut d'origine.
//
// LA CONTRE-ÉPREUVE FAIT PARTIE DU CONTRÔLE. Le même contrôle tourne sur une feuille de style où
// la correction est neutralisée et la règle historique remise (`html, body { height: auto }` +
// `#app { height: 100dvh }`) : elle DOIT passer avec `dvh` et ÉCHOUER sans. Sans elle, ce contrôle
// pourrait très bien ne rien mesurer du tout (feuille non appliquée, sélecteur manqué, simulation
// sans effet) en restant vert — l'angle mort qu'il est précisément censé fermer.

/** Fixture volontairement SANS hauteur en ligne sur `#app` — tout l'objet du contrôle est la
 *  hauteur que la feuille de style lui donne (ou ne lui donne pas). Le squelette reprend celui des
 *  pages réellement servies (`config/www/wallpanel/*.html` : `<div id="app" data-piece class="m3">`,
 *  même `<meta name="viewport">`), et le contenu reste volontairement court : c'est un contenu qui
 *  NE REMPLIT PAS l'écran qui révèle un cadre sans hauteur, jamais un contenu qui déborde. */
function fixtureCadre(css) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
    <style>${css}</style></head>
    <body><div id="app" data-piece="cuisine" class="m3">
      <div class="cap"><div class="gauche"><div class="heure">14:00</div></div></div>
      <div class="corps">
        <div class="commandes"><div class="commande"><div><div class="t">Lumières</div></div></div></div>
        <div class="xl">Toute la maison</div>
      </div>
    </div></body></html>`;
}

/** Neutralise la correction et remet la règle d'avant la tâche 18, pour la contre-épreuve. Ajoutée
 *  EN FIN de feuille : même spécificité, dernière déclarée, donc c'est elle qui l'emporte — y
 *  compris en cassant la chaîne `html, body { height: 100% }` dont dépend un `#app { height: 100% }`
 *  (sans hauteur définie sur l'ancêtre, un pourcentage retombe sur `auto`). */
const CSS_HISTORIQUE = '\nhtml, body { height: auto; }\n#app { height: 100dvh; }\n';

/** Exécutée CÔTÉ NAVIGATEUR. `clientHeight` de `documentElement` est le viewport de MISE EN PAGE
 *  (le bloc conteneur initial), c'est-à-dire la boîte dans laquelle le moteur compose et peint —
 *  la référence exacte de la question posée, et la seule qui ne dépende ni de la version du moteur
 *  ni du support de `dvh`. */
function mesurerCadre() {
  const app = document.getElementById('app');
  if (!app) return { erreur: 'aucun #app dans le DOM' };
  const cadre = app.getBoundingClientRect();
  const corps = app.querySelector('.corps');
  const xl = app.querySelector('.xl');
  const rxl = xl ? xl.getBoundingClientRect() : null;
  return {
    hauteurApp: +cadre.height.toFixed(1),
    viewport: document.documentElement.clientHeight,
    hauteurCalculee: getComputedStyle(app).height,
    // Ce que le document réclame en plus de la zone visible : > 0 = du contenu est rogné en
    // silence par `html, body { overflow: hidden }`.
    debord: +(document.documentElement.scrollHeight - document.documentElement.clientHeight).toFixed(1),
    xlHaut: rxl ? +rxl.top.toFixed(1) : null,
    xlBas: rxl ? +rxl.bottom.toFixed(1) : null,
    // Le pied attendu de `.xl` : le bas du viewport moins le rembourrage bas de `.corps`, lu dans
    // le moteur plutôt que recopié en dur (il a déjà changé une fois).
    piedAttendu: corps
      ? +(document.documentElement.clientHeight - parseFloat(getComputedStyle(corps).paddingBottom)).toFixed(1)
      : null,
  };
}

/** Verdict commun à la fixture et aux pages réelles : une liste de reproches, vide si tout va bien.
 *  `.xl` n'est exigé ancré que s'il est présent — l'écran de nuit n'en a pas, et ce n'est pas un
 *  défaut. La hauteur, elle, est exigée dans tous les cas. */
function jugerCadre(m, { exigerXl = true } = {}) {
  if (m.erreur) return [m.erreur];
  const problemes = [];
  if (Math.abs(m.hauteurApp - m.viewport) > 1) {
    problemes.push(`#app fait ${m.hauteurApp} px pour un viewport de ${m.viewport} px `
      + `(height calculée : ${m.hauteurCalculee}) — le cadre ne réclame pas l'écran`);
  }
  if (m.debord > 1) {
    problemes.push(`le document déborde de ${m.debord} px sous la zone visible — rogné en silence `
      + 'par `html, body { overflow: hidden }`');
  }
  if (exigerXl) {
    if (m.xlBas === null) problemes.push('aucun `.xl` dans le rendu — mesure sans valeur');
    else if (Math.abs(m.xlBas - m.piedAttendu) > 1) {
      problemes.push(`.xl s'arrête à ${m.xlBas} px au lieu de ${m.piedAttendu} px `
        + `(haut à ${m.xlHaut} px) — le bouton flotte au lieu d'être ancré en bas`);
    }
  }
  return problemes;
}

const MOTEURS = [
  { nom: 'Chrome 119 (bureau) — `dvh` reconnu', sansDvh: false },
  { nom: 'Chrome 100 (cuisine, salon) — `dvh` inconnu', sansDvh: true },
];

export async function autoTestCadre(nav) {
  console.log('Auto-test du cadre — `#app` occupe-t-il la hauteur du viewport dans les DEUX moteurs '
    + 'des tablettes (la vraie feuille de style, et la règle historique en contre-épreuve) :');
  const { css } = await bundlerApplication();
  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  let echecs = 0;
  const feuilles = [
    { nom: 'feuille actuelle', css, doitPasser: () => true },
    // Doit passer AVEC `dvh` (c'est pourquoi le bureau n'a jamais rien montré) et échouer SANS.
    { nom: 'règle d\'avant la tâche 18 (`height: 100dvh` seule)', css: css + CSS_HISTORIQUE,
      doitPasser: (moteur) => !moteur.sansDvh },
  ];
  for (const f of feuilles) {
    for (const moteur of MOTEURS) {
      const page = await ctx.newPage();
      await page.setContent(fixtureCadre(moteur.sansDvh ? simulerMoteurSansDvh(f.css) : f.css));
      const m = await page.evaluate(mesurerCadre);
      await page.close();
      const problemes = jugerCadre(m);
      const attendu = f.doitPasser(moteur);
      const reussi = (problemes.length === 0) === attendu;
      if (!reussi) echecs++;
      console.log(`  ${reussi ? '✓' : '✗'} ${f.nom} / ${moteur.nom} — attendu : ${attendu ? 'conforme' : 'DÉTECTÉ EN FAUTE'}`);
      console.log(`      #app ${m.hauteurApp} px (calculée ${m.hauteurCalculee}) pour ${m.viewport} px de `
        + `viewport ; .xl ${m.xlHaut} → ${m.xlBas} (pied attendu ${m.piedAttendu}) ; débord ${m.debord} px`
        + `${problemes.length ? ` ; reproches : ${problemes.join(' ; ')}` : ''}`);
    }
  }
  await ctx.close();
  console.log('');
  if (echecs) {
    console.error(`${echecs} cas de cadre non jugé(s) comme attendu : le contrôle de hauteur a un angle mort.`);
    return 1;
  }
  console.log('Auto-test du cadre réussi : la feuille actuelle remplit l\'écran dans les deux moteurs, '
    + 'et la règle historique — verte avec `dvh`, donc invisible au bureau — est bien attrapée sans lui.');
  return 0;
}

/** Le même contrôle sur les VRAIES pages, servies par HA avec le vrai contenu, dans le moteur des
 *  deux tablettes en Chrome 100. La fixture ci-dessus prouve la règle CSS ; ceci prouve qu'aucun
 *  autre morceau du rendu réel (bandeau, blocs de mode, sous-vues) ne la contredit. */
export async function verifierCadreSansDvh(nav, HA_URL, jetons, bundle, pieces, heure) {
  console.log('Cadre en moteur SANS `dvh` (Chrome 100 — cuisine et salon), sur les pages réelles :');
  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  await ctx.addInitScript((j) => { localStorage.setItem('hassTokens', JSON.stringify(j)); }, jetons);
  await poserInterceptions(ctx, bundle, { sansDvh: true });
  let fautes = 0;
  for (const piece of pieces) {
    const page = await ctx.newPage();
    await page.clock.install({ time: heure });
    try {
      await page.goto(urlPiece(HA_URL, piece), { waitUntil: 'load', timeout: 20000 });
      await page.waitForTimeout(3500);
      const m = await page.evaluate(mesurerCadre);
      const problemes = jugerCadre(m);
      if (problemes.length) fautes++;
      console.log(`  ${problemes.length ? '✗' : '✓'} ${piece} — #app ${m.hauteurApp} px / viewport `
        + `${m.viewport} px ; .xl ${m.xlHaut} → ${m.xlBas} (pied attendu ${m.piedAttendu})`
        + `${problemes.length ? ` — ${problemes.join(' ; ')}` : ''}`);
    } catch (e) {
      console.log(`  ✗ ${piece} — exception : ${e.message}`);
      fautes++;
    } finally {
      await page.close();
    }
  }
  await ctx.close();
  return fautes;
}
