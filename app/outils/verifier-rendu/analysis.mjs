/** The in-page analysis of a render (overflow, touch targets, contrast, truncation). Part of `outils/verifier-rendu.mjs`, the entry point. */

/** Exécutée CÔTÉ NAVIGATEUR par `page.evaluate` — aucune fermeture sur des variables Node,
 *  seuls `params` passe la frontière. Sert à la fois au vrai contrôle des pages déployées et à
 *  l'auto-test (mêmes règles, sur des fixtures en mémoire) : un seul endroit qui sait ce qu'est
 *  un défaut. */
export function analyserRendu(params) {
  const {
    cibleMin, contrasteMin, clampsVoulus = [], planchersLargeur = {}, planchersHauteur = {},
    overflowVoulus = [],
  } = params;
  const app = document.getElementById('app');
  if (!app) return { erreur: 'aucun #app dans le DOM' };
  const cadre = app.getBoundingClientRect();

  let bas = 0;
  let droite = 0;
  const debords = [];
  const tronques = [];
  const clampes = [];

  app.querySelectorAll('*').forEach((el) => {
    if (el.closest('svg')) return;
    const style = getComputedStyle(el);
    if (style.position === 'absolute' || style.position === 'fixed') return;
    const b = el.getBoundingClientRect();
    if (b.width === 0 && b.height === 0) return;   // ex. <script>, commentaires lit

    if (b.bottom > cadre.bottom + 0.5 || b.right > cadre.right + 0.5) {
      debords.push(el.className || el.tagName);
    }
    if (b.bottom > bas) bas = b.bottom;
    if (b.right > droite) droite = b.right;

    // Texte tronqué : une ligne qui refuse de passer à la ligne (`white-space: nowrap`) et dont
    // le contenu réel dépasse la boîte visible, ou un bloc à hauteur clampée dont le contenu
    // déborde verticalement (`-webkit-line-clamp`, non utilisé aujourd'hui mais couvert au cas
    // où). Invisible à jsdom, qui ne calcule aucune largeur/hauteur réelle.
    if (style.whiteSpace === 'nowrap' && el.scrollWidth > el.clientWidth + 1) {
      tronques.push({ element: el.className || el.tagName, texte: (el.textContent || '').trim().slice(0, 40) });
    }
    // Tâche 13, ronde de correction 1 : une troncature par `-webkit-line-clamp` reste FAUTIVE par
    // défaut, comme avant cette tâche. Seuls les sélecteurs NOMMÉMENT exemptés (`clampsVoulus`,
    // cf. `CLAMPS_VOULUS` en tête de ce fichier) en sortent, et vont dans `clampes` — rapporté,
    // non fautif. Le premier jet exemptait toute la classe : n'importe quel élément clampé
    // avalant du texte redevenait silencieux, alors que le même DOM était une faute dure la
    // veille. Une exemption se nomme, elle ne se déduit pas d'un mécanisme CSS.
    if (style.webkitLineClamp && style.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1) {
      const entree = { element: el.className || el.tagName, texte: (el.textContent || '').trim().slice(0, 40) };
      if (clampsVoulus.some((s) => el.matches(s))) clampes.push(entree);
      else tronques.push(entree);
    }
    // Tâche 12 (round 1, point 4) : `min-height: 0` (`.corps`, `base.css`) a rendu ce vérificateur
    // AVEUGLE au défaut qu'il garde — les deux fautes CSS réelles trouvées à la première mesure de
    // `#recette` (`.corps` sans `min-height: 0`, marges invisibles à `offsetHeight`) ne produisaient
    // PLUS de débordement mesurable une fois corrigées séparément : elles produisaient du texte
    // ÉCRÊTÉ (silencieusement masqué par `overflow: hidden`), que ni `debords` (géométrie du CADRE
    // uniquement) ni `tronques` (`nowrap`/`-webkit-line-clamp` seuls) ne couvraient. Tout élément
    // `overflow: hidden` (les deux axes valent, `overflow: hidden` les couvre tous deux) dont le
    // contenu dépasse sa propre boîte (`scrollHeight > clientHeight`) est donc une faute — le même
    // principe que `tronques` ci-dessus, étendu au cas générique plutôt qu'aux deux mécanismes CSS
    // déjà nommés.
    //
    // DEUX GARDES, trouvées à l'exécution (round 1) — sans elles, ce contrôle noyait le signal sous
    // 21 « fautes » qui n'en étaient pas :
    //   1. `!(webkitLineClamp actif)` : un élément clampé (`.v.deux-lignes`, `.synthese-texte`…) est
    //      LUI AUSSI `overflow: hidden` — sans cette garde, ce contrôle le redétectait en double,
    //      en contournant purement et simplement l'exemption `clampsVoulus` du bloc juste au-dessus
    //      (qui, elle, sait distinguer un clamp VOULU d'un clamp fautif). Le clamp a déjà son
    //      contrôle, dédié, avec sa propre liste nommée — celui-ci n'a pas à le rejuger.
    //   2. `overflowVoulus` (`OVERFLOW_VOULUS`, même patron que `clampsVoulus`) : `.heure` est
    //      `overflow: hidden` par CONCEPTION (`base.css`, tâche 13 — masque le chiffre sortant du
    //      roulement animé), pas par troncature de contenu. Une exemption se NOMME.
    if (!(style.webkitLineClamp && style.webkitLineClamp !== 'none')
        && (style.overflowY === 'hidden' || style.overflow === 'hidden')
        && el.scrollHeight > el.clientHeight + 1) {
      const entree = {
        element: el.className || el.tagName,
        texte: (el.textContent || '').trim().slice(0, 40),
        ecrete: `${el.scrollHeight - el.clientHeight} px masqués (scrollHeight ${el.scrollHeight} > clientHeight ${el.clientHeight})`,
      };
      if (overflowVoulus.some((s) => el.matches(s))) clampes.push(entree);
      else tronques.push(entree);
    }
  });

  // Tâche 13 — la liste s'arrêtait à `.ambiance, .commande, .tuile, .xl`. Les quatre cibles
  // tactiles nées avec la carte média et les blocs de mode (`rendu/media.ts`, `rendu/modes.ts`)
  // n'y étaient PAS, et c'est très exactement pour ça que le défaut des boutons de transport
  // tombés à ~57 px sous le `flex-shrink` par défaut (revue de la tâche 6, cf. le long commentaire
  // de `.media-rangee` dans `base.css`) n'a été trouvé qu'à la lecture du CSS, à la main : la
  // seule machine capable de le voir ne regardait pas ces éléments-là.
  //   `.disque`       — précédent / pause / lecture / suivant (cadre de carte), volume − / +
  //   `.mode-action`  — « Retour base » du mode ménage
  // Revue tâche 15 (I2) : la LARGEUR est relevée en même temps que la hauteur, et comparée au
  // plancher DÉCLARÉ de l'élément quand il en a un (`planchersLargeur`, cf. son commentaire en
  // tête de ce fichier). `plancherLargeur === null` = aucune largeur déclarée, donc rien à
  // exiger : mieux vaut un contrôle qui dit franchement ce qu'il ne couvre pas qu'un plancher
  // uniforme qui rougirait sur toutes les tuiles de grille.
  // Tâche 10 : `.mn-bouton`/`.mn-nouveau`/`.mn-ligne`/`.mn-etiquette` (minuteurs) et `.vt-bouton`
  // (voiture) rejoignent la liste, même raisonnement qu'au-dessus pour les cibles média — un
  // vérificateur qui ne regarde pas ces éléments ne peut jamais les voir rétrécir. `.mn-ligne`
  // n'est PAS elle-même une cible (aucun `@pointerdown` dessus, seuls ses enfants `.mn-bouton`
  // répondent au doigt) : elle est mesurée quand même pour son invariant de hauteur (62 px,
  // `base.css`), qui doit rester cohérent avec les deux `.mn-bouton` qu'elle porte.
  // Tâche 12 : la vue `#recette` (nav, actions, panneau d'ingrédients, bouton de minuteur inline)
  // en était totalement absente — exactement le même angle mort que celui documenté ci-dessus pour
  // la carte média avant la tâche 13, et pour la même raison : sans ces sélecteurs, la mesure
  // « aucune cible < 62 px » de cette tâche passerait toujours au vert, qu'un `min-height` ait
  // régressé ou non.
  //   `.recette-nav > *`     — flèches précédent/suivant (étapes ET pagination des ingrédients)
  //   `.recette-actions > *` — Ingrédients / Réduire / Terminer
  //   `.recette-minuteur`    — bouton de minuteur inline, posé au milieu du texte d'une étape
  //   `.ing-retirer`         — croix de retrait d'un ingrédient (icône seule, 62×62)
  //   `.ing-actions > *`     — Retirer tout / Fermer, dans le panneau
  // Media card UX (2026-11-30): the volume and seek slide bars (`.media-vol-piste`,
  // `.media-seek-piste`) are touch targets too, judged against their own declared 44 px height
  // floor (`planchersHauteur`); without them here a bar shrunk to 30 px would pass unseen.
  const cibles = [...app.querySelectorAll(
    '.ambiance,.commande,.tuile,.xl,.disque,.mode-action,'
    + '.mn-bouton,.mn-nouveau,.mn-ligne,.mn-etiquette,.vt-bouton,'
    + '.recette-nav > *,.recette-actions > *,.recette-minuteur,.ing-retirer,.ing-actions > *,'
    + '.media-vol-piste,.media-seek-piste')]
    .map((e) => {
      const b = e.getBoundingClientRect();
      const declare = Object.entries(planchersLargeur).find(([sel]) => e.matches(sel));
      const hauteur = Object.entries(planchersHauteur).find(([sel]) => e.matches(sel));
      return {
        classe: e.className,
        h: Math.round(b.height),
        l: Math.round(b.width),
        plancherHauteur: hauteur ? hauteur[1] : cibleMin,
        plancherLargeur: declare ? declare[1] : null,
      };
    });

  // Ronde de correction 2 (relecteur, LE PLUS IMPORTANT) : jusqu'ici, ce vérificateur ne juge que
  // la géométrie — jamais si l'écran mesuré est le vrai tableau de bord ou un message d'erreur. Un
  // écran bloqué en permanence sur « Connexion impossible » (`startupError()`, `demarrage.ts`)
  // ou « Session » (`sessionAbsente()`, même fichier) passait donc `jugerResultat` haut la main :
  // ces deux gabarits ne débordent pas, n'ont aucune cible tactile trop petite (ils n'en ont
  // AUCUNE), aucun contraste insuffisant. Un vérificateur qui ne peut jamais voir l'application
  // réellement en panne ne vaut rien pour son usage principal (valider les prochaines bascules de
  // tablettes, cf. brief).
  //
  // Détection sans nouveau mécanisme : ces deux gabarits partagent une classe déjà présente et
  // déjà porteuse de sens dans l'app réelle — `.cap`, la classe du bandeau (`rendreBandeau`,
  // `rendu/bandeau.ts`) — réutilisée telle quelle comme conteneur unique de ces deux écrans de
  // repli (`demarrage.ts`). Sur l'écran normal (jour), `.cap` est TOUJOURS accompagné d'un frère
  // `.corps` (`dessiner()` rend bandeau + corps ensemble, sous la racine `.ecran`) ; sur les
  // écrans de repli, `.cap` est seul, sans `.corps`. Cette différence structurelle est fiable —
  // et respecte l'écran de nuit (`rendreNuit`, `.nuit`, légitimement très dépouillé : « aucune
  // commande » par conception, cf. son docstring) autant que la vue « Toute la maison »
  // (`rendreMaison`, `.corps` seul, sans `.cap`) : aucun des deux n'utilise `.cap`, donc aucun des
  // deux n'est jamais signalé par ce contrôle, quelle que soit sa sobriété.
  // 2026-08-28 : recherche EN PROFONDEUR (`querySelector`), plus en enfant direct de `#app`.
  // L'accueil enveloppe désormais bandeau et corps dans sa racine de vue `.ecran`
  // (`demarrage.ts`) — un relevé sur `app.children` n'y voyait plus ni `.cap` ni `.corps` et ne
  // pouvait plus rien conclure, alors que la question posée ici (« l'écran mesuré est-il un
  // gabarit de repli ? ») ne dépend pas de la profondeur : les deux replis rendent `.cap` SEUL,
  // sans aucun `.corps`, où qu'ils vivent dans l'arbre.
  const aBandeau = app.querySelector('.cap') !== null;
  const aCorps = app.querySelector('.corps') !== null;
  const ecranIndisponible = aBandeau && !aCorps;

  // --- Contraste texte/fond : compose les fonds de la racine vers la feuille (alpha over),
  // puis compare au texte composé sur ce fond, en ratio WCAG. ---
  function couleur(rgba) {
    const m = /rgba?\(([^)]+)\)/.exec(rgba || '');
    if (!m) return null;
    const p = m[1].split(',').map((s) => parseFloat(s));
    return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
  }
  function composer(dessus, dessous) {
    const a = dessus.a;
    return { r: dessus.r * a + dessous.r * (1 - a), g: dessus.g * a + dessous.g * (1 - a),
             b: dessus.b * a + dessous.b * (1 - a) };
  }
  function fondEffectif(el) {
    const chaine = [];
    for (let n = el; n; n = n.parentElement) chaine.unshift(n);
    let fond = { r: 255, g: 255, b: 255 };   // repli : ne devrait jamais servir (html a un fond)
    for (const n of chaine) {
      const c = couleur(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0) fond = composer(c, fond);
    }
    return fond;
  }
  function luminance(c) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function ratioContraste(c1, c2) {
    const l1 = luminance(c1);
    const l2 = luminance(c2);
    const [haut, bas2] = l1 > l2 ? [l1, l2] : [l2, l1];
    return (haut + 0.05) / (bas2 + 0.05);
  }

  const contrastes = [];
  app.querySelectorAll('*').forEach((el) => {
    if (el.closest('svg')) return;
    const aDuTexte = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || '').trim().length > 0);
    if (!aDuTexte) return;
    const brutTexte = couleur(getComputedStyle(el).color);
    if (!brutTexte) return;
    const fond = fondEffectif(el);
    const texte = composer(brutTexte, fond);
    contrastes.push({
      ratio: Math.round(ratioContraste(texte, fond) * 100) / 100,
      element: el.className || el.tagName,
      texte: (el.textContent || '').trim().slice(0, 30),
    });
  });

  // Tâche 13 — LE JEU RÉELLEMENT DEMANDÉ PAR LE CONTENU. `marge` seule ne peut pas répondre à
  // « ce mode tient-il dans 585 px, et avec combien de reste ? » : `.corps` est en `flex: 1` et
  // `.xl` (le bouton « Toute la maison ») porte `margin-top: auto`, donc TOUT l'espace libre est
  // absorbé par cette marge et le dernier élément touche toujours le bas du cadre. `marge` vaut
  // donc 0 pour n'importe quel mode qui ne déborde pas, quel que soit son contenu réel — un
  // chiffre qui ne dit rien de ce qu'il reste. On mesure ici le blanc que cette marge automatique
  // a avalé (l'écart entre `.xl` et son frère précédent, moins la gouttière normale de `.corps`) :
  // c'est exactement le budget encore disponible.
  // `null` et NON `0` quand l'ancre manque (ronde de correction 1) : sans `.corps > .xl`, ce
  // blanc n'est pas nul, il est INCONNU. Le rendre `0` faisait rapporter « 585 px, reste 0 px »
  // — un mode au ras du plafond — et le faisait juger conforme dans la foulée : la valeur la plus
  // alarmante possible produite par l'absence de mesure, jamais par une mesure. L'appelant doit
  // pouvoir distinguer « il ne reste rien » de « je n'ai pas pu mesurer », et refuser la seconde.
  // Tâche 10 bis : `.mn-reglage > .xl` rejoint le sélecteur — la sous-vue `#minuteur` est
  // maintenant, elle aussi, un enfant DIRECT de `#app` avec son propre bouton « Retour » en
  // `margin-top: auto` (même gabarit que `.corps`), mais sa racine ne porte pas la classe
  // `.corps` (cf. `rendu/minuteur.ts`/`base.css`). Sans cet ajout, cette sous-vue retomberait
  // silencieusement sur « jeu non mesurable » alors que son contenu est parfaitement mesurable.
  let jeu = null;
  const xl = app.querySelector('.corps > .xl, .mn-reglage > .xl');
  const precedent = xl ? xl.previousElementSibling : null;
  if (xl && precedent) {
    const gouttiere = parseFloat(getComputedStyle(xl.parentElement).rowGap) || 0;
    jeu = Math.max(0, Math.round(
      xl.getBoundingClientRect().top - precedent.getBoundingClientRect().bottom - gouttiere));
  }

  return {
    marge: Math.round(cadre.bottom - bas),
    margeDroite: Math.round(cadre.right - droite),
    jeu,
    debords: [...new Set(debords)],
    cibles: cibles.length,
    // Informational: the smallest target and ITS floor, so a 44 px slide bar never reads as a
    // fault next to the 62 px of every other target.
    minCible: cibles.length ? Math.min(...cibles.map((c) => c.h)) : null,
    plancherMinCible: cibles.length
      ? cibles.reduce((a, c) => (c.h < a.h ? c : a)).plancherHauteur : null,
    // Each target against ITS floor (`planchersHauteur`, else `cibleMin`).
    ciblesFautives: cibles.filter((c) => c.h < c.plancherHauteur)
      .map((c) => ({ classe: c.classe, h: c.h, plancher: c.plancherHauteur })),
    // Revue tâche 15 (I2). Seules les cibles à largeur DÉCLARÉE participent : les autres n'ont
    // pas de promesse à tenir.
    ciblesLargeur: cibles.filter((c) => c.plancherLargeur !== null).length,
    largeursFautives: cibles
      .filter((c) => c.plancherLargeur !== null && c.l < c.plancherLargeur)
      .map((c) => ({ classe: c.classe, l: c.l, h: c.h, plancher: c.plancherLargeur })),
    tronques,
    clampes,
    contrastesFautifs: contrastes.filter((c) => c.ratio < contrasteMin),
    pireContraste: contrastes.length ? contrastes.reduce((a, b) => (a.ratio < b.ratio ? a : b)) : null,
    ecranIndisponible,
  };
}
