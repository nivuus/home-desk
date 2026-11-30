"""`youtube_miniature`: a YouTube thumbnail found from a title and a channel.

The network is never reached: the websocket tests patch `search.lookup`, the
`lookup` test injects a fake `yt_dlp` module, and the view tests answer
through `aioclient_mock`. The venv has no real `yt_dlp` at all, so every
setup here also proves that the component imports without it.
"""
from __future__ import annotations

import asyncio
import logging
import sys
import types
import unicodedata
from datetime import timedelta
from unittest.mock import patch

import pytest
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

from custom_components.youtube_miniature import search
from custom_components.youtube_miniature.const import (
    CACHE_SIZE,
    DOMAIN,
    ERROR_LOOKUP_FAILED,
    FAILURE_COOLDOWN,
    LOOKUP_TIMEOUT_S,
    MAX_TEXT_LENGTH,
    SOCKET_TIMEOUT_S,
    WS_SEARCH,
)

VIDEO_ID = "3_M9rrb_Cl4"
THUMBNAIL = f"https://i.ytimg.com/vi/{VIDEO_ID}/hqdefault.jpg"
JPEG = {"Content-Type": "image/jpeg"}


# --- search.normalise / search.choose ---------------------------------------


def test_normalise_folds_full_width_case_and_spaces():
    assert search.normalise("  Ｄoc   Seven ") == search.normalise("doc seven")


def test_normalise_composed_and_decomposed_accents_are_equal():
    composed = unicodedata.normalize("NFC", "é")
    decomposed = unicodedata.normalize("NFD", "é")
    assert composed != decomposed
    assert search.normalise(composed) == search.normalise(decomposed)


def test_normalise_keeps_non_latin_scripts():
    assert search.normalise("  東京  ニュース ") == "東京 ニュース"
    assert search.normalise("أخبار  اليوم") == "أخبار اليوم"


def test_choose_skips_a_same_title_on_another_channel():
    entries = [
        {"id": "aaaaaaaaaaa", "title": "Same Title", "channel": "Copycat"},
        {"id": VIDEO_ID, "title": "same  title", "channel": "Doc Seven"},
    ]
    assert search.choose(entries, "Same Title", "DOC SEVEN") == VIDEO_ID


def test_choose_falls_back_to_uploader():
    entries = [{"id": VIDEO_ID, "title": "T", "uploader": "Doc Seven"}]
    assert search.choose(entries, "T", "Doc Seven") == VIDEO_ID


def test_choose_returns_none_when_nothing_matches():
    entries = [{"id": VIDEO_ID, "title": "Other", "channel": "Doc Seven"}]
    assert search.choose(entries, "T", "Doc Seven") is None


def test_choose_never_returns_an_id_the_view_would_refuse():
    entries = [
        None,
        "not a dict",
        {"id": "../../etc/x", "title": "T", "channel": "C"},
        {"id": VIDEO_ID, "title": "T", "channel": "C"},
    ]
    assert search.choose(entries, "T", "C") == VIDEO_ID


def test_lookup_runs_a_flat_three_result_search(monkeypatch):
    calls = []

    class FakeYoutubeDL:
        def __init__(self, options):
            calls.append(("options", options))

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def extract_info(self, query, download):
            calls.append(("query", query, download))
            return {"entries": [
                {"id": "bbbbbbbbbbb", "title": "77 ANOMALIES", "channel": "Other"},
                {"id": VIDEO_ID, "title": "77 ANOMALIES", "channel": "Doc Seven"},
            ]}

    monkeypatch.setitem(sys.modules, "yt_dlp", types.SimpleNamespace(YoutubeDL=FakeYoutubeDL))
    assert search.lookup("77 ANOMALIES", "Doc Seven") == VIDEO_ID
    # `socket_timeout`: `asyncio.timeout` stops the wait, never the executor thread, so the
    # thread's own sockets must give up by themselves.
    assert calls[0] == ("options", {
        "extract_flat": True, "quiet": True, "skip_download": True,
        "socket_timeout": SOCKET_TIMEOUT_S,
    })
    assert SOCKET_TIMEOUT_S < LOOKUP_TIMEOUT_S
    assert calls[1] == ("query", "ytsearch3:77 ANOMALIES Doc Seven", False)


def test_lookup_tolerates_an_empty_answer(monkeypatch):
    class FakeYoutubeDL:
        def __init__(self, options):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def extract_info(self, query, download):
            return None

    monkeypatch.setitem(sys.modules, "yt_dlp", types.SimpleNamespace(YoutubeDL=FakeYoutubeDL))
    assert search.lookup("T", "C") is None


# --- websocket command ------------------------------------------------------


