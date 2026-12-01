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
import { creerCalque } from '../src/mouvement/fantomes';
import { FANTOMES_MAX } from '../src/mouvement/grammaire';
import { moteurDeTest } from './moteur-aides';

describe('calque de fantômes', () => {
  const marqueAvec = (
    texte: string, position: [number, number] = [12, 40], taille: [number, number] = [160, 64],
  ) => {
    const el = document.createElement('div');
    el.className = 'commande';
    el.textContent = texte;
    return { role: 'tuile', cle: 'a', etat: null, el, position, taille, rang: 0 } as any;
  };

  it('clone le nœud disparu, le pose à sa place d\'avant, et garde ses classes', () => {
    const hote = document.createElement('div');
    const calque = creerCalque(hote);
    const f = calque.fantomer(marqueAvec('Plafonnier'))!;
    expect(f.className).toBe('commande');
    expect(f.textContent).toBe('Plafonnier');
    expect(f.style.left).toBe('12px');
    expect(f.style.top).toBe('40px');
    expect(f.style.width).toBe('160px');
    expect(f.style.height).toBe('64px');
    expect(calque.nombre()).toBe(1);
  });

  // Ronde de correction 1 (CRITIQUE) : au moment où une sortie est jouée, `m.el` est le nœud du
  // relevé « avant », déjà détaché du DOM par `rendre()` — dans un vrai navigateur,
  // `offsetWidth`/`offsetHeight` d'un nœud détaché valent 0. Un `fantomer` qui relirait la taille
  // SUR `m.el` à cet instant poserait donc chaque fantôme à 0×0, invisible : la sortie ratée
  // qu'un œil humain ne verrait jamais dans jsdom (qui ne calcule aucune mise en page de toute
  // façon), mais qui se produirait réellement sur une tablette. Ce test détache réellement le
  // nœud AVANT d'appeler `fantomer` et exige que la taille du clone reste correcte : elle doit
  // venir de `m.taille`, capturée pendant que le nœud était encore vivant (le rôle de
  // `lireMarques`), jamais d'une relecture de `m.el`.
  it('pose la bonne taille même quand le nœud source est déjà détaché du DOM', () => {
    const hote = document.createElement('div');
    const calque = creerCalque(hote);
    const el = document.createElement('div');
    document.body.appendChild(el);
    // La taille est réputée CAPTURÉE pendant que `el` était encore attaché — c'est le rôle de
    // `lireMarques`/`tailleDe`, hors du périmètre de ce test unitaire sur le seul calque.
    const taille: [number, number] = [160, 64];
    el.remove();
    // jsdom ne calcule de toute façon aucune mise en page (`offsetWidth` y vaut déjà 0 tout le
    // temps), mais on le force explicitement pour que ce test reste probant même si jsdom changeait
    // un jour de comportement, exactement comme un vrai navigateur le ferait sur un nœud détaché.
    Object.defineProperty(el, 'offsetWidth', { value: 0 });
    Object.defineProperty(el, 'offsetHeight', { value: 0 });
    const marque = { role: 'tuile', cle: 'a', etat: null, el, position: [0, 0], taille, rang: 0 } as any;
    const f = calque.fantomer(marque)!;
    expect(f.style.width).toBe('160px');
    expect(f.style.height).toBe('64px');
  });

  // Une rafale de `state_changed` ne doit pas pouvoir remplir le calque de clones : au-delà du
  // plafond, les sorties redeviennent SÈCHES, ce qui est un désagrément, jamais une panne.
  it('refuse au-delà du plafond, sans lever', () => {
    const calque = creerCalque(document.createElement('div'));
    for (let i = 0; i < FANTOMES_MAX; i++) expect(calque.fantomer(marqueAvec('x'))).not.toBeNull();
    expect(calque.fantomer(marqueAvec('de trop'))).toBeNull();
    expect(calque.nombre()).toBe(FANTOMES_MAX);
  });

  it('retire le fantôme quand on le relâche', () => {
    const hote = document.createElement('div');
    const calque = creerCalque(hote);
    const f = calque.fantomer(marqueAvec('x'))!;
    calque.relacher(f);
    expect(calque.nombre()).toBe(0);
    expect(calque.vide()).toBe(true);
    calque.relacher(f);                       // deux relâchements ne cassent rien
    expect(calque.nombre()).toBe(0);
  });
});


