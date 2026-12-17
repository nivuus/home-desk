/** The media cards (rank 3): `cinema` for a source whose screen is on, `media` for the source the
 *  tablet follows (own, else what plays elsewhere). Both draw the existing media card
 *  (`mediaFrame`); only the key differs. A source that is both is a single `cinema` card. */
import type { Frame } from '../boot/frame';
import { imageToPaint, type Painted } from '../boot/card-tones';
import type { ScreenState } from '../boot/state';
import type { SourceResolue } from '../media';
import { sourceKey } from '../media-choice';
import type { CardFrame } from '../rendu/card-frame';
import { mediaBackground, mediaFrame, posterOf } from '../rendu/media';
import type { Card } from '../stack/types';

export function detect(f: Frame, _s: ScreenState): Card[] {
  const cards: Card[] = [];
  const screenOn = f.sources.find((x) => x.allumee);
  if (screenOn !== undefined) cards.push({ key: `cinema:${sourceKey(screenOn)}`, type: 'cinema', rank: 3 });
  const followed = f.media.source;
  if (followed !== undefined && (screenOn === undefined || sourceKey(followed) !== sourceKey(screenOn))) {
    cards.push({ key: `media:${sourceKey(followed)}`, type: 'media', rank: 3 });
  }
  return cards;
}

/** The source a media card draws: a cinema card one of the screen's own sources, a media card
 *  the followed one. Also what the progress rail anchors on (`boot/home-stack.ts`). */
export function sourceOf(card: Card, f: Frame): SourceResolue {
  const wanted = card.key.slice(card.type.length + 1);
  const candidates: (SourceResolue | undefined)[] = card.type === 'cinema' ? f.sources : [f.media.source];
  const src = candidates.find((x) => x !== undefined && sourceKey(x) === wanted);
  if (src === undefined) throw new Error(`media card: no source for ${card.key}`);
  return src;
}

export function frame(card: Card, f: Frame, s: ScreenState): CardFrame {
  // Pausing a source of another room pins it; only the followed card can be that source.
  return sourceFrame(card.key, sourceOf(card, f), f, s, card.type !== 'cinema' && f.media.remote);
}

/** The media card of `src` under `key`, its poster read through the shared image path. Also the
 *  film card of a paused cinema session (`boot/cinema.ts`). */
export function sourceFrame(key: string, src: SourceResolue, f: Frame, s: ScreenState, remote: boolean): CardFrame {
  // A poster goes through the shared image path: a new track keeps the old poster until its own
  // is read; the YouTube thumbnail is a poster like any other (`posterOf`), and a card on its tint
  // keeps the tint until the thumbnail is read. No poster: the tint or theme card.
  const poster = posterOf(src);
  const plain: Painted = { background: mediaBackground(undefined, src.app) };
  const image = poster === undefined ? plain : imageToPaint(key, poster, s.measuredCard, plain);
  return { ...mediaFrame(src, f.maintenantMs, image.tones ?? { status: 'pending' }, remote), ...image, key };
}
