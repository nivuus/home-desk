// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'lit';
import { rendreCarteMedia, brancherMedia, mediaFrame, mediaBackground } from '../src/rendu/media';
import { tintFor, tintTones } from '../src/app-tints';
import { writeProgress, formatMediaTime, GLISSE_ATTR } from '../src/rendu/media-progress';
import { OWN_GESTURE_ATTR } from '../src/stack/slide-bar';
import { urlSure } from '../src/rendu/card-frame';
import { sourceKey } from '../src/media-choice';
import type { SourceResolue } from '../src/media';
import type { ToneState } from '../src/rendu/poster-sampler';
import type { CardTones } from '../src/tones';
import { PENDING_MS } from '../src/rendu/media-volume';
import { POSTER_BLEED_PX, POSTER_BLUR_PX, posterFilter } from '../src/poster-filter';

const BASE: SourceResolue = {
  nom: 'Télévision', piece: 'Chambre', joue: true, active: true, allumee: true,
  titre: 'Les trois Mousquetaires', sousTitre: 'Ash vs Evil Dead',
  affiche: '/api/vignette?url=abc',
  // Without `majLe`, no catch-up: the card sits exactly on the raw position.
  progression: { position: 300, duree: 1200, avance: true, entite: 'media_player.plex', peutChercher: false },
  transport: { entite: 'media_player.tv', peutPause: true, peutLecture: true, peutPrecedent: true,
               peutSuivant: true, enLecture: true },
  volume: { entite: 'media_player.philips', niveau: 0.4, parPas: false },
};

const TONES: CardTones = {
  text: '#101010', dim: 1, primary: '#303030', onPrimary: '#fafafa', secondary: '#e0e0e0',
  onSecondary: '#101010', worstContrast: 7,
};
const READY: ToneState = { status: 'ready', tones: TONES };
const PENDING: ToneState = { status: 'pending' };

let hote: HTMLElement;
beforeEach(() => { hote = document.createElement('div'); document.body.appendChild(hote); });

function rendre(s: SourceResolue, tones: ToneState = READY, remote = false, maintenantMs = 0) {
  render(rendreCarteMedia(s, maintenantMs, tones, remote), hote);
  return hote.querySelector<HTMLElement>('.media')!;
}

