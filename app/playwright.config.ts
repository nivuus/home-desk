import { defineConfig } from '@playwright/test';

/** The motion bench (`motion/`): the real bundle in Chromium against a fake Home Assistant, time
 *  stepped one 60 Hz frame at a time. Kept apart from vitest, which runs `tests/` under jsdom:
 *  its files end in `.motion.ts` so that neither runner picks up the other's. */
export default defineConfig({
  testDir: 'motion',
  testMatch: '**/*.motion.ts',
  // Each scenario steps hundreds of frames through the protocol: a few seconds each.
  timeout: 60_000,
  workers: 2,
  reporter: [['list']],
  use: { browserName: 'chromium', headless: true },
});
