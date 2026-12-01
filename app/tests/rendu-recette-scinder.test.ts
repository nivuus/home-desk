// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { brancherRecette, type ContexteMinuteurs } from '../src/rendu/recette';
import {
  decouperEnUnites, etapeSource, etendreIndexSource, reScinder,
} from '../src/rendu/recette-scinder';

import { BASE, actionsFactices, peindre } from './rendu-recette-aides';

describe('decouperEnUnites', () => {
  it('rend un élément par balise de premier niveau, en outerHTML', () => {
    expect(decouperEnUnites('<p>A</p><h3>B</h3>')).toEqual(['<p>A</p>', '<h3>B</h3>']);
  });

  it('rend un nœud texte de premier niveau tel quel — c est lui qui porte un tag posé ENTRE deux balises', () => {
    expect(decouperEnUnites('<p>Avant</p>#Tag:30<p>Après</p>'))
      .toEqual(['<p>Avant</p>', '#Tag:30', '<p>Après</p>']);
  });

  it('écarte les nœuds texte purement blancs (mise en forme du HTML source)', () => {
    expect(decouperEnUnites('<p>A</p>\n  \n<p>B</p>')).toEqual(['<p>A</p>', '<p>B</p>']);
  });

  it('rend un tableau vide pour une chaîne vide', () => {
    expect(decouperEnUnites('')).toEqual([]);
  });

  // Round 2 (revue) : un commentaire HTML n'a pas d'`outerHTML` (`undefined` sur un nœud
  // commentaire) — `.filter(s => s.trim())` levait alors une `TypeError` sur `undefined.trim`,
  // reproduit dans un vrai Chromium par le relecteur. Un écran mural qui LÈVE à la peinture (au lieu
  // d'écrêter) est le pire mode de défaillance de ce projet, et ce HTML est écrit à la main.
  it('ignore un commentaire HTML de premier niveau sans lever', () => {
    expect(() => decouperEnUnites('<p>A</p><!-- note du cuisinier --><p>B</p>')).not.toThrow();
    expect(decouperEnUnites('<p>A</p><!-- note du cuisinier --><p>B</p>'))
      .toEqual(['<p>A</p>', '<p>B</p>']);
  });
});

describe('etendreIndexSource', () => {
  it('ne change rien quand rien n a été ajouté (longueurApres === longueurAvant)', () => {
    expect(etendreIndexSource([0, 1, 2], 1, 3, 3)).toEqual([0, 1, 2]);
  });

  it('duplique l index source de la page coupée sur toutes les sous-pages qui la remplacent', () => {
    // pagesRecette = [A, B, C] (index source [0,1,2]), B (page 1) coupée en 3 sous-pages :
    // longueurApres = 3 - 1 + 3 = 5.
    expect(etendreIndexSource([0, 1, 2], 1, 3, 5)).toEqual([0, 1, 1, 1, 2]);
  });

  it('fonctionne à la première comme à la dernière page', () => {
    expect(etendreIndexSource([0, 1], 0, 2, 3)).toEqual([0, 0, 1]);
    expect(etendreIndexSource([0, 1], 1, 2, 3)).toEqual([0, 1, 1]);
  });
});

/** REVUE FINALE (2026-08-17) — le « Étape N/T » du bloc réduit. Avant ce correctif, `demarrage.ts`
 *  annonçait `pagesRecette.length` (la version SOUS-DÉCOUPÉE) : le total et le numéro changeaient
 *  avec la hauteur du texte peint, contre le spec (§4). Seul endroit où ce compte est vérifiable —
 *  `reScinder` lui-même dépend d'une mesure DOM que jsdom ne fait pas. */
