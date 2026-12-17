// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, type TemplateResult } from 'lit';
import { lireMarques, positionReelle } from '../src/mouvement/marques';
import { comparer } from '../src/mouvement/diff';
import { Etat } from '../src/etat';
import { renderNextMeal, rendreEntretien, rendreProchainRdv } from '../src/rendu/defaut';
import { renderCardFrame } from '../src/rendu/card-frame';
import * as vacuumCard from '../src/cards/vacuum';
import * as airingCard from '../src/cards/airing';
import { newVacuumState } from '../src/boot/vacuum';
import { frameWith, pieceWith, screenWith } from './card-aides';

// `moteurDeTest` (plus bas) attache sa `racine` à `document.body` — nécessaire pour que le double
// de rendu se comporte comme un vrai `#app`. Sans ce nettoyage, les `racine` de tous les tests
// précédents s'empilent dans `document.body` pour la durée du FICHIER (jsdom garde le même
// document entre les `it()`) : plusieurs `#mvt-fantomes` dupliqués finissent par coexister, et le
// sélecteur d'ID scoped de jsdom (`racine.querySelector('#mvt-fantomes')`) peut alors renvoyer
// `null` pour la bonne racine parce qu'un ID dupliqué d'un test antérieur le fait échouer — un
// faux négatif observé en pratique dès le troisième test utilisant `moteurDeTest` dans ce fichier.
afterEach(() => { document.body.innerHTML = ''; });

/** Fabrique un DOM marqué. `positions` donne la position de chaque clé — jsdom ne calcule aucune
 *  mise en page, `offsetLeft`/`offsetTop` y valent 0 partout : la position est donc INJECTÉE,
 *  comme `raf` et `horloge` le sont déjà dans `src/mouvement.ts`. */
function monter(marques: string[], positions: Record<string, [number, number]> = {}) {
  const racine = document.createElement('div');
  for (const m of marques) {
    const [decl, etat] = m.split('=');
    const el = document.createElement('div');
    el.dataset.mvt = decl;
    if (etat !== undefined) el.dataset.mvtEtat = etat;
    racine.appendChild(el);
  }
  const positionDe = (el: HTMLElement) =>
    (positions[el.dataset.mvt!] ?? [0, 0]) as readonly [number, number];
  return { racine, positionDe };
}

describe('lireMarques', () => {
  it('indexe par la déclaration complète, et retient rôle, clé, état et rang', () => {
    const { racine, positionDe } = monter(
      ['tuile:light.salon=actif', 'tuile:cover.rideau'], { 'tuile:light.salon': [0, 100] });
    const m = lireMarques(racine, positionDe);
    expect([...m.keys()]).toEqual(['tuile:light.salon', 'tuile:cover.rideau']);
    expect(m.get('tuile:light.salon')).toMatchObject({
      role: 'tuile', cle: 'light.salon', etat: 'actif', position: [0, 100], rang: 0 });
    expect(m.get('tuile:cover.rideau')).toMatchObject({ etat: null, rang: 1 });
  });

  it('ignore un rôle inconnu au lieu de lever — une faute de frappe ne tue pas l\'écran', () => {
    const { racine, positionDe } = monter(['turbo:x', 'tuile:ok']);
    expect([...lireMarques(racine, positionDe).keys()]).toEqual(['tuile:ok']);
  });

  it('ignore une déclaration sans clé', () => {
    const { racine, positionDe } = monter(['tuile:', 'tuile']);
    expect(lireMarques(racine, positionDe).size).toBe(0);
  });

});

