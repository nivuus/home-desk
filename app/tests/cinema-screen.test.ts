// @vitest-environment jsdom
//
// The three wall screens in cinema mode, mounted for real (`startScreen`): the ambient colour
// field while the film plays, the film card on the TV's own screen during a pause and the night
// screen on the others, and the usual screen back when cinema mode ends. The colours come from
// the `home_desk/ambient` subscription; a seek on the Cast player changes nothing.
import { describe, it, expect } from 'vitest';
import { CINEMA, ECRANS } from '../src/ecran';
import { ambientColour } from '../src/cinema';
import type { DeclarationSource } from '../src/media';
import type { Ecran } from '../src/screen-types';
import { monterDemarrage, vider, type Montage } from './aides';

const AMBIENT = 'home_desk/ambient';
const FILM = 'media_player.film';
const CAST = 'media_player.cast';
const TV: DeclarationSource = {
  nom: 'Télévision', allumee: { entite: CINEMA.tv, etats: ['on'] },
  titre: [FILM, CAST], sousTitre: [FILM], affiche: [FILM], progression: [FILM], transport: [CAST],
  volume: [],
};
const SALON: Ecran = { ...ECRANS.salon, sources: [TV] };
const FRAME = { left: [[200, 0, 0]], top: [[0, 200, 0]], right: [[0, 0, 200]] };
const NEXT = { left: [[0, 0, 0]], top: [[50, 50, 50]], right: [[0, 0, 0]] };
const FILM_ATTRIBUTES = {
  media_title: 'Le Fabuleux Destin d’Amélie Poulain', media_summary: 'Paris, 1997. Amélie…',
  media_duration: 7320, media_position: 3000, media_position_updated_at: '2026-08-01T12:00:00+00:00',
  entity_picture: 'https://example.invalid/poster.jpg',
};

async function cinema(piece: Ecran, paused: boolean): Promise<Montage> {
  return monterDemarrage(piece, {
    etats: [
      [CINEMA.tv, 'on'], [FILM, paused ? 'paused' : 'playing', FILM_ATTRIBUTES], [CAST, 'playing'],
      [CINEMA.pause, paused ? 'on' : 'off'], [CINEMA.mode, 'on'],
    ],
  });
}

const shows = (m: Montage, selector: string): boolean => m.racine.querySelector(selector) !== null;

describe('cinema playing → ambient', () => {
  it('subscribes to the colours of the TV, gated by cinema mode', async () => {
    const m = await cinema(ECRANS.cuisine, false);
    expect(m.abonnements.map((a) => a.commande))
      .toContainEqual({ type: AMBIENT, tv: CINEMA.tv, while_on: CINEMA.mode });
  });

  it('every screen shows the colour field once a frame arrives; before it, the night screen', async () => {
    for (const piece of [SALON, ECRANS.cuisine, ECRANS.bureau]) {
      const m = await cinema(piece, false);
      expect(shows(m, '.nuit')).toBe(true);
      await m.diffuser(AMBIENT, FRAME);
      expect(shows(m, '.cinema-ambient')).toBe(true);
      expect(shows(m, '.nuit')).toBe(false);
      expect(m.racine.style.getPropertyValue('--amb')).toBe(ambientColour(FRAME, piece === ECRANS.cuisine ? 'right' : 'left'));
    }
  });

  it('a new frame moves the colour on the field already painted', async () => {
    const m = await cinema(ECRANS.cuisine, false);
    await m.diffuser(AMBIENT, FRAME);
    const field = m.racine.querySelector('.cinema-ambient');
    await m.diffuser(AMBIENT, NEXT);
    expect(m.racine.querySelector('.cinema-ambient')).toBe(field);
    expect(m.racine.style.getPropertyValue('--amb')).toBe(ambientColour(NEXT, 'right'));
  });

  it('a hidden page writes no colour, and catches up when it is shown again', async () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    try {
      const m = await cinema(ECRANS.cuisine, false);
      await m.diffuser(AMBIENT, FRAME);
      hidden = true;
      await m.diffuser(AMBIENT, NEXT);
      expect(m.racine.style.getPropertyValue('--amb')).toBe(ambientColour(FRAME, 'right'));
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(m.racine.style.getPropertyValue('--amb')).toBe(ambientColour(NEXT, 'right'));
    } finally {
      delete (document as { hidden?: boolean }).hidden;
    }
  });

  it('a dark TV (null, read as {}) gives the night screen back', async () => {
    const m = await cinema(ECRANS.cuisine, false);
    await m.diffuser(AMBIENT, FRAME);
    await m.diffuser(AMBIENT, {});
    expect(shows(m, '.nuit')).toBe(true);
  });

  it('seek (buffering) keeps ambient', async () => {
    const m = await cinema(SALON, false);
    await m.diffuser(AMBIENT, FRAME);
    for (const state of ['buffering', 'idle', 'off', 'playing']) {
      await m.pousser(CAST, state);
      await m.pousser(FILM, state, FILM_ATTRIBUTES);
      expect(shows(m, '.cinema-ambient')).toBe(true);
    }
  });

  it('the cinema palette is dark on every screen, in broad daylight too', async () => {
    const m = await cinema(ECRANS.bureau, false);
    expect(m.racine.classList.contains('sombre')).toBe(true);
  });

  it('a touch wakes the usual screen, which goes back to the field after 45 s', async () => {
    const m = await cinema(ECRANS.cuisine, false);
    await m.diffuser(AMBIENT, FRAME);
    m.racine.querySelector<HTMLElement>('.cinema-ambient')!.dispatchEvent(new Event('pointerdown'));
    await vider();
    expect(shows(m, '.cinema-ambient')).toBe(false);
    expect(shows(m, '.corps')).toBe(true);
    m.minuteurFn.mock.calls.filter((c: any[]) => c[1] === 45_000).pop()![0]();
    await vider();
    expect(shows(m, '.cinema-ambient')).toBe(true);
  });
});

