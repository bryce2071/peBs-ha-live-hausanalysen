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
import re
from datetime import date, timedelta
from typing import Any

STATUS = ("offen", "zu_pruefen", "zu_klaeren", "wartet", "erledigt", "hat_sich_erledigt", "abgelehnt", "ignoriert", "falsch")
ABSCHLUSS = ("erledigt", "hat_sich_erledigt", "abgelehnt", "ignoriert", "falsch")
OHNE_TUN = ("hat_sich_erledigt", "abgelehnt", "ignoriert", "falsch")
STATUS_TEXT = {
    "offen": "offen", "zu_pruefen": "zu prüfen", "zu_klaeren": "zu klären", "wartet": "wartet auf Antwort",
    "spaeter": "später", "erledigt": "erledigt", "hat_sich_erledigt": "nichts zu tun",
    "abgelehnt": "nein – mache ich nicht", "ignoriert": "ignoriert", "falsch": "stimmt nicht",
}
# andere Schreibweisen (Dienst von Hand, ältere Karten, Vorschläge von Claude)
ALIAS = {"nichts_zu_tun": "hat_sich_erledigt", "nein": "abgelehnt", "ignorieren": "ignoriert",
         "wieder_offen": "offen", "zuruecksetzen": "offen", "pruefen": "zu_pruefen", "klaeren": "zu_klaeren",
         "gewollt": "hat_sich_erledigt", "geaendert": "erledigt", "stimmt_nicht": "falsch"}
SPAETER_MAX_TAGE = 730
# „Später“ ohne Tag (Dienst von Hand) – wie früher „7 Tage ausblenden“
SPAETER_STANDARD_TAGE = 7
# Stand im peBs-Verbund (offen | erledigt | ignoriert | spaeter)
VERBUND = {"erledigt": "erledigt", "hat_sich_erledigt": "erledigt", "abgelehnt": "ignoriert", "ignoriert": "ignoriert",
           "falsch": "ignoriert", "spaeter": "spaeter"}
# Antworten bis 1.23 (Feld „art“)
ALT = {"gewollt": "hat_sich_erledigt", "geaendert": "erledigt", "notiz": "offen"}


# ---------------------------------------------------------------- ab 1.28.0: „stimmt nicht“, eigene Antworten, Wissen
#
# - „stimmt nicht“ (``falsch``): Der Befund war falsch. Er ist abgeschlossen, solange er besteht; dazu merkt sich die
#   Integration den Fall (``wissen_merken``) und zeigt es, wenn derselbe Befund wiederkommt (``motor._wissen_anwenden``).
# - Eigene Antworten: freier Text des Nutzers statt eines Zustands. ``deuten`` liest daraus einen Zustand; gelingt das
#   nicht, steht der Befund auf „zu klären“, und im peBs Assistenten fragt „Zu entscheiden“ nach der Bedeutung.
EIGEN_MAX = 60
EIGEN_HOECHSTENS = 40
WISSEN_HOECHSTENS = 300
BEDEUTUNGEN = ("falsch", "erledigt", "hat_sich_erledigt", "abgelehnt", "ignoriert", "zu_pruefen", "zu_klaeren", "wartet", "spaeter")
# Reihenfolge zählt: „war gar nicht so“ vor „nicht“, „mache ich nicht“ vor „mache“
DEUTUNG: tuple[tuple[str, str], ...] = (
    ("falsch", r"stimmt\s+(so\s+)?nicht|falsch|fehlalarm|fehlmeldung|irrtum|unsinn|quatsch|war\s+(gar\s+|ja\s+)?nicht\s+(so|offen|an)"
               r"|war\s+(doch\s+|ja\s+)?(zu|geschlossen|aus)\b|gar\s+nicht\s+(so|wahr)|messfehler|sensor\s+(spinnt|defekt|kaputt)"),
    ("abgelehnt", r"(mache|mach|will|möchte)\s+ich\s+nicht|kommt\s+nicht\s+in\s*frage|\bnein\b"),
    ("ignoriert", r"ignor|egal|interessiert\s+(mich\s+)?nicht|nicht\s+wichtig|unwichtig"),
    ("spaeter", r"später|spaeter|morgen|nächste\s+woche|irgendwann|keine\s+zeit"),
    ("wartet", r"\bwarte|angefragt|bestellt|unterwegs|termin\s+(ist\s+)?(gemacht|vereinbart)"),
    ("zu_klaeren", r"klär|klaer|nachfragen|\bfrage\b|weiß\s+(ich\s+)?nicht|unklar"),
    ("zu_pruefen", r"prüf|pruef|schau|nachsehen|kontrollier|beobacht"),
    ("erledigt", r"erledigt|gemacht|behoben|repariert|getauscht|gewechselt|umgestellt|geändert|geaendert|\bfertig\b|geschlossen\b"),
    ("hat_sich_erledigt", r"gewollt|absicht|passt(\s+so)?|in\s+ordnung|\bok\b|okay|nichts\s+zu\s+tun|so\s+richtig|bleibt\s+so|normal"),
)


