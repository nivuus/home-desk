/** One wall tablet on the bench: the real bundle in Chromium, a fake Home Assistant behind it, and
 *  time that only moves when the test says so — 16 ms at a time, the frame of a 60 Hz screen. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Browser, Page } from '@playwright/test';
import type { Ecran } from '../src/screen-types';
import { FakeHomeAssistant, ORIGIN, type Bundle } from './fake-ha';
import { frameOf, type Frame, type Sample } from './frames';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..');
export const FRAME_MS = 16;
/** The wall tablets' viewport, in CSS pixels. */
const VIEWPORT = { width: 343, height: 585 };
/** A fixed local noon: the night screen and its palette stay out of every scenario. */
const START = new Date('2026-06-15T12:00:00').getTime();

let bundle: Promise<Bundle> | undefined;

/** Built from `src/` once per worker, in memory: `dist/` is the deployed artefact, never the
 *  thing under test. */
function bundleOnce(): Promise<Bundle> {
  bundle ??= build({
    entryPoints: [join(APP, 'src/index.ts')], bundle: true, format: 'iife', write: false,
    target: 'es2020', outdir: '/bundle', logLevel: 'silent',
  }).then((r) => ({
    js: r.outputFiles.find((f) => f.path.endsWith('.js'))!.text,
    css: r.outputFiles.find((f) => f.path.endsWith('.css'))!.text,
    html: readFileSync(join(APP, 'gabarits/index.html'), 'utf8').replaceAll('@EMPREINTE@', 'bench'),
  }));
  return bundle;
}

export class Tablet {
  readonly errors: string[] = [];
  private received = 0;

  private constructor(readonly page: Page, readonly ha: FakeHomeAssistant) {}

  /** Opens `screen`, with `seed` as the house's states, and waits for its first painting. */
  static async open(browser: Browser, screen: Ecran,
                    seed: (ha: FakeHomeAssistant) => void): Promise<Tablet> {
    const context = await browser.newContext({ viewport: VIEWPORT, hasTouch: true, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const ha = new FakeHomeAssistant(screen, () => page.evaluate(() => Date.now()));
    seed(ha);
    const tablet = new Tablet(page, ha);
    page.on('pageerror', (e) => tablet.errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') tablet.errors.push(m.text()); });
    await page.clock.install({ time: START });
    await context.addInitScript((expires) => {
      localStorage.setItem('hassTokens', JSON.stringify(
        { access_token: 'bench', refresh_token: 'bench', expires, clientId: 'bench' }));
    }, START + 365 * 864e5);
    await context.addInitScript({ path: join(HERE, 'probe.js') });
    await ha.attach(context, await bundleOnce());
    await page.goto(`${ORIGIN}/home_desk/tablette?ecran=${encodeURIComponent(screen.nom)}`);
    await page.waitForSelector('[data-mvt]');
    // Counts the state changes the page has handled, so that time only moves once a push has been
    // painted. Set on the socket class Playwright's `routeWebSocket` installs when the page loads
    // (an init script would patch a class it then replaces); its mock delivers every message
    // through `dispatchEvent`, synchronously.
    await page.evaluate(() => {
      const w = window as unknown as { __received: number };
      w.__received = 0;
      const proto = WebSocket.prototype as unknown as EventTarget;
      const dispatch = proto.dispatchEvent;
      proto.dispatchEvent = function dispatchEvent(e: Event) {
        // A pushed event: a state change in either protocol (a `state_changed` event of
        // `subscribe_events`, a compressed change `c` of `subscribe_entities`) or an event of a
        // subscription command (`Tablet.send`). Only the first, complete picture (`a`) of an
        // entity subscription is not one.
        if (e instanceof MessageEvent) {
          const m = JSON.parse(String(e.data)) as { type?: string; event?: { a?: unknown; c?: unknown } | null };
          if (m.type === 'event' && !(m.event?.a !== undefined && m.event?.c === undefined)) w.__received++;
        }
        return dispatch.call(this, e);
      };
    });
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    await tablet.frames(2000);
    return tablet;
  }

  /** Changes a state in Home Assistant and returns once the page has handled the event. */
  async push(entity: string, state: string, attributes: Record<string, unknown> = {}): Promise<void> {
    this.received++;
    await this.ha.push(entity, state, attributes);
    await this.untilReceived();
  }

  /** Sends an event of the page's subscription command `type` and returns once it is handled. */
  async send(type: string, payload: unknown): Promise<void> {
    this.received++;
    this.ha.event(type, payload);
    await this.untilReceived();
  }

  private async untilReceived(): Promise<void> {
    const deadline = Date.now() + 5000;
    for (;;) {
      const n = await this.page.evaluate(() => (window as unknown as { __received: number }).__received);
      if (n >= this.received) return;
      if (Date.now() > deadline) throw new Error(`the page never received push #${this.received}`);
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  /** Moves time forward by `ms`, one frame at a time, and returns what each frame showed. */
  async frames(ms: number): Promise<{ frames: Frame[]; last: Sample }> {
    const shots = process.env.MOTION_SHOTS;
    const frames: Frame[] = [];
    let last: Sample | undefined;
    for (let t = 0; t < ms; t += FRAME_MS) {
      await this.page.clock.runFor(FRAME_MS);
      last = await this.page.evaluate(() => {
        const probe = (window as unknown as { __motionProbe: { drive(): void; sample(): Sample } }).__motionProbe;
        probe.drive();
        return probe.sample();
      });
      frames.push(frameOf(last));
      // MOTION_SHOTS=<dir>: one PNG per frame, named by its virtual time, to look at what a rule
      // reported.
      if (shots) await this.page.screenshot({ path: join(shots, `${Math.round(last.t)}.png`), animations: 'allow' });
    }
    return { frames, last: last! };
  }

  async close(): Promise<void> { await this.page.context().close(); }
}