@pytest.fixture
async def client(hass, hass_ws_client):
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: {}})
    return await hass_ws_client(hass)


async def _ask(client, title="77 ANOMALIES", channel="Doc Seven"):
    await client.send_json_auto_id({"type": WS_SEARCH, "title": title, "channel": channel})
    return await client.receive_json()


async def test_ws_returns_the_view_url(client):
    with patch.object(search, "lookup", return_value=VIDEO_ID) as lookup:
        reponse = await _ask(client)
    assert reponse["success"], reponse
    assert reponse["result"] == {"url": f"/api/youtube_miniature/{VIDEO_ID}"}
    lookup.assert_called_once_with("77 ANOMALIES", "Doc Seven")


async def test_ws_serves_an_equivalent_pair_from_cache(client):
    with patch.object(search, "lookup", return_value=VIDEO_ID) as lookup:
        await _ask(client)
        reponse = await _ask(client, "77  anomalies ", "DOC SEVEN")
    assert reponse["result"] == {"url": f"/api/youtube_miniature/{VIDEO_ID}"}
    assert lookup.call_count == 1


# The harness's `async_add_executor_job` runs its target inline on the loop,
# so a blocking fake `lookup` would stall it. Concurrency is exercised with an
# async fake of `_lookup` (the executor call), gated by an asyncio.Event.


def _gated_lookup(calls, released):
    async def fake(hass, title, channel):
        calls.append((title, channel))
        await released.wait()
        return VIDEO_ID
    return fake


async def test_ws_concurrent_identical_requests_share_one_lookup(hass, client):
    calls, released = [], asyncio.Event()
    with patch("custom_components.youtube_miniature._lookup", _gated_lookup(calls, released)):
        for _ in range(3):
            await client.send_json_auto_id(
                {"type": WS_SEARCH, "title": "77 ANOMALIES", "channel": "Doc Seven"})
        while not calls:
            await asyncio.sleep(0)
        # Let the two other handlers reach the pending lookup before release.
        for _ in range(20):
            await asyncio.sleep(0)
        released.set()
        reponses = [await client.receive_json() for _ in range(3)]
    assert [r["result"] for r in reponses] == [{"url": f"/api/youtube_miniature/{VIDEO_ID}"}] * 3
    assert len(calls) == 1


async def test_a_cancelled_waiter_does_not_cancel_the_others(hass, client):
    """A tablet disconnecting mid-search cancels its own wait, not the lookup."""
    from custom_components.youtube_miniature import _find

    calls, released = [], asyncio.Event()
    with patch("custom_components.youtube_miniature._lookup", _gated_lookup(calls, released)):
        first = hass.async_create_task(_find(hass, "T", "C"))
        second = hass.async_create_task(_find(hass, "T", "C"))
        while not calls:
            await asyncio.sleep(0)
        assert not first.done()
        first.cancel()
        released.set()
        assert await second == VIDEO_ID
        with pytest.raises(asyncio.CancelledError):
            await first
    assert len(calls) == 1


async def test_ws_a_miss_is_cached_for_one_hour(client, freezer):
    now = dt_util.utcnow()
    with patch.object(search, "lookup", return_value=None) as lookup:
        assert (await _ask(client))["result"] == {"url": None}
        freezer.move_to(now + timedelta(minutes=59, seconds=59))
        assert (await _ask(client))["result"] == {"url": None}
        assert lookup.call_count == 1
        freezer.move_to(now + timedelta(hours=1, seconds=1))
        await _ask(client)
        assert lookup.call_count == 2


async def test_ws_a_hit_is_kept_past_one_hour(client, freezer):
    now = dt_util.utcnow()
    with patch.object(search, "lookup", return_value=VIDEO_ID) as lookup:
        await _ask(client)
        freezer.move_to(now + timedelta(days=2))
        await _ask(client)
    assert lookup.call_count == 1


async def test_ws_a_failing_lookup_is_an_error_never_a_cached_miss(client, caplog, freezer):
    """A failure is not "no such video": it is refused with a code, never answered as a miss,
    and searched again once the failure cooldown is over."""
    caplog.set_level(logging.DEBUG, logger="custom_components.youtube_miniature")
    now = dt_util.utcnow()
    with patch.object(search, "lookup", side_effect=RuntimeError("yt-dlp broke")) as lookup:
        reponse = await _ask(client)
        freezer.move_to(now + FAILURE_COOLDOWN + timedelta(seconds=1))
        again = await _ask(client)
    assert not reponse["success"], reponse
    assert reponse["error"]["code"] == ERROR_LOOKUP_FAILED
    assert not again["success"], again
    assert again["error"]["code"] == ERROR_LOOKUP_FAILED
    assert lookup.call_count == 2
    records = [r for r in caplog.records if r.name.startswith("custom_components.youtube_miniature")]
    assert any("yt-dlp broke" in (r.getMessage() + str(r.exc_info)) for r in records)
    assert all(r.levelno == logging.DEBUG for r in records)
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]


