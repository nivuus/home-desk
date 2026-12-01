import { describe, it, expect, vi, beforeEach } from 'vitest';
import { brancherMiniature, miniatureFor } from '../src/youtube-thumb';
import { RefusHA } from '../src/connexion';

type Answer = { resolve: (v: unknown) => void; reject: (e: unknown) => void };

/** A connection whose answers the test settles by hand, in order. */
function connection() {
  const answers: Answer[] = [];
  const envoyerCommande = vi.fn((_payload: Record<string, unknown>) =>
    new Promise<unknown>((resolve, reject) => { answers.push({ resolve, reject }); }));
  return { cx: { envoyerCommande }, envoyerCommande, answers };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

let c: ReturnType<typeof connection>;
let repaint: ReturnType<typeof vi.fn>;
beforeEach(() => {
  c = connection();
  repaint = vi.fn();
  brancherMiniature(c.cx, repaint);
});

describe('miniatureFor — when to ask', () => {
  it('asks once for a YouTube pair, with the title and the channel', () => {
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBeUndefined();
    expect(c.envoyerCommande).toHaveBeenCalledTimes(1);
    expect(c.envoyerCommande).toHaveBeenCalledWith(
      { type: 'youtube_miniature/search', title: 'Song', channel: 'Channel' });
  });
  it('recognises the app by its folded name, whatever its case', () => {
    miniatureFor('YOUTUBE', 'Song', 'Channel');
    expect(c.envoyerCommande).toHaveBeenCalledTimes(1);
  });
  it('never asks for another app, an unnamed app, or YouTube Music', () => {
    miniatureFor('Netflix', 'Song', 'Channel');
    miniatureFor(undefined, 'Song', 'Channel');
    miniatureFor('YouTube Music', 'Song', 'Channel');
    expect(c.envoyerCommande).not.toHaveBeenCalled();
  });
  it('never asks without a title or without a subtitle', () => {
    miniatureFor('YouTube', '', 'Channel');
    miniatureFor('YouTube', 'Song', '');
    expect(c.envoyerCommande).not.toHaveBeenCalled();
  });
  it('one request per pair across renders, even while it is in flight', () => {
    for (let i = 0; i < 5; i++) miniatureFor('YouTube', 'Song', 'Channel');
    expect(c.envoyerCommande).toHaveBeenCalledTimes(1);
    miniatureFor('YouTube', 'Song', 'Other channel');
    expect(c.envoyerCommande).toHaveBeenCalledTimes(2);
  });
  it('pairs never collide through a separator in the text', () => {
    miniatureFor('YouTube', 'a|b', 'c');
    miniatureFor('YouTube', 'a', 'b|c');
    expect(c.envoyerCommande).toHaveBeenCalledTimes(2);
  });
  it('a CJK, RTL or emoji title passes through untouched', () => {
    const title = 'ＭＶ 夜に駆ける 🎵';
    const channel = 'قناة YOASOBI';
    miniatureFor('YouTube', title, channel);
    expect(c.envoyerCommande).toHaveBeenCalledWith(
      { type: 'youtube_miniature/search', title, channel });
  });
});

describe('miniatureFor — answers', () => {
  it('a found picture is served from the cache and repaints once', async () => {
    miniatureFor('YouTube', 'Song', 'Channel');
    c.answers[0].resolve({ url: '/api/youtube_miniature/dQw4w9WgXcQ' });
    await flush();
    expect(repaint).toHaveBeenCalledTimes(1);
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBe('/api/youtube_miniature/dQw4w9WgXcQ');
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBe('/api/youtube_miniature/dQw4w9WgXcQ');
    expect(c.envoyerCommande).toHaveBeenCalledTimes(1);
    expect(repaint).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['no picture', (a: Answer) => a.resolve({ url: null })],
    ['a malformed answer', (a: Answer) => a.resolve({ url: 42 })],
    ['the component not loaded', (a: Answer) => a.reject(new RefusHA('unknown_command', 'Unknown command.'))],
    // A text past the server's bound is refused by its schema: asking again would be refused again.
    ['a pair the server refuses as malformed', (a: Answer) => a.reject(new RefusHA('invalid_format', 'length'))],
  ])('%s: no picture, no repaint, never retried, silently', async (_name, settle) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    miniatureFor('YouTube', 'Song', 'Channel');
    settle(c.answers[0]);
    await flush();
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBeUndefined();
    expect(c.envoyerCommande).toHaveBeenCalledTimes(1);
    expect(repaint).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    error.mockRestore();
    warn.mockRestore();
  });

  it.each([
    ['no socket', () => new Error('websocket indisponible')],
    ['no answer in time', () => new RefusHA('delai_depasse', 'no answer in 15 s')],
    ['another refusal', () => new RefusHA('home_assistant_error', 'boom')],
    // The server's failed lookup (timeout, network, yt-dlp): not a miss, asked again.
    ['a failed lookup', () => new RefusHA('lookup_failed', 'YouTube lookup failed')],
  ])('%s is transient: the next call asks again, and a later success shows the picture', async (_name, error) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    miniatureFor('YouTube', 'Song', 'Channel');
    c.answers[0].reject(error());
    await flush();
    expect(repaint).not.toHaveBeenCalled();
    expect(c.envoyerCommande).toHaveBeenCalledTimes(1);   // no timer-driven retry
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBeUndefined();
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBeUndefined();
    expect(c.envoyerCommande).toHaveBeenCalledTimes(2);   // one in flight at a time
    c.answers[1].resolve({ url: '/api/youtube_miniature/dQw4w9WgXcQ' });
    await flush();
    expect(repaint).toHaveBeenCalledTimes(1);
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBe('/api/youtube_miniature/dQw4w9WgXcQ');
    expect(c.envoyerCommande).toHaveBeenCalledTimes(2);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it.each([
    'https://evil/x',
    '//host/api/youtube_miniature/3_M9rrb_Cl4',
    'javascript:alert(1)',
    'data:image/png;base64,AA',
    '/api/other/x',
    '/api/youtube_miniature/../x',
    '/api/youtube_miniature/3_M9rrb_Cl4?x',
    '/api/youtube_miniature/3_M9rrb_Cl',
    '/api/youtube_miniature/3_M9rrb_Cl4\n',
  ])('an answer outside the thumbnail view (%j) is no picture, never asked again', async (url) => {
    miniatureFor('YouTube', 'Song', 'Channel');
    c.answers[0].resolve({ url });
    await flush();
    expect(repaint).not.toHaveBeenCalled();
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBeUndefined();
    expect(c.envoyerCommande).toHaveBeenCalledTimes(1);
  });
  it('the thumbnail view path itself is a picture', async () => {
    miniatureFor('YouTube', 'Song', 'Channel');
    c.answers[0].resolve({ url: '/api/youtube_miniature/3_M9rrb_Cl4' });
    await flush();
    expect(repaint).toHaveBeenCalledTimes(1);
    expect(miniatureFor('YouTube', 'Song', 'Channel')).toBe('/api/youtube_miniature/3_M9rrb_Cl4');
  });
});