// M7 (revue finale) — `demarrage.ts` peint son écran d'erreur de démarrage par un `render()`
// DIRECT, hors du moteur : le relevé mémorisé pointe alors sur des nœuds détachés, et la peinture
// suivante y verrait des sorties fantômes sur du contenu déjà remplacé. `oublier()` est le seul
// moyen de le lui dire ; il était livré sans test.
describe('creerMoteur — oublier()', () => {
  it('fait repartir la peinture suivante comme une première : elle mémorise et se tait', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="tuile:a"></div><div data-mvt="tuile:b"></div>');
    moteur.peindre('<div data-mvt="tuile:a"></div>');          // sortie de `b` : ça bouge
    expect(appels.length).toBeGreaterThan(0);

    appels.length = 0;
    moteur.oublier();
    // Le relevé mémorisé a été jeté : rien à comparer, donc aucun verdict — exactement le
    // comportement du tout premier `peindre()`.
    moteur.peindre('<div data-mvt="tuile:a"></div><div data-mvt="tuile:b"></div>');
    expect(appels).toEqual([]);
    // Et le moteur n'est pas mort pour autant : la peinture d'après rejoue normalement.
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    expect(appels.length).toBeGreaterThan(0);
  });
});

describe('creerMoteur — verdict déplacement', () => {
  it('applique la transformation inverse puis la relâche', () => {
    let pos: Record<string, [number, number]> = { 'tuile:a': [0, 0] };
    const { moteur, appels } = moteurDeTest(() => pos);
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    pos = { 'tuile:a': [0, 64] };
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    expect(appels).toHaveLength(1);
    expect(appels[0].trames[0].transform).toBe('translate(0px, -64px)');
    expect(appels[0].trames[1].transform).toBe('none');
    expect(appels[0].options.duration).toBe(350);
  });

  it('n\'anime rien à la toute première peinture', () => {
    const { moteur, appels } = moteurDeTest(() => ({ 'tuile:a': [0, 0] }));
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    expect(appels).toEqual([]);
  });

  // Même leçon que `mesurer` et `deplacer` avant lui (`src/mouvement.ts`) : `dessiner()` continue
  // de tourner sur son intervalle de 20 s toute la nuit, écran éteint, et `requestAnimationFrame`
  // y est suspendu. On peint, on n'anime pas, et on ne relève AUCUNE position — chaque relevé est
  // un recalcul de mise en page complet sur une Fire 7 à 130 Mo de libre.
  it('peint sans animer ni relever quand l\'écran est éteint', () => {
    let releves = 0;
    const racine = document.createElement('div');
    const appels: any[] = [];
    const moteur = creerMoteur(racine, {
      rendre: (g) => { racine.innerHTML = String(g); },
      positionDe: (el) => { releves++; return [0, 0]; },
      animer: (...a: any[]) => { appels.push(a); return { finished: Promise.resolve(),
                                                          cancel: () => {} } as any; },
      estMasquee: () => true,
    });
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    expect(racine.querySelector('[data-mvt]')).not.toBeNull();   // l'écran est bien peint
    expect(releves).toBe(0);
    expect(appels).toEqual([]);
  });

  // I2 (revue finale) — MÊME GARDE, POUR LE MÊME MOTIF, mais sur `?mouvement=aucun` plutôt que sur
  // l'écran éteint : la tâche 1 avait retiré le régulateur de cadence (`actif`/`actifRole`) sans
  // remarquer que son effet — ne pas payer un relevé de mise en page par marque et par peinture —
  // était une exigence indépendante du régulateur lui-même. Sans ce test, ce garde peut redisparaître
  // en silence une seconde fois : `niveauInitial === 'aucun'` reste le SEUL repli manuel qu'un
  // propriétaire peut activer depuis Fully Kiosk quand une dalle peine, sans redéployer.
  it('peint sans animer ni relever quand niveauInitial vaut "aucun" (repli manuel)', () => {
    let releves = 0;
    const racine = document.createElement('div');
    const appels: any[] = [];
    const moteur = creerMoteur(racine, {
      rendre: (g) => { racine.innerHTML = String(g); },
      positionDe: (el) => { releves++; return [0, 0]; },
      animer: (...a: any[]) => { appels.push(a); return { finished: Promise.resolve(),
                                                          cancel: () => {} } as any; },
      niveauInitial: 'aucun',
    });
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    expect(racine.querySelector('[data-mvt]')).not.toBeNull();   // l'écran est bien peint
    expect(releves).toBe(0);
    expect(appels).toEqual([]);
  });

  // L'asymétrie qui commande l'architecture : un mur qui ne s'anime plus est un désagrément, un
  // mur FIGÉ est une demi-journée d'écran mort (le précédent `textContent`/`lit`, documenté dans
  // `src/mouvement.ts`). Une exception dans la réconciliation ne doit jamais remonter jusqu'au
  // `ws.onmessage` de `Connexion`, qui n'a aucun `try/catch` sur ce chemin.
  it('survit à une exception de la réconciliation, peint quand même, puis se désactive', () => {
    const racine = document.createElement('div');
    let peintures = 0;
    const moteur = creerMoteur(racine, {
      rendre: (g) => { peintures++; racine.innerHTML = String(g); },
      positionDe: () => { throw new Error('boum'); },
      animer: () => ({ finished: Promise.resolve(), cancel: () => {} }) as any,
      estMasquee: () => false,
    });
    expect(() => moteur.peindre('<div data-mvt="tuile:a"></div>')).not.toThrow();
    expect(() => moteur.peindre('<div data-mvt="tuile:a"></div>')).not.toThrow();
    expect(peintures).toBe(2);          // l'écran continue de se peindre, toujours
    expect(moteur.actif()).toBe(false); // mais le moteur s'est tu jusqu'au rechargement
  });
});

