"""Find a YouTube thumbnail for a media card that has no picture.

A Cast device playing YouTube publishes a title and a channel but no
`entity_picture`. The tablets' media card asks `youtube_miniature/rechercher`
with that pair; this component searches YouTube with yt-dlp, keeps the first
result whose title AND channel are equal after Unicode folding, and answers the
same-origin URL of `ThumbnailView`, which serves the public thumbnail.

A separate component, not part of `home_desk`, on purpose: yt-dlp is a manifest
requirement, and if it cannot be installed only this component fails to load,
never the screen configuration of the tablets. It is enabled by a
`youtube_miniature:` line in configuration.yaml, which the package hook reports
and never writes (same rule as `vignette`).

Contract of the command: `{"url": "/api/youtube_miniature/<id>"}` or
`{"url": None}`. A failed or timed-out lookup is a miss: logged at debug, never
an error to the client, whose card simply keeps its tint.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers.typing import ConfigType
from homeassistant.util import dt as dt_util

from . import search
from .const import DOMAIN, LOOKUP_TIMEOUT_S, NEGATIVE_TTL, VIEW_PATH, WS_RECHERCHER
from .view import ThumbnailView

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = vol.Schema({DOMAIN: vol.Schema({})}, extra=vol.ALLOW_EXTRA)


@dataclass
class _Cache:
    """Answers keyed by the normalised (title, channel) pair.

    A hit is kept for the whole HA run (a video id does not change); a miss is
    kept until `expires`, then searched again. `pending` shares one lookup
    between identical requests that arrive together (three tablets show the
    same media card at the same time).
    """

    hits: dict[tuple[str, str], str] = field(default_factory=dict)
    misses: dict[tuple[str, str], datetime] = field(default_factory=dict)
    pending: dict[tuple[str, str], asyncio.Task[str | None]] = field(default_factory=dict)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the view and the websocket command. No entity, no service."""
    hass.data[DOMAIN] = _Cache()
    hass.http.register_view(ThumbnailView())
    websocket_api.async_register_command(hass, ws_rechercher)
    return True


async def _find(hass: HomeAssistant, titre: str, chaine: str) -> str | None:
    """The video id for the pair, from the cache or from one lookup."""
    cache: _Cache = hass.data[DOMAIN]
    key = (search.normalise(titre), search.normalise(chaine))
    if not key[0] or not key[1]:
        return None
    if key in cache.hits:
        return cache.hits[key]
    expires = cache.misses.get(key)
    if expires is not None and dt_util.utcnow() < expires:
        return None
    task = cache.pending.get(key)
    if task is None:
        # Owned by hass, not by this request: a tablet that disconnects
        # mid-search cancels only its own wait (`shield`), never the lookup
        # other tablets are waiting on.
        task = hass.async_create_task(
            _resolve(hass, cache, key, titre, chaine),
            name=f"{DOMAIN} lookup",
            eager_start=False,
        )
        cache.pending[key] = task
    return await asyncio.shield(task)


async def _resolve(
    hass: HomeAssistant, cache: _Cache, key: tuple[str, str], titre: str, chaine: str
) -> str | None:
    """Look the pair up once and record the answer in the cache."""
    try:
        video_id = await _lookup(hass, titre, chaine)
        if video_id is None:
            cache.misses[key] = dt_util.utcnow() + NEGATIVE_TTL
        else:
            cache.misses.pop(key, None)
            cache.hits[key] = video_id
        return video_id
    finally:
        cache.pending.pop(key, None)


async def _lookup(hass: HomeAssistant, titre: str, chaine: str) -> str | None:
    """Run yt-dlp in the executor; any failure is the documented null answer."""
    try:
        async with asyncio.timeout(LOOKUP_TIMEOUT_S):
            # Looked up through the module at call time, so a test can patch it.
            return await hass.async_add_executor_job(search.lookup, titre, chaine)
    except Exception:  # noqa: BLE001 - contract: a failed lookup answers null
        _LOGGER.debug("YouTube lookup failed for %r / %r", titre, chaine, exc_info=True)
        return None


@websocket_api.websocket_command(
    {
        vol.Required("type"): WS_RECHERCHER,
        vol.Required("titre"): str,
        vol.Required("chaine"): str,
    }
)
@websocket_api.async_response
async def ws_rechercher(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """`youtube_miniature/rechercher` {titre, chaine} -> {url: str | None}."""
    video_id = await _find(hass, msg["titre"], msg["chaine"])
    url = None if video_id is None else f"{VIEW_PATH}/{video_id}"
    connection.send_result(msg["id"], {"url": url})
