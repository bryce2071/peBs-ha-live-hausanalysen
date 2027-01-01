"""Führt alle Analysen aus und fasst sie zusammen: Gesamtstatus, Befunde nach Wichtigkeit, Kennzahlen."""

from __future__ import annotations

import datetime as dt
import traceback
from typing import Any

from . import (
    fenster,
    geraete,
    hinweise,
    licht,
    messung,
    messwerte,
    mobilitaet,
    pv,
    raeume,
    strom,
    waermepumpe,
)
from .basis import RANG, STUFE_TEXT, Bereich, Daten, hoechste

MODULE = (waermepumpe, raeume, strom, pv, mobilitaet, geraete, licht, fenster, messwerte)
NAMEN = {
    waermepumpe.KEY: ("Wärmepumpe", "mdi:heat-pump"),
    raeume.KEY: ("Räume & Heizkörper", "mdi:radiator"),
    strom.KEY: ("Strom & Verbrauch", "mdi:home-lightning-bolt"),
    pv.KEY: ("PV & Akku", "mdi:solar-power-variant"),
    mobilitaet.KEY: ("Wallbox & E-Auto", "mdi:car-electric"),
    geraete.KEY: ("Haushaltsgeräte", "mdi:washing-machine"),
    licht.KEY: ("Licht", "mdi:lightbulb-group-outline"),
    fenster.KEY: ("Fenster & Lüften", "mdi:window-open-variant"),
    messwerte.KEY: ("Messwerte & Sensoren", "mdi:database-check-outline"),
    messung.KEY: ("Heizkörper-Messung", "mdi:clipboard-pulse-outline"),
}
BEREICHE = tuple(m.KEY for m in MODULE) + (messung.KEY,)
# „erledigt“ (bis 1.23 „Geändert“): so lange abgeschlossen, danach wieder offen, wenn der Befund noch besteht
GEAENDERT_STUNDEN = 12


def _ausgeblendet(D: Daten, befund_id: str) -> bool:
    bis = (D.meta.get("ausgeblendet") or {}).get(befund_id)
    if not bis:
        return False
    try:
        return dt.datetime.fromisoformat(bis) > D.jetzt
    except ValueError:
        return False


def _zeit(wert: Any) -> dt.datetime | None:
    try:
        return dt.datetime.fromisoformat(str(wert)) if wert else None
    except ValueError:
        return None


def _antworten_anwenden(D: Daten, ergebnisse: list[Bereich]) -> list[str]:
    """Antworten des Nutzers auf die Befunde anwenden – Zustände wie „Zu tun“ im peBs Assistenten (ab 1.24.0,
    ``hinweise.py``).

    Abgeschlossen (erledigt, nichts zu tun, nein – mache ich nicht, ignoriert) und zurückgestellt (später, bis zum Tag)
    zählen nicht mehr als Problem: Stufe „ok“, die eigentliche steht in ``antwort.stufe_vorher`` – die Karte zeigt sie
    zugeklappt unter „Erledigt“ bzw. „Zurückgestellt“. „Erledigt“ gilt GEAENDERT_STUNDEN; besteht der Befund danach
    noch, steht er wieder offen mit „besteht weiterhin“ (``besteht``). Zu prüfen, zu klären, wartet und eine Notiz
    ändern an der Stufe nichts. ``antwort`` am Befund = ``hinweise.stand`` (dazu stufe_vorher, besteht).

    Liefert die Kennungen, deren Antwort sich erledigt hat (sie fällt weg): „erledigt“, und der Befund ist weg oder hat
    an einem neuen Tag einen neuen Stand; „später“ mit verstrichenem Tag, und der Befund ist weg.
    """
    antworten = D.meta.get("antworten") or {}
    if not antworten:
        return []
    heute = D.heute.isoformat()
    vorhanden = {x.id for b in ergebnisse for x in b.befunde}
    erledigt: list[str] = []
    for bid, roh in antworten.items():
        a = hinweise.neu_lesen(roh)
        if bid not in vorhanden and (a.get("status") in ("erledigt", "falsch") or (a.get("spaeter") and str(a["spaeter"]) <= heute
                                                                         and a.get("status") not in hinweise.ABSCHLUSS)):
            erledigt.append(bid)
    for b in ergebnisse:
        for x in b.befunde:
            a = hinweise.neu_lesen(antworten.get(x.id))
            if not a:
                continue
            st: dict[str, Any] = hinweise.stand(a, heute)
            if a.get("status") == "erledigt":
                if a.get("tag") != heute and a.get("text") and x.text != a.get("text"):
                    erledigt.append(x.id)
                    continue
                gemeldet = _zeit(a.get("zeit"))
                if not (gemeldet and D.jetzt - gemeldet < dt.timedelta(hours=GEAENDERT_STUNDEN)):
                    st = {**st, "status": "offen", "offen": True, "zu": False, "besteht": True}
            if not st["offen"]:
                st["stufe_vorher"] = x.stufe
                x.stufe = "ok"
            x.antwort = st
    return erledigt


