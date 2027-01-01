"""Einrichtung und Optionen: Haus, Wärmepumpe, Heizung, Strom/PV/Akku, Wallbox/E-Auto, Geräte, Heizkörper-Messung."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback
from homeassistant.helpers import selector

from . import erkennung
from .analyse.basis import Daten
from .analyse.fenster import fuehler_zuordnung
from .const import ABSCHNITTE, DOMAIN, FELDER, NAME, STANDARD, Feld

EINRICHTUNG = ("wohnflaeche", "personen", "baujahr")


def _selektor(f: Feld) -> Any:
    if f.art == "zahl":
        # HA prüft die Selektor-Konfiguration streng: None ist für keinen Schlüssel erlaubt
        # (sonst bricht der Flow mit „400 Bad Request“ ab, ohne Log-Eintrag).
        konfig = selector.NumberSelectorConfig(
            min=f.min if f.min is not None else 0,
            max=f.max if f.max is not None else 100000,
            step=f.schritt or 1,
            mode=selector.NumberSelectorMode.BOX,
        )
        if f.einheit:
            konfig["unit_of_measurement"] = f.einheit
        return selector.NumberSelector(konfig)
    if f.art == "bool":
        return selector.BooleanSelector()
    if f.art == "text":
        return selector.TextSelector(selector.TextSelectorConfig(multiline=f.key in ("heizkoerper_ohne", "lampen_watt")))
    if f.art == "auswahl":
        return selector.SelectSelector(selector.SelectSelectorConfig(
            options=list(f.optionen), mode=selector.SelectSelectorMode.DROPDOWN, translation_key=f.key))
    if f.art == "entitaeten":
        return selector.EntitySelector(selector.EntitySelectorConfig(domain=list(f.domain), multiple=True))
    return selector.EntitySelector(selector.EntitySelectorConfig(domain=list(f.domain)))


def schema(felder: tuple[Feld, ...], werte: dict[str, Any]) -> vol.Schema:
    inhalt: dict[Any, Any] = {}
    for f in felder:
        wert = werte.get(f.key, f.standard)
        if f.art in ("zahl", "bool"):
            standard = wert if wert is not None else (f.standard if f.standard is not None else (False if f.art == "bool" else 0))
            inhalt[vol.Optional(f.key, default=standard)] = _selektor(f)
        elif f.art == "auswahl":
            inhalt[vol.Optional(f.key, default=wert if wert in f.optionen else f.standard)] = _selektor(f)
        elif f.art == "entitaeten":
            inhalt[vol.Optional(f.key, description={"suggested_value": list(wert or [])})] = _selektor(f)
        else:
            inhalt[vol.Optional(f.key, description={"suggested_value": wert or None})] = _selektor(f)
    return vol.Schema(inhalt)


def bereinigen(felder: tuple[Feld, ...], eingabe: dict[str, Any], alt: dict[str, Any]) -> dict[str, Any]:
    neu = dict(alt)
    for f in felder:
        wert = eingabe.get(f.key)
        if f.art == "entitaeten":
            neu[f.key] = [str(x) for x in (wert or []) if x]
        elif f.art == "entitaet":
            neu[f.key] = str(wert) if wert else ""
        elif f.art == "zahl":
            neu[f.key] = float(wert) if wert is not None else f.standard
            if f.key in ("personen", "baujahr") and neu[f.key] is not None:
                neu[f.key] = int(neu[f.key])
        elif f.art == "bool":
            neu[f.key] = bool(wert)
        elif f.art == "auswahl":
            neu[f.key] = str(wert) if wert in f.optionen else f.standard
        else:
            neu[f.key] = str(wert or "").strip()
    return neu


class HausanalyseConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        felder = tuple(FELDER[k] for k in EINRICHTUNG)
        if user_input is not None:
            vorschlag = await erkennung.vorschlaege(self.hass)
            optionen = bereinigen(felder, user_input, {**STANDARD, **vorschlag})
            return self.async_create_entry(title=NAME, data={}, options=optionen)
        personen = len(self.hass.states.async_entity_ids("person")) or 4
        return self.async_show_form(step_id="user", data_schema=schema(felder, {**STANDARD, "personen": personen}))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return HausanalyseOptionsFlow()


class HausanalyseOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return self.async_show_menu(step_id="init", menu_options=[*ABSCHNITTE, "fensterfuehler", "erkennen"])

    async def _abschnitt(self, name: str, user_input: dict[str, Any] | None) -> ConfigFlowResult:
        felder = ABSCHNITTE[name]
        alt = dict(self.config_entry.options or {})
        if user_input is not None:
            return self.async_create_entry(data=bereinigen(felder, user_input, alt))
        return self.async_show_form(step_id=name, data_schema=schema(felder, {**STANDARD, **alt}))

    async def async_step_haus(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._abschnitt("haus", user_input)

    async def async_step_waermepumpe(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._abschnitt("waermepumpe", user_input)

    async def async_step_heizung(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._abschnitt("heizung", user_input)

    async def async_step_strom(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._abschnitt("strom", user_input)

    async def async_step_mobilitaet(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._abschnitt("mobilitaet", user_input)

    async def async_step_geraete(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._abschnitt("geraete", user_input)

    async def async_step_messung(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self._abschnitt("messung", user_input)

    async def async_step_fensterfuehler(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Ab 1.34.0: je Fensterkontakt ein Feld mit seinem Temperaturfühler (Name des Kontakts = Beschriftung).

        Gespeichert wird in ``fenster_fuehler`` nur, was von der automatischen Zuordnung abweicht – so folgt der Rest
        weiter den Räumen; leer = kein Fühler."""
        from homeassistant.util import dt as dt_util  # noqa: PLC0415

        from . import datenquellen  # noqa: PLC0415

        alt = dict(self.config_entry.options or {})
        bereiche, _, geschwister = datenquellen.struktur(
            self.hass, datenquellen.alle_entitaeten(alt), list(alt.get("thermostate") or []))
        D = Daten(jetzt=dt_util.now(), cfg=alt, bereiche=bereiche, geschwister=geschwister)
        automatisch = fuehler_zuordnung(D, nur_automatisch=True)
        felder: dict[str, str] = {}  # Beschriftung → Kontakt
        for eid in automatisch:
            s = self.hass.states.get(eid)
            name = str((s.attributes.get("friendly_name") if s else "") or eid).replace(".", " ")
            felder[name if name not in felder else f"{name} ({eid.split('.', 1)[-1]})"] = eid
        if user_input is not None:
            alt["fenster_fuehler"] = {
                eid: str(user_input.get(name) or "") for name, eid in felder.items()
                if str(user_input.get(name) or "") != automatisch[eid]["fuehler"]}
            return self.async_create_entry(data=alt)
        jetzt = fuehler_zuordnung(D)
        auswahl = selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"], device_class=["temperature"]))
        return self.async_show_form(step_id="fensterfuehler", data_schema=vol.Schema({
            vol.Optional(name, description={"suggested_value": jetzt[eid]["fuehler"] or None}): auswahl
            for name, eid in felder.items()}))

    async def async_step_erkennen(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Automatische Erkennung erneut laufen lassen – füllt nur leere Felder."""
        if user_input is not None:
            vorschlag = await erkennung.vorschlaege(self.hass)
            neu = dict(self.config_entry.options or {})
            for key, wert in vorschlag.items():
                if key in FELDER and not neu.get(key):
                    neu[key] = wert
            return self.async_create_entry(data=neu)
        return self.async_show_form(step_id="erkennen", data_schema=vol.Schema({}))