describe('cinema paused → film card on salon, night elsewhere', () => {
  it('the TV\'s own screen shows the film: poster card, title, summary as Plex gives them', async () => {
    const m = await cinema(SALON, true);
    await m.diffuser(AMBIENT, FRAME);
    const film = m.racine.querySelector<HTMLElement>('.cinema-film');
    expect(film).not.toBeNull();
    expect(film!.querySelector('.carte')).not.toBeNull();
    expect(film!.textContent).toContain('Le Fabuleux Destin d’Amélie Poulain');
    const summary = film!.querySelector<HTMLElement>('.cinema-resume')!;
    expect(summary.textContent).toBe('Paris, 1997. Amélie…');
    expect(summary.getAttribute('dir')).toBe('auto');
    // The card is the whole frame: the summary sits inside it, under the poster shown whole.
    expect(summary.closest('.carte')).not.toBeNull();
    const poster = film!.querySelector<HTMLElement>('.carte .cinema-affiche');
    expect(poster?.style.backgroundImage).toContain('poster.jpg');
    expect(shows(m, '.cinema-ambient')).toBe(false);
  });

  it('the kitchen and the office show the night screen', async () => {
    for (const piece of [ECRANS.cuisine, ECRANS.bureau]) {
      const m = await cinema(piece, true);
      await m.diffuser(AMBIENT, FRAME);
      expect(shows(m, '.nuit')).toBe(true);
      expect(shows(m, '.cinema-film')).toBe(false);
    }
  });

  it('play again: back to the colour field', async () => {
    const m = await cinema(SALON, true);
    await m.diffuser(AMBIENT, FRAME);
    await m.pousser(CINEMA.pause, 'off');
    expect(shows(m, '.cinema-ambient')).toBe(true);
  });
});

describe('cinema off → normal', () => {
  it('the usual screen comes back on every tablet', async () => {
    for (const piece of [SALON, ECRANS.cuisine]) {
      const m = await cinema(piece, false);
      await m.diffuser(AMBIENT, FRAME);
      await m.pousser(CINEMA.mode, 'off');
      expect(shows(m, '.cinema-ambient')).toBe(false);
      expect(shows(m, '.corps')).toBe(true);
    }
  });

  it('a late frame after the end paints nothing', async () => {
    const m = await cinema(ECRANS.cuisine, false);
    await m.pousser(CINEMA.mode, 'off');
    await m.diffuser(AMBIENT, FRAME);
    expect(shows(m, '.cinema-ambient')).toBe(false);
    expect(shows(m, '.corps')).toBe(true);
  });
});
