/** The self-test of the motion engine and of the motion-mark guard. Part of `outils/verifier-rendu.mjs`, the entry point. */
import esbuild from 'esbuild';
import { CONTRASTE_MIN, HAUTEUR, LARGEUR, SRC_APP } from './config.mjs';
import { bundlerApplication } from './session.mjs';
import { comparerSignatures, releverSignatures } from './evaluation.mjs';

// --- Revue finale (2026-08-06) : le moteur de mouvement, mesuré EN PIXELS ------------------
//
// LES TROIS DÉFAUTS QUE 676 TESTS UNITAIRES N'ONT PAS PU VOIR. Ils tiennent tous à la même
// cause : jsdom ne calcule ni cascade, ni mise en page, ni pixels. Un fantôme y mesure 0×0, une
// couleur héritée y vaut la valeur initiale, et deux aplats de couleurs différentes y sont
// indiscernables. Les trois contrôles ci-dessous ouvrent un vrai Chromium au format exact de la
// dalle, font tourner le VRAI moteur (`src/mouvement/moteur.ts`, bundlé à l'instant) sur la VRAIE
// feuille de style, et mesurent :
//
//   C1 — MODÈLE DE BOÎTE DES FANTÔMES. `fantomes.ts` écrivait une mesure `offsetWidth`/
//        `offsetHeight` (une BORDER-box) dans `width`/`height`, qui sont en CONTENT-box dans ce
//        projet (aucune remise à zéro globale de `box-sizing`, cf. `base.css`). Tout fantôme d'un
//        élément padé sortait donc trop grand de la somme de ses paddings. Relevé ICI, avant
//        correction : une tuile de 151×64 fantômée en 181×64, une vue d'accueil de 343×492 en
//        375×516 (en page réelle, une vue sans bandeau fait 343×585 et sortait en 375×609).
//        Contrôle : `fantôme.offsetWidth/offsetHeight === original.offsetWidth/offsetHeight`,
//        sur les deux chemins qui fabriquent des fantômes.
//
//   C2 — TYPOGRAPHIE HÉRITÉE DU FANTÔME DE CHIFFRE. `.chiffre` ne déclare que
//        `display: inline-block` : sa taille vient de `.heure` (42 px) et sa couleur de `.cap`
//        (`--md-on-primary`). Reparenté dans `#mvt-fantomes`, enfant direct de `#app`, le clone
//        perdait les deux — 16 px et une couleur quasi invisible sur le fond du bandeau (1,6:1).
//        Contrôle : mêmes `font-size`/`color`/`letter-spacing`/`line-height`/`font-family` que
//        l'original, ET contraste du fantôme sur le fond réel du bandeau au-dessus de 5:1.
//
//   C3 — LE TEXTE D'UNE TUILE BASCULE-T-IL SEULEMENT APRÈS LE FONDU DE FOND ? Le balayage (deux
//        couches JS rejouant en pixels un fondu déjà gratuit en CSS) a été retiré tâche 3 du
//        chantier grammaire (2026-08-22) : `.commande` fond son fond tout seul en 300 ms
//        (`transition: background .3s`). Sans garde, `lit` peint le texte dans sa couleur
//        d'ARRIVÉE dès la première image, pendant que le fond porte encore celle du DÉPART — du
//        blanc sur `#d8dee0`, ~1,6:1 contre un plancher projet de 5:1, mesuré avant correction.
//        La garde est `color 0s .3s` sur `.commande` : le texte ne bascule qu'à la FIN du fondu de
//        fond. jsdom ne calcule aucune cascade `transition` : un remaniement CSS qui perdrait ce
//        délai ne ferait rougir aucun test unitaire. Contrôle : `.commande` déclare une transition
//        sur `color` de durée nulle, dont le DÉLAI est égal à la durée de la transition de
//        `background` — un contrôle de cascade, pas une mesure de pixels : il n'y a plus de couche
//        à observer.

