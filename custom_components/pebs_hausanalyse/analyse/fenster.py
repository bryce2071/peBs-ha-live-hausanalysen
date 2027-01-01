"""Fenster und Lüften: offene Fenster bei Kälte, lange Öffnungszeiten, nicht erreichbare Kontakte."""

from __future__ import annotations

import datetime as dt

from .basis import UNGUELTIG, Bereich, Daten, aufzaehlung, dauer_text, de
from .kosten import KEINE, euro, kurz, strompreis

KEY = "fenster"
OFFEN = ("on", "open")
LUFT_GEKIPPT = 50.0  # m³/h, die ein gekipptes Fenster grob austauscht (je nach Wind und Temperatur 20–150)
RAUM = 20.0
# Plausibilität (ab 1.28.0): Ein Kontakt, der beim letzten Schalten innerhalb weniger Sekunden mehrmals zwischen offen
# und zu wechselte und auf „offen“ stehen blieb, sitzt meist knapp an der Schaltgrenze (Magnet verrutscht, Fenster
# zugezogen) – das Fenster ist dann eher zu.
FLATTERN_S = 15
FLATTERN_WECHSEL = 3
RUECKBLICK_TAGE = 36


def _zu_text(z: str | None) -> str:
    z = (z or "").lower()
    return "offen" if z in OFFEN else "weg" if z in UNGUELTIG or not z else "zu"


def seit_laut_verlauf(D: Daten, f: str) -> tuple[dt.datetime | None, bool, int]:
    """Seit wann der Kontakt wirklich im jetzigen Zustand ist – aus dem Verlauf, nicht aus „zuletzt geändert“ (das
    beginnt bei jedem Neustart von Home Assistant neu). Lücken „nicht verfügbar“ mitten in „offen“ zählen als offen.

    Liefert (seit, mindestens, wechsel): ``mindestens`` = der Verlauf reicht nicht weiter zurück; ``wechsel`` = wie oft
    der Kontakt in den ``FLATTERN_S`` Sekunden bis dahin zwischen offen und zu wechselte."""
    start = D.jetzt - dt.timedelta(days=RUECKBLICK_TAGE)
    seg = [(v, b, _zu_text(z)) for v, b, z, _ in D.segmente(f, start)]
    if not seg:
        return D.seit(f), False, 0
    jetzt_art = _zu_text(D.zustand(f))
    i = len(seg) - 1
    beginn = seg[i][0]
    while i >= 0 and (seg[i][2] == jetzt_art or (jetzt_art != "weg" and seg[i][2] == "weg")):
        if seg[i][2] == jetzt_art:
            beginn = seg[i][0]
        i -= 1
    mindestens = i < 0 and (beginn - start).total_seconds() < 3600
    wechsel = 0
    if jetzt_art == "offen":
        davor = [s for s in seg[:i + 1] if s[2] != "weg" and (beginn - s[1]).total_seconds() <= FLATTERN_S
                 and (s[1] - s[0]).total_seconds() <= FLATTERN_S]
        wechsel = len(davor)
    return beginn, mindestens, wechsel


def _wann(D: Daten, zeit: dt.datetime) -> str:
    lokal = zeit.astimezone(D.tz)
    return f"{lokal:%H:%M} Uhr" if lokal.date() == D.heute else f"{lokal:%d.%m. %H:%M} Uhr"


def kosten_je_stunde(D: Daten, aussen: float | None) -> float | None:
    """Was ein gekipptes Fenster je Stunde grob kostet: Lüftungswärme 0,34 Wh/(m³·K) × 50 m³/h × (20 °C − außen), erzeugt von
    der Wärmepumpe (Arbeitszahl aus dem Bereich Wärmepumpe, sonst 3,5), mal Strompreis."""
    if aussen is None:
        return None
    waerme_kw = 0.34 * LUFT_GEKIPPT * max(0.0, RAUM - aussen) / 1000
    cop = (D.meta.get("wp") or {}).get("cop") or 3.5
    return waerme_kw / cop * strompreis(D)