def eigen_sauber(text: Any) -> str:
    return " ".join(str(text or "").split())[:EIGEN_MAX]


def eigen_schluessel(text: Any) -> str:
    return eigen_sauber(text).casefold()


def deuten(text: Any) -> str:
    """Eigene Antwort → Zustand (einer aus ``BEDEUTUNGEN``) oder „“, wenn der Text nichts davon erkennen lässt."""
    t = eigen_sauber(text).casefold()
    if not t:
        return ""
    for bedeutung, muster in DEUTUNG:
        if re.search(muster, t):
            return bedeutung
    return ""


def eigene_liste(eigene: Any) -> list[dict[str, Any]]:
    """Die eigenen Antworten für Karte und Assistent: [{text, bedeutung, name}] – die neuesten zuerst."""
    if not isinstance(eigene, dict):
        return []
    werte = sorted((e for e in eigene.values() if isinstance(e, dict) and e.get("text")), key=lambda e: str(e.get("zeit") or ""), reverse=True)
    return [{"text": e["text"], "bedeutung": e.get("bedeutung") or "",
             "name": STATUS_TEXT.get(e.get("bedeutung") or "", "noch unklar")} for e in werte]


def eigen_merken(eigene: dict[str, Any], text: str, zeit: str) -> dict[str, Any]:
    """Eigene Antwort holen oder neu anlegen (mit gedeuteter Bedeutung). Ändert ``eigene``."""
    k = eigen_schluessel(text)
    e = eigene.get(k)
    if not isinstance(e, dict):
        e = eigene[k] = {"text": eigen_sauber(text), "bedeutung": deuten(text), "zeit": zeit, "gedeutet": True}
        for alt in sorted(eigene, key=lambda x: str(eigene[x].get("zeit") or ""))[:max(0, len(eigene) - EIGEN_HOECHSTENS)]:
            eigene.pop(alt, None)
    return e


def merkbar(antwort: dict[str, Any] | None) -> bool:
    """Ab 1.30.0 wird jede Antwort mit Notiz gemerkt, „stimmt nicht“ auch ohne."""
    a = antwort or {}
    return a.get("status") == "falsch" or bool(str(a.get("notiz") or "").strip())


def wissen_merken(wissen: list[dict[str, Any]], befund_id: str, befund: dict[str, Any], notiz: str, eigen: str, zeit: str,
                  status: str = "falsch") -> None:
    """Antwort festhalten: welcher Befund, mit welchem Text, welcher Stand, und was der Nutzer dazu geschrieben hat."""
    wissen.append({"befund": befund_id, "zeit": zeit, "status": status, "titel": str(befund.get("titel") or "")[:200],
                   "text": str(befund.get("text") or "")[:400], "notiz": str(notiz or "")[:1000], "eigen": eigen_sauber(eigen)})
    del wissen[:-WISSEN_HOECHSTENS]


def wissen_zurueck(wissen: list[dict[str, Any]], befund_id: str, zeit: str = "") -> None:
    """Den Eintrag zur bisherigen Antwort zurücknehmen („Rückgängig“, anderer Stand, neue Notiz) – mit ``zeit`` nur den
    Eintrag genau dieser Antwort (ältere Antworten auf denselben Befund bleiben)."""
    for i in range(len(wissen) - 1, -1, -1):
        if wissen[i].get("befund") == befund_id:
            if not zeit or wissen[i].get("zeit") == zeit:
                del wissen[i]
            return


def wissen_zu(wissen: Any, befund_id: str, ohne_zeit: str = "") -> dict[str, Any] | None:
    """Was der Nutzer zu diesem Befund schon geantwortet hat – None, wenn nichts.

    {anzahl, zuletzt, notiz}: wie oft als falsch gemeldet („stimmt nicht“, Einträge bis 1.28 ohne status zählen dazu);
    ``antworten``: die letzten drei anderen Antworten mit Notiz [{zeit, status, name, notiz}] – ohne die gerade gültige
    (``ohne_zeit``), die steht schon am Befund."""
    treffer = [w for w in (wissen or []) if isinstance(w, dict) and w.get("befund") == befund_id]
    falsch = [w for w in treffer if (w.get("status") or "falsch") == "falsch"]
    andere = [w for w in treffer if (w.get("status") or "falsch") != "falsch" and w.get("notiz") and w.get("zeit") != ohne_zeit]
    if not falsch and not andere:
        return None
    aus: dict[str, Any] = {"anzahl": len(falsch), "zuletzt": "", "notiz": ""}
    if falsch:
        aus.update(zuletzt=falsch[-1].get("zeit") or "", notiz=falsch[-1].get("notiz") or falsch[-1].get("eigen") or "")
    if andere:
        aus["antworten"] = [{"zeit": w.get("zeit") or "", "status": w.get("status"), "name": STATUS_TEXT.get(w.get("status"), w.get("status")),
                             "notiz": w.get("notiz")} for w in andere[-3:]]
    return aus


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
    for f in ("zeit", "von", "notiz", "eigen"):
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
