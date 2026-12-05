# Guest Wi-Fi tile: a QR code on the three tablets

Date: 2026-12-05. Size: project, two repositories (`nivuus/mqtt` agent, `nivuus/home-desk`),
plus two hand edits on the live Home Assistant configuration.

## Intent

Guests join the Wi-Fi by scanning a QR code on a wall tablet (living room, office, kitchen) or
by having a resident share it from a phone. The tablets used to have that button: the old
Lovelace wall panel (`lovelace.wallpanel_bureau`, backups up to 2026-09-04) opened a
`custom:wifi-qrcode-card` popup "Scannez pour vous connecter". It was lost when the tablets
moved to the home-desk app and never came back. The owner wants it back.

Two facts changed since, and both shape this design:

- The guest network exists in its own right since 2026-12-05: SSID `🍿 Invités`, on the
  guest bridge (firewalld zone `public`), internet through the guest VPN, and casting allowed to
  the living-room Google TV stick only (`/root/work/wifi-invites-cast/`). The old popup showed
  the **main** network `mallanic`; the new tile must show the **guest** network, or the
  isolation set up that evening is pointless.
- Since the 2026-11-16 audit the agent never publishes a Wi-Fi passphrase
  (`mqtt: docs/claude/command-security.md`, section 3): every password entity's state is the
  retained `{"value":""}`. Copying the old card back would render a QR code with no password.

## Goals

1. A "Guest Wi-Fi" tile in the "Toute la maison" view of all three tablets.
2. Tapping it shows a QR code that joins the guest network, with the network name and the
   password in clear text under it (for a laptop that cannot scan).
3. The QR code follows the real configuration: rename the guest network or change its password
   (from the Serveur dashboard or by hand, then an agent restart), and the tile shows the new
   values without anyone touching the tablets.
4. The kitchen view does not grow: the kitchen hides its "Rideau cuisine" tile, which duplicates
   the "Rideau" control already on the kitchen home screen.

## Non-goals

- Hiding the guest SSID. Discussed and declined on 2026-12-05 (iPhone password sharing needs the
  network in the visible list; Apple advises against hidden networks for privacy). The QR
  payload still carries the hidden flag if the agent ever reports one, because it costs nothing.
- Any QR code for the main network.
- Changing the guest password from the tablet.

## Anti-goals (a failure even if it works)

- The main network's passphrase becoming readable anywhere it is not today.
- The guest passphrase written into Home Assistant's recorder database. (The voice assistant
  may read it out: see "Assistant" below. The recorder is the line, not every consumer of state.)
- The passphrase left on the wall: the overlay must not stay open unattended.
- The kitchen view overflowing (`#app` is `overflow: hidden`: an overflow is silent).
- A second copy of the passphrase that can drift from hostapd's (the reason for approach A below).
- A QR code that only works for an ASCII SSID. The live SSID has an emoji and an accent.

## Constraints

- The tablets talk to Home Assistant only (WebSocket), never to MQTT. Whatever the agent
  publishes reaches them as an HA entity.
- `dist/` is versioned and shipped by `git archive`; no CDN (home-desk `CLAUDE.md`). A QR
  library is bundled.
- No `entity_id` hard-coded outside the documented seams (home-desk `CLAUDE.md`):
  `TOUTE_LA_MAISON` in `rendu/maison.ts` is one of them and already holds house-wide entities.
- Every user-facing string goes through the i18n catalogs (`app/src/i18n/`); the persona rule
  "no language hard-coded" applies to the tile label, the overlay text and the absence label.
- Which bridge is the guests' has one source in the agent: the existing `GUEST_BRIDGE`
  constant (`src/features/network/lanBridges.ts`), already used by the DHCP reservations. No
  second literal.
- The "Toute la maison" grid is 2 columns of 76 px tiles with a 10 px gap. Today: salon and
  office 9 tiles (one empty slot), kitchen 10 (the "Scanner" extra). The kitchen has 53 px of
  margin (`app/tests/maison.test.ts`); an 11th tile would add a row of 86 px.

## Approaches

**Where the password comes from**

- **A (chosen by the owner):** the agent publishes the join data of the guest network only, as
  an HA entity. Single source of truth: hostapd's file. The main network stays write-only.
- B: the password is typed once into the tablets' configuration. Faster, but it drifts silently
  the day the guest password changes. Rejected for that reason.

**Where the button goes**

- **A (chosen by the owner):** a tile in the "Toute la maison" grid, like the others.
- B: split the "⌂ Retour" bar into "Retour | Wi-Fi invités". Zero height everywhere, but unlike
  the other tiles. Not chosen.

**Fitting the kitchen**

- **Hide one kitchen tile (chosen by the owner):** "Rideau cuisine", already on the kitchen
  home screen. Every tablet ends with 10 tiles, 5 full rows.
- Shrink every tile from 76 to 70 px. Not chosen.

## Design

### Part 1: the agent publishes the guest join data (`nivuus/mqtt`)

- **Which network.** A guest network is a BSS whose `bridge=` is `GUEST_BRIDGE`
  (`src/features/network/lanBridges.ts`). Deriving it from the firewalld zone was considered and
  dropped: `public` is also firewalld's shipped default zone, where a WAN interface on DHCP can
  land (installer docstring). The same SSID on both radios is one network. Exactly one guest SSID: publish it. None, or several
  different ones: publish nothing usable (the entity goes `unavailable`), and log why.
