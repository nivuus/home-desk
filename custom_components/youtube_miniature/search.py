"""Find the YouTube video that a media player is showing, from its title and channel.

Matching is language-neutral by construction: both sides go through the same
Unicode folding and are compared for equality, with no keyword, script or
length rule of any language.
"""

from __future__ import annotations

import unicodedata
from typing import Any

from .const import SOCKET_TIMEOUT_S, VIDEO_ID_RE

SEARCH_RESULTS = 3


def normalise(text: str) -> str:
    """Fold `text` so that two spellings of the same words compare equal.

    NFKC rather than plain NFC: it composes accents like NFC does, and also
    folds compatibility forms (full-width Latin, ligatures) that a channel name
    may carry on one side only. Then `casefold()` (full Unicode case folding,
    not `lower()`), NFKC again because case folding can produce decomposed
    sequences, and every run of Unicode whitespace collapsed to one space.
    """
    folded = unicodedata.normalize("NFKC", text)
    folded = unicodedata.normalize("NFKC", folded.casefold())
    return " ".join(folded.split())


def choose(entries: list[Any], title: str, channel: str) -> str | None:
    """The id of the first entry whose title AND channel equal the request.

    The channel is read from `channel`, falling back to `uploader` (flat
    search results do not always carry both). Entries that are not dicts, or
    whose id is not a valid video id, are skipped: the id returned here goes
    straight into a URL the view will check against the same pattern.
    """
    wanted_title = normalise(title)
    wanted_channel = normalise(channel)
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        video_id = entry.get("id")
        if not isinstance(video_id, str) or not VIDEO_ID_RE.fullmatch(video_id):
            continue
        channel = entry.get("channel") or entry.get("uploader") or ""
        if (normalise(str(entry.get("title") or "")) == wanted_title
                and normalise(str(channel)) == wanted_channel):
            return video_id
    return None


def lookup(title: str, channel: str) -> str | None:
    """Search YouTube for `"<title> <channel>"` and return the matching id.

    Blocking (network): run it in the executor. `yt_dlp` is imported here, not
    at module level, so that the component still loads, and answers the
    `lookup_failed` error, if
    the requirement could not be installed.
    """
    import yt_dlp  # noqa: PLC0415 - lazy on purpose, see above

    # `socket_timeout`: the caller's timeout stops its wait, not this thread (see const.py).
    options = {
        "extract_flat": True, "quiet": True, "skip_download": True,
        "socket_timeout": SOCKET_TIMEOUT_S,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(f"ytsearch{SEARCH_RESULTS}:{title} {channel}", download=False)
    if not isinstance(info, dict):
        return None
    return choose(list(info.get("entries") or []), title, channel)