async def test_ws_a_failure_then_a_success_shows_the_picture(client, freezer):
    now = dt_util.utcnow()
    with patch.object(search, "lookup", side_effect=[RuntimeError("network"), VIDEO_ID]):
        assert not (await _ask(client))["success"]
        freezer.move_to(now + FAILURE_COOLDOWN + timedelta(seconds=1))
        reponse = await _ask(client)
    assert reponse["result"] == {"url": f"/api/youtube_miniature/{VIDEO_ID}"}


async def test_ws_a_failure_is_not_searched_again_during_the_cooldown(client, freezer):
    """A broken yt-dlp must not turn every screen redraw of every tablet into a YouTube search:
    within the cooldown the pair is refused at once, still as a failure (the client retries)."""
    now = dt_util.utcnow()
    with patch.object(search, "lookup", side_effect=RuntimeError("yt-dlp broke")) as lookup:
        await _ask(client)
        for seconds in (1, 10, 30, int(FAILURE_COOLDOWN.total_seconds()) - 1):
            freezer.move_to(now + timedelta(seconds=seconds))
            reponse = await _ask(client)
            assert reponse["error"]["code"] == ERROR_LOOKUP_FAILED
        assert lookup.call_count == 1
        freezer.move_to(now + FAILURE_COOLDOWN + timedelta(seconds=1))
        await _ask(client)
    assert lookup.call_count == 2


async def test_a_failure_cooldown_is_per_pair(client):
    """One video failing does not stop the search for another one."""
    with patch.object(search, "lookup", side_effect=[RuntimeError("network"), VIDEO_ID]) as lookup:
        assert not (await _ask(client, "A", "C"))["success"]
        reponse = await _ask(client, "B", "C")
    assert reponse["result"] == {"url": f"/api/youtube_miniature/{VIDEO_ID}"}
    assert lookup.call_count == 2


async def test_ws_a_timed_out_lookup_is_an_error(hass, client):
    async def too_slow(hass, title, channel):
        raise TimeoutError

    with patch("custom_components.youtube_miniature._lookup", too_slow):
        reponse = await _ask(client)
    assert reponse["error"]["code"] == ERROR_LOOKUP_FAILED


async def test_a_failed_lookup_with_no_waiter_left_logs_no_error(hass, caplog):
    """The shared lookup task never raises: a failure whose only waiter is gone stays quiet."""
    from custom_components.youtube_miniature import _find

    assert await async_setup_component(hass, DOMAIN, {DOMAIN: {}})
    released = asyncio.Event()

    async def failing(hass, title, channel):
        await released.wait()
        raise RuntimeError("network")

    with patch("custom_components.youtube_miniature._lookup", failing):
        waiter = hass.async_create_task(_find(hass, "T", "C"))
        for _ in range(5):
            await asyncio.sleep(0)
        waiter.cancel()
        released.set()
        await hass.async_block_till_done()
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]


@pytest.mark.parametrize("field", ["title", "channel"])
@pytest.mark.parametrize("value", ["", "x" * (MAX_TEXT_LENGTH + 1)])
async def test_ws_refuses_an_empty_or_oversized_text(client, field, value):
    fields = {"title": "T", "channel": "C", field: value}
    with patch.object(search, "lookup") as lookup:
        await client.send_json_auto_id({"type": WS_SEARCH, **fields})
        reponse = await client.receive_json()
    assert not reponse["success"]
    assert reponse["error"]["code"] == "invalid_format"
    lookup.assert_not_called()


async def test_ws_accepts_a_text_at_the_bound(client):
    with patch.object(search, "lookup", return_value=None):
        reponse = await _ask(client, "x" * MAX_TEXT_LENGTH)
    assert reponse["success"], reponse


async def test_the_caches_are_bounded(hass, client):
    from custom_components.youtube_miniature import _find

    cache = hass.data[DOMAIN]
    with patch.object(search, "lookup", return_value=VIDEO_ID):
        for n in range(CACHE_SIZE + 10):
            await _find(hass, f"hit {n}", "C")
    with patch.object(search, "lookup", return_value=None):
        for n in range(CACHE_SIZE + 10):
            await _find(hass, f"miss {n}", "C")
    with patch.object(search, "lookup", side_effect=RuntimeError("down")):
        for n in range(CACHE_SIZE + 10):
            await _find(hass, f"failure {n}", "C")
    assert len(cache.hits) == CACHE_SIZE
    assert len(cache.misses) == CACHE_SIZE
    assert len(cache.failures) == CACHE_SIZE
    # Least recently used goes first: the newest entries are kept.
    assert (search.normalise(f"hit {CACHE_SIZE + 9}"), "c") in cache.hits
    assert (search.normalise("hit 0"), "c") not in cache.hits


