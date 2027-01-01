"""Befunde und Vorschläge für „Zu entscheiden“ im peBs Assistenten (ab 1.27.0) – erfundene Daten."""

from __future__ import annotations

import pytest

from custom_components.pebs_hausanalyse import assistent as assi

HEUTE = "2027-01-01"
BEREICHE = {"heizung": {"key": "heizung", "name": "Heizung"}}  # wie im Ergebnis der Analyse


def _befunde() -> list[dict]:
    return [
        {"id": "heizung.a", "bereich": "heizung", "stufe": "warnung", "titel": "Ventil offen", "text": "T.",
         "tipp": "Zudrehen.", "kosten_kurz": "≈ 10 €/Jahr"},
        {"id": "heizung.b", "bereich": "heizung", "stufe": "alarm", "titel": "Störung", "text": "S."},
        {"id": "heizung.c", "bereich": "heizung", "stufe": "hinweis", "titel": "nur ein Hinweis", "text": "H."},
        {"id": "heizung.d", "bereich": "heizung", "stufe": "ok", "titel": "war Warnung", "text": "W.",
         "antwort": {"status": "hat_sich_erledigt", "offen": False, "zu": True, "stufe_vorher": "warnung"}},
    ]


def _auftraege() -> list[dict]:
    return [{"id": "r1", "text": "Was tun?", "antwort": "Das.", "vorschlaege": [
        {"art": "befund", "befund": "heizung.a", "antwort": "gewollt", "text": "Als gewollt merken"},
        {"art": "geraet", "geraet": "wp", "felder": {}, "text": "Leistung eintragen"},
        {"art": "befund", "befund": "heizung.c", "antwort": "gewollt", "text": "Hinweis abhaken"},
        {"art": "befund", "befund": "heizung.d", "antwort": "gewollt", "text": "entfällt"},
        {"art": "geraet", "geraet": "x", "felder": {}, "text": "schon drin", "uebernommen": "2026-12-30T10:00:00"},
    ]}, {"id": "r2", "text": "Noch offen", "vorschlaege": []}]


def test_gruppen_und_jedes_thema_nur_einmal():
    bef, vor, _eigene = assi.gruppen(_befunde(), BEREICHE, _auftraege(), HEUTE, True)
    assert [e["id"] for e in bef["eintraege"]] == ["heizung.b", "heizung.a", "heizung.c"]  # Störung, Warnung, Verbesserung
    assert bef["eintraege"][2]["titel"] == "Verbesserung: nur ein Hinweis"
    assert "vorschlag:r1:2" in [x["key"] for x in bef["eintraege"][2]["aktionen"]]  # ab 1.32.0 am Befund
    assert [e["id"] for e in bef["verworfen"]] == ["heizung.d"]
    a = bef["eintraege"][1]
    assert [x["key"] for x in a["aktionen"]] == ["erledigt", "hat_sich_erledigt", "vorschlag:r1:0", "anders"]
    assert a["titel"] == "Warnung: Ventil offen" and a["unter"] == "Heizung · ≈ 10 €/Jahr" and "Tipp: Zudrehen." in a["hinweis"]
    # Vorschlag 0 hängt am offenen Befund, 3 am beantworteten (entfällt), 4 ist übernommen
    assert [e["id"] for e in vor["eintraege"]] == ["r1:1"]
    assert [x["key"] for x in vor["eintraege"][0]["aktionen"]] == ["uebernehmen", "nicht"]
    assert assi.vorschlag_ziele(_befunde(), _auftraege()) == {
        "r1:0": {"gruppe": "befunde", "id": "heizung.a"}, "r1:1": {"gruppe": "vorschlaege", "id": "r1:1"},
        "r1:2": {"gruppe": "befunde", "id": "heizung.c"}, "r1:3": None}


def test_abgelehnt_faellt_weg_und_antworten():
    auf = _auftraege()
    auf[0]["vorschlaege"][1]["abgelehnt"] = "2027-01-01T02:00:00"
    assert [e["id"] for e in assi.gruppen(_befunde(), BEREICHE, auf, HEUTE)[1]["eintraege"]] == []
    assert assi.befund_antwort("erledigt", None)["antwort"] == "erledigt"
    assert assi.befund_antwort("anders", {"zustand": "spaeter", "wieder_am": "2027-01-10", "notiz": "x"}) == {
        "antwort": "spaeter", "spaeter": "2027-01-10", "notiz": "x"}
    with pytest.raises(ValueError):
        assi.befund_antwort("vorschlag:r1:0", None)