describe('media card — layout', () => {
  const label = (s: SourceResolue) => rendre(s).querySelector('.etiquette')!.textContent;

  it('label names the room and the app that plays', () => {
    expect(label({ ...BASE, appli: 'YouTube' })).toBe('Chambre · YouTube');
  });

  it('label falls back on the source name without an app', () => {
    expect(label(BASE)).toBe('Chambre · Télévision');
  });

  it('label is the app (or the source) alone without a room', () => {
    expect(label({ ...BASE, piece: undefined, appli: 'YouTube' })).toBe('YouTube');
    expect(label({ ...BASE, piece: undefined })).toBe('Télévision');
  });

  it('label text passes through untouched, whatever its script', () => {
    expect(label({ ...BASE, piece: '夜のリビング', appli: 'YouTube' })).toBe('夜のリビング · YouTube');
  });

  it('keeps the two-line clamp on the title', () => {
    expect(rendre(BASE).querySelector('.titre')!.classList.contains('deux-lignes')).toBe(true);
  });

  it('renders in the shared frame: progress and volume in the middle, transport in the slots', () => {
    // 2026-10-24 (card stack): the volume row moved ABOVE the transport, which became the frame's
    // three button slots — the same anatomy as every other card.
    const c = rendre(BASE);
    expect(c.classList.contains('carte')).toBe(true);
    expect(Array.from(c.querySelectorAll('.milieu > *')).map((e) => e.className))
      .toEqual(['media-progression', 'media-volume']);
    expect(c.dataset.card).toBe(`media:${sourceKey(BASE)}`);
  });

  it('keeps the zone and the motion key of the block', () => {
    const c = rendre(BASE);
    expect(c.dataset.zone).toBe('blocCentral');
    expect(c.dataset.mvt).toBe('bloc:media');
    // The title, then the drawn poster (`motionState`, `rendu/card-frame.ts`).
    expect(c.dataset.mvtEtat).toMatch(/^Les trois Mousquetaires\|[0-9a-z]+$/);
  });

  it('no progress row without progression', () => {
    const c = rendre({ ...BASE, progression: undefined });
    expect(c.querySelector('.media-progression')).toBeNull();
    expect(c.querySelector('.media-ecoule')).toBeNull();
  });

  // The frame always has its three slots: "no transport row" is now three EMPTY slots.
  const transport = (c: HTMLElement) => c.querySelectorAll('.actions > .bouton');

  it('no transport button without transport', () => {
    const c = rendre({ ...BASE, transport: undefined });
    expect(transport(c)).toHaveLength(0);
    expect(c.querySelectorAll('.actions > .vide')).toHaveLength(3);
  });

  it('no transport button when the player can do nothing of what the row offers', () => {
    const c = rendre({ ...BASE, transport: { ...BASE.transport!, enLecture: false,
      peutLecture: false, peutPrecedent: false, peutSuivant: false } });
    expect(transport(c)).toHaveLength(0);
  });

  it('shows the three transport buttons, play/pause as the primary disc', () => {
    const boutons = Array.from(transport(rendre(BASE)));
    expect(boutons.map((b) => b.getAttribute('data-mvt')))
      .toEqual(['detail:tr-precedent', 'detail:tr-middle', 'detail:tr-suivant']);
    expect(boutons.map((b) => b.classList.contains('primaire'))).toEqual([false, true, false]);
  });

  it('play/pause is the only disc: previous and next are ghost icons on the poster', () => {
    const c = rendre(BASE);
    expect(Array.from(c.querySelectorAll('.disque')).map((d) => d.getAttribute('data-mvt')))
      .toEqual(['detail:tr-middle']);
    expect(c.querySelector('.disque')!.classList.contains('primaire')).toBe(true);
    const ghosts = Array.from(c.querySelectorAll('.actions > .fantome'));
    expect(ghosts.map((g) => g.getAttribute('data-mvt'))).toEqual(['detail:tr-precedent', 'detail:tr-suivant']);
    // The icon sits on the poster: it is a tone box, so the tones are computed for it too.
    for (const g of ghosts) expect(g.querySelector('[data-tone-box] svg')).not.toBeNull();
  });

  it('the stylesheet draws the ghost buttons without any background', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/media.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const regle = /\.carte\.media \.fantome\s*\{([^}]*)\}/.exec(css);
    expect(regle).not.toBeNull();
    expect(regle![1]).toMatch(/background:\s*none/);
  });

  it('no dead button: no play when the player cannot play', () => {
    const c = rendre({ ...BASE, transport: { ...BASE.transport!, enLecture: false, peutLecture: false } });
    expect(transport(c).length).toBe(2);
    // The play slot stays empty, in its place: previous and next keep their edge.
    expect(c.querySelector('.actions > :nth-child(2)')!.classList.contains('vide')).toBe(true);
  });

  it('no volume row without volume', () => {
    expect(rendre({ ...BASE, volume: undefined }).querySelector('.media-volume')).toBeNull();
  });

  it('no volume row for a settable player that publishes no level', () => {
    // Stepping from an unknown level would invent one.
    const c = rendre({ ...BASE, volume: { entite: 'media_player.philips', parPas: false } });
    expect(c.querySelector('.media-volume')).toBeNull();
  });

  it('step-only volume shows no level: a bare track', () => {
    const c = rendre({ ...BASE, volume: { entite: 'media_player.tv', parPas: true } });
    expect(c.querySelector('.media-vol-piste')).not.toBeNull();
    expect(c.querySelector('.media-niveau-texte, .media-vol-plein, .media-vol-pouce')).toBeNull();
  });

  it('a known level fills the bar and is written beside it', () => {
    const c = rendre(BASE);
    expect(c.querySelector('.media-niveau-texte')!.textContent).toBe('40\u00a0%');
    expect(c.querySelector('.media-vol-piste .media-vol-pouce')).not.toBeNull();
    expect(c.querySelector<HTMLElement>('.media-volume')!.style.getPropertyValue('--niveau')).toBe('0.4');
  });

  it('every text carries a tone box', () => {
    const boites = Array.from(rendre(BASE).querySelectorAll('[data-tone-box]'))
      .map((e) => e.className.split(' ')[0]);
    expect(boites).toEqual(['etiquette', 'titre', 'sous-titre', 'media-ecoule', 'media-reste', 'media-vol-icone', 'media-niveau-texte',
      'fantome-icone', 'fantome-icone']);
  });

  it('no text box has a plate any more (refused on 2026-10-28)', () => {
    for (const tones of [READY, PENDING]) {
      expect(rendre(BASE, tones).querySelector('.plaque')).toBeNull();
    }
  });
});