// C1 (revue finale) — jsdom ne calcule aucune mise en page : `offsetLeft`/`offsetTop`/
// `offsetParent` y valent respectivement 0/0/`null` sur tout élément, donc la chaîne de
// `positionReelle` ne peut être exercée qu'en la simulant à la main (`Object.defineProperty`, les
// trois propriétés étant des accesseurs en lecture seule sur `HTMLElement.prototype`). Ce test
// reproduit la hiérarchie fautive de la revue : des marques posées SOUS des conteneurs
// positionnés (`.media-texte`/`.media-rangee`, `position: relative`) plutôt qu'en enfant direct de
// `racine`, avec un `offsetParent` DISTINCT à chaque étage.
describe('positionReelle (C1 — repère de racine, pas d\'offsetParent)', () => {
  it('remonte la chaîne des offsetParent en accumulant offsetLeft/offsetTop jusqu\'à racine', () => {
    const racine = document.createElement('div');
    const boiteA = document.createElement('div');       // ex. `.media`, position: relative
    const boiteB = document.createElement('div');       // ex. `.media-rangee`, position: relative
    const cible = document.createElement('div');
    cible.dataset.mvt = 'detail:media-sous';
    racine.appendChild(boiteA);
    boiteA.appendChild(boiteB);
    boiteB.appendChild(cible);

    const definir = (el: HTMLElement, left: number, top: number, parent: HTMLElement | null) => {
      Object.defineProperty(el, 'offsetLeft', { value: left, configurable: true });
      Object.defineProperty(el, 'offsetTop', { value: top, configurable: true });
      Object.defineProperty(el, 'offsetParent', { value: parent, configurable: true });
    };
    // Chaîne à TROIS offsetParent distincts, aucun d'eux n'étant `racine` sauf le dernier —
    // exactement la forme qui faisait échouer une simple lecture de `el.offsetLeft` : elle
    // n'aurait rendu que (2, 3), la position de `cible` dans SON SEUL offsetParent (`boiteB`).
    definir(boiteA, 10, 20, racine);
    definir(boiteB, 5, 6, boiteA);
    definir(cible, 2, 3, boiteB);

    const m = lireMarques(racine, positionReelle);
    expect(m.get('detail:media-sous')!.position).toEqual([17, 29]);
  });

  it('un relevé "avant" et un relevé "après" dans le même repère gardent un delta de déplacement juste', () => {
    // Le FLIP d'un déplacement (`comparer`, `diff.ts`) est un delta entre deux positions : il est
    // insensible à un décalage CONSTANT entre les deux relevés, mais seulement si les deux
    // relevés partagent le même repère. Ici la marque bouge de conteneur (boiteA → boiteB, deux
    // offsetParent distincts) entre les deux relevés : sans conversion au repère de `racine`, le
    // delta observé mélangerait un vrai déplacement et un simple changement d'origine.
    const racine = document.createElement('div');
    const boiteA = document.createElement('div');
    const boiteB = document.createElement('div');
    const cible = document.createElement('div');
    cible.dataset.mvt = 'tuile:x';
    racine.appendChild(boiteA);
    racine.appendChild(boiteB);
    boiteA.appendChild(cible);

    const definir = (el: HTMLElement, left: number, top: number, parent: HTMLElement | null) => {
      Object.defineProperty(el, 'offsetLeft', { value: left, configurable: true });
      Object.defineProperty(el, 'offsetTop', { value: top, configurable: true });
      Object.defineProperty(el, 'offsetParent', { value: parent, configurable: true });
    };
    definir(boiteA, 100, 0, racine);
    definir(boiteB, 100, 200, racine);
    definir(cible, 0, 0, boiteA);
    const avant = lireMarques(racine, positionReelle);
    expect(avant.get('tuile:x')!.position).toEqual([100, 0]);

    boiteA.removeChild(cible);
    boiteB.appendChild(cible);
    definir(cible, 0, 0, boiteB);
    const apres = lireMarques(racine, positionReelle);
    expect(apres.get('tuile:x')!.position).toEqual([100, 200]);

    // Le vrai déplacement (dans le repère de `racine`) est de 200 px verticaux — pas la
    // différence entre deux origines locales incohérentes entre elles.
    const dy = apres.get('tuile:x')!.position[1] - avant.get('tuile:x')!.position[1];
    expect(dy).toBe(200);
  });
});

