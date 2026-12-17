"""`home_desk/ambient`: the Ambilight colours pushed to the tablets in cinema
mode, read from the TV client the core `philips_js` entry already holds.

The TV is faked at its client (`entry.runtime_data.api`), the one seam the
component reads; `haphilipsjs` is faked as a module because the test venv
does not install it (the core integration does, in production). Clients
connect as a NON-ADMIN user, like the tablets. Wire values are written
literally, never imported from `const`, so that a rename on the Python side
fails this file."""
import asyncio
import sys
import types

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import MATCH_ALL
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant.common import MockConfigEntry

from custom_components.home_desk import ambient
from custom_components.home_desk.const import DOMAIN

SUBSCRIBE = "home_desk/ambient"
TV = "media_player.tv_living_room"
GATE = "input_boolean.cinema"


class GeneralFailure(Exception):
    pass


class ConnectionFailure(GeneralFailure):
    pass


def _zones(left, top, right) -> dict:
    """The JointSpace `ambilight/measured` body: zone index -> pixel, keys as
    strings, in no particular order."""
    side = lambda colours: {str(i): {"r": r, "g": g, "b": b} for i, (r, g, b) in colours}
    return {"layer1": {"left": side(left), "top": side(top), "right": side(right), "bottom": {}}}


# Indices given out of order, and past 9, so that a string sort would fail.
BODY = _zones(
    left=[(2, (3, 3, 3)), (0, (1, 1, 1)), (1, (2, 2, 2))],
    top=[(10, (110, 0, 0)), (2, (12, 0, 0)), (0, (10, 0, 0)), (1, (11, 0, 0))],
    right=[(0, (0, 0, 200)), (1, (0, 0, 201)), (2, (0, 0, 202))],
)
FRAME = {
    "left": [[1, 1, 1], [2, 2, 2], [3, 3, 3]],
    "top": [[10, 0, 0], [11, 0, 0], [12, 0, 0], [110, 0, 0]],
    "right": [[0, 0, 200], [0, 0, 201], [0, 0, 202]],
}


class FakeTv:
    """The `PhilipsTV` client: `getAmbilightMeasured` and nothing else."""

    def __init__(self) -> None:
        self.calls = 0
        self.body: dict | None = BODY
        self.error: Exception | None = None

    async def getAmbilightMeasured(self):
        self.calls += 1
        if self.error is not None:
            raise self.error
        return self.body


@pytest.fixture(autouse=True)
def fast(monkeypatch):
    """A fake `haphilipsjs`, and the poll and retry periods shortened so that
    a test waits milliseconds, not seconds."""
    module = types.ModuleType("haphilipsjs")
    module.GeneralFailure = GeneralFailure
    module.ConnectionFailure = ConnectionFailure
    monkeypatch.setitem(sys.modules, "haphilipsjs", module)
    monkeypatch.setattr(ambient, "POLL_S", 0.005)
    monkeypatch.setattr(ambient, "RETRY_S", 0.02)


@pytest.fixture
async def tv(hass) -> FakeTv:
    """A loaded `philips_js` entry holding the fake client, and its media
    player in the entity registry."""
    entry = MockConfigEntry(domain="philips_js", title="TV")
    entry.add_to_hass(hass)
    entry.mock_state(hass, ConfigEntryState.LOADED)
    client = FakeTv()
    entry.runtime_data = types.SimpleNamespace(api=client)
    er.async_get(hass).async_get_or_create(
        "media_player", "philips_js", "tv-1", config_entry=entry,
        suggested_object_id="tv_living_room")
    yield client
    # Marked unloaded before the harness unloads every entry: unloading a
    # `philips_js` entry would import the real integration, absent here.
    entry.mock_state(hass, ConfigEntryState.NOT_LOADED)


@pytest.fixture
async def tablet(hass, hass_ws_client, hass_read_only_access_token, entree):
    assert await async_setup_component(hass, DOMAIN, {})
    return await hass_ws_client(hass, hass_read_only_access_token)


async def _subscribe(client, tv: str = TV) -> int:
    """Subscribes; the first event is the current frame, None when no poller
    runs: a tablet that subscribes again after a reconnection never keeps
    colours from an earlier session."""
    await client.send_json_auto_id({"type": SUBSCRIBE, "tv": tv, "while_on": GATE})
    result = await client.receive_json()
    assert result["success"] is True, result
    first = await _next(client)
    assert first == {"id": result["id"], "type": "event", "event": None}, first
    return result["id"]


async def _next(client, timeout: float = 1.0) -> dict:
    return await asyncio.wait_for(client.receive_json(), timeout)


async def _quiet(client, seconds: float = 0.1) -> None:
    """Nothing arrives on the socket for `seconds`."""
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(client.receive_json(), seconds)


async def test_no_poll_without_a_subscriber(hass, tv, tablet):
    hass.states.async_set(GATE, "on")
    await asyncio.sleep(0.1)
    assert tv.calls == 0


