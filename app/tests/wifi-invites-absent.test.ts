// @vitest-environment jsdom
//
// `#wifi-invites` with no usable join data: the view does not paint, the hash goes back to empty
// and home paints (`paintSubView`, `boot/subviews.ts`). A file of its own: these screens reset
// `#wifi-invites` on every `hashchange`, and a mounted screen's listeners stay on `window` for
// the rest of the file — they would close the view other tests open.
import { describe, it, expect, afterEach } from 'vitest';
import { GUEST_WIFI_ENTITY } from '../src/rendu/wifi-invites';
import { ecranVide, monterDemarrage, vider } from './aides';

afterEach(() => { location.hash = ''; });

const PASSWORD = 'pop-corn;42';
const JOIN = { ssid: '🍿 Invités', password: PASSWORD, security: 'WPA', hidden: false };

const open = async (): Promise<void> => {
  location.hash = '#wifi-invites';
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await vider();
};

describe('#wifi-invites without usable join data', () => {
  it.each([
    ['absent', [] as [string, string, Record<string, unknown>][]],
    ['unavailable', [[GUEST_WIFI_ENTITY, 'unavailable', JOIN]] as [string, string, Record<string, unknown>][]],
  ])('sensor %s: the view does not paint and the hash returns home', async (_label, etats) => {
    const m = await monterDemarrage(ecranVide, { etats });
    await open();
    expect(location.hash).toBe('');
    expect(m.racine.querySelector('[data-mvt="vue:wifi-invites"]')).toBeNull();
    expect(m.racine.querySelector('svg.wifi-qr')).toBeNull();
    expect(m.racine.textContent).not.toContain(PASSWORD);
  });

});