describe('comparer', () => {
  const marque = (decl: string, position: [number, number] = [0, 0], etat: string | null = null) => {
    const [role, cle] = decl.split(':');
    return { role, cle, etat, el: document.createElement('div'), position, rang: 0, ancetres: [] } as any;
  };
  const carte = (...m: any[]) => new Map(m.map((x) => [`${x.role}:${x.cle}`, x]));

  it('rend un déplacement quand la position a changé', () => {
    const v = comparer(carte(marque('tuile:a', [0, 0])), carte(marque('tuile:a', [0, 64])));
    expect(v).toEqual([{ type: 'deplacement', marque: expect.anything(), depuis: [0, 0] }]);
  });

  it('ne rend rien quand rien n\'a bougé', () => {
    expect(comparer(carte(marque('tuile:a')), carte(marque('tuile:a')))).toEqual([]);
  });

  it('rend une entrée pour une clé nouvelle et une sortie pour une clé disparue', () => {
    const v = comparer(carte(marque('tuile:a')), carte(marque('tuile:b')));
    expect(v.map((x) => x.type).sort()).toEqual(['entree', 'sortie']);
  });

  it('rend une mutation quand l\'état change à position égale', () => {
    const v = comparer(carte(marque('tuile:a', [0, 0], null)),
                       carte(marque('tuile:a', [0, 0], 'actif')));
    expect(v).toEqual([{ type: 'mutation', marque: expect.anything(), avant: null }]);
  });

  it('rend déplacement ET mutation quand les deux changent', () => {
    const v = comparer(carte(marque('tuile:a', [0, 0], null)),
                       carte(marque('tuile:a', [0, 64], 'actif')));
    expect(v.map((x) => x.type).sort()).toEqual(['deplacement', 'mutation']);
  });

  // La règle qui évite le feu d'artifice : un écran qui arrive est UN objet, pas quinze.
  it('une traversée de vue CONFISQUE la peinture — aucun verdict interne', () => {
    const v = comparer(
      carte(marque('vue:accueil'), marque('tuile:a', [0, 0])),
      carte(marque('vue:maison'), marque('tuile:b', [0, 99])));
    expect(v).toEqual([{ type: 'traversee', sortante: expect.anything(),
                         entrante: expect.anything(), sens: 'droite' }]);
  });

  it('revenir à l\'accueil pousse dans l\'autre sens', () => {
    const v = comparer(carte(marque('vue:maison')), carte(marque('vue:accueil')));
    expect((v[0] as any).sens).toBe('gauche');
  });

  // 2026-11-06 — the night screen never slides, and no longer changes at once either: the
  // evening palette is already dark, so at 23:00 (and on a wake) nothing carried the change. The
  // whole view dissolves into the other one, and nothing inside it plays on its own.
  it('fond l\'écran de nuit dans la vue suivante, et inversement, sans aucun verdict interne', () => {
    const versNuit = comparer(carte(marque('vue:accueil'), marque('tuile:a')), carte(marque('vue:nuit')));
    expect(versNuit).toEqual([expect.objectContaining({ type: 'dissolve' })]);
    expect((versNuit[0] as any).leaving.cle).toBe('accueil');
    const reveil = comparer(carte(marque('vue:nuit')), carte(marque('vue:accueil'), marque('tuile:a')));
    expect(reveil).toEqual([expect.objectContaining({ type: 'dissolve' })]);
    expect((reveil[0] as any).entering.cle).toBe('accueil');
  });

  // 2026-12-17 (cinema mode) — the cinema views are ambient screens like the night screen, not a
  // place one navigates to: they dissolve too, into each other and into any view. A slide from the
  // colour field let the field drop from fully seen to gone in one frame at the end of the slide
  // (motion bench, `motion/cinema.motion.ts`).
  it('dissolves the cinema views, into any view and into each other', () => {
    for (const [from, to] of [['accueil', 'cinema-ambient'], ['cinema-ambient', 'accueil'],
      ['cinema-ambient', 'cinema-film'], ['cinema-film', 'nuit'], ['maison', 'cinema-film']]) {
      const v = comparer(carte(marque(`vue:${from}`)), carte(marque(`vue:${to}`)));
      expect(v, `${from} -> ${to}`).toEqual([expect.objectContaining({ type: 'dissolve' })]);
    }
  });

  it('un enfant marqué ne sort pas quand son parent marqué sort — un geste, un clone', () => {
    const racine = document.createElement('div');
    const bloc = document.createElement('div');
    bloc.dataset.mvt = 'bloc:media';
    const sous = document.createElement('div');
    sous.dataset.mvt = 'detail:media-sous';
    bloc.appendChild(sous);
    racine.appendChild(bloc);
    const avant = lireMarques(racine, () => [0, 0], () => [10, 10]);

    const apres = lireMarques(document.createElement('div'), () => [0, 0], () => [10, 10]);
    const v = comparer(avant, apres);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ type: 'sortie', marque: { cle: 'media' } });
  });

  it('la même règle vaut à l’entrée', () => {
    const vide = lireMarques(document.createElement('div'), () => [0, 0], () => [10, 10]);
    const racine = document.createElement('div');
    const bloc = document.createElement('div');
    bloc.dataset.mvt = 'bloc:media';
    const sous = document.createElement('div');
    sous.dataset.mvt = 'detail:media-sous';
    bloc.appendChild(sous);
    racine.appendChild(bloc);
    const apres = lireMarques(racine, () => [0, 0], () => [10, 10]);
    expect(comparer(vide, apres)).toHaveLength(1);
  });

  // Round de correction 1 (revue task 5) : ce test s'appelait « mais un déplacement d'enfant reste
  // joué sous un parent qui ne fait que bouger », mais n'exerçait aucun déplacement (positions à
  // [0, 0] aux deux relevés) — seule la mutation y était réellement vérifiée. Renommé pour dire ce
  // qu'il fait ; le vrai cas de déplacement est le test suivant.
  it('mais une mutation d’enfant reste jouée sous un ancêtre marqué stable', () => {
    const racine = document.createElement('div');
    const bloc = document.createElement('div');
    bloc.dataset.mvt = 'bloc:media';
    const ch = document.createElement('div');
    ch.dataset.mvt = 'chiffre:h';
    ch.dataset.mvtEtat = '9';
    bloc.appendChild(ch);
    racine.appendChild(bloc);
    const avant = lireMarques(racine, () => [0, 0], () => [10, 10]);
    ch.dataset.mvtEtat = '10';
    const apres = lireMarques(racine, () => [0, 0], () => [10, 10]);
    expect(comparer(avant, apres)).toEqual([
      expect.objectContaining({ type: 'mutation', avant: '9' }),
    ]);
  });

  // Le vrai pendant « déplacement » du test précédent : ici l'enfant marqué bouge RÉELLEMENT
  // (positions distinctes entre les deux relevés) sous un ancêtre marqué qui reste présent aux
  // deux relevés (ni entrée ni sortie pour lui). C'est le scénario que le commentaire de
  // `sousUnAncetre` illustre — « un chiffre qui roule dans un bloc qui se déplace, ce sont bien
  // deux gestes distincts » —, jusqu'ici jamais réellement exercé.
  it('et un déplacement d’enfant reste joué sous un ancêtre marqué qui reste présent', () => {
    const racine = document.createElement('div');
    const bloc = document.createElement('div');
    bloc.dataset.mvt = 'bloc:media';
    const ch = document.createElement('div');
    ch.dataset.mvt = 'chiffre:h';
    bloc.appendChild(ch);
    racine.appendChild(bloc);
    const avant = lireMarques(racine, () => [0, 0], () => [10, 10]);
    const apres = lireMarques(racine, (el) => (el === ch ? [40, 0] : [0, 0]), () => [10, 10]);
    expect(comparer(avant, apres)).toEqual([
      expect.objectContaining({ type: 'deplacement', depuis: [0, 0] }),
    ]);
  });

  it('une sortie et une entrée de bloc au même rang deviennent UN croisement', () => {
    const racine = document.createElement('div');
    const a = document.createElement('div');
    a.dataset.mvt = 'bloc:repas';
    racine.appendChild(a);
    const avant = lireMarques(racine, () => [0, 40], () => [300, 90]);

    const racine2 = document.createElement('div');
    const b = document.createElement('div');
    b.dataset.mvt = 'bloc:voiture';
    racine2.appendChild(b);
    const apres = lireMarques(racine2, () => [0, 40], () => [300, 90]);

    const v = comparer(avant, apres);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({
      type: 'croisement',
      sortante: { cle: 'repas' },
      entrante: { cle: 'voiture' },
    });
  });

  // 2026-11-06 — paired in document order, never on the measured position: the position moves
  // as soon as anything above changes in the same pass (the door tile that shrinks when the media
  // card arrives), and the pairing then failed into an exit, a hole and a late entry.
  it('deux blocs à des places différentes deviennent quand même UN croisement', () => {
    const racine = document.createElement('div');
    const a = document.createElement('div');
    a.dataset.mvt = 'bloc:alerte';
    racine.appendChild(a);
    const avant = lireMarques(racine, () => [0, 0], () => [300, 90]);

    const racine2 = document.createElement('div');
    const b = document.createElement('div');
    b.dataset.mvt = 'bloc:voiture';
    racine2.appendChild(b);
    const apres = lireMarques(racine2, () => [0, 300], () => [300, 90]);

    expect(comparer(avant, apres)).toEqual([
      expect.objectContaining({ type: 'croisement', sortante: expect.objectContaining({ cle: 'alerte' }),
        entrante: expect.objectContaining({ cle: 'voiture' }) }),
    ]);
  });

  // The swipe that turns the media card into another card: `lit` reuses the card's node and drops
  // its volume buttons, which are then inside nothing. Their ancestry, recorded at the survey,
  // still says they leave WITH the card.
  it('un enfant marqué détaché par lit sort avec son bloc, jamais en fantôme à part', () => {
    const racine = document.createElement('div');
    const carte = document.createElement('section');
    carte.dataset.mvt = 'bloc:media';
    const bouton = document.createElement('div');
    bouton.dataset.mvt = 'detail:volume-plus';
    carte.appendChild(bouton);
    racine.appendChild(carte);
    const avant = lireMarques(racine, () => [0, 0], () => [10, 10]);
    carte.removeChild(bouton);                  // what lit does to the reused node
    carte.dataset.mvt = 'bloc:garde-manger';
    const apres = lireMarques(racine, () => [0, 0], () => [10, 10]);
    expect(comparer(avant, apres).map((v) => v.type)).toEqual(['croisement']);
  });

  // Piège d'appariement (revue tâche 6) : le code retire des éléments de `verdicts` avec
  // `splice(verdicts.indexOf(...), 1)` PENDANT qu'il itère sur `sorties`, une copie filtrée de ce
  // même tableau — les indices bougent donc à chaque retrait. Deux blocs qui se croisent DANS LA
  // MÊME PASSE, à deux places distinctes, doivent produire deux croisements bien appariés
  // (le repas AVEC la voiture, l'agenda AVEC l'alerte) et jamais un mélange (le repas avec
  // l'alerte) ni un verdict perdu en route.
  it('deux croisements de bloc dans la même passe restent appariés chacun à sa place', () => {
    const racine = document.createElement('div');
    const repas = document.createElement('div');
    repas.dataset.mvt = 'bloc:repas';
    const agenda = document.createElement('div');
    agenda.dataset.mvt = 'bloc:agenda';
    racine.appendChild(repas);
    racine.appendChild(agenda);
    const avant = lireMarques(racine,
      (el) => (el === repas ? [0, 40] : [0, 200]), () => [300, 90]);

    const racine2 = document.createElement('div');
    const voiture = document.createElement('div');
    voiture.dataset.mvt = 'bloc:voiture';
    const alerte = document.createElement('div');
    alerte.dataset.mvt = 'bloc:alerte';
    racine2.appendChild(voiture);
    racine2.appendChild(alerte);
    const apres = lireMarques(racine2,
      (el) => (el === voiture ? [0, 40] : [0, 200]), () => [300, 90]);

    const v = comparer(avant, apres);
    expect(v).toHaveLength(2);
    const parCle = (cle: string) => v.find((x) => x.type === 'croisement'
      && (x as any).entrante.cle === cle) as any;
    expect(parCle('voiture')).toMatchObject({ type: 'croisement', sortante: { cle: 'repas' } });
    expect(parCle('alerte')).toMatchObject({ type: 'croisement', sortante: { cle: 'agenda' } });
  });

  // Piège d'appariement, second volet : deux sorties qui partagent la MÊME position (un bloc qui
  // se replie exactement là où un autre vient de disparaître, avant que l'entrée ne s'y pose) ne
  // doivent jamais être appariées à la même entrée. `verdicts.find` s'arrête au premier candidat
  // ET le retire aussitôt (`splice`) : la seconde sortie ne retrouve donc plus rien à sa place et
  // retombe sur un couple sortie + entrée ordinaire — jamais un croisement fantôme partagé.
  it('deux sorties à la même place ne se disputent jamais la même entrée', () => {
    const racine = document.createElement('div');
    const repas = document.createElement('div');
    repas.dataset.mvt = 'bloc:repas';
    const agenda = document.createElement('div');
    agenda.dataset.mvt = 'bloc:agenda';
    racine.appendChild(repas);
    racine.appendChild(agenda);
    // Les deux sortent depuis la MÊME position relevée.
    const avant = lireMarques(racine, () => [0, 40], () => [300, 90]);

    const racine2 = document.createElement('div');
    const voiture = document.createElement('div');
    voiture.dataset.mvt = 'bloc:voiture';
    racine2.appendChild(voiture);
    const apres = lireMarques(racine2, () => [0, 40], () => [300, 90]);

    const v = comparer(avant, apres);
    const croisements = v.filter((x) => x.type === 'croisement');
    expect(croisements).toHaveLength(1);
    // La sortie non appariée reste une sortie sèche, jamais absorbée ni dupliquée.
    expect(v.filter((x) => x.type === 'sortie')).toHaveLength(1);
  });
});
// Ronde de correction 1 (CRITIQUE) : les cinq blocs de mode (repas, entretien, agenda, ménage,
// aération) partageaient tous le littéral `data-mvt="bloc:mode"` — la même clé pour cinq genres
// distincts, rendus dans le MÊME emplacement (`blocCentral`, `demarrage.ts`). `comparer()` indexe
// par la déclaration complète : une clé qui persiste d'un relevé à l'autre, c'est LA MÊME marque
// qui persiste, jamais une entrée + une sortie. Or c'est précisément le contraire de la règle que
// ce marquage existe pour servir (cf. brief tâche 2) : « La clé d'un bloc est son genre, pas son
// contenu — c'est ce qui fait qu'un mode remplacé par un autre produit une sortie ET une entrée ».
// Test d'intégration sur les VRAIES fonctions de rendu (pas des littéraux copiés dans le test) :
// il aurait détecté la clé partagée d'origine.
describe('data-mvt des blocs de mode — une clé par genre (ronde de correction 1)', () => {
  /** The vacuum and airing blocks are stack cards since card-stack task 6: their real frames,
   *  through the one card template (`renderCardFrame`). */
  const etatCartes = () => {
    const etat = new Etat();
    etat.appliquer({ entity_id: 'vacuum.rdc', state: 'cleaning', attributes: {} });
    etat.appliquer({ entity_id: 'binary_sensor.a', state: 'on',
                      attributes: { friendly_name: 'Fenêtre' } });
    return screenWith({ etat, vacuum: newVacuumState(),
      piece: pieceWith({ aspirateur: 'vacuum.rdc', ouvrants: ['binary_sensor.a'] }) });
  };
  const rendreMenage = () => renderCardFrame(vacuumCard.frame(
    { key: 'aspirateur:vacuum.rdc', type: 'aspirateur', rank: 4 }, frameWith(), etatCartes()));
  const rendreAeration = () => renderCardFrame(airingCard.frame(
    { key: 'aeration:binary_sensor.a', type: 'aeration', rank: 2 }, frameWith(), etatCartes()));

  it('les cinq genres de blocs de mode portent chacun une clé data-mvt distincte', () => {
    const cles = new Set<string>();
    const releve = (gabarit: TemplateResult) => {
      const div = document.createElement('div');
      render(gabarit, div);
      const [decl] = lireMarques(div).keys();
      cles.add(decl);
    };
    // Lot 6 : `renderNextMeal` a changé de SOURCE (`sensor.home_stock_next_meal`) — même bloc,
    // même clé `bloc:repas`, ce que ce test vérifie justement. Rien d'autre ne change ici.
    releve(renderNextMeal({ etiquette: 'Dîner', plat: 'Riz', mealId: 1, recetteId: null,
                                manquants: 0 })!);
    releve(rendreEntretien([{ uid: '1', texte: 'Filtre à changer' }])!);
    releve(rendreProchainRdv(
      [{ resume: 'Réunion', debut: '2026-08-03T16:30:00+02:00', estAnniversaire: false }],
      new Date('2026-08-03T14:00:00+02:00'))!);
    releve(rendreMenage());
    releve(rendreAeration());

    expect(cles.size).toBe(5);
  });

  // La conséquence concrète de la clé partagée : sans elle, remplacer le bloc ménage par le bloc
  // aération (la cuisine passe de « robot en train d'aspirer » à « fenêtre ouverte depuis 10 min
  // et chauffage en marche », deux genres réels qui se succèdent au même emplacement) ne produisait
  // NI sortie NI entrée — le vieux bloc restait affiché tel quel, son contenu simplement réécrit
  // en place par `lit`, sans aucune animation. Avec une clé par genre, c'est un changement de
  // déclaration complète : `comparer()` doit y voir deux marques distinctes.
  //
  // Mise à jour tâche 6 — les deux marques sont à la MÊME place (`lireMarques` sans `positionDe`
  // injecté relève `offsetLeft`/`offsetTop`, qui valent 0 partout sous jsdom, donc trivialement
  // égaux ici — exactement le cas réel : le bloc central occupe toujours la même fente fixe).
  // `comparer()` les apparie donc en UN croisement plutôt qu'en la sortie + entrée d'avant cette
  // tâche : c'est la scène que ce test documentait déjà, rejouée avec le nouveau verdict.
  it('remplacer un genre de bloc par un autre produit un croisement', () => {
    const avantEl = document.createElement('div');
    render(rendreMenage(), avantEl);
    const apresEl = document.createElement('div');
    render(rendreAeration(), apresEl);

    const verdicts = comparer(lireMarques(avantEl), lireMarques(apresEl));
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]).toMatchObject({
      type: 'croisement',
      sortante: { cle: 'menage' },
      entrante: { cle: 'aeration' },
    });
  });
});