describe('etapeSource', () => {
  it('compte les pages SOURCE, pas les sous-pages : 3 étapes restent 3 après une coupe', () => {
    // Une recette de 3 pages source dont la 2e a été coupée en 3 sous-pages (5 sous-pages en tout).
    const index = [0, 1, 1, 1, 2];
    expect(etapeSource(index, 0)).toEqual({ etape: 1, total: 3 });
    expect(etapeSource(index, 1)).toEqual({ etape: 2, total: 3 });
    // Le milieu de l'étape 2 reste l'étape 2 — jamais « Étape 3/5 » sous les doigts du cuisinier.
    expect(etapeSource(index, 2)).toEqual({ etape: 2, total: 3 });
    expect(etapeSource(index, 3)).toEqual({ etape: 2, total: 3 });
    expect(etapeSource(index, 4)).toEqual({ etape: 3, total: 3 });
  });

  it('reste l identité tant que rien n a été sous-découpé', () => {
    expect(etapeSource([0, 1, 2], 1)).toEqual({ etape: 2, total: 3 });
  });

  it('borne une page hors intervalle plutôt que d afficher « Étape 4/3 »', () => {
    expect(etapeSource([0, 1, 2], 9)).toEqual({ etape: 3, total: 3 });
    expect(etapeSource([0, 1, 2], -4)).toEqual({ etape: 1, total: 3 });
  });

  it('rend 1/1 sur une recette sans page, jamais « 0/1 » ni « 1/0 »', () => {
    expect(etapeSource([], 0)).toEqual({ etape: 1, total: 1 });
  });
});

/** jsdom rend 0 partout pour `offsetHeight`/`scrollHeight`/`clientHeight`/`clientWidth` (aucun
 *  calcul de mise en page) : ces tests forcent `scrollHeight`/`clientHeight` sur `.recette-page` à
 *  la main, et substituent à `mesurerHorsEcran` un `mesurer` de test qui rend des hauteurs
 *  CONTRÔLÉES (5e paramètre injectable de `reScinder`) — jamais la vraie mesure, qui ne peut être
 *  jugée que par `outils/verifier-rendu.mjs` (cf. l'en-tête de `reScinder`). Ce qui EST vérifiable
 *  ici, et qui ne l'était pas avant la revue de la tâche 12 : que la page recomposée reste de la
 *  SOURCE (un tag survit tel quel) et qu'un bouton de minuteur reste VIVANT (répond au doigt) une
 *  fois cette source repeinte par le chemin normal. */
