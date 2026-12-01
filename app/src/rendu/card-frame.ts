/** The frame every stack card shares (spec 2026-10-24, "Anatomie d'une carte"): 311 × 264,
 *  a header (label, title on two lines at most, optional subtitle), a middle zone that belongs to
 *  the card, and three fixed slots of 62 px round icon buttons, the centre one primary.
 *
 *  A slot without a real action stays EMPTY (`.vide`): left, centre and right keep their place,
 *  and no placeholder or dead button is ever drawn. A button's `label` is its `aria-label` only —
 *  a card button never shows text.
 *
 *  Backgrounds: an image (the subject's own picture) shown blurred as a cover layer, dimmed only
 *  as much as its text needs (`poster-filter.ts`) and coloured through its tones
 *  (`poster-sampler.ts`); a tint, a flat colour with tones computed by the same rules
 *  (`app-tints.ts`); a solid colour named by a token (`cards.css`); or the theme's own colours. Never a gradient, never a plate behind a text. */
import { html, type TemplateResult } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { live } from 'lit/directives/live.js';
import type { ToneState } from './poster-sampler';
import type { CardTones } from '../tones';
import { POSTER_BLEED_PX, posterFilter } from '../poster-filter';
import { icone } from './icones';
import { cardPress, type CardPressHandlers, type HoldPress } from '../stack/swipe';

export const SOLID_TOKENS = ['neutral', 'timer', 'timer-late', 'charging', 'plug-in',
  'air-bad', 'calm'] as const;
export type SolidToken = typeof SOLID_TOKENS[number];

export type CardBackground =
  | { kind: 'image'; url: string }
  | { kind: 'solid'; token: SolidToken }           // a colour, never a gradient
  /** A flat colour of ours (`app-tints.ts`, a pictureless media card) and its tones, painted
   *  like an image card's but with no image layer: nothing to blur, nothing to dim. */
  | { kind: 'tint'; color: string; tones: CardTones }
  /** The page's palette: an image card whose subject has no picture (a player without a poster)
   *  looks exactly like one whose picture is still being read. */
  | { kind: 'theme' };

export type CardButton = {
  icon: string; label: string; primary?: true; act: () => void; inert?: true;
  /** Motion-engine key of the button (`data-mvt`), when it animates on its own. */
  mvt?: string;
  /** With `mvt`: what the button shows, under a key that stays (`media.ts`, play and pause share
   *  one slot): the engine swaps its look when it changes, instead of an exit and an entry on a
   *  node `lit` has already rewritten. */
  state?: string;
  /** What holding the button does (`cardPress`): repeat, or its own `fire`. */
  hold?: HoldPress;
  /** No disc: the icon alone, drawn on the card's background (`.fantome`, styled by the card
   *  that uses it — the media card's previous and next). The icon is a tone box, so an image
   *  card computes its tones for it like for a text, and the render check measures it on the
   *  painted pixels instead of against a disc. */
  ghost?: true;
};

export type CardFrame = {
  key: string; label: string; title: string; subtitle?: string;
  middle: TemplateResult; buttons: [CardButton?, CardButton?, CardButton?];
  background: CardBackground; tones?: ToneState;   // only for 'image' (a tint carries its own)
  /** Motion-engine identity: the block key and state, and the subtitle's detail key. */
  motion?: { block: string; state?: string; subtitle?: string };
  /** Extra root classes, for a card's own styles (`media`). */
  className?: string;
  /** A picture laid over the whole card, text and buttons included, while it is asked for (the
   *  printer's camera, held): nothing is read on it, so no tone applies. */
  overlay?: string;
};

/** Hardens an image URL before it lands in `style="background-image:url('…')"`: `lit` escapes
 *  nothing inside an attribute, and the URL is not ours (a third-party integration, a file
 *  name). Only what can leave `url('…')` is percent-encoded — both quotes, the parentheses, the
 *  backslash (the CSS escape) and any white space. `encodeURI` was tried and REJECTED: it encodes
 *  `%` into `%25` and breaks every already percent-encoded URL (`Mon%20affiche.png`). The server
 *  reads the percent-encoding back as the original character, so the image still loads. */
