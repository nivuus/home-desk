/** The media card on its blurred poster: what the render check measures (spec 2026-10-23,
 *  "Couleurs", amended 2026-10-28: blur and least dimming instead of the plates).
 *
 *  The poster covers the whole card, blurred (`src/poster-filter.ts`); the colours of the text,
 *  the discs and the bars are derived from it (`src/tones.ts`), and it is dimmed only by the
 *  least amount that lifts light text to 5:1 when no tone reaches it otherwise. The rules and the painted-pixel
 *  measurement are shared with the stack check (`card-check.mjs`); this module poses the media
 *  card on the five test posters, and without a poster on the tint of its app
 *  (`src/app-tints.ts`), whose contrast is measured on the painted pixels like a poster's.
 *
 *  `mesurerCarteMedia` runs on any page that shows the card (the live pages of
 *  `verifier-rendu.mjs`, or the in-memory fixtures below); `autoTestCarteMedia` proves the check
 *  can both fail and pass, on the real render functions and stylesheets bundled from `src/`. */
import {
  attendreCarteTeintee as attendreTeinte, bundlePage, jugerCarte, mesurerCarte, resumerCarte,
  servirPage, STYLESHEET_IMPORTS, BLOC_CARTE, HEIGHT, WIDTH,
} from './card-check.mjs';

export { jugerCarte, resumerCarte };
export { TEXT_CONTRAST_MIN, ICON_CONTRAST_MIN } from './card-check.mjs';

/** Waits for the media card's poster and its tones (`card-check.mjs`). */
export const attendreCarteTeintee = (page, limitMs) => attendreTeinte(page, '.media', limitMs);

/** Measures the media card on `page`; null when no card is on screen. The caller waits for the
 *  card to settle first (`attendreCarteTeintee`, and its own animation guard on the live pages). */
export const mesurerCarteMedia = (page, frameBottom = HEIGHT) =>
  mesurerCarte(page, { selector: '.media', frameBottom });

// --- Auto-test: the real card, bundled from `src/`, on the five test posters ---------------

const ORIGIN = 'http://carte-media.test';

/** The real render functions and the real stylesheets (taken from `src/index.ts`, never
 *  re-listed). `__poser` renders the worst-case card (remote source, two-line title, subtitle,
 *  progress, the transport — previous and next as ghost icons, play/pause as the one disc —,
 *  a volume level), measures it, computes its tones with the
 *  app's own sampler (`computeTones` + `browserSampler`, same origin as the page), and renders it
 *  again with them — the sequence `boot/card-tones.ts` runs on the tablet. `withoutDim` drops
 *  the dimming from the computed tones; `css` overrides the stylesheets before the card is drawn;
 *  `top` moves the card down so its bottom sits on the frame when it is `blocCarte` tall: the
 *  counter-proofs. */
