"""Befunde abhaken wie „Zu tun“ im peBs Assistenten (ab 1.24.0): Zustände, Umstellung der alten Antworten, Wirkung in
der Analyse (zählt nicht mehr, „besteht weiterhin“, „später“) und die Meldung an den peBs-Verbund."""

from __future__ import annotations

import datetime as dt

import hausdaten
import pytest
from pebs_hausanalyse import verbund
from pebs_hausanalyse.analyse import hinweise as hs
from pebs_hausanalyse.analyse import motor

JETZT = hausdaten.JETZT
HEUTE = JETZT.date().isoformat()


def _befunde(erg):
    return {b["id"]: b for bereich in erg["bereiche"].values() for b in bereich["befunde"]}


def test_zustaende_und_schreibweisen():
    assert hs.status_sauber("gewollt") == "hat_sich_erledigt" and hs.status_sauber("geaendert") == "erledigt"
    assert hs.status_sauber("zuruecksetzen") == "offen" and hs.status_sauber("nein") == "abgelehnt"
    with pytest.raises(ValueError):
        hs.status_sauber("vielleicht")
    assert hs.antwort_neu("offen", None, HEUTE, "z") is None
    a = hs.antwort_neu("spaeter", None, HEUTE, "z")
    assert a["status"] == "offen" and a["spaeter"] == (JETZT.date() + dt.timedelta(days=7)).isoformat()
    with pytest.raises(ValueError):
        hs.antwort_neu("spaeter", HEUTE, HEUTE, "z")
    assert hs.spaeter_in_tagen(0.2, HEUTE) == (JETZT.date() + dt.timedelta(days=1)).isoformat()
    assert hs.spaeter_in_tagen(9999, HEUTE) == (JETZT.date() + dt.timedelta(days=hs.SPAETER_MAX_TAGE)).isoformat()


def test_alte_antworten_umstellen():
    antworten = {
        "a": {"art": "gewollt", "notiz": "so ist es", "zeit": "2026-12-01T10:00:00+01:00", "tag": "2026-12-01", "titel": "T"},
        "b": {"art": "geaendert", "zeit": "2026-12-01T10:00:00+01:00"},
        "c": {"art": "notiz", "notiz": "nur notiert"},
        "d": {"status": "zu_pruefen"},
    }
    assert hs.umstellen(antworten) == 3
    assert antworten["a"] == {"notiz": "so ist es", "zeit": "2026-12-01T10:00:00+01:00", "tag": "2026-12-01", "titel": "T",
                              "status": "hat_sich_erledigt", "von": "hand"}
    assert antworten["b"]["status"] == "erledigt" and antworten["c"]["status"] == "offen" and antworten["d"] == {"status": "zu_pruefen"}
    assert hs.umstellen(antworten) == 0


def test_stand_text_und_verbund():
    st = hs.stand({"status": "offen", "spaeter": "2026-12-09"}, HEUTE)
    assert st["status"] == "spaeter" and st["offen"] is False and hs.text(st) == "Zurückgestellt – kommt am 09.12.2026 wieder."
    assert hs.verbund_status({"status": "offen", "spaeter": "2026-12-09"}, HEUTE) == "spaeter"
    st = hs.stand({"status": "offen", "spaeter": "2026-12-01"}, HEUTE)
    assert st["status"] == "offen" and st["wieder"] == "2026-12-01" and hs.kurz(st) == "wieder offen (zurückgestellt gewesen)"
    assert hs.verbund_status({"status": "hat_sich_erledigt"}, HEUTE) == "erledigt"
    assert hs.verbund_status({"art": "gewollt"}, HEUTE) == "erledigt"
    assert hs.verbund_status({"status": "abgelehnt"}, HEUTE) == "ignoriert"
    assert hs.verbund_status({"status": "zu_klaeren"}, HEUTE) == "offen" and hs.verbund_status(None, HEUTE) == "offen"
    assert hs.text(hs.stand({"status": "abgelehnt"}, HEUTE)) == "Abgeschlossen: „nein – mache ich nicht“."
    assert hs.text(hs.stand({"status": "wartet"}, HEUTE)) == "Zustand: „wartet auf Antwort“."
    assert hs.kurz({"status": "offen", "besteht": True}) == "erledigt – besteht aber weiterhin" and hs.kurz(hs.stand(None, HEUTE)) == ""
    # an die Zentrale nur, wenn sich der Stand im Verbund ändert
    assert verbund.meldung("x.y", "offen", "offen", "T") is None
    m = verbund.meldung("x.y", "offen", "ignoriert", "T")
    assert m["id"] == "befund:x.y" and m["status"] == "ignoriert" and m["schluessel"] == verbund.befund_schluessel("x.y")


