"""Ablauf in Home Assistant: Daten holen, analysieren, Messung steuern, speichern, Entitäten aktualisieren."""

from __future__ import annotations

import asyncio
import datetime as dt
import logging
from pathlib import Path
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import assistent as assi
from . import datenquellen, verbund
from .analyse import hinweise, messung, motor
from .analyse import verlauf as befund_verlauf
from .analyse.basis import Daten
from .analyse.energie import GERAETE_ARTEN, GERAETE_NAMEN, geraet_slug
from .auftraege import Rueckfragen
from .const import (
    ANALYSE_MINUTE,
    DATEI_ORDNER,
    DOMAIN,
    FELDER,
    GERAET,
    GERAETE_DATEN_FELDER,
    LIVE_MINUTEN,
    NAME,
    REPO,
    SIGNAL_GERAETE,
    SIGNAL_NEU,
    SIGNAL_TYPENSCHILD,
    SPEICHER_VERSION,
    STANDARD,
    START_VERZOEGERUNG_S,
    VERSION,
)
from .nach_start import async_call_later, async_track_time_interval

_LOGGER = logging.getLogger(__name__)
BEDEUTUNG_EREIGNIS = "pebs_antwort_bedeutung"  # ab 1.33.0, gleich in allen peBs-Integrationen mit lernen.py


