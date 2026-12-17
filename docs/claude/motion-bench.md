# Motion bench

`make test-motion` (or `npm run test:motion` in `app/`) runs the scenarios of `app/motion/`:
the bundle built from `src/` by esbuild, in headless Chromium, against a Home Assistant faked
in the test. No token, no house, no service call reaching a device: it runs on any machine, CI
included. First run: `npx playwright install chromium`.

## How a frame is measured

- **Time.** `page.clock` fakes timers, `requestAnimationFrame`, `Date` and
  `performance.now()`, but not the document timeline. `motion/probe.js` therefore pauses every
  Web Animation and sets its `currentTime` from the faked clock at each 16 ms step. An animation
  past its end is `finish()`ed, so its `finished` promise resolves as on the wall. The result is
  independent of the machine's speed (all scenarios stable over five repeats on 2026-11-30;
  not yet measured under CPU throttling).
- **What is on screen.** Each live motion mark is named `data-mvt|data-mvt-etat`, the state it
  shows. The ghost layer strips those attributes from its clones, so the probe copies them into
  `data-probe-mark` when a mark is cloned. `motion/frames.ts` weighs every layer by its effective
  opacity and its share of the viewport, minus what opaque ghosts above it cover.
- **Pushing a state.** `FakeHomeAssistant.push` sends a `state_changed` event. `Tablet.push`
  returns once the page has handled it, and only then does time move.

## The rules

- **`comebacks`.** A replaced state (one no longer drawn live) may rise while its swap is still
  crossing. Once it has faded, it must not come back. That is the flicker of 2026-11-13: an older
  ghost uncovered on screen, or two layouts taking turns.
- **`jumps`.** No state's visibility changes by more than `frameBound(16)` between two frames.
  The bound is the steepest 16 ms slice of the grammar's fades (`motion/bound.ts`, read from
  `grammaire.ts`), 0.54 today.
- **At rest.** No ghost is left, no finite animation is still running, and the page logs no
  error.

Each rule is first seen failing on hand-built frames in `tests/motion-frames.test.ts`. The
timer scenarios (`motion/timer.motion.ts`) reproduce the ghost stacking behind the ghost-order
fix of `mouvement/swap.ts` (#25), measured 2026-11-30. Without the fix, a second change 16 ms into a
swap brings the oldest state back (0.02 → 0.20) and makes the middle one jump 0.03 → 0.97 in one
frame. At 48 ms the card still jumps. At 96 ms the engine is already continuous. With the fix,
all of them pass (20 of 20 over five repeats). The kitchen measurement of 2026-11-13 (changes
150–160 ms apart, ghosts stacked for 1.3 s on the tablet) is NOT reproduced here: at 160 ms the
bench is continuous with or without the fix.

The cinema scenarios (`motion/cinema.motion.ts`, 2026-12-17) push colour frames through
`Tablet.send` (an event of a subscription command). They caught the colour field sliding out
and vanishing in one frame when cinema mode ended; the cinema views now dissolve.

## Looking at a failure

`MOTION_SHOTS=<dir> npx playwright test -g '<name>'` writes one PNG per frame, named by its
virtual time. The failure message gives the time and the trace of each state it names.

## Known limits

- **The browser is not the tablet.** The bench runs Chromium 148; the tablets run Android
  WebView 119 on a slow CPU. Timing and compositing defects specific to the Fire tablets stay
  for the bench filmed on the real tablets (`/root/work/anim-audit`).
- **The engine names what is measured.** A change the engine does not know about is invisible
  here: same `data-mvt-etat`, different pixels. One example is a poster arriving under the same
  title. `jumps` only covers what the marks name; `MOTION_SHOTS` is the way to see the rest.
- **Input that goes back cannot be judged.** A scenario whose input returns to an earlier state
  cannot be judged by `comebacks`.
