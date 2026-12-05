// @vitest-environment jsdom
//
// The guest Wi-Fi view never outlives the screen (spec anti-goal: "the passphrase left on the
// wall"). With the screen off nothing is painted and the page may be frozen, so the 120 s return
// may never fire; at wake the skipped frame is repainted and the tube reopens the wall on it. The
// view must therefore be closed when the screen goes off, and as soon as Home Assistant asks the
// wall to collapse before turning the screen off (`home_desk/fermetures`). Other sub-views keep
// their own rules: only the one showing a password is closed.
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { ECRANS } from '../src/ecran';
import { WIFI_INVITES } from '../src/rendu/maison';
import { monterDemarrage, vider, type Montage } from './aides';

const FERMETURES = 'home_desk/fermetures';
const SSID = '🍿 Invités';
const PASSWORD = 'pop-corn;42';
const JOIN = { ssid: SSID, password: PASSWORD, security: 'WPA', hidden: false };

let animate: MockInstance<typeof Element.prototype.animate>;
let cache = false;
beforeEach(() => {
  cache = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => cache });
  // jsdom has no Web Animations: the tube and the motion engine get animations that never end.
  animate = vi.spyOn(Element.prototype, 'animate').mockImplementation(() =>
    ({ finished: new Promise<void>(() => {}), cancel() {} }) as unknown as Animation);
});
afterEach(() => {
  location.hash = '';
  animate.mockRestore();
  delete (document as { hidden?: boolean }).hidden;
  document.documentElement.classList.remove('tube-ecran');
});

const screen = (visible: boolean): void => {
  cache = !visible;
  document.dispatchEvent(new Event('visibilitychange'));
};

async function openOn(hash: string): Promise<Montage> {
  const m = await monterDemarrage(ECRANS.cuisine, { etats: [[WIFI_INVITES.entite, SSID, JOIN]] });
  location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await vider();
  expect(location.hash).toBe(hash);
  return m;
}

describe('#wifi-invites and the screen going off', () => {
  // FIRST in this file: a screen mounted by an earlier test keeps its `visibilitychange` listener
  // and would close the hash before this screen's own listener sees it open. One wall per page in
  // production; here, the only mounted screen.
  it('waking straight after, before any hashchange is processed, never shows the password', async () => {
    const m = await openOn('#wifi-invites');
    expect(m.racine.textContent).toContain(PASSWORD);
    // A page frozen as soon as it is hidden: the `hashchange` is still queued when it wakes.
    screen(false);
    screen(true);
    await vider();
    expect(m.racine.textContent).not.toContain(PASSWORD);
  });

  it('the screen going off closes the view', async () => {
    const m = await openOn('#wifi-invites');
    expect(m.racine.textContent).toContain(PASSWORD);
    screen(false);
    expect(location.hash).toBe('');
  });

  it('another sub-view is left alone', async () => {
    await openOn('#maison');
    screen(false);
    expect(location.hash).toBe('#maison');
  });
});

describe('#wifi-invites and the close command', () => {
  it('the close sent before the screen goes off closes the view', async () => {
    const m = await openOn('#wifi-invites');
    expect(m.racine.textContent).toContain(PASSWORD);
    await m.diffuser(FERMETURES, {});
    expect(location.hash).toBe('');
  });

  it('another sub-view is left alone', async () => {
    const m = await openOn('#maison');
    await m.diffuser(FERMETURES, {});
    expect(location.hash).toBe('#maison');
  });
});
