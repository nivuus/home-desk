"""Constants shared by the search, the websocket command and the view."""

from __future__ import annotations

import re
from datetime import timedelta

DOMAIN = "youtube_miniature"

WS_RECHERCHER = f"{DOMAIN}/rechercher"

# The only ids ever accepted, by the search and by the view alike: a YouTube
# video id is 11 characters of the URL-safe base64 alphabet. Always applied with
# `fullmatch` (a `$` anchor would accept a trailing newline).
VIDEO_ID_RE = re.compile(r"[A-Za-z0-9_-]{11}")

VIEW_PATH = f"/api/{DOMAIN}"

# The only URL the view ever fetches. hqdefault is 480 x 360: small enough for
# the wall tablets as is, so it is served directly, never through `vignette`.
THUMBNAIL_URL = "https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"

# yt-dlp runs in the executor; past this the answer is null.
LOOKUP_TIMEOUT_S = 10

FETCH_TIMEOUT_S = 10

# An hqdefault thumbnail weighs ~30 KB; anything far past that is not one.
MAX_IMAGE_BYTES = 2 * 1024 * 1024

# A video that is not found today may be published or renamed later: misses
# (and failures) are retried after this delay. Hits are kept for the HA run.
NEGATIVE_TTL = timedelta(hours=1)