describe('media card — any script', () => {
  it('label, title and subtitle take their direction from their own text', () => {
    // An Arabic or Hebrew title must read right to left, a Latin one left to right, whatever the
    // page's language: `dir="auto"` on each text, never a direction set in code.
    const card = rendre({ ...BASE, titre: 'أغنية', sousTitre: 'فيروز', piece: 'غرفة' });
    for (const sel of ['.etiquette', '.titre', '.sous-titre']) {
      expect(card.querySelector(sel)?.getAttribute('dir'), sel).toBe('auto');
    }
  });
});

describe('media card — poster tones', () => {
  it('poster layer only when tones are ready', () => {
    expect(rendre(BASE, READY).querySelector('.carte-image')).not.toBeNull();
    expect(rendre(BASE, PENDING).querySelector('.carte-image')).toBeNull();
    expect(rendre(BASE, { status: 'unreadable' }).querySelector('.carte-image')).toBeNull();
    expect(rendre(BASE, { status: 'failed' }).querySelector('.carte-image')).toBeNull();
    expect(rendre({ ...BASE, affiche: undefined }, READY).querySelector('.carte-image')).toBeNull();
  });

  it('the poster is a background layer, never an <img>', () => {
    const c = rendre(BASE);
    expect((c.querySelector('.carte-image') as HTMLElement).style.backgroundImage)
      .toContain('/api/vignette?url=abc');
    expect(c.querySelector('img')).toBeNull();
  });

  it('the tones drive the colours; none are set without them', () => {
    const c = rendre(BASE, READY);
    expect(c.style.getPropertyValue('--mc-text')).toBe('#101010');
    expect(c.style.getPropertyValue('--mc-primary')).toBe('#303030');
    expect(c.style.getPropertyValue('--mc-on-secondary')).toBe('#101010');
    const sans = rendre(BASE, PENDING);
    expect(sans.style.getPropertyValue('--mc-text')).toBe('');
    expect(sans.style.getPropertyValue('--mc-primary')).toBe('');
  });

  it('the poster layer takes the shared blur and bleed, and the dimming only when asked', () => {
    // Read from the attribute: jsdom's CSSOM drops `inset` and `filter` values it does not know.
    const layer = (tones: ToneState) => rendre(BASE, tones).querySelector('.carte-image')!.getAttribute('style')!;
    expect(layer(READY)).toContain(`inset:-${POSTER_BLEED_PX}px`);
    expect(layer(READY)).toContain(`filter:${posterFilter(1)}`);
    expect(layer(READY)).not.toContain('brightness');
    expect(layer({ status: 'ready', tones: { ...TONES, dim: 0.82 } })).toContain(`filter:${posterFilter(0.82)}`);
    expect(posterFilter(0.82)).toMatch(/^blur\(\d+px\) brightness\(0\.82\)$/);
  });

  it('a tone box is fitted to its text and has no background of its own', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/cards.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const regle = /\.carte \[data-tone-box\]\s*\{([^}]*)\}/.exec(css);
    expect(regle, '.carte [data-tone-box] rule').not.toBeNull();
    expect(regle![1]).toMatch(/width:\s*fit-content/);
    expect(css).not.toMatch(/--mc-plate|\.plaque/);
  });

  it('no gradient, no opacity on the poster, no veil', () => {
    const sheet = (f: string) => readFileSync(join(process.cwd(), `src/styles/${f}`), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(sheet('media.css')).not.toMatch(/gradient\(/);
    expect(sheet('cards.css')).not.toMatch(/gradient\(/);
    const affiche = /\.carte-image\s*\{([^}]*)\}/.exec(sheet('cards.css'))![1];
    expect(affiche).not.toMatch(/opacity/);
  });

  it('every .media rule left base.css', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/base.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/\.media[\s.:,{-]/);
  });
});