async function bundleFixture() {
  const entry = `${STYLESHEET_IMPORTS}
import { render } from 'lit';
import { Etat } from './etat';
import { resoudreSource, CAP } from './media';
import { rendreCarteMedia, mediaFrame } from './rendu/media';
import { renderStack } from './rendu/stack';
import { measureCard } from './boot/card-tones';
import { computeTones, browserSampler } from './rendu/poster-sampler';
import { tintFor } from './app-tints';
import { hideClampedInk } from './rendu/clamp-ink';
const P = 'media_player.verifier_carte';
const DECL = { nom: 'Musique', titre: [P], sousTitre: [P], affiche: [P],
  progression: [P], transport: [P], volume: [P] };
const TEXTS = {
  latin: { piece: 'Chambre',
    title: 'Un titre de chanson assez long pour tenir sur deux lignes entieres de la carte',
    artist: 'Un artiste au nom lui aussi passablement long' },
  // A room name several label lines long once wrapped: the counter-proof below lets the label
  // wrap, and its growth must exceed whatever room the middle zone leaves (the volume bar of
  // 2026-11-30 freed 18 px, which a two-line label no longer used up).
  cjk: { piece: "Chambre d'amis du deuxieme etage, cote jardin, au fond du couloir, "
      + "derriere la buanderie, juste avant l'escalier qui descend a la cave voutee",
    title: '夜に駆ける — 二行に収まらないほど長い曲名をここに書いて、カードの高さを確かめる',
    artist: '坂本龍一と東京フィルハーモニー交響楽団' },
  // Nothing but capitals with marks above, stacked ones included: whatever the line breaks, the
  // first hidden line starts with ink that rises above its line box.
  marks: { piece: 'Salon',
    title: 'ỖẪẰ ÉÊÈ '.repeat(12),
    artist: 'Doc Seven' },
};
/** \`stack\` cards in all: the media card first, then plain solid ones (\`renderStack\`). */
const OTHERS = (n) => Array.from({ length: n - 1 }, (_, i) => ({ key: 'essai:' + i, label: 'ESSAI',
  title: 'Carte ' + i, middle: '', buttons: [undefined, undefined, undefined],
  background: { kind: 'solid', token: 'neutral' } }));
window.__tint = tintFor;
window.__poser = async (poster, { withoutDim = false, script = 'latin', top = 0, css = '', stack = 1, appName } = {}) => {
  const t = TEXTS[script];
  const etat = new Etat();
  etat.appliquer({ entity_id: P, state: 'playing', attributes: {
    media_title: t.title, media_artist: t.artist,
    // No poster: the card falls back on the app's tint (\`mediaBackground\`), drawn at once.
    ...(poster !== null ? { entity_picture: poster } : {}), ...(appName !== undefined ? { app_name: appName } : {}),
    // At 0:00 the seek thumb sits right over the elapsed time: the worst case for its tone box.
    media_position: 0, media_duration: 245, volume_level: 0.5,
    supported_features: CAP.PAUSE | CAP.SEEK | CAP.PLAY | CAP.PRECEDENT | CAP.SUIVANT | CAP.VOLUME_SET } });
  const s = resoudreSource(etat, { ...DECL, piece: t.piece });
  const override = document.createElement('style');
  override.textContent = css;
  document.head.appendChild(override);
  const app = document.getElementById('app');
  app.style.paddingTop = top + 'px';
  const now = Date.now();
  const draw = (tones) => (stack > 1
    ? renderStack([mediaFrame(s, now, tones, true), ...OTHERS(stack)], 0)
    : rendreCarteMedia(s, now, tones, true));
  render(draw({ status: 'pending' }), app);
  hideClampedInk(app);   // as \`dessiner()\` does after every paint
  if (poster === null) return;
  const spec = measureCard(app.querySelector('.media'));
  const state = await computeTones(s.affiche, spec, browserSampler, location.origin);
  if (state.status !== 'ready') throw new Error('poster tones: ' + state.status);
  const tones = withoutDim ? { status: 'ready', tones: { ...state.tones, dim: 1 } } : state;
  render(draw(tones), app);
  hideClampedInk(app);
};
/** Rewrites the title as its own ground truth: the text from the first hidden line on in a
 *  \`visibility: hidden\` span — same layout, no ink past the clamp. That line is found by
 *  hit-testing it with the clamp lifted for a moment (the clamp only cuts after the lines are
 *  broken, so the breaks are the same), independently of \`clamp-ink.ts\`. Returns the hidden text. */
window.__verite = () => {
  const el = document.querySelector('.media .titre');
  const lh = parseFloat(getComputedStyle(el).lineHeight);
  const own = el.style.cssText;
  el.style.cssText = own + '; display: block; -webkit-line-clamp: none; overflow: visible;';
  const b = el.getBoundingClientRect();
  const caret = document.caretRangeFromPoint(b.left + 1, b.top + 2.5 * lh);
  el.style.cssText = own;
  const node = caret.startContainer;
  if (!el.contains(node)) throw new Error('ground truth: the third line was not hit');
  const at = caret.startOffset;
  const hidden = document.createElement('span');
  hidden.style.visibility = 'hidden';
  hidden.textContent = node.data.slice(at);
  node.data = node.data.slice(0, at);
  node.after(hidden);
  CSS.highlights.clear();
  return hidden.textContent;
};
`;
  return bundlePage(entry, { sourcefile: 'carte.ts',
    appHtml: '<div id="app" class="m3" style="box-sizing:border-box;padding:12px 16px;"></div>' });
}