describe('creerMoteur — entrées et sorties', () => {
  it('anime l\'entrée d\'une clé nouvelle, en cascade selon le rang', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="tuile:a"></div>');
    moteur.peindre('<div data-mvt="tuile:a"></div><div data-mvt="tuile:b"></div>'
                 + '<div data-mvt="tuile:c"></div>');
    expect(appels).toHaveLength(2);
    expect(appels[0].trames[0]).toMatchObject({ transform: 'translateY(10px)', opacity: 0 });
    expect(appels[0].options.duration).toBe(350);
    // `b` est au rang 1, `c` au rang 2 : la cascade se compte sur le rang, pas sur l'ordre
    // d'apparition dans la liste des verdicts.
    expect(appels[0].options.delay).toBe(30);
    expect(appels[1].options.delay).toBe(60);
  });

  it('anime la sortie sur un CLONE, jamais sur le nœud réel — lit l\'a déjà retiré', () => {
    const { racine, moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="tuile:a" class="commande">A</div>');
    const reel = racine.querySelector('.commande');
    moteur.peindre('<div data-mvt="tuile:b" class="commande">B</div>');
    const sortie = appels.find((x) => x.options.duration === 120)!;
    expect(sortie).toBeDefined();
    expect(sortie.el).not.toBe(reel);
    expect(sortie.el.textContent).toBe('A');
    expect(sortie.el.parentElement!.id).toBe('mvt-fantomes');
    // Tâche 4 — la sortie est un fondu SEUL depuis le 2026-08-22 : plus de `transform` ici, cf.
    // la suite dédiée plus bas (« sortie en fondu seul, rôle detail »).
    expect(sortie.trames[1]).toMatchObject({ opacity: 0 });
  });

  // Tâche 4 (2026-08-22) — MD3 n'accompagne pas ce qui part : la sortie perd son `translateY`,
  // elle ne porte plus qu'un fondu.
  it('une sortie est un fondu seul — on n\'accompagne pas ce qui part', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="bloc:repas">R</div>');
    moteur.peindre('');
    expect(appels).toHaveLength(1);
    const [sortie] = appels;
    expect(JSON.stringify(sortie.trames)).not.toContain('translate');
    expect(sortie.trames[0]).toMatchObject({ opacity: 1 });
    expect(sortie.trames[1]).toMatchObject({ opacity: 0 });
  });

  // Tâche 4 — un `detail` (bouton de transport média, « ± 5 min », étiquette, pastille du
  // bandeau) est trop petit pour qu'un déplacement se lise comme un geste : il entre en opacité
  // seule, plus vite qu'une tuile, et SANS cascade — même à un rang non nul, où une cascade
  // laissée active se verrait (rang 2 : `retardCascade(2)` vaudrait 60 ms si la garde `!estDetail`
  // disparaissait). Peint à la suite de deux autres marques pour que ce rang ne soit pas 0 — sinon
  // `retardCascade(0)` vaut 0 QUE LA GARDE EXISTE OU NON, et le test ne prouverait rien (round de
  // correction 1, revue).
  it('un détail entre en opacité seule, sans déplacement, sans cascade à rang non nul', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="tuile:a"></div><div data-mvt="tuile:b"></div>');
    moteur.peindre('<div data-mvt="tuile:a"></div><div data-mvt="tuile:b"></div>'
                 + '<div data-mvt="detail:pastille">•</div>');
    expect(appels).toHaveLength(1);
    const [entree] = appels;
    expect(JSON.stringify(entree.trames)).not.toContain('translate');
    expect(entree.options.duration).toBe(140);
    expect(entree.options.delay).toBe(0);
  });

  it('retire le fantôme à la fin de son animation', async () => {
    const { moteur, fantomes } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="tuile:a">A</div>');
    moteur.peindre('<div data-mvt="tuile:b">B</div>');
    expect(fantomes()).toBe(1);
    await Promise.resolve(); await Promise.resolve();
    expect(fantomes()).toBe(0);
  });

  // Aucun clone ne survit à un `requestAnimationFrame` suspendu : `finished` ne se résout jamais
  // quand l'écran s'éteint en pleine animation, et un fantôme resté à l'écran est un artefact
  // visible que personne ne peut faire disparaître sans recharger la page.
  it('retire le fantôme sur le délai de garde même si l\'animation ne finit jamais', () => {
    const differes: (() => void)[] = [];
    const { moteur, fantomes } = moteurDeTest(() => ({}), {
      animer: () => ({ finished: new Promise(() => {}), cancel: () => {} }) as any,
      minuteurFn: ((cb: () => void) => { differes.push(cb); return 0; }) as any,
    });
    moteur.peindre('<div data-mvt="tuile:a">A</div>');
    moteur.peindre('<div data-mvt="tuile:b">B</div>');
    expect(fantomes()).toBe(1);
    differes.forEach((cb) => cb());
    expect(fantomes()).toBe(0);
  });
});