/** Le moteur de mouvement seul, bundlé depuis `src/` — même outil et même esprit que
 *  `bundlerGeste`/`bundlerApplication`. `lit` entre dans le bundle par le graphe d'imports réel de
 *  `moteur.ts`, jamais par une liste tenue à la main. */
async function bundlerMoteur() {
  const resultat = await esbuild.build({
    stdin: {
      contents: `export { creerMoteur } from './mouvement/moteur.ts';`,
      resolveDir: SRC_APP,
      loader: 'ts',
    },
    bundle: true, write: false, format: 'iife', globalName: 'MoteurModule', target: 'es2020',
  });
  return resultat.outputFiles[0].text;
}

/** L'application réduite à son squelette réel : `#app.m3` vide, que le moteur remplit lui-même.
 *  `rendre` est remplacé par une écriture d'`innerHTML` — c'est l'injection prévue par
 *  `OptionsMoteur`, et elle laisse écrire les deux états à comparer en HTML littéral, donc
 *  exactement les marques (`data-mvt`) et les classes des gabarits réels, sans monter tout
 *  `demarrage.ts` ni une session Home Assistant. Le moteur, lui, est le VRAI : c'est lui qui
 *  relève, compare, fantôme et anime. */
function fixtureMouvement(css, codeBundle) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
    <style>${css}</style></head>
    <body><div id="app" data-piece="salon" class="m3"></div>
    <script>${codeBundle}</script>
    <script>
      window.__moteur = MoteurModule.creerMoteur(document.getElementById('app'), {
        rendre: (gabarit, hote) => { hote.innerHTML = gabarit; },
      });
      window.__peindre = (h) => window.__moteur.peindre(h);
    </script>
  </body></html>`;
}

/** Une tuile de commande, au format exact du gabarit réel (`rendu/corps.ts`, fonction `bouton`) :
 *  l'icône 24×24 en premier enfant, puis le bloc libellé/état. `--jauge` est posé dans l'attribut
 *  `style`, comme le fait `lit`. Ne porte plus `data-mvt-etat` depuis la tâche 3 (2026-08-22,
 *  retrait du balayage) — `rendu/corps.ts` ne le pose plus non plus sur la vraie tuile. */
const tuileFixture = (cle, actif, jauge) => `
  <div class="commande ${actif ? 'actif' : ''} ${jauge === null ? '' : 'jauge'}"
       data-mvt="tuile:${cle}"
       style="--jauge:${jauge ?? 0}">
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
         stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.2 18h5.6"/></svg>
    <div><div class="t">Lumières</div><div class="s">${actif ? 'Allumé' : 'Éteint'}</div></div>
  </div>`;

/** Le bandeau réel, réduit à ce dont le rôle `chiffre` dépend : `.cap > .gauche > .heure >
 *  span.chiffre`. C'est cette chaîne d'ancêtres — et elle seule — qui donne au glyphe ses 42 px et
 *  sa couleur ; la reproduire est tout l'objet du contrôle C2. */
const bandeauFixture = (heure) => `
  <div class="cap"><div class="gauche">
    <div class="heure">${[...heure].map((c, i) =>
      `<span class="chiffre" data-mvt="chiffre:${i}" data-mvt-etat="${c}">${c}</span>`).join('')}</div>
    <div class="date">jeudi 6 août</div>
  </div><div class="droite"></div></div>`;

/** L'écran d'accueil. `rideau` est optionnel : c'est sa disparition qui produit le verdict
 *  `sortie` du contrôle C1 — le cas le plus fréquent de ces écrans (une commande qui devient
 *  indisponible, une rangée qui se réordonne). */
const vueAccueilFixture = ({ heure = '17:04', actif = false, rideau = true } = {}) =>
  `${bandeauFixture(heure)}
  <div class="corps" data-mvt="vue:accueil">
    <div class="etiquette">Ambiance</div>
    <div class="commandes">
      ${tuileFixture('lumiere', actif, actif ? 0.6 : 0)}
      ${rideau ? tuileFixture('rideau', false, null) : ''}
    </div>
  </div>`;

/** La vue « Tâches » telle que `demarrage.ts` la peint : elle sert de CIBLE à la traversée, jamais
 *  de sujet — le fantôme mesuré est celui de la vue SORTANTE, donc l'accueil (`343 × 492` px sous
 *  son bandeau, ce que le contrôle imprime lui-même). Elle est là pour qu'il y ait une vue où
 *  aller, et pour que le verdict rendu soit bien `traversee` (deux clés `vue:` différentes) plutôt
 *  qu'une pluie d'entrées et de sorties par enfant.
 *
 *  Re-revue — le commentaire d'origine annonçait mesurer ici « un `.corps` de 343×585, donc le
 *  pire cas exact du défaut C1 (375×609 mesurés) » : ces deux chiffres ne sont pas ceux que ce
 *  contrôle relève, et le sujet n'était pas le bon. Le contrôle, lui, était juste. */
const vueTachesFixture = `<div class="corps" data-mvt="vue:taches">
    <div class="etiquette">Tâches</div>
    <div class="ligne-tache" data-mvt="ligne:t1"><div class="lt-texte">Changer une pile</div></div>
  </div>`;

/** Le sRGB d'une couleur, qu'elle vienne d'un `getComputedStyle` (`rgb(...)`) ou d'un jeton lu
 *  brut dans la feuille de style (`#rrggbb`). */
