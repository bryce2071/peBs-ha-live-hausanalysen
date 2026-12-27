"""Befunde abhaken – mit denselben Zuständen wie „Zu tun“ im peBs Assistenten (ab 1.24.0, gleich in den
peBs-Integrationen mit Hinweisen; Vorlage: peBs Krankenkassenleistungen 1.14.0, peBs Kontoauszüge 1.47.0).

Ohne Home Assistant (testbar mit ``python -m pytest tests``):

- Zustände: offen, zu prüfen, zu klären, wartet auf Antwort, später (bis zu einem Tag) – abgeschlossen: erledigt und
  ohne Tun nichts zu tun, nein – mache ich nicht, ignoriert. Schlüssel wie im Assistenten (``hat_sich_erledigt`` heißt
  in der Anzeige „nichts zu tun“, ``abgelehnt`` „nein – mache ich nicht“).
- Antworten stehen je Befund-Kennung in ``zustand["antworten"]``: {status, spaeter, zeit, von, notiz, tag, titel, text}
  – tag, titel und text halten Tag, Titel und Text des Befunds beim Antworten fest (für „erledigt“ und die Meldung an
  den peBs-Verbund). „Später“ ist status offen mit ``spaeter`` = Tag, ab dem der Befund wieder oben steht.
- Was die Zustände in der Analyse bewirken, steht in ``motor._antworten_anwenden``: Abgeschlossene und zurückgestellte
  zählen nicht mehr als Problem; „erledigt“ gilt 12 Stunden – besteht der Befund danach noch, steht er wieder offen
  („besteht weiterhin“).
- Bis 1.23 hießen die Antworten {art: gewollt | geaendert | notiz}: „So gewollt“ = nichts zu tun, „Geändert“ = erledigt,
  „Nur Notiz“ = offen mit Notiz. ``gewollt``/``geaendert`` gelten weiter als andere Schreibweisen (Vorschläge von
  Claude in den Rückfragen, ``rueckfragen.BEFUND_ANTWORTEN``). ``umstellen`` bringt gespeicherte Antworten beim Laden ins
  neue Format; ``neu_lesen`` und ``stand`` lesen beide.
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from typing import Any

STATUS = ("offen", "zu_pruefen", "zu_klaeren", "wartet", "erledigt", "hat_sich_erledigt", "abgelehnt", "ignoriert")
ABSCHLUSS = ("erledigt", "hat_sich_erledigt", "abgelehnt", "ignoriert")
OHNE_TUN = ("hat_sich_erledigt", "abgelehnt", "ignoriert")
STATUS_TEXT = {
    "offen": "offen", "zu_pruefen": "zu prüfen", "zu_klaeren": "zu klären", "wartet": "wartet auf Antwort",
    "spaeter": "später", "erledigt": "erledigt", "hat_sich_erledigt": "nichts zu tun",
    "abgelehnt": "nein – mache ich nicht", "ignoriert": "ignoriert",
}
# andere Schreibweisen (Dienst von Hand, ältere Karten, Vorschläge von Claude)
ALIAS = {"nichts_zu_tun": "hat_sich_erledigt", "nein": "abgelehnt", "ignorieren": "ignoriert",
         "wieder_offen": "offen", "zuruecksetzen": "offen", "pruefen": "zu_pruefen", "klaeren": "zu_klaeren",
         "gewollt": "hat_sich_erledigt", "geaendert": "erledigt"}
SPAETER_MAX_TAGE = 730
# „Später“ ohne Tag (Dienst von Hand) – wie früher „7 Tage ausblenden“
SPAETER_STANDARD_TAGE = 7
# Stand im peBs-Verbund (offen | erledigt | ignoriert | spaeter)
VERBUND = {"erledigt": "erledigt", "hat_sich_erledigt": "erledigt", "abgelehnt": "ignoriert", "ignoriert": "ignoriert",
           "spaeter": "spaeter"}
# Antworten bis 1.23 (Feld „art“)
ALT = {"gewollt": "hat_sich_erledigt", "geaendert": "erledigt", "notiz": "offen"}


def _d(iso: Any) -> date | None:
    try:
        return date.fromisoformat(str(iso)[:10]) if iso else None
    except ValueError:
        return None


def status_sauber(status: Any) -> str:
    s = str(status or "").strip().lower()
    s = ALIAS.get(s, s)
    if s != "spaeter" and s not in STATUS:
        raise ValueError(f"Unbekannter Zustand „{status}“.")
    return s


def spaeter_sauber(wert: Any, heute: str) -> str:
    """Tag für „später“: ab morgen, höchstens SPAETER_MAX_TAGE voraus."""
    tag, h = _d(wert), _d(heute)
    if not tag or not h:
        raise ValueError("Für „später“ einen Tag angeben (JJJJ-MM-TT).")
    if tag <= h:
        raise ValueError("„Später“ geht ab morgen.")
    if tag > h + timedelta(days=SPAETER_MAX_TAGE):
        raise ValueError(f"„Später“ höchstens {SPAETER_MAX_TAGE} Tage voraus.")
    return tag.isoformat()


def _heute(heute: str) -> date:
    h = _d(heute)
    if not h:
        raise ValueError(f"Ungültiger Tag „{heute}“.")
    return h


def spaeter_standard(heute: str) -> str:
    return (_heute(heute) + timedelta(days=SPAETER_STANDARD_TAGE)).isoformat()


def spaeter_in_tagen(tage: float, heute: str) -> str:
    """„N Tage ausblenden“ (Dienst befund_ausblenden, Vorschlag von Claude) als Tag für „später“: angebrochene Tage
    zählen ganz, mindestens morgen, höchstens SPAETER_MAX_TAGE."""
    n = min(max(1, math.ceil(float(tage))), SPAETER_MAX_TAGE)
    return (_heute(heute) + timedelta(days=n)).isoformat()


def antwort_neu(status: Any, spaeter: Any, heute: str, zeit: str, von: str = "hand") -> dict[str, Any] | None:
    """Neue Antwort aus dem Dienst. None = wieder offen (die gespeicherte Antwort fällt weg)."""
    s = status_sauber(status)
    if s == "offen":
        return None
    a: dict[str, Any] = {"status": s, "zeit": zeit, "von": von}
    if s == "spaeter":
        a["status"] = "offen"
        a["spaeter"] = spaeter_sauber(spaeter or spaeter_standard(heute), heute)
    return a


def neu_lesen(a: Any) -> dict[str, Any]:
    """Antwort im neuen Format – eine im alten (bis 1.23: art) wird umgerechnet, ohne das Original zu ändern."""
    if not isinstance(a, dict):
        return {}
    if "status" in a or "art" not in a:
        return a
    neu = {k: v for k, v in a.items() if k != "art"}
    neu["status"] = ALT.get(a.get("art"), "offen")
    neu.setdefault("von", "hand")
    return neu


def umstellen(antworten: dict[str, Any]) -> int:
    """Gespeicherte Antworten im alten Format (bis 1.23) ins neue bringen. Antwort: wie viele umgestellt wurden."""
    n = 0
    for k, a in list(antworten.items()):
        if isinstance(a, dict) and "art" in a and "status" not in a:
            antworten[k] = neu_lesen(a)
            n += 1
    return n


def stand(antwort: dict[str, Any] | None, heute: str) -> dict[str, Any]:
    """Was die Karte zu einem Befund zeigt: status (mit „spaeter“, solange zurückgestellt), offen (steht unter den
    offenen Befunden), zu (abgeschlossen), spaeter (Tag), wieder (zurückgestellt gewesen, der Tag ist da), zeit, von,
    notiz."""
    a = neu_lesen(antwort)
    s = a.get("status") if a.get("status") in STATUS else "offen"
    tag = str(a.get("spaeter") or "")
    aus: dict[str, Any] = {"status": s, "offen": s not in ABSCHLUSS, "zu": s in ABSCHLUSS}
    if tag and s not in ABSCHLUSS:
        if tag > heute:
            aus.update(status="spaeter", offen=False, spaeter=tag)
        else:
            aus["wieder"] = tag
    for f in ("zeit", "von", "notiz"):
        if a.get(f):
            aus[f] = a[f]
    return aus


def verbund_status(antwort: dict[str, Any] | None, heute: str) -> str:
    """Stand für den peBs-Verbund: offen | erledigt | ignoriert | spaeter."""
    return VERBUND.get(stand(antwort, heute)["status"], "offen")


def text(st: dict[str, Any]) -> str:
    """Rückmeldung nach einer Antwort (Karte zeigt sie mit „Rückgängig“)."""
    if st["status"] == "spaeter":
        t = st["spaeter"]
        return f"Zurückgestellt – kommt am {t[8:10]}.{t[5:7]}.{t[:4]} wieder."
    if st["zu"]:
        return f"Abgeschlossen: „{STATUS_TEXT[st['status']]}“."
    return "Wieder offen." if st["status"] == "offen" else f"Zustand: „{STATUS_TEXT[st['status']]}“."


def kurz(st: dict[str, Any] | None) -> str:
    """Stand in Worten für Claude und „Weitergeben“: „nichts zu tun“, „später (ab 03.01.2027)“, „erledigt – besteht aber
    weiterhin“ … – leer, wenn der Befund ohne Antwort offen steht."""
    if not st or not st.get("status"):
        return ""
    s = st["status"]
    if s == "spaeter" and st.get("spaeter"):
        t = st["spaeter"]
        return f"später (ab {t[8:10]}.{t[5:7]}.{t[:4]})"
    if st.get("besteht"):
        return "erledigt – besteht aber weiterhin"
    if s == "offen":
        return "wieder offen (zurückgestellt gewesen)" if st.get("wieder") else ""
    return STATUS_TEXT.get(s, s)