export function urlSure(u: string): string {
  return String(u).replace(/['"()\\]|\s/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
}

/** Image and tint card colours as custom properties, set ONLY from ready tones: `cards.css`
 *  falls back on the theme for each one. The values are `hexFromArgb` output, never external
 *  text. */
function toneStyle(t: CardTones): string {
  return `--mc-text:${t.text};--mc-primary:${t.primary};--mc-on-primary:${t.onPrimary};`
    + `--mc-secondary:${t.secondary};--mc-on-secondary:${t.onSecondary};`;
}

/** The image layer's own style: the poster, its overhang and its filter, the ones
 *  `poster-sampler.ts` reproduces before measuring (`poster-filter.ts`). `dim` is a number of
 *  ours; the URL goes through `urlSure`. */
const imageStyle = (url: string, dim: number): string =>
  `background-image:url('${urlSure(url)}');inset:-${POSTER_BLEED_PX}px;filter:${posterFilter(dim)}`;

const SOLID_ROLES = ['fond', 'texte', 'icone', 'disque', 'primaire', 'sur-primaire'] as const;

/** A solid card reads its colours through `--c-*`, pointed at the token's `--carte-<token>-*`
 *  values in `cards.css`: one rule set for every token, and the token is a literal of ours. */
export const solidStyle = (token: SolidToken): string =>
  SOLID_ROLES.map((r) => `--c-${r}:var(--carte-${token}-${r});`).join('');

/** A card button acts on release, not on contact: a swipe that starts on it must not fire it
 *  (`stack/swipe.ts`, `cardPress`). An inert button binds nothing; a handler left undefined is not
 *  bound by `lit`. */
const NO_PRESS: Partial<CardPressHandlers> = {};

function slot(b: CardButton | undefined): TemplateResult {
  if (b === undefined) return html`<div class="vide" aria-hidden="true"></div>`;
  // An inert button keeps its place and its icon but binds nothing; `inert` also keeps it out of
  // focus and hit-testing, and `.inerte` drops the press feedback (same rule as `.absent`).
  const p = b.inert ? NO_PRESS : cardPress(b.act, b.hold);
  // A ghost button's icon sits on the background: a tone box of its own, icon-sized (a box as wide
  // as the 62 px hit area would bill the dimming for pixels no stroke covers).
  const icon = b.ghost ? html`<span class="fantome-icone" data-tone-box>${icone(b.icon)}</span>` : icone(b.icon);
  return html`<div class="bouton ${b.ghost ? 'fantome' : 'disque'} ${b.primary ? 'primaire' : ''} ${b.inert ? 'inerte' : ''}"
    role="button" aria-label=${b.label} ?inert=${b.inert === true} data-mvt=${ifDefined(b.mvt)}
    data-mvt-etat=${ifDefined(b.state)} ?data-mvt-swap=${b.state !== undefined}
    @pointerdown=${p.onpointerdown} @pointermove=${p.onpointermove}
    @pointerup=${p.onpointerup} @pointercancel=${p.onpointercancel}>${icon}</div>`;
}

/** Collects the visible values of a template: its static strings and the values it renders,
 *  nested templates and directive arguments included. Functions (event listeners) show nothing. */
function collect(v: unknown, out: string[]): void {
  if (v === null || v === undefined || typeof v === 'function' || typeof v === 'symbol') return;
  if (typeof v !== 'object') { out.push(String(v)); return; }
  if (Array.isArray(v)) { for (const x of v) collect(x, out); return; }
  const t = v as { strings?: readonly string[]; values?: unknown };
  if (t.strings !== undefined) out.push(t.strings.join('\u0002'));
  if (Array.isArray(t.values)) collect(t.values, out);
}

/** What a card SHOWS, as one value, for a card that names no motion state of its own: the engine
 *  swaps the whole card when it changes (`mouvement/swap.ts`). Without it, a card's content —
 *  the car's charge, the printer's progress, a pantry list — changed at once under a stable key.
 *  A card whose content changes every second states its own (`cards/timer.ts`), or each tick
 *  would replay the swap. Hashed, so the attribute stays short (FNV-1a, 32 bits). */
export function shownState(f: CardFrame): string {
  const out = [f.label, f.title, f.subtitle ?? '', f.className ?? '', JSON.stringify(f.background)];
  for (const b of f.buttons) out.push(b === undefined ? '-' : `${b.icon}/${b.inert ? 1 : 0}/${b.primary ? 1 : 0}`);
  collect(f.middle, out);
  return hash(out.join('\u0001'));
}

/** FNV-1a, 32 bits, in base 36: keeps `data-mvt-etat` short. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  return (h >>> 0).toString(36);
}

/** The card's motion state: what it names (or `shownState`), plus the background it actually
 *  DRAWS — the poster's URL, or the tint's colour. A poster is only drawn once its tones are
 *  ready, and the media card names its title alone: the picture arriving under the same title —
 *  tones ready, or a new poster — changed nothing the engine compares, and popped in at once
 *  instead of crossing (`mouvement/swap.ts`). A tint that comes or goes (the app changes, a
 *  poster replaces it) crosses the same way. */
function motionState(f: CardFrame, drawn: string | undefined): string | undefined {
  if (f.motion === undefined) return undefined;
  const named = f.motion.state ?? shownState(f);
  return drawn === undefined ? named : `${named}|${hash(drawn)}`;
}

/** The inline style of the card's root for its background. A tint's colour is a literal of
 *  ours (`app-tints.ts`), never external text. */
function backgroundStyle(bg: CardBackground, tones: ToneState | undefined): string {
  switch (bg.kind) {
    case 'solid': return solidStyle(bg.token);
    case 'image': return tones?.status === 'ready' ? toneStyle(tones.tones) : '';
    case 'tint': return `background-color:${bg.color};${toneStyle(bg.tones)}`;
    case 'theme': return '';
  }
}

/** `position`: the stack's dots (`rendu/stack.ts`), drawn at the end of the label row so the
 *  card stays 311 × 264 whatever the stack holds — a row under the card would bill its height. */
export function renderCardFrame(f: CardFrame, position?: TemplateResult): TemplateResult {
  const bg = f.background;
  // The picture only once its tones are ready: pending or unreadable, the card keeps the theme
  // colours, same layout.
  const image = bg.kind === 'image' && f.tones?.status === 'ready'
    ? { url: bg.url, dim: f.tones.tones.dim } : undefined;
  const style = backgroundStyle(bg, f.tones);
  const drawn = image?.url ?? (bg.kind === 'tint' ? bg.color : undefined);
  // `live`: the per-second tick turns a timer card late by writing this attribute between two
  // renders (`tictacMinuteurs`); compared with the DOM, never with the last value `lit` wrote, a
  // card that is no longer late (paused, a minute added) gets its colour back.
  return html`<section class="carte ${f.className ?? ''} ${image !== undefined ? 'avec-image' : ''} ${bg.kind === 'tint' ? 'avec-teinte' : ''}"
      style=${live(style)} data-zone="blocCentral" data-card=${f.key}
      data-mvt=${ifDefined(f.motion?.block)}
      data-mvt-etat=${ifDefined(motionState(f, drawn))}>
    ${image !== undefined
      // A background layer, never an <img> in the flow: a replaced element would take part in the
      // layout, and `poster-sampler.ts` measures exactly this layer, blur included.
      ? html`<div class="carte-image" style=${imageStyle(image.url, image.dim)}></div>`
      : ''}
    <div class="entete">
      <!-- dir="auto": each text takes its direction from its own first strong character. -->
      <div class="ligne-etiquette">
        <div class="etiquette" dir="auto" data-tone-box>${f.label}</div>${position ?? ''}
      </div>
      <div class="titre deux-lignes" dir="auto" data-tone-box>${f.title}</div>
      ${f.subtitle
        ? html`<div class="sous-titre" dir="auto" data-tone-box
            data-mvt=${ifDefined(f.motion?.subtitle)}>${f.subtitle}</div>`
        : ''}
    </div>
    <div class="milieu">${f.middle}</div>
    <div class="actions">${slot(f.buttons[0])}${slot(f.buttons[1])}${slot(f.buttons[2])}</div>
    ${f.overlay !== undefined
      // Last child, over everything; `pointer-events: none` (`cards.css`) keeps the press that
      // asked for it on its own button.
      ? html`<div class="carte-camera" style="background-image:url('${urlSure(f.overlay)}')"></div>`
      : ''}
  </section>`;
}
