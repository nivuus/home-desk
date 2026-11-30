// @vitest-environment jsdom
/** The media card with the YouTube thumbnail: a card without `entity_picture` whose app is
 *  YouTube shows the thumbnail the integration finds, through the very path a poster takes. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const tonesFor = vi.hoisted(() => vi.fn((_url: string, _card: unknown) => ({ status: 'pending' as const })));
vi.mock('../src/rendu/poster-sampler', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/rendu/poster-sampler')>()),
  tonesFor,
}));

import { detect, frame } from '../src/cards/media';
import { mediaFrame } from '../src/rendu/media';
import { brancherMiniature } from '../src/youtube-thumb';
import { RefusHA } from '../src/connexion';
import { frameWith, screenWith, source } from './card-aides';

const URL_FOUND = '/api/youtube_miniature/dQw4w9WgXcQ';
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const video = source({ nom: 'Cast', piece: 'Living', appli: 'YouTube', titre: 'Song', sousTitre: 'Channel' });

let answer: (v: unknown) => void;
let fail: (e: unknown) => void;
let envoyerCommande: ReturnType<typeof vi.fn>;
let repaint: ReturnType<typeof vi.fn>;
beforeEach(() => {
  tonesFor.mockClear();
  envoyerCommande = vi.fn(() => new Promise((resolve, reject) => { answer = resolve; fail = reject; }));
  repaint = vi.fn();
  brancherMiniature({ envoyerCommande }, repaint);
});

function paint(src = video, s = screenWith()) {
  const f = frameWith({ media: { source: src, remote: false } });
  return frame(detect(f, s)[0], f, s);
}

describe('media card — YouTube thumbnail', () => {
  it('tinted while the thumbnail is asked for, then the image once found', async () => {
    expect(paint().background.kind).toBe('tint');
    expect(paint().background.kind).toBe('tint');
    expect(envoyerCommande).toHaveBeenCalledTimes(1);
    answer({ url: URL_FOUND });
    await flush();
    expect(repaint).toHaveBeenCalledTimes(1);
    expect(paint().background).toEqual({ kind: 'image', url: URL_FOUND });
  });

  it('the thumbnail takes the tones path of a poster', async () => {
    paint();
    answer({ url: URL_FOUND });
    await flush();
    const spec = { w: 400, h: 264, boxes: [] };
    const s = screenWith({ measuredCard: { key: detect(frameWith({ media: { source: video, remote: false } }), screenWith())[0].key, url: URL_FOUND, spec } });
    paint(video, s);
    expect(tonesFor).toHaveBeenCalledWith(URL_FOUND, spec);
  });

  it('a player picture wins: no request at all', () => {
    expect(paint({ ...video, affiche: '/p.png' }).background).toEqual({ kind: 'image', url: '/p.png' });
    expect(envoyerCommande).not.toHaveBeenCalled();
  });

  it.each([
    ['no picture found', () => answer({ url: null })],
    ['the component not loaded', () => fail(new RefusHA('unknown_command', 'Unknown command.'))],
  ])('%s: stays tinted, never asked again', async (_name, settle) => {
    paint();
    settle();
    await flush();
    expect(paint().background.kind).toBe('tint');
    expect(paint().background.kind).toBe('tint');
    expect(envoyerCommande).toHaveBeenCalledTimes(1);
    expect(repaint).not.toHaveBeenCalled();
  });

  it('a transient failure is asked again on the next render, then shows the image', async () => {
    paint();
    fail(new Error('websocket indisponible'));
    await flush();
    expect(paint().background.kind).toBe('tint');
    expect(envoyerCommande).toHaveBeenCalledTimes(2);
    expect(paint().background.kind).toBe('tint');
    expect(envoyerCommande).toHaveBeenCalledTimes(2);
    answer({ url: URL_FOUND });
    await flush();
    expect(paint().background).toEqual({ kind: 'image', url: URL_FOUND });
  });

  it('the bare media card draws the thumbnail too', async () => {
    mediaFrame(video, 0, { status: 'pending' });
    answer({ url: URL_FOUND });
    await flush();
    expect(mediaFrame(video, 0, { status: 'pending' }).background).toEqual({ kind: 'image', url: URL_FOUND });
  });
});
