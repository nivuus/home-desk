// What a wall screen shows in cinema mode (`src/cinema.ts`), decided from plain values: the
// cinema and pause helpers, the screen's own sources, the last colour frame and the offline flag.
// Never a player state: the Cast player flaps through `buffering` on a seek and drops a held pause
// to `idle`, and the screens must not flicker with it.
import { describe, it, expect } from 'vitest';
import { Etat } from '../src/etat';
import { CINEMA } from '../src/ecran';
import { ambientFrom, ambientColour, cinemaScreen, type AmbientFrame } from '../src/cinema';
import type { DeclarationSource } from '../src/media';

const FILM = 'media_player.film';
const TV: DeclarationSource = {
  nom: 'TV', allumee: { entite: CINEMA.tv, etats: ['on'] },
  titre: [FILM], sousTitre: [FILM], affiche: [FILM], progression: [FILM], transport: [], volume: [],
};
const MUSIC: DeclarationSource = {
  nom: 'Music', titre: ['media_player.music'], sousTitre: [], affiche: [], progression: [],
  transport: [], volume: [],
};
const FRAME: AmbientFrame = { left: [[10, 0, 0]], top: [[0, 10, 0]], right: [[0, 0, 10]] };

function house(states: Record<string, [string, Record<string, unknown>?]>): Etat {
  const etat = new Etat();
  for (const [id, [state, attributes]] of Object.entries(states)) {
    etat.appliquer({ entity_id: id, state, attributes: attributes ?? {} });
  }
  return etat;
}

const film = { media_title: 'Le Fabuleux Destin', media_summary: 'Paris, 1997.' };

describe('cinemaScreen', () => {
  it('is nothing out of cinema mode', () => {
    const etat = house({ [CINEMA.mode]: ['off'], [CINEMA.tv]: ['on'], [FILM]: ['playing', film] });
    expect(cinemaScreen(etat, [TV], FRAME, false)).toBeNull();
  });

  it('cinema playing: the ambient display, on every screen', () => {
    const etat = house({ [CINEMA.mode]: ['on'], [CINEMA.pause]: ['off'] });
    expect(cinemaScreen(etat, [TV], FRAME, false)).toEqual({ view: 'ambient' });
    expect(cinemaScreen(etat, [MUSIC], FRAME, false)).toEqual({ view: 'ambient' });
  });

  it('cinema playing without a colour frame (TV dark or not answering): the night screen', () => {
    const etat = house({ [CINEMA.mode]: ['on'], [CINEMA.pause]: ['off'] });
    expect(cinemaScreen(etat, [TV], null, false)).toEqual({ view: 'night' });
  });

  it('seek (buffering) keeps the ambient display: no player state is read', () => {
    for (const cast of ['playing', 'buffering', 'idle', 'off', 'paused']) {
      const etat = house({ [CINEMA.mode]: ['on'], [CINEMA.pause]: ['off'], [FILM]: [cast, film], [CINEMA.tv]: ['on'] });
      expect(cinemaScreen(etat, [TV], FRAME, false)).toEqual({ view: 'ambient' });
    }
  });

  it('cinema paused: the film card on the screen whose own source is the TV', () => {
    const etat = house({
      [CINEMA.mode]: ['on'], [CINEMA.pause]: ['on'], [CINEMA.tv]: ['on'], [FILM]: ['paused', film],
    });
    const shown = cinemaScreen(etat, [MUSIC, TV], FRAME, false);
    expect(shown?.view).toBe('film');
    expect(shown?.view === 'film' && shown.source.titre).toBe('Le Fabuleux Destin');
    expect(shown?.view === 'film' && shown.source.summary).toBe('Paris, 1997.');
  });

  it('cinema paused, even with the Cast player dropped to idle: still the film card', () => {
    const etat = house({
      [CINEMA.mode]: ['on'], [CINEMA.pause]: ['on'], [CINEMA.tv]: ['on'], [FILM]: ['idle', film],
    });
    expect(cinemaScreen(etat, [TV], FRAME, false)?.view).toBe('film');
  });

  it('cinema paused: the night screen elsewhere', () => {
    const etat = house({ [CINEMA.mode]: ['on'], [CINEMA.pause]: ['on'], [CINEMA.tv]: ['on'], [FILM]: ['paused', film] });
    expect(cinemaScreen(etat, [MUSIC], FRAME, false)).toEqual({ view: 'night' });
  });

  it('cinema paused with nothing to name: the night screen, never an empty card', () => {
    const etat = house({ [CINEMA.mode]: ['on'], [CINEMA.pause]: ['on'], [CINEMA.tv]: ['on'] });
    expect(cinemaScreen(etat, [TV], FRAME, false)).toEqual({ view: 'night' });
  });

  it('cinema paused with only the app to name (Plex dropped its metadata): the night screen', () => {
    const etat = house({
      [CINEMA.mode]: ['on'], [CINEMA.pause]: ['on'], [CINEMA.tv]: ['on'], [FILM]: ['idle', { app_name: 'Plex' }],
    });
    expect(cinemaScreen(etat, [TV], FRAME, false)).toEqual({ view: 'night' });
  });

  it('offline: the night screen (it says so), never colours or a card frozen on old data', () => {
    const etat = house({ [CINEMA.mode]: ['on'], [CINEMA.pause]: ['on'], [CINEMA.tv]: ['on'], [FILM]: ['paused', film] });
    expect(cinemaScreen(etat, [TV], FRAME, true)).toEqual({ view: 'night' });
  });
});

