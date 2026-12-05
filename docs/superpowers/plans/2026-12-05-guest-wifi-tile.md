# Guest Wi-Fi Tile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Guest Wi-Fi" tile in "Toute la maison" on the three tablets opens a QR code that joins the guest network, fed by the agent from hostapd's own file.

**Architecture:** The mqtt agent derives the guest network (BSS on `GUEST_BRIDGE`) from the hostapd files and publishes one HA sensor, `sensor.nivuus_guest_wifi`, whose attributes carry the join data; it removes the sensor when there is no single guest SSID. home-desk adds a `#wifi-invites` sub-view that builds the `WIFI:` payload, encodes it with `uqr`, and renders the matrix as an SVG path; a new contract field `masquesMaison` lets the kitchen hide "Rideau cuisine".

**Tech Stack:** mqtt: TypeScript, Jest. home-desk: TypeScript, Lit, Vitest, `uqr` 0.1.3 (zero dependency, Nayuki algorithm, UTF-8 byte mode via `toUtf8ByteArray`, checked in its `dist/index.mjs`); integration: Python, voluptuous, pytest-homeassistant (`make test-composant`).

**Spec:** `docs/superpowers/specs/2026-12-05-guest-wifi-tile-design.md` (this repository).

**Repositories and branches:**
- Tasks 1–2: `nivuus/mqtt`, new worktree from `origin/main`, branch `feat/guest-wifi-join`.
- Tasks 3–6: `nivuus/home-desk`, worktree `/root/work/home-desk-guest-wifi`, branch `feat/guest-wifi-tile` (spec already committed there).
- Task 7: live host, with the owner present.

## Global Constraints

- The main network's passphrase is never published; only the guest network's, only on `hostapd_manager/guest/attributes`.
- Guest bridge = the existing `GUEST_BRIDGE` constant (`src/features/network/lanBridges.ts`); no second literal.
- HA entity id of the new sensor: `sensor.nivuus_guest_wifi` (fixed in discovery, see Task 2).
- QR payload: `WIFI:T:<WPA|nopass>;S:<ssid>;P:<password>;H:true;;`, `H` only when hidden, `P` omitted for `nopass`; `\ ; , : "` escaped with a backslash; encoded as UTF-8 bytes.
- Overlay closes on a tap anywhere, after `RETOUR_WIFI_MS = 120_000` without a touch, and on any hash change.
- Every user-facing string goes through `app/src/i18n/` (fr and en catalogs, same keys).
- No CDN: `uqr` is bundled into `dist/` by rollup; `dist/` is rebuilt and committed.
- Every "Toute la maison" view holds at most 10 tiles (kitchen: 9 common + Scanner + Wi-Fi − Rideau cuisine).
- No source file over 500 lines.
- Commits and PR titles: conventional, English. `main` is protected on `mqtt`: PR + squash.

## Review Focus

1. SSID or password containing `;`, `:`, `\`, `,` or `"` → the phone must join the right network (escaping tested in Task 3).
2. Guest network deleted or a second guest SSID added from HA → the retained attributes topic must be cleared, no stale passphrase left on the broker (tested in Task 1).
3. Agent offline or sensor missing → the tile stays, named and inert; opening `#wifi-invites` by a leftover hash renders nothing broken and returns home (tested in Task 4).
4. A UI edit of the kitchen sub-entry → `masquesMaison` survives (tested in Task 6).
5. `masquesMaison` naming an entity that is not in the list → ignored, no crash (tested in Task 5).

---

### Task 1: Agent derives and publishes the guest join data

**Files:**
- Create: `src/features/wifi/guestJoin.ts`
- Modify: `src/features/wifi/hostapdConfigText.ts` (`NetworkConfig.hidden`, parsed from `ignore_broadcast_ssid`), `src/features/wifi/hostapdEntities.ts` (`guestEntity`), `src/features/wifi/HostapdManager.ts` (`publishGuestJoin`, called at the end of `publishNetworkStates`)
- Test: `src/features/wifi/__tests__/guestJoin.test.ts`, `src/features/wifi/__tests__/HostapdManager.secrets.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface GuestJoin { ssid: string; password: string; security: 'WPA' | 'nopass'; hidden: boolean }
  export type GuestJoinResult = { ok: true; join: GuestJoin } | { ok: false; reason: 'none' | 'ambiguous' };
  export function guestJoinInfo(networks: Iterable<NetworkConfig>, guestBridge: string): GuestJoinResult;
  export function guestEntity(feature: string, topic: (p: string) => string): EntitySpec; // objectId 'guest_wifi'
  ```
  MQTT: state `hostapd_manager/guest/state` = SSID; attributes `hostapd_manager/guest/attributes` = `{ssid,password,security,hidden}`; both retained.

