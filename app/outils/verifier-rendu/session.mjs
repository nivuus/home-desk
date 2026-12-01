/** The Home Assistant session, the page URLs and the bundle served in place of the deployed one. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import { AFFICHES_PNG } from '../affiches-essai.mjs';
import { DATA, SRC_APP } from './config.mjs';

export function lireIdentifiants() {
  const mcp = JSON.parse(readFileSync(`${DATA}/.mcp.json`, 'utf8'));
  const env = mcp.mcpServers.homeassistant.env;
  return { url: (process.env.HA_URL ?? env.HA_URL).replace(/\/$/, ''), token: env.HA_TOKEN };
}

/** L'URL d'une piece. Deux formes coexistent pendant la migration (plan 3b/3c) :
 *   - historique : `/local/wallpanel/<cle>.html`, la page qui lit `data-piece` ;
 *   - neuve : `/home_desk/tablette?ecran=<nom>`, celle qui interroge Home Assistant. Served by the
 *     `home_desk` component with `no-cache` (custom_components/home_desk/page.py), not from
 *     `/local/`, whose 31-day cache hid a redeployed document on 2026-09-14.
 *  Le verificateur doit savoir verifier LES DEUX tant que les deux sont servies — verifier
 *  seulement la neuve laisserait le retour arriere des etapes 5 a 7 sans controle, et c'est
 *  precisement ce retour arriere qui justifie la branche de transition. */
const FORME_URL = process.env.WALLPANEL_URL === 'ecran' ? 'ecran' : 'historique';
const NOM_ECRAN = { salon: 'Salon', bureau: 'Bureau', cuisine: 'Cuisine' };
export function urlPiece(haUrl, cle, requete = '') {
  if (FORME_URL === 'ecran') {
    // Ronde de correction 1 (2026-09-13) : l'ancien ternaire (`requete.startsWith('?') ? '&' :
    // requete ? '&' : ''`) avait ses deux branches non vides identiques ('&') -- mort, il ne
    // distinguait jamais rien. Consequence reelle : `#maison`/`#minuteur` passent `requete` sans
    // `?` (leur `essai` vaut ''), et la forme neuve produisait `?ecran=Salon&#maison` au lieu de
    // `?ecran=Salon#maison`. Corrige : `&` seulement quand `requete` porte deja un `?`.
    const sep = requete.startsWith('?') ? '&' : '';
    return `${haUrl}/home_desk/tablette?ecran=${encodeURIComponent(NOM_ECRAN[cle] ?? cle)}`
      + sep + requete.replace(/^\?/, '');
  }
  return `${haUrl}/local/wallpanel/${cle}.html${requete}`;
}
/** Vrai quand `actuelle` (l'URL de la page, déjà interprétée par `page.url()`) est déjà sur la
 *  piece `cle`, sous la forme actuellement mesurée — appelé avant `allerSurPage` pour éviter un
 *  aller-retour réseau inutile quand la page y est déjà. */
export function estSurPage(actuelle, cle) {
  if (!actuelle) return false;
  if (FORME_URL === 'ecran') {
    return actuelle.pathname === '/home_desk/tablette'
      && actuelle.searchParams.get('ecran') === (NOM_ECRAN[cle] ?? cle);
  }
  return actuelle.pathname === `/local/wallpanel/${cle}.html`;
}

export function fabriquerJetons(url, token) {
  // `expires` est un epoch ms, pas un délai — cf. `connexion.ts`. Le jeton lu dans .mcp.json est
  // un jeton d'accès longue durée (HA), donc une expiration lointaine évite tout rafraîchissement
  // (qui échouerait : on n'a pas de vrai `refresh_token` à donner à `/auth/token`).
  return {
    access_token: token,
    refresh_token: 'verifier-rendu-jeton-longue-duree-sans-rafraichissement',
    expires: Date.now() + 1000 * 60 * 60 * 24 * 365,
    clientId: `${url}/`,
  };
}

/** Quelle police ce navigateur résout-il RÉELLEMENT pour la pile `Roboto, system-ui, sans-serif`
 *  de l'application ? Ronde de correction 1 : la réponse sur cette machine est « DejaVu Sans »
 *  (Roboto n'y est pas installée ; sur les Fire 7 c'est la police système). Ça n'invalide rien —
 *  DejaVu est PLUS LARGE, donc tout verdict de largeur rendu ici est conservateur, ce qui est le
 *  bon sens pour un garde-fou. Mais les hauteurs de texte sans `line-height` explicite en
 *  dépendent, et le mode `menage` n'a que quelques pixels de marge : le lecteur doit le savoir en
 *  tête de sortie, pas le découvrir par accident. */
export function policeResolue() {
  try {
    const brut = execFileSync('fc-match', ['Roboto'], { encoding: 'utf8' }).trim();
    const nom = /"([^"]+)"/.exec(brut)?.[1] ?? brut;
    return nom.toLowerCase().includes('roboto')
      ? `Police : « Roboto » est installée sur cette machine — les largeurs mesurées sont celles des tablettes.`
      : `Police : « Roboto » N'EST PAS installée ici, ce navigateur retombe sur « ${nom} » (plus large que `
        + `Roboto). Les verdicts de largeur sont donc CONSERVATEURS ; les hauteurs de texte sans `
        + `line-height explicite sont approximatives à quelques pixels près.`;
  } catch {
    return 'Police : `fc-match` indisponible — impossible de dire quelle police remplace Roboto ici.';
  }
}

