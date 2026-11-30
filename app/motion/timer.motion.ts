/** The kitchen timer card, which flickered between two states on the wall (2026-11-13). */
import { test, expect } from '@playwright/test';
import { ECRANS } from '../src/ecran';
import { Tablet, FRAME_MS } from './tablet';
import { comebacks, jumps, trace, type Frame } from './frames';
import { frameBound } from './bound';
import type { FakeHomeAssistant } from './fake-ha';

const TIMER = 'timer.cuisine';
const LABEL = 'input_text.minuteur_cuisine_nom';
const BOUND = frameBound(FRAME_MS);

function kitchen(ha: FakeHomeAssistant): void {
  ha.seed(TIMER, 'idle', { duration: '0:10:00' });
  ha.seed(LABEL, '');
  ha.seed('timer.cuisine_2', 'idle');
  ha.seed('timer.cuisine_3', 'idle');
}

/** Every rule of `frames.ts`, with the trace of each offending state in the message. */
function expectContinuous(frames: Frame[]): void {
  const back = comebacks(frames);
  expect(back, back.map((c) => `${c.id} came back\n  ${trace(frames, c.id)}`).join('\n')).toEqual([]);
  const jumped = jumps(frames, BOUND);
  expect(jumped, jumped.map((j) => `${j.id} jumped ${j.from.toFixed(2)} -> ${j.to.toFixed(2)} at ${Math.round(j.at)}`)
    .join('\n')).toEqual([]);
}

test.describe('timer card', () => {
  let tablet: Tablet;
  test.afterEach(async () => { await tablet?.close(); });

  test('a label written 160 ms after the start comes in continuously', async ({ browser }) => {
    tablet = await Tablet.open(browser, ECRANS.cuisine, kitchen);
    const now = await tablet.page.evaluate(() => Date.now());
    await tablet.push(TIMER, 'active', { duration: '0:10:00', finishes_at: new Date(now + 600_000).toISOString() });
    const first = await tablet.frames(160);
    await tablet.push(LABEL, 'Eggs');
    const rest = await tablet.frames(3000);

    expectContinuous([...first.frames, ...rest.frames]);
    expect(rest.last.ghosts, 'ghosts left on screen at rest').toBe(0);
    expect(rest.last.running, 'animations still running at rest').toBe(0);
    expect(tablet.errors).toEqual([]);
  });

  // Measured on the kitchen tablet (2026-11-13): the card changed again while its first swap was
  // still crossing, and its oldest state came back on screen.
  for (const gap of [16, 48, 96]) {
    test(`a second change ${gap} ms into a swap never brings the older state back`, async ({ browser }) => {
      tablet = await Tablet.open(browser, ECRANS.cuisine, (ha) => {
        kitchen(ha);
        ha.seed(TIMER, 'active', { duration: '0:10:00', finishes_at: '2026-06-15T10:20:00.000Z' });
      });
      await tablet.push(LABEL, 'Pasta');
      const first = await tablet.frames(gap);
      await tablet.push(TIMER, 'paused', { remaining: '0:09:00' });
      const rest = await tablet.frames(2000);

      expectContinuous([...first.frames, ...rest.frames]);
      expect(rest.last.ghosts, 'ghosts left on screen at rest').toBe(0);
      expect(rest.last.running, 'animations still running at rest').toBe(0);
      expect(tablet.errors).toEqual([]);
    });
  }
});
