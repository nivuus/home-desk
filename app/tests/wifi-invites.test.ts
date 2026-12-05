// @vitest-environment jsdom
//
// The guest Wi-Fi view (`#wifi-invites`): a QR code that joins the guest network, the network's
// name and its password. Two levels: the pure render (`rendreWifiInvites`), then the real start-up
// (`monterDemarrage`), where the night screen and the automatic return live. The unusable sensor,
// mounted, is in `wifi-invites-absent.test.ts`: those screens reset the hash on every
// `hashchange`, and a mounted screen's listeners outlive its test.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from 'lit';
import { Etat } from '../src/etat';
import { rendreWifiInvites } from '../src/rendu/wifi-invites';
import { WIFI_INVITES } from '../src/rendu/maison';
import { RETOUR_MS, RETOUR_WIFI_MS } from '../src/boot/constants';
import { ecranVide, monterDemarrage, vider } from './aides';

afterEach(() => { location.hash = ''; vi.useRealTimers(); });

const SSID = '🍿 Invités';
const PASSWORD = 'pop-corn;42';
const JOIN = { ssid: SSID, password: PASSWORD, security: 'WPA', hidden: false };

function etatWith(state: string | null, attributes: Record<string, unknown> = JOIN): Etat {
  const etat = new Etat();
  if (state !== null) etat.appliquer({ entity_id: WIFI_INVITES.entite, state, attributes });
  return etat;
}

function rendered(etat: Etat): HTMLElement {
  const host = document.createElement('div');
  render(rendreWifiInvites(etat, WIFI_INVITES.entite), host);
  return host;
}

const open = async (): Promise<void> => {
  location.hash = '#wifi-invites';
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await vider();
};

describe('rendreWifiInvites (pure render)', () => {
  it('renders one QR path, the network name and the password', () => {
    const host = rendered(etatWith(SSID));
    const root = host.querySelector('[data-mvt="vue:wifi-invites"]');
    expect(root).not.toBeNull();
    expect(host.querySelectorAll('svg.wifi-qr path')).toHaveLength(1);
    expect(host.textContent).toContain(SSID);
    expect(host.textContent).toContain(PASSWORD);
  });

  it('an open network shows no password row', () => {
    const host = rendered(etatWith(SSID, { ssid: 'Open', password: '', security: 'nopass', hidden: false }));
    expect(host.querySelectorAll('svg.wifi-qr path')).toHaveLength(1);
    expect(host.querySelector('.wifi-password')).toBeNull();
  });

  it('a press anywhere on the view returns home', () => {
    location.hash = '#wifi-invites';
    const host = rendered(etatWith(SSID));
    host.querySelector('[data-mvt="vue:wifi-invites"]')!.dispatchEvent(new Event('pointerdown'));
    expect(location.hash).toBe('');
  });

  it.each([
    ['absent', null, JOIN],
    ['unavailable', 'unavailable', JOIN],
    ['unparseable', SSID, { ssid: '', security: 'WEP' }],
  ] as const)('sensor %s: an empty state, no QR, no password', (_label, state, attributes) => {
    const host = rendered(etatWith(state, attributes));
    expect(host.querySelector('[data-mvt="vue:wifi-invites"]')).not.toBeNull();
    expect(host.querySelector('svg.wifi-qr')).toBeNull();
    expect(host.textContent).not.toContain(PASSWORD);
  });
});

describe('#wifi-invites, mounted', () => {
  it('opens on the hash with the QR, the name and the password', async () => {
    const m = await monterDemarrage(ecranVide, { etats: [[WIFI_INVITES.entite, SSID, JOIN]] });
    await open();
    expect(m.racine.querySelector('[data-mvt="vue:wifi-invites"] svg.wifi-qr path')).not.toBeNull();
    expect(m.racine.textContent).toContain(PASSWORD);
  });

  it('the night screen engaging while the view is open closes it', async () => {
    let now = new Date(2026, 7, 1, 14, 0);
    const m = await monterDemarrage(ecranVide, {
      maintenant: () => now, etats: [[WIFI_INVITES.entite, SSID, JOIN]],
    });
    await open();
    expect(m.racine.textContent).toContain(PASSWORD);

    now = new Date(2026, 7, 2, 3, 14);
    const clock = m.intervalFn.mock.calls.find((c: any[]) => c[1] === 20_000);
    expect(clock).toBeDefined();
    clock![0]();
    await vider();

    expect(location.hash).toBe('');
    expect(m.racine.querySelector('.nuit')).not.toBeNull();
    expect(m.racine.textContent).not.toContain(PASSWORD);
    // A mounted screen is never taken down, and its `hashchange` listener stays on `window`: back
    // to daytime, so this screen does not close the view the next test opens.
    now = new Date(2026, 7, 1, 14, 0);
  });

  /** Replays the return timer the app armed, on fake timers: the delay is the app's own. */
  async function replayReturn(m: Awaited<ReturnType<typeof monterDemarrage>>, hash: string) {
    vi.useFakeTimers();
    m.minuteurFn.mockClear();
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vider();
    const armed = m.minuteurFn.mock.calls.filter((c: any[]) => c[1] >= RETOUR_MS).pop();
    expect(armed).toBeDefined();
    setTimeout(armed![0], armed![1]);
  }

  it('returns home on its own after RETOUR_WIFI_MS (120 s), not before', async () => {
    expect(RETOUR_WIFI_MS).toBe(120_000);
    const m = await monterDemarrage(ecranVide, { etats: [[WIFI_INVITES.entite, SSID, JOIN]] });
    await replayReturn(m, '#wifi-invites');
    vi.advanceTimersByTime(119_000);
    expect(location.hash).toBe('#wifi-invites');
    vi.advanceTimersByTime(1_000);
    expect(location.hash).toBe('');
  });

  it('#maison keeps RETOUR_MS', async () => {
    const m = await monterDemarrage(ecranVide);
    await replayReturn(m, '#maison');
    vi.advanceTimersByTime(RETOUR_MS - 1);
    expect(location.hash).toBe('#maison');
    vi.advanceTimersByTime(1);
    expect(location.hash).toBe('');
  });
});
