// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SourceResolue } from '../src/media';
import type { ScreenState } from '../src/boot/state';

const tonesFor = vi.hoisted(() => vi.fn());
vi.mock('../src/rendu/poster-sampler', async (original) => ({
  ...(await original<typeof import('../src/rendu/poster-sampler')>()),
  tonesFor,
}));

const { imageToPaint, measureCard, afterCardPaint, afterPlainCardPaint, NEUTRAL } = await import('../src/boot/card-tones');

const SOURCE = { nom: 'Musique', titre: 'Nude', affiche: '/api/vignette?url=a' } as SourceResolue;
const SPEC = { w: 311, h: 260, boxes: [{ x: 16, y: 12, w: 80, h: 15 }] };
const READY = { status: 'ready', tones: {} };

/** jsdom lays nothing out: give each element the offsets a browser would compute. */
function lay(el: HTMLElement, o: { l?: number; t?: number; w: number; h: number; parent: Element | null }) {
  Object.defineProperty(el, 'offsetLeft', { configurable: true, value: o.l ?? 0 });
  Object.defineProperty(el, 'offsetTop', { configurable: true, value: o.t ?? 0 });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: o.w });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: o.h });
  Object.defineProperty(el, 'offsetParent', { configurable: true, value: o.parent });
}

/** `.carte` 311 × 260 holding one tone box at (16, 12), 80 × 15. */
function card(boxParent?: 'card' | 'elsewhere'): HTMLElement {
  const c = document.createElement('div');
  c.className = 'carte media';
  const box = document.createElement('div');
  box.setAttribute('data-tone-box', '');
  c.appendChild(box);
  lay(c, { w: 311, h: 260, parent: document.body });
  lay(box, { l: 16, t: 12, w: 80, h: 15, parent: boxParent === 'elsewhere' ? null : c });
  return c;
}

function screen(c: HTMLElement | null) {
  const racine = document.createElement('div');
  if (c) racine.appendChild(c);
  const minuteurFn = vi.fn();
  const s = { racine, measuredCard: null, d: { minuteurFn }, dessiner: () => {} } as unknown as ScreenState;
  return { s, minuteurFn };
}

beforeEach(() => { tonesFor.mockReset(); });
afterEach(() => { document.body.innerHTML = ''; });

const KEY = 'media:music';
const OLD = '/api/vignette?url=old';
const NEW = '/api/vignette?url=new';
/** What a card draws without an image: here the YouTube tint. */
const PLAIN = { background: { kind: 'tint', color: '#7a1c14', tones: {} } } as Parameters<typeof imageToPaint>[3];
/** `tonesFor` answering per URL, as the cache would. */
const byUrl = (m: Record<string, unknown>) => tonesFor.mockImplementation((url: string) => m[url] ?? { status: 'pending' });

