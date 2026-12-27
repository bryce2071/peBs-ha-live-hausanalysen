"""COP-Verlauf aus der Schätzung der Wärmepumpen-Steuerung."""

import datetime as dt

import hausdaten
from pebs_hausanalyse.analyse import wp_cop
from pebs_hausanalyse.analyse.basis import Bereich, Zeile

JETZT = hausdaten.JETZT


def daten():
    D = hausdaten.bauen()
    D.cfg.update({"wp_cop_heizen": "sensor.cop_h", "wp_cop_ww": "sensor.cop_w", "wp_vorlauf": "sensor.vl"})
    stunde = JETZT.replace(minute=0, second=0, microsecond=0)
    m = lambda x: stunde - dt.timedelta(hours=3) + dt.timedelta(minutes=x)  # noqa: E731
    D.verlauf["sensor.cop_h"] = [(m(0), "unavailable", None), (m(10), "34.7", None), (m(11), "4.0", None), (m(31), "5.0", None),
                                 (m(71), "unavailable", None), (m(150), "3.0", None), (m(152), "unavailable", None)]
    D.verlauf["sensor.cop_w"] = [(m(0), "unavailable", None)]
    D.stunden["sensor.vl"] = [Zeile(start=m(0), mittel=38.26)]
    return D


def test_stundenwerte_gewichtet_ohne_ausreisser():
    v = wp_cop.verlauf(daten())
    assert len(v["heizen"]) == wp_cop.TAGE * 24
    # 20 min mit 4,0 und 29 min mit 5,0; der Ausreißer 34,7 zählt nicht; danach 11 min mit 5,0; zuletzt nur 2 min -> Lücke
    assert v["heizen"][-4:] == [4.59, 5.0, None, None]
    assert v["vorlauf"][-4] == 38.3 and not any(v["ww"])
    assert round(v["mittel"]["heizen_24h"], 2) == round((20 * 4 + 40 * 5) / 60, 2) and v["mittel"]["ww_7t"] is None


def test_kennzahl_und_ohne_sensoren():
    B = Bereich("waermepumpe", "Wärmepumpe", "")
    D = daten()
    wp_cop.ergaenzen(D, B)
    assert [k["key"] for k in B.kennzahlen] == ["cop_schaetzung_heizen"] and "cop_verlauf" in B.extra
    D.cfg.update({"wp_cop_heizen": "", "wp_cop_ww": ""})
    assert wp_cop.verlauf(D) is None
