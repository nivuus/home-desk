// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Etat } from '../src/etat';
import { rendreBandeau } from '../src/rendu/bandeau';

// `moteurDeTest` (plus bas) attache sa `racine` à `document.body` — nécessaire pour que le double
// de rendu se comporte comme un vrai `#app`. Sans ce nettoyage, les `racine` de tous les tests
// précédents s'empilent dans `document.body` pour la durée du FICHIER (jsdom garde le même
// document entre les `it()`) : plusieurs `#mvt-fantomes` dupliqués finissent par coexister, et le
// sélecteur d'ID scoped de jsdom (`racine.querySelector('#mvt-fantomes')`) peut alors renvoyer
// `null` pour la bonne racine parce qu'un ID dupliqué d'un test antérieur le fait échouer — un
// faux négatif observé en pratique dès le troisième test utilisant `moteurDeTest` dans ce fichier.
afterEach(() => { document.body.innerHTML = ''; });
import { creerMoteur } from '../src/mouvement/moteur';
import { moteurDeTest } from './moteur-aides';

describe('creerMoteur — roulement de chiffres', () => {
  it('fantôme l\'ancien glyphe et fait entrer le nouveau par le bas', () => {
    const { racine, moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<span data-mvt="chiffre:h2" data-mvt-etat="2">2</span>');
    moteur.peindre('<span data-mvt="chiffre:h2" data-mvt-etat="3">3</span>');
    expect(appels).toHaveLength(2);
    const sortant = appels.find((x) => x.el.parentElement?.id === 'mvt-fantomes')!;
    expect(sortant.el.textContent).toBe('2');
    expect(sortant.trames[1]).toMatchObject({ transform: 'translateY(-100%)', opacity: 0 });
    const entrant = appels.find((x) => x !== sortant)!;
    expect(entrant.el).toBe(racine.querySelector('[data-mvt="chiffre:h2"]'));
    expect(entrant.trames[0]).toMatchObject({ transform: 'translateY(100%)', opacity: 0 });
    expect(entrant.options.duration).toBe(140);
  });

  // LA garantie que l'ancien `animerNombres` ne pouvait pas donner : le DOM réel n'est jamais
  // écrit par le moteur, donc il porte toujours la valeur exacte rendue par `lit`.
  it('ne touche jamais au texte rendu par lit', () => {
    const { racine, moteur } = moteurDeTest(() => ({}));
    moteur.peindre('<span data-mvt="chiffre:h2" data-mvt-etat="2">2</span>');
    moteur.peindre('<span data-mvt="chiffre:h2" data-mvt-etat="3">3</span>');
    expect(racine.querySelector('[data-mvt="chiffre:h2"]')!.textContent).toBe('3');
  });

  it('ne roule que les chiffres réellement changés', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    const heure = (a: string, b: string) =>
      `<span data-mvt="chiffre:h1" data-mvt-etat="${a}">${a}</span>`
    + `<span data-mvt="chiffre:h2" data-mvt-etat="${b}">${b}</span>`;
    moteur.peindre(heure('1', '9'));
    moteur.peindre(heure('2', '0'));
    expect(appels).toHaveLength(4);      // deux chiffres × (sortant + entrant)
    appels.length = 0;
    moteur.peindre(heure('2', '0'));
    expect(appels).toEqual([]);          // rien n'a changé : rien ne bouge
  });
});

// Ronde de correction 1 (tâche 5) — LA PROPRIÉTÉ QUE `copie` PROTÈGE N'ÉTAIT VÉRIFIÉE PAR AUCUN
// TEST. Les trois tests ci-dessus passent tous par `moteurDeTest`, dont le `rendre` fait
// `racine.innerHTML = String(g)` : cette technique RECRÉE systématiquement des nœuds neufs à
// chaque peinture — `avant.el` y diffère donc déjà de `apres.el` que `copie` existe ou non, et ces
// trois tests resteraient verts si `copie` disparaissait demain. Exactement le défaut qui a coûté
// une demi-journée d'écran mort à `animerNombres` : une propriété jugée sûre « par lecture »
// plutôt que verrouillée par un test qui échoue si elle casse.
//
// Ce describe rend donc par `lit` RÉEL — `creerMoteur` sans option `rendre`, donc son défaut :
// `render()` de `lit` — seul chemin qui RÉUTILISE le même nœud DOM d'un rendu à l'autre. Le
// gabarit est celui, réel, de `rendreBandeau` : un tableau `.map()` sans `repeat()` ni fonction de
// clé, donc une liaison PAR POSITION — exactement le cas que le commentaire de `Marque.copie`
// (`marques.ts`) désigne comme le risque, et que le vérificateur a demandé de reproduire plutôt
// que de le supposer.
describe('creerMoteur — roulement de chiffres, avec lit RÉEL (ronde de correction 1)', () => {
  it('fantôme l\'ancien glyphe même quand lit réutilise le même nœud DOM d\'un rendu à l\'autre',
    () => {
      const racine = document.createElement('div');
      document.body.appendChild(racine);
      const appels: { el: HTMLElement; trames: any }[] = [];
      const moteur = creerMoteur(racine, {
        // `rendre` NON injecté : le vrai `render()` de `lit`, pas le double `innerHTML`.
        positionDe: () => [0, 0],
        tailleDe: () => [0, 0],
        animer: (el, trames) => {
          appels.push({ el, trames });
          return { finished: Promise.resolve(), cancel: () => {} } as any;
        },
        estMasquee: () => false,
      });
      // `Etat()` vide : ni météo ni capteur intérieur utilisables, donc ni `.dehors` ni `.phrase`
      // ni pastille — seule l'horloge (les 5 `chiffre:0..4`) est marquée dans ce rendu, ce qui
      // isole ce test du reste du bandeau.
      const etat = new Etat();
      const peindre = (h: number, m: number) =>
        moteur.peindre(rendreBandeau(etat, 'jour', new Date(2026, 7, 6, h, m), 'sensor.absent'));

      peindre(19, 42);
      const avant = racine.querySelector('[data-mvt="chiffre:4"]');
      peindre(19, 43);
      const apres = racine.querySelector('[data-mvt="chiffre:4"]');
      // La preuve de contexte, sans laquelle ce describe ne testerait rien de plus que les trois
      // précédents : `lit` a bien réutilisé le MÊME nœud (liaison par position dans le tableau de
      // `rendreBandeau`), donc `apres.el` (comme `avant.el`, le MÊME objet) porte déjà le texte
      // NEUF au moment où `jouer()` s'exécute — sans `copie`, le fantôme ci-dessous cloné à cet
      // instant porterait donc « 3 », jamais « 2 ».
      expect(apres).toBe(avant);
      expect(apres!.textContent).toBe('3');

      const sortant = appels.find((x) => x.el.parentElement?.id === 'mvt-fantomes')!;
      expect(sortant, 'aucun fantôme trouvé dans #mvt-fantomes').toBeDefined();
      expect(sortant.el.textContent).toBe('2');   // l'ANCIEN glyphe, jamais '3' : c'est `copie`
    });
});