describe('imageToPaint', () => {
  it('pending, without asking, until this very card was measured', () => {
    expect(imageToPaint(KEY, NEW, null, PLAIN)).toEqual({ background: { kind: 'image', url: NEW }, tones: { status: 'pending' } });
    // Another card's measurement never lends its image: the vacuum card never shows a poster.
    expect(imageToPaint('aspirateur:r', NEW, { key: KEY, url: OLD, spec: SPEC }, PLAIN).tones!.status).toBe('pending');
    expect(tonesFor).not.toHaveBeenCalled();
  });

  it('asks the sampler with the measured card for the same image', () => {
    tonesFor.mockReturnValue(READY);
    expect(imageToPaint(KEY, NEW, { key: KEY, url: NEW, spec: SPEC }, PLAIN))
      .toEqual({ background: { kind: 'image', url: NEW }, tones: READY });
    expect(tonesFor).toHaveBeenCalledWith(NEW, SPEC);
  });

  // A camera token rotates every 5 minutes, a track changes its poster: the card keeps the image it
  // shows, with its tones, while the new one is read — never a theme frame in between.
  it('a new image still being read keeps the old image and its tones', () => {
    const old = { status: 'ready', tones: { text: '#old' } };
    byUrl({ [OLD]: old });
    expect(imageToPaint(KEY, NEW, { key: KEY, url: OLD, spec: SPEC }, PLAIN))
      .toEqual({ background: { kind: 'image', url: OLD }, tones: old });
    // The new reading was started by this very paint, with the card's boxes.
    expect(tonesFor).toHaveBeenCalledWith(NEW, SPEC);
  });

  it('swaps once the new reading is ready, and that paint asks no second one', () => {
    const fresh = { status: 'ready', tones: { text: '#new' } };
    byUrl({ [OLD]: READY, [NEW]: fresh });
    const painted = imageToPaint(KEY, NEW, { key: KEY, url: OLD, spec: SPEC }, PLAIN);
    expect(painted).toEqual({ background: { kind: 'image', url: NEW }, tones: fresh });
    const { s, minuteurFn } = screen(card());
    s.measuredCard = { key: KEY, url: OLD, spec: SPEC };
    afterCardPaint(s, KEY, NEW, painted.tones);
    expect(s.measuredCard).toEqual({ key: KEY, url: NEW, spec: SPEC });
    expect(minuteurFn).not.toHaveBeenCalled();
  });

  // Formerly the theme card for one paint, then `plain` on the next: `afterCardPaint` recorded the
  // unreadable image as the card's own and asked a repaint. Now `plain` at once, and it stays.
  it('a new image that cannot be read replacing an earlier one: plain, at once and after', () => {
    for (const status of ['failed', 'unreadable']) {
      byUrl({ [OLD]: READY, [NEW]: { status } });
      const { s } = screen(card());
      s.measuredCard = { key: KEY, url: OLD, spec: SPEC };
      expect(imageToPaint(KEY, NEW, s.measuredCard, PLAIN)).toBe(PLAIN);
      afterPlainCardPaint(s, KEY);
      expect(imageToPaint(KEY, NEW, s.measuredCard, PLAIN)).toBe(PLAIN);
    }
  });

  // The YouTube thumbnail found for a card on its app tint: the card stays on the tint while the
  // thumbnail is read, then swaps once — never tint, theme card, thumbnail.
  it('a card measured without an image keeps its plain background while the image is read', () => {
    byUrl({});
    expect(imageToPaint(KEY, NEW, { key: KEY, url: null, spec: SPEC }, PLAIN)).toBe(PLAIN);
    expect(tonesFor).toHaveBeenCalledWith(NEW, SPEC);
    const fresh = { status: 'ready', tones: { text: '#new' } };
    byUrl({ [NEW]: fresh });
    expect(imageToPaint(KEY, NEW, { key: KEY, url: null, spec: SPEC }, PLAIN))
      .toEqual({ background: { kind: 'image', url: NEW }, tones: fresh });
  });

  // Final review, finding 4: a thumbnail the server answered but that fails to load (502) turned
  // the card on its tint into the theme card. With no image of its own to keep, an image that
  // cannot be read leaves the card on what it draws without one.
  it('an image that cannot be read, on a card shown without an image, keeps the plain background', () => {
    for (const status of ['failed', 'unreadable']) {
      byUrl({ [NEW]: { status } });
      expect(imageToPaint(KEY, NEW, { key: KEY, url: null, spec: SPEC }, PLAIN)).toBe(PLAIN);
    }
  });

  it('an image that cannot be read on its first appearance falls back on the plain background', () => {
    // First paint: pending (not measured yet), so the card was measured WITH that image.
    for (const status of ['failed', 'unreadable']) {
      byUrl({ [NEW]: { status } });
      expect(imageToPaint(KEY, NEW, { key: KEY, url: NEW, spec: SPEC }, PLAIN)).toBe(PLAIN);
    }
  });

  it('the meal, vacuum and printer cards keep their neutral background for an unreadable image', () => {
    byUrl({ [NEW]: { status: 'unreadable' } });
    expect(imageToPaint('repas', NEW, { key: 'repas', url: NEW, spec: SPEC }, NEUTRAL)).toBe(NEUTRAL);
    expect(imageToPaint('repas', NEW, { key: 'repas', url: null, spec: SPEC }, NEUTRAL)).toBe(NEUTRAL);
  });

  it('the plain paint is stable: measured plain again, the next paint is plain again', () => {
    byUrl({ [NEW]: { status: 'failed' } });
    const { s } = screen(card());
    s.measuredCard = { key: KEY, url: NEW, spec: SPEC };
    expect(imageToPaint(KEY, NEW, s.measuredCard, PLAIN)).toBe(PLAIN);
    afterPlainCardPaint(s, KEY);
    expect(s.measuredCard).toEqual({ key: KEY, url: null, spec: SPEC });
    expect(imageToPaint(KEY, NEW, s.measuredCard, PLAIN)).toBe(PLAIN);
  });

  it('another card measured without an image lends nothing: pending, as on a first appearance', () => {
    byUrl({});
    expect(imageToPaint(KEY, NEW, { key: 'media:other', url: null, spec: SPEC }, PLAIN))
      .toEqual({ background: { kind: 'image', url: NEW }, tones: { status: 'pending' } });
  });

  it('an old image the cache no longer holds ready: pending on the new one', () => {
    byUrl({});
    expect(imageToPaint(KEY, NEW, { key: KEY, url: OLD, spec: SPEC }, PLAIN))
      .toEqual({ background: { kind: 'image', url: NEW }, tones: { status: 'pending' } });
  });
});

