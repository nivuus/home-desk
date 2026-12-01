// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';

// `moteurDeTest` (plus bas) attache sa `racine` à `document.body` — nécessaire pour que le double
// de rendu se comporte comme un vrai `#app`. Sans ce nettoyage, les `racine` de tous les tests
// précédents s'empilent dans `document.body` pour la durée du FICHIER (jsdom garde le même
// document entre les `it()`) : plusieurs `#mvt-fantomes` dupliqués finissent par coexister, et le
// sélecteur d'ID scoped de jsdom (`racine.querySelector('#mvt-fantomes')`) peut alors renvoyer
// `null` pour la bonne racine parce qu'un ID dupliqué d'un test antérieur le fait échouer — un
// faux négatif observé en pratique dès le troisième test utilisant `moteurDeTest` dans ce fichier.
afterEach(() => { document.body.innerHTML = ''; });
import { creerMoteur } from '../src/mouvement/moteur';
// Ronde de correction 1 (tâche 3) : les anciennes `@keyframes glisser-entree-*` (retirées de
// `base.css` par cette tâche) vivaient DANS `@media (prefers-reduced-motion: no-preference)` —
// quelqu'un ayant demandé moins de mouvement n'avait donc, jusqu'ici, AUCUNE animation de vue.
// La traversée, plus grande et plus perturbante animation de l'appli (un écran ENTIER qui
// glisse), s'est ainsi retrouvée seule à avoir perdu la protection qu'elle avait — un trou, pas
// un simple oubli de test : `creerMoteur(racine)` (`demarrage.ts`, sans option) n'a jamais eu de
// chemin vers `matchMedia`, contrairement à l'ancien système `niveau`/`Compteur`
// (`src/mouvement.ts`), qui le calcule déjà mais reste entièrement disjoint du moteur.
//
// Ce test exerce le DÉFAUT réel de `estMasquee` (jamais l'`estMasquee: () => false` que
// `moteurDeTest` fige pour isoler les autres suites de tout `matchMedia`) : `creerMoteur` est
// construit ici sans option `estMasquee`, avec seulement `rendre`/`positionDe`/`animer` injectés
// pour rester synchrone et sans DOM réel — même patron que « peint sans animer ni relever quand
// l'écran est éteint » plus haut dans ce fichier, qui prouve la même famille de garde pour
// `document.hidden`.
describe('creerMoteur — prefers-reduced-motion (ronde de correction 1)', () => {
  it('n\'anime aucune traversée de vue sous prefers-reduced-motion: reduce, mais peint quand même', () => {
    const original = (globalThis as any).matchMedia;
    // jsdom ne définit PAS `matchMedia` par défaut (`typeof matchMedia === 'function'` y vaut
    // `false`, cf. `demarrage.ts:272`) : ce test le pose lui-même, comme un vrai navigateur avec
    // la préférence système activée le ferait.
    (globalThis as any).matchMedia = (requete: string) =>
      ({ matches: requete.includes('reduce') }) as MediaQueryList;
    try {
      const racine = document.createElement('div');
      const appels: unknown[] = [];
      const moteur = creerMoteur(racine, {
        rendre: (g) => {
          const calque = racine.querySelector('#mvt-fantomes');
          racine.innerHTML = String(g);
          if (calque) racine.appendChild(calque);
        },
        positionDe: () => [0, 0] as any,
        animer: (...a: any[]) => { appels.push(a); return { finished: Promise.resolve(),
                                                             cancel: () => {} } as any; },
      });
      moteur.peindre('<div data-mvt="vue:accueil"></div>');
      moteur.peindre('<div data-mvt="vue:maison"></div>');
      expect(appels).toEqual([]);
      // Peint quand même : seule l'animation est sautée, jamais le contenu.
      expect(racine.querySelector('[data-mvt="vue:maison"]')).not.toBeNull();
      expect(racine.querySelector('[data-mvt="vue:accueil"]')).toBeNull();
    } finally {
      (globalThis as any).matchMedia = original;
    }
  });
});

