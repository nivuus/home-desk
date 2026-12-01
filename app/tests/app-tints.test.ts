import { describe, it, expect } from 'vitest';
import { APP_TINTS, tintFor, tintTones } from '../src/app-tints';

describe('per-app tint of a pictureless media card', () => {
  it('names at least the apps a wall tablet meets', () => {
    for (const app of ['youtube', 'netflix', 'plex', 'disney+', 'prime video', 'spotify', 'canal+',
      'music assistant']) {
      expect(tintFor(app), app).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it.each([...APP_TINTS])('%s (%s): text reaches 5:1 over the tint, with no dimming', (_app, seed) => {
    const t = tintTones(seed);
    expect(t.worstContrast).toBeGreaterThanOrEqual(5);
    // A tint has no image layer: nothing must ever ask for a filter.
    expect(t.dim).toBe(1);
  });

  it('matches the app name whatever its case, after NFC', () => {
    expect(tintFor('YouTube')).toBe(tintFor('youtube'));
    expect(tintFor('DISNEY+')).toBe(tintFor('disney+'));
    expect(tintFor('Prime Video')).toBe(tintFor('prime video'));
    // A decomposed form (NFD) and its composed form name the same app.
    expect(tintFor('Canal+'.normalize('NFD'))).toBe(tintFor('canal+'));
  });

  it('an unknown app, or none, has no tint', () => {
    expect(tintFor('Kodi')).toBeUndefined();
    expect(tintFor(undefined)).toBeUndefined();
    expect(tintFor('')).toBeUndefined();
    // A lookup, never an object's inherited keys.
    expect(tintFor('constructor')).toBeUndefined();
    expect(tintFor('__proto__')).toBeUndefined();
    expect(tintFor('toString')).toBeUndefined();
  });

  it('seeds are dark: light text, a light primary disc', () => {
    for (const [, seed] of APP_TINTS) {
      const t = tintTones(seed);
      expect(t.text.toLowerCase()).not.toBe(seed);
      // The light-text branch of `tonesOver`: primary at tone 90, its icon at tone 10.
      const lum = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16)
        + parseInt(hex.slice(5, 7), 16);
      expect(lum(t.text)).toBeGreaterThan(lum(seed));
      expect(lum(t.primary)).toBeGreaterThan(lum(t.onPrimary));
    }
  });
});
