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
import { moteurDeTest } from './moteur-aides';

describe('creerMoteur — fondu de palette', () => {
  it('pose la classe de fondu, bascule, puis RETIRE la classe', () => {
    const differes: { cb: () => void; ms: number }[] = [];
    const { racine, moteur } = moteurDeTest(() => ({}), {
      minuteurFn: ((cb: () => void, ms: number) => { differes.push({ cb, ms }); return 0; }) as any,
    });
    moteur.basculerPalette(true);
    expect(racine.classList.contains('fondu-palette')).toBe(true);
    expect(racine.classList.contains('sombre')).toBe(true);
    const fin = differes.find((d) => d.ms === 600)!;
    expect(fin).toBeDefined();
    fin.cb();
    // L'entorse dure 600 ms, deux fois par jour, et disparaît ensuite.
    expect(racine.classList.contains('fondu-palette')).toBe(false);
    expect(racine.classList.contains('sombre')).toBe(true);
  });

  it('ne refond rien quand la palette ne change pas', () => {
    const differes: any[] = [];
    const { racine, moteur } = moteurDeTest(() => ({}), {
      minuteurFn: ((cb: any, ms: any) => { differes.push({ cb, ms }); return 0; }) as any,
    });
    moteur.basculerPalette(false);
    differes.length = 0;
    moteur.basculerPalette(false);
    expect(differes).toEqual([]);
    expect(racine.classList.contains('fondu-palette')).toBe(false);
  });

  // Ronde de correction 1 — le cas ci-dessus part d'un état déjà `false` : les deux appels sont
  // des no-op dès le départ, la garde `sombreCourant === sombre` n'est jamais réellement exercée
  // APRÈS un vrai changement. Celui-ci part d'un fondu RÉEL (posé puis retiré), puis rappelle la
  // MÊME valeur — le cas qui compte vraiment pour la garde.
  it('ne refond pas de nouveau quand on rappelle la même valeur après un vrai changement', () => {
    const differes: { cb: () => void; ms: number }[] = [];
    const { racine, moteur } = moteurDeTest(() => ({}), {
      minuteurFn: ((cb: () => void, ms: number) => { differes.push({ cb, ms }); return 0; }) as any,
    });
    moteur.basculerPalette(true);
    differes.find((d) => d.ms === 600)!.cb();   // le fondu se retire normalement
    differes.length = 0;
    moteur.basculerPalette(true);               // même valeur : ne doit rien reposer
    expect(differes).toEqual([]);
    expect(racine.classList.contains('fondu-palette')).toBe(false);
    expect(racine.classList.contains('sombre')).toBe(true);
  });

  // Ronde de correction 1 — Important : `basculerPalette` est appelée depuis `dessiner()`, HORS du
  // chemin `peindre()` — le seul endroit où `estMasquee()` (donc `prefers-reduced-motion` ET
  // `document.hidden`) était jusqu'ici consultée. Avant cette tâche, le toggle `.sombre` était
  // instantané et la question ne se posait pas ; cette tâche introduit la SEULE transition de
  // couleur du projet, et c'est aussi la seule qui échappait au filet que le reste du fichier
  // documente comme systématique (ronde de correction 1, tâche 3).
  it('bascule sec sous prefers-reduced-motion (ou écran masqué), sans fondu, mais reste juste', () => {
    const differes: any[] = [];
    const { racine, moteur } = moteurDeTest(() => ({}), {
      estMasquee: () => true,
      minuteurFn: ((cb: any, ms: any) => { differes.push({ cb, ms }); return 0; }) as any,
    });
    moteur.basculerPalette(true);
    // Le résultat reste JUSTE : la bonne palette, jamais une transition ni un minuteur à retirer.
    expect(racine.classList.contains('sombre')).toBe(true);
    expect(racine.classList.contains('fondu-palette')).toBe(false);
    expect(differes).toEqual([]);
  });

  // Ronde de correction 1 — même discipline que `peindre()` : `estMasquee` est une injection
  // (surchargée par toute cette suite, et par autre chose demain) — rien ne garantit qu'elle ne
  // lève pas. Appelée ici HORS de `peindre()`, `basculerPalette` n'a aucun filet automatique :
  // c'est elle-même qui doit se protéger.
  it('une injection d\'estMasquee qui lève ne propage rien depuis basculerPalette', () => {
    const { racine, moteur } = moteurDeTest(() => ({}), {
      estMasquee: () => { throw new Error('boum'); },
    });
    expect(() => moteur.basculerPalette(true)).not.toThrow();
    expect(racine.classList.contains('sombre')).toBe(true);
  });
});
