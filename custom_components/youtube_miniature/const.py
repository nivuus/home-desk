"""Constants shared by the search, the websocket command and the view."""

from __future__ import annotations

import re
from datetime import timedelta

DOMAIN = "youtube_miniature"

WS_SEARCH = f"{DOMAIN}/search"

# The error code of a lookup that FAILED (timeout, network, yt-dlp): not a miss, never cached,
# so the next request searches again. A real miss is the `{"url": None}` result.
ERROR_LOOKUP_FAILED = "lookup_failed"

# Bound of each text of the request, in code points: far past any real title or channel name,
# in any script, and small enough that a request cannot make HA search with a novel.
MAX_TEXT_LENGTH = 512

# Entries kept by each answer cache (hits, misses), least recently used dropped first.
CACHE_SIZE = 256

# The only ids ever accepted, by the search and by the view alike: a YouTube
# video id is 11 characters of the URL-safe base64 alphabet. Always applied with
# `fullmatch` (a `$` anchor would accept a trailing newline).
VIDEO_ID_RE = re.compile(r"[A-Za-z0-9_-]{11}")

VIEW_PATH = f"/api/{DOMAIN}"

# The only URL the view ever fetches. hqdefault is 480 x 360: small enough for
# the wall tablets as is, so it is served directly, never through `vignette`.
THUMBNAIL_URL = "https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"

# yt-dlp runs in the executor; past this the lookup has failed (an error, not a miss).
LOOKUP_TIMEOUT_S = 10

# `asyncio.timeout` stops the wait, never the executor thread: yt-dlp's own sockets give up
# after this, under `LOOKUP_TIMEOUT_S`, so a hung lookup does not hold a thread for long.
SOCKET_TIMEOUT_S = 8

FETCH_TIMEOUT_S = 10

# An hqdefault thumbnail weighs ~30 KB; anything far past that is not one.
MAX_IMAGE_BYTES = 2 * 1024 * 1024

# A video that is not found today may be published or renamed later: misses are
# retried after this delay. Hits are kept while the cache holds them. Failures are
# not cached at all.
NEGATIVE_TTL = timedelta(hours=1)