- [ ] **Step 1: Write the failing pure tests** in `guestJoin.test.ts`:
  - `one guest SSID on both radios is one network` → `{ok:true, join:{ssid:'guests', password:'g', security:'WPA', hidden:false}}`
  - `WPA2/WPA3 mixed maps to WPA`, `Open maps to nopass with an empty password`
  - `ignore_broadcast_ssid=1 sets hidden` (parse test in `hostapdConfigText.test.ts` too)
  - `no BSS on the guest bridge` → `{ok:false, reason:'none'}`
  - `two different SSIDs on the guest bridge` → `{ok:false, reason:'ambiguous'}`
  - `a network on another bridge is never returned`
- [ ] **Step 2: Run** `npx jest src/features/wifi/__tests__/guestJoin.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `guestJoinInfo` and `NetworkConfig.hidden` (`ignore_broadcast_ssid` present and not `0`).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Update the secrets test** (`HostapdManager.secrets.test.ts`). The first case becomes:
  - `HOME_SECRET` appears in no published payload;
  - `GUEST_SECRET` appears ONLY in payloads on `TOPIC('guest/attributes')`, all retained, last one `{"ssid":"guests","password":"guest-secret-27","security":"WPA","hidden":false}`;
  - a discovery payload exists for unique id `nivuus_hostapd_manager_guest_wifi` with `default_entity_id: 'sensor.nivuus_guest_wifi'`.
  New case `adding a second guest SSID withdraws the guest entity and clears its retained data`: after the existing "party" add-network sequence on `publicBridge`, the last message on the discovery topic and on `TOPIC('guest/attributes')` is the empty retained payload, and `party-secret-91` appears nowhere.
- [ ] **Step 6: Run** `npx jest src/features/wifi` → FAIL on the new assertions.
- [ ] **Step 7: Implement** `guestEntity` (sensor, name `Network WiFi Guest`, `state_topic: <feature>/guest/state`, `json_attributes_topic: <feature>/guest/attributes`, `icon: mdi:wifi-star`, `default_entity_id: 'sensor.nivuus_guest_wifi'`; check the current HA MQTT discovery docs for `default_entity_id` before relying on it, the field replaced `object_id` in 2025.10) and `publishGuestJoin()`: on `ok` publish discovery (once), state and attributes retained; otherwise `removeEntityDiscovery('sensor','guest_wifi')`, publish `''` retained on both guest topics, and `logger.warn` the reason once per change.
- [ ] **Step 8: Run** `npm test` → PASS (Jest and dashboard suites).
- [ ] **Step 9: Commit** `feat(wifi): publish the guest network's join data for the wall tablets`

### Task 2: Agent docs and PR

**Files:**
- Modify: `docs/claude/command-security.md` (section 3: the one exception and why: the guest passphrase is handed out on a wall; still never the main one), `ENTITIES.md` (new sensor, its topics, and the recorder exclusion it needs), `src/features/wifi/HostapdManager.ts` header comment (passphrases write-only, except the guest join data).

- [ ] **Step 1:** Edit the three texts.
- [ ] **Step 2:** `npm run build && npm test` → PASS.
- [ ] **Step 3: Commit** `docs(wifi): record the guest join data exception`, push over HTTPS, open the PR (`feat(wifi): guest Wi-Fi join data for the wall tablets`), wait for green CI, squash-merge.

### Task 3: QR payload and matrix (home-desk)

**Files:**
- Create: `app/src/wifi-qr.ts`
- Modify: `app/package.json` (`dependencies.uqr: "0.1.3"`, `devDependencies.jsqr` for the round-trip test only)
- Test: `app/tests/wifi-qr.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface GuestJoin { ssid: string; password: string; security: 'WPA' | 'nopass'; hidden: boolean }
  export function joinFromAttributes(attrs: Record<string, unknown> | undefined): GuestJoin | null; // null if ssid missing/empty or security unknown
  export function wifiQrPayload(j: GuestJoin): string;
  export function qrPath(payload: string): { size: number; d: string }; // uqr encode, border 4, ecc 'M'; one SVG path, 1 unit per module
  ```

