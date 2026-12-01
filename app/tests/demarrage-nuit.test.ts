// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect, vi } from 'vitest';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { monterDemarrage, vider } from './aides';
import { ECRANS } from '../src/ecran';


describe('réveil de l\'écran de nuit', () => {
  const nuit = () => new Date(2026, 7, 3, 3, 14);

  it('rend l\'écran complet après un appui, puis la nuit après 45 s', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { maintenant: nuit });
    expect(m.racine.querySelector('.nuit')).not.toBeNull();

    m.racine.querySelector<HTMLElement>('.nuit')!.dispatchEvent(new Event('pointerdown'));
    // The night screen now dissolves into the woken view: its clone stays in `#mvt-fantomes` for
    // the length of that fade. `vider()` lets the test double's animation conclude first.
    await vider();
    expect(m.racine.querySelector('.nuit')).toBeNull();
    expect(m.racine.querySelector('.corps')).not.toBeNull();

    const pose = m.minuteurFn.mock.calls.filter((c: any[]) => c[1] === 45_000).pop();
    expect(pose).toBeDefined();
    pose![0]();
    expect(m.racine.querySelector('.nuit')).not.toBeNull();
  });

  it('n\'appelle aucun service au premier appui', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { maintenant: nuit });
    m.racine.querySelector<HTMLElement>('.nuit')!.dispatchEvent(new Event('pointerdown'));
    expect(m.appelerService).not.toHaveBeenCalled();
  });

  it('réarme le délai à chaque contact', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { maintenant: nuit });
    m.racine.querySelector<HTMLElement>('.nuit')!.dispatchEvent(new Event('pointerdown'));
    await vider();   // the night screen's dissolving clone, as in the test above
    const premier = m.minuteurFn.mock.calls.filter((c: any[]) => c[1] === 45_000).pop()!;
    m.racine.querySelector<HTMLElement>('.corps')!.dispatchEvent(new Event('pointerdown'));
    const second = m.minuteurFn.mock.calls.filter((c: any[]) => c[1] === 45_000).pop()!;
    expect(second).not.toBe(premier);
    // Le minuteur périmé ne doit PAS rendormir l'écran : son jeton n'est plus le bon.
    premier[0]();
    expect(m.racine.querySelector('.nuit')).toBeNull();
    second[0]();
    expect(m.racine.querySelector('.nuit')).not.toBeNull();
  });

  // Couplage avec les ancres de minuteur (ronde de correction 1 de la tâche 8, `dessiner()`) :
  // `minuteursAffiches` excluait tout bloc minuteur tant que `moment === 'nuit'`, pour que le tic
  // d'une seconde ne s'accroche pas à une carte qui n'existe plus dans le DOM une fois l'écran de
  // nuit affiché. Le réveil réintroduit un cas où le bloc minuteur redevient visible PENDANT que
  // `moment` reste encore `'nuit'` : sans corriger cette condition, le décompte resterait figé sur
  // un écran réveillé qui montre pourtant un minuteur en cours.
  it('un minuteur en cours continue de décompter sur l\'écran réveillé (les ancres ne restent pas vides)', async () => {
    const m = await monterDemarrage(ECRANS.cuisine, { maintenant: nuit });
    await m.pousser('timer.cuisine', 'active',
      { finishes_at: new Date(nuit().getTime() + 300_000).toISOString() });
    await m.pousser('timer.cuisine_2', 'idle', {});
    await m.pousser('timer.cuisine_3', 'idle', {});

    m.racine.querySelector<HTMLElement>('.nuit')!.dispatchEvent(new Event('pointerdown'));
    expect(m.racine.querySelector('.carte[data-card^="minuteur:"]')).not.toBeNull();
    const avant = m.racine.querySelector('.mn-temps')!.textContent;

    const tic = m.intervalFn.mock.calls.filter((c: any[]) => c[1] === 1000).map((c: any[]) => c[0]);
    expect(tic.length).toBeGreaterThan(0);
    const depart = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(depart + 10_000);
    for (const t of tic) t();

    expect(m.racine.querySelector('.mn-temps')!.textContent).not.toBe(avant);
    expect(m.racine.querySelector('.mn-temps')!.textContent).toBe('04:50');
    vi.mocked(performance.now).mockRestore();
  });
});