describe('measureCard', () => {
  it('reads the size and the boxes relative to .carte', () => {
    expect(measureCard(card())).toEqual(SPEC);
  });

  it('zero size is not measured', () => {
    const c = card();
    lay(c, { w: 0, h: 0, parent: null });
    expect(measureCard(c)).toBeNull();
  });

  it('throws when a tone box is not laid out inside .carte', () => {
    expect(() => measureCard(card('elsewhere'))).toThrow(/tone box/);
  });
});

describe('afterPlainCardPaint', () => {
  it('keeps the boxes of a card without an image, reads nothing, asks no redraw', () => {
    const { s, minuteurFn } = screen(card());
    afterPlainCardPaint(s, KEY);
    expect(s.measuredCard).toEqual({ key: KEY, url: null, spec: SPEC });
    expect(tonesFor).not.toHaveBeenCalled();
    expect(minuteurFn).not.toHaveBeenCalled();
  });

  it('a zero-size card forgets the measurement', () => {
    const c = card();
    lay(c, { w: 0, h: 0, parent: null });
    const { s } = screen(c);
    s.measuredCard = { key: KEY, url: null, spec: SPEC };
    afterPlainCardPaint(s, KEY);
    expect(s.measuredCard).toBeNull();
  });
});

describe('afterCardPaint', () => {
  it('a zero-size card asks nothing and forgets the measurement', () => {
    const c = card();
    lay(c, { w: 0, h: 0, parent: null });
    const { s } = screen(c);
    s.measuredCard = { key: KEY, url: SOURCE.affiche!, spec: SPEC };
    afterCardPaint(s, KEY, SOURCE.affiche!, { status: 'pending' });
    expect(tonesFor).not.toHaveBeenCalled();
    expect(s.measuredCard).toBeNull();
  });

  it('a new measurement asks for the tones; a miss waits for onTonesReady', () => {
    tonesFor.mockReturnValue({ status: 'pending' });
    const { s, minuteurFn } = screen(card());
    afterCardPaint(s, KEY, SOURCE.affiche!, { status: 'pending' });
    expect(s.measuredCard).toEqual({ key: KEY, url: SOURCE.affiche, spec: SPEC });
    expect(tonesFor).toHaveBeenCalledWith(SOURCE.affiche, SPEC);
    expect(minuteurFn).not.toHaveBeenCalled();
  });

  it('a cache hit schedules exactly one redraw', () => {
    tonesFor.mockReturnValue(READY);
    const { s, minuteurFn } = screen(card());
    afterCardPaint(s, KEY, SOURCE.affiche!, { status: 'pending' });
    expect(minuteurFn).toHaveBeenCalledTimes(1);
    expect(minuteurFn).toHaveBeenCalledWith(s.dessiner, 0);
  });

  it('the same measurement again does nothing: no paint loop', () => {
    tonesFor.mockReturnValue(READY);
    const { s, minuteurFn } = screen(card());
    afterCardPaint(s, KEY, SOURCE.affiche!, { status: 'pending' });
    afterCardPaint(s, KEY, SOURCE.affiche!, { status: 'pending' });
    afterCardPaint(s, KEY, SOURCE.affiche!, { status: 'pending' });
    expect(tonesFor).toHaveBeenCalledTimes(1);
    expect(minuteurFn).toHaveBeenCalledTimes(1);
  });

  it('a new poster on the same layout is measured again', () => {
    tonesFor.mockReturnValue({ status: 'pending' });
    const { s } = screen(card());
    afterCardPaint(s, KEY, SOURCE.affiche!, { status: 'pending' });
    afterCardPaint(s, KEY, '/api/vignette?url=b', { status: 'pending' });
    expect(s.measuredCard!.url).toBe('/api/vignette?url=b');
    expect(tonesFor).toHaveBeenCalledTimes(2);
  });
});
