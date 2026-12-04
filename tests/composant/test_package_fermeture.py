"""The screen controller of `packages/home_desk.yaml` ("Tablettes - Allumage
écran"), loaded from the package file itself: before turning screens off it
starts the cathode-ray closing on those that are really lit, and turns them
off whatever becomes of that cosmetic call."""
import pathlib
import time

from homeassistant.setup import async_setup_component
from homeassistant.util.yaml import load_yaml

PACKAGE = pathlib.Path(__file__).resolve().parents[2] / "packages" / "home_desk.yaml"
SCREENS = {
    "switch.tablette_salon_screen": "on",
    "switch.tablette_cuisine_screen": "off",
    "switch.tablette_bureau_screen": "on",
}


async def test_only_lit_screens_close_and_every_screen_goes_off(hass):
    automation = next(a for a in load_yaml(PACKAGE)["automation"]
                      if a["id"] == "tablettes_presence_lit")
    for entity, state in SCREENS.items():
        hass.states.async_set(entity, state)
    for tablet in ("salon", "cuisine", "bureau"):
        hass.states.async_set(f"sensor.tablette_{tablet}_battery_temperature", "25")
    hass.states.async_set("person.maxime_allanic", "home")
    hass.states.async_set("binary_sensor.maxime_au_lit", "off")
    hass.states.async_set("sun.sun", "above_horizon")
    calls = []

    async def record(call):
        calls.append((call.domain, call.service, dict(call.data), time.monotonic()))

    hass.services.async_register("script", "turn_on", record)
    hass.services.async_register("switch", "turn_off", record)
    hass.services.async_register("switch", "turn_on", record)
    assert await async_setup_component(hass, "automation", {"automation": [automation]})
    await hass.async_block_till_done()
    calls.clear()

    hass.states.async_set("person.maxime_allanic", "not_home")   # every screen must go dark
    await hass.async_block_till_done()

    (start, off) = calls
    assert start[:3] == ("script", "turn_on", {
        "entity_id": ["script.tablettes_fermer_ecran"],
        "variables": {"ecrans": ["Salon", "Bureau"]},
    })
    assert off[:2] == ("switch", "turn_off")
    assert sorted(off[2]["entity_id"]) == sorted(SCREENS)
    assert off[3] - start[3] >= 0.3, "turned off before the closing had time to play"

async def test_the_closing_script_calls_the_service():
    script = load_yaml(PACKAGE)["script"]["tablettes_fermer_ecran"]
    assert script["sequence"] == [
        {"action": "home_desk.fermer_ecran", "data": {"ecrans": "{{ ecrans }}"}}]