// Ronde de correction 2 (tâche 3) : `estMasquee()` (en tête de `peindre()`, avant même le `try`
// du relevé « avant ») n'était protégée par AUCUN garde-fou tant qu'elle se réduisait à
// `document.hidden` — une lecture de booléen qui ne peut pas lever. La ronde de correction 1 y a
// introduit `matchMedia(...).matches`, une expression qui, elle, PEUT lever (prouvé en relecture
// avec un `matchMedia` présent renvoyant `undefined`) — et rien ne garantit qu'une future
// injection d'`estMasquee` (elle est déjà surchargée par TOUTE la suite ci-dessus) ne lève pas
// non plus. Même famille de piège, même remède, que « rendre() qui lève » juste en dessous :
// cette exception ne doit RIEN laisser passer hors de `peindre` — le chemin est distinct (le
// refus en tête de fonction, pas le rendu lui-même), donc un describe séparé plutôt qu'un cas de
// plus dans celui de `rendre()`.
describe('creerMoteur — estMasquee() qui lève ne doit jamais s\'échapper (ronde de correction 2)',
  () => {
    it('une injection d\'estMasquee qui lève ne propage rien, désactive le moteur, et peint quand même', () => {
      const racine = document.createElement('div');
      let rendus = 0;
      const moteur = creerMoteur(racine, {
        rendre: (g) => { rendus++; racine.innerHTML = String(g); },
        positionDe: () => [0, 0],
        animer: () => ({ finished: Promise.resolve(), cancel: () => {} }) as any,
        estMasquee: () => { throw new Error('boum'); },
      });
      expect(() => moteur.peindre('<div data-mvt="tuile:a"></div>')).not.toThrow();
      expect(moteur.actif()).toBe(false);
      // Peint quand même : une panne du GARDE n'est pas une raison de figer l'écran, exactement
      // la même discipline que pour un `rendre()` ou un relevé qui lève.
      expect(rendus).toBe(1);
      expect(racine.querySelector('[data-mvt="tuile:a"]')).not.toBeNull();
    });
  });

// Ronde de correction 1 : le test ci-dessus ne couvre qu'un seul axe de panne — le RELEVÉ
// (`positionDe`) qui lève APRÈS un `rendre()` déjà réussi. Le `rendre()` lui-même peut aussi
// lever (un commit `lit` sur une donnée d'entité malformée) : ni la tentative nominale, ni la
// branche de secours (`!actif || estMasquee()`) ne doivent laisser cette exception s'échapper de
// `peindre` — sans quoi elle remonte jusqu'au `ws.onmessage` de `Connexion`, qui n'a aucun
// `try/catch` sur ce chemin, et un `rendre()` qui échoue une fois échouerait alors INDÉFINIMENT,
// à chaque futur `peindre()`, puisque `actif === false` fait retomber tous les appels suivants
// sur cette même branche de secours.
describe('creerMoteur — rendre() qui lève ne doit jamais s\'échapper', () => {
  it('rendre() qui lève au tout premier appel ne propage rien, et désactive le moteur', () => {
    const racine = document.createElement('div');
    const moteur = creerMoteur(racine, {
      rendre: () => { throw new Error('paf'); },
      positionDe: () => [0, 0],
      animer: () => ({ finished: Promise.resolve(), cancel: () => {} }) as any,
      estMasquee: () => false,
    });
    expect(() => moteur.peindre('<div data-mvt="tuile:a"></div>')).not.toThrow();
    expect(moteur.actif()).toBe(false);
  });

  it('rendre() qui continue de lever ne propage jamais, même après plusieurs peindre() (branche de secours)', () => {
    const racine = document.createElement('div');
    const moteur = creerMoteur(racine, {
      rendre: () => { throw new Error('paf'); },
      positionDe: () => [0, 0],
      animer: () => ({ finished: Promise.resolve(), cancel: () => {} }) as any,
      estMasquee: () => false,
    });
    expect(() => moteur.peindre('<div data-mvt="tuile:a"></div>')).not.toThrow();
    // Le moteur est déjà inactif ici : ces appels retombent tous sur la branche de secours en
    // tête de `peindre` — c'est ELLE, précisément, qu'un `rendre()` qui continue d'échouer (une
    // donnée durablement invalide) mettrait en boucle d'exceptions si elle n'était pas gardée.
    expect(() => moteur.peindre('<div data-mvt="tuile:a"></div>')).not.toThrow();
    expect(() => moteur.peindre('<div data-mvt="tuile:a"></div>')).not.toThrow();
    expect(moteur.actif()).toBe(false);
  });

  // Contre-épreuve : la garantie apportée par `dejaRendu` (round 1) doit survivre à ce correctif —
  // un `rendre()` qui RÉUSSIT n'est jamais rejoué une seconde fois pour la même peinture, y
  // compris quand c'est le relevé « après » (pas le rendu) qui échoue ensuite.
  it('un rendre() qui réussit n\'est jamais rejoué deux fois pour la même peinture', () => {
    const racine = document.createElement('div');
    let rendus = 0;
    const moteur = creerMoteur(racine, {
      rendre: (g) => { rendus++; racine.innerHTML = String(g); },
      positionDe: () => { throw new Error('boum'); },   // le relevé « après » échoue, pas le rendu
      animer: () => ({ finished: Promise.resolve(), cancel: () => {} }) as any,
      estMasquee: () => false,
    });
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    expect(rendus).toBe(1);
  });
});
