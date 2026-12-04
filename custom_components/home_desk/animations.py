"""`home_desk.jouer_animation`: play a media file over the wall of one or
more tablets.

The service takes a media-source id (what Home Assistant's `media` selector
produces), resolves it to a signed URL, decides which player the tablet must
use, and pushes `{url, type, duree, fond, transition, id}` to the
`home_desk/animations`
subscribers of each named screen (see `websocket.ws_animations`). `id` is
fresh for each call and is also the service's response: the tablet echoes it
through `home_desk/animation/demarree` once the medium is on screen, so an
automation can wait for ITS film to start (`websocket.ws_animation_demarree`).

Everything that can be checked here is checked BEFORE anything is sent: an
unknown screen refuses the whole call, not only its share of it, and so does
a missing file, a type no tablet player can render, an animated image with no
duration (it has no detectable end), or a duration outside ]0, DUREE_MAX_S]
once rounded to the whole milliseconds actually sent.
Each refusal is a `ServiceValidationError` in French, like the rest of the
component's messages, so an automation that misfires says why in its trace.

The service is NOT admin-only: it is meant to be called from automations and
from dashboards used by the household, and it writes nothing."""
from __future__ import annotations

import math
import mimetypes
from pathlib import Path
import uuid

import voluptuous as vol

from homeassistant.components import media_source
from homeassistant.components.media_player.browse_media import async_process_play_media_url
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send

from . import websocket
from .const import (
    DOMAIN,
    DUREE_MAX_S,
    SERVICE_FERMER_ECRAN,
    SERVICE_JOUER_ANIMATION,
    SIGNAL_ANIMATION,
    SIGNAL_FERMETURE,
)

# dotLottie (`.lottie`) is unknown to Python's `mimetypes`, and Home
# Assistant's local media source asserts that every file it resolves HAS a
# MIME type -- without this registration, resolving a `.lottie` file fails
# with an AssertionError inside Home Assistant. `application/zip+dotlottie`
# is the type registered with IANA for the format.
MIME_DOTLOTTIE = "application/zip+dotlottie"
mimetypes.add_type(MIME_DOTLOTTIE, ".lottie")

# Lottie JSON: the generic JSON type Python guesses for `.json`, and the
# IANA type of the Lottie format itself -- which starts with `video/`, so it
# must be recognised BEFORE the generic `video/*` branch.
_MIMES_LOTTIE = frozenset({"application/json", "video/lottie+json", MIME_DOTLOTTIE})
_SUFFIXES_LOTTIE = (".json", ".lottie")

SCHEMA = vol.Schema(
    {
        vol.Required("ecrans"): vol.All(cv.ensure_list, [cv.string], vol.Length(min=1)),
        vol.Required("media"): vol.Schema(
            {
                vol.Required("media_content_id"): cv.string,
                vol.Optional("media_content_type"): cv.string,
            },
            # The `media` selector also sends `metadata` (title, thumbnail...).
            extra=vol.ALLOW_EXTRA,
        ),
        vol.Optional("duree"): vol.Coerce(float),
        vol.Optional("fond", default="noir"): vol.In(("noir", "transparent")),
        # "tube": the tablet opens the animation from a line in the middle of
        # the wall and collapses it back to that line at its end, like a
        # cathode-ray tube -- drawn by the tablet, so it never depends on the
        # medium's first and last frames being decoded in time.
        vol.Optional("transition", default="aucune"): vol.In(("aucune", "tube")),
    }
)

SCHEMA_FERMER = vol.Schema(
    {vol.Required("ecrans"): vol.All(cv.ensure_list, [cv.string], vol.Length(min=1))}
)


def type_lecteur(mime: str | None, media_content_id: str) -> str | None:
    """The tablet player able to render this media: "lottie", "video",
    "image", or None if none can.

    The id's suffix is consulted for Lottie only: a Lottie file is JSON or a
    zip to any other tool, and a media source other than the local one may
    report it with a generic type."""
    if mime in _MIMES_LOTTIE or media_content_id.lower().endswith(_SUFFIXES_LOTTIE):
        return "lottie"
    if mime is None:
        return None
    if mime.startswith("video/"):
        return "video"
    if mime.startswith("image/"):
        return "image"
    return None


def _is_file(path: Path) -> bool:
    """Blocking I/O: always called through `hass.async_add_executor_job`."""
    return path.is_file()


