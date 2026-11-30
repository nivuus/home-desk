/* In-page probe of the motion bench, installed before the bundle by `addInitScript`.
 *
 * It does three things, none of which touches the application's code:
 *
 * 1. Every clone of a motion mark keeps the mark's identity in `data-probe-mark`. The ghost
 *    layer (`src/mouvement/fantomes.ts`) strips `data-mvt` and `data-mvt-etat` from its clones,
 *    so without this a ghost on screen could not be told apart from the live element it covers.
 * 2. Web Animations are driven by a virtual clock. Playwright's `page.clock` fakes timers,
 *    `requestAnimationFrame` and `performance.now()`, but not the document timeline, so every
 *    animation is paused and its `currentTime` set from the faked `performance.now()` at each
 *    step. An animation past its end is `finish()`ed, which resolves its `finished` promise as
 *    a real one would.
 * 3. `sample()` lists every layer that can show content: the live marks and the ghosts, with
 *    their effective opacity, box and stacking rank. Weighing them is done in Node
 *    (`motion/frames.ts`), where it can be unit tested.
 */
(() => {
  const MARK = 'data-probe-mark';
  const identityOf = (el) => `${el.getAttribute('data-mvt')}|${el.getAttribute('data-mvt-etat') ?? ''}`;

  const nativeClone = Node.prototype.cloneNode;
  Node.prototype.cloneNode = function cloneNode(deep) {
    const copy = nativeClone.call(this, deep);
    if (this instanceof Element && this.hasAttribute('data-mvt')) copy.setAttribute(MARK, identityOf(this));
    if (deep && this instanceof Element) {
      const from = this.querySelectorAll('[data-mvt]');
      const to = copy.querySelectorAll('*');
      const all = this.querySelectorAll('*');
      // Same structure on both sides: the n-th descendant of the copy is the n-th of the source.
      for (let i = 0, j = 0; i < all.length && j < from.length; i++) {
        if (all[i] === from[j]) { to[i].setAttribute(MARK, identityOf(from[j])); j++; }
      }
    }
    return copy;
  };

  /** Virtual start of each animation, read from the faked clock when it is created. CSS
   *  transitions and animations are not created through `animate()`: they start when first seen. */
  const startOf = new WeakMap();
  const nativeAnimate = Element.prototype.animate;
  Element.prototype.animate = function animate(...args) {
    const a = nativeAnimate.apply(this, args);
    startOf.set(a, performance.now());
    // Paused at once: left on the real timeline until the next step, a short fade could end
    // before the bench ever sees it on a slow machine.
    a.pause();
    a.currentTime = 0;
    return a;
  };

  function drive() {
    const now = performance.now();
    for (const a of document.getAnimations()) {
      if (!startOf.has(a)) startOf.set(a, now);
      if (a.playState === 'finished' || a.playState === 'idle') continue;
      const elapsed = (now - startOf.get(a)) * a.playbackRate;
      const end = a.effect?.getComputedTiming().endTime ?? 0;
      if (a.playState !== 'paused') a.pause();
      if (Number.isFinite(end) && elapsed >= end) a.finish();
      else a.currentTime = Math.max(0, elapsed);
    }
  }

  function alphaOf(el) {
    let alpha = 1;
    for (let n = el; n instanceof Element; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none') return 0;
      alpha *= Number(cs.opacity);
    }
    if (getComputedStyle(el).visibility === 'hidden') return 0;
    return alpha;
  }

  function opaque(el) {
    const cs = getComputedStyle(el);
    if (cs.backgroundImage !== 'none') return true;
    const m = /rgba?\(([^)]*)\)/.exec(cs.backgroundColor);
    if (m === null) return false;
    const parts = m[1].split(/[ ,/]+/).filter(Boolean);
    return parts.length < 4 || Number(parts[3]) >= 0.99;
  }

  /** Numbers every layer of one sample, so that a layer can name the layers it is drawn in. */
  let numbered = new Map();

  function layer(el, id, rank, ghost) {
    const r = el.getBoundingClientRect();
    const key = numbered.size;
    numbered.set(el, key);
    const within = [];
    for (let n = el.parentElement; n !== null; n = n.parentElement) {
      if (numbered.has(n)) within.push(numbered.get(n));
    }
    return { key, within, id, rank, ghost, opaque: opaque(el), alpha: alphaOf(el),
             box: { x: r.x, y: r.y, w: r.width, h: r.height } };
  }

  function sample() {
    numbered = new Map();
    const layers = [];
    const back = document.getElementById('mvt-fond');
    const front = document.getElementById('mvt-fantomes');
    const ghostId = (g) => g.getAttribute(MARK) ?? `?${(g.textContent ?? '').trim().slice(0, 40)}`;
    // A ghost of a whole view carries the marks inside it: they are on screen through the ghost,
    // and a live mark it covers is not gone from the screen while its copy shows above.
    const ghost = (g, base, out) => {
      out.push(layer(g, ghostId(g), base, true));
      g.querySelectorAll(`[${MARK}]`).forEach((n, j) => out.push(layer(n, n.getAttribute(MARK), base + (j + 1) / 1e3, true)));
    };
    if (back) Array.from(back.children).forEach((g, i) => ghost(g, i, layers));
    let rank = 1e4;
    for (const el of document.querySelectorAll('[data-mvt]')) {
      if (back?.contains(el) || front?.contains(el)) continue;
      layers.push(layer(el, identityOf(el), rank++, false));
    }
    if (front) Array.from(front.children).forEach((g, i) => ghost(g, 1e6 + i, layers));
    return {
      t: performance.now(),
      viewport: { w: innerWidth, h: innerHeight },
      layers,
      ghosts: (back?.childElementCount ?? 0) + (front?.childElementCount ?? 0),
      running: document.getAnimations().filter((a) => {
        const end = a.effect?.getComputedTiming().endTime;
        return Number.isFinite(end) && a.playState !== 'finished' && a.playState !== 'idle';
      }).length,
    };
  }

  window.__motionProbe = { drive, sample };
})();