describe('creerMoteur — traversée de vue', () => {
  it('fait glisser la SEULE vue entrante, par-dessus une sortante restée immobile', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="vue:accueil"><div data-mvt="tuile:a"></div></div>');
    moteur.peindre('<div data-mvt="vue:maison"><div data-mvt="tuile:b"></div></div>');
    // UNE animation, et UNE SEULE. La traversée confisque la peinture (la tuile `b` qui arrive
    // n'a pas d'entrée propre), et depuis que le geste a été allégé la vue sortante ne bouge
    // plus : elle reste affichée pendant que l'entrante glisse par-dessus, comme une pile de
    // cartes. Deux écrans qui bougent ensemble, c'était le « trop chargé » du propriétaire.
    expect(appels).toHaveLength(1);
    const [entrante] = appels;
    expect(entrante.trames[0].transform).toBe('translateX(343px)');
    expect(entrante.trames[1].transform).toBe('none');
    expect(entrante.options.duration).toBe(320);
    // « Juste un glissé » : aucun fondu, ni sur l'entrante ni ailleurs. Un `opacity` qui
    // reviendrait ici rendrait le geste flou sans rien ajouter au sens.
    expect(entrante.trames.some((t: any) => 'opacity' in t)).toBe(false);
  });

  it('laisse la vue sortante en place, SOUS l\'entrante et NON animée — sans quoi l\'écran se vide', () => {
    const { moteur, appels, fantomes, fantomesFond } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="vue:accueil"></div>');
    moteur.peindre('<div data-mvt="vue:maison"></div>');
    // `lit` a déjà retiré la vue sortante du DOM réel quand l'animation démarre : sans ce clone
    // immobile, l'entrante glisserait au-dessus du vide pendant 320 ms. Le clone reste donc
    // indispensable — c'est son ANIMATION qui a disparu, pas lui.
    //
    // Et il va dans le calque de FOND (`#mvt-fond`, `z-index: -1`), jamais dans `#mvt-fantomes`
    // (`z-index: 5`) : là-haut il masquerait intégralement l'écran qui arrive, et la traversée
    // serait invisible. C'est le seul fantôme du projet à passer sous le contenu.
    expect(fantomesFond()).toBe(1);
    expect(fantomes()).toBe(0);
    expect(appels.every((x) => x.el.parentElement?.id !== 'mvt-fond')).toBe(true);
  });

  it('revenir à l\'accueil glisse dans l\'autre sens', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="vue:maison"></div>');
    moteur.peindre('<div data-mvt="vue:accueil"></div>');
    expect(appels).toHaveLength(1);
    expect(appels[0].trames[0].transform).toBe('translateX(-343px)');
  });

  // Nothing moves in the dark: the leaving view's clone dissolves over the night screen, opacity
  // only, and the night screen itself is never animated (opaque from the first frame).
  it('ne pousse rien vers l\'écran de nuit : la vue quittée s\'y dissout, sans déplacement', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="vue:accueil">jour</div>');
    moteur.peindre('<div data-mvt="vue:nuit">nuit</div>');
    expect(appels).toHaveLength(1);
    expect(appels[0].el.textContent).toBe('jour');
    expect(appels[0].trames).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(appels[0].options.duration).toBe(500);
  });

  it('le réveil fond l\'écran de nuit dans l\'accueil de la même façon', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="vue:nuit">nuit</div>');
    moteur.peindre('<div data-mvt="vue:accueil">soir</div>');
    expect(appels).toHaveLength(1);
    expect(appels[0].el.textContent).toBe('nuit');
    expect(appels[0].trames).toEqual([{ opacity: 1 }, { opacity: 0 }]);
  });

});