async def test_polls_only_while_the_gate_is_on(hass, tv, tablet):
    hass.states.async_set(GATE, "off")
    sub = await _subscribe(tablet)
    await _quiet(tablet)
    assert tv.calls == 0

    hass.states.async_set(GATE, "on")
    message = await _next(tablet)
    assert message == {"id": sub, "type": "event", "event": FRAME}

    hass.states.async_set(GATE, "off")
    # The colours of the session are taken back: the tablets must not keep them.
    assert (await _next(tablet))["event"] is None
    await asyncio.sleep(0.02)
    calls = tv.calls
    await asyncio.sleep(0.1)
    assert tv.calls == calls, "still polling with the gate off"


async def test_an_unchanged_frame_is_not_sent_again(hass, tv, tablet):
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet)
    assert (await _next(tablet))["event"] == FRAME
    await _quiet(tablet)
    assert tv.calls > 3, "the poller stopped instead of finding nothing new"

    tv.body = _zones(left=[(0, (9, 9, 9))], top=[], right=[])
    assert (await _next(tablet))["event"] == {"left": [[9, 9, 9]], "top": [], "right": []}


async def test_a_tv_that_does_not_answer_sends_one_null_and_logs_no_error(hass, tv, tablet, caplog):
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet)
    assert (await _next(tablet))["event"] == FRAME

    tv.error = ConnectionFailure("TV off")
    assert (await _next(tablet))["event"] is None
    await _quiet(tablet, 0.15)
    assert not [r for r in caplog.records if r.levelname in ("WARNING", "ERROR")]

    tv.error = None
    assert (await _next(tablet))["event"] == FRAME


async def test_an_empty_answer_is_a_dark_tv(hass, tv, tablet):
    """`getReq` gives None on any status but 200 (and {} on an ignored body)."""
    tv.body = None
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet)
    await _quiet(tablet)
    assert tv.calls > 0
    tv.body = BODY


async def test_a_tv_unknown_to_philips_js_sends_null_and_polls_nothing(hass, tv, tablet):
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet, tv="media_player.somewhere_else")
    await _quiet(tablet)
    assert tv.calls == 0


async def test_unsubscribing_stops_the_poll(hass, tv, tablet):
    hass.states.async_set(GATE, "on")
    sub = await _subscribe(tablet)
    await _next(tablet)
    await tablet.send_json_auto_id({"type": "unsubscribe_events", "subscription": sub})
    while (await _next(tablet))["type"] != "result":
        pass
    await asyncio.sleep(0.02)
    calls = tv.calls
    await asyncio.sleep(0.1)
    assert tv.calls == calls


async def test_two_tablets_share_one_poller(hass, tv, tablet, hass_ws_client, hass_read_only_access_token):
    other = await hass_ws_client(hass, hass_read_only_access_token)
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet)
    assert (await _next(tablet))["event"] == FRAME
    await other.send_json_auto_id({"type": SUBSCRIBE, "tv": TV, "while_on": GATE})
    assert (await _next(other))["success"] is True
    assert (await _next(other))["event"] == FRAME
    before = tv.calls
    await asyncio.sleep(0.1)
    # One poller at POLL_S gives about 20 calls in 0.1 s; two would give twice that.
    assert tv.calls - before <= 0.1 / ambient.POLL_S + 2


async def test_frames_write_no_state_and_fire_no_event(hass, tv, tablet):
    hass.states.async_set(GATE, "on")
    await hass.async_block_till_done()
    fired = []
    hass.bus.async_listen(MATCH_ALL, fired.append)
    await _subscribe(tablet)
    await _next(tablet)
    tv.body = _zones(left=[(0, (5, 5, 5))], top=[], right=[])
    await _next(tablet)
    assert [e.event_type for e in fired] == []


async def test_unloading_the_entry_stops_the_poll(hass, tv, tablet, entree):
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet)
    await _next(tablet)
    assert await hass.config_entries.async_unload(entree.entry_id)
    await asyncio.sleep(0.02)
    calls = tv.calls
    await asyncio.sleep(0.1)
    assert tv.calls == calls


async def test_a_late_subscriber_is_sent_the_current_frame(hass, tv, tablet, hass_ws_client,
                                                           hass_read_only_access_token):
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet)
    assert (await _next(tablet))["event"] == FRAME
    other = await hass_ws_client(hass, hass_read_only_access_token)
    await other.send_json_auto_id({"type": SUBSCRIBE, "tv": TV, "while_on": GATE})
    assert (await _next(other))["success"] is True
    assert (await _next(other))["event"] == FRAME


async def test_a_poller_that_breaks_says_so_and_takes_its_colours_back(hass, tv, tablet, caplog):
    """A failure that is not the TV's (a bug) must not leave the tablets on
    the last colour for the rest of the film."""
    hass.states.async_set(GATE, "on")
    await _subscribe(tablet)
    assert (await _next(tablet))["event"] == FRAME
    tv.error = RuntimeError("unexpected")
    assert (await _next(tablet))["event"] is None
    await hass.async_block_till_done()
    assert any(r.levelname == "ERROR" and "unexpected" in r.getMessage() + str(r.exc_info)
               for r in caplog.records)
    calls = tv.calls
    await asyncio.sleep(0.1)
    assert tv.calls == calls
