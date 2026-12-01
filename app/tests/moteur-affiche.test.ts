// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { rendreCarteMedia } from '../src/rendu/media';
import type { SourceResolue } from '../src/media';
import type { ToneState } from '../src/rendu/poster-sampler';

// `moteurDeTest` (plus bas) attache sa `racine` à `document.body` — nécessaire pour que le double
// de rendu se comporte comme un vrai `#app`. Sans ce nettoyage, les `racine` de tous les tests
// précédents s'empilent dans `document.body` pour la durée du FICHIER (jsdom garde le même
// document entre les `it()`) : plusieurs `#mvt-fantomes` dupliqués finissent par coexister, et le
// sélecteur d'ID scoped de jsdom (`racine.querySelector('#mvt-fantomes')`) peut alors renvoyer
// `null` pour la bonne racine parce qu'un ID dupliqué d'un test antérieur le fait échouer — un
// faux négatif observé en pratique dès le troisième test utilisant `moteurDeTest` dans ce fichier.
afterEach(() => { document.body.innerHTML = ''; });
import { creerMoteur, type OptionsMoteur } from '../src/mouvement/moteur';
import { moteurDeTest } from './moteur-aides';

describe('creerMoteur — croisement d\'affiche média', () => {
  // Same box: the old card dissolves OVER the new one, which is never animated. Fading the new one
  // in at the same time left both half transparent: the page showed through the card.
  it('croise le bloc entier quand le média change, sans jamais rendre la carte neuve transparente', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="bloc:media" data-mvt-etat="piste-1">Weird Fishes</div>');
    moteur.peindre('<div data-mvt="bloc:media" data-mvt-etat="piste-2">Nude</div>');
    expect(appels).toHaveLength(1);
    const sortant = appels[0];
    expect(sortant.el.parentElement?.id).toBe('mvt-fantomes');
    expect(sortant.el.textContent).toBe('Weird Fishes');
    expect(sortant.trames).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(sortant.options.duration).toBe(320);
  });

  // A block replaced by a block of another size (car → door alert): fade through.
  it('un bloc remplacé par un bloc d\'une autre taille part d\'abord, puis le nouveau entre', () => {
    let hauteur = 150;
    const { moteur, appels } = moteurDeTest(() => ({}), { tailleDe: () => [311, hauteur] as const });
    moteur.peindre('<div data-mvt="bloc:voiture">85 %</div>');
    hauteur = 50;
    moteur.peindre('<div data-mvt="bloc:alerte">Porte déverrouillée</div>');
    const sortant = appels.find((x) => x.el.parentElement?.id === 'mvt-fantomes')!;
    const entrant = appels.find((x) => x !== sortant)!;
    expect(sortant.el.textContent).toBe('85 %');
    expect(sortant.options.duration).toBe(90);
    expect(entrant.el.textContent).toBe('Porte déverrouillée');
    expect(entrant.options).toMatchObject({ delay: 90, fill: 'backwards' });
  });
});

// Ronde de correction (même piège qu'à la tâche 5, cf. son rapport) : le test ci-dessus passe par
// `moteurDeTest`, dont le `rendre` fait `racine.innerHTML = String(g)` — cette technique RECRÉE
// systématiquement des nœuds neufs à chaque peinture, donc `avant.el` y diffère déjà de `apres.el`
// que `copie` existe ou non pour le rôle `bloc`. Vérifié empiriquement : ce describe reste VERT
// même après avoir retiré `'bloc'` de `ROLES_AVEC_COPIE` (`marques.ts`) — exactement le point
// aveugle que l'invariant 5 du brief demande de verrouiller. Les describes qui suivent rendent
// donc par `lit` RÉEL (`creerMoteur` sans option `rendre`) avec le gabarit réel de
// `rendreCarteMedia`, qui NE change pas de structure entre deux peintures (une seule interpolation
// dynamique, pas un tableau `.map()`) : `lit` réutilise le MÊME nœud DOM pour `.media` d'un rendu
// à l'autre, exactement le cas que `Marque.copie` existe pour couvrir — et le cas réel qu'une
// affiche en fond CSS (jamais un `<img>` fabriqué à la main, cf. ronde de correction 1) doit
// pouvoir précharger sans jamais confondre deux morceaux qui se succèdent vite.

/** Un `SourceResolue` minimal pour ces tests : un seul champ varie d'un appel à l'autre (`titre`),
 *  `affiche` optionnel — c'est la présence ou l'absence de ce champ qui décide si `rendu/media.ts`
 *  pose un `.carte-image` (fond CSS `background-image`) dans le gabarit. */
/** Tones ready: the only state in which the card paints its poster layer (2026-10-24). */
const PRETES: ToneState = { status: 'ready', tones: { text: '#000000', dim: 1, primary: '#303030',
  onPrimary: '#ffffff', secondary: '#e0e0e0', onSecondary: '#000000', worstContrast: 21 } };

