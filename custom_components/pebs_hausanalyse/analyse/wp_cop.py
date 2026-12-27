"""COP laut Schätzung der Wärmepumpen-Steuerung: Stundenwerte der letzten Tage neben Außen- und Vorlauftemperatur.

Die Sensoren (z. B. „Geschätzter Wasser Inverter COP Heizen WP1“ der ISG) haben keine Langzeitstatistik und sind ohne
laufenden Verdichter „nicht verfügbar“ – deshalb aus dem Verlauf, je Stunde nach Dauer gewichtet.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from .basis import Bereich, Daten, de

TAGE = 7
MINDEST_S = 300  # so lange muss die Wärmepumpe in der Stunde gelaufen sein
COP_MIN, COP_MAX = 1.0, 10.0  # darüber und darunter: Anlaufen oder Abtauen, kein Betriebswert


def stundenwerte(D: Daten, eid: str | None, start: dt.datetime, anzahl: int) -> tuple[list[float | None], list[float]]:
    """Je Stunde der nach Dauer gewichtete COP und die Laufzeit in Sekunden."""
    summe, dauer = [0.0] * anzahl, [0.0] * anzahl
    for von, bis, wert in D.zustand_reihe(eid, start):
        if wert is None or not COP_MIN <= wert <= COP_MAX:
            continue
        while von < bis:
            i = int((von - start).total_seconds() // 3600)
            if i >= anzahl:
                break
            ende = min(bis, start + dt.timedelta(hours=i + 1))
            s = (ende - von).total_seconds()
            summe[i] += wert * s
            dauer[i] += s
            von = ende
    return [round(q / s, 2) if s >= MINDEST_S else None for q, s in zip(summe, dauer, strict=True)], dauer


def _temperatur(D: Daten, eid: str | None, start: dt.datetime, anzahl: int) -> list[float | None]:
    werte: list[float | None] = [None] * anzahl
    for z in D.stundenzeilen(eid, start):
        i = int((z.start - start).total_seconds() // 3600)
        if 0 <= i < anzahl and z.mittel is not None:
            werte[i] = round(z.mittel, 1)
    return werte


def verlauf(D: Daten) -> dict[str, Any] | None:
    heizen, ww = D.c("wp_cop_heizen"), D.c("wp_cop_ww")
    if not (heizen or ww):
        return None
    ende = D.jetzt.replace(minute=0, second=0, microsecond=0) + dt.timedelta(hours=1)
    anzahl = TAGE * 24
    start = ende - dt.timedelta(hours=anzahl)
    h, dauer_h = stundenwerte(D, heizen, start, anzahl)
    w, dauer_w = stundenwerte(D, ww, start, anzahl)
    if not any(x is not None for x in (*h, *w)):
        return None

    def mittel(werte: list[float | None], dauer: list[float], stunden: int) -> float | None:
        paare = [(x, s) for x, s in zip(werte[-stunden:], dauer[-stunden:], strict=True) if x is not None]
        return sum(x * s for x, s in paare) / sum(s for _, s in paare) if paare else None

    return {
        "start": start.isoformat(), "heizen": h, "ww": w,
        "aussen": _temperatur(D, D.c("aussentemp"), start, anzahl),
        "vorlauf": _temperatur(D, D.c("wp_vorlauf") or D.c("hk_vorlauf_ist"), start, anzahl),
        "mittel": {"heizen_24h": mittel(h, dauer_h, 24), "heizen_7t": mittel(h, dauer_h, anzahl),
                   "ww_24h": mittel(w, dauer_w, 24), "ww_7t": mittel(w, dauer_w, anzahl)},
    }


def ergaenzen(D: Daten, B: Bereich) -> None:
    v = verlauf(D)
    if not v:
        return
    m = v["mittel"]
    for key, name in (("heizen", "Heizen"), ("ww", "Warmwasser")):
        tag, woche = m[f"{key}_24h"], m[f"{key}_7t"]
        if woche is None:
            continue
        B.kennzahl(f"cop_schaetzung_{key}", f"COP {name} laut Steuerung (geschätzt)", tag, "", 1,
                   text=None if tag is not None else "–", symbol="mdi:chart-line",
                   vergleich=f"letzte 24 h · 7 Tage {de(woche, 1)}")
    B.extra["cop_verlauf"] = v
