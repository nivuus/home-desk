// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect, vi, afterEach } from 'vitest';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { ecranVide as piece, monterDemarrage, restaurerReseau } from './aides';
import { ECRANS } from '../src/ecran';


// Revue tâche 16, constat parqué (c) — les trois refus de `tictacProgression` (le tic d'une
// seconde qui fait avancer le rail de progression média, `demarrage.ts`) n'étaient couverts par
// aucun test : ni `mvt-aucun`, ni `document.hidden`, ni « aucune carte média à l'écran ». Chacun
// répète une leçon déjà payée ailleurs dans ce fichier (`mesurer`/`deplacer`, `src/mouvement.ts`)
// pour la même classe de piège — un tic qui continue d'écrire une propriété CSS toutes les
// secondes sur une Fire 7 à 130 Mo de libre, ou sur un élément qui n'existe plus. `intervalFn` est
// déjà injectable (`DependancesDemarrage`) : le tic est le rappel enregistré avec un délai de
// 1000 ms (`PAS_PROGRESSION_MS`, non exporté — 1000 est sans ambiguïté parmi les autres délais
// posés par `tenter()`, cf. `demarrage.ts` : 20 000 pour l'horloge, 900 000 pour météo/agenda).
describe('tictacProgression — les trois refus', () => {
  afterEach(() => { restaurerReseau(); });

  /** Pousse le lecteur musical du salon en lecture, avec une progression exploitable
   *  (`media_position`/`media_duration`/`media_position_updated_at`) : c'est ce qui fait exister
   *  `ancreProgression` avec `avance: true` (cf. `media.ts`), donc une carte `.media` à l'écran ET
   *  un rail que le tic a une vraie raison de faire avancer. */
  const pousserLectureEnCours = async (pousser: (id: string, etat: string, attrs?: Record<string, unknown>) => Promise<void>) => {
    await pousser('media_player.musique_salon', 'playing', {
      media_title: 'Blinding Lights', media_position: 30, media_duration: 200,
      media_position_updated_at: new Date(2026, 7, 1, 13, 59, 50).toISOString(),
      supported_features: 1,
    });
  };

  /** Extrait le rappel du tic parmi tous les `intervalFn` posés par `tenter()` — 1000 ms est le
   *  seul délai de ce fichier qui vaille exactement une seconde. */
  const trouverTic = (intervalFn: ReturnType<typeof vi.fn>): () => void => {
    const appel = intervalFn.mock.calls.find(([, delai]) => delai === 1_000);
    expect(appel, 'tic de progression (delai 1000 ms) introuvable parmi les intervalFn posés').toBeDefined();
    return appel![0] as () => void;
  };

  it('aucune carte média à l\'écran : le tic ne lève pas (pas d\'ancre, rien à faire avancer)', async () => {
    // `ecranVide` (aucune source déclarée) : le mode ne peut jamais être `media`/`cinema`, donc
    // `.media` n'existe jamais dans `racine`. Sans le garde, `carte.style.setProperty` lèverait
    // sur `carte === null` — c'est CE refus que ce test prouve, pas seulement l'absence d'erreur.
    const { racine, intervalFn } = await monterDemarrage(piece);
    expect(racine.querySelector('.media')).toBeNull();
    const tic = trouverTic(intervalFn);
    expect(tic).not.toThrow();
  });

  it('écran éteint (document.hidden) : le tic n\'écrit pas --progression', async () => {
    const { racine, pousser, intervalFn } = await monterDemarrage(ECRANS.salon);
    await pousserLectureEnCours(pousser);
    const carte = racine.querySelector<HTMLElement>('.media');
    expect(carte, 'carte média introuvable — la source doit être en lecture').not.toBeNull();
    const tic = trouverTic(intervalFn);
    // `--progression` lives on the progress row of the card (`rendu/media.ts`).
    const ecrit = vi.spyOn(carte!.querySelector<HTMLElement>('.media-progression')!.style, 'setProperty');

    // Correction (ronde de correction 1, tâche 9) : ce nettoyage restaurait un descripteur sur
    // `Document.prototype` — jamais modifié par la ligne juste en dessous, qui pose `hidden` en
    // propriété PROPRE sur l'instance `document` (seule façon de neutraliser l'accesseur non-
    // configurable de jsdom). `document` est un seul objet jsdom partagé par tout ce fichier de
    // test : la branche `if (original)` restaurait donc un descripteur que personne n'avait
    // touché (code mort — vérifié : `Document.prototype.hidden` a bien un descripteur
    // configurable dans ce jsdom, donc `original` est toujours défini et le `else delete (...)`
    // n'est jamais atteint), en laissant la propriété propre survivre indéfiniment aux tests
    // suivants du fichier. Resté dormant ici par pure coïncidence — la dernière valeur posée par
    // la « contre-épreuve » ci-dessous est `false`, qui se trouve être la valeur par défaut
    // attendue — mais c'est exactement le bug qui a fait rougir la suite « réveil de l'écran de
    // nuit » (tâche 9) une fois `document.hidden` réellement bloqué à `true` par le test jumeau
    // de ce fichier (« ne fait rien quand la page est masquée », `minuteurs de cuisine »). Même
    // correctif : supprimer la propriété propre, jamais tenter de restaurer un descripteur qui
    // n'a jamais bougé.
    try {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      tic();
      expect(ecrit).not.toHaveBeenCalled();

      // Contre-épreuve : écran rallumé, le même tic écrit bien — sans elle, un garde qui ne garde
      // plus rien (ex. une faute de frappe qui l'empêcherait toujours de s'exécuter) passerait
      // aussi silencieusement l'assertion ci-dessus.
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      tic();
      expect(ecrit).toHaveBeenCalledWith('--progression', expect.any(String));
    } finally {
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });

  // ⚠️ Tâche 15 : ce refus-ci est le SEUL des trois que `tictacMinuteurs` ne partage plus
  // (arbitrage du propriétaire, 2026-08-03). Son pendant contraire est « mouvement=aucun (URL) :
  // le décompte descend QUAND MÊME » (describe `minuteurs de cuisine`, plus bas). Un rail figé ne
  // ment à personne ; un décompte figé, si. Modifier l'un sans l'autre casse un arbitrage, pas
  // une symétrie.
  it('mouvement=aucun (URL) : le tic n\'écrit pas --progression, même carte média affichée', async () => {
    // `niveauDemande` (`src/mouvement.ts`) lit `location.href` une seule fois, à la construction
    // de `startScreen()` — le paramètre doit donc être posé AVANT de monter.
    const avant = location.href;
    window.history.pushState({}, '', '/?mouvement=aucun');
    try {
      const { racine, pousser, intervalFn } = await monterDemarrage(ECRANS.salon);
      await pousserLectureEnCours(pousser);
      const carte = racine.querySelector<HTMLElement>('.media');
      // Le niveau de mouvement ne change JAMAIS quel mode est affiché, seulement s'il s'anime :
      // la carte média reste bien là — c'est justement ce qui rend ce refus nécessaire à tester
      // séparément du précédent (« aucune carte »).
      expect(carte, 'carte média introuvable — la source doit être en lecture').not.toBeNull();
      const tic = trouverTic(intervalFn);
      const ecrit = vi.spyOn(carte!.querySelector<HTMLElement>('.media-progression')!.style, 'setProperty');

      tic();

      expect(ecrit).not.toHaveBeenCalled();
    } finally {
      window.history.pushState({}, '', avant);
    }
  });
});
