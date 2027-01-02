"""Befunde „zu prüfen“ und Claudes Vorschläge für „Zu entscheiden“ im peBs Assistenten (ab 1.27.0).

Wunsch des Nutzers vom 31.12.2026/1.1.2027: Fragen und Entscheidungen stehen nur noch im Persönlichen Berater (peBs
Assistent). Diese Integration liefert über ``assistent_offen`` zwei Gruppen und nimmt die Antwort über
``assistent_entscheiden`` an:

- ``befunde``: die Befunde, die als „zu prüfen“ zählen (Stufe „Bitte prüfen“ oder „Störung“ – auch die eigentliche
  Stufe eines schon beantworteten Befunds, ``antwort.stufe_vorher``).
- ``vorschlaege``: Vorschläge aus Claudes Antworten auf Rückfragen, die noch nicht übernommen oder abgelehnt sind.

Regel „jedes Thema nur einmal“ (Nutzer, 1.1.2027): Ein Vorschlag zu einem Befund, der in ``befunde`` offen steht, ist
dort eine zusätzliche Antwort („Claudes Vorschlag: …“) und steht nicht noch einmal unter ``vorschlaege``; ist der
Befund schon beantwortet, entfällt der Vorschlag ganz. Gerätedaten (Typenschild …) bleiben in der Karte.

Reine Logik ohne Home Assistant (testbar mit ``python -m pytest tests``). Vorlage: peBs Strom & Wasser 2.3.0.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from .analyse import hinweise as hs

GRUPPE_BEFUNDE = "befunde"
GRUPPE_VORSCHLAEGE = "vorschlaege"
GRUPPE_ANTWORTEN = "antworten"  # ab 1.28.0: eigene Antworten, deren Bedeutung noch unklar ist
FORM_ZUSTAND = ("zu_pruefen", "zu_klaeren", "wartet", "spaeter", "falsch", "abgelehnt", "ignoriert")
EIGEN = "eigen:"
# Stufen, die im Assistenten stehen. Ab 1.32.0 auch „Verbesserung“ (hinweis) – Entscheidung des Nutzers vom 1.1.2027;
# „Info“ bleibt in der Karte (reine Mitteilungen, nichts zu entscheiden).
ZAEHLT = ("hinweis", "warnung", "alarm")
RANG = {"alarm": 0, "warnung": 1, "hinweis": 2}
STUFE_NAME = {"info": "Info", "hinweis": "Verbesserung", "warnung": "Warnung", "alarm": "Störung"}  # wie STUFE_TEXT der Karte

AKTION_ERLEDIGT = {"key": "erledigt", "name": "Erledigt", "icon": "mdi:check", "haupt": True}
AKTION_NICHTS = {"key": "hat_sich_erledigt", "name": "Nichts zu tun", "icon": "mdi:check-circle-outline"}
AKTION_ANDERS = {"key": "anders", "name": "Anders beantworten …", "icon": "mdi:dots-horizontal", "formular": True}
AKTION_OFFEN = {"key": "offen", "name": "Wieder öffnen", "icon": "mdi:restore"}


def _datum(iso: Any) -> str:
    t = str(iso or "")[:10].split("-")
    return f"{t[2]}.{t[1]}.{t[0]}" if len(t) == 3 else str(iso or "")


def _felder(st: str, spaeter: str, notiz: str, eigene: list[dict[str, Any]] | None = None, eigen: str = "") -> list[dict[str, Any]]:
    optionen = [{"wert": z, "name": hs.STATUS_TEXT.get(z, z)} for z in FORM_ZUSTAND]
    optionen += [{"wert": EIGEN + e["text"], "name": f"{e['text']} (eigene Antwort: {e['name']})"} for e in eigene or []]
    return [
        {"key": "zustand", "name": "Stand", "typ": "auswahl", "pflicht": True,
         "wert": EIGEN + eigen if eigen else st if st in FORM_ZUSTAND else "zu_pruefen", "optionen": optionen},
        {"key": "eigene_antwort", "name": "Oder eigene Antwort (neu)", "typ": "text", "wert": "",
         "hinweis": "Freier Text, z. B. „war gar nicht so“. Steht hier etwas, gilt es statt der Auswahl; die Hausanalyse "
                    "versucht es zu verstehen und fragt sonst nach."},
        {"key": "wieder_am", "name": "Später: wieder zeigen am", "typ": "datum", "wert": spaeter,
         "hinweis": f"Nur bei „später“. Leer lassen = in {hs.SPAETER_STANDARD_TAGE} Tagen."},
        {"key": "notiz", "name": "Grund oder Notiz", "typ": "text", "wert": notiz},
    ]


def eigentliche_stufe(b: dict[str, Any]) -> str:
    a = b.get("antwort") if isinstance(b.get("antwort"), dict) else {}
    return str(a.get("stufe_vorher") or b.get("stufe") or "")


def vorschlag_id(auftrag: Any, nr: int) -> str:
    return f"{auftrag}:{nr}"


def offene_vorschlaege(auftraege: list[dict[str, Any]] | None) -> list[tuple[dict[str, Any], int, dict[str, Any]]]:
    """(Rückfrage, Nummer, Vorschlag) für alle Vorschläge, die weder übernommen noch abgelehnt sind."""
    aus = []
    for a in auftraege or []:
        if not a.get("antwort"):
            continue
        for nr, v in enumerate(a.get("vorschlaege") or []):
            if isinstance(v, dict) and not v.get("uebernommen") and not v.get("abgelehnt"):
                aus.append((a, nr, v))
    return aus


# ---------------------------------------------------------------- Messwerte zu jeder Frage (ab 1.35.0)
# Welche Einstellungen (const.Feld) hinter einem Befund stecken: Kennung (ohne Bereich) → Felder; sonst nach Bereich

FELDER_BEFUND = {
    "vorlauf": ("hk_vorlauf_soll", "hk_vorlauf_ist", "wp_vorlauf", "wp_ruecklauf", "aussentemp"),
    "messung_plausibel": ("wp_leistung", "wp_strom_messung", "wp_strom_heizen", "wp_strom_ww"),
    "wallbox_netz": ("wallbox_leistung", "netz_leistung", "akku_soc"),
    "grundlast": ("grundlast_quelle", "netz_leistung"),
    "akku": ("akku_soc", "akku_laden", "akku_entladen"),
    "warmwasser": ("ww_temp", "ww_soll"), "ww_": ("ww_temp", "ww_soll"),
    "abtau": ("abtauen", "aussentemp", "wp_leistung"), "takt": ("verdichter", "wp_leistung"),
    "starts": ("verdichter", "wp_leistung"),
}
FELDER_BEREICH = {
    "waermepumpe": ("wp_leistung", "wp_vorlauf", "wp_ruecklauf", "aussentemp"), "strom": ("netz_leistung", "netz_bezug"),
    "pv": ("pv_leistung", "akku_soc", "netz_einspeisung"), "auto": ("auto_soc", "wallbox_leistung"),
    "geraete": ("kuehlschrank", "waschmaschine", "trockner", "geschirrspueler"),
}
MAX_VERLAUF = 6


def entitaeten(b: dict[str, Any], opt: dict[str, Any], namen: dict[str, str]) -> list[str]:
    """Entitäten hinter dem Befund. Zuerst die in der Kennung und die mit Namen oder Raum genannten (Räume, Fenster),
    dann die Messwerte nach `FELDER_BEFUND`, sonst die des Bereichs. `namen`: Entität → „Name | Raum“."""
    bid = str(b.get("id") or "")
    bereich, _, rest = bid.partition(".")
    text = f"{b.get('titel') or ''} {b.get('text') or ''}".lower()
    aus = [e for e in namen if e in bid]
    # längere Kennungen enthalten kürzere („…_opening_2“): nur die längste zählt
    aus = [e for e in aus if not any(e != x and e in x for x in aus)]
    if not aus:
        for e, n in namen.items():
            teile = [t.strip().lower() for t in n.split("|")]
            if any(len(t) >= 4 and t in text for t in teile):
                aus.append(e)
    if not aus:
        felder = next((f for teil, f in FELDER_BEFUND.items() if teil in rest), FELDER_BEREICH.get(bereich, ()))
        for f in felder:
            wert = opt.get(f)
            aus += wert if isinstance(wert, list) else [wert] if wert else []
    return list(dict.fromkeys(str(e) for e in aus))[:MAX_VERLAUF]


def befund_eintrag(b: dict[str, Any], bereich_name: str, heute: str,
                   vorschlaege: list[tuple[dict[str, Any], int, dict[str, Any]]],
                   eigene: list[dict[str, Any]] | None = None) -> tuple[dict[str, Any], bool]:
    """Ein Befund als Eintrag – (eintrag, offen). ``vorschlaege``: Claudes offene Vorschläge zu diesem Befund."""
    a = b.get("antwort") if isinstance(b.get("antwort"), dict) else {}
    st = str(a.get("status") or "offen")
    offen = bool(a.get("offen", True)) if a else True
    stufe = STUFE_NAME.get(eigentliche_stufe(b), "")  # ab 1.29.0: steht vor dem Titel
    unter = [bereich_name, str(b.get("kosten_kurz") or "")]
    if a.get("besteht"):
        unter.append("besteht weiterhin")
    if st != "offen":
        unter.append(hs.STATUS_TEXT.get(st, st) + (f" bis {_datum(a.get('spaeter'))}" if st == "spaeter" else ""))
    text = [str(b.get("text") or "").strip(), str(b.get("kosten") or "").strip(),
            f"Warum: {b['warum']}" if b.get("warum") else "", f"Tipp: {b['tipp']}" if b.get("tipp") else "",
            f"Notiz: {a['notiz']}" if a.get("notiz") else ""]
    e: dict[str, Any] = {"id": str(b["id"]), "datum": str(b.get("seit") or heute)[:10],
                         "titel": (f"{stufe}: " if stufe else "") + str(b.get("titel") or ""), "unter": " · ".join(x for x in unter if x),
                         "hinweis": "\n".join(x for x in text if x)}
    if not offen:
        e["aktionen"] = [dict(AKTION_OFFEN)]
        return e, offen
    akt = [dict(AKTION_ERLEDIGT), dict(AKTION_NICHTS)]
    for auftrag, nr, v in vorschlaege:
        akt.append({"key": f"vorschlag:{vorschlag_id(auftrag.get('id'), nr)}", "icon": "mdi:lightbulb-on-outline",
                    "name": f"Claudes Vorschlag: {str(v.get('text') or '')[:120]}"})
    akt.append(dict(AKTION_ANDERS))
    e["aktionen"] = akt
    e["felder"] = _felder(st, str(a.get("spaeter") or ""), str(a.get("notiz") or ""), eigene, str(a.get("eigen") or ""))
    return e, offen


def befund_antwort(aktion: str, werte: dict[str, Any] | None) -> dict[str, Any]:
    """Aktion → {antwort, spaeter, notiz} für ``async_beantworten`` – ValueError mit Text für den Nutzer."""
    werte = werte or {}
    if aktion in ("erledigt", "hat_sich_erledigt", "offen"):
        return {"antwort": aktion, "spaeter": None, "notiz": None}
    if aktion != "anders":
        raise ValueError(f"Unbekannte Aktion „{aktion}“.")
    zustand = str(werte.get("zustand") or "").strip()
    frei = hs.eigen_sauber(werte.get("eigene_antwort"))
    if frei or zustand.startswith(EIGEN):  # ab 1.28.0: eigene Antwort
        return {"antwort": "eigen", "eigen": frei or zustand[len(EIGEN):], "spaeter": None,
                "notiz": str(werte.get("notiz") or "").strip() or None}
    if zustand not in FORM_ZUSTAND:
        raise ValueError("Bitte einen Stand wählen.")
    spaeter = str(werte.get("wieder_am") or "").strip()[:10] or None
    return {"antwort": zustand, "spaeter": spaeter if zustand == "spaeter" else None,
            "notiz": str(werte.get("notiz") or "").strip() or None}


def vorschlag_eintrag(auftrag: dict[str, Any], nr: int, v: dict[str, Any], heute: str) -> dict[str, Any]:
    frage = str(auftrag.get("text") or "").strip()
    antwort = str(auftrag.get("antwort") or "").strip()
    return {
        "id": vorschlag_id(auftrag.get("id"), nr), "datum": str(auftrag.get("beendet") or heute)[:10],
        "titel": str(v.get("text") or "Vorschlag von Claude"), "unter": "Vorschlag von Claude",
        "hinweis": "\n".join(x for x in (f"Deine Frage: {frage[:300]}" if frage else "",
                                         f"Claude: {antwort[:900]}{'…' if len(antwort) > 900 else ''}" if antwort else "",
                                         f"Dazu: {v['notiz']}" if v.get("notiz") else "") if x),
        "aktionen": [{"key": "uebernehmen", "name": "Übernehmen", "icon": "mdi:check", "haupt": True},
                     {"key": "nicht", "name": "Nicht übernehmen", "icon": "mdi:close"}],
    }


def antwort_id(text: str) -> str:
    return "antwort:" + hs.eigen_schluessel(text)


def antwort_text(eid: str, eigene: list[dict[str, Any]] | None) -> str:
    return next((e["text"] for e in eigene or [] if antwort_id(e["text"]) == eid), "")


def antworten_mit_wissen(wissen: list[dict[str, Any]] | None, antworten: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Ab 1.35.2: Gemerktes und dazu die gültigen Antworten – gemerkt wird nur mit Notiz oder „stimmt nicht“, eine eigene
    Antwort ohne Notiz steht allein an ihrem Befund."""
    aus = list(wissen or [])
    schon = {(w.get("befund"), w.get("zeit")) for w in aus}
    for bid, a in (antworten or {}).items():
        if isinstance(a, dict) and a.get("eigen") and (bid, a.get("zeit")) not in schon:
            aus.append({"befund": bid, "zeit": a.get("zeit"), "titel": a.get("titel") or "", "text": a.get("text") or "",
                        "notiz": a.get("notiz") or "", "eigen": a["eigen"]})
    return sorted(aus, key=lambda w: str(w.get("zeit") or ""))


