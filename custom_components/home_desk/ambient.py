"""The Ambilight colours, streamed to the tablets in cinema mode.

`home_desk/ambient` {"tv": <media_player>, "while_on": <entity>} is a
SUBSCRIPTION: while `while_on` is `on`, the TV's Ambilight zones are read
`1 / POLL_S` times a second and every frame that differs from the last one
is sent as one `event` message:

    {"left": [[r, g, b], ...], "top": [...], "right": [...]}

each side in zone order. `null` says there is no colour to show: the TV does
not answer (it is off), answers nothing, or `tv` is not a `philips_js`
player; it is sent once per outage, never repeated. A subscriber is first
sent the current frame (`null` when nothing is polled), and `null` again when
the poll stops (gate off, entry unloaded, a poller broken by a bug), so that
no tablet keeps the colours of a session that ended.

Nothing else carries the colours: no entity state (nothing reaches the
recorder), no bus event, no dispatcher signal. Every frame goes straight to
the subscribed sockets.

Both entity ids come from the tablet (the house's ids live in the app's
`ecran.ts`, never here): the component knows no entity of this house. The
gate is enforced HERE, not trusted to the tablet: a tablet cannot drop a
subscription on its own (`Connexion.abonner` replays them for the socket's
life), so the poll stops when the gate goes off, and when the last socket
that asked for it goes away.

The TV client is the one the core `philips_js` integration already holds
(`entry.runtime_data.api`, its coordinator's `PhilipsTV`): no credentials are
copied, no second pairing. It is found through the entity registry at every
poll, so an entry reloaded meanwhile is picked up. `ambilight/measured` is
read, not `processed`, which stays all zero on the living-room TV
(measured during the cinema trial, 2026-12-17).

House-wide, like `plus_tard.py`: ONE hub per Home Assistant run
(`hass.data`). The tablets' sockets outlive an entry reload and never
subscribe again, so the subscriptions live in the hub; the entry only lets
the pollers run (`async_start`) or stops them (`async_stop`)."""
from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass
import logging
import time
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import CALLBACK_TYPE, Event, EventStateChangedData, HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_state_change_event

from .const import DATA_AMBIENT, WS_AMBIENT

_LOGGER = logging.getLogger(__name__)

# 5 frames a second. The tablets cross from one frame to the next in a CSS
# transition as long as this period, so the colour moves continuously; a
# request takes ~45 ms (measured 2026-12-17), and a second client beside
# Ambilight Sync's 10 Hz poller was measured harmless (p95 59 ms, 0 error).
POLL_S = 0.2
# How long a TV that did not answer is left alone before the next try.
RETRY_S = 5.0
# The sides a frame carries, in the order the tablets lay them out.
SIDES = ("left", "top", "right")

Frame = dict[str, list[list[int]]] | None
Sender = Callable[[Frame], None]


@dataclass(frozen=True)
class _Subscriber:
    tv: str
    gate: str
    send: Sender


def frame_from(body: Any) -> Frame:
    """The frame of one `ambilight/measured` answer, or None when it carries
    no zone. Zones are ordered by their index read as a number (a string sort
    would put "10" before "2"); a channel outside 0..255 is clamped."""
    layer = body.get("layer1") if isinstance(body, dict) else None
    if not isinstance(layer, dict):
        return None

    def pixel(p: Any) -> list[int] | None:
        if not isinstance(p, dict) or not all(isinstance(p.get(c), int) for c in "rgb"):
            return None
        return [max(0, min(255, p[c])) for c in "rgb"]

    def side(zones: Any) -> list[list[int]]:
        if not isinstance(zones, dict):
            return []
        indexed = sorted((int(k), pixel(v)) for k, v in zones.items() if str(k).isdecimal())
        return [p for _, p in indexed if p is not None]

    frame = {name: side(layer.get(name)) for name in SIDES}
    return frame if any(frame.values()) else None


