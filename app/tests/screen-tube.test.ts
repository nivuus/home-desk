// @vitest-environment jsdom
//
/** The wall's own cathode-ray tube (`boot/screen-tube.ts`): collapses to the line on
 *  `home_desk/fermetures`, springs back when the screen comes back on, and is never left as a
 *  line on a lit screen. */
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { ECRANS } from '../src/ecran';
import { LIGNE, PLEIN, TUBE_FERMETURE_MS, TUBE_OUVERTURE_MS } from '../src/tube';
import { REOUVERTURE_MS } from '../src/boot/screen-tube';
import { vider } from './aides';
import { monter } from './animation-aides';

const FERMETURES = 'home_desk/fermetures';

describe('the wall as a cathode-ray tube', () => {
  let animate: MockInstance<typeof Element.prototype.animate>;
  let fins: (() => void)[];
  let cache = false;
  beforeEach(() => {
    fins = [];
    cache = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => cache });
    animate = vi.spyOn(Element.prototype, 'animate').mockImplementation(() => {
      let fin!: () => void;
      const finished = new Promise<void>((resolu) => { fin = resolu; });
      fins.push(fin);
      return { finished, cancel() {} } as unknown as Animation;
    });
  });
  afterEach(() => {
    animate.mockRestore();
    delete (document as { hidden?: boolean }).hidden;
    document.documentElement.classList.remove('tube-ecran');
  });

  /** The tube animations of THIS screen's `#app`: the motion engine animates its own layers. */
  const tubes = (racine: Element) => animate.mock.contexts
    .map((el: unknown, i: number) => (el === racine ? i : -1)).filter((i: number) => i >= 0);
  const voir = (visible: boolean) => {
    cache = !visible;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  it('subscribes with the screen name', async () => {
    const m = await monter();
    expect(m.abonnements.map((a) => a.commande))
      .toContainEqual({ type: FERMETURES, nom: ECRANS.cuisine.nom });
  });

  it('a close collapses the wall to the line over black', async () => {
    const m = await monter();
    await m.diffuser(FERMETURES, {});
    const [i] = tubes(m.racine);
    expect(animate.mock.calls[i!]![0]).toEqual([{ clipPath: PLEIN }, { clipPath: LIGNE }]);
    expect((animate.mock.calls[i!]![1] as KeyframeAnimationOptions).duration).toBe(TUBE_FERMETURE_MS);
    expect(document.documentElement.classList.contains('tube-ecran')).toBe(true);
    fins[i!]!();
    await vider();
    expect(m.racine.style.clipPath).toBe(LIGNE);
  });

  it('the screen going off parks the line, and coming back on opens it', async () => {
    const m = await monter();
    voir(false);
    expect(m.racine.style.clipPath).toBe(LIGNE);
    expect(tubes(m.racine)).toEqual([]);   // parked without animation: nobody sees it

    voir(true);
    const [i] = tubes(m.racine);
    expect(animate.mock.calls[i!]![0]).toEqual([{ clipPath: LIGNE }, { clipPath: PLEIN }]);
    expect((animate.mock.calls[i!]![1] as KeyframeAnimationOptions).duration).toBe(TUBE_OUVERTURE_MS);
    fins[i!]!();
    await vider();
    expect(m.racine.style.clipPath).toBe('');
    expect(document.documentElement.classList.contains('tube-ecran')).toBe(false);
  });

  it('a close received while hidden is ignored', async () => {
    const m = await monter();
    voir(false);
    await m.diffuser(FERMETURES, {});
    expect(tubes(m.racine)).toEqual([]);
  });

  it('a closed wall still visible after a while opens by itself', async () => {
    const m = await monter();
    const avant = m.minuteurFn.mock.calls.length;
    await m.diffuser(FERMETURES, {});
    fins[tubes(m.racine)[0]!]!();
    await vider();
    const [rappel, ms] = m.minuteurFn.mock.calls.slice(avant)
      .find(([, d]) => d === REOUVERTURE_MS) as [() => void, number];
    expect(ms).toBe(REOUVERTURE_MS);
    rappel();
    expect(tubes(m.racine)).toHaveLength(2);
  });

  it('the first touch on a closed wall opens it and is swallowed', async () => {
    const m = await monter();
    await m.diffuser(FERMETURES, {});
    fins[tubes(m.racine)[0]!]!();
    await vider();
    // Around the line, the touch lands outside the clipped `#app`: on the page itself.
    const toucher = new Event('pointerdown', { bubbles: true, cancelable: true });
    document.body.dispatchEvent(toucher);
    expect(tubes(m.racine)).toHaveLength(2);
    expect(toucher.defaultPrevented).toBe(true);
  });

  it('with reduced motion, nothing is ever collapsed', async () => {
    window.history.pushState({}, '', '/?mouvement=aucun');
    try {
      const m = await monter();
      expect(m.abonnements.map((a) => a.commande.type)).not.toContain(FERMETURES);
      voir(false);
      expect(m.racine.style.clipPath).toBe('');
    } finally {
      window.history.pushState({}, '', '/');
    }
  });
});