describe('ambientFrom', () => {
  it('reads a frame as the component sends it', () => {
    expect(ambientFrom({ left: [[1, 2, 3]], top: [], right: [[4, 5, 6]] }))
      .toEqual({ left: [[1, 2, 3]], top: [], right: [[4, 5, 6]] });
  });

  it('reads anything else as no colour (the null a dark TV sends arrives as {})', () => {
    expect(ambientFrom({})).toBeNull();
    expect(ambientFrom({ left: [], top: [], right: [] })).toBeNull();
    expect(ambientFrom({ left: [['x']], top: [], right: [] })).toBeNull();
  });
});

describe('ambientColour', () => {
  const plain = (r: number, g: number, b: number): AmbientFrame =>
    ({ left: [[r, g, b]], top: [[r, g, b]], right: [[r, g, b]] });
  const channels = (css: string) => css.match(/[\d.]+/g)!.map(Number);
  const saturation = ([r, g, b]: number[]) => 1 - Math.min(r, g, b) / Math.max(r, g, b);
  const gap = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

  it('shows the side of the picture the screen stands on', () => {
    const frame = { left: [[200, 0, 0]], top: [[0, 200, 0]], right: [[0, 0, 200]] };
    const [lr, lg, lb] = channels(ambientColour(frame, 'left'));
    expect([lr > 0, lg, lb]).toEqual([true, 0, 0]);
    const [rr, rg, rb] = channels(ambientColour(frame, 'right'));
    expect([rr, rg, rb > 0]).toEqual([0, 0, true]);
  });

  it('shows the whole picture on a screen with no side, or when its side has no zone', () => {
    const frame = { left: [], top: [[90, 30, 30]], right: [[30, 30, 90]] };
    expect(ambientColour(frame, 'left')).toBe(ambientColour(frame, undefined));
    const [r, g, b] = channels(ambientColour(frame, undefined));
    expect(r).toBe(b);
    expect(g).toBeLessThan(r);
  });

  it('revives the washed-out colours the TV measures', () => {
    const out = channels(ambientColour(plain(40, 60, 60), 'left'));
    expect(saturation(out)).toBeGreaterThan(0.7);
    expect(out[1]).toBe(out[2]);
    expect(out[0]).toBeLessThan(out[1]);
  });

  it('lights the field up: the TV measures far darker than its own light shows', () => {
    const value = (v: number) => Math.max(...channels(ambientColour(plain(v, v / 2, v / 2), 'left')));
    expect(value(18)).toBeGreaterThanOrEqual(160);
    expect(value(60)).toBeGreaterThanOrEqual(220);
    expect(value(255)).toBe(255);
  });

  it('answers a small change of a nearly grey picture with a small change', () => {
    // Two neighbouring frames of a real film (2026-12-17): 1.19.2 jumped from green to olive.
    const before = channels(ambientColour(plain(60, 61, 58), 'left'));
    const after = channels(ambientColour(plain(56, 56, 53), 'left'));
    expect(gap(before, after)).toBeLessThan(0.12 * Math.max(...before));
  });

  it('has no threshold between grey and colour, nor near black', () => {
    for (const v of [4, 20, 60, 200]) {
      const grey = channels(ambientColour(plain(v, v, v), 'left'));
      expect(saturation(grey)).toBe(0);
      expect(gap(grey, channels(ambientColour(plain(v, v, v - 0.1), 'left')))).toBeLessThan(0.2 * Math.max(...grey));
    }
    expect(ambientColour(plain(0, 0, 0), 'left')).toBe('rgb(0 0 0)');
    expect(Math.max(...channels(ambientColour(plain(1, 1, 1), 'left')))).toBeLessThan(25);
  });
});