class AmbientHub:
    """The subscribers, grouped by TV, and one poller per TV whose gate is
    on for at least one of them."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._subscribers: list[_Subscriber] = []
        self._pollers: dict[str, asyncio.Task] = {}
        # The last frame each running poller sent, handed to a late subscriber.
        self._last: dict[str, Frame] = {}
        self._unsub_gates: CALLBACK_TYPE | None = None
        self.running = False

    @callback
    def subscribe(self, tv: str, gate: str, send: Sender) -> CALLBACK_TYPE:
        """Adds a subscriber; returns what removes it. The subscriber is
        sent the current frame at once (`None` when no poller runs or the TV
        gave none): the poller only sends what changes, and a tablet that
        subscribes again after a reconnection must not keep the colours of a
        session that ended meanwhile."""
        subscriber = _Subscriber(tv, gate, send)
        self._subscribers.append(subscriber)
        self._track_gates()
        send(self._last.get(tv))
        self._reconcile()

        @callback
        def _remove() -> None:
            self._subscribers.remove(subscriber)
            self._track_gates()
            self._reconcile()

        return _remove

    @callback
    def async_start(self) -> None:
        self.running = True
        self._reconcile()

    @callback
    def async_stop(self) -> None:
        self.running = False
        self._reconcile()

    @callback
    def _track_gates(self) -> None:
        if self._unsub_gates is not None:
            self._unsub_gates()
            self._unsub_gates = None
        gates = {s.gate for s in self._subscribers}
        if gates:
            self._unsub_gates = async_track_state_change_event(
                self._hass, gates, self._on_gate)

    @callback
    def _on_gate(self, _event: Event[EventStateChangedData]) -> None:
        self._reconcile()

    def _wanted(self) -> set[str]:
        if not self.running:
            return set()
        return {s.tv for s in self._subscribers
                if (state := self._hass.states.get(s.gate)) is not None and state.state == "on"}

    @callback
    def _reconcile(self) -> None:
        """Starts the pollers that are wanted and cancels the others."""
        wanted = self._wanted()
        for tv in [tv for tv in self._pollers if tv not in wanted]:
            self._pollers.pop(tv).cancel()
            self._take_back(tv)
        for tv in wanted - self._pollers.keys():
            task = self._hass.async_create_background_task(
                self._poll(tv), f"{DATA_AMBIENT} {tv}")
            self._pollers[tv] = task
            task.add_done_callback(lambda done, tv=tv: self._on_poller_done(tv, done))

    @callback
    def _take_back(self, tv: str) -> None:
        """Forgets the last frame of `tv` and tells its subscribers there is
        no colour any more, if they were shown one."""
        if self._last.pop(tv, None) is not None:
            self._send(tv, None)

    @callback
    def _on_poller_done(self, tv: str, task: asyncio.Task) -> None:
        """A poller only ends by being cancelled. Any other end is a bug: it is
        logged with its traceback, and the colours are taken back so that no
        tablet keeps the last one for the rest of the film."""
        if task.cancelled():
            return
        if self._pollers.get(tv) is task:
            del self._pollers[tv]
        _LOGGER.error("Ambilight stream of %s stopped", tv, exc_info=task.exception())
        self._take_back(tv)

    def _send(self, tv: str, frame: Frame) -> None:
        for subscriber in [s for s in self._subscribers if s.tv == tv]:
            subscriber.send(frame)

    def _client(self, tv: str) -> Any | None:
        """The `PhilipsTV` client behind the player `tv`, or None when `tv`
        is no player of a loaded `philips_js` entry."""
        entity = er.async_get(self._hass).async_get(tv)
        if entity is None or entity.platform != "philips_js" or entity.config_entry_id is None:
            return None
        entry = self._hass.config_entries.async_get_entry(entity.config_entry_id)
        if entry is None or entry.state is not ConfigEntryState.LOADED:
            return None
        return getattr(getattr(entry, "runtime_data", None), "api", None)

    async def _read(self, tv: str) -> Frame:
        """One frame, or None when the TV has none to give. Only the
        library's own failures (an unreachable or refusing TV) mean "no
        frame"; anything else is a bug and propagates."""
        client = self._client(tv)
        if client is None:
            return None
        # Imported here, not at module level: the library comes with the core
        # `philips_js` integration, and a client was just found, so it is there.
        from haphilipsjs import GeneralFailure  # noqa: PLC0415

        try:
            return frame_from(await client.getAmbilightMeasured())
        except GeneralFailure as err:
            _LOGGER.debug("Ambilight of %s not readable: %s", tv, err)
            return None

    async def _poll(self, tv: str) -> None:
        """Reads the TV until cancelled. A frame equal to the last one sent
        is not sent again; a TV without a frame is announced once (`None`),
        then left alone for RETRY_S between tries."""
        last = self._last.get(tv)
        while True:
            started = time.monotonic()
            frame = await self._read(tv)
            if frame != last:
                if frame is None:
                    _LOGGER.debug("Ambilight of %s gone dark, retrying every %s s", tv, RETRY_S)
                self._send(tv, frame)
                last = self._last[tv] = frame
            period = RETRY_S if frame is None else POLL_S
            await asyncio.sleep(max(0.0, period - (time.monotonic() - started)))


def get(hass: HomeAssistant) -> AmbientHub:
    """The run's hub, created on first use."""
    hub: AmbientHub | None = hass.data.get(DATA_AMBIENT)
    if hub is None:
        hub = hass.data[DATA_AMBIENT] = AmbientHub(hass)
    return hub


@websocket_api.websocket_command(
    {
        vol.Required("type"): WS_AMBIENT,
        vol.Required("tv"): cv.entity_id,
        vol.Required("while_on"): cv.entity_id,
    }
)
@callback
def ws_ambient(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """`home_desk/ambient`: the colour frames of `tv` while `while_on` is on.
    Stored in `connection.subscriptions`, so `unsubscribe_events` and the
    closing of the socket both remove it."""

    @callback
    def _send(frame: Frame) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], frame))

    # The result first: a poller starts eagerly, and its first frame must not
    # reach the tablet before the answer that names the subscription.
    connection.send_result(msg["id"])
    connection.subscriptions[msg["id"]] = get(hass).subscribe(msg["tv"], msg["while_on"], _send)
