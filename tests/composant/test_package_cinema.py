"""The screen controller of `packages/home_desk.yaml` ("Tablettes - Allumage
écran") in cinema mode: the three screens stay on (the tablets show the
ambient display, the film card or the night screen) whatever the lights, the
sun and the Cast player do, and a seek on the Cast player (which flaps
through `buffering`, and drops a held pause to `idle`) turns nothing off."""
import pathlib

import pytest
from homeassistant.setup import async_setup_component
from homeassistant.util.yaml import load_yaml

PACKAGE = pathlib.Path(__file__).resolve().parents[2] / "packages" / "home_desk.yaml"
SCREENS = ["switch.tablette_salon_screen", "switch.tablette_cuisine_screen",
           "switch.tablette_bureau_screen"]
CAST = "media_player.televiseur_salle_tv"
CINEMA = "input_boolean.mode_cinema"


@pytest.fixture
async def calls(hass):
    """The house of a film at night: lights off, TV playing; the screens on."""
    automation = next(a for a in load_yaml(PACKAGE)["automation"]
                      if a["id"] == "tablettes_presence_lit")
    for entity in SCREENS:
        hass.states.async_set(entity, "on")
    for tablet in ("salon", "cuisine", "bureau"):
        hass.states.async_set(f"sensor.tablette_{tablet}_battery_temperature", "25")
    hass.states.async_set("person.maxime_allanic", "home")
    hass.states.async_set("binary_sensor.maxime_au_lit", "off")
    hass.states.async_set("sun.sun", "below_horizon")
    hass.states.async_set("light.lumiere_salon", "off")
    hass.states.async_set("light.lumiere_cuisine", "off")
    hass.states.async_set("media_player.televiseur_salon", "on")
    hass.states.async_set(CAST, "playing")
    hass.states.async_set(CINEMA, "on")
    recorded = []

    async def record(call):
        recorded.append((call.domain, call.service, dict(call.data)))

    for domain, service in (("script", "turn_on"), ("switch", "turn_off"), ("switch", "turn_on")):
        hass.services.async_register(domain, service, record)
    assert await async_setup_component(hass, "automation", {"automation": [automation]})
    await hass.async_block_till_done()
    return recorded


def _turned_off(calls) -> list:
    return [c for c in calls if c[:2] in (("switch", "turn_off"), ("script", "turn_on"))]


async def test_cinema_keeps_every_screen_on_at_night_with_the_lights_off(hass, calls):
    calls.clear()
    hass.states.async_set("sun.sun", "below_horizon", {"elevation": -10})
    await hass.async_block_till_done()
    assert _turned_off(calls) == []
    (on,) = [c for c in calls if c[:2] == ("switch", "turn_on")]
    assert sorted(on[2]["entity_id"]) == sorted(SCREENS)


async def test_a_seek_on_the_cast_player_does_nothing_in_cinema(hass, calls):
    calls.clear()
    for state in ("buffering", "playing", "buffering", "paused", "idle", "off", "playing"):
        hass.states.async_set(CAST, state)
        await hass.async_block_till_done()
    assert calls == []


async def test_cinema_starting_turns_the_screens_back_on(hass, calls):
    hass.states.async_set(CINEMA, "off")
    await hass.async_block_till_done()
    for entity in SCREENS:
        hass.states.async_set(entity, "off")
    calls.clear()
    hass.states.async_set(CINEMA, "on")
    await hass.async_block_till_done()
    (on,) = [c for c in calls if c[:2] == ("switch", "turn_on")]
    assert sorted(on[2]["entity_id"]) == sorted(SCREENS)


async def test_cinema_ending_hands_back_to_the_usual_rule(hass, calls):
    """Out of cinema, a playing TV with the lights off still turns the
    screens off, as it did before cinema mode existed."""
    calls.clear()
    hass.states.async_set(CINEMA, "off")
    await hass.async_block_till_done()
    off = [c for c in calls if c[:2] == ("switch", "turn_off")]
    assert off and sorted(off[0][2]["entity_id"]) == sorted(SCREENS)


async def test_bed_still_turns_the_screens_off_in_cinema(hass, calls):
    calls.clear()
    hass.states.async_set("binary_sensor.maxime_au_lit", "on")
    await hass.async_block_till_done()
    off = [c for c in calls if c[:2] == ("switch", "turn_off")]
    assert off and sorted(off[0][2]["entity_id"]) == sorted(SCREENS)


async def test_the_thermal_guard_still_wins_in_cinema(hass, calls):
    calls.clear()
    hass.states.async_set("sensor.tablette_salon_battery_temperature", "41")
    await hass.async_block_till_done()
    off = [c for c in calls if c[:2] == ("switch", "turn_off")]
    assert off and off[0][2]["entity_id"] == ["switch.tablette_salon_screen"]
