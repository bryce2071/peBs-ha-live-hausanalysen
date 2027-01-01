"""Raumtemperatur als zweiter Beweis für Fensterkontakte (ab 1.34.0) – erfundene Werte."""

from __future__ import annotations

import datetime as dt

from pebs_hausanalyse.analyse import fenster
from pebs_hausanalyse.analyse.basis import Daten, Zeile, Zustand

JETZT = dt.datetime(2026, 12, 20, 12, 0, tzinfo=dt.timezone(dt.timedelta(hours=1)))
F, T, A, TRV = "binary_sensor.f", "sensor.t", "sensor.aussen", "climate.h"


def bauen(kurve, auf_vor_h=10.0, aussen=5.0, flattern=False, **cfg) -> Daten:
    """``kurve``: Stunden seit dem Öffnen → Temperatur."""
    auf = JETZT - dt.timedelta(hours=auf_vor_h)
    s = dt.timedelta(seconds=1)
    punkte = [(JETZT - dt.timedelta(days=30), "off", None)]
    if flattern:
        punkte += [(auf - 3 * s, "on", None), (auf - 2 * s, "off", None), (auf - s, "on", None), (auf - s / 2, "off", None)]
    punkte.append((auf, "on", None))
    zeiten = [JETZT - dt.timedelta(minutes=5 * i) for i in range(12 * 30, 0, -1)]
    return Daten(
        jetzt=JETZT, cfg={"fenster": [F], "raumfuehler": [T], "aussentemp": A, **cfg},
        zustaende={F: Zustand("on", {"friendly_name": "Fenster"}, auf), A: Zustand(str(aussen)),
                   T: Zustand(str(kurve(auf_vor_h)), {"friendly_name": "Fühler"})},
        stunden={A: [Zeile(start=JETZT - dt.timedelta(hours=i), mittel=aussen) for i in range(60, 0, -1)]},
        fuenf={T: [Zeile(start=z, mittel=kurve((z - auf).total_seconds() / 3600)) for z in zeiten]},
        verlauf={F: punkte}, bereiche={F: "Raum", T: "Raum", TRV: "Raum"})


def haengt(h):  # kühlt 2 Stunden aus, danach wieder wärmer
    return 21.0 if h <= 0 else 21.0 - 1.5 * h if h <= 2 else min(20.5, 18.0 + 0.5 * (h - 2))


def offen(h):
    return 21.0 if h <= 0 else max(17.0, 21.0 - h)


def befund(D):
    b = fenster.analysieren(D).befunde
    return next(x for x in b if x.id.endswith(F))


def test_haengender_kontakt_ist_wieder_zu():
    b = befund(bauen(haengt))
    assert b.id == f"fenster.unsicher_{F}" and "wieder zu" in b.titel
    assert "18,0 °C" in b.text and "04:00" in b.text  # zwei Stunden nach dem Öffnen um 02:00
    assert "2 h" in b.kosten


def test_wirklich_offen_auch_bei_flatterndem_kontakt():
    b = befund(bauen(offen, flattern=True))
    assert b.id == f"fenster.offen_{F}" and "wirklich offen ist" in b.text


def test_kaum_veraendert_bleibt_unentschieden():
    b = befund(bauen(lambda h: 21.0 if h <= 0 else 20.7))
    assert b.id == f"fenster.offen_{F}" and "gekippt oder schon zu" in b.text
    assert befund(bauen(lambda h: 21.0, flattern=True)).id == f"fenster.unsicher_{F}"


def test_ohne_kaelte_draussen_oder_ohne_fuehler_keine_aussage():
    assert fenster.temperatur_urteil(bauen(haengt, aussen=18.0), T, JETZT - dt.timedelta(hours=10), JETZT)["art"] == ""
    b = befund(bauen(haengt, fenster_fuehler={F: ""}))
    assert b.id == f"fenster.offen_{F}" and "fiel" not in b.text


def test_gestern_zaehlt_nur_bis_zum_schliessen():
    D = bauen(haengt, auf_vor_h=20.0)  # gestern 16:00 geöffnet, 18:00 laut Temperatur wieder zu
    assert abs(fenster.analysieren(D).kpi["fenster_offen_gestern_h"] - 2.0) < 0.2


def test_zuordnung():
    D = bauen(offen)
    assert fenster.fuehler_zuordnung(D)[F] == {"fuehler": T, "raum": "Raum", "wahl": "auto", "art": "raum"}
    D.cfg.update(raumfuehler=[], thermostate=[TRV])
    D.geschwister = {TRV: {"temp": "sensor.h"}}
    assert fenster.fuehler_zuordnung(D)[F]["art"] == "heizkoerper"
    D.cfg["fenster_fuehler"] = {F: "sensor.anders"}
    assert fenster.fuehler_zuordnung(D)[F]["fuehler"] == "sensor.anders"
    assert fenster.fuehler_zuordnung(D, nur_automatisch=True)[F]["fuehler"] == "sensor.h"
    assert fenster.analysieren(D).extra["fenster_fuehler"][0]["wahl"] == "hand"