def test_wirkung_in_der_analyse():
    D = hausdaten.bauen()
    vor_13_stunden = (JETZT - dt.timedelta(hours=13)).isoformat()
    D.meta["antworten"] = {
        "heizung.komfort_an_climate.h3": {"status": "abgelehnt", "zeit": JETZT.isoformat(), "tag": HEUTE},
        "geraete.kuehlschrank_hoch": {"status": "offen", "spaeter": "2026-12-20", "zeit": JETZT.isoformat()},
        "fenster.gestern_lange": {"status": "erledigt", "zeit": vor_13_stunden, "tag": HEUTE, "text": "egal"},
        "licht.nachts": {"status": "zu_pruefen", "notiz": "Bewegungsmelder?", "zeit": JETZT.isoformat()},
        # weg: „später“ mit verstrichenem Tag und „erledigt“ fallen weg, „nichts zu tun“ bleibt
        "pv.weg_spaeter": {"status": "offen", "spaeter": "2026-12-01"},
        "pv.weg_bald": {"status": "offen", "spaeter": "2026-12-20"},
        "pv.weg_erledigt": {"status": "erledigt", "zeit": JETZT.isoformat()},
        "pv.weg_gewollt": {"status": "hat_sich_erledigt"},
    }
    vorher = _befunde(motor.analysieren(hausdaten.bauen()))
    erg = motor.analysieren(D)
    befunde = _befunde(erg)
    nein = befunde["heizung.komfort_an_climate.h3"]
    assert nein["stufe"] == "ok" and nein["antwort"]["zu"] is True and nein["antwort"]["stufe_vorher"] == "info"
    kuehl = befunde["geraete.kuehlschrank_hoch"]
    assert kuehl["stufe"] == "ok" and kuehl["antwort"]["status"] == "spaeter" and kuehl["antwort"]["spaeter"] == "2026-12-20"
    assert kuehl["antwort"]["stufe_vorher"] == vorher["geraete.kuehlschrank_hoch"]["stufe"]
    lange = befunde["fenster.gestern_lange"]
    assert lange["antwort"]["besteht"] is True and lange["stufe"] == vorher["fenster.gestern_lange"]["stufe"]
    licht = befunde["licht.nachts"]
    assert licht["stufe"] == vorher["licht.nachts"]["stufe"] and licht["antwort"]["status"] == "zu_pruefen"
    assert licht["antwort"]["notiz"] == "Bewegungsmelder?"
    assert sorted(erg["_antworten_erledigt"]) == ["pv.weg_erledigt", "pv.weg_spaeter"]
    # gezählt wird nur, was offen ist; der Verlauf bekommt die eigentliche Stufe
    assert "geraete.kuehlschrank_hoch" not in {b["id"] for b in erg["befunde"] if b["stufe"] in ("warnung", "alarm", "hinweis")}
    assert {b["id"]: b["stufe"] for b in erg["_alle"]}["geraete.kuehlschrank_hoch"] == vorher["geraete.kuehlschrank_hoch"]["stufe"]
    # „nein – mache ich nicht“ auf Komfort „AN“: Folge-Empfehlung wie bei „nichts zu tun“
    assert "heizung.ventile_offen" in befunde
