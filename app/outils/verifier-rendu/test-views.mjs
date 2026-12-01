/** The test-data views of the real pages: their preparation and the recipe assertions. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { CIBLE_MIN_PX } from './config.mjs';
import {
  HAUTEUR_MAX_IMG_PX, PLAT_ESSAI_BRUTE, PLAT_ESSAI_BRUTE_REELLE, PLAT_ESSAI_GASPACHO,
  PLAT_ESSAI_LONGUE, STOCK_ESSAI, recetteEssaiBrute, recetteEssaiBruteReelle,
  recetteEssaiGaspacho, recetteEssaiLongue,
} from './test-data.mjs';
import { neutraliser } from './page-driving.mjs';

// --- Contrôle réel des pages déployées ---------------------------------------------------

/** The state a view with test data measures (a recipe or the pantry), set on `page` before the
 *  measure: moved as is from the view loop of `verifierPagesReelles`. Returns the pagination read
 *  just before "Reduce" for the `recetteReduite` view, `null` otherwise. */
export async function prepareTestView(page, vue) {
  let paginationVue = null;
  if (vue.recetteEssai) {
    // Tâche 12 (round 1, point 9) : sans neutralisation, ces trois vues restent exposées à
    // l'état RÉEL de la maison — `modePrincipal` (`modes.ts`) fait primer une alerte sur le
    // mode `recette`, et un run peut donc rougir sur « recette réduite » simplement parce
    // qu'une porte est déverrouillée au moment du contrôle (constaté à l'exécution). Même
    // liste `NEUTRE` que `verifierModes`, pour la même raison : un vérificateur qui est le
    // SEUL juge de ce lot ne doit pas pouvoir rougir au hasard d'un événement réel du foyer.
    await neutraliser(page);
    const recette = vue.recetteEssai === 'gaspacho' ? recetteEssaiGaspacho()
      : vue.recetteEssai === 'brute' ? recetteEssaiBrute()
      : vue.recetteEssai === 'brute-reelle' ? recetteEssaiBruteReelle()
      : recetteEssaiLongue();
    await page.evaluate((r) => window.__injecterRecette?.(r), recette);
    // Laisse `reScinder` (mesure DOM réelle, `rendu/recette-scinder.ts`) rejouer sa propre peinture
    // avant de mesurer — c'est exactement ce que cette vue existe pour prouver.
    await page.waitForTimeout(300);
    // Le vrai capteur de repas a pu conclure, avant que cette injection n'arrive, qu'il n'y
    // avait rien à ouvrir (planning vide, ou `home_stock` pas encore chargé) et avoir déjà
    // remis le hash à vide (`demarrage.ts`) : on rouvre alors explicitement, exactement comme
    // le ferait un appui sur le bloc de l'accueil — jamais une lecture directe de l'état
    // interne.
    if (!(await page.evaluate(() => document.querySelector('[data-mvt="vue:recette"]') !== null))) {
      await page.evaluate(() => { location.hash = '#recette'; });
      await page.waitForTimeout(300);
    }
    if (vue.panneauIngredients) {
      // Lot 6 : `ouvrirPanneau()` ne lit PLUS rien (le plan de décrément a été demandé une
      // fois à l'ouverture de la vue) — l'ordre injection/appui n'est donc plus critique, et
      // les ingrédients arrivent avec la recette elle-même, en une seule injection.
      await page.click('.recette-ingredients');
      await page.waitForTimeout(300);
    }
    if (vue.recetteReduite) {
      // REVUE FINALE (2026-08-17) : relevé AVANT de réduire — la pagination que la VUE
      // affiche est celle des sous-pages (`pagesRecette`, mesurées), et c'est elle qui prouve
      // qu'une sous-découpe a réellement eu lieu sur cette fixture. Sans ce relevé,
      // l'assertion sur « Étape 1/1 » plus bas serait creuse : elle passerait aussi bien sur
      // une page jamais coupée, c'est-à-dire sans exercer le correctif du tout.
      paginationVue = await page.evaluate(
        () => document.querySelector('.recette-pages')?.textContent?.trim() ?? null);
      // Le même chemin qu'un vrai appui, jamais un raccourci qui contournerait `reduire()`
      // (`demarrage.ts`) : c'est CE bloc, peint par CE geste, que la tâche 12 doit prouver
      // borné (`bornerEtape`), pas un état construit à la main.
      await page.click('.recette-reduire');
      await page.waitForTimeout(300);
    }
  }
  if (vue.stockEssai) {
    // Same neutralisation as the recipe views: an alert of the real house must not decide
    // what is measured. The injection replaces the real read the hash just sent.
    await neutraliser(page);
    if (!(await page.evaluate(() => document.querySelector('[data-mvt="vue:garde-manger"]') !== null))) {
      await page.evaluate(() => { location.hash = '#garde-manger'; });
      await page.waitForTimeout(300);
    }
    await page.evaluate((st) => window.__injecterStock?.(st.batches, st.locations, st.soon),
      STOCK_ESSAI);
    await page.waitForTimeout(300);
    if (vue.stockEssai === 'lots' || vue.stockEssai === 'fiche') {
      // Second row of the entry level: the fridge (the first is "À consommer vite").
      await page.click('[data-mvt="vue:garde-manger"] .ligne-tache >> nth=1');
      await page.waitForTimeout(300);
    }
    if (vue.stockEssai === 'fiche') {
      // First batch by date: the past one, which carries the longest name.
      await page.click('[data-mvt="vue:garde-manger"] .ligne-tache >> nth=0');
      await page.waitForTimeout(300);
    }
  }
  return paginationVue;
}

