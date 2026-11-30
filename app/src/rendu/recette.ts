/** Vue « Recette » (2026-08-17) : troisième sous-vue de l'application, au même titre que « Toute la
 *  maison » (`rendu/maison.ts`), « Tâches » (`rendu/taches.ts`) et le réglage de minuteur
 *  (`rendu/minuteur.ts`) — un seul niveau de profondeur, jamais l'une dans l'autre.
 *
 *  Atteinte de deux façons, qui visent la MÊME chose : le bloc central de l'accueil (le repas
 *  suivant, ou la recette réduite) et la tuile « Recette » de la grille.
 *
 *  AUCUN GESTE : l'ancienne page autonome de recettes tournait au swipe, interdit ici — deux
 *  flèches de 62 px les remplacent. Deux sorties distinctes : « Réduire » garde la recette en cours
 *  (mode `recette`, cf. `modes.ts`), « Terminer » la ferme. */
import { html, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { icone } from './icones';
import { assainir, MOTIF_TAG } from '../recette';
import { formaterRestant } from '../minuteur';
import { numberFormat, t } from '../i18n';

/** Une ligne du plan de décrément (`home_stock/meal/preview`), telle que la tablette la LIT.
 *  Ni `product_id`, ni `batches`, ni `needed`/`available` : la tablette ne retire rien, elle
 *  montre ce qui sera décrémenté et ce qui manque. Ce qui n'est pas affiché n'entre pas ici. */
export type LigneIngredient = {
  /** `product_name`, ou le texte brut de la ligne quand aucun produit n'est apparié. */
  nom: string;
  /** `label` : la quantité telle qu'on la lit en cuisinant (« 200 g », « 1 cs »). */
  quantite: string;
  /** `status === 'short'` : le stock ne couvre pas cette ligne. */
  manque: boolean;
};

export type VueRecette = {
  etiquette: string;
  plat: string;
  /** Pages déjà découpées ET sous-découpées par l'appelant (`decouperPages`, `scinderSelonHauteur`). */
  pages: string[];
  page: number;
  ingredients?: LigneIngredient[];
  panneauOuvert: boolean;
  horsLigne: boolean;
  /** Les minuteurs de la pièce tels que HA les publie (`listerMinuteurs`, `minuteur.ts`). Le
   *  décompte affiché sur un bouton vient de LÀ, jamais d'un compte à rebours local : Android tue
   *  régulièrement l'app, et un décompte porté par la page mentirait après un rechargement. */
  minuteurs: { nom: string; restantS: number; actif: boolean }[];
  /** Au moins un des trois créneaux est au repos (`premierSlotLibre`). */
  slotLibre: boolean;
  /** État d'armement de la clé `terminer`, porté par `demarrage.ts` — même mécanisme à deux
   *  appuis que la vue « Tâches » (`creerArmement`, `cochage.ts`). Ce rendu ne fait qu'AFFICHER
   *  l'état qu'on lui donne, il n'arme jamais rien lui-même.
   *
   *  Une seule clé désormais : les clés `ing:<produit>` et `tout` sont mortes avec le geste de
   *  retrait (lot 6). `armee` garde sa signature à clé pour rester le même mécanisme que partout
   *  ailleurs, pas deux façons de dire « armé ». */
  armee: (cle: string) => boolean;
  /** Un refus du serveur, déjà traduit en français par le composant (`messages.py`). Affiché à la
   *  place de l'étiquette : une ligne qui existe déjà, donc ZÉRO pixel ajouté — et rien n'est
   *  effacé de l'écran, ni les étapes, ni les boutons. */
  message?: string;
  /** Page courante DU PANNEAU d'ingrédients (distincte de `page`, qui pagine les étapes). Porté
   *  par l'appelant comme `page` : ce rendu ne fait que lire l'index, jamais le muter. */
  pageIngredients: number;
};

/** Ce qu'il faut de `VueRecette` pour fabriquer un bouton de minuteur — `pageAvecMinuteurs`,
 *  `boutonMinuteur` et `mesurerHorsEcran` (`rendu/recette-scinder.ts`, `reScinder`) n'ont besoin de rien d'autre.
 *  Nommé pour éviter un `as VueRecette` à l'appel depuis `reScinder`, qui ne dispose légitimement
 *  QUE de ces deux champs (l'appelant, `demarrage.ts`, les extrait de son propre état). */
export type ContexteMinuteurs = Pick<VueRecette, 'minuteurs' | 'slotLibre'>;

export type ActionsRecette = {
  page(n: number): void;
  reduire(): void;
  /** Deux appuis, arbitrés par `demarrage.ts` : le premier arme, le second valide le repas
   *  (`home_stock/meal/validate`, irréversible). Ce rendu appelle la même action aux deux. */
  terminer(): void;
  ouvrirPanneau(): void;
  fermerPanneau(): void;
  minuteur(nom: string, secondes: number): void;
  pageIngredients(n: number): void;
};

let actions: ActionsRecette = {
  page: () => {}, reduire: () => {}, terminer: () => {}, ouvrirPanneau: () => {},
  fermerPanneau: () => {}, minuteur: () => {}, pageIngredients: () => {},
};
export function brancherRecette(a: ActionsRecette) { actions = a; }

/** Un `<` n'ouvre une balise que suivi d'une lettre ASCII, `/`, `!` ou `?` — le « tag open state »
 *  de HTML5. Un `<` suivi d'autre chose (espace, chiffre, fin de chaîne) est du texte ordinaire :
 *  « attendre 3 < 5 » ne doit pas faire basculer le scan en mode balise jusqu'au PROCHAIN `>` réel,
 *  ce qui avalerait silencieusement tout tag `#nom:secondes` situé entre les deux (round 2, faux
 *  positif absent des recettes actuelles mais latent — ce HTML est écrit à la main). */
function estOuvertureBalise(s: string, i: number): boolean {
  const suivant = s[i + 1];
  return suivant !== undefined && /[a-zA-Z/!?]/.test(suivant);
}

/** Fin d'une balise ouverte en `debut` (un `<` déjà validé par `estOuvertureBalise`). Un `>` entre
 *  guillemets simples ou doubles ne la termine pas — sans quoi `<img alt="a > b">` couperait la
 *  balise au milieu de son attribut `alt` (round 2). Balise non refermée → fin de chaîne. */
function finBalise(s: string, debut: number): number {
  let guillemet: string | null = null;
  let j = debut + 1;
  while (j < s.length) {
    const c = s[j];
    if (guillemet) {
      if (c === guillemet) guillemet = null;
    } else if (c === '"' || c === "'") {
      guillemet = c;
    } else if (c === '>') {
      return j + 1;
    }
    j++;
  }
  return s.length;
}

/** Découpe le HTML d'une page sur les tags `#nom:secondes` et rend un tableau alterné
 *  texte/bouton. Le HTML entre deux tags est assaini puis injecté tel quel ; le tag lui-même
 *  DISPARAÎT du texte — il est devenu un bouton, le laisser en clair afficherait « #Pâtes:600 »
 *  au milieu d'une consigne de cuisine.
 *
 *  `MOTIF_TAG` ne cherche QUE dans les zones hors balise : un attribut comme
 *  `style="color:#888;font-size:14px"` produisait 4 FAUX POSITIFS (« 888;font-size » pris pour un
 *  nom de minuteur). Recompté le 2026-08-17, sur les 87 recettes du catalogue d'alors : un scan
 *  NAÏF (attributs compris) trouve 102 correspondances, le scan hors balise en trouve 98 — ces
 *  4 de différence sont exactement les faux positifs. 102 et 98 désignent donc DEUX ensembles
 *  différents (ce que le tag de minuteur `MOTIF_TAG` capturerait sans discernement, et les vrais
 *  tags), et non deux comptages du même. La frontière entre
 *  zone « dans balise » et zone « hors balise » suit `estOuvertureBalise`/`finBalise` ci-dessus,
 *  pas un simple indexOf de `<`/`>` — voir leurs commentaires pour les deux cas qu'un scan naïf
 *  casse (un `<` isolé dans le texte, un `>` dans un attribut entre guillemets). */
export function pageAvecMinuteurs(brut: string, v: ContexteMinuteurs): unknown[] { // policy: allow-fr (legacy name, exported for recette-scinder.ts)
  const morceaux: unknown[] = [];
  let tampon = '';
  const vider = () => { if (tampon !== '') { morceaux.push(unsafeHTML(assainir(tampon))); tampon = ''; } };
  let i = 0;
  while (i < brut.length) {
    if (brut[i] === '<' && estOuvertureBalise(brut, i)) {
      // Zone « dans balise » (nom de balise + attributs) : recopiée telle quelle, jamais scannée —
      // c'est elle qui porte les faux positifs comme `color:#888;font-size:14px`.
      const j = finBalise(brut, i);
      tampon += brut.slice(i, j);
      i = j;
    } else {
      // Zone « hors balise » : seul endroit où un vrai tag `#nom:secondes` peut apparaître. Elle
      // s'arrête à la prochaine VRAIE ouverture de balise, pas au premier `<` littéral.
      let j = i;
      while (j < brut.length && !(brut[j] === '<' && estOuvertureBalise(brut, j))) j++;
      const texte = brut.slice(i, j);
      let curseur = 0;
      for (const m of texte.matchAll(MOTIF_TAG)) {
        tampon += texte.slice(curseur, m.index);
        vider();
        morceaux.push(boutonMinuteur(m[1].trim(), Number(m[2]), v));
        curseur = (m.index ?? 0) + m[0].length;
      }
      tampon += texte.slice(curseur);
      i = j;
    }
  }
  vider();
  return morceaux;
}

function boutonMinuteur(nom: string, secondes: number, v: ContexteMinuteurs): TemplateResult {
  const enCours = v.minuteurs.find((m) => m.nom === nom);
  // Sans créneau libre, un appui ne pourrait rien lancer : le bouton le DIT (grisé) plutôt que de
  // rester engageant et de ne rien faire — même règle que `tuileMinuteur(sature)`.
  const inactif = enCours === undefined && !v.slotLibre;
  // REVUE FINALE : la classe `encours` (fond `--md-primary`, la peinture d'un décompte VIVANT)
  // n'est posée que sur un minuteur RÉELLEMENT EN MARCHE. Un minuteur en PAUSE porte un restant
  // FIGÉ — le peindre comme s'il descendait est le mensonge à l'écran que ce projet refuse partout
  // ailleurs (cf. `VueMinuteur.actif`, `minuteur.ts`, et le même défaut sur le bloc réduit,
  // `demarrage.ts`). CONSÉQUENCE ASSUMÉE : un minuteur en pause reprend l'apparence d'un bouton non
  // lancé, tout en affichant son restant réel (4:12 au lieu des 10:00 du tag) — et un appui le
  // reprend, comme avant. Lui donner un TROISIÈME état visuel demanderait un jeton de couleur de
  // plus, à mesurer au contraste (≥ 5:1) : hors du périmètre de cette vague de correction.
  const classes = ['recette-minuteur', enCours?.actif ? 'encours' : '', inactif ? 'inactif' : '']
    .filter((c) => c !== '').join(' ');
  return html`<span class="${classes}"
    @pointerdown=${() => { if (!inactif) actions.minuteur(nom, secondes); }}>
    ${icone('minuteur')}${formaterRestant(enCours ? enCours.restantS : secondes)}</span>`;
}

/** 4 lignes par page. Le budget de `.ing-liste` n'est PAS les ~395 px entiers de la zone de
 *  contenu (round 1, erroné) : `.ing-panneau` doit AUSSI loger `.ing-actions` (~62 px) et son
 *  propre `gap: 8px` avant d'atteindre `.ing-liste` — soit ~395 − 62 − 8 ≈ 325 px réels.
 *  4 × 62 px (hauteur mini d'une ligne) + 3 × 8 px (le `gap` de `.ing-liste`) = 272 px, avec une
 *  marge réelle sous ces 325 px (5 lignes en aurait pris 342, au-dessus du budget). Recompté sur
 *  le catalogue (2026-08-17), 87 recettes — dont 73 portent au moins un ingrédient :
 *  3,7 ingrédients en moyenne (4,4 sur les seules recettes pourvues), jusqu'à 10 ; 34 des 73
 *  dépassent ces 4 lignes et se paginent donc, 9 dépassent 7. Un panneau qui défile
 *  (`overflow: auto`) reposerait sur le geste de scroll,
 *  interdit sur ces tablettes ; on pagine donc, comme les étapes. La mesure définitive reste
 *  `outils/verifier-rendu.mjs` en fin de lot, sur le panneau réellement ouvert. */
const MAX_LIGNES_ING = 4;

function pagesIngredients(v: VueRecette): number {
  return Math.max(1, Math.ceil((v.ingredients ?? []).length / MAX_LIGNES_ING));
}

/** Borne un index de page reçu de l'appelant à l'intervalle valide `[0, nbPages-1]` : un index
 *  hors bornes (ex. panneau rouvert sur une recette qui a depuis moins de pages) ne doit jamais
 *  produire une page blanche ni un indicateur du type « 4/1 ». Sert aux deux paginations (étapes
 *  ET ingrédients) — le même bug touchait déjà silencieusement `v.page`. */
function pageBornee(page: number, nbPages: number): number {
  return Math.min(Math.max(page, 0), nbPages - 1);
}

/** Le panneau RECOUVRE la zone de contenu, dans la MÊME vue : pas de troisième niveau de hash —
 *  l'app en tient deux (accueil → sous-vue), et une recette n'est pas une raison d'en ajouter un.
 *
 *  EN LECTURE SEULE depuis le lot 6 (2026-08-21). Le geste « retirer cet ingrédient » a disparu et
 *  n'est pas remplacé : retirer une quantité est un CHOIX (combien, sur quel lot), et tout geste
 *  qui demande un choix vit dans le panneau du composant, pas au mur. Ce que ce panneau montre est
 *  le plan de décrément que `home_stock/meal/preview` a calculé SANS RIEN ÉCRIRE — c'est-à-dire
 *  exactement ce que « Terminer » fera.
 *
 *  Aucun ingrédient n'est jamais tronqué (pas de « +N » à la « Tâches ») : on ne cuisine pas avec
 *  une liste amputée — la pagination existe pour ça, cf. `MAX_LIGNES_ING`. */
// Tâche 7 (mouvement) — la pastille « manquant » ci-dessous est marquée par INDEX DE PAGE, pas par
// nom d'ingrédient : LigneIngredient ne porte aucun identifiant stable (ni product_id ni uid, cf.
// son commentaire de type plus haut — « la tablette ne retire rien »).
//
// Round 1 (revue) — CORRECTIF DE COMMENTAIRE : la version précédente affirmait qu'un changement de
// page « remplace le bloc entier », ce qui est FAUX. `visibles.map(...)` ci-dessous n'a ni
// `repeat()` ni clé lit : lit réutilise donc les nœuds PAR POSITION et patche leur contenu en
// place — rien n'est détruit ni recréé quand seul le contenu change à un index donné (par exemple
// entre deux pages, où l'ingrédient à l'index 1 change mais le `<span>` DOM, lui, reste le même).
// Le même `data-mvt="detail:manque-<idx>"` peut donc se retrouver porté par le MÊME nœud DOM pour
// deux ingrédients différents à deux pages successives — ce qui est exactement l'index de tableau
// que la règle générale de cette tâche déconseille.
//
// Ce qui rend ça inoffensif n'est PAS l'absence de réutilisation (il y en a), mais l'absence de
// `data-mvt-etat` sur `.ing-stock.manque` : le moteur (`comparer()`, `src/mouvement/diff.ts`) ne
// produit un verdict `mutation` que lorsque `data-mvt-etat` change entre deux relevés d'une même
// clé — sans cet attribut, le patch de contenu que lit effectue en silence n'est jamais intercepté
// ni animé à tort. L'ordre des ingrédients dans une page reste par ailleurs figé (le plan de
// décrément de `home_stock/meal/preview`, jamais réordonné par un geste tactile), donc les seuls
// verdicts réels que ce moteur peut produire ici sont des entrées/sorties légitimes (la pastille
// apparaît/disparaît quand `i.manque` change de valeur à un index donné), jamais une mutation
// muette confondue avec autre chose.
function rendrePanneau(v: VueRecette): TemplateResult {
  const ingredients = v.ingredients ?? [];
  const page = pageBornee(v.pageIngredients, pagesIngredients(v));
  const debut = page * MAX_LIGNES_ING;
  const visibles = ingredients.slice(debut, debut + MAX_LIGNES_ING);
  return html`
    <div class="ing-panneau">
      <div class="ing-liste">
        ${ingredients.length === 0
          ? html`<div class="ing-vide" data-mvt="detail:ing-vide">${t().recipe.noIngredients}</div>` : ''}
        ${visibles.map((i, idx) => html`
            <div class="ing-ligne">
              <div>
                <div class="t">${i.nom}</div>
                <div class="s">${i.quantite}${i.manque
                  ? html` — <span class="ing-stock manque" data-mvt="detail:manque-${idx}"
                          >${t().recipe.missing}</span>` : ''}</div>
              </div>
            </div>`)}
      </div>
      <div class="ing-actions">
        <div class="ing-fermer" @pointerdown=${() => actions.fermerPanneau()}>${t().recipe.close}</div>
      </div>
    </div>`;
}

export function rendreVueRecette(v: VueRecette): TemplateResult {
  // La rangée de flèches est PARTAGÉE : elle pagine les étapes hors panneau, les ingrédients une
  // fois le panneau ouvert — zéro pixel de plus, zéro nouveau bouton, le même geste que le reste
  // de la vue. `nbPages`/`pageActuelle` et l'action appelée suivent donc `v.panneauOuvert`.
  const nbPages = v.panneauOuvert ? pagesIngredients(v) : Math.max(1, v.pages.length);
  const pageActuelle = pageBornee(v.panneauOuvert ? v.pageIngredients : v.page, nbPages);
  const premiere = pageActuelle <= 0;
  const derniere = pageActuelle >= nbPages - 1;
  const aller = (n: number) => (v.panneauOuvert ? actions.pageIngredients(n) : actions.page(n));
  // « Terminer » est IRRÉVERSIBLE (`home_stock/meal/validate` : « Cook, then eat. Not reversible
  // at lot 3, and the screen says so »). Le second appui doit donc dire ce qu'il fait — et le dire
  // en ENTIER. La phrase vit dans `.etiquette`, sur toute la largeur du cadre : la mettre dans le
  // bouton, une colonne de grille sur trois à 14 px, la ferait passer à quatre lignes et grandir
  // la rangée d'actions. Le lot n'ajoute pas un pixel.
  const arme = v.armee('terminer');
  const entete = arme ? t().recipe.finishArmed : v.etiquette;
  return html`
    <div class="corps recette" data-mvt="vue:recette">
      <div class="etiquette ${v.horsLigne ? 'hl' : ''}">
        ${v.horsLigne ? t().offline : v.message ?? entete}
        <span class="recette-pages">${t().recipe.pages(numberFormat().format(pageActuelle + 1), numberFormat().format(nbPages))}</span>
      </div>
      <div class="recette-titre">${v.plat}</div>
      ${v.panneauOuvert ? rendrePanneau(v)
        : html`<div class="recette-page">${pageAvecMinuteurs(v.pages[pageActuelle] ?? '', v)}</div>`}
      <div class="recette-nav">
        <div class="recette-prec ${premiere ? 'inactif' : ''}"
             @pointerdown=${() => { if (!premiere) aller(pageActuelle - 1); }}>
          ${icone('precedent')}</div>
        <div class="recette-suiv ${derniere ? 'inactif' : ''}"
             @pointerdown=${() => { if (!derniere) aller(pageActuelle + 1); }}>
          ${icone('suivant')}</div>
      </div>
      <div class="recette-actions">
        <div class="recette-ingredients" @pointerdown=${() => actions.ouvrirPanneau()}>
          ${icone('list')}${t().recipe.ingredients}</div>
        <div class="recette-reduire" @pointerdown=${() => actions.reduire()}>
          ${icone('home')}${t().recipe.collapse}</div>
        <div class="recette-terminer ${v.horsLigne ? 'inactif' : ''} ${arme ? 'armee' : ''}"
             @pointerdown=${() => { if (!v.horsLigne) actions.terminer(); }}>
          ${icone('coche')}${arme ? t().recipe.confirm : t().recipe.finish}</div>
      </div>
    </div>`;
}