describe('media card — progress', () => {
  /** `--progression` lives on the progress row, which the bar reads. */
  const rail = (c: HTMLElement) => c.querySelector<HTMLElement>('.media-progression')!;

  it('remaining time is written with a minus sign', () => {
    const c = rendre(BASE);
    expect(c.querySelector('.media-ecoule')!.textContent).toBe('5:00');
    expect(c.querySelector('.media-reste')!.textContent).toBe('−15:00');
  });

  it('formats m:ss, and h:mm:ss beyond an hour', () => {
    expect(formatMediaTime(0)).toBe('0:00');
    expect(formatMediaTime(71.9)).toBe('1:11');
    expect(formatMediaTime(3599)).toBe('59:59');
    expect(formatMediaTime(3600)).toBe('1:00:00');
    expect(formatMediaTime(3725)).toBe('1:02:05');
  });

  it('the first paint already catches up with the time since HA read the position', () => {
    const c = rendre({ ...BASE, progression: { ...BASE.progression!, position: 300, duree: 1200, majLe: 1_000_000, avance: true } },
      READY, false, 1_000_000 + 300_000);
    expect(rail(c).style.getPropertyValue('--progression')).toBe('0.5');
    expect(c.querySelector('.media-ecoule')!.textContent).toBe('10:00');
  });

  it('elapsed and remaining follow the progress tick', () => {
    const c = rendre(BASE);
    const ancre = { secondes: 300, duree: 1200, avance: true, ancreMs: 10_000 };
    writeProgress(c, ancre, 10_000 + 61_000, true);
    expect(rail(c).style.getPropertyValue('--progression')).toBe(String(361 / 1200));
    expect(c.querySelector('.media-ecoule')!.textContent).toBe('6:01');
    expect(c.querySelector('.media-reste')!.textContent).toBe('−13:59');
    // lit still owns the text node: the next render (new position from HA) rewrites it.
    render(rendreCarteMedia({ ...BASE, progression: { ...BASE.progression!, position: 400, duree: 1200, avance: true } },
      0, READY), hote);
    expect(c.querySelector('.media-ecoule')!.textContent).toBe('6:40');
  });

  it('the tick can write the times without moving the rail', () => {
    const c = rendre(BASE);
    writeProgress(c, { secondes: 300, duree: 1200, avance: true, ancreMs: 0 }, 61_000, false);
    expect(rail(c).style.getPropertyValue('--progression')).toBe('0.25');
    expect(c.querySelector('.media-ecoule')!.textContent).toBe('6:01');
  });
});

/** Card buttons act on release (`cardPress`, `stack/swipe.ts`). */
const tap = (b: Element) => { b.dispatchEvent(new Event('pointerdown')); b.dispatchEvent(new Event('pointerup')); };
/** A finger on a bar (`slideBar`, `stack/slide-bar.ts`): only its horizontal travel counts. */
const slide = (type: string, x: number) => new PointerEvent(type, { clientX: x, clientY: 50, pointerId: 1, bubbles: true });

describe('media card — actions', () => {
  it('pause on a remote source pins it', () => {
    const act = vi.fn();
    const pin = vi.fn();
    brancherMedia(act, pin);
    const c = rendre(BASE, READY, true);
    tap(c.querySelector('[data-mvt="detail:tr-middle"][data-mvt-etat="pause"]')!);
    expect(pin).toHaveBeenCalledWith(sourceKey(BASE));
    expect(act).toHaveBeenCalledWith('media_player', 'media_pause', 'media_player.tv');
  });

  it('pause on an own source pins nothing', () => {
    const pin = vi.fn();
    brancherMedia(vi.fn(), pin);
    const c = rendre(BASE, READY, false);
    tap(c.querySelector('[data-mvt="detail:tr-middle"][data-mvt-etat="pause"]')!);
    expect(pin).not.toHaveBeenCalled();
  });

  it('sliding the volume bar sets the level and shows it at once', () => {
    vi.useFakeTimers();
    const act = vi.fn();
    brancherMedia(act, vi.fn(), () => rendre(BASE));
    const c = rendre(BASE);
    const piste = c.querySelector<HTMLElement>('.media-vol-piste')!;
    piste.getBoundingClientRect = () => ({ width: 400 } as DOMRect);
    piste.dispatchEvent(slide('pointerdown', 100));
    piste.dispatchEvent(slide('pointermove', 120));   // 1/20 of the width: one 5 % step
    expect(act).toHaveBeenCalledWith('media_player', 'volume_set', 'media_player.philips',
      { volume_level: 0.45 });
    expect(c.querySelector('.media-niveau-texte')!.textContent).toBe('45\u00a0%');
    expect(c.querySelector<HTMLElement>('.media-volume')!.style.getPropertyValue('--niveau')).toBe('0.45');
    piste.dispatchEvent(slide('pointerup', 120));
    expect(act).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PENDING_MS);   // let the optimistic level expire for the other tests
    vi.useRealTimers();
  });

  it('step-only volume: sliding the bar calls volume_up / volume_down', () => {
    const act = vi.fn();
    brancherMedia(act, vi.fn());
    const c = rendre({ ...BASE, volume: { entite: 'media_player.tv', parPas: true } });
    const piste = c.querySelector<HTMLElement>('.media-vol-piste')!;
    piste.getBoundingClientRect = () => ({ width: 400 } as DOMRect);
    piste.dispatchEvent(slide('pointerdown', 100));
    piste.dispatchEvent(slide('pointermove', 80));
    piste.dispatchEvent(slide('pointerup', 80));
    expect(act.mock.calls).toEqual([['media_player', 'volume_down', 'media_player.tv']]);
  });
});

