/** Cinema mode on the kitchen tablet (spec 2026-12-17, lot 3): the screen crosses into the
 *  ambient colour field and back without a flash, and the colour frames that keep coming never
 *  disturb what the engine draws. Colours themselves are not judged here: the field keeps one
 *  `data-mvt-etat`, so only `MOTION_SHOTS` shows its pixels. */
import { test, expect } from '@playwright/test';
import { CINEMA, ECRANS } from '../src/ecran';
import { Tablet, FRAME_MS } from './tablet';
import { comebacks, jumps, trace, type Frame } from './frames';
import { frameBound } from './bound';
import type { FakeHomeAssistant } from './fake-ha';
import type { Ecran } from '../src/screen-types';

const FILM = 'media_player.film';
// Longer than the frame holds, in three scripts: the summary must be cut, never overflow.
const LONG_SUMMARY = ('Amélie Poulain, serveuse à Montmartre, décide de changer la vie des autres. '
  + '小さな幸せを集める物語。 ' + 'قصة فتاة تغيّر حياة من حولها. ').repeat(8);
// The living room with its TV as its own source: the screen that shows the film card in a pause.
const SALON: Ecran = { ...ECRANS.salon, sources: [{
  nom: 'TV', allumee: { entite: CINEMA.tv, etats: ['on'] },   // policy: allow-fr (legacy `DeclarationSource` fields)
  titre: [FILM], sousTitre: [FILM], affiche: [], progression: [FILM],   // policy: allow-fr (legacy `DeclarationSource` fields)
  transport: [], volume: [] }] };

const AMBIENT = 'home_desk/ambient';
const BOUND = frameBound(FRAME_MS);
const colour = (r: number, g: number, b: number) => ({ left: [[r, g, b]], top: [[g, b, r]], right: [[b, r, g]] });

function house(on: boolean) {
  return (ha: FakeHomeAssistant): void => {
    ha.seed(CINEMA.mode, on ? 'on' : 'off');
    ha.seed(CINEMA.pause, 'off');
  };
}

function expectContinuous(frames: Frame[]): void {
  const back = comebacks(frames);
  expect(back, back.map((c) => `${c.id} came back\n  ${trace(frames, c.id)}`).join('\n')).toEqual([]);
  const jumped = jumps(frames, BOUND);
  expect(jumped, jumped.map((j) => `${j.id} jumped ${j.from.toFixed(2)} -> ${j.to.toFixed(2)} at ${Math.round(j.at)}`)
    .join('\n')).toEqual([]);
}

test.describe('cinema mode', () => {
  let tablet: Tablet;
  test.afterEach(async () => { await tablet?.close(); });

  test('cinema starting crosses from the home view to the colour field', async ({ browser }) => {
    tablet = await Tablet.open(browser, ECRANS.cuisine, house(false));
    await tablet.push(CINEMA.mode, 'on');
    await tablet.send(AMBIENT, colour(200, 40, 0));
    const { frames, last } = await tablet.frames(2000);

    expectContinuous(frames);
    expect(await tablet.page.locator('.cinema-ambient').count()).toBe(1);
    expect(last.ghosts, 'ghosts left on screen at rest').toBe(0);
    expect(tablet.errors).toEqual([]);
  });

  test('colour frames five times a second paint nothing the engine sees', async ({ browser }) => {
    tablet = await Tablet.open(browser, ECRANS.cuisine, house(true));
    await tablet.send(AMBIENT, colour(10, 10, 10));
    await tablet.frames(1000);
    const frames: Frame[] = [];
    for (let i = 0; i < 10; i++) {
      await tablet.send(AMBIENT, colour(20 * i, 255 - 20 * i, 100));
      frames.push(...(await tablet.frames(200)).frames);
    }
    expectContinuous(frames);
    expect(await tablet.page.locator('.cinema-ambient').count()).toBe(1);
    expect(await tablet.page.evaluate(() => document.getElementById('app')!.style.getPropertyValue('--amb-0')))
      .toBe('rgb(180 75 100)');
    expect(tablet.errors).toEqual([]);
  });

  test('the field crosses from one frame to the next instead of stepping', async ({ browser }) => {
    tablet = await Tablet.open(browser, ECRANS.cuisine, house(true));
    await tablet.send(AMBIENT, colour(0, 0, 0));
    await tablet.frames(1000);
    const left = () => tablet.page.evaluate(() =>
      getComputedStyle(document.querySelector('.cinema-ambient')!).getPropertyValue('--amb-0').trim());
    expect(await left()).toBe('rgb(0, 0, 0)');
    await tablet.send(AMBIENT, colour(200, 0, 0));
    await tablet.frames(96);
    const midway = await left();
    expect(midway, 'half way through the transition').not.toBe('rgb(0, 0, 0)');
    expect(midway, 'half way through the transition').not.toBe('rgb(200, 0, 0)');
    await tablet.frames(400);
    expect(await left()).toBe('rgb(200, 0, 0)');
  });

  test('a pause crosses from the colour field to the film card on the TV\'s screen', async ({ browser }) => {
    tablet = await Tablet.open(browser, SALON, (ha) => {
      house(true)(ha);
      ha.seed(CINEMA.tv, 'on');
      ha.seed(FILM, 'playing', { media_title: 'Film', media_summary: LONG_SUMMARY, media_duration: 6000,
                                 media_position: 1000, media_position_updated_at: new Date(0).toISOString() });
    });
    await tablet.send(AMBIENT, colour(0, 80, 200));
    await tablet.frames(1000);
    await tablet.push(CINEMA.pause, 'on');
    const { frames, last } = await tablet.frames(2000);

    expectContinuous(frames);
    expect(await tablet.page.locator('.cinema-film .carte').count()).toBe(1);
    // Real layout: the card and the summary inside the 343 x 585 frame, one under the other.
    const card = (await tablet.page.locator('.cinema-film .carte').boundingBox())!;
    const summary = (await tablet.page.locator('.cinema-resume').boundingBox())!;
    for (const box of [card, summary]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(343);
      expect(box.y + box.height).toBeLessThanOrEqual(585);
    }
    expect(summary.y).toBeGreaterThanOrEqual(card.y + card.height);
    expect(summary.height).toBeGreaterThan(100);
    expect(last.ghosts, 'ghosts left on screen at rest').toBe(0);
    expect(tablet.errors).toEqual([]);
  });

  test('cinema ending crosses from the colour field back to the home view', async ({ browser }) => {
    tablet = await Tablet.open(browser, ECRANS.cuisine, house(true));
    await tablet.send(AMBIENT, colour(0, 80, 200));
    await tablet.frames(1000);
    await tablet.push(CINEMA.mode, 'off');
    const { frames, last } = await tablet.frames(2000);

    expectContinuous(frames);
    expect(await tablet.page.locator('.cinema-ambient').count()).toBe(0);
    expect(last.ghosts, 'ghosts left on screen at rest').toBe(0);
    expect(last.running, 'animations still running at rest').toBe(0);
    expect(tablet.errors).toEqual([]);
  });
});
