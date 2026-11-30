# Media card: lighter controls, clearer hierarchy, a picture for YouTube

Date: 2026-11-30. Size: project. Supersedes `2026-11-30-media-volume-slide-design.md` (folded in
as part 1). Mockups: `/media/backup/maquettes-carte-media-2026-11-30/planche.png` (throwaway
renders of the real card with each proposal applied, script kept out of the repository).

## Intent

The owner wants the media card prettier and its UX worked on, starting from "the volume can be
set by sliding, to win space". Measured on the current card (`rendu/media.ts`, 2026-11-30):

- five 62 px discs on two rows: `−`/`+` weigh exactly as much as the transport, nothing says
  which control matters;
- the title, the most important information, is barely larger than the label;
- the blurred poster (24 px) is no longer recognisable;
- a player with no picture (YouTube on the Google TV stick: 715 states in 14 days, none with
  `entity_picture` nor `media_content_id`) gets a flat neutral card, the same for every app.

The owner accepted all six proposals on the mockup board.

## Goals

1. **Volume as a thin bar** set by sliding, instead of the `−` / level / `+` row.
2. **Hierarchy:** larger title, play/pause the only filled disc, previous/next as plain icons.
3. **Source named** in the label: `<room> · <app>`.
4. **A picture for YouTube**, found from title + channel; without any picture, a **background
   tinted per app** from a small table.
5. **Seek by sliding** the progress bar, when the player supports it.
6. **Blur reduced from 24 px to 12 px**, so the poster is recognisable.

## Non-goals

- The other card types of the stack do not change (frame, sizes, buttons): every change here
  is scoped to the media card (`.carte.media`, `rendu/media.ts`, `styles/media.css`).
- No queue, library or playlist on the tablet (unchanged from the 2026-10-23 spec).
- No new screen-budget height: the card keeps its `blocCarte` block; the freed space goes to the
  title and to air.

## Anti-goals (still in force from the owner's earlier choices)

- No veil, no plate, no pill behind any text; the poster stays full-bleed. Legibility comes from
  the blur and the minimal dimming (`poster-filter.ts`, `tones.ts`) only.
- No gradient on a large surface (6-bit Fire 7 panels band).
- A stray touch must never change the volume or the position: no jump to where the finger lands.
- No invented value: a step-only player shows no level; a lookup that is not an exact match
  shows no picture.
- No open proxy: the server never fetches an arbitrary URL on a client's behalf.

## Constraints

- Fire 7, WebView Chromium 119, 343 × 585 px frame; touch targets stay ≥ 62 px (a plain icon
  keeps a 62 px hit area).
- `app/outils/verifier-carte-media.mjs` must still pass on its five test posters (text 5:1,
  icons 4.5:1, card within budget, CJK case). Previous/next icons now sit directly on the
  poster: they take `--mc-text` and fall under the icon-contrast rule.
- Every language: the label's app name and the YouTube title/channel are data and pass through
  untouched; matching normalises with Unicode NFC + `casefold()` + whitespace collapsing, never a
  language-specific rule.
- Source files under 500 lines.

## Approaches considered

- **Volume gesture:** (A) vertical slide anywhere on the card, no row: rejected by the owner,
  invisible; (B) thin horizontal bar: **chosen**.
- **YouTube lookup backend:** (a) `yt-dlp` flat search, no key, proven on the owner's video
  (exact match first result, 1.9 s): **chosen** — the flat search does not touch the player
  decryption that breaks most often, and a failure only falls back to the tint; (b) YouTube Data
  API v3: official, needs a Google Cloud key, 100 searches/day free — the fallback if `yt-dlp`
  becomes a maintenance burden; (c) in the browser: impossible (no cross-origin access to YouTube).