/** A seekable track of 245 s, paused at 61 s: no clock moves the start under the test. */
const SEEKABLE: SourceResolue = { ...BASE, progression: {
  position: 61, duree: 245, avance: false, entite: 'media_player.plex', peutChercher: true } };

describe('media card — seeking', () => {
  const piste = (c: HTMLElement) => c.querySelector<HTMLElement>('.media-seek-piste');
  const times = (c: HTMLElement) =>
    [c.querySelector('.media-ecoule')!.textContent, c.querySelector('.media-reste')!.textContent];

  it('a seekable progress row owns its gesture and draws a thumb', () => {
    const c = rendre(SEEKABLE);
    expect(c.querySelector('.media-progression')!.hasAttribute(OWN_GESTURE_ATTR)).toBe(true);
    expect(piste(c)!.querySelector('.media-seek-pouce')).not.toBeNull();
  });

  it('without peutChercher: no thumb, no own gesture', () => {
    const c = rendre(BASE);
    expect(c.querySelector('.media-progression')!.hasAttribute(OWN_GESTURE_ATTR)).toBe(false);
    expect(piste(c)).toBeNull();
    expect(c.querySelector('.media-seek-pouce')).toBeNull();
  });

  it('sliding half the width shows the target while dragging and seeks once on release', () => {
    vi.useFakeTimers();
    const act = vi.fn();
    brancherMedia(act, vi.fn(), () => rendre(SEEKABLE));
    const c = rendre(SEEKABLE);
    piste(c)!.getBoundingClientRect = () => ({ width: 400 } as DOMRect);
    piste(c)!.dispatchEvent(slide('pointerdown', 100));
    piste(c)!.dispatchEvent(slide('pointermove', 300));   // +1/2 of 245 s from 61 s
    vi.advanceTimersByTime(16);                           // the drag repaints on the next frame
    // 183 s, not the brief's `3:23`: 61 + 122.5 snaps to whole seconds.
    expect(times(c)).toEqual(['3:03', '−1:02']);
    expect(c.querySelector('.media-progression')!.hasAttribute(GLISSE_ATTR)).toBe(true);
    expect(act).not.toHaveBeenCalled();
    piste(c)!.dispatchEvent(slide('pointerup', 300));
    expect(act.mock.calls).toEqual([['media_player', 'media_seek', 'media_player.plex', { seek_position: 183 }]]);
    vi.advanceTimersByTime(PENDING_MS);   // let the pending target expire for the other tests
    vi.useRealTimers();
  });

  it('a tap or a vertical drift seeks nothing', () => {
    const act = vi.fn();
    brancherMedia(act, vi.fn(), () => rendre(SEEKABLE));
    const c = rendre(SEEKABLE);
    piste(c)!.getBoundingClientRect = () => ({ width: 400 } as DOMRect);
    tap(piste(c)!);
    piste(c)!.dispatchEvent(slide('pointerdown', 100));
    piste(c)!.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 140, pointerId: 1 }));
    piste(c)!.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 140, pointerId: 1 }));
    expect(act).not.toHaveBeenCalled();
    expect(times(c)).toEqual(['1:01', '−3:04']);
  });

  it('the per-second tick does not overwrite the target while dragging', () => {
    vi.useFakeTimers();
    brancherMedia(vi.fn(), vi.fn(), () => rendre(SEEKABLE));
    const c = rendre(SEEKABLE);
    piste(c)!.getBoundingClientRect = () => ({ width: 400 } as DOMRect);
    piste(c)!.dispatchEvent(slide('pointerdown', 100));
    piste(c)!.dispatchEvent(slide('pointermove', 300));
    vi.advanceTimersByTime(16);
    const tick = () => writeProgress(c, { secondes: 61, duree: 245, avance: true, ancreMs: 0 }, 5_000, true);
    tick();
    expect(times(c)).toEqual(['3:03', '−1:02']);
    expect(c.querySelector<HTMLElement>('.media-progression')!.style.getPropertyValue('--progression'))
      .toBe(String(183 / 245));
    // Released, the target stays until Home Assistant reaches it: the tick still keeps off.
    piste(c)!.dispatchEvent(slide('pointerup', 300));
    tick();
    expect(times(c)).toEqual(['3:03', '−1:02']);
    vi.advanceTimersByTime(PENDING_MS);
    vi.useRealTimers();
  });
});