- [ ] **Step 1: Write the failing tests:**
  - `wifiQrPayload({ssid:'🍿 Invités',password:'a;b:c',security:'WPA',hidden:false})` === `'WIFI:T:WPA;S:🍿 Invités;P:a\\;b\\:c;;'`
  - escaping of `\`, `,`, `"` in both fields
  - `nopass` omits `P:`; `hidden:true` adds `H:true;`
  - `joinFromAttributes` returns `null` for `undefined`, `{}`, `{ssid:''}`, `{ssid:'x',security:'WEP'}`
  - round trip: `qrPath(payload)` rasterised to an RGBA buffer and decoded by `jsqr` gives the exact payload bytes, emoji and accent included
- [ ] **Step 2: Run** `cd app && npx vitest run tests/wifi-qr.test.ts` → FAIL.
- [ ] **Step 3: Implement** the four functions; `npm install` to lock both packages.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(wifi): build the guest Wi-Fi QR payload and matrix`

### Task 4: The `#wifi-invites` sub-view

**Files:**
- Create: `app/src/rendu/wifi-invites.ts`, `app/src/styles/wifi.css`
- Modify: `app/src/boot/subviews.ts` (paint branch), `app/src/boot/wiring.ts` (`isSubView` gains `#wifi-invites`; delay `RETOUR_WIFI_MS` for it), `app/src/boot/constants.ts` (`RETOUR_WIFI_MS = 120_000`), `app/src/rendu/icones.ts` (`wifi` icon, 24×24 grid, same stroke), `app/src/i18n/fr.ts`, `app/src/i18n/en.ts`
- Test: `app/tests/wifi-invites.test.ts`

**Interfaces:**
- Consumes: Task 3 (`joinFromAttributes`, `wifiQrPayload`, `qrPath`).
- Produces: `export function rendreWifiInvites(etat: Etat, entite: string): TemplateResult` with root `data-mvt="vue:wifi-invites"`; i18n keys `guestWifi.tile`, `guestWifi.absent`, `guestWifi.scan`, `guestWifi.network`, `guestWifi.password`.
  fr: `Wi-Fi invités`, `Wi-Fi invités indisponible`, `Scannez pour vous connecter`, `Réseau`, `Mot de passe`. en: `Guest Wi-Fi`, `Guest Wi-Fi unavailable`, `Scan to connect`, `Network`, `Password`.

- [ ] **Step 1: Write the failing tests:**
  - with `sensor.nivuus_guest_wifi` holding valid attributes: one `svg path`, text contains the SSID and the password
  - a `pointerdown` on the root sets `location.hash` to `''`
  - with the sensor absent or `unavailable`: no QR, no password in the DOM, and the render sets nothing but a return home (hash `''`)
  - the night screen engaging while `#wifi-invites` is open returns the hash to `''` (find where `boot/` switches to `rendu/nuit.ts` and close the view there)
  - `RETOUR_WIFI_MS` is used for `#wifi-invites` (fake timer: still open at 119 s, home at 120 s); `#maison` keeps `RETOUR_MS`
- [ ] **Step 2: Run** `npx vitest run tests/wifi-invites.test.ts` → FAIL.
- [ ] **Step 3: Implement.** QR side = the shorter of the view's width and height minus the text block, square, `shape-rendering="crispEdges"`, white background with the quiet zone; tokens from `jetons.ts`.
- [ ] **Step 4: Run** `npm test` → PASS (whole app suite, motion marks included).
- [ ] **Step 5: Commit** `feat(wifi): full-screen guest Wi-Fi view with its QR code`

### Task 5: The tile and `masquesMaison` in the app

**Files:**
- Modify: `app/src/rendu/maison.ts` (`WIFI_INVITES` entry, render-time label from i18n, `masquesMaison` filter), `app/src/screen-types.ts` (`masquesMaison?: string[]` on `Ecran`), `contrat/ecran.schema.json` (`masquesMaison`: array of `$defs/entite`, optional), `contrat/cas-schema.json` (one valid and one invalid case), `app/tests/maison.test.ts`
- Run: `npm run contrats` (copies the icon list and schema; check `custom_components/home_desk/contrat/` is identical after)

