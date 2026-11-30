/** A relative slide on a bar inside a stack card (the media card's volume and seek bars).
 *
 *  The finger's travel over the bar's width moves the value from where it was: a contact never
 *  jumps the value to where the finger landed, so a bar narrower than a fingertip stays precise
 *  and a touch that only meant to hold the card changes nothing.
 *
 *  The bar opts out of the stack swipe with `OWN_GESTURE_ATTR`: `attachSwipe` opens such a contact
 *  as a dropped gesture, which keeps its one-contact lock (a phantom elsewhere on the card is still
 *  swallowed) and never moves the card.
 *
 *  Like `cardPress`, the drag is kept per bar ELEMENT, not in the handlers' closure: lit installs
 *  new handlers at every render, and a render mid-drag must not lose it. One drag per element
 *  whatever the pointer id: the tablets' WebView sends a phantom `pointerdown`, with its own id,
 *  during a contact (`geste.ts`). */
import { SEUIL_PX, DELAI_SECOURS_MS } from '../geste';
import { minuteurFnParDefaut } from '../minuteurs';
import type { CardPressHandlers } from './swipe';

/** Marks an element whose contacts are its own: a drag that starts inside it is not a swipe. */
export const OWN_GESTURE_ATTR = 'data-own-gesture';

/** `start` moved by `dxPx` of travel over a bar `widthPx` wide, snapped to `step`, in [0, 1].
 *  Under half a step of travel it is `start` itself, unsnapped: a stray touch or a vertical drift
 *  never moves a value that sits off the grid (a volume of 17 % set elsewhere stays 17 %). */
export function dragValue(start: number, dxPx: number, widthPx: number, step: number): number {
  if (widthPx <= 0 || Math.abs(dxPx / widthPx) < step / 2) return start;
  const snapped = Math.round((start + dxPx / widthPx) / step) * step;
  // `toFixed` drops the float artefact of the product (3 × 0.05 = 0.15000000000000002).
  return Math.min(1, Math.max(0, Number(snapped.toFixed(10))));
}

export type SlideHandlers = CardPressHandlers;

export type SlideOptions = {
  /** The value at touch-down, read once per drag. */
  start: () => number;
  step: number;
  /** Each new value while the finger slides, never on a tap. */
  onMove(v: number): void;
  /** Exactly once per drag: release, cancel, or the safety delay. `moved` is false on a tap. */
  onEnd(v: number, moved: boolean): void;
};

type Drag = {
  id: number; x0: number; y0: number; width: number; start: number;
  value: number; moved: boolean;
  /** The options of the latest handlers that saw the drag: a re-render's are the current ones. */
  o: SlideOptions;
  safety: ReturnType<typeof setTimeout>;
};
const drags = new WeakMap<Element, Drag>();

/** The handlers of a bar (bound on the bar itself: `e.currentTarget`). Nothing happens until the
 *  finger travels `SEUIL_PX`; a release the WebView never delivers ends the drag
 *  `DELAI_SECOURS_MS` after its last move. */
export function slideBar(
  o: SlideOptions,
  // Injectable like `attachSwipe`'s, for the safety net.
  minuteurFn: typeof setTimeout = minuteurFnParDefaut,
): SlideHandlers {
  /** The ONE end of a drag, whoever ends it. */
  const finish = (b: Element, d: Drag) => {
    if (drags.get(b) !== d) return;
    clearTimeout(d.safety);
    drags.delete(b);
    d.o.onEnd(d.value, d.moved);
  };
  /** The safety net: a release the WebView never delivers ends the drag `DELAI_SECOURS_MS` after
   *  the bar's last move (or its contact). */
  const arm = (b: Element) => minuteurFn(() => { const d = drags.get(b); if (d) finish(b, d); }, DELAI_SECOURS_MS);
  /** The open drag of this bar if `e` is its own pointer's, adopting this render's options. */
  const own = (e: PointerEvent): [Element, Drag] | null => {
    const b = e.currentTarget as Element;
    const d = drags.get(b);
    if (d === undefined || d.id !== e.pointerId) return null;
    d.o = o;
    return [b, d];
  };
  return {
    onpointerdown(e) {
      const b = e.currentTarget as Element;
      if (drags.has(b)) return;   // the phantom contact, or a second finger
      const start = o.start();
      const d: Drag = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, width: b.getBoundingClientRect().width,
        start, value: start, moved: false, o, safety: arm(b),
      };
      drags.set(b, d);
    },
    onpointermove(e) {
      const mine = own(e);
      if (mine === null) return;
      const [b, d] = mine;
      // The safety measures silence, not the drag's length: a long scrub is never cut.
      clearTimeout(d.safety);
      d.safety = arm(b);
      const dx = e.clientX - d.x0;
      if (!d.moved && Math.hypot(dx, e.clientY - d.y0) < SEUIL_PX) return;
      d.moved = true;
      const v = dragValue(d.start, dx, d.width, d.o.step);
      if (v === d.value) return;
      d.value = v;
      d.o.onMove(v);
    },
    onpointerup(e) {
      const mine = own(e);
      if (mine !== null) finish(...mine);
    },
    onpointercancel(e) {
      const mine = own(e);
      if (mine !== null) finish(...mine);
    },
  };
}