const pass = (j) => j.ok;
/** What the card looked like before the final review (2026-10-24): `line-height: normal` on the
 *  label, subtitle and times, and a label that wraps. A fallback font grew it past its budget. */
const LINE_HEIGHT_NORMAL = `.media .etiquette, .media .sous-titre, .media-temps { line-height: normal !important; }
  .media .etiquette { white-space: normal !important; }`;
/** A pictureless card is painted on its app's tint: \`seed\` is what it must actually show. */
const tinted = (j, m) => j.ok && m.background === m.seed;
const CASES = [
  ...['claire', 'moyenne', 'sombre', 'pastel'].map((poster) => ({
    poster, options: {}, expected: pass,
    what: `poster "${poster}" with its computed tones: every rule holds`,
  })),
  { poster: 'rayures', options: {}, expected: pass,
    what: 'stripes with their computed tones: the blur alone or with its dimming, every rule holds' },
  { poster: 'moyenne', options: {},
    expected: (j, m) => j.ok && /brightness/.test(m.poster ?? ''),
    what: 'mid-tone poster: no tone reaches 5:1 even blurred, so it is dimmed, and passes' },
  { poster: 'moyenne', options: { withoutDim: true },
    expected: (j) => !j.ok && /text contrast under/.test(j.reason),
    what: 'COUNTER-PROOF: the mid-tone poster with its dimming forced off must be flagged' },
  { poster: 'rayures', options: { css: '.media .carte-image { filter: none !important; }' },
    expected: (j) => !j.ok && /text contrast under/.test(j.reason),
    what: 'COUNTER-PROOF: stripes left sharp under tones computed for the blur must be flagged' },
  { poster: 'claire', options: { css: '.media .titre { background: #f0f0f0; }' },
    expected: (j) => !j.ok && /text on a plate/.test(j.reason),
    what: 'COUNTER-PROOF: a plate put back behind the title must be flagged' },
  { poster: 'claire', options: { css: '.media .media-vol-icone { color: #fff !important; }' },
    // The speaker is the one tone box with no text: the check names it `""`.
    expected: (j) => !j.ok && /text contrast under 5:1 \(""/.test(j.reason),
    what: 'COUNTER-PROOF: a white speaker on the light poster must be flagged (the icon is measured)' },
  { poster: 'moyenne', options: { script: 'cjk', top: HEIGHT - BLOC_CARTE },
    expected: pass,
    what: `CJK title and subtitle, room name too long for the label: within its ${BLOC_CARTE} px budget` },
  { poster: 'moyenne', options: { script: 'cjk', top: HEIGHT - BLOC_CARTE, css: LINE_HEIGHT_NORMAL },
    expected: (j) => !j.ok && /does not fit the card/.test(j.reason),
    what: 'COUNTER-PROOF: the same card with line-height normal and a wrapping label must not fit' },
  ...['claire', 'sombre', 'rayures'].map((poster) => ({
    poster, options: { stack: 3 }, expected: pass,
    what: `stack of 3 on "${poster}": ${BLOC_CARTE} px block, solid dots that overlap nothing` })),
  { poster: 'moyenne', options: { script: 'cjk', top: HEIGHT - BLOC_CARTE, stack: 16 },
    expected: pass,
    what: 'stack of 16 (the widest dots) with a CJK card at the frame bottom: still fits' },
  { poster: 'moyenne', options: { stack: 3, css: '.pile::after { content: ""; display: block; height: 14px; }' },
    expected: (j) => !j.ok && /stack block/.test(j.reason),
    what: 'COUNTER-PROOF: a 14 px row under the card (dots outside it) must be flagged' },
  { poster: 'moyenne', options: { stack: 3, css: '.carte .points { position: absolute; left: 140px; bottom: 30px; }' },
    expected: (j) => !j.ok && /dots overlap/.test(j.reason),
    what: 'COUNTER-PROOF: dots laid over the action buttons must be flagged' },
  { poster: 'moyenne', options: { stack: 3, css: '.carte .points > span { background: var(--mc-secondary) !important; }' },
    expected: (j) => !j.ok && /dots contrast under/.test(j.reason),
    what: 'COUNTER-PROOF: dots the colour of their pill must be flagged' },
  { poster: 'moyenne', options: { css: '.media .bouton { background: rgba(20, 20, 20, .6) !important; }' },
    expected: (j) => !j.ok && /disc not solid/.test(j.reason),
    what: 'COUNTER-PROOF: a translucent disc must be flagged' },
  { poster: 'moyenne', options: { css: '.media .disque { opacity: .55 !important; }' },
    expected: (j) => !j.ok && /disc not solid/.test(j.reason),
    what: 'COUNTER-PROOF: a solid disc made see-through by opacity must be flagged' },
  // Play/pause is the one disc left (2026-11-30): its icon takes the disc's own colour.
  { poster: 'moyenne', options: { css: '.media .disque { color: var(--mc-primary) !important; }' },
    expected: (j) => !j.ok && /icon contrast under/.test(j.reason),
    what: 'COUNTER-PROOF: an icon the colour of its disc must be flagged' },
  { poster: 'moyenne', options: {},
    expected: (j, m) => j.ok && m.boxes.filter((b) => /fantome-icone/.test(b.cls) && b.pixels > 0).length === 2,
    what: 'previous and next, drawn without a disc, are measured on the poster like a text' },
  { poster: 'claire', options: { css: '.media .fantome { color: #fff !important; }' },
    expected: (j, m) => !j.ok && m.boxes.some((b) => /fantome-icone/.test(b.cls) && b.ratio < 5),
    what: 'COUNTER-PROOF: white previous and next icons on the light poster must be flagged' },
  { poster: 'claire', options: { css: '.media .titre { opacity: .2 !important; }' },
    expected: (j, m) => !j.ok && m.boxes.some((b) => /titre/.test(b.cls) && b.ratio < 5),
    what: 'COUNTER-PROOF: a title faded by opacity must be flagged (the text is measured as painted)' },
  ...['YouTube', 'Canal+', 'Plex'].map((app) => ({ poster: null, options: { appName: app }, expected: tinted,
    what: `no poster, app "${app}": painted on its tint, every rule holds` })),
  { poster: null, options: { appName: 'YouTube', css: '.carte.media { background-color: #ddd !important; }' },
    expected: (j) => !j.ok && /text contrast under/.test(j.reason),
    what: 'COUNTER-PROOF: the YouTube card on a light grey instead of its tint must be flagged' },
];

/** Waits for a card drawn without a poster to be painted (two frames). */
async function attendreCarteSansAffiche(page) {
  await page.waitForSelector('.media');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return true;
}

/** The card's painted background and the seed of its app, as \`#rrggbb\`. */
const fondCarte = (page, app) => page.evaluate((a) => {
  const hex = (c) => '#' + (c.match(/\d+/g) ?? []).slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  return { background: hex(getComputedStyle(document.querySelector('.media')).backgroundColor), seed: window.__tint(a) };
}, app);

/** The title's pixels, the card being painted on its tint. */
const titrePixels = async (page) => page.locator('.media .titre').screenshot();

/** The ink of the lines the title clamp hides (`rendu/clamp-ink.ts`): the clamped title must paint
 *  exactly what its ground truth paints (the hidden text made invisible), and the same title without
 *  the fix must not — the proof the comparison sees the marks at all. Returns the failures. */
async function autoTestClampInk(ctx) {
  const cases = [
    { fix: true, what: 'title clamp: no ink of the hidden third line (accented and stacked capitals) shows' },
    { fix: false, what: 'COUNTER-PROOF: the same title without the highlight paints the hidden line\'s marks' },
    // The line breaks move with no paint (the title narrowed from outside \`dessiner()\`): the
    // clamp's ResizeObserver must follow, or stale ranges hide kept text or show hidden marks.
    { fix: true, narrow: true, what: 'title clamp after a width change outside a paint: still no hidden ink, no kept text hidden' },
  ];
  let failures = 0;
  for (const c of cases) {
    const page = await ctx.newPage();
    await page.goto(`${ORIGIN}/`);
    await page.evaluate(() => window.__poser(null, { appName: 'YouTube', script: 'marks' }));
    await attendreCarteSansAffiche(page);
    if (!c.fix) await page.evaluate(() => CSS.highlights.clear());
    if (c.narrow) {
      await page.evaluate(() => { document.querySelector('.media .titre').style.width = '210px'; });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    }
    const painted = await titrePixels(page);
    const hidden = await page.evaluate(() => window.__verite());
    const truth = await titrePixels(page);
    const same = Buffer.compare(painted, truth) === 0;
    const ok = c.fix ? same : !same;
    if (!ok) failures++;
    console.log(`  ${ok ? '✓' : '✗'} ${c.what}`);
    console.log(`      hidden from "${hidden.slice(0, 12)}…": ${same ? 'same pixels as the ground truth' : 'pixels differ from the ground truth'}`);
    await page.close();
  }
  return failures;
}

/** 0 when every case came out as expected, 1 otherwise. */
export async function autoTestCarteMedia(nav) {
  console.log('Media card auto-test on the blurred poster (painted pixels, the real card from `src/`):');
  const ctx = await nav.newContext({ viewport: { width: WIDTH, height: HEIGHT } });
  const pageHtml = await bundleFixture();
  await servirPage(ctx, ORIGIN, pageHtml);
  let failures = 0;
  for (const c of CASES) {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${ORIGIN}/`);
    const poster = c.poster === null ? null : `/affiche-${c.poster}.png`;
    await page.evaluate(([p, o]) => window.__poser(p, o), [poster, c.options]);
    const tinted = poster === null ? await attendreCarteSansAffiche(page) : await attendreCarteTeintee(page);
    const m = tinted ? await mesurerCarteMedia(page) : null;
    if (m && poster === null) Object.assign(m, await fondCarte(page, c.options.appName));
    const j = tinted ? jugerCarte(m) : { ok: false, reason: 'the card never showed its poster' };
    const ok = errors.length === 0 && c.expected(j, m);
    if (!ok) failures++;
    console.log(`  ${ok ? '✓' : '✗'} ${c.what}`);
    console.log(`      ${m ? `${resumerCarte(m)} — ` : ''}${j.ok ? 'accepted' : `flagged: ${j.reason}`}`
      + `${errors.length ? ` — page errors: ${errors.join(' | ')}` : ''}`);
    await page.close();
  }
  failures += await autoTestClampInk(ctx);
  await ctx.close();
  console.log('');
  if (failures) {
    console.error(`${failures} media card case(s) did not come out as expected: the check has a blind spot.`);
    return 1;
  }
  console.log('Media card auto-test passed: the five posters pass on their computed tones, '
    + 'pictureless cards on their app\'s tint pass, the '
    + 'mid-tone one only through its dimming, a CJK card fits its budget, a stack keeps it with solid '
    + 'dots, and a row under the card, overlapping or low-contrast dots, the undimmed mid-tone poster, '
    + 'the unblurred stripes, a pictureless card off its app\'s tint, a plate behind a text, a white speaker or white previous/next icons '
    + 'on a light poster, a title faded by opacity, the line-height-normal card, the hidden title line\'s marks, the translucent '
    + 'disc, the see-through disc and the low-contrast icon are flagged.');
  return 0;
}