// Tâche 3 (2026-08-22) — LE BALAYAGE A DISPARU. `.commande` porte déjà `transition: background
// .3s` en CSS : quand `lit` ajoute la classe `actif`, le fond fond tout seul. Les deux couches
// opaques que le moteur posait par-dessus pour rejouer le même effet en JS (`.mvt-balayage`/
// `.mvt-balayage-disque`, jusqu'à 280×280 px composés — 39 % de l'écran — à chaque bascule)
// remplaçaient donc un fondu déjà gratuit, mesuré identique au pixel près (ancien commentaire de
// `jouer()`, avant cette tâche). Une mutation de rôle `tuile` ne pose donc plus AUCUNE couche et
// n'appelle plus `animer()` du tout : le fondu CSS, seul, porte le geste.
describe('creerMoteur — mutation de tuile (balayage retiré, tâche 3)', () => {
  it('ne pose plus aucune couche de balayage quand une tuile change d\'état', () => {
    const { racine, moteur } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="tuile:a" data-mvt-etat="inactif" class="commande"></div>');
    moteur.peindre('<div data-mvt="tuile:a" data-mvt-etat="actif" class="commande"></div>');
    expect(racine.querySelectorAll('.mvt-balayage')).toHaveLength(0);
  });

  // 2026-11-06 — the whole tile swaps: its old look (cloned just before the painting) dissolves
  // over the new one, which stays opaque. The CSS transition it replaces switched the text colour
  // at the END of the background fade, white on a nearly white tile when a light went off.
  it('croise la tuile ENTIÈRE : l\'ancienne se dissout au-dessus de la nouvelle, restée opaque', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="tuile:a" data-mvt-etat="1|Allumées" class="commande">Allumées</div>');
    moteur.peindre('<div data-mvt="tuile:a" data-mvt-etat="0|Éteint" class="commande">Éteint</div>');
    expect(appels).toHaveLength(1);
    expect(appels[0].el.parentElement?.id).toBe('mvt-fantomes');
    expect(appels[0].el.textContent).toBe('Allumées');
    expect(appels[0].trames).toEqual([{ opacity: 1 }, { opacity: 0 }]);
  });

  it('une tuile qui change de hauteur passe en fondu enchaîné : l\'ancienne part, puis la nouvelle vient', () => {
    let hauteur = 138;
    const { moteur, appels } = moteurDeTest(() => ({}), { tailleDe: () => [151, hauteur] as const });
    moteur.peindre('<div data-mvt="tuile:porte" data-mvt-etat="haute" class="commande">Porte</div>');
    hauteur = 64;
    moteur.peindre('<div data-mvt="tuile:porte" data-mvt-etat="basse" class="commande">Porte</div>');
    const fantome = appels.find((x) => x.el.parentElement?.id === 'mvt-fantomes')!;
    const reelle = appels.find((x) => x !== fantome)!;
    expect(fantome.options.duration).toBe(90);
    expect(reelle.trames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(reelle.options).toMatchObject({ delay: 90, fill: 'backwards' });
  });

  // Conservé de l'ancienne suite balayage : la garde sur le rôle n'a plus lieu d'être dans
  // `jouer()` (toute mutation hors `chiffre`/`bloc` ne joue déjà plus rien, quel que soit le
  // rôle), mais le comportement observable qu'elle protégeait — une ligne de tâche dont l'armement
  // reste instantané — doit rester vrai en non-régression.
  it('une ligne de tâche garde son armement instantané', () => {
    const { moteur, appels } = moteurDeTest(() => ({}));
    moteur.peindre('<div data-mvt="ligne:t1" data-mvt-etat="repos"></div>');
    moteur.peindre('<div data-mvt="ligne:t1" data-mvt-etat="armee"></div>');
    expect(appels).toEqual([]);
  });
});