async def _async_resoudre(hass: HomeAssistant, media_id: str) -> media_source.PlayMedia:
    """Resolves `media_id` or refuses with the "media not found" error.

    Two ways for a media to be missing. The source cannot resolve the id at
    all (unknown source, unknown media directory, invalid path): that is
    `Unresolvable`. Or the id is well formed but names no file: Home
    Assistant's local source resolves such a path WITHOUT error (it never
    looks at the disk), so the file's existence is checked here, on the path
    the source reports. A source that has no local path (`path is None`) is
    trusted: its URL is all there is to check, and only the tablet can."""
    try:
        media = await media_source.async_resolve_media(hass, media_id, None)
    except media_source.Unresolvable as err:
        raise ServiceValidationError(f"média introuvable : {media_id}") from err
    if media.path is not None and not await hass.async_add_executor_job(
            _is_file, media.path):
        raise ServiceValidationError(f"média introuvable : {media_id}")
    return media


def _duree_envoyee_ms(duree: float) -> int | None:
    """The duration as the tablet receives it, in whole milliseconds, or
    None if that value is outside ]0, DUREE_MAX_S].

    Checked on the value actually SENT, not on the seconds typed: 0.0004 s
    is positive but rounds to 0 ms, which the tablet drops as malformed
    while the call would have reported success. `vol.Coerce(float)` lets
    "nan" and "inf" through, and neither can be rounded."""
    if not math.isfinite(duree):
        return None
    duree_ms = round(duree * 1000)
    return duree_ms if 0 < duree_ms <= DUREE_MAX_S * 1000 else None


async def _async_jouer(call: ServiceCall) -> ServiceResponse:
    """`home_desk.jouer_animation`: validates everything, then sends."""
    hass = call.hass
    # Duplicates would play twice on the same wall: kept once, in order. A
    # name the service accepts is, by construction, a name a tablet can load
    # and subscribe to.
    ecrans = _ecrans_connus(hass, call.data["ecrans"])

    duree = call.data.get("duree")
    duree_ms = None if duree is None else _duree_envoyee_ms(duree)
    if duree is not None and duree_ms is None:
        raise ServiceValidationError(
            f"la durée doit être comprise entre 0 (exclu) et {DUREE_MAX_S} s, "
            f"reçu {duree:g} s")

    media_id = call.data["media"]["media_content_id"]
    media = await _async_resoudre(hass, media_id)
    lecteur = type_lecteur(media.mime_type, media_id)
    if lecteur is None:
        raise ServiceValidationError(
            f"type de média non lisible par une tablette : {media.mime_type} ({media_id})")
    if lecteur == "image" and duree is None:
        raise ServiceValidationError(
            "une image animée n'a pas de fin détectable : indiquez une durée")

    charge = {
        # Relative and signed: the tablet is served by this same Home
        # Assistant, and a signed path needs no token in the request.
        "url": async_process_play_media_url(hass, media.url, allow_relative_url=True),
        "type": lecteur,
        "duree": duree_ms,
        "fond": call.data["fond"],
        "transition": call.data["transition"],
        "id": uuid.uuid4().hex,
    }
    for nom in ecrans:
        async_dispatcher_send(hass, SIGNAL_ANIMATION, nom, charge)
    return {"id": charge["id"]}


def _ecrans_connus(hass: HomeAssistant, noms: list[str]) -> list[str]:
    """`noms` without duplicates, in order; refuses the whole call if one
    names no screen -- the lookup `home_desk/ecran` uses, exact and
    case-sensitive."""
    ecrans = list(dict.fromkeys(noms))
    inconnus = [nom for nom in ecrans if websocket.trouver_ecran(hass, nom) is None]
    if inconnus:
        raise ServiceValidationError(f"écran inconnu : {', '.join(inconnus)}")
    return ecrans


async def _async_fermer(call: ServiceCall) -> None:
    """`home_desk.fermer_ecran`: the tablets of the named screens collapse
    their picture to a line. Nothing else: turning the screen off stays the
    caller's job, after the 300 ms the closing takes, and must not wait for
    this -- a tablet that is frozen or reloading never answers."""
    for nom in _ecrans_connus(call.hass, call.data["ecrans"]):
        async_dispatcher_send(call.hass, SIGNAL_FERMETURE, nom)


def async_setup_service(hass: HomeAssistant) -> None:
    """Registers the services -- called by `__init__.async_setup_entry`."""
    hass.services.async_register(
        DOMAIN, SERVICE_JOUER_ANIMATION, _async_jouer, schema=SCHEMA,
        supports_response=SupportsResponse.OPTIONAL)
    hass.services.async_register(DOMAIN, SERVICE_FERMER_ECRAN, _async_fermer, schema=SCHEMA_FERMER)


def async_unload_service(hass: HomeAssistant) -> None:
    """The counterpart of `async_setup_service`, called by
    `__init__.async_unload_entry`."""
    hass.services.async_remove(DOMAIN, SERVICE_JOUER_ANIMATION)
    hass.services.async_remove(DOMAIN, SERVICE_FERMER_ECRAN)
