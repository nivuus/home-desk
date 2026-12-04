// @vitest-environment jsdom
//
/** The "on screen now" signal (`home_desk/animation/demarree`): sent once, when the medium's first
 *  frame is really shown, with the id of the call — so that an automation can start a device in
 *  step with the film instead of after a guessed delay. */
import { describe, it, expect, vi } from 'vitest';
import { ECRANS } from '../src/ecran';
import { vider } from './aides';
import { LIGNE, PLEIN } from '../src/tube';
import {
  VIDEO, IMAGE, LOTTIE, FauxLottie, erreur, monter, calque, pousserAnimation,
} from './animation-aides';

const STARTED_COMMAND = 'home_desk/animation/demarree';
const signaux = (m: Awaited<ReturnType<typeof monter>>) =>
  m.envoyerCommande.mock.calls.map(([c]) => c).filter((c) => c.type === STARTED_COMMAND);

describe('the animation start signal', () => {
  it('a video reports its id once, on `playing`, not before', async () => {
    const m = await monter();
    await pousserAnimation(m, { ...VIDEO, id: 'f1' });
    expect(signaux(m)).toEqual([]);   // pushed and rendered is not on screen yet

    const video = m.racine.querySelector('.animation video')!;
    video.dispatchEvent(new Event('playing'));
    video.dispatchEvent(new Event('playing'));   // a stall and resume plays again
    await vider();
    expect(signaux(m)).toEqual([{ type: STARTED_COMMAND, nom: ECRANS.cuisine.nom, animation: 'f1' }]);
  });

  it('without an id (an older component) nothing is reported', async () => {
    const m = await monter();
    await pousserAnimation(m, VIDEO);
    m.racine.querySelector('.animation video')!.dispatchEvent(new Event('playing'));
    await vider();
    expect(signaux(m)).toEqual([]);
  });

  it('a replaced video that starts late reports nothing', async () => {
    const m = await monter();
    await pousserAnimation(m, { ...VIDEO, id: 'premier' });
    const premiere = m.racine.querySelector('.animation video')!;
    await pousserAnimation(m, { ...IMAGE, id: 'second' });
    premiere.dispatchEvent(new Event('playing'));
    await vider();
    expect(signaux(m).map((c) => c.animation)).not.toContain('premier');
  });

  it('an image reports once decoded', async () => {
    const m = await monter();
    await pousserAnimation(m, { ...IMAGE, id: 'i1' });
    m.racine.querySelector('.animation img')!.dispatchEvent(new Event('load'));
    await vider();
    expect(signaux(m).map((c) => c.animation)).toEqual(['i1']);
  });

  it('a Lottie reports on its first `play` only', async () => {
    const m = await monter();
    m.chargerLottie.mockResolvedValue(FauxLottie);
    await pousserAnimation(m, { ...LOTTIE, id: 'l1' });
    await vider();
    FauxLottie.crees[0]!.emettre('play');
    FauxLottie.crees[0]!.emettre('play');
    await vider();
    expect(signaux(m).map((c) => c.animation)).toEqual(['l1']);
  });

  it('a refused report is logged and the film plays on', async () => {
    const m = await monter();   // this double's commands reject unless configured
    await pousserAnimation(m, { ...VIDEO, id: 'f2' });
    m.racine.querySelector('.animation video')!.dispatchEvent(new Event('playing'));
    await vider();
    expect(signaux(m)).toHaveLength(1);
    expect(erreur).toHaveBeenCalledWith(
      'home-desk: the animation start could not be reported', expect.anything());
    expect(calque(m)).not.toBeNull();
  });
});

describe('the tube transition of an animation', () => {
  it('waits as the line, opens once on screen, and collapses back at its end', async () => {
    const animate = vi.spyOn(Element.prototype, 'animate').mockImplementation(() =>
      ({ finished: new Promise(() => {}), cancel() {} }) as unknown as Animation);
    try {
      const m = await monter();
      await pousserAnimation(m, { ...VIDEO, id: 't1', transition: 'tube' });
      const calqueTube = calque(m)!;
      expect(calqueTube.classList.contains('animation-tube')).toBe(true);
      const sur = () => animate.mock.contexts.filter((el) => el === calqueTube).length;
      expect(sur()).toBe(0);

      calqueTube.querySelector('video')!.dispatchEvent(new Event('playing'));
      expect(sur()).toBe(1);
      calqueTube.querySelector('video')!.dispatchEvent(new Event('ended'));
      const fin = animate.mock.calls[animate.mock.calls.length - 1]!;
      expect(fin[0]).toEqual([{ clipPath: PLEIN }, { clipPath: LIGNE }]);
    } finally {
      animate.mockRestore();
    }
  });
});