describe('urlSure (poster hardening)', () => {
  it('neutralises the characters that close url(\'…\')', () => {
    for (const c of ["'", '"', '(', ')']) expect(urlSure(`/a${c}b.png`), c).not.toContain(c);
  });

  it('leaves a normal URL and an already percent-encoded one alone', () => {
    expect(urlSure('/api/media_player_proxy/plex?token=abc&x=1'))
      .toBe('/api/media_player_proxy/plex?token=abc&x=1');
    expect(urlSure('/local/Mon%20affiche.png')).toBe('/local/Mon%20affiche.png');
  });

  it('the rendered attribute cannot leave its CSS declaration', () => {
    // The layer's own declarations (poster, bleed, filter) are those of a harmless URL: a hostile
    // one must not add any.
    const proprietes = (affiche: string) => {
      const couche = rendre({ ...BASE, affiche }).querySelector('.carte-image') as HTMLElement;
      return Array.from({ length: couche.style.length }, (_, i) => couche.style.item(i));
    };
    const couche = rendre({ ...BASE, affiche: "/x.png');opacity:0;--y:('" })
      .querySelector('.carte-image') as HTMLElement;
    expect(couche.style.opacity).toBe('');
    expect(proprietes("/x.png');opacity:0;--y:('"), `declarations: ${couche.getAttribute('style')}`)
      .toEqual(proprietes('/x.png'));
  });
});

describe('media card — background: the poster, else the app\'s tint, else the theme', () => {
  const NONE = { ...BASE, affiche: undefined };
  it('is a function of the poster and the app alone', () => {
    expect(mediaBackground('/p.png', 'YouTube')).toEqual({ kind: 'image', url: '/p.png' });
    expect(mediaBackground(undefined, 'YouTube'))
      .toEqual({ kind: 'tint', color: tintFor('youtube'), tones: tintTones(tintFor('youtube')!) });
    expect(mediaBackground(undefined, 'Kodi')).toEqual({ kind: 'theme' });
    expect(mediaBackground(undefined, undefined)).toEqual({ kind: 'theme' });
  });
  it('a pictureless YouTube card is painted with its tint and tones, no image layer, no filter', () => {
    expect(mediaFrame({ ...NONE, appli: 'YouTube' }, 0, PENDING).background.kind).toBe('tint');
    expect(mediaFrame({ ...NONE, appli: 'Kodi' }, 0, PENDING).background.kind).toBe('theme');
    const c = rendre({ ...NONE, appli: 'YouTube' }, PENDING);
    const t = tintTones(tintFor('youtube')!);
    expect(c.getAttribute('style')).toContain(`background-color:${tintFor('youtube')}`);
    expect(c.style.getPropertyValue('--mc-text')).toBe(t.text);
    expect(c.style.getPropertyValue('--mc-primary')).toBe(t.primary);
    expect(c.querySelector('.carte-image')).toBeNull();
    expect(c.getAttribute('style')).not.toMatch(/filter/);
    expect(c.classList.contains('avec-teinte')).toBe(true);
    expect(rendre({ ...NONE, appli: 'Kodi' }, PENDING).getAttribute('style') ?? '').toBe('');
  });
  it('the motion identity changes with the tint, as it does with a poster', () => {
    const etat = (s: SourceResolue) => rendre(s, PENDING).getAttribute('data-mvt-etat');
    expect(etat({ ...NONE, appli: 'YouTube' })).not.toBe(etat({ ...NONE, appli: 'Kodi' }));
    expect(etat({ ...NONE, appli: 'YouTube' })).not.toBe(etat({ ...NONE, appli: 'Netflix' }));
  });
  it('the poster is blurred 12 px and overhangs by three of them', () => {
    expect(POSTER_BLUR_PX).toBe(12);
    expect(POSTER_BLEED_PX).toBe(36);
  });
});