def antwort_eintraege(eigene: list[dict[str, Any]] | None, befunde: list[dict[str, Any]] | None, heute: str,
                      wissen: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """Eigene Antworten, die die Hausanalyse nicht versteht – je eine Frage „Was bedeutet …?“ (ab 1.28.0)."""
    aus = []
    for e in eigene or []:
        if e.get("bedeutung"):
            continue
        bei = [str(b.get("titel") or "") for b in befunde or []
               if hs.eigen_schluessel((b.get("antwort") or {}).get("eigen") if isinstance(b.get("antwort"), dict) else "")
               == hs.eigen_schluessel(e["text"])]
        # ab 1.35.1: aus dem Gemerkten – steht auch da, wenn es den Befund nicht mehr gibt (Regel: alles in der Frage)
        belege = [w for w in wissen or [] if hs.eigen_schluessel(w.get("eigen")) == hs.eigen_schluessel(e["text"])][-8:]
        if not belege and not bei:
            continue  # ab 1.35.2: so ist gerade kein Befund beantwortet – dann gibt es nichts zu klären
        bei = bei or [str(w.get("titel") or "") for w in belege]
        aus.append({
            "id": antwort_id(e["text"]), "datum": heute, "titel": f"Was bedeutet deine Antwort „{e['text']}“?",
            "unter": "Neue eigene Antwort in der Hausanalyse",
            "hinweis": "Diese Antwort ist neu, und die Hausanalyse kann sie keinem Stand zuordnen. Wähle, was sie ab jetzt "
                       "bedeutet – das gilt dann für jeden Befund, den du so beantwortest."
                       + (f"\nGewählt bei: {'; '.join(dict.fromkeys(bei))[:300]}" if bei else ""),
            "aktionen": [{"key": z, "name": hs.STATUS_TEXT.get(z, z).capitalize(), "icon": "mdi:tag-outline",
                          **({"haupt": True} if z == "falsch" else {})} for z in hs.BEDEUTUNGEN],
            **({"details_titel": "Hier hast du so geantwortet", "details": [
                {"id": f"bei:{i}", "datum": str(w.get("zeit") or "")[:10], "titel": w.get("titel") or str(w.get("befund") or ""),
                 "text": "\n".join(x for x in (w.get("text") or "", f"Deine Notiz: {w['notiz']}" if w.get("notiz") else "") if x)}
                for i, w in enumerate(belege)]} if belege else {}),
        })
    return aus


def gruppen(befunde: list[dict[str, Any]] | None, bereiche: dict[str, Any] | None,
            auftraege: list[dict[str, Any]] | None, heute: str, mit_verworfen: bool = False,
            eigene: list[dict[str, Any]] | None = None,
            messwerte: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
            wissen: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    bereiche = bereiche or {}
    vorschl = offene_vorschlaege(auftraege)
    je_befund: dict[str, list] = {}
    for x in vorschl:
        if x[2].get("art") in ("befund", "ausblenden"):
            je_befund.setdefault(str(x[2].get("befund")), []).append(x)
    offen_b: list[dict[str, Any]] = []
    zu_b: list[dict[str, Any]] = []
    im_berater: dict[str, bool] = {}
    gesehen: set[str] = set()
    for b in sorted(befunde or [], key=lambda x: RANG.get(eigentliche_stufe(x), 3)):
        bid = str(b.get("id") or "")
        if not bid or bid in gesehen or eigentliche_stufe(b) not in ZAEHLT:
            continue
        gesehen.add(bid)
        bereich = bereiche.get(b.get("bereich")) or {}
        name = str(bereich.get("name") or bereich.get("titel") or b.get("bereich") or "")
        e, offen = befund_eintrag(b, name, heute, je_befund.get(bid) or [], eigene)
        if offen and messwerte:
            e.update(messwerte(b))
        im_berater[bid] = offen
        (offen_b if offen else zu_b).append(e)
    # Vorschläge: zu einem Befund aus der Gruppe oben nicht noch einmal (offen = Antwort am Befund, zu = entfällt)
    vor = [vorschlag_eintrag(a, nr, v, heute) for a, nr, v in vorschl
           if not (v.get("art") in ("befund", "ausblenden") and str(v.get("befund")) in im_berater)]
    return [
        {"key": GRUPPE_BEFUNDE, "titel": "Hausanalyse: Störungen, Warnungen, Verbesserungen", "icon": "mdi:home-search-outline",
         "text": "Störungen, Warnungen und Verbesserungen aus peBs Hausanalyse Live – vor jedem Titel steht, was es ist. "
                 "Links bei „Haus“ zählen nur Störungen und Warnungen; „Info“ bleibt in der Karte.\n"
                 "„Erledigt“ und „Nichts zu tun“ schließen ab; „Anders beantworten …“ bietet zu prüfen, zu klären, "
                 "wartet auf Antwort, später, stimmt nicht (die Meldung war falsch – die Hausanalyse merkt es sich), nein – mache "
                 "ich nicht und ignoriert, dazu Grund oder Notiz – oder eine eigene Antwort als freien Text.\n"
                 "Hat Claude zu einem Befund etwas vorgeschlagen, steht es hier als zusätzliche Antwort.\n"
                 "„Erledigt“ gilt eine Weile – besteht das Problem danach noch, steht der Befund wieder da.\n"
                 "Unter jedem Eintrag stehen die Messwerte, auf denen er beruht – der Stand jetzt und der Verlauf.",
         "leer": "Nichts offen.", "eintraege": offen_b, "verworfen": zu_b if mit_verworfen else []},
        {"key": GRUPPE_VORSCHLAEGE, "titel": "Hausanalyse: Vorschläge von Claude", "icon": "mdi:lightbulb-on-outline",
         "text": "Vorschläge aus Claudes Antworten auf deine Rückfragen: Gerätedaten, Einstellungen, Befunde.\n"
                 "„Übernehmen“ trägt den Vorschlag ein; „Nicht übernehmen“ lässt alles, wie es ist.",
         "leer": "Keine offenen Vorschläge.", "eintraege": vor, "verworfen": []},
        {"key": GRUPPE_ANTWORTEN, "titel": "Hausanalyse: neue Antworten", "icon": "mdi:tag-plus-outline",
         "text": "Eigene Antworten, die du an einem Befund eingetippt hast und die die Hausanalyse nicht von selbst "
                 "versteht. Sag einmal, was sie bedeuten – danach gelten sie wie der gewählte Stand.",
         "leer": "Keine unklaren Antworten.", "eintraege": antwort_eintraege(eigene, befunde, heute, wissen), "verworfen": []},
    ]


def vorschlag_ziele(befunde: list[dict[str, Any]] | None,
                    auftraege: list[dict[str, Any]] | None) -> dict[str, dict[str, str] | None]:
    """Wohin die Karte von einem offenen Vorschlag springt: {Vorschlag-Kennung: {gruppe, id}} – None = entfällt (der
    Befund dazu ist schon beantwortet). Dieselbe Regel wie in ``gruppen``."""
    stand: dict[str, bool] = {}
    for b in befunde or []:
        bid = str(b.get("id") or "")
        if bid and bid not in stand and eigentliche_stufe(b) in ZAEHLT:
            a = b.get("antwort") if isinstance(b.get("antwort"), dict) else {}
            stand[bid] = bool(a.get("offen", True)) if a else True
    aus: dict[str, dict[str, str] | None] = {}
    for a, nr, v in offene_vorschlaege(auftraege):
        vid = vorschlag_id(a.get("id"), nr)
        bid = str(v.get("befund")) if v.get("art") in ("befund", "ausblenden") else ""
        if bid in stand:
            aus[vid] = {"gruppe": GRUPPE_BEFUNDE, "id": bid} if stand[bid] else None
        else:
            aus[vid] = {"gruppe": GRUPPE_VORSCHLAEGE, "id": vid}
    return aus