def analysieren(D: Daten) -> Bereich:
    B = Bereich(KEY, "Fenster & Lüften", "mdi:window-open-variant")
    fenster = D.liste("fenster")
    if not fenster:
        B.aktiv = False
        B.zusammenfassung = "Keine Fensterkontakte ausgewählt."
        return B
    aussen = D.wert(D.c("aussentemp"))
    gestern = D.gestern()
    g_s, g_e = D.tagesbeginn(gestern), D.tagesbeginn(D.heute)
    t_gestern = D.tag_mittel(D.c("aussentemp"), gestern)

    offen_jetzt = [f for f in fenster if D.zustand(f) in OFFEN]
    B.kennzahl("offen", "Fenster offen", len(offen_jetzt), "", 0, symbol="mdi:window-open",
               vergleich=aufzaehlung([D.name(f) for f in offen_jetzt]) if offen_jetzt else "alle zu")
    gesamt_gestern = 0.0
    lange: list[str] = []
    lange_s = 0.0
    for f in fenster:
        dauer = D.dauer(f, g_s, g_e, OFFEN)
        gesamt_gestern += dauer
        if dauer >= 2 * 3600:
            lange.append(f"{D.name(f)} {dauer_text(dauer)}")
            lange_s += dauer
    B.kennzahl("gestern", "Fenster offen gestern (Summe)", gesamt_gestern / 3600, "h", 1, symbol="mdi:timer-outline")
    B.kpi["fenster_offen_gestern_h"] = gesamt_gestern / 3600

    for f in offen_jetzt:
        seit, mindestens, wechsel = seit_laut_verlauf(D, f)
        if not seit:
            continue
        dauer = (D.jetzt - seit).total_seconds()
        if wechsel >= FLATTERN_WECHSEL and dauer >= 20 * 60:
            B.neu(
                f"unsicher_{f}", "hinweis", f"{D.name(f)} meldet „offen“ – vermutlich ist es zu",
                f"Der Kontakt steht seit {_wann(D, seit)} auf „offen“. Direkt davor wechselte er in wenigen Sekunden "
                f"{wechsel + 1}-mal zwischen offen und zu – so sieht es aus, wenn ein Fenster geschlossen wird und der Kontakt an "
                "der Schaltgrenze hängen bleibt.",
                kosten=f"{KEINE} – wenn das Fenster zu ist, geht keine Wärme verloren. Lüftungskosten werden für dieses Fenster "
                       "deshalb nicht gerechnet.",
                warum="Magnet und Kontakt sitzen zu weit auseinander oder sind verrutscht; dann reicht eine kleine Bewegung des "
                      "Flügels, und der Kontakt bleibt auf „offen“ stehen. Solange er das meldet, pausieren auch Heizregler, die "
                      "auf das Fenster hören.",
                tipp="Nachsehen, ob das Fenster wirklich zu ist. Wenn ja: einmal ganz öffnen und schließen, Magnet näher an den "
                     "Kontakt setzen (höchstens wenige Millimeter Abstand). Auf der Startseite stellt „Das Fenster ist nicht "
                     "geöffnet“ den Kontakt sofort auf zu. War es doch offen: unter „Stand“ „stimmt nicht“ wählen.",
                symbol="mdi:window-closed-variant",
                werte={"seit": seit.isoformat(), "wechsel": wechsel + 1},
            )
            continue
        if dauer >= 20 * 60 and (aussen is None or aussen < 12):
            je_h = kosten_je_stunde(D, aussen)
            B.neu(
                f"offen_{f}", "hinweis", f"{D.name(f)} ist seit {dauer_text(dauer)} offen",
                f"Geöffnet seit {'mindestens ' if mindestens else ''}{_wann(D, seit)}" + (f", draußen {de(aussen)} °C." if aussen is not None else "."),
                kosten=(f"grob {euro(je_h * dauer / 3600)} bisher, jede weitere Stunde ≈ {euro(je_h)} – nur für die ausgetauschte Luft "
                        f"(gekippt, ≈ {de(LUFT_GEKIPPT, 0)} m³/h); das Auskühlen der Wände kommt dazu.") if je_h is not None
                else "ohne Außentemperatur nicht rechenbar.",
                kosten_kurz=kurz(je_h * dauer / 3600) if je_h is not None else "",
                warum="Beim Stoßlüften reichen im Winter 5–10 Minuten – danach kühlen Wände und Möbel aus, und das kostet viel mehr Heizenergie "
                "als die Luft selbst.",
                tipp="Schließen; zum Lüften lieber 3–4-mal am Tag kurz ganz öffnen statt lange kippen.",
                symbol="mdi:window-open-variant",
            )
    if lange and (t_gestern is None or t_gestern < 10):
        B.neu(
            "gestern_lange", "hinweis", "Gestern lange gelüftet",
            "Lange offen waren: " + aufzaehlung(lange) + (f" – bei Ø {de(t_gestern)} °C draußen." if t_gestern is not None else "."),
            kosten=(f"grob {euro(kosten_je_stunde(D, t_gestern) * lange_s / 3600)} – nur für die ausgetauschte Luft (gekippt, "
                    f"≈ {de(LUFT_GEKIPPT, 0)} m³/h); das Auskühlen der Wände kommt dazu.") if t_gestern is not None
            else "ohne Außentemperatur nicht rechenbar.",
            kosten_kurz=kurz(kosten_je_stunde(D, t_gestern) * lange_s / 3600) if t_gestern is not None else "",
            warum="Gekippte Fenster tauschen die Luft kaum aus, kühlen aber die Laibung aus (Schimmelgefahr) und lassen die Heizung "
            "dagegen anheizen.",
            tipp="Stoßlüften statt Kippen; Thermostat beim Lüften kurz runter (die FRITZ!-Thermostate erkennen offene Fenster oft selbst).",
            symbol="mdi:window-shutter-open",
        )
    for f in fenster:
        if not D.verfuegbar(f):
            seit, mindestens, _ = seit_laut_verlauf(D, f)
            if seit is None or (D.jetzt - seit).total_seconds() >= 3600:
                B.neu(
                    f"nicht_erreichbar_{f}", "hinweis", f"{D.name(f)} nicht erreichbar",
                    "Der Fensterkontakt meldet sich nicht"
                    + (f" (seit {'mindestens ' if mindestens else ''}{seit.astimezone(D.tz):%d.%m. %H:%M})." if seit else "."),
                    kosten=f"{KEINE} – nur eine neue Knopfzelle.",
                    warum="Ohne Kontakt sieht die Analyse nicht, ob dort gelüftet wird – und Heizregler pausieren nicht bei offenem Fenster.",
                    tipp="Batterie (meist CR1632/CR2032) wechseln oder Kontakt neu mit Zigbee verbinden.",
                    symbol="mdi:wifi-off",
                )
    B.zusammenfassung = (f"offen: {aufzaehlung([D.name(f) for f in offen_jetzt])}" if offen_jetzt else "alle Fenster zu") + \
        f" · gestern {de(gesamt_gestern / 3600, 1)} h offen"
    return B
