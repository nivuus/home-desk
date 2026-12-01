"""`GET /api/youtube_miniature/<id>`: the public YouTube thumbnail of one video.

`requires_auth = False` because a `background-image` cannot send a token (the
same reason as `vignette`). Its two gates are the whole of its safety: the id
must be a valid video id, and the only URL ever fetched is the ytimg one built
from it: a redirect is refused, never followed, and an answer that is not an
`image/*` is refused too. Worst case, a LAN client makes HA fetch a public
YouTube thumbnail.
"""

from __future__ import annotations

import logging

import aiohttp
from aiohttp import web
from aiohttp.hdrs import CONTENT_TYPE
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import FETCH_TIMEOUT_S, MAX_IMAGE_BYTES, THUMBNAIL_URL, VIDEO_ID_RE, VIEW_PATH

_LOGGER = logging.getLogger(__name__)


class _UpstreamError(Exception):
    """The thumbnail could not be fetched as a reasonable image."""


class ThumbnailView(HomeAssistantView):
    """Serve the hqdefault thumbnail of a YouTube video, same-origin."""

    # `.*`, not the default `[^{}/]+`: an id carrying a `/` must reach the id
    # check and be refused with 400, not fall through to a router 404.
    url = VIEW_PATH + "/{video_id:.*}"
    name = "api:youtube_miniature"
    requires_auth = False

    async def get(self, request: web.Request, video_id: str) -> web.Response:
        if not VIDEO_ID_RE.fullmatch(video_id):
            return web.Response(status=400, text="invalid video id")
        try:
            body = await _fetch(request, THUMBNAIL_URL.format(video_id=video_id))
        except (aiohttp.ClientError, TimeoutError, _UpstreamError) as err:
            _LOGGER.debug("YouTube thumbnail unavailable for %s: %s", video_id, err)
            return web.Response(status=502, text="thumbnail unavailable")
        # A video's thumbnail rarely changes: let the tablets keep it a day.
        return web.Response(
            body=body,
            content_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=86400"},
        )


async def _fetch(request: web.Request, url: str) -> bytes:
    """Read the whole body, refusing anything past `MAX_IMAGE_BYTES`.

    A redirect is an answer, not a hop (`allow_redirects=False`): its 3xx status
    is refused like any other non-200. The body must be declared `image/*`; it is
    served as `image/jpeg` whatever it declared (`hqdefault.jpg` is one), so no
    other type, `image/svg+xml` included, ever reaches the tablets as such.

    Read chunk by chunk to the end (not `content.read(n)`, which stops at the
    first chunk of a chunked response: the bug `vignette` once had).
    """
    session = async_get_clientsession(request.app[KEY_HASS])
    timeout = aiohttp.ClientTimeout(total=FETCH_TIMEOUT_S)
    async with session.get(url, timeout=timeout, allow_redirects=False) as response:
        if response.status != 200:
            raise _UpstreamError(f"status {response.status}")
        mime = response.headers.get(CONTENT_TYPE, "").split(";")[0].strip().lower()
        if not mime.startswith("image/"):
            raise _UpstreamError(f"content type {mime or 'missing'}")
        chunks: list[bytes] = []
        total = 0
        async for chunk in response.content.iter_chunked(65536):
            total += len(chunk)
            if total > MAX_IMAGE_BYTES:
                raise _UpstreamError(f"body over {MAX_IMAGE_BYTES} bytes")
            chunks.append(chunk)
        return b"".join(chunks)