// --- Tâche 13 : ce que le navigateur reçoit réellement ------------------------------------

/** Construit l'application depuis `src/` EN MÉMOIRE (`write: false`), jamais sur disque, et
 *  surtout jamais via `npm run build` — qui écrit dans `config/www/wallpanel/`, donc DÉPLOIE sur
 *  les trois tablettes murales. Même outil et même esprit que `bundlerGeste` plus bas, qui bundle
 *  déjà `geste.ts` pour l'auto-test tactile. Le graphe d'imports réel décide de ce qui entre :
 *  `index.ts` importe `jetons.css` et `base.css`, esbuild en tire la feuille de style compagnon. */
let bundleApplicationCache;
export async function bundlerApplication() {
  if (bundleApplicationCache) return bundleApplicationCache;
  const resultat = await esbuild.build({
    entryPoints: [join(SRC_APP, 'index.ts')],
    bundle: true, write: false, format: 'iife', target: 'es2020',
    outdir: '/verificateur-rendu-en-memoire',
  });
  const js = resultat.outputFiles.find((f) => f.path.endsWith('.js'));
  const css = resultat.outputFiles.find((f) => f.path.endsWith('.css'));
  if (!js || !css) throw new Error('bundle incomplet : js ou css manquant');
  bundleApplicationCache = { js: js.text, css: css.text };
  return bundleApplicationCache;
}

/** Tâche 18 — REJOUE UNE FEUILLE DE STYLE COMME LA LIRAIT LE MOTEUR DE DEUX DES TROIS TABLETTES
 *  MURALES. Relevé en lecture seule sur l'API d'administration Fully (`?cmd=deviceInfo`) le
 *  2026-08-03 : deux des trois tablettes rendent en **Chrome 100.0.4896.127**, la troisième en
 *  **Chrome 119.0.6045.194**. Les IP qui identifiaient chaque tablette ont été retirées le
 *  2026-09-14 — `app/` est la SOURCE dont `dist/` est bâti, et `dist/` est livré par
 *  `git archive HEAD` (plan 3c, tâche 5, gardé par `tests/test_portabilite_app.py`). Le tableau
 *  « quelle tablette porte quel moteur » vit désormais dans le dossier de production, pas dans
 *  le dépôt. Les unités de viewport dynamique (`dvh`, `svh`, `lvh`…) n'existent qu'à partir de
 *  Chrome 108 : sur DEUX écrans sur trois, une déclaration qui en contient une est invalide,
 *  donc JETÉE AU PARSING — la propriété retombe sur sa valeur héritée ou initiale, en silence.
 *
 *  La simulation consiste à remplacer le token d'unité par une unité qui n'existe nulle part
 *  (`zvh`). Ce n'est pas une approximation : un moteur qui ne connaît PAS `dvh` et un moteur qui
 *  rencontre `zvh` prennent exactement le même chemin de code — valeur non reconnue, déclaration
 *  écartée, et `@supports (height: 100zvh)` faux comme `@supports (height: 100dvh)` l'était en
 *  Chrome 100. C'est ce qui rend un éventuel repli en `@supports` mesurable ici, alors qu'un
 *  Chromium moderne répondrait « oui » à toute question sur `dvh`.
 *
 *  Le vérificateur tourne sur un Chromium récent : sans cette réécriture, il ne peut structurellement
 *  RIEN voir de ce qui casse sur deux des trois écrans. */
export const simulerMoteurSansDvh = (css) => css.replace(/(\d)(dvh|dvw|dvmin|dvmax|svh|lvh)\b/g, '$1zvh');

/** Pose sur un contexte tout ce qui doit être servi par le vérificateur plutôt que par Home
 *  Assistant : le bundle construit depuis `src/` (sauf en `--deploye`) et les affiches d'essai
 *  (`affiches-essai.mjs`). Les pages HTML, l'origine, la session et le websocket restent ceux de HA.
 *
 *  `sansDvh` (tâche 18) : la feuille de style servie est celle du bundle — ou celle que HA sert
 *  réellement en `--deploye`, récupérée puis réécrite — passée par `simulerMoteurSansDvh`. Le
 *  JavaScript, lui, n'est jamais touché : seul le CSS distingue les deux moteurs. */
export async function poserInterceptions(ctx, bundle, { sansDvh = false } = {}) {
  for (const [nom, png] of AFFICHES_PNG) {
    await ctx.route(`**/local/wallpanel/essai-affiche-${nom}.png`, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: png }));
  }
  const servirCss = (route, texte) => route.fulfill({
    status: 200, contentType: 'text/css; charset=utf-8',
    body: sansDvh ? simulerMoteurSansDvh(texte) : texte,
  });
  if (!bundle) {
    // `--deploye` : rien n'est substitué d'habitude. Sous `sansDvh`, il faut quand même passer par
    // la feuille RÉELLEMENT déployée pour la réécrire — `route.fetch()` va la chercher chez HA.
    if (sansDvh) {
      await ctx.route('**/local/wallpanel/wallpanel.css*', async (route) => {
        const reponse = await route.fetch();
        await servirCss(route, await reponse.text());
      });
    }
    return;
  }
  await ctx.route('**/local/wallpanel/wallpanel.js*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: bundle.js }));
  await ctx.route('**/local/wallpanel/wallpanel.css*', (route) => servirCss(route, bundle.css));
}