**Interfaces:**
- Produces: `export const WIFI_INVITES: Bouton` = `{ libelle: '', icone: 'wifi', entite: 'sensor.nivuus_guest_wifi', vue: '#wifi-invites', absenceNommee: '' }`, compared by identity in `rendreMaison`, which fills `libelle` and `absenceNommee` from `t().guestWifi` at render (the language is known only after boot).

- [ ] **Step 1: Write the failing tests** in `maison.test.ts`:
  - `the Wi-Fi tile is last and named from the catalog` (fr and en)
  - `absent sensor: the tile stays, inert, with the absence label`
  - `masquesMaison hides only on the room that declares it` (kitchen without `Rideau cuisine`, salon with it)
  - `masquesMaison naming an unknown entity changes nothing`
  - budget test recomputed: the most loaded room counts 10 tiles and fits `ECRAN_PX`
  - the domains test now expects `sensor` too
- [ ] **Step 2: Run** `npx vitest run tests/maison.test.ts tests/cas-schema.test.ts tests/contrat-schema.test.ts` → FAIL.
- [ ] **Step 3: Implement**, apply the `masquesMaison` filter after the `aspirateurMaison` replacement and before `extrasMaison` is appended; set `masquesMaison: ['cover.rideau_cuisine']` on the kitchen in `app/src/ecran.ts` (repository default, mirrors the live sub-entry).
- [ ] **Step 4: Run** `npm test` → PASS; `npm run build` and commit the rebuilt `dist/`.
- [ ] **Step 5: Commit** `feat(home): guest Wi-Fi tile and per-tablet hidden tiles in the whole-house view`

### Task 6: `masquesMaison` in the integration

**Files:**
- Modify: `custom_components/home_desk/schema.py` (`vol.Optional("masquesMaison"): [ENTITE]`), `custom_components/home_desk/list_fields.py` (`"masquesMaison": Section(...)` with the same quartet as `listesTachesExtra`), `custom_components/home_desk/translations/fr.json` and `en.json` (menu label, step and element strings, mirroring `listesTachesExtra`), `tests/composant/conftest.py` (sample entity for the section)
- Test: `tests/composant/test_config_flow_listes.py`, `tests/composant/test_schema.py`

- [ ] **Step 1: Write the failing tests:**
  - section count goes from nine to ten and lists `masquesMaison`
  - add, then delete, an entity in `masquesMaison` through the options flow
  - editing another section of a sub-entry that holds `masquesMaison` keeps it unchanged
  - `cas-schema.json` cases pass under voluptuous as under ajv
- [ ] **Step 2: Run** `make test-composant` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `make test` → PASS (app, component, repository tests including `test_contrat_embarque.py` and `test_dist_a_jour.py`).
- [ ] **Step 5: Commit** `feat(integration): edit the hidden whole-house tiles from Home Assistant`, push, open the PR, green CI, squash-merge, release.

### Task 7: Live rollout (with the owner)

- [ ] **Step 1:** Back up `configuration.yaml`, add `sensor.nivuus_guest_wifi` to `recorder.exclude.entities`, `ha core check` equivalent (`check_config`), restart HA. Must happen before Step 2.
- [ ] **Step 1b:** In the broker's dynamic security config, check which roles can read `system_agent/+/hostapd_manager/guest/#`; restrict to the Home Assistant and agent accounts if any other can.
- [ ] **Step 2:** Build the agent `.deb` from merged `origin/main`, install with `dpkg -i` (the owner allows the exact command), check `sensor.nivuus_guest_wifi` = `🍿 Invités` with its attributes.
- [ ] **Step 3:** `nivuus update` for home-desk; reload the three tablets.
- [ ] **Step 4:** Back up `home_desk_ecrans.yaml`, add `cover.rideau_cuisine` to the kitchen's hidden tiles from the options flow.
- [ ] **Step 5:** Expose `sensor.nivuus_guest_wifi` to Assist; ask "c'est quoi le Wi-Fi des invités ?".
- [ ] **Step 6: Acceptance:** an iPhone and an Android join `🍿 Invités` by scanning each tablet; the view closes alone at 2 min; kitchen, salon and office show 10 tiles, no overflow; renaming the guest network from the Serveur dashboard changes the QR; `sqlite3 home-assistant_v2.db "select count(*) from states_meta where entity_id='sensor.nivuus_guest_wifi'"` → `0`.
