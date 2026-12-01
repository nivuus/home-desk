// @vitest-environment jsdom
//
// Non demandé par le brief de la tâche 6 (seul `tests/meteo.test.ts` y figure), ajouté après
// avoir prouvé par le rendu réel (lit + DOM) un défaut que la seule lecture du code verbatim du
// brief ne pouvait pas révéler : `commande.actif` posé sur `etat === 'on'` ne s'allume jamais
// pour `climate.radiateur` (VersatileThermostat, états `heat`/`off` — jamais `on`, vérifié dans
// `ha_sync/entities/climate.json`), ce qui viole la règle « une commande n'est colorée que si
// l'appareil est actif ». Garde-fou de non-régression pour ce correctif et pour la permanence
// de `ligneSynthese`.
import { describe, it, expect } from 'vitest';
import { render } from 'lit';
import { Etat } from '../src/etat';
import { ECRANS } from '../src/ecran';
import { rendreCorps } from '../src/rendu/corps';
import { etatSalonComplet } from './corps-aides';

// Tâche 3 : la rangée « Ambiance » est partagée par les trois tablettes (salon, bureau, cuisine).
// Seule la cuisine reçoit une 4e tuile (le minuteur, rendue par `demarrage.ts`/`rendu/minuteur.ts`
// à la tâche 4) — `--ambiances` doit donc porter le compte RÉEL, tuile comprise, pour que la
// grille CSS (`--ambiances`, `base.css`) s'ajuste sans jamais coûter au salon/bureau, qui ne
// passent jamais de 7e paramètre et doivent donc rester à 3 colonnes (repli `var(--ambiances, 3)`).
// Tâche 7 (mouvement, 2026-08-22) : couverture — le conteneur des commandes, chaque tuile
// d'ambiance et l'étiquette d'état d'une tuile de commande portent leur marque, pour que le
// moteur (`src/mouvement/moteur.ts`) les anime plutôt que de les faire sauter sec. `.commande`
// (`tuile:<entité>`) est déjà marquée depuis une tâche antérieure (cf. plus haut) — non retestée
// ici.
describe('marques de mouvement (tâche 7)', () => {
  // C2 (revue finale) — `ligne:commandes`, PAS `bloc:commandes` : le rôle `bloc` entrerait dans
  // l'appariement du croisement de `diff.ts` dès qu'un minuteur (aussi `bloc:*`) prend exactement
  // sa place d'ancien voisin de flex (cf. le commentaire au-dessus de `.commandes`, `corps.ts`).
  it('le conteneur des commandes porte une marque de ligne, jamais de bloc', () => {
    const div = document.createElement('div');
    render(rendreCorps(etatSalonComplet(), ECRANS.salon), div);
    expect(div.querySelector('.commandes')?.getAttribute('data-mvt')).toBe('ligne:commandes');
  });

  // Exercé sur la CUISINE depuis le 2026-08-29 : le salon ne déclare plus aucune ambiance, un
  // test qui comparerait deux tableaux vides passerait toujours sans rien prouver.
  it('chaque tuile d\'ambiance est marquée par l\'entité de sa scène, pas par son rang', () => {
    const div = document.createElement('div');
    render(rendreCorps(new Etat(), ECRANS.cuisine), div);
    const tuiles = Array.from(div.querySelectorAll('.groupe > .ambiance'));
    expect(tuiles).not.toHaveLength(0);
    expect(tuiles.map((t) => t.getAttribute('data-mvt'))).toEqual(
      ECRANS.cuisine.ambiances.map((a) => `tuile:amb-${a.entite}`),
    );
  });

  // Mineur (revue finale) — la marque detail:etiq-<entité> a été RETIRÉE : .s est rendue
  // inconditionnellement, son offsetParent est la boîte interne de la tuile (pas racine), et elle
  // ne pose jamais data-mvt-etat — elle ne produisait donc aucun verdict, jamais, pour le coût de
  // deux lectures de mise en page par tuile et par peinture. cf. corps.ts pour le détail.
  it('l\'étiquette d\'état d\'une tuile de commande ne porte plus de marque de détail (marque morte retirée)',
    () => {
      const div = document.createElement('div');
      render(rendreCorps(etatSalonComplet(), ECRANS.salon), div);
      const chauffage = Array.from(div.querySelectorAll('.commande'))
        .find((c) => c.textContent?.includes('Chauffage'))!;
      expect(chauffage.querySelector('.s')?.hasAttribute('data-mvt')).toBe(false);
    });
});
