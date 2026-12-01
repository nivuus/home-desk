"""Find a YouTube thumbnail for a media card that has no picture.

A Cast device playing YouTube publishes a title and a channel but no
`entity_picture`. The tablets' media card asks `youtube_miniature/search`
with that pair; this component searches YouTube with yt-dlp, keeps the first
result whose title AND channel are equal after Unicode folding, and answers the
same-origin URL of `ThumbnailView`, which serves the public thumbnail.

A separate component, not part of `home_desk`, on purpose: yt-dlp is a manifest
requirement, and if it cannot be installed only this component fails to load,
never the screen configuration of the tablets. It is enabled by a
`youtube_miniature:` line in configuration.yaml, which the package hook reports
and never writes (same rule as `vignette`).

Contract of the command `{"title": str, "channel": str}` (each 1 to
`MAX_TEXT_LENGTH` code points): `{"url": "/api/youtube_miniature/<id>"}`, or
`{"url": None}` when the search found no such video (a miss, cached
`NEGATIVE_TTL`). A lookup that FAILED (timeout, network, yt-dlp error) is not a
miss: it is refused with the error code `ERROR_LOOKUP_FAILED` and logged at debug.
The same pair is refused that way, without searching, for `FAILURE_COOLDOWN`,
then searched again.
"""

from __future__ import annotations

import asyncio
import logging
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers.typing import ConfigType
from homeassistant.util import dt as dt_util

from . import search
from .const import (
    CACHE_SIZE,
    DOMAIN,
    ERROR_LOOKUP_FAILED,
    FAILURE_COOLDOWN,
    LOOKUP_TIMEOUT_S,
    MAX_TEXT_LENGTH,
    NEGATIVE_TTL,
    VIEW_PATH,
    WS_SEARCH,
)
from .view import ThumbnailView

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = vol.Schema({DOMAIN: vol.Schema({})}, extra=vol.ALLOW_EXTRA)


_Key = tuple[str, str]


class _Failed:
    """The outcome of a lookup that failed: distinct from a miss (`None`)."""


FAILED = _Failed()

_Outcome = str | None | _Failed


def _remember[V](entries: OrderedDict[_Key, V], key: _Key, value: V) -> None:
    """Store `value` as the most recent entry, dropping the least recent past `CACHE_SIZE`."""
    entries[key] = value
    entries.move_to_end(key)
    while len(entries) > CACHE_SIZE:
        entries.popitem(last=False)


@dataclass
class _Cache:
    """Answers keyed by the normalised (title, channel) pair.

    A hit is kept while it is among the `CACHE_SIZE` most recently used (a
    video id does not change); a miss is kept until `expires`, then searched
    again, within the same bound. A failure is kept as a failure (never as a
    miss) until its cooldown ends, within the same bound. `pending` shares one
    lookup between identical requests that arrive together (three tablets show
    the same media card at the same time).
    """

    hits: OrderedDict[_Key, str] = field(default_factory=OrderedDict)
    misses: OrderedDict[_Key, datetime] = field(default_factory=OrderedDict)
    failures: OrderedDict[_Key, datetime] = field(default_factory=OrderedDict)
    pending: dict[_Key, asyncio.Task[_Outcome]] = field(default_factory=dict)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the view and the websocket command. No entity, no service."""
    hass.data[DOMAIN] = _Cache()
    hass.http.register_view(ThumbnailView())
    websocket_api.async_register_command(hass, ws_search)
    return True


async def _find(hass: HomeAssistant, title: str, channel: str) -> _Outcome:
    """The video id for the pair, from the cache or from one lookup; `FAILED` if it failed."""
    cache: _Cache = hass.data[DOMAIN]
    key = (search.normalise(title), search.normalise(channel))
    if not key[0] or not key[1]:
        return None
    if key in cache.hits:
        cache.hits.move_to_end(key)
        return cache.hits[key]
    now = dt_util.utcnow()
    expires = cache.misses.get(key)
    if expires is not None and now < expires:
        return None
    retry_at = cache.failures.get(key)
    if retry_at is not None and now < retry_at:
        return FAILED
    task = cache.pending.get(key)
    if task is None:
        # Owned by hass, not by this request: a tablet that disconnects
        # mid-search cancels only its own wait (`shield`), never the lookup
        # other tablets are waiting on.
        task = hass.async_create_task(
            _resolve(hass, cache, key, title, channel),
            name=f"{DOMAIN} lookup",
            eager_start=False,
        )
        cache.pending[key] = task
    return await asyncio.shield(task)


async def _resolve(
    hass: HomeAssistant, cache: _Cache, key: _Key, title: str, channel: str
) -> _Outcome:
    """Look the pair up once and record a hit or a miss; a failure is returned, not raised.

    Returned rather than raised: the task is shared and may outlive all of its
    waiters, and an exception nobody retrieves would be logged as an error.
    """
    try:
        try:
            video_id = await _lookup(hass, title, channel)
        except Exception:  # noqa: BLE001 - every failure is the FAILED outcome, logged here
            _LOGGER.debug("YouTube lookup failed for %r / %r", title, channel, exc_info=True)
            _remember(cache.failures, key, dt_util.utcnow() + FAILURE_COOLDOWN)
            return FAILED
        cache.failures.pop(key, None)
        if video_id is None:
            _remember(cache.misses, key, dt_util.utcnow() + NEGATIVE_TTL)
        else:
            cache.misses.pop(key, None)
            _remember(cache.hits, key, video_id)
        return video_id
    finally:
        cache.pending.pop(key, None)


async def _lookup(hass: HomeAssistant, title: str, channel: str) -> str | None:
    """Run yt-dlp in the executor, at most `LOOKUP_TIMEOUT_S`; raises when it fails."""
    async with asyncio.timeout(LOOKUP_TIMEOUT_S):
        # Looked up through the module at call time, so a test can patch it.
        return await hass.async_add_executor_job(search.lookup, title, channel)


_TEXT = vol.All(str, vol.Length(min=1, max=MAX_TEXT_LENGTH))


@websocket_api.websocket_command(
    {
        vol.Required("type"): WS_SEARCH,
        vol.Required("title"): _TEXT,
        vol.Required("channel"): _TEXT,
    }
)
@websocket_api.async_response
async def ws_search(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """`youtube_miniature/search` {title, channel} -> {url: str | None}, or `lookup_failed`."""
    outcome = await _find(hass, msg["title"], msg["channel"])
    if isinstance(outcome, _Failed):
        connection.send_error(msg["id"], ERROR_LOOKUP_FAILED, "YouTube lookup failed")
        return
    url = None if outcome is None else f"{VIEW_PATH}/{outcome}"
    connection.send_result(msg["id"], {"url": url})