WISSEN_ZURUECKSTUFEN = 2


def _wissen_anwenden(D: Daten, ergebnisse: list[Bereich]) -> None:
    """Wissen aus „stimmt nicht“ (ab 1.28.0): Kommt ein Befund wieder, den der Nutzer schon als falsch gemeldet hat,
    trägt er das mit (``wissen``: wie oft, zuletzt wann, was er dazu schrieb). Ab ``WISSEN_ZURUECKSTUFEN`` Meldungen wird
    eine Verbesserung zur neutralen Info – Warnungen und Störungen bleiben, was sie sind (lieber einmal zu viel)."""
    wissen = D.meta.get("wissen") or []
    if not wissen:
        return
    for b in ergebnisse:
        for x in b.befunde:
            w = hinweise.wissen_zu(wissen, x.id, str(hinweise.neu_lesen((D.meta.get("antworten") or {}).get(x.id)).get("zeit") or ""))
            if not w:
                continue
            x.wissen = w
            if w["anzahl"] >= WISSEN_ZURUECKSTUFEN and x.stufe == "hinweis":
                x.stufe = "info"
                x.wertung = "neutral"
                w["zurueckgestuft"] = True


def analysieren(D: Daten) -> dict[str, Any]:
    ergebnisse: list[Bereich] = []
    for modul in MODULE:
        try:
            ergebnisse.append(modul.analysieren(D))
        except Exception as err:  # noqa: BLE001 – ein Modul darf die anderen nicht mitreißen
            name, symbol = NAMEN[modul.KEY]
            b = Bereich(modul.KEY, name, symbol)
            b.neu("fehler", "info", "Analyse fehlgeschlagen", f"{type(err).__name__}: {err}",
                  werte={"verlauf": traceback.format_exc(limit=4)[-1500:]}, symbol="mdi:bug-outline")
            ergebnisse.append(b)
    try:
        ergebnisse.append(messung.bereich(D))
    except Exception as err:  # noqa: BLE001
        b = Bereich(messung.KEY, *NAMEN[messung.KEY])
        b.neu("fehler", "info", "Anzeige der Messung fehlgeschlagen", f"{type(err).__name__}: {err}", symbol="mdi:bug-outline")
        ergebnisse.append(b)

    _wissen_anwenden(D, ergebnisse)
    erledigt = _antworten_anwenden(D, ergebnisse)
    # für den Verlauf alle Befunde mit ihrer eigentlichen Stufe (eine Antwort beginnt keinen neuen Eintrag) – auch
    # die ausgeblendeten (bis 1.23, „7 Tage ausblenden“)
    alle = [{**x.als_dict(), "stufe": (x.antwort or {}).get("stufe_vorher") or x.stufe,
             "ausgeblendet": _ausgeblendet(D, x.id)} for b in ergebnisse for x in b.befunde]
    for b in ergebnisse:
        b.befunde = [x for x in b.befunde if not _ausgeblendet(D, x.id)]

    befunde = sorted(
        (x for b in ergebnisse for x in b.befunde),
        key=lambda x: (-RANG.get(x.stufe, 0), BEREICHE.index(x.bereich) if x.bereich in BEREICHE else 99, x.titel),
    )
    status = hoechste((x.stufe for x in befunde if x.stufe != "info"), "ok")
    anzahl = {s: sum(1 for x in befunde if x.stufe == s) for s in ("alarm", "warnung", "hinweis", "info")}
    wichtig = [x for x in befunde if RANG[x.stufe] >= RANG["hinweis"]]
    if status == "ok":
        text = "Alles in Ordnung" + (f" – {anzahl['info']} Infos" if anzahl["info"] else "") + "."
    else:
        teile = []
        for s, wort in (("alarm", "Störung"), ("warnung", "Warnung"), ("hinweis", "Verbesserung")):
            n = anzahl[s]
            if n:
                teile.append(f"{n} {wort}{'en' if n > 1 and s != 'alarm' else ''}" if s != "alarm" else f"{n} Störung{'en' if n > 1 else ''}")
        text = ", ".join(teile) + ": " + "; ".join(x.titel for x in wichtig[:3]) + ("…" if len(wichtig) > 3 else "")
    kpi: dict[str, float | None] = {}
    for b in ergebnisse:
        kpi.update(b.kpi)
    messung_bereich = next((b for b in ergebnisse if b.key == messung.KEY), None)
    return {
        "zeit": D.jetzt.isoformat(),
        "status": status,
        "status_text": STUFE_TEXT[status],
        "zusammenfassung": text,
        "anzahl": anzahl,
        "bereiche": {b.key: b.als_dict() for b in ergebnisse},
        "befunde": [x.als_dict() for x in befunde[:60]],
        "kpi": kpi,
        "messung": (messung_bereich.extra.get("ansicht") if messung_bereich else None) or {},
        "_alle": alle,
        "_antworten_erledigt": erledigt,
    }