describe('reScinder', () => {
  const V: ContexteMinuteurs = { minuteurs: [], slotLibre: true };

  /** Construit un hôte contenant `.recette-page`, avec `scrollHeight`/`clientHeight` forcés. */
  function fabriquerZone(scrollHeight: number, clientHeight: number): HTMLElement {
    const hote = document.createElement('div');
    const zone = document.createElement('div');
    zone.className = 'recette-page';
    Object.defineProperty(zone, 'scrollHeight', { value: scrollHeight, configurable: true });
    Object.defineProperty(zone, 'clientHeight', { value: clientHeight, configurable: true });
    hote.appendChild(zone);
    return hote;
  }

  const PAGES = ['<p>garde avant</p>', '<p>A</p><p>B</p>', '<p>garde après</p>'];

  it('rend null quand la zone .recette-page est absente', () => {
    expect(reScinder(document.createElement('div'), PAGES, 1, V, () => 100)).toBeNull();
  });

  it('rend null quand la page tient (scrollHeight <= clientHeight)', () => {
    const hote = fabriquerZone(300, 400);
    expect(reScinder(hote, PAGES, 1, V, () => 100)).toBeNull();
  });

  it('rend null quand une seule unité source déborde : rien à couper, elle reste seule', () => {
    const hote = fabriquerZone(900, 400);
    expect(reScinder(hote, ['<p>seule</p>'], 0, V, () => 900)).toBeNull();
  });

  it('rend null quand scinderSelonHauteur ne trouve qu un seul groupe malgré le débordement mesuré', () => {
    // scrollHeight/clientHeight disent que ça déborde, mais les hauteurs MESURÉES (hors écran)
    // tiennent largement dans les 400 px disponibles : la coupe n'aurait aucun effet.
    const hote = fabriquerZone(500, 400);
    expect(reScinder(hote, PAGES, 1, V, () => 50)).toBeNull();
  });

  it('recolle des CHAÎNES SOURCE, jamais du HTML peint : un tag mi-paragraphe survit intact à la coupe', () => {
    const hote = fabriquerZone(600, 300);
    // Le tag est AU MILIEU d'un <p> (cf. revue tâche 12, point 3 : c'est le cas de production, pas
    // le contournement du round précédent).
    const longue = '<p>Verser #Tag:30 puis attendre</p><p>Fin</p>';
    const source = ['<p>garde avant</p>', longue, '<p>garde après</p>'];
    // 2 unités (2 <p>) à 200 px chacune : cumul 200 (tient), +200 = 400 > 300 (déborde) → coupe.
    const resultat = reScinder(hote, source, 1, V, () => 200)!;
    expect(resultat).toHaveLength(4);   // page 0 + 2 sous-pages + page 2
    expect(resultat[0]).toBe(source[0]);
    expect(resultat[1]).toBe('<p>Verser #Tag:30 puis attendre</p>');
    expect(resultat[1]).toContain('#Tag:30');   // le tag SURVIT — ce n'est pas du HTML déjà peint
    expect(resultat[2]).toBe('<p>Fin</p>');
    expect(resultat[3]).toBe(source[2]);
  });

  it('un tag posé ENTRE deux balises (nœud texte de premier niveau) survit aussi à la coupe', () => {
    const hote = fabriquerZone(600, 400);
    const longue = '<p>Avant</p>#Tag:45<p>Après</p>';
    const source = ['<p>garde avant</p>', longue, '<p>garde après</p>'];
    // 3 unités : <p>Avant</p>, le nœud texte "#Tag:45", <p>Après</p>.
    const resultat = reScinder(hote, source, 1, V, (u) => (u.includes('#Tag') ? 500 : 50))!;
    expect(resultat.join('')).toContain('#Tag:45');
  });

  // LE test qui manquait à la revue de la tâche 12 (round 1) : la première version de `reScinder`
  // recollait le DOM déjà peint (`zone.children[i].outerHTML`), où le tag `#Tag:30` avait déjà été
  // remplacé par un `<span class="recette-minuteur">` sans `@pointerdown` — un bouton mort, identique
  // à l'œil, qui ne relance plus rien au doigt. Ce test peint la page RECOMPOSÉE par le chemin réel
  // (`rendreVueRecette` → `pageAvecMinuteurs`) et vérifie qu'un appui déclenche bien `actions.minuteur`.
  it('un appui sur le bouton de minuteur reste vivant après la coupe (appelle actions.minuteur)', () => {
    const hote = fabriquerZone(600, 300);
    const longue = '<p>Verser #Tag:30 puis attendre longuement que ça cuise</p><p>Fin de l étape</p>';
    const source = ['<p>garde avant</p>', longue, '<p>garde après</p>'];
    const resultat = reScinder(hote, source, 1, V, () => 200)!;

    const actions = actionsFactices();
    brancherRecette(actions);
    // La page 1 de `resultat` (celle qui remplace l'ancienne page 1 en premier) porte le tag.
    const vueRendue = peindre({ ...BASE, pages: resultat, page: 1 });
    const bouton = vueRendue.querySelector('.recette-minuteur');
    expect(bouton, 'le bouton de minuteur doit être rendu, vivant, après la coupe').not.toBeNull();
    bouton!.dispatchEvent(new Event('pointerdown'));
    expect(actions.minuteur).toHaveBeenCalledWith('Tag', 30);
  });

  // Round 3 (revue) : les 14 recettes du catalogue sans bloc `.page-recipes` forment une seule
  // unité de premier niveau — `unites.length < 2` rendait `null` avant ce correctif, et un texte
  // assez long restait donc écrêté en silence (round 2, mesuré : 51 px perdus sur une fixture
  // réaliste). `mesurer` ici rend la longueur de la CHAÎNE SOURCE — un budget en « caractères »,
  // pas en pixels, mais qui exerce exactement la même logique de regroupement cumulatif que la
  // vraie mesure (`grouperParHauteur`), de façon entièrement déterministe sous jsdom.
  describe('subdivision d une unité seule trop haute (round 3)', () => {
    it('découpe aux frontières de phrases quand elles suffisent', () => {
      const hote = fabriquerZone(900, 20);
      const page = '<p>Un. Deux. Trois.</p>';
      const resultat = reScinder(hote, [page], 0, V, (s) => s.length)!;
      expect(resultat.length).toBeGreaterThanOrEqual(2);
      // Chaque morceau reste un <p> (le balisage enveloppant survit à la subdivision).
      resultat.forEach((m) => { expect(m.startsWith('<p>')).toBe(true); expect(m.endsWith('</p>')).toBe(true); });
      // Coupe À UNE FRONTIÈRE DE PHRASE : chaque morceau, débarrassé de ses balises, se termine par
      // un point (jamais au milieu d'une phrase).
      resultat.forEach((m) => { expect(m.replace(/<\/?p>/g, '').trim()).toMatch(/\.$/); });
      // Contenu intégralement présent, dans l'ordre, rien perdu ni dupliqué.
      const recolle = resultat.map((m) => m.replace(/<\/?p>/g, '')).join(' ').replace(/\s+/g, ' ').trim();
      expect(recolle).toBe('Un. Deux. Trois.');
    });

    it('retombe sur la coupe par mots quand une seule phrase est déjà trop haute, sans jamais couper un mot', () => {
      const hote = fabriquerZone(900, 30);
      // Une seule phrase (un seul point, à la toute fin) : `decouperEnPhrases` n'y trouve qu'UNE
      // unité, donc `grouperParHauteur` ne peut pas la scinder — le repli par mots doit prendre le
      // relais.
      const page = '<p>Ceci est une seule phrase interminable qui ne tient pas.</p>';
      const motsSource = 'Ceci est une seule phrase interminable qui ne tient pas.'.split(' ');
      const resultat = reScinder(hote, [page], 0, V, (s) => s.length)!;
      expect(resultat.length).toBeGreaterThanOrEqual(2);
      resultat.forEach((m) => { expect(m.startsWith('<p>')).toBe(true); expect(m.endsWith('</p>')).toBe(true); });
      // Aucun mot coupé : chaque mot de la source apparaît ENTIER dans exactement un morceau, dans
      // l'ordre — reconstitué, la liste de mots est identique à la source.
      const motsRecolles = resultat
        .map((m) => m.replace(/<\/?p>/g, '').trim())
        .join(' ')
        .split(/\s+/);
      expect(motsRecolles).toEqual(motsSource);
    });

    it('abandonne (rend la page telle quelle) quand même un seul mot dépasse la place disponible', () => {
      const hote = fabriquerZone(900, 3);   // budget minuscule
      // UN SEUL mot (aucune espace du tout, un seul point final sans rien après) : `decouperEnPhrases`
      // ET `decouperEnMots` y trouvent chacun un unique segment — ni l'un ni l'autre ne peut produire
      // plus d'un morceau, quel que soit `dispo`.
      const page = '<p>Ununseulmotgeantsansaucuneespacequinepassepas.</p>';
      // `reScinder` rend `null` : la page reste inchangée par l'appelant (`demarrage.ts`) plutôt que
      // de casser ce mot en deux.
      expect(reScinder(hote, [page], 0, V, (s) => s.length)).toBeNull();
    });
  });

  // Round 4 (revue) : `MOTIF_TAG` (`src/recette.ts`) autorise l'espace ET la ponctuation de fin de
  // phrase dans le nom d'un tag — la coupe par phrases/mots du round 3 l'ignorait, et pouvait donc
  // rompre un tag à nom espacé (62 des 98 tags réels du catalogue en portent une, ex.
  // « Cabillaud face 1 ») en le répartissant sur deux pages : le fragment ne matche plus `MOTIF_TAG`
  // au rendu suivant, le tag redevient du texte nu — un bouton mort, la même classe que le round 1.
  describe('un tag à nom espacé n est jamais coupé par la subdivision (round 4)', () => {
    it('un tag réel (#Cabillaud face 1:300) survit intact à une coupe par mots, et redonne un bouton vivant', () => {
      // 24 px : calibré pour que le découpage NAÏF (sans protection des tags) coupe PILE entre
      // « face » et « 1:300 » — vérifié par simulation avant d'écrire ce test, cf. le rapport.
      const hote = fabriquerZone(900, 24);
      // Une seule phrase (un seul point, à la toute fin) : la coupe par phrases ne peut rien, le
      // repli par mots — celui qui ignorait `MOTIF_TAG` avant ce correctif — prend le relais.
      const page = '<p>Cuire le poisson #Cabillaud face 1:300 puis retourner et attendre.</p>';
      const resultat = reScinder(hote, [page], 0, V, (s) => s.length)!;
      expect(resultat.length).toBeGreaterThanOrEqual(2);

      // Le tag reste ENTIER, dans un seul morceau — jamais réparti en fragments qui ne matchent plus
      // `MOTIF_TAG` individuellement (« #Cabillaud » seul, ou « face 1:300 » sans le `#`).
      const indexAvecTag = resultat.findIndex((m) => m.includes('#Cabillaud face 1:300'));
      expect(indexAvecTag, 'le tag doit survivre INTACT dans un morceau').toBeGreaterThanOrEqual(0);
      resultat.forEach((m, i) => {
        if (i === indexAvecTag) return;
        expect(m).not.toContain('#Cabillaud');
        expect(m).not.toContain('1:300');
      });

      // Le morceau qui porte le tag, repeint par le chemin réel, produit un bouton VIVANT — pas la
      // classe de bug que le round 1 avait fermée pour la recomposition, rouverte ici par la
      // subdivision.
      const actions = actionsFactices();
      brancherRecette(actions);
      const vueRendue = peindre({ ...BASE, pages: resultat, page: indexAvecTag });
      const bouton = vueRendue.querySelector('.recette-minuteur');
      expect(bouton, 'le bouton de minuteur doit être rendu, vivant, après la coupe').not.toBeNull();
      bouton!.dispatchEvent(new Event('pointerdown'));
      expect(actions.minuteur).toHaveBeenCalledWith('Cabillaud face 1', 300);
    });

    it('deux tags à noms espacés séparés par du texte long restent chacun entiers, chacun sur sa page', () => {
      // 24 px : calibré pour que le découpage naïf casse LES DEUX tags (« face » séparé de son
      // numéro, sur chacun des deux) — vérifié par simulation avant d'écrire ce test.
      const hote = fabriquerZone(900, 24);
      const page = '<p>#Cabillaud face 1:300 puis attendre un long moment avant de retourner #Cabillaud face 2:180 et servir.</p>';
      const resultat = reScinder(hote, [page], 0, V, (s) => s.length)!;
      expect(resultat.length).toBeGreaterThanOrEqual(2);

      const morceauAvec1 = resultat.find((m) => m.includes('#Cabillaud face 1:300'));
      const morceauAvec2 = resultat.find((m) => m.includes('#Cabillaud face 2:180'));
      expect(morceauAvec1, 'le premier tag doit survivre intact').toBeDefined();
      expect(morceauAvec2, 'le second tag doit survivre intact').toBeDefined();
      // Aucun fragment brisé d'un tag ailleurs que dans son propre morceau.
      resultat.forEach((m) => {
        if (m !== morceauAvec1) { expect(m).not.toContain('#Cabillaud face 1'); }
        if (m !== morceauAvec2) { expect(m).not.toContain('#Cabillaud face 2'); }
      });
    });

    it('le contenu reste intégralement conservé (concaténation identique à la source) malgré les tags', () => {
      const hote = fabriquerZone(900, 24);
      const texteSource = 'Cuire le poisson #Cabillaud face 1:300 puis retourner et attendre.';
      const resultat = reScinder(hote, [`<p>${texteSource}</p>`], 0, V, (s) => s.length)!;
      const recolle = resultat.map((m) => m.replace(/<\/?p>/g, '')).join(' ').replace(/\s+/g, ' ').trim();
      expect(recolle).toBe(texteSource);
    });
  });
});