async def test_a_hit_read_again_is_kept_over_older_ones(hass, client):
    from custom_components.youtube_miniature import _find

    cache = hass.data[DOMAIN]
    with patch.object(search, "lookup", return_value=VIDEO_ID) as lookup:
        await _find(hass, "first", "C")
        for n in range(CACHE_SIZE - 1):
            await _find(hass, f"hit {n}", "C")
        await _find(hass, "first", "C")          # read again: now the most recent
        await _find(hass, "one more", "C")
    assert ("first", "c") in cache.hits
    assert lookup.call_count == CACHE_SIZE + 1


async def test_ws_a_blank_pair_does_not_search(client):
    with patch.object(search, "lookup") as lookup:
        reponse = await _ask(client, "   ", "Doc Seven")
    assert reponse["result"] == {"url": None}
    lookup.assert_not_called()


# --- view ---------------------------------------------------------------------


@pytest.fixture
async def http(hass, hass_client_no_auth):
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: {}})
    return await hass_client_no_auth()


@pytest.mark.parametrize("bad_id", ["abc", "abc/def_ghi", "3_M9rrb_Cl4%0A", "3_M9rrb_Cl4x"])
async def test_view_refuses_a_bad_id(http, aioclient_mock, bad_id):
    reponse = await http.get(f"/api/youtube_miniature/{bad_id}")
    assert reponse.status == 400
    assert aioclient_mock.call_count == 0


async def test_view_fetches_only_the_ytimg_thumbnail(http, aioclient_mock):
    aioclient_mock.get(THUMBNAIL, content=b"\xff\xd8jpeg bytes", headers=JPEG)
    reponse = await http.get(f"/api/youtube_miniature/{VIDEO_ID}")
    assert reponse.status == 200
    assert reponse.content_type == "image/jpeg"
    assert "max-age" in reponse.headers["Cache-Control"]
    assert await reponse.read() == b"\xff\xd8jpeg bytes"
    assert aioclient_mock.call_count == 1
    assert str(aioclient_mock.mock_calls[0][1]) == THUMBNAIL


async def test_view_answers_502_when_upstream_fails(http, aioclient_mock):
    aioclient_mock.get(THUMBNAIL, status=404)
    reponse = await http.get(f"/api/youtube_miniature/{VIDEO_ID}")
    assert reponse.status == 502


async def test_view_answers_502_when_the_body_is_too_large(http, aioclient_mock):
    from custom_components.youtube_miniature.const import MAX_IMAGE_BYTES

    aioclient_mock.get(THUMBNAIL, content=b"x" * (MAX_IMAGE_BYTES + 1), headers=JPEG)
    reponse = await http.get(f"/api/youtube_miniature/{VIDEO_ID}")
    assert reponse.status == 502


async def test_view_never_follows_a_redirect(http, aioclient_mock, monkeypatch):
    """The ytimg URL is the only one fetched: a 3xx elsewhere is refused, never followed."""
    seen = []
    match = aioclient_mock.match_request

    async def recording(method, url, *args, **kwargs):
        seen.append(kwargs)
        return await match(method, url, *args, **kwargs)

    monkeypatch.setattr(aioclient_mock, "match_request", recording)
    aioclient_mock.get(THUMBNAIL, status=302, headers={"Location": "https://elsewhere.example/x"})
    reponse = await http.get(f"/api/youtube_miniature/{VIDEO_ID}")
    assert reponse.status == 502
    assert seen and all(k.get("allow_redirects") is False for k in seen)


@pytest.mark.parametrize("content_type", [None, "text/html", "application/octet-stream"])
async def test_view_answers_502_for_a_body_that_is_not_an_image(http, aioclient_mock, content_type):
    headers = {} if content_type is None else {"Content-Type": content_type}
    aioclient_mock.get(THUMBNAIL, content=b"<html>consent</html>", headers=headers)
    reponse = await http.get(f"/api/youtube_miniature/{VIDEO_ID}")
    assert reponse.status == 502



async def test_view_serves_jpeg_whatever_image_type_upstream_declares(http, aioclient_mock):
    aioclient_mock.get(THUMBNAIL, content=b"<svg/>", headers={"Content-Type": "image/svg+xml"})
    reponse = await http.get(f"/api/youtube_miniature/{VIDEO_ID}")
    assert reponse.status == 200
    assert reponse.content_type == "image/jpeg"