- **One new MQTT discovery entity** in the Wi-Fi feature (`hostapdEntities.ts`), a `sensor`
  whose state is the SSID and whose attributes carry `ssid`, `password`, `security` and
  `hidden`. `security` is what a Wi-Fi QR code needs: `WPA` for WPA2/WPA3-personal, including
  the live transition mode (`wpa=2`, `wpa_key_mgmt=WPA-PSK SAE`); `nopass` for an open
  network. The agent sends raw values; it does not build the `WIFI:` string (the tablet does,
  and owns the escaping).
- **When it is published.** At start-up and after every Wi-Fi change the agent applies (create,
  update, delete, rename), retained, like the other Wi-Fi states.
- **What does not change.** Every per-network password entity stays write-only, the main network
  included. `docs/claude/command-security.md` section 3 gains the one exception and its reason:
  the guest passphrase is meant to be handed out, it is shown on a wall.
- **Who can read the topic.** The broker runs per-client accounts (dynamic security, since
  2026-11-09). The builder checks that this retained topic is readable by the Home Assistant
  account and the agent only, and adds an ACL if it is not.

### Part 2: the tile and the overlay (`nivuus/home-desk`)

- **The tile.** A new entry at the end of `TOUTE_LA_MAISON` (`rendu/maison.ts`): Wi-Fi icon
  (add it to `rendu/icones.ts` if missing), label from the i18n catalogs ("Wi-Fi invités" /
  "Guest Wi-Fi"), entity = the agent's sensor. It is not a service call: pressing it opens the
  overlay. When the sensor is missing or `unavailable` the tile names its absence
  (`absenceNommee`, the existing rule "what names its absence is never filtered out") rather
  than disappearing. It is not `perso`: visible in guest mode (`input_boolean.mode_invites`),
  which is when it matters most.
- **The overlay.** Full screen over the current view:
  - a large QR code, as large as the shortest side of the screen allows with a quiet zone;
  - under it, the network name and the password in clear text;
  - it closes on a tap anywhere, after 2 minutes without a touch, and whenever the app leaves the
    view (night mode, screen off, navigation).
  Styling follows the app's tokens (`app/src/styles/`, `jetons.ts`) and its motion engine
  (`data-mvt` marks), like the other sub-views.
- **The QR payload.** `WIFI:T:<security>;S:<ssid>;P:<password>;H:true;;` (`H` only when
  hidden; `P` omitted for `nopass`), with `\`, `;`, `,`, `:` and `"` escaped by a backslash.
  The payload is encoded as UTF-8 bytes: the live SSID `🍿 Invités` must survive. Use a
  maintained QR library (search and check its current documentation first, per the working
  agreement), bundled into `dist/`, that encodes UTF-8 byte mode.
- **Per-tablet hiding.** A new optional field in the screen contract
  (`contrat/ecran.schema.json`), `masquesMaison`: a list of entity ids whose tile is removed
  from this tablet's "Toute la maison". It is the inverse of `extrasMaison` and is applied after
  the `aspirateurMaison` replacement. Additive: absent means hide nothing; `version` stays 2 if
  the contract allows additive fields (the builder checks how the integration validates it).
  The kitchen sets `masquesMaison: [cover.rideau_cuisine]`.
  It is editable from the Home Assistant options flow like `extrasMaison`
  (`custom_components/home_desk/list_sections.py`, `list_fields.py`, translations in every
  catalog), both because a contract field without a UI entry is recorded debt in this repo, and
  so that a UI edit of the kitchen sub-entry can never silently drop it (the tile would come
  back and the kitchen would overflow). The integration's copy of the contract
  (`custom_components/home_desk/contrat`) is updated with the app's.
- **Tests.** The height-budget test in `app/tests/maison.test.ts` is recomputed on the most
  loaded room after the change (10 tiles everywhere). New tests cover the payload escaping
  (including `;`, `:`, an emoji and an accent), the absence label, the overlay closing paths and
  `masquesMaison` (hides only on the room that declares it, ignores an unknown entity id).

### Assistant

Decided by the owner on 2026-12-05: the voice assistant (Assist, Bleuenn) **may** give the
guest password when asked ("what is the guest Wi-Fi?"). The sensor is therefore exposed to
Assist. Accepted consequence: the passphrase can appear in conversation logs, including the local
decision model's JSONL. Only the recorder exclusion stays.

### Part 3: live configuration (by hand, with the owner)

1. Exclude the new sensor from the recorder in the live `configuration.yaml`
   (`/opt/nivuus/home-manager/config`, `recorder.exclude`, like the `cpu_core_*` glob), then
   restart Home Assistant. This must be in place **before** the agent first publishes the
   sensor, or the passphrase lands in the database.
2. Deploy the agent (`.deb`, `dpkg -i`; the owner allows the exact command).
3. Release home-desk and install it with `nivuus update`.
4. Add `cover.rideau_cuisine` to the kitchen's `masquesMaison` from the options flow, keeping a
   `.backup-*` of `home_desk_ecrans.yaml` first.
5. Expose the new sensor to Assist, and check the assistant answers "what is the guest Wi-Fi?".

### Acceptance, on the real devices

- An iPhone (camera app) and an Android phone each scan the code on a tablet and join
  `🍿 Invités` without typing anything.
- The overlay closes by itself after 2 minutes.
- The kitchen's "Toute la maison" shows 10 tiles and no overflow; salon and office show 10.
- Renaming the guest network from the Serveur dashboard updates the tile's QR code.
- `SELECT` in the recorder database finds no row for the new sensor.

## Left to the builder

- The QR library, after checking current docs and bundle size.
- The entity's object id and name, following the Wi-Fi feature's naming.
- How the overlay is mounted (sub-view or layer), within the existing view and motion patterns.
- The exact absence label wording in each catalog.