function versRvb(v) {
  const brut = String(v).trim();
  if (brut.startsWith('#')) {
    const h = brut.slice(1);
    const paires = h.length === 3 ? h.split('').map((c) => c + c) : (h.match(/../g) ?? []);
    return paires.slice(0, 3).map((c) => parseInt(c, 16));
  }
  return (brut.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
}

const luminanceRvb = ([r, v, b]) => {
  const c = [r, v, b].map((x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

const contrasteRvb = (a, b) => {
  const [x, y] = [luminanceRvb(a), luminanceRvb(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

export async function autoTestMouvement(nav) {
  console.log('Auto-test du moteur de mouvement — fantômes mesurés EN PIXELS, cascade CSS vérifiée (jsdom '
    + 'ne calcule ni cascade, ni mise en page, ni couleur) :');
  const { css } = await bundlerApplication();
  const codeBundle = await bundlerMoteur();
  const ctx = await nav.newContext({
    viewport: { width: LARGEUR, height: HAUTEUR },
    reducedMotion: 'no-preference',
  });
  let echecs = 0;
  const cas = async (nom, verifier) => {
    let ok = false;
    let detail = '';
    try {
      ({ ok, detail } = await verifier());
    } catch (e) {
      ok = false;
      detail = `exception : ${e.message}`;
    }
    console.log(`  ${ok ? '✓' : '✗'} ${nom}${detail ? `\n      ${detail}` : ''}`);
    if (!ok) echecs++;
  };

  const nouvellePage = async (cssSup = '') => {
    const page = await ctx.newPage();
    await page.setContent(fixtureMouvement(css + cssSup, codeBundle));
    return page;
  };

  // C1 — la taille des fantômes, sur les DEUX chemins qui en fabriquent : la sortie d'une tuile
  // (le cas le plus fréquent de l'écran) et la traversée de vue (le plus grand, 343×585).
  await cas('C1 — un fantôme fait la taille de son original (sortie de tuile, traversée de vue)',
    async () => {
      const page = await nouvellePage();
      try {
        const m = await page.evaluate(([avecRideau, sansRideau, taches]) => {
          const taille = (sel) => {
            const el = document.querySelector(sel);
            return el ? [el.offsetWidth, el.offsetHeight] : null;
          };
          window.__peindre(avecRideau);
          const avantTuile = taille('.commande[data-mvt="tuile:rideau"]');
          const avantVue = taille('.corps[data-mvt="vue:accueil"]');
          window.__peindre(sansRideau);            // → verdict `sortie`
          const fantomeTuile = taille('#mvt-fantomes .commande');
          window.__peindre(taches);                // → verdict `traversee`
          // `#mvt-fond`, et non `#mvt-fantomes` : depuis la traversée en pile de cartes, la vue
          // sortante est le SEUL fantôme du projet à passer sous le contenu (`z-index: -1`), pour
          // servir de fond à l'écran qui glisse par-dessus. Chercher son clone dans le calque du
          // dessus le déclarerait « ABSENT » alors qu'il est bien là — ce que ce contrôle a
          // effectivement fait au premier passage après le changement.
          const fantomeVue = taille('#mvt-fond .corps');
          const boites = [...document.querySelectorAll('#mvt-fantomes > *, #mvt-fond > *')]
            .map((e) => getComputedStyle(e).boxSizing);
          return { avantTuile, avantVue, fantomeTuile, fantomeVue, boites };
        }, [vueAccueilFixture(), vueAccueilFixture({ rideau: false }), vueTachesFixture]);
        const dit = (t) => (t ? `${t[0]}×${t[1]}` : 'ABSENT');
        const memeTaille = (a, b) => Boolean(a && b && a[0] === b[0] && a[1] === b[1]);
        const okTuile = memeTaille(m.avantTuile, m.fantomeTuile);
        const okVue = memeTaille(m.avantVue, m.fantomeVue);
        return {
          ok: okTuile && okVue,
          detail: `tuile ${dit(m.avantTuile)} → fantôme ${dit(m.fantomeTuile)}${okTuile ? '' : '  ✗'} ; `
            + `vue ${dit(m.avantVue)} → fantôme ${dit(m.fantomeVue)}${okVue ? '' : '  ✗'} ; `
            + `box-sizing des fantômes : ${m.boites.join(', ') || 'aucun'}`,
        };
      } finally { await page.close(); }
    });

  // C2 — la typographie du fantôme de chiffre. Le roulement de l'heure est l'élément le plus
  // regardé de ces écrans : 1440 fois par jour, sur trois murs.
  await cas('C2 — le fantôme d\'un chiffre garde la typographie et la couleur de son original',
    async () => {
      const page = await nouvellePage();
      try {
        const m = await page.evaluate(([a, b]) => {
          const lu = (el) => {
            const s = getComputedStyle(el);
            return { taille: s.fontSize, couleur: s.color, chasse: s.letterSpacing,
                     interligne: s.lineHeight, famille: s.fontFamily };
          };
          window.__peindre(a);
          const original = lu(document.querySelector('.heure .chiffre'));
          const fondCap = getComputedStyle(document.querySelector('.cap')).backgroundColor;
          window.__peindre(b);
          const f = document.querySelector('#mvt-fantomes .chiffre');
          return { original, fondCap, fantome: f ? lu(f) : null };
        }, [vueAccueilFixture({ heure: '17:04' }), vueAccueilFixture({ heure: '17:05' })]);
        if (!m.fantome) return { ok: false, detail: 'aucun fantôme de chiffre — mesure sans valeur' };
        const reproches = [];
        for (const cle of ['taille', 'couleur', 'chasse', 'interligne', 'famille']) {
          if (m.original[cle] !== m.fantome[cle]) {
            reproches.push(`${cle} : ${m.original[cle]} → ${m.fantome[cle]}`);
          }
        }
        const ratio = contrasteRvb(versRvb(m.fantome.couleur), versRvb(m.fondCap));
        if (ratio < CONTRASTE_MIN) {
          reproches.push(`contraste du fantôme sur le fond du bandeau : ${ratio.toFixed(2)}:1 `
            + `(plancher ${CONTRASTE_MIN}:1)`);
        }
        return {
          ok: reproches.length === 0,
          detail: `original ${m.original.taille} / ${m.original.couleur} ; fantôme `
            + `${m.fantome.taille} / ${m.fantome.couleur} sur ${m.fondCap} — ${ratio.toFixed(2)}:1`
            + `${reproches.length ? `\n      reproches : ${reproches.join(' ; ')}` : ''}`,
        };
      } finally { await page.close(); }
    });

  // C3 — `.commande` bascule-t-elle le texte SEULEMENT après la fin du fondu de fond ? Le
  // balayage (deux couches JS mesurées en pixels) a été retiré tâche 3 : plus rien à observer sur
  // l'écran, la garde entière tient dans une seule déclaration CSS (`color 0s .3s`) — un contrôle
  // de CASCADE suffit, jamais une capture d'écran.
  const mesurerTransitionCommande = async (cssSup) => {
    const page = await nouvellePage(cssSup);
    try {
      return await page.evaluate(([html]) => {
        window.__peindre(html);
        const s = getComputedStyle(document.querySelector('.commande'));
        return {
          props: s.transitionProperty.split(',').map((x) => x.trim()),
          durees: s.transitionDuration.split(',').map((x) => x.trim()),
          delais: s.transitionDelay.split(',').map((x) => x.trim()),
        };
      }, [vueAccueilFixture()]);
    } finally { await page.close(); }
  };

  // `background`/`color`, jamais `background-color` : c'est le nom du raccourci littéralement
  // déclaré dans `base.css` (`transition: background .3s, …`) que Chromium rend dans
  // `transitionProperty` — jamais la propriété longue qu'il développe en interne.
  const jugerTransitionCouleur = (m) => {
    const iFond = m.props.indexOf('background');
    const iCouleur = m.props.indexOf('color');
    const reproches = [];
    if (iFond === -1) reproches.push('aucune transition déclarée sur `background`');
    if (iCouleur === -1) reproches.push('aucune transition déclarée sur `color`');
    if (iFond !== -1 && iCouleur !== -1) {
      if (m.durees[iCouleur] !== '0s') {
        reproches.push(`transition \`color\` n'est pas instantanée (durée ${m.durees[iCouleur]})`);
      }
      if (m.delais[iCouleur] !== m.durees[iFond]) {
        reproches.push(`délai de \`color\` (${m.delais[iCouleur]}) ≠ durée de \`background\` `
          + `(${m.durees[iFond]})`);
      }
    }
    return reproches;
  };

  const detailTransition = (m) => `transition-property : ${m.props.join(', ')} ; durées `
    + `${m.durees.join(', ')} ; délais ${m.delais.join(', ')}`;

  await cas('C3 — `.commande` bascule le texte SEULEMENT à la fin du fondu de fond '
    + '(`color 0s`, délai = durée de `background`)', async () => {
      const m = await mesurerTransitionCommande('');
      const reproches = jugerTransitionCouleur(m);
      return {
        ok: reproches.length === 0,
        detail: detailTransition(m)
          + `${reproches.length ? `\n      reproches : ${reproches.join(' ; ')}` : ''}`,
      };
    });

  // Contre-épreuve (même discipline que le cadre, tâche 18, et que l'ancien contrôle C3 en
  // pixels) : remet EXACTEMENT le défaut essayé et écarté (cf. `base.css`, commentaire de
  // `color 0s .3s`) — les deux couleurs fondent ENSEMBLE, sans délai. Sans cette contre-épreuve,
  // le contrôle ci-dessus pourrait ne rien vérifier du tout (mauvais nom de propriété, mauvais
  // indice) et rester vert quand même.
  const CSS_COULEUR_SANS_DELAI = `
.commande { transition: background .3s, color .3s, border-radius .2s var(--ressort); }
`;

  await cas('C3 (contre-épreuve) — une transition `color` SANS délai EST attrapée', async () => {
    const m = await mesurerTransitionCommande(CSS_COULEUR_SANS_DELAI);
    const attrape = jugerTransitionCouleur(m).length > 0;
    return {
      ok: attrape,
      detail: detailTransition(m)
        + (attrape ? ' — bien attrapée' : ' — PAS attrapée : le contrôle ci-dessus ne prouve rien'),
    };
  });

  await ctx.close();
  console.log('');
  if (echecs) {
    console.error(`${echecs} contrôle(s) du moteur de mouvement en échec : ce qui s'anime sur les `
      + 'trois murs ne correspond pas à ce que le code croit animer.');
    return 1;
  }
  console.log('Auto-test du moteur de mouvement réussi : les fantômes ont la taille et la '
    + 'typographie de leur original, et le texte d\'une tuile ne bascule bien qu\'à la fin de son '
    + 'fondu de fond — contre-épreuve comprise.');
  return 0;
}

// --- Tâche 8 (garde-fou) : preuve que `comparerSignatures` sait vraiment échouer -----------
//
// I1 (revue finale) — FIXTURE CORRIGÉE : `.piege` vit maintenant SOUS une racine de vue marquée
// (`.ecran`, `vue:accueil`) plutôt qu'en enfant direct de `#app`. L'ancienne fixture posait
// `.piege` directement sous `#app`, une forme que l'application ne produit JAMAIS (chaque écran a
// sa propre racine `vue:*`) — elle ne prouvait donc rien sur le vrai défaut (I1) : avec l'ancien
// `couvert: el.closest('[data-mvt]') !== null`, `.piege` aurait été TROUVÉ « couvert » par
// `.ecran` dès qu'il en descend, alors même que `.ecran` ne bouge pas dans cette différence (elle
// existe, identique, avant ET après) — exactement le défaut que ce contrôle doit attraper. `.ecran`
// reste donc voulue STABLE entre `AVANT_MVT`/`APRES_MVT` (même chemin, mêmes classes) pour que la
// contre-épreuve porte sur la bonne question : un ancêtre marqué mais IMMOBILE ne couvre rien.
//
// Quatre éléments apparaissent sous `.ecran` ; un seul est fautif. `.enfant` est couvert par
// `.marque`, qui porte la sienne ET bouge dans la même différence (règle d'imbrication, tâche 5) ;
// `.marque` est couverte par elle-même. Seul `.piege` doit être signalé. Sans cette contre-épreuve,
// un contrôle toujours vert passerait pour un contrôle qui marche — exactement la discipline déjà
// appliquée à chaque autre auto-test de ce fichier.
const AVANT_MVT = `<div id="app"><div class="ecran" data-mvt="vue:accueil">
  <div class="socle"></div>
</div></div>`;
const APRES_MVT = `<div id="app"><div class="ecran" data-mvt="vue:accueil">
  <div class="socle"></div>
  <div class="piege">apparu sans marque, sous une racine de vue qui ne bouge pas</div>
  <div class="marque" data-mvt="bloc:x"><div class="enfant">couvert par son parent, qui bouge lui</div></div>
</div></div>`;

export async function autoTestGardeFouMarques(nav) {
  console.log('Auto-test du garde-fou de marques de mouvement — un élément non marqué doit être vu, '
    + "un enfant couvert par la marque de son parent et un élément marqué ne le doivent pas, même "
    + 'sous une racine de vue marquée mais IMMOBILE :');
  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  const page = await ctx.newPage();
  let ok = false;
  let detail = '';
  try {
    await page.setContent(AVANT_MVT);
    const avant = await releverSignatures(page);
    await page.setContent(APRES_MVT);
    const apres = await releverSignatures(page);
    const fautifs = comparerSignatures(avant, apres);
    const attendu = ['piege'];
    ok = JSON.stringify(fautifs) === JSON.stringify(attendu);
    detail = `attendu ${JSON.stringify(attendu)}, obtenu ${JSON.stringify(fautifs)}`;
  } catch (e) {
    detail = `exception : ${e.message}`;
  } finally {
    await ctx.close();
  }
  console.log(`  ${ok ? '✓' : '✗'} le piège est vu, l'enfant couvert et l'élément marqué sont épargnés `
    + `— ${detail}`);
  console.log('');
  if (!ok) {
    console.error('Auto-test du garde-fou de marques en échec : le contrôle ne détecte pas (ou '
      + 'détecte à tort) une apparition sans marque — il n\'a alors aucune valeur de preuve.');
    return 1;
  }
  console.log('Auto-test du garde-fou de marques réussi.');
  return 0;
}
