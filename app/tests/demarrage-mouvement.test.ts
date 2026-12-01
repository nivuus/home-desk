// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect, vi } from 'vitest';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { monterDemarrage } from './aides';
import { ECRANS } from '../src/ecran';


// Ronde de correction 1 (tâche 8) — CRITIQUE : avant cette ronde, aucun test ne prouvait que
// `niveauInitial` (`demarrage.ts:283`) atteint réellement `creerMoteur` — seul son AUTRE
// consommateur, `tictacProgression` (describe ci-dessus, rail de progression média — un autre
// point de lecture de `niveauDemande`, DISJOINT du moteur), était exercé. `niveauInitial` est le
// SEUL point de câblage entre l'URL/`prefers-reduced-motion` et le moteur : c'est le repli
// d'urgence de la mise en production (Fully Kiosk, tâche 9, réglable en quelques secondes sans
// redéployer). S'il ne marchait pas, rien d'autre dans cette suite ne l'aurait détecté — vérifié
// en retirant `{ niveauInitial }` de l'appel `creerMoteur(racine, ...)` (`demarrage.ts:283`) :
// ce test rougit alors (`animate` appelé), cf. rapport de tâche 8, ronde de correction 1.
//
// Round 2 (tâche 3, 2026-08-22) — CRITIQUE, RÉOUVERT PUIS REFERMÉ : ce test routait par
// `light.lumiere_salon` (rôle `tuile`), qui ne produit plus AUCUN verdict `mutation` depuis le
// retrait du balayage (`data-mvt-etat` n'est plus posé sur la tuile, cf. `rendu/corps.ts`) —
// `anime` restait donc à `not.toHaveBeenCalled()` que `niveauInitial` vaille `aucun` ou pas, sans
// plus rien prouver du câblage. Reroutage sur `weather.maison` (rôle `chiffre:dehors`,
// `rendu/bandeau.ts`), seul rôle de cette page qui produit encore un verdict `mutation` animé
// (`chiffre`/`bloc` restent les deux survivants après la tâche 3, cf. `moteur.ts`).
//
// Revérifié, mais PAS par le même geste que la ronde 1 : retirer `{ niveauInitial }` de l'appel
// (`demarrage.ts:283`) ne suffit plus à faire rougir ce test — `creerMoteur` calcule alors son
// propre repli (`options.niveauInitial ?? …`), qui relit `location.href` exactement comme
// `demarrage.ts` vient de le faire, et retombe donc sur le MÊME `'aucun'` par une voie détournée
// (deux calculs redondants, un seul résultat). Le vrai sabotage — celui qui reproduit une
// régression de câblage sans dépendre de ce repli — est une valeur FIGÉE :
// `creerMoteur(racine, { niveauInitial: 'complet' })`. Avec elle, ce test rougit bien (3 appels à
// `animate` observés — déplacement, sortie et entrée du chiffre), cf. rapport de tâche 3, fix
// round 1.
describe('mouvement=aucun (URL) — câblage du moteur (ronde de correction 1, tâche 8 ; round 2, tâche 3)', () => {
  it('un chiffre qui change de valeur ne produit plus aucune animation', async () => {
    const avantUrl = location.href;
    window.history.pushState({}, '', '/?mouvement=aucun');
    const anime = vi.spyOn(Element.prototype, 'animate');
    try {
      const { pousser } = await monterDemarrage(ECRANS.salon);
      // Un premier `pousser` pose la MARQUE de départ (10°) — sans elle, le second serait la
      // toute première peinture de ce chiffre : une entrée, jamais une mutation (cf. `peindre()`,
      // qui ne compare rien tant que `precedentes` est encore `null`).
      await pousser('weather.maison', 'sunny', { temperature: 10 });
      // Le second change la VALEUR à position et clé égales (`chiffre:dehors`, cf.
      // `rendu/bandeau.ts`) : exactement le verdict `mutation` que `jouer()` anime encore.
      await pousser('weather.maison', 'sunny', { temperature: 15 });
      expect(anime).not.toHaveBeenCalled();
    } finally {
      anime.mockRestore();
      window.history.pushState({}, '', avantUrl);
    }
  });
});
