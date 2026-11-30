# Media card UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lighter, clearer media card: sliding volume bar, sliding seek, stronger hierarchy, source named, YouTube picture or per-app tint, 12 px blur.

**Architecture:** App changes stay inside the media card (`rendu/media*.ts`, `styles/media.css`) plus one shared primitive (relative slide on a bar) and one opt-out in the stack swipe. The YouTube lookup is a new, separate HA component `youtube_miniature` (websocket command + unauthenticated image view with strict gates) so its failure never touches `home_desk`.

**Tech Stack:** TypeScript + lit (app, vitest/jsdom), esbuild render checks (`app/outils`), Python HA custom component (pytest-homeassistant-custom-component), `yt_dlp`.

**Spec:** `docs/superpowers/specs/2026-11-30-carte-media-ux-design.md`

## Global Constraints

- Media card block height stays `blocCarte` = 264 px (`contrat/budget.json`); `app/outils/verifier-carte-media.mjs` auto-test must pass (text ≥ 5:1, icons ≥ 4.5:1).
- No veil/plate/pill behind text; no large-surface gradient; touch targets ≥ 62 px (bars ≥ 44 px tall).
- Relative drag only: full bar width = full scale; a tap never changes the value.
- Volume grid 5 % (`stepVolume`'s `GRID = 20`); `volume_set` at most every 150 ms while sliding, plus once on release; `PENDING_MS` kept.
- Seek: ONE `media_seek` on release; only when the progress entity has `SEEK` (bit 2).
- Text matching for YouTube: Unicode NFC + `casefold()` + whitespace collapse — no language-specific rule.
- `yt-dlp>=2026.07.04` (HA 2026.11.3 already ships 2026.07.04 for `media_extractor`; `>=` lets core's pin satisfy it).
- View `/api/youtube_miniature/<id>`: `requires_auth = False`, id `^[A-Za-z0-9_-]{11}$`, fetches only `https://i.ytimg.com/vi/<id>/hqdefault.jpg`.
- Code, comments, commits in English; no source file over 500 lines; `dist/` is versioned and rebuilt (`npm run build`) before the last commit.

## Review Focus

1. A phantom `pointerdown` (WebView, own pointer id) during a bar drag must not restart or double the drag, nor start a card swipe → tests in Task 1.
2. A release the WebView never delivers must not leave a bar drag open nor the pending level stuck → Task 1 (safety delay `DELAI_SECOURS_MS`) and Task 2.
3. A `lit` re-render between touch-down and release (clock tick, HA state) must not lose the drag → Task 1 (state per element, like `cardPress`).
4. A live stream (`media_duration` 0 or absent) must show no seek thumb and send no seek → Task 3.
5. App names and YouTube titles in CJK / RTL / with emoji: label renders `dir="auto"` unchanged; matching accepts full-width and accented text equal after NFC+casefold → Tasks 4 and 7.

---

### Task 1: Relative slide primitive and stack opt-out

**Files:**
- Create: `app/src/stack/slide-bar.ts`
- Modify: `app/src/stack/swipe.ts` (`down()`)
- Test: `app/tests/slide-bar.test.ts`, `app/tests/stack-swipe.test.ts`

**Interfaces:**
- Produces: `export const OWN_GESTURE_ATTR = 'data-own-gesture'`;
  `export function dragValue(start: number, dxPx: number, widthPx: number, step: number): number` (clamped to [0, 1], snapped to `step`, no float artefact; `widthPx <= 0` returns `start`);
  `export type SlideHandlers = CardPressHandlers` (same four handlers);
  `export function slideBar(o: { start: () => number; step: number; onMove(v: number): void; onEnd(v: number, moved: boolean): void }): SlideHandlers` — the bar element is `e.currentTarget`, its width read at touch-down; state kept in a `WeakMap<Element, …>` per element; one drag per element whatever the pointer id; nothing happens until travel ≥ `SEUIL_PX`; `onEnd(v, false)` on a tap; safety end after `DELAI_SECOURS_MS`.

- [ ] **Step 1: Write failing tests** — `dragValue(0.17, 311, 311, 0.05) === 1`, `dragValue(0.17, -400, 311, 0.05) === 0`, `dragValue(0.1, 15.55, 311, 0.05) === 0.15`, `dragValue(0.5, 10, 0, 0.05) === 0.5`; slideBar: tap calls `onEnd(start, false)` and never `onMove`; drag of +½ width calls `onMove` with start+0.5 and `onEnd(…, true)`; a second `pointerdown` (other pointer id) mid-drag changes nothing; handlers recreated between down and up (re-render) still finish the drag; no `pointerup` → `onEnd` after `DELAI_SECOURS_MS`. Stack: a horizontal drag starting inside an element carrying `data-own-gesture` never calls `onChange`/moves the card, and a phantom down elsewhere on the card during it is still swallowed.
- [ ] **Step 2: Run** `cd app && npx vitest run tests/slide-bar.test.ts tests/stack-swipe.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `slide-bar.ts`; in `swipe.ts` `down()`, when `(e.target as Element).closest('[data-own-gesture]')` open the gesture with `phase: 'dropped'` (keeps the one-contact lock, never moves).
- [ ] **Step 4: Run** the same command — expect PASS; then `npx vitest run` — all green.
- [ ] **Step 5: Commit** `feat(stack): a relative slide on a bar that owns its gesture`

### Task 2: Volume bar

**Files:**
- Modify: `app/src/rendu/media-volume.ts`, `app/src/styles/media.css`
- Test: `app/tests/media-volume.test.ts`, `app/tests/carte-media.test.ts`

**Interfaces:**
- Consumes: `slideBar`, `dragValue`, `OWN_GESTURE_ATTR` (Task 1).
- Produces: `volumeRow(v, act, repaint)` unchanged signature; `stepVolume`, `PENDING_MS` kept exported. `holdRepeat` stays (other users) — remove its import here only.

- [ ] **Step 1: Update tests** — settable: row has a speaker icon, `.media-vol-piste` with fill and thumb at `--niveau`, percentage text; drag +¼ width from 0.17 shows 0.40 at once (pending), sends `volume_set` at most once per 150 ms and once on release with the final value; tap sends nothing; echo of an intermediate value does not move the shown level back; refused change falls back after `PENDING_MS`. Step-only: no fill/thumb/percentage; travel of 3/20 width sends 3 `volume_up`; −2/20 sends 2 `volume_down`. Delete the `−`/`+` disc tests (`stepper`, hold) that no longer apply; keep `stepVolume` and `holdRepeat` suites.
- [ ] **Step 2: Run** `cd app && npx vitest run tests/media-volume.test.ts tests/carte-media.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the row: `<div class="media-volume" data-own-gesture style="--niveau:…">` speaker icon (`icone('volume')`, add to `rendu/icones` if absent), track (8 px visible, row ≥ 44 px, `touch-action: none`), thumb 20 px, `.media-niveau-texte` right. Throttle with an injectable clock defaulting to `Date.now` (150 ms).
- [ ] **Step 4: Run** the tests — PASS; full `npx vitest run` — green.
- [ ] **Step 5: Commit** `feat(media): set the volume by sliding a thin bar`

### Task 3: Seek by sliding the progress bar

**Files:**
- Modify: `app/src/media.ts` (`CAP`, `SourceResolue.progression`), `app/src/rendu/media.ts` (`progressRow`)
- Test: `app/tests/media.test.ts`, `app/tests/carte-media.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `CAP.SEEK = 2`; `progression` gains `entite: string` and `peutChercher: boolean` (`SEEK` bit on the entity that carries the progress AND `duree > 0`).

- [ ] **Step 1: Write failing tests** — resolution: Plex-like entity with bit 2 → `peutChercher: true`, `entite` = that entity (not the transport one); no bit 2 → false. Card: with `peutChercher`, row has `data-own-gesture` and a thumb; drag +½ width over a 245 s track at 61 s shows target times while dragging (elapsed `3:23`) and sends exactly one `media_seek` `{seek_position: 183}` on release (rounded seconds); tap sends nothing; without `peutChercher` no thumb, no `data-own-gesture`. Per-second tick does not overwrite the target times while dragging.
- [ ] **Step 2: Run** `cd app && npx vitest run tests/media.test.ts tests/carte-media.test.ts` — FAIL.
- [ ] **Step 3: Implement**; the tick guard reads a `data-glisse` flag the row sets during a drag.
- [ ] **Step 4: Run** — PASS; full suite green.
- [ ] **Step 5: Commit** `feat(media): seek by sliding the progress bar`

### Task 4: Hierarchy and source label

**Files:**
- Modify: `app/src/media.ts` (`SourceResolue.appli?: string`), `app/src/rendu/media.ts` (label), `app/src/styles/media.css`, `app/src/cards/strings.ts` (drop `mediaPlaying` if unused)
- Test: `app/tests/media.test.ts`, `app/tests/carte-media.test.ts`

**Interfaces:**
- Produces: `appli` = `app_name` of the first usable entity of `decl.titre` that has one; label = `` `${piece}${S.separator}${appli ?? nom}` `` when `piece`, else `appli ?? nom`.

- [ ] **Step 1: Write failing tests** — label `Salon · YouTube` with `app_name`, `Salon · Musique` without, `夜のリビング · YouTube` unchanged (CJK passes through); the play/pause slot is the only `.disque.primaire`; previous/next carry a class that the stylesheet renders without background.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** + CSS scoped to `.carte.media`: title 21 px/700 two lines, subtitle 14 px, label opacity .8, primary disc 76 px, prev/next transparent with `--mc-text` icon 34 px in a 62 px hit area.
- [ ] **Step 4: Run** vitest — PASS; then `cd app && node outils/mesurer-carte-media.mjs` → worst case ≤ 264 px, and `node outils/verifier-rendu.mjs --auto-test` → media card auto-test passed. If the title overflows the budget, reduce its size, never the budget.
- [ ] **Step 5: Commit** `feat(media): a clearer hierarchy and the source named in the label`

### Task 5: Per-app tint and 12 px blur

**Files:**
- Create: `app/src/app-tints.ts`
- Modify: `app/src/rendu/card-frame.ts` (`CardBackground` + style), `app/src/rendu/media.ts` (background choice), `app/src/poster-filter.ts` (24 → 12)
- Test: `app/tests/app-tints.test.ts`, `app/tests/carte-media.test.ts`

**Interfaces:**
- Produces: `export function tintFor(appli: string | undefined): string | undefined` (seed hex, key = `appli.normalize('NFC').toLowerCase()` → table, at least `youtube`, `netflix`, `plex`, `disney+`, `prime video`, `spotify`, `canal+`, `music assistant`); `export function tintTones(seed: string): CardTones` = `tonesOver(TonalPalette.fromHueAndChroma(hue, max(chroma, 36)), <1×1 rgba of seed>, 1, [{x:0,y:0,w:1,h:1}])`; `CardBackground` gains `{ kind: 'tint'; color: string; tones: CardTones }` painted as `background-color` + the same `--mc-*` variables as an image.

- [ ] **Step 1: Write failing tests** — every table seed gives `tintTones(seed).worstContrast >= 5`; `tintFor('YouTube') === tintFor('youtube')`; unknown app → `undefined`; card with no `affiche` and `appli: 'YouTube'` renders `kind: 'tint'`, with an unknown app renders `kind: 'theme'`; `POSTER_BLEED_PX === 36`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; dark seeds (tone ≈ 15–20 of the brand hue).
- [ ] **Step 4: Run** vitest — PASS; `node outils/verifier-rendu.mjs --auto-test` → media auto-test passed on the five posters with blur 12 (if `rayures` fails, the dimming must fix it — never raise the blur back without telling the owner).
- [ ] **Step 5: Commit** `feat(media): tint a pictureless card by app, blur the poster less`

### Task 6: Component `youtube_miniature`

**Files:**
- Create: `custom_components/youtube_miniature/{__init__.py,const.py,search.py,view.py,manifest.json}`
- Modify: `hooks/install.py` (`OWNED_TREES`, declaration check), `tests/test_install_hook.py`, `tests/test_dist_portable.py` (scan the new tree), `tests/composant/conftest.py` only if the harness needs it
- Test: `tests/composant/test_youtube_miniature.py`

**Interfaces:**
- Produces: WS `{"type": "youtube_miniature/search", "title": str, "channel": str}` (renamed from `rechercher`/`titre`/`chaine` in the final fix wave, before the first deploy) → `{"url": "/api/youtube_miniature/<id>"}`, `{"url": None}`, or the error `lookup_failed`; view `GET /api/youtube_miniature/<id>` → `image/jpeg` or 400 (bad id) / 502 (upstream). `search.normalise(s: str) -> str`; `search.choose(entries: list[dict], title: str, channel: str) -> str | None` (first entry whose `title` and `channel` (fallback `uploader`) equal after `normalise`); `search.lookup(title, channel) -> str | None` calls `yt_dlp.YoutubeDL({'extract_flat': True, 'quiet': True, 'skip_download': True, 'socket_timeout': 8}).extract_info(f'ytsearch3:{title} {channel}', download=False)`.

- [ ] **Step 1: Write failing tests** — `normalise('  Ｄoc Seven ') == normalise('doc seven')`; NFC: `'é'` composed vs decomposed equal; `choose` skips a same-title other-channel entry and returns `None` when nothing matches; WS: mocked `lookup` → URL; second identical call served from cache (lookup called once); a miss is cached and retried after 1 h (frozen clock); `lookup` raising → `{"url": None}`, logged at debug, no exception to the client; view: id `abc` → 400, id with `/` → 400, valid id → fetches exactly `https://i.ytimg.com/vi/<id>/hqdefault.jpg` (aioclient_mock) and returns its bytes; hook: deploys the tree and reports a missing `youtube_miniature:` line without writing it.
- [ ] **Step 2: Run** `make test-composant` and `make test` — FAIL.
- [ ] **Step 3: Implement**; `manifest.json`: `"requirements": ["yt-dlp>=2026.07.04"]`, `"dependencies": ["http", "websocket_api"]`, `"iot_class": "cloud_polling"`; lookup in `hass.async_add_executor_job` with `asyncio.timeout(10)`.
- [ ] **Step 4: Run** both targets — PASS.
- [ ] **Step 5: Commit** `feat(youtube_miniature): find a YouTube thumbnail from title and channel`

### Task 7: The card asks for the YouTube picture

**Files:**
- Create: `app/src/youtube-thumb.ts`
- Modify: `app/src/boot/wiring.ts`, `app/src/rendu/media.ts`
- Test: `app/tests/youtube-thumb.test.ts`, `app/tests/carte-media.test.ts`

**Interfaces:**
- Consumes: Task 6 command; Task 5 tint; `appli` (Task 4).
- Produces: `brancherMiniature(cx: Pick<ConnexionLike,'envoyerCommande'>, repaint: () => void): void`; `miniatureFor(appli, titre, sousTitre): string | undefined` — sync, returns a cached URL, otherwise starts ONE request per pair and returns `undefined`.

- [ ] **Step 1: Write failing tests** — no request unless `appli` casefolds to `youtube`, `affiche` absent, title and subtitle present; one request per pair across renders; resolved URL → repaint called once and next render shows `kind: 'image'` with that URL; `{url: null}`, rejection, or `RefusHA('unknown_command')` → stays tinted, never retried for that pair in the session; CJK title passes through untouched.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; wire in `wiring.ts` next to `brancherMedia` with `s.cx` and `s.dessiner`.
- [ ] **Step 4: Run** vitest — PASS.
- [ ] **Step 5: Commit** `feat(media): show the YouTube thumbnail when the player gives none`

### Task 8: Build, full checks, docs

**Files:**
- Modify: `dist/` (rebuilt), `CLAUDE.md` (index line: media card UX + `youtube_miniature`), `nivuus-package.yaml` (comment: the new component's requirement)

- [ ] **Step 1:** `cd app && npm run build` — no error.
- [ ] **Step 2:** `make test && make test-app && make test-composant` — all green; `cd app && node outils/verifier-rendu.mjs --auto-test` — passed; `node outils/verifier-pile.mjs` — passed.
- [ ] **Step 3:** Render the card on the five test posters and on a YouTube thumbnail into `/media/backup/maquettes-carte-media-2026-11-30/apres/` for the owner (throwaway script, not committed).
- [ ] **Step 4: Commit** `build: rebuild dist for the media card UX`

Deployment (after review and merge, not part of this plan): add `youtube_miniature:` to `configuration.yaml` with the owner's go, then `nivuus update home-desk` and restart HA once for the new component.
