// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect } from 'vitest';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { monterDemarrage } from './aides';
import { ECRANS } from '../src/ecran';


// Tâche 9 bis : la voiture prend le bloc central du salon, à la place des six prochaines heures
// (demande du propriétaire, 2026-08-03).
// Tâche 14 (2026-08-03) : les prévisions ont disparu partout, pas seulement au salon — les deux
// tests qui les citaient encore (cuisine « qui garde ses prévisions ») sont repris plus bas dans
// `describe('bloc par défaut : repas et agenda')`, qui prouve désormais ce qui les a remplacées.
describe('voiture au salon', () => {
  it('occupe le bloc central du salon, jamais de bloc .prevision (disparu à la tâche 14)', async () => {
    const m = await monterDemarrage(ECRANS.salon);
    await m.pousser('sensor.peugeot_e208_batterie_niveau', '21', {});
    expect(m.racine.querySelector('.voiture')).not.toBeNull();
    expect(m.racine.querySelector('.prevision')).toBeNull();
  });

  it('presse le bouton de la voiture et affiche un retour immédiat', async () => {
    const m = await monterDemarrage(ECRANS.salon);
    await m.pousser('binary_sensor.peugeot_e208_pre_conditionnement', 'off', {});
    m.racine.querySelector<HTMLElement>('.vt-bouton')!.dispatchEvent(new Event('pointerdown'));
    expect(m.appelerService).toHaveBeenCalledWith('button', 'press',
      { entity_id: 'button.peugeot_e208_demarrer_pre_conditionnement' });
    expect(m.racine.querySelector('.vt-bouton')!.textContent).toContain('Démarrage…');
  });

  it('efface le retour immédiat dès que la voiture confirme', async () => {
    const m = await monterDemarrage(ECRANS.salon);
    await m.pousser('binary_sensor.peugeot_e208_pre_conditionnement', 'off', {});
    m.racine.querySelector<HTMLElement>('.vt-bouton')!.dispatchEvent(new Event('pointerdown'));
    await m.pousser('binary_sensor.peugeot_e208_pre_conditionnement', 'on', {});
    expect(m.racine.querySelector('.vt-bouton')!.textContent).toContain('Arrêter la clim');
  });

  it('abandonne le retour immédiat si la voiture ne répond pas', async () => {
    const m = await monterDemarrage(ECRANS.salon);
    await m.pousser('binary_sensor.peugeot_e208_pre_conditionnement', 'off', {});
    m.racine.querySelector<HTMLElement>('.vt-bouton')!.dispatchEvent(new Event('pointerdown'));
    const pose = m.minuteurFn.mock.calls.filter((c: any[]) => c[1] === 180_000).pop();
    expect(pose).toBeDefined();
    pose![0]();
    expect(m.racine.querySelector('.vt-bouton')!.textContent).toContain('Lancer la clim');
  });

  // Relecture (yeux neufs, tâche 9 bis) : la voiture au salon peut être injoignable — coupure
  // cloud Stellantis, ou simplement le temps que le premier `state_changed` arrive après un
  // rechargement de tablette. Le bloc doit rester utilisable (bouton de clim visible et actif)
  // même quand AUCUNE des six entités n'a encore été poussée.
  it('reste utilisable quand la voiture est entièrement injoignable (aucune entité connue)', async () => {
    const m = await monterDemarrage(ECRANS.salon);
    expect(m.racine.querySelector('.voiture')).not.toBeNull();
    expect(m.racine.querySelector('.vt-niveau')).toBeNull();
    expect(m.racine.querySelector('.vt-autonomie')).toBeNull();
    const bouton = m.racine.querySelector<HTMLElement>('.vt-bouton')!;
    expect(bouton.textContent).toContain('Lancer la clim');
    bouton.dispatchEvent(new Event('pointerdown'));
    expect(m.appelerService).toHaveBeenCalledWith('button', 'press',
      { entity_id: 'button.peugeot_e208_demarrer_pre_conditionnement' });
  });
});