/** The assertions of the recipe views (`vue.recetteEssai`), each failure reported through
 *  `fauteRecette`: moved as is from the view loop of `verifierPagesReelles`. */
export async function judgeRecipeView(page, vue, paginationVue, fauteRecette) {
  if (vue.recetteEssai) {
    if (vue.recetteReduite) {
      const bloc = await page.evaluate(() => ({
        etape: document.querySelector('[data-mvt="bloc:recette"] .t')?.textContent?.trim() ?? null,
        plat: document.querySelector('[data-mvt="bloc:recette"] .v')?.textContent?.trim() ?? null,
      }));
      if (bloc.etape === null) {
        fauteRecette("sous-vue non atteinte : le bloc réduit ([data-mvt=\"bloc:recette\"]) n'est pas rendu");
      } else {
        // REVUE FINALE (2026-08-17) — DEUX ASSERTIONS QUI NE VALENT QUE L'UNE AVEC L'AUTRE.
        // La fixture `recetteEssaiLongue` n'a AUCUN bloc `.page-recipes` : `decouperPages`
        // (`src/recette.ts`) en fait donc UNE SEULE page source, que `reScinder` sous-découpe
        // ensuite en deux d'après la mesure réelle. La vue, elle, pagine ces sous-pages
        // (« 1/2 ») — c'est bien ce que ses flèches parcourent. Le bloc RÉDUIT, lui, annonce
        // une ÉTAPE, et le spec (§4) tranche : « une "étape" est une page de la recette,
        // jamais un découpage propre à l'app ». Il doit donc dire « Étape 1/1 ».
        // La version précédente de ce contrôle attendait « Étape 1/2 » : elle ASSERTAIT le
        // défaut. Les deux mesures sont vérifiées ensemble — sans la première, « 1/1 » passerait
        // aussi sur une page jamais coupée, donc sans jamais exercer le correctif.
        if (paginationVue === null || !/\/[2-9]\d*$/.test(paginationVue)) {
          fauteRecette('bloc réduit : la vue n\'a PAS sous-découpé cette fixture (pagination '
            + `« ${paginationVue ?? 'absente'} ») — l'assertion sur l'étape ne prouverait rien`);
        }
        if (!/^Étape 1\/1\b/.test(bloc.etape)) {
          fauteRecette(`bloc réduit : étape attendue « Étape 1/1… » (pages SOURCE, pas les `
            + `sous-pages « ${paginationVue} » de la vue), mesurée « ${bloc.etape} »`);
        }
        if (bloc.plat !== PLAT_ESSAI_LONGUE) {
          fauteRecette(`bloc réduit : plat attendu « ${PLAT_ESSAI_LONGUE} », mesuré « ${bloc.plat} »`
            + ' — ce n\'est peut-être pas la fixture qui a été mesurée');
        }
        console.log(`      · bloc réduit (étape en pages SOURCE) : « ${bloc.etape} » — la vue `
          + `paginait « ${paginationVue} » — plat « ${bloc.plat} »`);
      }
    } else {
      const atteint = await page.evaluate(() => document.querySelector('[data-mvt="vue:recette"]') !== null);
      if (!atteint) {
        fauteRecette("sous-vue non atteinte : [data-mvt=\"vue:recette\"] n'est pas rendu sur #recette");
      } else if (vue.recetteEssai === 'brute') {
        // Round 3 (revue) : cette fixture DOIT désormais passer, sans écrêtage — c'est elle
        // qui prouve `subdiviserUnite` (`rendu/recette.ts`). Assertion DURE et DIRECTE sur le
        // débordement, cette fois (pas seulement le contrôle générique d'`analyserRendu`,
        // laissé décider en plus, sans jamais être court-circuité) : la leçon du round 1
        // (« assertions manquantes ») vaut aussi pour cette vue. Seule la pagination reste
        // observée, pas assertée à un nombre précis — elle dépend de la mesure réelle.
        const brute = await page.evaluate(() => {
          const zone = document.querySelector('.recette-page');
          return {
            pages: document.querySelector('.recette-pages')?.textContent?.trim() ?? null,
            plat: document.querySelector('.recette-titre')?.textContent?.trim() ?? null,
            scrollHeight: zone ? zone.scrollHeight : null,
            clientHeight: zone ? zone.clientHeight : null,
          };
        });
        const ecart = brute.scrollHeight !== null && brute.clientHeight !== null
          ? brute.scrollHeight - brute.clientHeight : null;
        if (ecart === null || ecart > 1) {
          fauteRecette(`description brute : ENCORE écrêtée (${ecart ?? '?'} px), la `
            + 'subdivision (subdiviserUnite) n\'a pas suffi à faire tenir cette fixture');
        }
        if (brute.plat !== PLAT_ESSAI_BRUTE) {
          fauteRecette(`description brute : plat attendu « ${PLAT_ESSAI_BRUTE} », mesuré « ${brute.plat} »`
            + ' — ce n\'est peut-être pas la fixture qui a été mesurée');
        }
        // Round 4 (revue) : cette fixture porte désormais un tag à NOM ESPACÉ
        // (`#Cuisson courgettes:1500`) — c'est la SEULE des trois fixtures `#recette` dont le
        // tag traverse réellement `subdiviserUnite` (`decouperEnPhrases`/`decouperEnMots`,
        // `rendu/recette.ts`). On le cherche sur CHAQUE sous-page (sa position dépend de la
        // coupe réelle) et on vérifie qu'il est resté un bouton VIVANT — jamais redevenu du
        // texte nu (« Cuisson courgettes » ou « courgettes:1500 » esseulés).
        let boutonTag = null;
        for (let essai = 0; essai < 8 && !boutonTag; essai++) {
          boutonTag = await page.evaluate(() => {
            const bouton = [...document.querySelectorAll('.recette-minuteur')]
              .find((b) => (b.textContent || '').includes('25:00') || (b.textContent || '').includes('Cuisson'));
            return bouton ? bouton.textContent.trim() : null;
          });
          if (boutonTag) break;
          const texteBrise = await page.evaluate(() =>
            (document.querySelector('.recette-page')?.textContent ?? '').match(/Cuisson courgettes|courgettes:1500/)?.[0] ?? null);
          if (texteBrise) {
            fauteRecette(`description brute : le tag « #Cuisson courgettes:1500 » est redevenu `
              + `du texte nu (« ${texteBrise} » trouvé hors bouton) — rompu par la subdivision`);
            break;
          }
          const suiv = await page.$('.recette-suiv:not(.inactif)');
          if (!suiv) break;
          await suiv.click();
          await page.waitForTimeout(150);
        }
        if (!boutonTag) {
          fauteRecette('description brute : le bouton du tag « #Cuisson courgettes:1500 » est '
            + 'introuvable sur aucune sous-page (ni vivant, ni texte nu détecté)');
        }
        console.log(`      · description brute (aucun bloc .page-recipes ; cas de robustesse, plus aucune en production), `
          + `768 caractères, tag à nom espacé — SUBDIVISÉE : pagination ${brute.pages}, `
          + `plat « ${brute.plat} », .recette-page ${brute.scrollHeight} px de contenu / `
          + `${brute.clientHeight} px disponibles `
          + `(${ecart !== null && ecart > 0 ? `${ecart} px écrêtés` : 'tient, aucun écart'}), `
          + `bouton du tag : ${boutonTag ? `vivant (« ${boutonTag} »)` : 'INTROUVABLE'}`);
      } else if (vue.recetteEssai === 'brute-reelle') {
        // Round 3 (revue) : documente que le cas COURANT (la pire des 14 descriptions d'alors
        // sans bloc, 208 caractères) tient sur UNE SEULE page — la subdivision ne le perturbe
        // pas. Pagination assertée à « 1/1 » ICI (contrairement à la fixture 'brute'
        // ci-dessus) : c'est justement le point à démontrer pour ce cas-là.
        const reelle = await page.evaluate(() => {
          const zone = document.querySelector('.recette-page');
          return {
            pages: document.querySelector('.recette-pages')?.textContent?.trim() ?? null,
            plat: document.querySelector('.recette-titre')?.textContent?.trim() ?? null,
            scrollHeight: zone ? zone.scrollHeight : null,
            clientHeight: zone ? zone.clientHeight : null,
          };
        });
        if (reelle.pages !== '1/1') {
          fauteRecette(`pire description brute réelle : pagination attendue « 1/1 » (le cas `
            + `courant ne devrait pas être subdivisé), mesurée « ${reelle.pages} »`);
        }
        const ecart = reelle.scrollHeight !== null && reelle.clientHeight !== null
          ? reelle.scrollHeight - reelle.clientHeight : null;
        if (ecart === null || ecart > 1) {
          fauteRecette(`pire description brute réelle : écrêtée (${ecart ?? '?'} px) — le cas `
            + 'courant, réellement atteint aujourd\'hui, ne devrait jamais déborder');
        }
        if (reelle.plat !== PLAT_ESSAI_BRUTE_REELLE) {
          fauteRecette(`pire description brute réelle : plat attendu « ${PLAT_ESSAI_BRUTE_REELLE} », `
            + `mesuré « ${reelle.plat} » — ce n'est peut-être pas la fixture qui a été mesurée`);
        }
        console.log(`      · pire description brute RÉELLE (208 car., texte pur, sans balise) : `
          + `pagination ${reelle.pages}, plat « ${reelle.plat} », .recette-page ${reelle.scrollHeight} px `
          + `de contenu / ${reelle.clientHeight} px disponibles`);
      } else if (vue.panneauIngredients) {
        const panneau = await page.evaluate(() => ({
          lignes: document.querySelectorAll('.ing-ligne').length,
          pages: document.querySelector('.recette-pages')?.textContent?.trim() ?? null,
          ouvert: document.querySelector('.ing-panneau') !== null,
          plat: document.querySelector('.recette-titre')?.textContent?.trim() ?? null,
        }));
        if (!panneau.ouvert) {
          fauteRecette("panneau non atteint : .ing-panneau n'est pas rendu après l'appui « Ingrédients »");
        } else {
          if (panneau.lignes !== 4) {
            fauteRecette(`panneau ingrédients : 4 lignes attendues (1re page de 7), ${panneau.lignes} mesurée(s)`);
          }
          if (panneau.pages !== '1/2') {
            fauteRecette(`panneau ingrédients : pagination attendue « 1/2 », mesurée « ${panneau.pages} »`);
          }
          if (panneau.plat !== PLAT_ESSAI_GASPACHO) {
            fauteRecette(`panneau ingrédients : plat attendu « ${PLAT_ESSAI_GASPACHO} », mesuré « ${panneau.plat} »`
              + ' — ce n\'est peut-être pas la fixture qui a été mesurée');
          }
          console.log(`      · panneau ingrédients (7) : ${panneau.lignes} ligne(s) affichée(s), `
            + `pagination ${panneau.pages}, plat « ${panneau.plat} »`);
        }
      } else {
        const mesure = await page.evaluate(() => {
          const pages = document.querySelector('.recette-pages')?.textContent?.trim() ?? null;
          const plat = document.querySelector('.recette-titre')?.textContent?.trim() ?? null;
          const bouton = document.querySelector('.recette-minuteur');
          if (!bouton) return { pages, plat, minuteur: null };
          const b = bouton.getBoundingClientRect();
          return { pages, plat, minuteur: { h: Math.round(b.height), l: Math.round(b.width) } };
        });
        if (mesure.pages !== '1/2') {
          fauteRecette(`sous-découpage : pagination attendue « 1/2 » (la pire page DOIT être coupée en 2), mesurée « ${mesure.pages} »`);
        }
        if (!mesure.minuteur) {
          fauteRecette('sous-découpage : le bouton de minuteur inline (.recette-minuteur) est absent — '
            + 'soit il n\'a pas survécu à la coupe, soit il est tombé sur une autre sous-page');
        } else if (mesure.minuteur.h < CIBLE_MIN_PX) {
          fauteRecette(`bouton de minuteur inline : ${mesure.minuteur.h} px < ${CIBLE_MIN_PX} px`);
        }
        if (mesure.plat !== PLAT_ESSAI_LONGUE) {
          fauteRecette(`sous-découpage : plat attendu « ${PLAT_ESSAI_LONGUE} », mesuré « ${mesure.plat} »`
            + ' — ce n\'est peut-être pas la fixture qui a été mesurée');
        }
        // Round 2 (revue, point b/c) : preuve DIRECTE que l'image (désormais un `data:` URI qui
        // charge réellement, cf. `IMAGE_ESSAI_PNG`) est bien plafonnée à 140 px sur l'écran
        // RÉEL — pas seulement inférée de la pagination. `.recette-img` peut être sur l'une ou
        // l'autre sous-page selon la coupe ; on regarde l'autre si elle n'est pas sur la première.
        const lireImg = () => page.evaluate(() => {
          const img = document.querySelector('.recette-img');
          if (!img) return null;
          const r = img.getBoundingClientRect();
          return { h: Math.round(r.height), complete: img.complete, naturalHeight: img.naturalHeight };
        });
        let img = await lireImg();
        if (!img) {
          const suiv = await page.$('.recette-suiv');
          if (suiv) { await suiv.click(); await page.waitForTimeout(150); img = await lireImg(); }
        }
        if (!img) {
          fauteRecette('image de la fixture : .recette-img introuvable sur aucune des deux sous-pages');
        } else {
          if (!img.complete || img.naturalHeight === 0) {
            fauteRecette(`image de la fixture : pas chargée (complete=${img.complete}, `
              + `naturalHeight=${img.naturalHeight}) — le data: URI n'a pas fonctionné`);
          }
          if (img.h !== HAUTEUR_MAX_IMG_PX) {
            fauteRecette(`image de la fixture : hauteur attendue ${HAUTEUR_MAX_IMG_PX} px (le plafond `
              + `CSS), mesurée ${img.h} px`);
          }
          console.log(`      · image de la fixture (data: URI, chargée=${img.complete}) : `
            + `${img.h} px (plafond ${HAUTEUR_MAX_IMG_PX} px)`);
        }
        console.log(`      · sous-découpage : pagination ${mesure.pages}, plat « ${mesure.plat} »`
          + (mesure.minuteur
            ? ` — bouton de minuteur inline ${mesure.minuteur.l}×${mesure.minuteur.h} px`
            : ' — bouton de minuteur inline ABSENT'));
      }
    }
  }
}