class Hausanalyse:
    """Hält Zustand und Ergebnis der Integration und führt die Läufe aus."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.opt: dict[str, Any] = {**STANDARD, **(entry.data or {}), **(entry.options or {})}
        self.speicher: Store[dict[str, Any]] = Store(hass, SPEICHER_VERSION, f"{DOMAIN}.{entry.entry_id}")
        # Verlauf der Befunde mit allen Texten – eigene Datei, weil er mit der Zeit groß wird
        self.verlauf_speicher: Store[dict[str, Any]] = Store(hass, SPEICHER_VERSION, f"{DOMAIN}.{entry.entry_id}.verlauf")
        self.befund_verlauf: dict[str, Any] = befund_verlauf.neu()
        # ausgeblendet: Befunde (bis wann) · geraete_aus: dauerhaft ausgeblendete weitere Geräte (Name, seit wann)
        self.zustand: dict[str, Any] = {"messung": messung.neu(), "ausgeblendet": {}, "antworten": {}, "geraete": {},
                                        "geraete_aus": {}}
        self._geladen = False
        self.ergebnis: dict[str, Any] = {}
        self._alle_befunde: list[dict[str, Any]] = []
        self.daten: dict[str, Any] = {}
        self.status: dict[str, Any] = {"zustand": "startet", "version": VERSION}
        self.letzte_meldung: str | None = None
        self._sperre = asyncio.Lock()
        self._abmelden: list[Any] = []
        self._fuehler_ids: frozenset[str] = frozenset()
        self._fuehler_ab: Any = None
        # Rückfragen an Claude (eigene Datei, beantwortet von der Claude-Aufgabe des peBs Assistenten)
        self.rueckfragen = Rueckfragen(self)

    # ------------------------------------------------------------------ Start und Stopp

    def geraet_info(self) -> DeviceInfo:
        return DeviceInfo(
            identifiers={(DOMAIN, "hausanalyse")},
            name=GERAET,
            manufacturer="peBs",
            model="Analyse von Wärmepumpe, Heizung, PV, Wallbox und Geräten",
            sw_version=VERSION,
            entry_type=DeviceEntryType.SERVICE,
            configuration_url=REPO,
        )

    async def async_laden(self) -> None:
        """Gespeicherten Zustand laden – vor den Plattformen, damit ausgeblendete Geräte gar nicht erst ein Bild bekommen."""
        if self._geladen:
            return
        self._geladen = True
        gespeichert = await self.speicher.async_load()
        if isinstance(gespeichert, dict):
            self.zustand.update(gespeichert)
        self.zustand["messung"] = messung.gueltig(self.zustand.get("messung"))
        # ab 1.24.0: Antworten mit den Zuständen von „Zu tun“ im peBs Assistenten, „7 Tage ausblenden“ wird „später“
        if hinweise.umstellen(self.zustand.setdefault("antworten", {})) + self._ausgeblendet_umstellen():
            self._speichern()
        self.befund_verlauf = befund_verlauf.gueltig(await self.verlauf_speicher.async_load())
        await self.rueckfragen.async_laden()

    async def async_start(self) -> None:
        await self.async_laden()
        # die Bilder der Typenschilder entstehen vor dem Start – jetzt ihren Stand übernehmen
        async_dispatcher_send(self.hass, SIGNAL_TYPENSCHILD, None)
        if self.zustand.get("test_temperatur"):
            self.opt["test_temperatur"] = self.zustand["test_temperatur"]
        self.daten.setdefault("fuehler", datenquellen.fuehler_suchen(self.hass, self.opt))
        ereignis = getattr(er, "EVENT_ENTITY_REGISTRY_UPDATED", None)
        if ereignis:
            self._abmelden.append(self.hass.bus.async_listen(ereignis, self._registry_geaendert))
        self._abmelden.append(self.hass.bus.async_listen(BEDEUTUNG_EREIGNIS, self._bedeutung_von_anderen))
        self._fuehler_abo()
        self._abmelden.append(
            async_track_time_change(self.hass, self._stuendlich, minute=ANALYSE_MINUTE, second=0)
        )
        self._abmelden.append(
            async_track_time_interval(self.hass, self._live, dt.timedelta(minutes=LIVE_MINUTEN), name=f"{DOMAIN} live")
        )
        self._abmelden.append(async_call_later(self.hass, START_VERZOEGERUNG_S, self._erster_lauf))
        self.rueckfragen.async_start()

    @callback
    def async_stop(self) -> None:
        for abmelden in self._abmelden:
            abmelden()
        self._abmelden.clear()
        self.rueckfragen.async_stop()
        if self._fuehler_ab:
            self._fuehler_ab()
            self._fuehler_ab = None

    # ------------------------------------------------------------------ Anlegefühler beim Zuordnen live beobachten

    @callback
    def _fuehler_abo(self) -> None:
        """Beim Zuordnen auf alle Anlegefühler hören – der angewärmte wird sofort erkannt."""
        z = self.zustand.get("messung") or {}
        soll = frozenset(self.daten.get("fuehler") or []) if z.get("phase") == "zuordnung" else frozenset()
        if soll == self._fuehler_ids:
            return
        if self._fuehler_ab:
            self._fuehler_ab()
            self._fuehler_ab = None
        self._fuehler_ids = soll
        if soll:
            self._fuehler_ab = async_track_state_change_event(self.hass, list(soll), self._fuehler_geaendert)

    @callback
    def _fuehler_geaendert(self, event: Event) -> None:
        neu = event.data.get("new_state")
        if neu is None:
            return
        try:
            wert = float(neu.state)
        except (TypeError, ValueError):
            return
        z, meldung = messung.fuehler_wert(self.zustand.get("messung") or messung.neu(), neu.entity_id, wert, dt_util.now().isoformat())
        self.zustand["messung"] = z
        if meldung:
            self.letzte_meldung = meldung
            self._speichern()
            self._fuehler_abo()
            self.hass.async_create_task(self.async_analysieren("Fühler erkannt", voll=False))

    @callback
    def _registry_geaendert(self, event: Event) -> None:
        """Neu gekoppelte Fühler sofort mitnehmen (sonst erst beim nächsten Lauf)."""
        if event.data.get("action") not in ("create", "update"):
            return
        fuehler = datenquellen.fuehler_suchen(self.hass, self.opt)
        if fuehler != self.daten.get("fuehler"):
            self.daten["fuehler"] = fuehler
            self._fuehler_abo()
            if self.daten.get("stunden"):
                # Karte gleich aktualisieren („Gefunden: n“, Plan an die Zahl der Fühler anpassen)
                self.hass.async_create_task(self.async_analysieren("Fühler gekoppelt", voll=False))

    async def _erster_lauf(self, _now: Any = None) -> None:
        await self.async_analysieren("Start", voll=True)

    async def _stuendlich(self, _now: Any = None) -> None:
        await self.async_analysieren("stündlich", voll=True)

    async def _live(self, _now: Any = None) -> None:
        if not self.daten.get("stunden"):
            return
        self.daten["fuehler"] = datenquellen.fuehler_suchen(self.hass, self.opt)
        self._fuehler_abo()
        await self.async_analysieren("live", voll=False)

    # ------------------------------------------------------------------ Analyse

    def _daten(self) -> Daten:
        c = self.daten
        opt = self.wirksame_optionen()
        ids = datenquellen.zustands_ids(opt, c.get("geschwister", {}), c.get("fuehler"), c.get("lampen"))
        meta = {"spruenge": c.get("spruenge", {}), "ausgeblendet": dict(self.zustand.get("ausgeblendet") or {}),
                "antworten": dict(self.zustand.get("antworten") or {}), "geraete_daten": dict(self.zustand.get("geraete") or {}),
                "fuehler": list(c.get("fuehler") or []), "geraete_aus": self.ausgeblendete_geraete(),
                "wissen": list(self.zustand.get("wissen") or [])}
        return Daten(
            jetzt=dt_util.now(),
            cfg=dict(opt),
            zustaende=datenquellen.zustaende(self.hass, ids),
            stunden=c.get("stunden", {}),
            tage=c.get("tage", {}),
            fuenf=c.get("fuenf", {}),
            verlauf=c.get("verlauf", {}),
            vorhersage=c.get("vorhersage", []),
            bereiche=c.get("bereiche", {}),
            etagen=c.get("etagen", {}),
            geschwister=c.get("geschwister", {}),
            lampen=c.get("lampen", {}),
            messung=self.zustand.get("messung") or messung.neu(),
            meta=meta,
        )

    async def async_analysieren(self, grund: str, voll: bool = True) -> dict[str, Any]:
        async with self._sperre:
            start = dt_util.utcnow()
            try:
                if voll or not self.daten.get("stunden"):
                    self.daten = await datenquellen.alles_holen(self.hass, self.wirksame_optionen(), self.zustand.get("messung"))
                    self._fuehler_abo()
                D = self._daten()
                # Messung: stündlich Zwischenergebnis/Weiterschalten, alle 5 Minuten Solltemperaturen halten
                z = self.zustand.get("messung") or messung.neu()
                z, meldung_plan = messung.anpassen(D, z)
                if meldung_plan:
                    self.zustand["messung"] = z
                    self.letzte_meldung = meldung_plan
                    self._speichern()
                    self._fuehler_abo()
                if voll:
                    neu_z, aktionen, meldung = await self.hass.async_add_executor_job(messung.auto, D, z)
                    if aktionen or neu_z is not z:
                        await self._aktionen(aktionen, neu_z)
                    self.zustand["messung"] = neu_z
                    if meldung:
                        self.letzte_meldung = meldung
                    self._speichern()
                else:
                    await self._aktionen(messung.durchsetzen(D, z), z)
                D.messung = self.zustand["messung"]
                ergebnis = await self.hass.async_add_executor_job(motor.analysieren, D)
                self._alle_befunde = ergebnis.pop("_alle", None) or []
                erledigt = ergebnis.pop("_antworten_erledigt", None) or []
                self.ergebnis = ergebnis
                if erledigt:
                    antworten = dict(self.zustand.get("antworten") or {})
                    for bid in erledigt:
                        antworten.pop(bid, None)
                    self.zustand["antworten"] = antworten
                    self._speichern()
                self._verlauf_fortschreiben(voll)
                dauer = (dt_util.utcnow() - start).total_seconds()
                if voll:
                    self.status = {
                        "zustand": "ok",
                        "version": VERSION,
                        "letzte_analyse": dt_util.now().isoformat(),
                        "dauer_s": round(dauer, 1),
                        "grund": grund,
                        "statistiken": len(self.daten.get("stunden", {})),
                        "verlaeufe": len(self.daten.get("verlauf", {})),
                    }
                else:
                    self.status["letzte_aktualisierung"] = dt_util.now().isoformat()
            except Exception as err:  # noqa: BLE001
                _LOGGER.exception("Hausanalyse (%s) fehlgeschlagen", grund)
                self.status = {**self.status, "zustand": "fehler", "fehler": f"{type(err).__name__}: {err}"}
            async_dispatcher_send(self.hass, SIGNAL_NEU)
            return self.ergebnis

    # ------------------------------------------------------------------ Verlauf der Befunde

    def _verlauf_fortschreiben(self, voll: bool) -> None:
        """Alle Befunde dieses Laufs in den Verlauf (auch ausgeblendete); gespeichert wird bei neuen/beendeten Einträgen
        und stündlich."""
        befunde = self._alle_befunde or [b for bereich in (self.ergebnis.get("bereiche") or {}).values()
                                         for b in bereich.get("befunde") or []]
        if befund_verlauf.fortschreiben(self.befund_verlauf, befunde, dt_util.now()) or voll:
            self.verlauf_speicher.async_delay_save(lambda: self.befund_verlauf, 30)
        # ab 1.28.0: jeder angezeigte Befund bekommt sein Datum (erstmals festgestellt, Stand des Textes) für die Karte
        zeiten = befund_verlauf.zeiten(self.befund_verlauf)
        listen = [self._alle_befunde, self.ergebnis.get("befunde") or []] + [b.get("befunde") or [] for b in (self.ergebnis.get("bereiche") or {}).values()]
        for liste in listen:
            for b in liste:
                z = zeiten.get(str(b.get("id")))
                if z:
                    b["seit"], b["stand"] = z["seit"], z["stand"]

    def verlauf(self, tage: float = 14, bereich: str | None = None, nur_beendet: bool = False) -> dict[str, Any]:
        """Gespeicherte Befunde der letzten Tage (für den Dienst und die Karte)."""
        eintraege = befund_verlauf.abfragen(self.befund_verlauf, dt_util.now(), tage, bereich or None, nur_beendet)
        alle = self.befund_verlauf.get("eintraege") or []
        return {"eintraege": eintraege, "anzahl": len(eintraege), "gespeichert": len(alle),
                "aeltester": min((e["seit"] for e in alle), default=None, key=lambda s: dt_util.parse_datetime(s) or dt_util.now())}

    async def async_speichern(self) -> None:
        """Beim Entladen sofort speichern (sonst gingen die letzten Sekunden verloren)."""
        await self.verlauf_speicher.async_save(self.befund_verlauf)
        await self.speicher.async_save(dict(self.zustand))
        await self.rueckfragen.async_speichern()

    @property
    def alle_befunde(self) -> list[dict[str, Any]]:
        """Alle Befunde des letzten Laufs – auch ausgeblendete und die als geändert gemeldeten."""
        return self._alle_befunde or [b for bereich in (self.ergebnis.get("bereiche") or {}).values()
                                      for b in bereich.get("befunde") or []]

    async def async_einstellung(self, feld: str, wert: Any) -> None:
        """Eine Einstellung der Integration ändern (aus einem übernommenen Vorschlag von Claude). Der Wert ist schon
        geprüft und im gespeicherten Format; die Integration startet danach mit der neuen Einstellung neu."""
        if feld not in FELDER:
            raise ValueError(f"Unbekannte Einstellung „{feld}“.")
        optionen = {**dict(self.entry.options or {}), feld: wert}
        _LOGGER.info("Einstellung %s geändert (Vorschlag aus einer Rückfrage an Claude)", feld)
        self.hass.config_entries.async_update_entry(self.entry, options=optionen)

    def naechste_analyse(self) -> dt.datetime:
        jetzt = dt_util.now()
        naechste = jetzt.replace(minute=ANALYSE_MINUTE, second=0, microsecond=0)
        if naechste <= jetzt:
            naechste += dt.timedelta(hours=1)
        return naechste

    # ------------------------------------------------------------------ Messung

    async def async_messung(self, aktion: str) -> str:
        if not self.daten.get("stunden"):
            self.daten = await datenquellen.alles_holen(self.hass, self.wirksame_optionen(), self.zustand.get("messung"))
        self.daten["fuehler"] = datenquellen.fuehler_suchen(self.hass, self.opt)
        D = self._daten()
        z = self.zustand.get("messung") or messung.neu()
        neu_z, aktionen, meldung = await self.hass.async_add_executor_job(messung.schritt, D, z, aktion)
        await self._aktionen(aktionen, neu_z)
        self.zustand["messung"] = neu_z
        self.letzte_meldung = meldung
        self._speichern()
        self._fuehler_abo()
        await self.async_analysieren(f"Messung {aktion}", voll=False)
        return meldung

    async def async_messtemperatur(self, wert: float) -> None:
        """Mess-Solltemperatur: darauf stehen die Thermostate der gemessenen Heizkörper (Ventile offen)."""
        self.opt["test_temperatur"] = wert
        z = self.zustand.get("messung") or messung.neu()
        if z.get("phase") in messung.LAUFEND:
            z["testtemp"] = wert
        self.zustand["test_temperatur"] = wert
        self._speichern()
        await self.async_analysieren("Mess-Solltemperatur", voll=False)

    async def _aktionen(self, aktionen: list[dict[str, Any]], z: dict[str, Any]) -> None:
        for a in aktionen:
            if a["art"] == "wiederherstellen":
                await self._aktionen(messung.wiederherstellen_aktionen(z), z)
                continue
            try:
                await self._aktion(a)
            except (HomeAssistantError, ValueError) as err:
                _LOGGER.warning("Messung: %s fehlgeschlagen: %s", a, err)

    async def _aktion(self, a: dict[str, Any]) -> None:
        eid = a["entity_id"]
        if self.hass.states.get(eid) is None:
            return
        domain = eid.split(".", 1)[0]
        if a["art"] == "solltemp":
            await self.hass.services.async_call("climate", "set_temperature", {"entity_id": eid, "temperature": a["wert"]}, blocking=True)
        elif a["art"] == "aus":
            await self.hass.services.async_call("climate", "set_hvac_mode", {"entity_id": eid, "hvac_mode": "off"}, blocking=True)
        elif a["art"] == "schalter":
            dienst = "turn_on" if a["an"] else "turn_off"
            await self.hass.services.async_call(domain if domain in ("switch", "input_boolean") else "homeassistant", dienst,
                                                {"entity_id": eid}, blocking=True)
        elif a["art"] == "zahl":
            await self.hass.services.async_call(domain if domain in ("number", "input_number") else "number", "set_value",
                                                {"entity_id": eid, "value": a["wert"]}, blocking=True)
        _LOGGER.info("Messung: %s → %s", eid, a)

    # ------------------------------------------------------------------ Gerätedaten und Typenschild-Fotos

    def geraete_liste(self) -> list[tuple[str, str]]:
        """Geräte, zu denen sich Daten und ein Foto vom Typenschild eintragen lassen: (Schlüssel, Name) – ohne ausgeblendete."""
        opt = self.wirksame_optionen()
        liste = [(art, GERAETE_NAMEN[art]) for art in GERAETE_ARTEN if opt.get(art)]
        for eid in _als_liste(opt.get("weitere_geraete")):
            liste.append((eid, self._anzeigename(eid)))
        return liste

    # ------------------------------------------------------------------ Weitere Geräte dauerhaft ausblenden

    def wirksame_optionen(self) -> dict[str, Any]:
        """Die Optionen ohne die ausgeblendeten Geräte – nur damit wird geholt, ausgewertet und angezeigt."""
        aus = self.zustand.get("geraete_aus") or {}
        if not aus:
            return self.opt
        return {**self.opt, "weitere_geraete": [e for e in _als_liste(self.opt.get("weitere_geraete")) if e not in aus]}

    def ausgeblendete_geraete(self) -> list[dict[str, Any]]:
        """Ausgeblendete Geräte, die noch in den Optionen stehen – für die Liste in der Karte (zum Wieder-Einblenden)."""
        aus = self.zustand.get("geraete_aus") or {}
        liste = []
        for eid in _als_liste(self.opt.get("weitere_geraete")):
            if eid not in aus:
                continue
            v = aus.get(eid) or {}
            # gibt es die Entität nicht mehr, bleibt der Name vom Ausblenden
            bekannt = self.hass.states.get(eid) is not None or er.async_get(self.hass).async_get(eid) is not None
            name = self._anzeigename(eid) if bekannt or not v.get("name") else str(v["name"])
            liste.append({"key": eid, "name": name, "seit": v.get("seit")})
        return liste

    async def async_geraet_ausblenden(self, key: str, einblenden: bool = False) -> dict[str, Any]:
        """Ein weiteres Gerät für immer ausblenden – es wird nicht mehr geholt, ausgewertet und angezeigt, auch nicht,
        wenn die Erkennung es wieder vorschlägt – oder wieder einblenden. Gerätedaten und Foto bleiben gespeichert."""
        aus = dict(self.zustand.get("geraete_aus") or {})
        weitere = _als_liste(self.opt.get("weitere_geraete"))
        if einblenden:
            if key not in aus:
                raise ValueError(f"„{key}“ ist nicht ausgeblendet.")
            aus.pop(key)
        elif key in GERAETE_ARTEN:
            raise ValueError(f"{GERAETE_NAMEN[key]} lässt sich nicht ausblenden – welches Gerät das ist (oder keins), "
                             "stellst du in den Optionen der Integration ein.")
        elif key not in weitere:
            raise ValueError(f"„{key}“ ist kein weiteres Gerät der Hausanalyse – möglich sind: {', '.join(weitere) or 'keine'}.")
        elif key not in aus:
            aus[key] = {"name": self._anzeigename(key), "seit": dt_util.now().isoformat()}
        self.zustand["geraete_aus"] = aus
        self._speichern()
        async_dispatcher_send(self.hass, SIGNAL_GERAETE)
        # ein wieder eingeblendetes Gerät braucht seine Statistik – also alles neu holen
        await self.async_analysieren("Gerät eingeblendet" if einblenden else "Gerät ausgeblendet", voll=einblenden)
        return {"geraet": key, "ausgeblendet": not einblenden, "ausgeblendete": self.ausgeblendete_geraete()}

    def _anzeigename(self, eid: str) -> str:
        """Name einer Entität – auch direkt nach dem Start, wenn ihr Zustand noch fehlt (dann aus den Registries)."""
        s = self.hass.states.get(eid)
        if s and s.attributes.get("friendly_name"):
            return str(s.attributes["friendly_name"])
        eintrag = er.async_get(self.hass).async_get(eid)
        if eintrag:
            name = getattr(eintrag, "name", None) or getattr(eintrag, "original_name", None)
            if getattr(eintrag, "has_entity_name", False) and getattr(eintrag, "device_id", None):
                # Gerätename vorne wie in Home Assistant – außer er steht schon im eigenen Namen
                geraet = dr.async_get(self.hass).async_get(eintrag.device_id)
                gname = (geraet.name_by_user or geraet.name) if geraet else None
                if gname and not (name and str(name).startswith(str(gname))):
                    name = f"{gname} {name}" if name else gname
            if name:
                return str(name)
        return eid.split(".", 1)[-1].replace("_", " ")

    def typenschild_pfad(self, key: str) -> str:
        return self.hass.config.path(DATEI_ORDNER, f"typenschild_{geraet_slug(key)}.jpg")

    def _geraet_pruefen(self, key: str) -> None:
        if key not in dict(self.geraete_liste()):
            raise ValueError(f"Unbekanntes Gerät „{key}“ – möglich sind: {', '.join(k for k, _ in self.geraete_liste())}.")

    async def async_geraet_angaben(self, key: str, angaben: dict[str, Any], loeschen: bool = False) -> dict[str, Any]:
        """Daten vom Typenschild bzw. Energielabel eines Geräts speichern (nur die übergebenen Felder; leer = löschen)."""
        self._geraet_pruefen(key)
        alle = dict(self.zustand.get("geraete") or {})
        if loeschen:
            alle.pop(key, None)
            await self.hass.async_add_executor_job(_datei_loeschen, self.typenschild_pfad(key))
        else:
            g = dict(alle.get(key) or {})
            for feld in GERAETE_DATEN_FELDER:
                if feld not in angaben:
                    continue
                wert = angaben[feld]
                if feld in ("etikett_kwh", "baujahr"):
                    try:
                        zahl = float(str(wert).replace(",", ".")) if wert not in (None, "") else 0.0
                    except ValueError:
                        zahl = 0.0
                    if zahl > 0:
                        g[feld] = int(zahl) if feld == "baujahr" else round(zahl, 3)
                    else:
                        g.pop(feld, None)
                elif str(wert or "").strip():
                    g[feld] = str(wert).strip()[:500]
                else:
                    g.pop(feld, None)
            g["geaendert"] = dt_util.now().isoformat()
            alle[key] = g
        self.zustand["geraete"] = alle
        self._speichern()
        async_dispatcher_send(self.hass, SIGNAL_TYPENSCHILD, key)
        await self.async_analysieren("Gerätedaten", voll=False)
        return {"geraet": key, "angaben": alle.get(key)}

    async def async_typenschild_speichern(self, key: str, daten: bytes) -> dict[str, Any]:
        """Foto vom Typenschild speichern (JPEG, PNG oder WebP); es erscheint als Bild-Entität des Geräts."""
        self._geraet_pruefen(key)
        if daten[:3] == b"\xff\xd8\xff":
            typ = "image/jpeg"
        elif daten[:8] == b"\x89PNG\r\n\x1a\n":
            typ = "image/png"
        elif daten[:4] == b"RIFF" and daten[8:12] == b"WEBP":
            typ = "image/webp"
        else:
            raise ValueError("Das ist kein Foto (JPEG, PNG oder WebP).")
        await self.hass.async_add_executor_job(_datei_schreiben, self.typenschild_pfad(key), daten)
        alle = dict(self.zustand.get("geraete") or {})
        g = dict(alle.get(key) or {})
        g.update({"foto": dt_util.now().isoformat(), "foto_typ": typ})
        alle[key] = g
        self.zustand["geraete"] = alle
        self._speichern()
        async_dispatcher_send(self.hass, SIGNAL_TYPENSCHILD, key)
        await self.async_analysieren("Typenschild", voll=False)
        return {"geraet": key, "foto": g["foto"], "bytes": len(daten)}

    # ------------------------------------------------------------------ Befunde beantworten und ausblenden

    def _befund(self, befund_id: str) -> dict[str, Any] | None:
        for b in self._alle_befunde:
            if b.get("id") == befund_id:
                return b
        for bereich in (self.ergebnis.get("bereiche") or {}).values():
            for b in bereich.get("befunde") or []:
                if b.get("id") == befund_id:
                    return b
        return None

    def _befund_stand(self, befund_id: str) -> dict[str, Any] | None:
        """Stand der Antwort, wie ihn die letzte Analyse zeigt (mit „besteht weiterhin“) – None ohne Antwort."""
        a = (self._befund(befund_id) or {}).get("antwort")
        return a if isinstance(a, dict) and a.get("status") else None

    # ------------------------------------------------------------------ peBs Assistent „Zu entscheiden“ (ab 1.27.0)

    def assistent_offen(self, mit_verworfen: bool = False) -> dict[str, Any]:
        """Befunde „zu prüfen“ und Claudes offene Vorschläge als Gruppen für „Zu entscheiden“."""
        return {"ok": True, "name": NAME,
                "gruppen": assi.gruppen(self.alle_befunde, self.ergebnis.get("bereiche"), self.rueckfragen.liste,
                                        dt_util.now().date().isoformat(), mit_verworfen, self.eigene_antworten(), self._messwerte,
                                        assi.antworten_mit_wissen(self.zustand.get("wissen"), self.zustand.get("antworten")))}

    def _messwerte(self, b: dict[str, Any]) -> dict[str, Any]:
        """Messwerte zu einem Befund (ab 1.35.0): `tabelle` = Stand jetzt, `verlauf` = Diagramm aus dem Verlauf."""
        reg, areas = er.async_get(self.hass), ar.async_get(self.hass)
        dreg = dr.async_get(self.hass)

        def name(eid: str) -> str:
            st = self.hass.states.get(eid)
            return str((st.attributes.get("friendly_name") if st else "") or eid)

        def raum(eid: str) -> str:
            e = reg.async_get(eid)
            geraet = dreg.async_get(e.device_id) if e and e.device_id else None
            a = areas.async_get_area((e.area_id if e else None) or (geraet.area_id if geraet else None) or "")
            return a.name if a else ""

        namen: dict[str, str] = {}
        for f in ("raumfuehler", "thermostate", "raumregler") if str(b.get("id") or "").startswith("heizung") else \
                ("fenster",) if str(b.get("id") or "").startswith("fenster") else ():
            for eid in self.opt.get(f) or []:
                namen[str(eid)] = f"{name(eid)} | {raum(eid)}" if f != "fenster" else name(eid)
        ids = [e for e in assi.entitaeten(b, self.opt, namen) if self.hass.states.get(e) is not None]
        if not ids:
            return {}
        zeilen = []
        for eid in ids:
            st = self.hass.states.get(eid)
            einheit = str(st.attributes.get("unit_of_measurement") or "")
            wert: Any = st.state
            hinweis = ""
            if eid.startswith("climate."):
                wert, einheit = st.attributes.get("current_temperature"), "°C"
                if st.attributes.get("temperature") is not None:
                    hinweis = f"eingestellt: {st.attributes['temperature']} °C"
            elif eid.startswith("binary_sensor."):
                wert = {"on": "offen" if "fenster" in str(b.get("id")) else "an", "off": "zu" if "fenster" in str(b.get("id"))
                        else "aus", "unavailable": "nicht erreichbar", "unknown": "unbekannt"}.get(st.state, st.state)
                hinweis = f"seit {dt_util.as_local(st.last_changed).strftime('%d.%m. %H:%M')}"
            else:
                try:
                    wert = round(float(st.state), 2)
                except (TypeError, ValueError):
                    wert = {"unavailable": "nicht erreichbar", "unknown": "unbekannt"}.get(st.state, st.state)
            zeilen.append({"name": name(eid), "wert": wert, "einheit": einheit, "hinweis": hinweis})
        return {"tabelle": zeilen, "tabelle_titel": "Messwerte jetzt", "verlauf": {"entitaeten": ids, "stunden": 72}}

    async def async_assistent_entscheiden(self, gruppe: str, eid: str, aktion: str,
                                          werte: dict[str, Any] | None) -> dict[str, Any]:
        """Antwort aus „Zu entscheiden“ – dieselben Wege wie die Karte."""
        if gruppe == assi.GRUPPE_VORSCHLAEGE or aktion.startswith("vorschlag:"):
            vid = aktion.split(":", 1)[1] if aktion.startswith("vorschlag:") else eid
            auftrag, _, nr = vid.rpartition(":")
            was = "uebernehmen" if aktion != "nicht" else "vorschlag_ablehnen"
            try:
                r = await self.rueckfragen.async_auftrag({"aktion": was, "auftrag": auftrag, "vorschlag": nr})
            except HomeAssistantError as err:
                return {"ok": False, "fehler": str(err)}
            return {"ok": True, "text": r.get("hinweis") or ("Übernommen." if was == "uebernehmen" else "Nicht übernommen.")}
        if gruppe == assi.GRUPPE_ANTWORTEN:  # ab 1.28.0: Was bedeutet eine eigene Antwort?
            return await self.async_antwort_bedeutung(assi.antwort_text(eid, self.eigene_antworten()), aktion)
        if gruppe != assi.GRUPPE_BEFUNDE:
            return {"ok": False, "fehler": f"Unbekannter Bereich „{gruppe}“."}
        if self._befund(eid) is None:
            return {"ok": False, "fehler": "Diesen Befund gibt es nicht mehr."}
        try:
            a = assi.befund_antwort(aktion, werte)
        except ValueError as err:
            return {"ok": False, "fehler": str(err)}
        r = await self.async_beantworten(eid, a["antwort"], a["notiz"], a["spaeter"], eigen=a.get("eigen"))
        if not r.get("ok", True):
            return {"ok": False, "fehler": r.get("fehler") or "Nicht gespeichert."}
        return {"ok": True, "text": r.get("text") or "Gespeichert."}

    def eigene_antworten(self) -> list[dict[str, Any]]:
        """Eigene Antworten des Nutzers (ab 1.28.0) für Karte und Assistent: [{text, bedeutung, name}]."""
        return hinweise.eigene_liste(self.zustand.get("eigene_antworten"))

    async def _bedeutung_von_anderen(self, ereignis: Any) -> None:
        """Ab 1.33.0: In einer anderen peBs-Integration hast du gesagt, was eine eigene Antwort bedeutet – gilt auch hier."""
        d = ereignis.data
        text = hinweise.eigen_sauber(d.get("text"))
        if d.get("von") == DOMAIN or not text or d.get("bedeutung") not in hinweise.BEDEUTUNGEN:
            return
        eigene = dict(self.zustand.get("eigene_antworten") or {})
        hinweise.eigen_merken(eigene, text, dt_util.now().isoformat())
        self.zustand["eigene_antworten"] = eigene
        await self.async_antwort_bedeutung(text, d["bedeutung"], melden=False)

    async def async_antwort_bedeutung(self, text: str, bedeutung: str, melden: bool = True) -> dict[str, Any]:
        """Was eine eigene Antwort bedeutet (aus „Zu entscheiden“ im peBs Assistenten oder der Karte): gilt ab sofort für
        alle Befunde, die so beantwortet sind, und für jede spätere Wahl dieser Antwort."""
        if bedeutung not in hinweise.BEDEUTUNGEN:
            return {"ok": False, "fehler": f"Unbekannte Bedeutung „{bedeutung}“."}
        eigene = dict(self.zustand.get("eigene_antworten") or {})
        e = eigene.get(hinweise.eigen_schluessel(text))
        if not isinstance(e, dict):
            return {"ok": False, "fehler": "Diese Antwort gibt es nicht mehr."}
        eigene[hinweise.eigen_schluessel(text)] = {**e, "bedeutung": bedeutung, "gedeutet": False}
        self.zustand["eigene_antworten"] = eigene
        self._speichern()
        betroffen = [bid for bid, a in (self.zustand.get("antworten") or {}).items()
                     if isinstance(a, dict) and hinweise.eigen_schluessel(a.get("eigen")) == hinweise.eigen_schluessel(text)]
        for bid in betroffen:
            await self.async_beantworten(bid, "eigen", eigen=e["text"])
        if not betroffen:
            async_dispatcher_send(self.hass, SIGNAL_NEU)
        if melden:  # ab 1.33.0: die anderen peBs-Integrationen fragen danach nicht noch einmal
            self.hass.bus.async_fire(BEDEUTUNG_EREIGNIS, {"text": e["text"], "bedeutung": bedeutung, "von": DOMAIN})
        return {"ok": True, "text": f"„{e['text']}“ bedeutet jetzt „{hinweise.STATUS_TEXT.get(bedeutung, bedeutung)}“"
                                    + (f" – {len(betroffen)} Befund{'e' if len(betroffen) != 1 else ''} angepasst." if betroffen else ".")}

    async def async_beantworten(self, befund_id: str, antwort: str, notiz: str | None = None,
                                spaeter: str | None = None, *, von: str = "", auftrag: str = "",
                                frueher: dict[str, Any] | None = None, eigen: str | None = None) -> dict[str, Any]:
        """Antwort auf einen Befund – ab 1.24.0 mit den Zuständen von „Zu tun“ im peBs Assistenten (``hinweise``):
        antwort = Zustand (offen, zu_pruefen, zu_klaeren, wartet, spaeter mit Tag, erledigt, hat_sich_erledigt,
        abgelehnt, ignoriert; frühere Werte gelten weiter: gewollt = nichts zu tun, geaendert = erledigt) oder
        „notiz“ (nur die Notiz ändern). notiz None: die bisherige Notiz bleibt – auch wenn der Befund wieder „offen“
        steht; nur „zuruecksetzen“ (bis 1.23 „Antwort zurücknehmen“) nimmt alles zurück. von/auftrag (ab 1.23.0): von
        Claude abgehakt (Feld erledigt in auftrag_speichern); frueher: die Notiz davor – beim Zurücksetzen nach
        „Rückgängig“ bleibt sie stehen.
        Antwort {befund_id, ok, antwort, status, spaeter, text, vorher} – vorher für „Rückgängig“ in der Karte."""
        antworten = dict(self.zustand.get("antworten") or {})
        jetzt = dt_util.now()
        heute = jetzt.date().isoformat()
        alt = hinweise.neu_lesen(antworten.get(befund_id))
        befund = self._befund(befund_id) or {}
        vor = self._befund_stand(befund_id) or hinweise.stand(alt, heute)
        titel = befund.get("titel") or alt.get("titel") or ""
        notiz_neu = None if notiz is None else str(notiz).strip()[:1000]
        neu: dict[str, Any] | None
        # ab 1.28.0: eigene Antwort (freier Text) – gilt als der Zustand, den sie bedeutet; unklar = „zu klären“
        eigen_text, unklar = "", False
        if antwort == "eigen":
            eigen_text = hinweise.eigen_sauber(eigen)
            if not eigen_text:
                return {"befund_id": befund_id, "ok": False, "fehler": "Bitte die eigene Antwort eintippen."}
            eigene = dict(self.zustand.get("eigene_antworten") or {})
            e = hinweise.eigen_merken(eigene, eigen_text, jetzt.isoformat())
            self.zustand["eigene_antworten"] = eigene
            eigen_text = e["text"]
            unklar = not e.get("bedeutung")
            antwort = e.get("bedeutung") or "zu_klaeren"
        if antwort == "notiz":
            neu = {**alt} if alt else {"status": "offen", "zeit": jetzt.isoformat(), "von": "hand", "tag": heute,
                                       "titel": titel, "text": befund.get("text") or ""}
            neu["notiz"] = notiz_neu or ""
            if not neu["notiz"] and neu.get("status") == "offen" and not neu.get("spaeter"):
                neu = None
        else:
            try:
                neu = hinweise.antwort_neu(antwort, spaeter, heute, jetzt.isoformat(), von or "hand")
            except ValueError as err:
                return {"befund_id": befund_id, "ok": False, "fehler": str(err)}
            n = notiz_neu if notiz_neu is not None else alt.get("notiz")
            if antwort == "zuruecksetzen":  # alles zurück – nach „Rückgängig“ (Claude) bleibt die Notiz von davor
                n = str((frueher or {}).get("notiz") or "")[:1000]
            if neu is None and n:
                neu = {"status": "offen", "zeit": jetzt.isoformat(), "von": "hand"}  # wieder offen, die Notiz bleibt
            if neu is not None:
                neu.update({"tag": heute, "titel": titel, "text": befund.get("text") or alt.get("text") or ""})
                if n:
                    neu["notiz"] = n
                if von:
                    neu["auftrag"] = str(auftrag)[:40]
                if eigen_text:
                    neu["eigen"] = eigen_text
        # ab 1.28.0: „stimmt nicht“ merkt sich die Integration als Wissen – zurückgenommen, wenn der Stand wieder wechselt
        # ab 1.30.0 (Wunsch des Nutzers): jede Antwort mit Notiz – der Eintrag gehört zur gültigen Antwort (gleiche zeit)
        if hinweise.merkbar(alt) or hinweise.merkbar(neu):
            wissen = list(self.zustand.get("wissen") or [])
            if hinweise.merkbar(alt):
                hinweise.wissen_zurueck(wissen, befund_id, str(alt.get("zeit") or ""))
            if hinweise.merkbar(neu):
                st_neu = hinweise.stand(neu, heute)["status"]
                hinweise.wissen_merken(wissen, befund_id, {"titel": titel, "text": befund.get("text") or alt.get("text") or ""},
                                       (neu or {}).get("notiz") or "", (neu or {}).get("eigen") or "",
                                       str((neu or {}).get("zeit") or jetzt.isoformat()), st_neu)
            self.zustand["wissen"] = wissen
        if neu is None:
            antworten.pop(befund_id, None)
        else:
            antworten[befund_id] = neu
        self.zustand["antworten"] = antworten
        self._speichern()
        self._verbund_melden(verbund.meldung(befund_id, hinweise.verbund_status(alt, heute),
                                             hinweise.verbund_status(neu, heute), titel))
        await self.async_analysieren(f"Antwort {antwort}", voll=False)
        st = self._befund_stand(befund_id) or hinweise.stand(neu, heute)
        if antwort == "notiz":
            text = "Notiz gespeichert." if (neu or {}).get("notiz") else "Notiz entfernt."
        else:
            text = hinweise.text(st)
            if st["status"] == "erledigt":
                text += f" Besteht der Befund in {motor.GEAENDERT_STUNDEN} Stunden noch, steht er wieder offen."
            if st["status"] == "falsch":
                text = ("Gemerkt: Die Meldung stimmt nicht. Kommt sie wieder, steht das dabei"
                        + (" – schreib am besten noch ins Notizfeld, was wirklich war." if not (neu or {}).get("notiz") else "."))
            if eigen_text:
                text = (f"„{eigen_text}“ kenne ich noch nicht – der Befund steht auf „zu klären“. Was die Antwort bedeutet, "
                        "fragt dich der Persönliche Assistent unter „Zu entscheiden“." if unklar
                        else f"„{eigen_text}“ verstanden als „{hinweise.STATUS_TEXT.get(antwort, antwort)}“. " + text)
        return {"befund_id": befund_id, "ok": True, "antwort": antworten.get(befund_id), "status": st["status"],
                "spaeter": st.get("spaeter", ""), "text": text,
                "vorher": {"status": vor["status"], "spaeter": vor.get("spaeter", "")},
                "eigene_antworten": self.eigene_antworten()}

    def _verbund_melden(self, m: dict[str, Any] | None) -> None:
        """peBs-Verbund (ab 1.19.0): Antwort auf einen Befund an die Zentrale im peBs Assistenten – sie schließt
        Aufgaben und Claude-Fragen, die über „Weitergeben“ aus dem Befund entstanden sind."""
        if not m or not self.hass.services.has_service("pebs_assistent", "verbund_status"):
            return

        async def melden() -> None:
            try:
                async with asyncio.timeout(30):
                    await self.hass.services.async_call("pebs_assistent", "verbund_status",
                                                        {"herkunft": DOMAIN, **m}, blocking=True)
            except Exception as err:  # noqa: BLE001 – ohne Zentrale bleibt alles hier, wie es ist
                _LOGGER.debug("Hausanalyse: Meldung an den peBs-Verbund fehlgeschlagen: %s", err)

        self.hass.async_create_task(melden())

    async def async_ausblenden(self, befund_id: str, tage: float) -> None:
        """„N Tage ausblenden“ (Dienst befund_ausblenden, Vorschlag von Claude) – ab 1.24.0 dasselbe wie „später“ bis zu
        diesem Tag: der Befund steht zugeklappt unter „Zurückgestellt“. 0 Tage holt einen zurückgestellten zurück."""
        heute = dt_util.now().date().isoformat()
        if tage > 0:
            await self.async_beantworten(befund_id, "spaeter", spaeter=hinweise.spaeter_in_tagen(tage, heute))
            return
        aus = dict(self.zustand.get("ausgeblendet") or {})
        if aus.pop(befund_id, None) is not None:
            self.zustand["ausgeblendet"] = aus
            self._speichern()
        if hinweise.stand((self.zustand.get("antworten") or {}).get(befund_id), heute)["status"] == "spaeter":
            await self.async_beantworten(befund_id, "offen")
        else:
            await self.async_analysieren("einblenden", voll=False)

    def _ausgeblendet_umstellen(self) -> int:
        """Bis 1.23 ausgeblendete Befunde („7 Tage ausblenden“) als „später“ bis zu diesem Tag – so stehen sie unter
        „Zurückgestellt“ und lassen sich zurückholen; abgeschlossene bleiben, wie sie sind. Antwort: wie viele Einträge
        es gab (dann speichern)."""
        aus = self.zustand.get("ausgeblendet") or {}
        if not aus:
            return 0
        jetzt = dt_util.now()
        morgen = (jetzt.date() + dt.timedelta(days=1)).isoformat()
        antworten = self.zustand.setdefault("antworten", {})
        for bid, bis in aus.items():
            ende = dt_util.parse_datetime(str(bis))
            alt = hinweise.neu_lesen(antworten.get(bid))
            if ende is None or ende <= jetzt or alt.get("status") in hinweise.ABSCHLUSS:
                continue
            antworten[bid] = {**alt, "status": "offen", "spaeter": max(ende.astimezone(jetzt.tzinfo).date().isoformat(), morgen),
                              "zeit": jetzt.isoformat(), "von": alt.get("von") or "hand"}
        self.zustand["ausgeblendet"] = {}
        return len(aus)

    @callback
    def _speichern(self) -> None:
        self.speicher.async_delay_save(lambda: dict(self.zustand), 10)


def _als_liste(wert: Any) -> list[str]:
    """Eine Option mit einer oder mehreren Entitäten als Liste."""
    if not wert:
        return []
    return [wert] if isinstance(wert, str) else [str(e) for e in wert if e]


def _datei_schreiben(pfad: str, daten: bytes) -> None:
    ziel = Path(pfad)
    ziel.parent.mkdir(parents=True, exist_ok=True)
    zwischen = ziel.with_suffix(".tmp")
    zwischen.write_bytes(daten)
    zwischen.replace(ziel)


def _datei_loeschen(pfad: str) -> None:
    Path(pfad).unlink(missing_ok=True)
