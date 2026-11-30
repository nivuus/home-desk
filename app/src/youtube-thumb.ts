/** The YouTube thumbnail of a media card whose player gives no picture.
 *
 *  The Cast YouTube app publishes a title and a channel but no `entity_picture`. The integration
 *  `custom_components/youtube_miniature` finds the video from those two texts and serves its
 *  thumbnail same-origin (`/api/youtube_miniature/<id>`), so the card reads it like any poster
 *  (`boot/card-tones.ts`).
 *
 *  At most one request in flight per (title, subtitle) pair. The texts are sent as Home
 *  Assistant published them, whatever their script: the integration folds them (NFC, casefold,
 *  whitespace) for its match. Only a DEFINITIVE answer is remembered for the lifetime of the
 *  page: a URL, no picture (`{url: null}`, or an answer that is not the thumbnail path),
 *  `unknown_command` (the integration is not loaded) or `invalid_format` (the server's schema
 *  refuses the pair, e.g. a text past its length bound: asking again would be refused again). A
 *  transient failure — no socket, no answer in time, the server's `lookup_failed`, any other
 *  refusal — forgets the pair, so the next render of the card asks again; there is no timer of
 *  its own, so a failing server is asked at most once per render. A card without a picture stays
 *  on its app tint, the designed look of a pictureless YouTube card, not a fault to report. */
import type { ConnexionLike } from './boot/types';
import { appKey } from './app-tints';
import { RefusHA } from './connexion';

const COMMAND = 'youtube_miniature/search';
/** Refusals that the same pair would get again: remembered as no picture. */
const DEFINITIVE_REFUSALS = new Set(['unknown_command', 'invalid_format']);
const YOUTUBE = 'youtube';

/** A pair's outcome: its URL, `null` for no picture, or `pending` while the request is out. */
type Entry = string | null | 'pending';

type Wiring = {
  cx: Pick<ConnexionLike, 'envoyerCommande'>;
  repaint: () => void;
  pairs: Map<string, Entry>;
};

/** Set once by `wireScreen` (`boot/wiring.ts`). Unwired (tests, render tools), nothing is asked. */
let wiring: Wiring | undefined;

/** Wires the connection the requests go through and the repaint a found thumbnail asks for.
 *  Starts a fresh cache: called once per page, and per test. */
export function brancherMiniature(cx: Pick<ConnexionLike, 'envoyerCommande'>, repaint: () => void): void {
  wiring = { cx, repaint, pairs: new Map() };
}

/** The one URL shape the integration's view serves (`/api/youtube_miniature/<id>`, the id rule
 *  of the server view): a same-origin path and nothing else. Anchored and without a scheme, so
 *  neither another host (`https://…`, `//host/…`) nor a `data:`/`javascript:` URL, a query or a
 *  `..` segment ever reaches the card or the tone sampler. */
const THUMBNAIL_PATH = /^\/api\/youtube_miniature\/[A-Za-z0-9_-]{11}$/;

/** The answer's URL when it is the integration's thumbnail path; anything else is no picture. */
function urlOf(answer: unknown): string | null {
  const url = (answer as { url?: unknown } | null)?.url;
  return typeof url === 'string' && THUMBNAIL_PATH.test(url) ? url : null;
}

/** The thumbnail of the YouTube video `titre` on the channel `sousTitre`, when already known.
 *  Synchronous: an unknown pair starts its one request and gives `undefined`; the answer
 *  repaints the screen when it brings a picture. */
export function miniatureFor(
  appli: string | undefined, titre: string, sousTitre: string,
): string | undefined {
  if (wiring === undefined || appli === undefined || appKey(appli) !== YOUTUBE) return undefined;
  if (titre === '' || sousTitre === '') return undefined;
  // JSON keeps the pair apart whatever characters either text holds.
  const key = JSON.stringify([titre, sousTitre]);
  const known = wiring.pairs.get(key);
  if (known !== undefined) return known === 'pending' || known === null ? undefined : known;
  const w = wiring;
  w.pairs.set(key, 'pending');
  w.cx.envoyerCommande({ type: COMMAND, title: titre, channel: sousTitre }).then(
    (answer) => {
      const url = urlOf(answer);
      w.pairs.set(key, url);
      if (url !== null) w.repaint();
    },
    (error: unknown) => {
      if (error instanceof RefusHA && DEFINITIVE_REFUSALS.has(error.code)) w.pairs.set(key, null);
      else w.pairs.delete(key);   // transient: the next render asks again
    },
  );
  return undefined;
}
