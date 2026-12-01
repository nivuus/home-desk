/** The card buttons of a stacked card under REAL touches (`verifier-pile.mjs`): touch points sent
 *  through the Chrome DevTools Protocol (`Input.dispatchTouchEvent`), so Chromium itself turns
 *  them into pointer events, with its own pointer ids, `touch-action` and the implicit pointer
 *  capture of touch input — what `stack/swipe.ts` relies on and what jsdom cannot show.
 *
 *  The phantom: the tablets' WebView sends a second `pointerdown`, with its own pointer id,
 *  during a contact (`geste.ts`). A second touch point is exactly that to the page. Each
 *  scenario also checks that the contacts it made really reached the page (`__pointers`), so a
 *  scenario that silently touched nothing cannot pass. */

const STEP_PX = 10;
const SWIPE_PX = 120;
/** Under `SEUIL_PX` (11 px, `geste.ts`): a tap whose finger slid a little. */
const TAP_SLIDE_PX = 4;

/** The centre of `selector`'s `nth` match, in viewport pixels. */
async function centre(page, selector, nth = 0) {
  const box = await page.locator(selector).nth(nth).boundingBox();
  if (box === null) throw new Error(`nothing to touch at ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Touch points 1 and 2 (`id`), driven one event at a time. A `touchEnd` lifts the points it
 *  lists, or every point when it lists none (measured on this Chromium: a point merely left out
 *  of a `touchMove` stays down). */
function touchscreen(cdp) {
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map(({ x, y, id }) => ({ x, y, id })),
  });
  return {
    start: (points) => send('touchStart', points),
    lift: (points) => send('touchEnd', points),
    end: () => send('touchEnd', []),
    /** Slides point `p` by `dx` in `STEP_PX` steps, `others` held still. */
    async slide(p, dx, others = []) {
      const n = Math.ceil(Math.abs(dx) / STEP_PX);
      for (let i = 1; i <= n; i++) {
        p.x += Math.sign(dx) * Math.min(STEP_PX, Math.abs(dx) - (i - 1) * STEP_PX);
        await send('touchMove', [p, ...others]);
      }
    },
  };
}

const PAUSE = '.actions .bouton.primaire';
const NEXT = '.actions .bouton >> nth=2';
/** The media card's volume bar: a contact on it is its own (`OWN_GESTURE_ATTR`), never a swipe. */
const VOLUME = '.media-vol-piste';
/** The elapsed time under the seek bar: it reaches the page only through the seek track's
 *  overhang (`.media-seek-piste`, `styles/media.css`), the part that makes its target 44 px. */
const ELAPSED = '.media-ecoule';
const CAMERA = '.actions .bouton[aria-label="Caméra"]';
/** Past the camera's hold delay (`CAMERA_HOLD`, 300 ms), with room for a slow CI. */
const HOLD_MS = 700;
const acts = (log) => log.filter((l) => !l.startsWith('swipe.') && !l.startsWith('check.'));
const checks = (log) => log.filter((l) => l.startsWith('check.'));
const swipes = (log) => log.filter((l) => l.startsWith('swipe.'));

/** A swipe from `from`, with a phantom pointerdown on `phantom` half-way, lifted before the swipe ends. */
const swipeWithPhantom = (from, phantom) => async (page, t) => {
  const p1 = { ...(await centre(page, from)), id: 1 };
  await t.start([p1]);
  await t.slide(p1, -SWIPE_PX / 2);
  const p2 = { ...(await centre(page, phantom)), id: 2 };
  await t.start([p1, p2]);
  await t.lift([p2]);
  await t.slide(p1, -SWIPE_PX / 2);
  await t.end();
};
const swipeFrom = (from) => async (page, t) => {
  const p1 = { ...(await centre(page, from)), id: 1 };
  await t.start([p1]);
  await t.slide(p1, -SWIPE_PX);
  await t.end();
};
const tapOn = (on) => async (page, t) => {
  const p1 = { ...(await centre(page, on)), id: 1 };
  await t.start([p1]);
  await t.slide(p1, TAP_SLIDE_PX);
  await t.end();
};

/** Final review, finding 8: the seek track's touch target overhangs its row by 25 px below
 *  (`.media-seek-piste`), and on a source without a volume row it reaches into the top of the
 *  76 px play disc (measured: 3.6 px). The disc must win there. The volume row is taken out of
 *  the painted card to lay the card out as such a source's. */
const tapDiscTopWithoutVolume = async (page, t) => {
  await page.evaluate(() => document.querySelector('.carte .media-volume').remove());
  const box = await page.locator(PAUSE).boundingBox();
  const seek = await page.locator('.media-seek-piste').boundingBox();
  const p1 = { x: box.x + box.width / 2, y: box.y + 2, id: 1 };
  if (p1.y >= seek.y + seek.height) throw new Error('the seek track does not reach the disc: nothing to check');
  await t.start([p1]);
  await t.end();
};

/** What the page shows right now, logged as `check.*` for the scenario's verdict. */
const look = (page, when) => page.evaluate((w) => {
  const camera = document.querySelector('.carte .carte-camera');
  const card = document.querySelector('.carte').getBoundingClientRect();
  window.__log.push(`check.${w}:${camera === null ? 'hidden' : 'shown'}`, `check.${w}:height-${Math.round(card.height)}`);
}, when);

/** Holds the camera button past its delay, looks, lifts, looks. */
const holdCamera = async (page, t) => {
  const p1 = { ...(await centre(page, CAMERA)), id: 1 };
  await t.start([p1]);
  await page.waitForTimeout(HOLD_MS);
  await look(page, 'held');
  await t.end();
  await page.waitForTimeout(50);
  await look(page, 'released');
};
/** Holds the camera button until it shows, then slides past the threshold before lifting. */
const holdThenSwipe = async (page, t) => {
  const p1 = { ...(await centre(page, CAMERA)), id: 1 };
  await t.start([p1]);
  await page.waitForTimeout(HOLD_MS);
  await look(page, 'held');
  await t.slide(p1, -30);
  await look(page, 'sliding');
  await t.slide(p1, -(SWIPE_PX - 30));
  await t.end();
};

/** `contacts`: the pointerdowns the page must have seen, with distinct ids. `card`: the
 *  `__touchSetup` arguments (the media card when absent). */
export const SCENARIOS = [
  { what: 'a phantom pointerdown on the pause button during a swipe from the title fires nothing',
    run: swipeWithPhantom('.carte .titre', PAUSE), contacts: 2,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 1 },
  { what: 'a phantom pointerdown on the volume bar during a swipe from the next button fires nothing',
    run: swipeWithPhantom(NEXT, VOLUME), contacts: 2,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 1 },
  { what: 'a swipe that starts on the pause button does not fire it',
    run: swipeFrom(PAUSE), contacts: 1,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 1 },
  { what: 'a slide that starts on the volume bar sets the volume and never swipes the card',
    run: swipeFrom(VOLUME), contacts: 1,
    expected: (log) => acts(log).length > 0 && acts(log).every((a) => a === 'media_player.volume_set')
      && swipes(log).length === 0 },
  { what: `a tap on the pause button that slides ${TAP_SLIDE_PX} px fires it exactly once`,
    run: tapOn(PAUSE), contacts: 1,
    expected: (log) => acts(log).length === 1 && swipes(log).length === 0 },
  { what: 'a phantom pointerdown on the pause button during a slide on the volume bar fires no pause',
    run: swipeWithPhantom(VOLUME, PAUSE), contacts: 2,
    expected: (log) => acts(log).length > 0 && acts(log).every((a) => a === 'media_player.volume_set')
      && swipes(log).length === 0 },
  { what: `a tap on the volume bar that slides ${TAP_SLIDE_PX} px changes nothing`,
    run: tapOn(VOLUME), contacts: 1,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 0 },
  { what: 'a slide that starts on the elapsed time seeks once on release and never swipes the card',
    run: swipeFrom(ELAPSED), contacts: 1,
    expected: (log) => acts(log).length === 1 && acts(log)[0] === 'media_player.media_seek'
      && swipes(log).length === 0 },
  { what: `a tap on the elapsed time that slides ${TAP_SLIDE_PX} px seeks nothing`,
    run: tapOn(ELAPSED), contacts: 1,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 0 },
  { what: 'a tap on the top of the play disc, under the seek track\'s overhang, pauses and never seeks',
    run: tapDiscTopWithoutVolume, contacts: 1,
    expected: (log) => acts(log).length === 1 && acts(log)[0] !== 'media_player.media_seek'
      && swipes(log).length === 0 },
  { what: 'holding the printer\'s camera button shows the camera over the 264 px card; lifting hides it',
    card: ['imprimante', 'camera'], run: holdCamera, contacts: 1,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 0
      && ['check.held:shown', 'check.held:height-264', 'check.released:hidden'].every((c) => log.includes(c)) },
  { what: `a tap on the camera button that slides ${TAP_SLIDE_PX} px never shows the camera`,
    card: ['imprimante', 'camera'], run: tapOn(CAMERA), contacts: 1,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 0 && checks(log).length === 0 },
  { what: 'a swipe that starts on the camera button never shows the camera',
    card: ['imprimante', 'camera'], run: swipeFrom(CAMERA), contacts: 1,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 1 && checks(log).length === 0 },
  { what: 'a hold on the camera that turns into a swipe hides the camera past the threshold',
    card: ['imprimante', 'camera'], run: holdThenSwipe, contacts: 1,
    expected: (log) => acts(log).length === 0 && swipes(log).length === 1
      && log.includes('check.held:shown') && log.includes('check.sliding:hidden') },
];

/** Runs one scenario on a fresh page of `ctx` (a context with `hasTouch`); `{ ok, detail }`. */
export async function runScenario(ctx, url, sc) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(url);
    await page.evaluate((card) => window.__touchSetup(...card), sc.card ?? []);
    const cdp = await ctx.newCDPSession(page);
    await sc.run(page, touchscreen(cdp));
    // The slide animation and any repaint queued by the last event.
    await page.waitForTimeout(250);
    const { log, pointers } = await page.evaluate(() => ({ log: window.__log, pointers: window.__pointers }));
    const ids = new Set(pointers.filter((p) => p.startsWith('pointerdown:')).map((p) => p.split(':')[1]));
    const reached = ids.size === sc.contacts;
    const ok = errors.length === 0 && reached && sc.expected(log);
    const detail = `actions [${acts(log).join(', ')}], swipes ${swipes(log).length}, `
      + `${checks(log).length ? `seen [${checks(log).join(' ')}], ` : ''}`
      + `pointers [${pointers.join(' ')}]${reached ? '' : ` — expected ${sc.contacts} contact(s)`}`
      + `${errors.length ? ` — page errors: ${errors.join(' | ')}` : ''}`;
    return { ok, detail };
  } finally {
    await page.close();
  }
}

/** Mutations of `src/stack/swipe.ts`, applied on its way into the bundle (`--mutant=<name>`):
 *  each removes one guard, and the touch scenarios must catch it. */
export const MUTANTS = {
  lock: { what: 'the capture-phase lock: a second contact reaches the card buttons',
    from: '    if (g !== null) { e.stopPropagation(); return; }\n', to: '' },
  threshold: { what: 'the travel threshold: a press that slid still acts on release',
    from: '      p.armed = false;\n', to: '' },
  'hold-end': { what: 'the end of a hold on a travel: a swipe from a held button keeps what the hold showed',
    from: "      b.classList.remove('appuye');\n      endHold(p);\n",
    to: "      b.classList.remove('appuye');\n      p.stopHold?.();\n" },
  contact: { what: 'act on release: the press also acts on contact',
    from: "      b.classList.add('appuye');\n", to: "      b.classList.add('appuye');\n      act();\n" },
};

/** The esbuild plugin that applies `mutant` to `stack/swipe.ts`; refuses a mutation whose
 *  source text is gone (a mutant that changes nothing would prove nothing). */
export function mutationPlugin(name, readFile) {
  const m = MUTANTS[name];
  if (m === undefined) throw new Error(`unknown mutant ${name}: ${Object.keys(MUTANTS).join(', ')}`);
  return {
    name: `mutant-${name}`,
    setup(b) {
      b.onLoad({ filter: /[\\/]src[\\/]stack[\\/]swipe\.ts$/ }, (args) => {
        const source = readFile(args.path, 'utf8');
        if (!source.includes(m.from)) throw new Error(`mutant ${name}: its source text is no longer in swipe.ts`);
        return { contents: source.replace(m.from, m.to), loader: 'ts' };
      });
    },
  };
}