function sourceMedia(titre: string, affiche?: string): SourceResolue {
  return { nom: 'Musique', joue: true, active: true, allumee: true, titre, sousTitre: '', affiche };
}

/** Monte un moteur qui rend par `lit` RÉEL (aucune option `rendre` injectée) — voir le commentaire
 *  ci-dessus pour la raison : c'est la seule façon d'exercer le VRAI risque (réutilisation de nœud
 *  par `lit`) plutôt que l'artefact du double `innerHTML` de `moteurDeTest`. */
function moteurReel(surcharges: Partial<OptionsMoteur> = {}) {
  const racine = document.createElement('div');
  document.body.appendChild(racine);
  const appels: { el: HTMLElement; trames: any; options: any }[] = [];
  const moteur = creerMoteur(racine, {
    positionDe: () => [0, 0] as any,
    tailleDe: () => [0, 0] as any,
    animer: (el, trames, options) => {
      appels.push({ el, trames, options });
      return { finished: Promise.resolve(), cancel: () => {} } as any;
    },
    estMasquee: () => false,
    ...surcharges,
  });
  return { racine, moteur, appels };
}

describe('creerMoteur — croisement d\'affiche média, avec lit RÉEL (verrouille la copie du rôle bloc)',
  () => {
    it('fantôme l\'ancien titre même quand lit réutilise le même nœud DOM d\'un rendu à l\'autre',
      () => {
        const { racine, moteur, appels } = moteurReel();

        moteur.peindre(rendreCarteMedia(sourceMedia('Weird Fishes'), 0, PRETES));
        const avant = racine.querySelector('.media');
        moteur.peindre(rendreCarteMedia(sourceMedia('Nude'), 0, PRETES));
        const apres = racine.querySelector('.media');
        // La preuve de contexte, sans laquelle ce describe ne testerait rien de plus que le test
        // au double `innerHTML` ci-dessus : `lit` a bien réutilisé le MÊME nœud, donc `apres.el`
        // (comme `avant.el`, le MÊME objet) porte déjà le titre NEUF au moment où `jouer()`
        // s'exécute — sans `copie`, le fantôme ci-dessous cloné à cet instant porterait donc
        // « Nude », jamais « Weird Fishes ».
        expect(apres).toBe(avant);
        expect(apres!.querySelector('.titre')?.textContent).toBe('Nude');

        const sortant = appels.find((x) => x.el.parentElement?.id === 'mvt-fantomes')!;
        expect(sortant, 'aucun fantôme trouvé dans #mvt-fantomes').toBeDefined();
        // L'ANCIEN titre, jamais « Nude » : c'est `copie` qui le garantit.
        expect(sortant.el.querySelector('.titre')?.textContent).toBe('Weird Fishes');
      });
  });

// Ronde de correction 1 — `rendu/media.ts` ne pose JAMAIS de `<img>` (l'affiche est un fond CSS
// sur `.carte-image`, cf. son commentaire « un élément remplacé participerait à la mise en
// page ») : `querySelector('img')` renvoie donc TOUJOURS `null` en production, et l'attente
// écrite avec un `<img>` fabriqué à la main ne protégeait rien de réel — seulement la fixture du
// test. Ces tests exercent désormais le VRAI gabarit de `rendreCarteMedia`, affiche comprise.
/** The ghosts on screen and the animations played on them. */
const fantomesDe = (racine: HTMLElement) => Array.from(racine.querySelectorAll('#mvt-fantomes > *'));
const dissolutions = (appels: { el: HTMLElement; trames: any }[]) =>
  // A ghost whose dissolution finished (the test double resolves at once) is already released.
  appels.filter((x) => (x.el.parentElement?.id === 'mvt-fantomes' || !x.el.isConnected)
    && x.trames[1]?.opacity === 0 && x.trames[0]?.opacity === 1);