- **Where the lookup lives:** a separate small component (one websocket command, one view), not
  `home_desk` (a failed `yt_dlp` install would take the tablets' configuration down with it),
  not an automation or a sensor (the app asks only when it needs a picture).
- **No-picture background:** a hand table per app (**chosen** by the owner) over a colour derived
  from the app icon (no icon source in Home Assistant) or no colour.

## Design

### 1. Volume bar (`rendu/media-volume.ts`)

- One row: speaker icon, bar (8 px visible track, ≥ 44 px touch height, round thumb at the
  level), percentage right. Settable player only shows fill, thumb and percentage.
- **Relative drag:** the level moves by the finger's horizontal travel from touch-down, full bar
  width = 0 → 100 %, snapped to the existing 5 % grid (`stepVolume`'s grid). A tap changes
  nothing.
- `volume_set` sent at most every 150 ms while sliding (same interval as `INTERVALLE_MIN_MS`,
  `geste.ts`) plus once on release; the existing pending-level mechanism (`PENDING_MS`) keeps
  the shown level from bouncing back.
- Step-only player: same bar, no fill/thumb/percentage; each 1/20 of the width travelled sends
  one `volume_up` / `volume_down`.
- **Gesture ownership:** a contact that starts on the bar belongs to it. `attachSwipe`
  (`stack/swipe.ts`) still opens its gesture (so it keeps blocking the WebView's phantom contacts)
  but never moves the card for it. Mechanism: an attribute on the bar's element that `down()`
  reads with `closest()`; it is shared with part 5.

### 2. Hierarchy (`styles/media.css`, media card only)

Title 21 px / 700 on two lines; subtitle 14 px; label slightly dimmed; play/pause disc 76 px;
previous/next without disc background, 34 px icon, 62 px hit area. Values are the mockup's; the
budget check decides if the title must shrink.

### 3. Source named (`rendu/media.ts`)

Label `<room> · <app>`: the room as today; the app is `app_name` of the entity that carries
the title, else the declaration's `nom`. The "EN COURS" word goes. Separator and casing as the
current label (`cards/strings`).

### 4a. YouTube picture (new component `custom_components/youtube_miniature/`, `app/src/`)

- **Own component, not `home_desk` (my call, from the builder check):** `yt_dlp` is a pinned
  manifest `requirement`; if its install fails, only this component fails to load, never the
  screen configuration of the three tablets. Enabled by one `youtube_miniature:` line in
  `configuration.yaml`, which the hook reports and never writes (same rule as `vignette`).
- **Websocket command** `youtube_miniature/search` `{title, channel}` → `{url: string|null}`
  (identifiers in English, renamed before the first deploy; each text 1 to 512 code points,
  refused `invalid_format` otherwise). Runs `yt_dlp` in the executor: flat search of the first
  3 results for `"<title> <channel>"`, keeps the first whose title AND channel equal the request
  after normalisation; 10 s timeout, and yt-dlp's own `socket_timeout` of 8 s (the asyncio
  timeout stops the wait, not the executor thread). In-memory caches keyed by the normalised
  pair, 256 entries each, least recently used dropped: positive results, and negative ones for
  1 h. Returns `/api/youtube_miniature/<id>`. A lookup that FAILS (timeout, network, yt-dlp) is
  not a miss: it is refused with the error code `lookup_failed`, never answered as a miss; the
  same pair is refused that way without searching for 60 s (so a broken yt-dlp does not turn
  every redraw into a YouTube search), then searched again.
- **View** `/api/youtube_miniature/<id>`, `requires_auth = False` (my call): a `background-image`
  cannot send a token, and `vignette` re-requests without one. Its only gates, both tested:
  `id` must match `^[A-Za-z0-9_-]{11}$` and the only URL ever fetched is
  `https://i.ytimg.com/vi/<id>/hqdefault.jpg`, without following redirects (a 3xx is a 502),
  and only an `image/*` answer is served (anything else is a 502). Worst case: a LAN client makes HA fetch a public
  YouTube thumbnail. Served directly (480 × 360 needs no shrinking), NOT through `vignette`;
  `vignetter()` already returns non-HA-proxy paths unchanged, and the path is same-origin for
  the tones sampler.
- **App:** when the resolved source has no `affiche`, its `app_name` casefolds to `youtube`, and
  it has a title and a subtitle, the card asks once per pair (module cache), renders the tint
  meanwhile, and repaints when the URL arrives. `null`, `unknown_command` (component absent) or
  `invalid_format` keep the tint for the page's life, silently; any other error (`lookup_failed`
  included) keeps the tint and is asked again at the next render.

### 4b. Tint per app (`app/src/`, new small module)

Table keyed by casefolded `app_name`: YouTube, Netflix, Plex, Disney+, Prime Video, Spotify,
Canal+, Music Assistant at least. Each entry is one dark seed colour; text/primary/secondary are
derived by the same rules as a poster's tones so the contrast checks apply unchanged. Unknown
app: today's theme card.

### 5. Seek (`rendu/media.ts`)

When the entity carrying the progress supports `SEEK` (bit 2), the bar gets a thumb and the same
relative drag as part 1 (full width = full duration). While dragging, the elapsed/remaining
times show the target; ONE `media_seek` on release (no stream of seeks). Without `SEEK`: today's
bar, no thumb.

### 6. Blur 12 px (`poster-filter.ts`)

The blur constant goes from 24 to 12 px; the bleed follows its 3σ rule; tones are computed on
the new blur. The render check's stripes case decides whether the dimming covers it.

## Left to the builder

Exact sizes within the bounds above, the attribute name of part 1, the tint colours (they must
pass the contrast checks), test layout. Tests at least: relative-drag maths, tap = no call, swipe
not started from the bar or the progress, step-only travel, single seek on release, exact-match
normalisation (accents, CJK, case), id regex, cache negative TTL, component absent → tint, label with and without
`app_name`, tint lookup unknown app, render check green.
