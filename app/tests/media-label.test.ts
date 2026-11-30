import { describe, it, expect } from 'vitest';
import { mediaFrame } from '../src/rendu/media';
import type { SourceResolue } from '../src/media';
import type { ToneState } from '../src/rendu/poster-sampler';

const PENDING: ToneState = { status: 'pending' };

/** A YouTube source that publishes no metadata: its title fell back on its app (`media.ts`). */
const UNTITLED: SourceResolue = {
  nom: 'Télévision', piece: 'Chambre', joue: true, active: true, allumee: true,
  appli: 'YouTube', titre: 'YouTube', sousTitre: '',
};

// Final review, finding 3: with no title, the title IS the app, and the label named it a second
// time ("Chambre · YouTube" over "YouTube"). The label then names the source instead.
describe('media card label — the app is named once', () => {
  it('a title that fell back on the app: the label names the source', () => {
    const f = mediaFrame(UNTITLED, 0, PENDING);
    expect(f.title).toBe('YouTube');
    expect(f.label).toBe('Chambre · Télévision');
  });

  it('without a room, the label is the source alone', () => {
    expect(mediaFrame({ ...UNTITLED, piece: undefined }, 0, PENDING).label).toBe('Télévision');
  });

  it('the app still tints the card', () => {
    expect(mediaFrame(UNTITLED, 0, PENDING).background.kind).toBe('tint');
  });

  it('a real title keeps the app in the label', () => {
    expect(mediaFrame({ ...UNTITLED, titre: 'Song' }, 0, PENDING).label).toBe('Chambre · YouTube');
  });

  it('the comparison is exact, in any script: a title that differs keeps the app', () => {
    const s = { ...UNTITLED, appli: 'ユーチューブ', titre: 'ユーチューブ 夜' };
    expect(mediaFrame(s, 0, PENDING).label).toBe('Chambre · ユーチューブ');
    expect(mediaFrame({ ...s, titre: 'ユーチューブ' }, 0, PENDING).label).toBe('Chambre · Télévision');
  });
});
