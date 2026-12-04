"""`home_desk.fermer_ecran` and the `home_desk/fermetures` subscription: the
tablets of the named screens collapse their picture to a line, just before
their screen is turned off. Subscribers are NON-ADMIN clients, as the wall
tablets are; wire values are written literally (see test_websocket.py)."""
import json
import pathlib

import pytest
from conftest import _creer_ecran
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import selector
from homeassistant.setup import async_setup_component
import yaml

from custom_components.home_desk.animations import SCHEMA_FERMER
from custom_components.home_desk.const import DOMAIN


@pytest.fixture
async def client_non_admin(hass, hass_ws_client, hass_read_only_access_token, entree):
    assert await async_setup_component(hass, DOMAIN, {})
    await _creer_ecran(hass, entree, nom="salon")
    await _creer_ecran(hass, entree, nom="cuisine")

    async def _ouvrir():
        return await hass_ws_client(hass, hass_read_only_access_token)

    return _ouvrir


async def _abonner(client, nom: str) -> int:
    await client.send_json_auto_id({"type": "home_desk/fermetures", "nom": nom})
    reponse = await client.receive_json()
    assert reponse["success"] is True, reponse
    return reponse["id"]


async def _rien_recu(client) -> None:
    await client.send_json_auto_id({"type": "home_desk/ecrans"})
    assert (await client.receive_json())["type"] == "result"


async def _fermer(hass, **donnees):
    await hass.services.async_call(DOMAIN, "fermer_ecran", donnees, blocking=True)


async def test_seul_l_ecran_nomme_se_ferme(hass, client_non_admin):
    salon, cuisine = await client_non_admin(), await client_non_admin()
    abonnement = await _abonner(salon, "salon")
    await _abonner(cuisine, "cuisine")

    await _fermer(hass, ecrans=["salon"])

    message = await salon.receive_json()
    assert message == {"id": abonnement, "type": "event", "event": {}}
    await _rien_recu(cuisine)


async def test_un_ecran_inconnu_refuse_tout_l_appel(hass, client_non_admin):
    salon = await client_non_admin()
    await _abonner(salon, "salon")

    with pytest.raises(ServiceValidationError):
        await _fermer(hass, ecrans=["salon", "grenier"])

    await _rien_recu(salon)


async def test_se_desabonner_fait_taire_la_tablette(hass, client_non_admin):
    salon = await client_non_admin()
    abonnement = await _abonner(salon, "salon")
    await salon.send_json_auto_id({"type": "unsubscribe_events", "subscription": abonnement})
    assert (await salon.receive_json())["success"] is True

    await _fermer(hass, ecrans=["salon"])

    await _rien_recu(salon)


async def test_decharger_l_entree_retire_le_service(hass, entree):
    assert await async_setup_component(hass, DOMAIN, {})
    assert hass.services.has_service(DOMAIN, "fermer_ecran")
    assert await hass.config_entries.async_unload(entree.entry_id)
    assert not hass.services.has_service(DOMAIN, "fermer_ecran")


def test_les_champs_sont_decrits_et_traduits_partout():
    racine = pathlib.Path(__file__).resolve().parents[2] / "custom_components" / "home_desk"
    champs = yaml.safe_load((racine / "services.yaml").read_text(encoding="utf-8"))[
        "fermer_ecran"]["fields"]
    assert set(champs) == {str(cle) for cle in SCHEMA_FERMER.schema}
    for champ in champs.values():
        selector.validate_selector(champ["selector"])
    for langue in ("fr", "en"):
        traductions = json.loads(
            (racine / "translations" / f"{langue}.json").read_text(encoding="utf-8"))
        assert set(traductions["services"]["fermer_ecran"]["fields"]) == set(champs), langue