// 2026-11-06 — while the new poster loads, the OLD card's ghost holds the screen, opaque. Until
// then the NEW card was masked instead, with no ghost yet: the slot stayed empty for as long as
// the poster took (up to 800 ms).
describe('creerMoteur — l\'affiche est attendue, mais pas indéfiniment', () => {
  it('garde l\'ancienne carte à l\'écran jusqu\'au décodage de la nouvelle affiche, puis croise',
    async () => {
      let decoder!: () => void;
      const { racine, moteur, appels } = moteurReel({
        decoder: () => new Promise<void>((r) => { decoder = r; }),
      });
      moteur.peindre(rendreCarteMedia(sourceMedia('a', '/aff-a.jpg'), 0, PRETES));
      moteur.peindre(rendreCarteMedia(sourceMedia('b', '/aff-b.jpg'), 0, PRETES));
      expect(fantomesDe(racine)).toHaveLength(1);
      expect(fantomesDe(racine)[0].querySelector('.titre')?.textContent).toBe('a');
      expect(appels).toEqual([]);                 // held still: nothing fades yet, nothing is masked
      decoder();
      await Promise.resolve(); await Promise.resolve();
      expect(dissolutions(appels)).toHaveLength(1);
    });

  // Un mur ne reste pas bloqué sur une image qui ne vient pas.
  it('croise quand même au bout de 800 ms si l\'affiche ne vient jamais', () => {
    const differes: { cb: () => void; ms: number }[] = [];
    const { moteur, appels } = moteurReel({
      decoder: () => new Promise<void>(() => {}),
      minuteurFn: ((cb: () => void, ms: number) => { differes.push({ cb, ms }); return 0; }) as any,
    });
    moteur.peindre(rendreCarteMedia(sourceMedia('a', '/aff-a.jpg'), 0, PRETES));
    moteur.peindre(rendreCarteMedia(sourceMedia('b', '/aff-b.jpg'), 0, PRETES));
    expect(appels).toEqual([]);
    differes.find((d) => d.ms === 800)!.cb();
    expect(dissolutions(appels)).toHaveLength(1);
  });

  it('croise dès que le décodage échoue, sans attendre le plafond de 800 ms', async () => {
    const { moteur, appels } = moteurReel({
      decoder: () => Promise.reject(new Error('échec de décodage')),
    });
    moteur.peindre(rendreCarteMedia(sourceMedia('a', '/aff-a.jpg'), 0, PRETES));
    moteur.peindre(rendreCarteMedia(sourceMedia('b', '/aff-b.jpg'), 0, PRETES));
    await Promise.resolve(); await Promise.resolve();
    expect(dissolutions(appels)).toHaveLength(1);
  });

  it('précharge l\'URL extraite du fond CSS, jamais un <img> qui n\'existe pas', () => {
    let src: string | undefined;
    const { moteur } = moteurReel({
      decoder: (img) => { src = img.src; return new Promise<void>(() => {}); },
    });
    moteur.peindre(rendreCarteMedia(sourceMedia('a'), 0, PRETES));  // pas d'affiche au départ
    moteur.peindre(rendreCarteMedia(sourceMedia('b', '/local/wallpanel/essai-affiche-claire.png'), 0, PRETES));
    expect(src).toContain('/local/wallpanel/essai-affiche-claire.png');
  });
});

describe('creerMoteur — deux morceaux rapprochés', () => {
  it('un décodage périmé ne croise rien ; le fantôme déjà à l\'écran tient jusqu\'au morceau courant',
    async () => {
      const decodeurs: (() => void)[] = [];
      const { racine, moteur, appels } = moteurReel({
        decoder: () => new Promise<void>((r) => { decodeurs.push(r); }),
      });
      moteur.peindre(rendreCarteMedia(sourceMedia('a', '/aff-a.jpg'), 0, PRETES));
      moteur.peindre(rendreCarteMedia(sourceMedia('b', '/aff-b.jpg'), 0, PRETES));
      moteur.peindre(rendreCarteMedia(sourceMedia('c', '/aff-c.jpg'), 0, PRETES));
      // ONE ghost, the card the wall actually shows — never a second one of "b", never shown.
      expect(fantomesDe(racine)).toHaveLength(1);
      expect(fantomesDe(racine)[0].querySelector('.titre')?.textContent).toBe('a');

      decodeurs[0]();
      await Promise.resolve(); await Promise.resolve();
      expect(dissolutions(appels)).toEqual([]);

      decodeurs[1]();
      await Promise.resolve(); await Promise.resolve();
      expect(dissolutions(appels)).toHaveLength(1);
    });

  // Fade through (the card changes size): the new card is masked while the ghost holds. A newer
  // track cancels the previous mask, with or without a poster of its own.
  it('le masque du morceau dépassé tombe, que le suivant ait une affiche ou non', () => {
    const posees: { trames: any }[] = [];
    const annules: number[] = [];
    let hauteur = 264;
    const { moteur } = moteurReel({
      decoder: () => new Promise<void>(() => {}),
      tailleDe: () => [311, hauteur] as const,
      animer: (_el, trames) => {
        const mien = posees.length;
        posees.push({ trames });
        return { finished: new Promise(() => {}), cancel: () => annules.push(mien) } as any;
      },
    });
    moteur.peindre(rendreCarteMedia(sourceMedia('a', '/aff-a.jpg'), 0, PRETES));
    hauteur = 200;
    moteur.peindre(rendreCarteMedia(sourceMedia('b', '/aff-b.jpg'), 0, PRETES));   // mask n° 0
    expect(posees[0].trames).toEqual([{ opacity: 0 }, { opacity: 0 }]);
    hauteur = 150;
    moteur.peindre(rendreCarteMedia(sourceMedia('c'), 0, PRETES));                 // no poster: now
    expect(annules).toContain(0);
    expect(posees.some((p) => p.trames[0].opacity === 0 && p.trames[1].opacity === 1)).toBe(true);
  });
});
