// What a wall screen shows in cinema mode (`src/cinema.ts`), decided from plain values: the
// cinema and pause helpers, the screen's own sources, the last colour frame and the offline flag.
// Never a player state: the Cast player flaps through `buffering` on a seek and drops a held pause
// to `idle`, and the screens must not flicker with it.
import { describe, it, expect } from 'vitest';
import { Etat } from '../src/etat';
import { CINEMA } from '../src/ecran';
import { ambientFrom, ambientStops, cinemaScreen, type AmbientFrame } from '../src/cinema';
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

describe('ambientStops', () => {
  it('lays the zones left to right: left side, the top in thirds, right side', () => {
    const top = [[30, 0, 0], [60, 0, 0], [90, 0, 0], [0, 30, 0], [0, 60, 0], [0, 0, 30], [0, 0, 60]];
    expect(ambientStops({ left: [[10, 10, 10], [20, 20, 20], [30, 30, 30]], top, right: [[1, 2, 3]] }))
      .toEqual(['rgb(20 20 20)', 'rgb(60 0 0)', 'rgb(0 45 0)', 'rgb(0 0 45)', 'rgb(1 2 3)']);
  });

  it('fills a side the TV did not report from the zones it did', () => {
    expect(ambientStops({ left: [], top: [[100, 0, 0]], right: [] }))
      .toEqual(Array(5).fill('rgb(100 0 0)'));
  });
});
