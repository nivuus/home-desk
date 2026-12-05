import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { joinFromAttributes, qrPath, wifiQrPayload } from '../src/wifi-qr';

const base = { ssid: '🍿 Invités', password: 'a;b:c', security: 'WPA', hidden: false } as const;

describe('wifiQrPayload', () => {
  it('builds a WPA payload and escapes the password', () => {
    expect(wifiQrPayload({ ...base })).toBe('WIFI:T:WPA;S:🍿 Invités;P:a\\;b\\:c;;');
  });
  it('escapes backslash, comma and double quote in both fields', () => {
    expect(wifiQrPayload({ ssid: 'a\\b,c"d', password: 'x\\y,z"w', security: 'WPA', hidden: false })).toBe(
      'WIFI:T:WPA;S:a\\\\b\\,c\\"d;P:x\\\\y\\,z\\"w;;',
    );
  });
  it('omits the password when open', () => {
    expect(wifiQrPayload({ ssid: 'Open', password: '', security: 'nopass', hidden: false })).toBe('WIFI:T:nopass;S:Open;;');
  });
  it('adds the hidden flag', () => {
    expect(wifiQrPayload({ ...base, hidden: true })).toBe('WIFI:T:WPA;S:🍿 Invités;P:a\\;b\\:c;H:true;;');
  });
});

describe('joinFromAttributes', () => {
  it('returns null when unusable', () => {
    expect(joinFromAttributes(undefined)).toBeNull();
    expect(joinFromAttributes({})).toBeNull();
    expect(joinFromAttributes({ ssid: '' })).toBeNull();
    expect(joinFromAttributes({ ssid: 'x', security: 'WEP' })).toBeNull();
  });
  it('returns null for WPA without a password: the QR would be unjoinable', () => {
    expect(joinFromAttributes({ ssid: 'x', security: 'WPA' })).toBeNull();
    expect(joinFromAttributes({ ssid: 'x', password: '', security: 'WPA' })).toBeNull();
    expect(joinFromAttributes({ ssid: 'x', password: 42, security: 'WPA' })).toBeNull();
  });
  it('an open network needs no password', () => {
    expect(joinFromAttributes({ ssid: 'Open', security: 'nopass' })).toEqual({
      ssid: 'Open', password: '', security: 'nopass', hidden: false,
    });
  });
  it('reads valid attributes', () => {
    expect(joinFromAttributes({ ssid: 'x', password: 'p', security: 'WPA', hidden: true })).toEqual({
      ssid: 'x', password: 'p', security: 'WPA', hidden: true,
    });
  });
});

describe('qrPath', () => {
  it('round-trips the exact payload bytes through a QR decoder', () => {
    const payload = wifiQrPayload({ ...base });
    const { size, d } = qrPath(payload);
    const scale = 4;
    const px = size * scale;
    const rgba = new Uint8ClampedArray(px * px * 4).fill(255);
    // Paint every "M{x} {y}h{w}v1h-{w}z" run black.
    for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
      for (let py = y * scale; py < (y + 1) * scale; py++)
        for (let pxl = x * scale; pxl < (x + w) * scale; pxl++) {
          const i = (py * px + pxl) * 4;
          rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
        }
    }
    const res = jsQR(rgba, px, px);
    expect(res).not.toBeNull();
    expect(new TextDecoder().decode(Uint8Array.from(res!.binaryData))).toBe(payload);
  });
});
