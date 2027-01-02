# Hinweise für Claude

**Erster Schritt bei jeder Änderung** (Regel des Nutzers vom 2.1.2027): die Prüfliste durchgehen – `docs/pruefliste.md` im Repo
peBs-ha-assistent. Sind alle festen Regeln in dieser Karte enthalten und richtig umgesetzt, und stimmen die Hilfetexte hinter dem
Fragezeichen noch? Was fehlt oder falsch ist, gleich mit ändern und ihm danach sagen. Schnellprüfung (zeigt nur Abweichungen):
`python werkzeuge/karten_pruefen.py <Repo-Ordner>` im Repo peBs-ha-assistent.

## Überblick

Domain `pebs_hausanalyse`, Karte `custom:hausanalyse-karte`.

- Stündliche Analyse aus Langzeitstatistik und Verlauf, alle 5 Minuten Neubewertung der aktuellen Zustände.
- Bereiche: Wärmepumpe, Räume/Heizung, Strom, PV und Akku, Wallbox/E-Auto, Geräte, Licht, Fenster, Messwerte.
- Befunde mit Begründung, Tipp und Kosten; ausblenden, beantworten, Verlauf.
- Geführte Heizkörper-Messung mit Anlegefühlern, Typenschild-Fotos je Gerät, Rückfragen an Claude.
- Wärmepumpe genauer: Abgleich der Strommessungen mit dem Netzzähler, Plausibilität der Wärmemengen, COP jetzt und
  Effizienz je Kelvin Vorlauf aus Durchfluss × Spreizung mit Glykol (ab 1.8.0, siehe unten).
- Grundlast: geprüfter Wert aus der Integration peBs Grundlast, sonst eigene Nachtrechnung (ab 1.7.0, siehe unten).

## Thema → Datei

Zuerst hier nachsehen und nur die genannten Dateien öffnen. Pfade unter `custom_components/pebs_hausanalyse/`; „Karte“ =
`frontend/hausanalyse-karte.js`. „Einstieg“ sind Klassen und Funktionen
zum Suchen mit `grep`. Kommt eine Funktion dazu oder zieht sie um, Überblick und Tabelle mitpflegen.

| Thema | Dateien | Einstieg |
| --- | --- | --- |
| Ablauf: Daten holen, analysieren, speichern | `koordinator.py` | `Hausanalyse`, `async_analysieren`, `_live` |
| Statistik, Verlauf, Zustände aus Home Assistant | `datenquellen.py` | `alles_holen`, `statistik`, `verlauf` |
| Alle Analysen zusammenführen, Gesamtstatus | `analyse/motor.py` | `analysieren`, `_antworten_anwenden` |
| Datenmodell, Befund, Bereich, Rechenhilfen | `analyse/basis.py` | `Daten`, `Befund`, `Bereich` |
| Wärmepumpe, Netzabgleich, Durchfluss × Spreizung | `analyse/waermepumpe.py`, `analyse/wp_messung.py` | `analysieren`, `_messung_kennzahlen`, `_waerme_pruefen`, `netz_abgleich`, `cop_grenze`, `effizienz_je_kelvin` |
| COP-Verlauf (Schätzung der Steuerung) | `analyse/wp_cop.py`, Karte | `verlauf`, `ergaenzen`, `_copVerlaufHtml`, `copPunkte` |
| Räume, Heizkörper, Thermostate | `analyse/raeume.py` | `raum_ist`, `raum_soll` |
| Heizkörper-Messung | `analyse/messung.py` | `plan_erstellen`, `schritt`, `bewerten`, `ansicht` |
| Stromverbrauch, Treiber, Grundlast | `analyse/strom.py`, `analyse/energie.py` | `grundlast_befunde`, `grundlast_aus_integration`, `gesamtverbrauch` |
| PV, Akku | `analyse/pv.py` | `analysieren` |
| Wallbox, E-Auto | `analyse/mobilitaet.py` | `analysieren` |
| Haushaltsgeräte und ihre Läufe | `analyse/geraete.py` | `laeufe` |
| Licht und Kosten je Lampe | `analyse/licht.py` | `leistungen`, `anwesenheit` |
| Raumtemperatur als Beweis für offen/zu, Zuordnung Fenster → Fühler | `analyse/fenster.py`, `config_flow.py`, Karte | `temperatur_urteil`, `fuehler_zuordnung`, `async_step_fensterfuehler` |
| Fenster und Lüften | `analyse/fenster.py` | `kosten_je_stunde` |
| Kontakt-Prüfung (Fenster offen/zu nach Neustart) | nicht in diesem Repo, siehe „Kontakt-Prüfung“ unten | `sensor.fensterkontakte_pruefung` |
| Fehlende oder springende Messwerte | `analyse/messwerte.py` | `analysieren` |
| Kosten je Befund | `analyse/kosten.py` | `strompreis`, `netzkosten` |
| Vergleich mit ähnlichen Haushalten | `analyse/vergleich.py` | `stromspiegel`, `heizspiegel_kategorie` |
| Verlauf der Befunde | `analyse/verlauf.py` | `fortschreiben`, `abfragen` |
| Rückfragen an Claude | `auftraege.py`, `rueckfragen.py`, Karte | `Rueckfragen`, `antwort_pruefen`, `daten_lesen`, `_rfBereichHtml` |
| Befunde abhaken (Zustände wie „Zu tun“) | `analyse/hinweise.py`, `analyse/motor.py`, `koordinator.py`, Karte | `_antworten_anwenden`, `async_beantworten`, `_befundHtml`, `_hAktion` |
| Auswahl „Stand“ (Feld mit Liste, eigene Antworten anlegen) | Karte | `statusWahl`, `statusText`, `_hWahlKnopf`, `_hWahlHtml`, `_hStatusWahl` |
| Meldung an den peBs-Verbund | `verbund.py` | `meldung` |
| Gute/schlechte Nachricht (Punkt am Symbol), Datum je Befund | `analyse/basis.py`, `analyse/verlauf.py`, `koordinator.py`, Karte | `wertung_von`, `zeiten`, `_verlauf_fortschreiben`, `symbolHtml`, `datumKurz`, `seitText` |
| „Stimmt nicht“, Wissen, eigene Antworten | `analyse/hinweise.py`, `analyse/motor.py`, `koordinator.py`, `assistent.py`, Karte | `deuten`, `wissen_merken`, `_wissen_anwenden`, `async_antwort_bedeutung`, `antwort_eintraege`, `_hWahlHtml`, `wissenHtml` |
| Fenster: echtes „seit“, flatternder Kontakt | `analyse/fenster.py` | `seit_laut_verlauf`, `FLATTERN_WECHSEL` |
| Typenschild-Fotos | `image.py`, `__init__.py` | `Typenschild`, `TypenschildAnsicht` |
| Sensoren, Knöpfe, Mess-Solltemperatur | `sensor.py`, `button.py`, `number.py` | `BereichSensor`, `KennzahlSensor`, `Messtemperatur` |
| Einrichtung, Vorschläge für Entitäten | `config_flow.py`, `erkennung.py` | `vorschlaege` |
| Karte: Bereiche, Befunde, Messung | Karte | `_bereichHtml`, `_befundHtml`, `_messungHtml` |
| ✕ zum Leeren in Eingabe- und Suchfeldern (gemeinsamer Baustein) | Karte | `PebsLeeren`, `PebsLeeren.anbinden` |

`analyse/` kommt ohne Home Assistant aus. Eine neue Analyse als Modul dort anlegen und in `analyse/motor.py` einhängen.

Tests: `python -m pytest -q tests`.

## Versionsnummern und Releases

- Umbenannt am 28.12.2026: Das Repo hieß bis dahin `peBs-hausanalyse-live-ha`. GitHub leitet alte Adressen weiter; der Marketplace
  behält in Home Assistant Ordner, Domain und Karten-Adresse unverändert – dort heißt also nichts neu.
- Jede Änderung an `custom_components/` bekommt eine neue Versionsnummer `x.y.z`: Fehlerbehebung → z, neue Funktion → y, große Umstellung → x.
- Die Nummer steht an diesen Stellen und muss überall gleich sein:
  - `custom_components/pebs_hausanalyse/manifest.json` („version“)
  - `custom_components/pebs_hausanalyse/const.py` (`VERSION`)
  - `custom_components/pebs_hausanalyse/frontend/hausanalyse-karte.js` (`VERSION`)
- Nach dem Push auf `main` legt die Action „Release“ (`.github/workflows/release.yml`) Tag und GitHub-Release mit dieser Nummer an (ohne „v“, z. B. `1.4.0`). Die Commit-Texte seit dem letzten Release werden zu den Release-Notes, die Home Assistant im Update-Dialog zeigt – deshalb als Betreff „x.y.z: Was ist neu“ und darunter kurz auf Deutsch, was sich ändert.
- Ohne neue Nummer gibt es kein Release, und der Marketplace in Home Assistant bietet kein Update an; die Action schlägt dann fehl. Tags und Releases nicht von Hand anlegen oder verschieben.
- Meldet die Prüfung „HACS / Marketplace“ „invalid 'hacs.json'“, obwohl `hacs.json` unverändert ist, konnte sie die Datei
  nur nicht von raw.githubusercontent.com laden (so am 27.12.2026): den Job neu starten (`gh run rerun <id> --failed`).
- In Home Assistant installieren: warten, bis GitHub das Release in der Liste zeigt (`gh api repos/bryce2071/peBs-ha-live-hausanalysen/releases --jq '.[0].tag_name'` ergibt `x.y.z`; das dauert manchmal einige Minuten, vorher sieht es der Marketplace nicht), dann im Marketplace `update_information` und `download` für dieses Repo. Den Neustart nie selbst auslösen, sondern in die Neustart-Zentrale eintragen (`pebs_logs_auswertung.neustart`: vor der Installation `aktion: arbeite`, danach `aktion: wunsch`; Regel seit 29.12.2026).

## Erklärungen in der Karte

- Jede neue oder geänderte Funktion auch in den zugeklappten Erklärungen der Karte beschreiben – „Wichtig zu wissen“
  (`_hilfeAllgemein`), „So funktioniert's“ (`_hilfeBefunde`), bei der Messung `_hilfeMessung` und bei den Rückfragen
  `_hilfeRueckfragen` –, damit man sie später nachlesen kann.
- Auf jeder beteiligten Seite: Nutzt eine Funktion eine andere Integration (z. B. „Als Aufgabe“ → peBs
  Familienaufgaben, Sofort-Start → peBs Assistent), auch dort in deren Karte erklären.

## Rückfragen an Claude

- Reine Logik ohne Home Assistant in `rueckfragen.py` (Zeitpunkte, Start-Entscheidung, Antworten und Vorschläge prüfen,
  Zusammenhang für die Aufgabe, Werte für `daten_lesen`); der Home-Assistant-Teil in `auftraege.py` (eigener Speicher
  `pebs_hausanalyse.<eintrag>.rueckfragen`, Dienste, Zeitplan, Sofort-Start über `pebs_assistent.claude_starten` und
  `claude_status`). Getestet in `tests/test_rueckfragen.py` mit den Attrappen aus `tests/ha_attrappe.py`.
- Beantwortet werden die Rückfragen von der geplanten Claude-Aufgabe des peBs Assistenten (Repo peBs-ha-assistent,
  Vorlage `docs/auswertung-vorlage.md`). Ändern sich die Dienste `offene_auftraege`, `daten_lesen`, `auftrag_speichern`
  oder ihre Felder: `docs/rueckfragen-vorlage.md`, die Vorlage im Assistenten und die Anweisung der eingerichteten
  Aufgaben (planmäßig und Sofort) mit anpassen. Die ganze Anweisung muss unter 20.000 Zeichen bleiben (der Editor auf
  claude.ai schneidet längere ab) – Ergänzungen knapp halten.
- Der Assistent fragt vor dem Start `offene_auftraege` mit `nur_anzahl` ab – diese Antwort (`anzahl_offen`) muss bleiben.
- Das Repo ist öffentlich: in Tests und Beispielen nur erfundene Werte.

## Position halten (gemeinsamer Baustein)

- `PebsPosition` steht vor den übrigen gemeinsamen Bausteinen und ist in allen peBs-Karten gleich (zuletzt aus peBs
  Kostenaufstellung 1.6.0) – Änderungen in allen Karten mitziehen. Eingebunden mit `PebsPosition.anbinden(this.shadowRoot)`
  direkt nach `attachShadow`: Was angetippt wurde, bleibt beim Neuzeichnen an seiner Stelle (verschwindet es, rückt das
  Nächste nach); ohne Tippen bleibt stehen, was oben im Bild ist. Eigenes Rollen, Mausrad, Tasten und eine Größenänderung
  des Bildes (Handy-Tastatur) beenden den Halt.
- Von selbst rollt die Karte nur über `PebsPosition.zeigen(el)`: nur so weit, dass der Anfang zu sehen ist
  (`{ ganz: true }`: das ganze Element, wenn es passt) – kein `scrollIntoView` mit `block: "start"`/`"center"`, nie von
  selbst ganz nach oben. `{ oben: true }` nur für Sprünge aus einer anderen Karte (Link mit Parameter).
- `PebsPosition` ab 1.19.1: fängt `wurzel.innerHTML = …` ab und hält die Höhe der Karte, bis die neue `ha-card` ihren
  Inhalt zeigt (Lit zeichnet erst im nächsten Microtask – vorher rollte die Seite beim Tippen ganz nach oben); beim
  Tippen gelten zuerst Elemente mit `data-…`/`id`, dann erst Klassen. Gleich in allen peBs-Karten (seit 24.12.2026).

## Mit zwei Fingern zoomen (ab 1.36, gemeinsamer Baustein)

- Wunsch des Nutzers vom 2.1.2027: jede angezeigte oder geöffnete Datei (PDF, Bild, Foto) mit zwei Fingern größer und kleiner
  ziehen – Regel für alle peBs-Karten, auch für neue Stellen, die eine Datei zeigen.
- Baustein `PebsZoom` (steht vor „✕ zum Leeren“, Beschreibung in seinem Kopf) – gleich in Geräteverwaltung, Garantieablaufliste,
  Krankenkassenleistungen, Fahrtenbuch, Hausanalyse, Medikamente (Dexcom-Teil) und News; Änderungen überall mitziehen. Der
  peBs Assistent hat seit 1.120.0 ein eigenes Verfahren (`_fingerZoom`) mit gleichem Verhalten: 50 bis 500 %, knapp neben
  100 % rastet es ein, die Stelle zwischen den Fingern bleibt stehen.
- Hier: Foto vom Typenschild im Rahmen `.pebs-zb`.
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „Mit zwei Fingern zoomen“).

## ✕ zum Leeren (ab 1.15.0, gemeinsamer Baustein)

- Wunsch des Nutzers (8.12.2026): in jedem Eingabe- und Suchfeld ein ✕ zum Löschen des Eingetippten. `PebsLeeren` in
  `custom_components/pebs_hausanalyse/frontend/hausanalyse-karte.js` steht vor „Markieren und kopieren“ und ist in allen peBs-Karten mit Eingabefeldern gleich (am 8.12.2026 in
  14 Repos eingebaut) – Änderungen in allen Karten mitziehen; für neue Karten unverändert aus einer bestehenden nehmen.
  Eingebunden mit `PebsLeeren.anbinden(this.shadowRoot)` direkt nach `new PebsMarkieren(…)`. Neue Felder brauchen nichts: Der Baustein kennzeichnet sie selbst (MutationObserver, Attribut `data-pebs-x`).
- Verhalten: Steht etwas im Feld, zeigt es rechts ein ✕ – in Suchfeldern immer (`type="search"` oder „such“, „search“,
  „filter“ in Name, Klasse, Platzhalter bzw. `data-*` → `data-pebs-x="suche"`), in anderen Feldern nur mit Fokus, am
  Rechner auch beim Darüberfahren. Schmale Felder (unter 110 px, `data-pebs-x-eng`) bekommen ein kleineres ✕,
  mehrzeilige eins oben rechts (links vom Rollbalken). Tipp aufs ✕: Feld leer, `input` sofort, `change` beim Verlassen
  des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt war; ein nicht ausgewähltes Suchfeld bekommt dabei
  keinen Fokus (am Handy geht keine Tastatur auf). Strg+Z gleich danach holt den Text zurück.
- Technik: Das ✕ ist ein Hintergrundbild im Feld (kein zusätzliches Element, das Layout bleibt); der Tipp in seinen
  Bereich wird in der Capture-Phase der Wurzel abgefangen (`pointerdown`, `mousedown`, `click`). Felder ohne Platzhalter
  bekommen `placeholder=" "`, damit `:placeholder-shown` „leer“ erkennt.
- Seit 28.12.2026 (Version 1.25.3): Kommt kein `pointerdown` an, prüft `mousedown` den Tipp – am Handy schluckt der
  Griff zum Vergrößern niedriger Textfelder (unten rechts, für Finger rund 30 px groß) sonst die Berührung, nur
  `mousedown` und `click` kommen an. Das betraf vor allem niedrige Textfelder (etwa 2 Zeilen ohne `min-height`).
- Ohne ✕ bleiben Datum und Uhrzeit, Haken, Schieber und Dateiauswahl, schreibgeschützte Felder und Felder mit
  `data-pebs-x="aus"` – für Felder mit eigenem Knopf zum Leeren (hier keins).
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „✕ zum Leeren“).

## peBs-Verbund (ab 1.19.0)

- Zentrale im peBs Assistenten (ab 1.69.0, Beschreibung dort in `docs/verbund.md`). Keine eigenen Einträge, kein
  `verbund_suchen`. `verbund.py` (ohne HA): `wg_schluessel` = `PebsWeitergeben.schluessel` der Karte (Quelle `QUELLE`
  = `HERKUNFT` der Karte), `befund_schluessel` (id `befund:<Kennung>` in „Weitergeben“ – ändert sich die id in der
  Karte, hier mitziehen), `meldung` (bis 1.23: „So gewollt“/„Geändert“ → erledigt, „Zurücksetzen“ danach → offen, Notiz nichts).
  `koordinator.async_beantworten` → `_verbund_melden` an `pebs_assistent.verbund_status` (die Zentrale hakt Aufgaben
  in peBs Familienaufgaben ab und legt Claude-Fragen ab). Ab 1.24.0 nur, wenn sich der Stand im Verbund ändert
  (`meldung(befund_id, vorher, jetzt, titel)` mit `hinweise.verbund_status`: offen | erledigt | ignoriert | spaeter). Karte: gemeinsamer Baustein `PebsVerbund` (gleich in allen
  peBs-Karten, nach „Weitergeben“), Zeile in `_befundWg` (Befund und Verlauf, gleiche id wie „Weitergeben“). Hilfe in
  `_hilfeAllgemein` und `_hilfeBefunde`. Test in `tests/test_ha.py` (Befund beantworten).

## Befunde abhaken wie „Zu tun“ (ab 1.24.0)

- Wunsch des Nutzers (20./27.12.2026): Hinweise in allen peBs-Integrationen im gleichen Stil und mit denselben Antworten
  wie „Zu tun“ im peBs Assistenten (Vorlage peBs Krankenkassenleistungen 1.14.0, gleich in peBs Kontoauszüge 1.47.0,
  Strom & Wasser 1.26.0, Versicherungen 1.30.0, Google Play 1.6.0).
- `analyse/hinweise.py` (ohne HA, wie in peBs Kontoauszüge; hier `ALIAS` mit gewollt → hat_sich_erledigt und geaendert →
  erledigt, `SPAETER_STANDARD_TAGE` = 7 wie früher „7 Tage ausblenden“, Antworten mit tag/titel/text des Befunds,
  `spaeter_in_tagen`, `kurz` für Claude): `umstellen` (Antworten bis 1.23 {art gewollt|geaendert|notiz}) beim Laden in
  `koordinator.async_laden`, dazu `_ausgeblendet_umstellen` (`zustand["ausgeblendet"]` → „später“ bis zu dem Tag).
- `motor._antworten_anwenden`: abgeschlossen und zurückgestellt → Stufe „ok“ (`antwort.stufe_vorher` = die eigentliche,
  so zählen Sensoren, Bereiche und Zusammenfassung ohne Änderung mit), „erledigt“ gilt `GEAENDERT_STUNDEN`, danach wieder
  offen mit `besteht`; Antworten fallen weg bei „erledigt“ ohne Befund bzw. mit neuem Text an einem neuen Tag und bei
  „später“ mit verstrichenem Tag ohne Befund. Der Verlauf (`_alle`) bekommt die eigentliche Stufe – eine Antwort beginnt
  keinen neuen Eintrag. `raeume` (Ventile bewusst offen) zählt nichts zu tun und abgelehnt.
- Dienst `befund_beantworten` (Schema `const.ANTWORTEN`, Felder `notiz` ohne Standard – fehlt sie, bleibt die bisherige –
  und `spaeter`) → `koordinator.async_beantworten` (Antwort befund_id, ok, antwort, status, spaeter, text, vorher; „offen“
  behält die Notiz, nur „zuruecksetzen“ nimmt alles zurück). `befund_ausblenden` = „später“ (`async_ausblenden`).
  Vorschläge von Claude bleiben `gewollt`/`geaendert`/`notiz`/`ausblenden` (`rueckfragen.BEFUND_ANTWORTEN`) – die
  Anweisung der Claude-Aufgabe muss nicht geändert werden; `befund_kurz` gibt Claude den Stand in Worten.
- Karte: Konstanten wie in den anderen peBs-Karten mit Hinweisen (`AUFGABE_STATUS` … `statusWahl`), `befundStand` (liest
  auch die alten Antworten im Verlauf), `antwortWort`; `_befundHtml` (Kreis `h-haken` in der Titelzeile, `_hChips`, Auswahl
  `select.st-wahl[data-hinweis]` → `_hStatusWahl`, `_hSpaeterHtml`, Notiz mit „Notiz speichern“), `_bereichHtml` mit
  `_hBereichHtml` „Zurückgestellt“/„Erledigt“ je Bereich (Schlüssel `spaeter:<Bereich>`/`erledigt:<Bereich>`, Zahl
  `.g-zahl.grau`), Aktionen `h-…` in `_hAktion`, `_hAntwort` (callWS mit Antwort, was im Notizfeld getippt ist, geht mit),
  `_hMeldung` (oben, klebt beim Rollen, mit „Rückgängig“). Klassen `h-…`, weil `.chip`/`.meldung` hier schon belegt sind.
  Hilfe: „Wichtig zu wissen“ und „So funktioniert's“. Tests: `tests/test_hinweise_status.py`, `tests/karte_test.js`.

## Zahlen vom Menü bis zum Eintrag (ab 1.20.0, Regel für alle peBs-Karten)

- Wunsch des Nutzers: Jede Zahl im Menü führt über Tab → Reiter der Karte → Bereich bis zum einzelnen Eintrag; auf jeder
  Ebene ergibt die Summe die Zahl darüber. Keine Zahl neben der Kartenüberschrift. Orange (`.g-zahl`) zählt im Menü mit,
  `.g-zahl.grau` ist nur eine Anzahl. Die Zahl links, am Tab und die Farben setzt „peBs Menü-Zahlen“
  (`www/peBs-menue-zahlen/peBs-menue-zahlen.js` in Home Assistant, Liste PUNKTE) – ändert sich hier, was zählt, dort mitziehen.
- Hier: `zuTun`/`zahlChip` (Störungen + Warnungen, `sensor.hausanalyse_befunde` Attribut `anzahl`), Aufteilung `.g-summe`
  über den Bereichen, `details.bereich.mit-zahl` und `details.befund.zaehlt`.

## Wärmepumpe genauer gemessen (ab 1.8.0)

- Einstellungen im Abschnitt `waermepumpe`: `wp_volumenstrom` (ISG „Volumenstrom WP1“, erkannt an `_volume_stream_wp\d$`),
  `wp_inverter` (ISG „Inverter Aufnahmeleistung“: Plattform `stiebel_eltron_isg`, Klasse `power`, „inverter“ im Namen – kein
  Zähler), `waermetraeger` (Feldart `auswahl`: `wasser`, `propylenglykol`, `ethylenglykol` – `SelectSelector` mit
  `translation_key`, Texte unter `selector.waermetraeger` in den Übersetzungen) und `glykol_anteil` (Volumen-%, Standard 30).
- Daten: 5-Minuten-Mittel der letzten 8 Tage (`FUENF`, `FUENF_LISTEN` in `datenquellen.py`: Volumenstrom, Inverter, Zähler
  `wp_leistung`, `netz_leistung`, `wallbox_leistung`, `akku_soc`, `aussentemp`, `pv_leistung`). Leistungen kommen in W
  (`EINHEITEN`), Volumenströme in L/min.
- `analyse/wp_messung.py`:
  - `slots`: 5-Minuten-Abschnitte mit Betriebsart (heizen, warmwasser, abtauen, aus, wechsel – aus dem Verlauf von
    Verdichter, Warmwasser und Abtauen). Wärme = V̇ · ρ·c · (Vorlauf − Rücklauf), ρ·c von Wasser 4,15 kJ/(L·K) mal
    `traeger_faktor` (Tabelle `GLYKOL`, Richtwerte bei 40 °C, z. B. Propylenglykol 30 % → 0,96).
  - `netz_abgleich`: Änderung des Netzbezugs von Abschnitt zu Abschnitt gegen die Änderung laut Zähler bzw. Steuerung – nur
    ohne PV, ohne Autoladen, mit Netzbezug und ruhigem Akku. `bestaetigt`: Faktor 0,8–1,2 und R² ≥ 0,4; `widerlegt`: R² ≥ 0,4,
    Faktor außerhalb.
  - `bilanz` (7 Tage): Wärme aus Durchfluss und laut Steuerung, Strom laut Zähler und Steuerung, Grenze mit der Wärme gewichtet.
  - `cop_grenze`: 60 % der Carnot-Arbeitszahl (Verflüssigung 3 K über dem Vorlauf, Verdampfung 6 K unter der Außenluft bzw.
    −3 °C bei Sole); plausibel bis zum 1,15-Fachen (`PLAUSIBEL_SPIELRAUM`).
  - `effizienz_je_kelvin`: ln(Arbeitszahl) über Vorlauf – und Außentemperatur, wenn sie mindestens 2 K streut – aus ruhigen
    Heizabschnitten (ohne Abtauen, Warmwasser und die Minuten danach). Mindestens 96 Abschnitte, Vorlauf streut ≥ 4 K,
    Steigung über 2 Standardfehlern, Ergebnis 0,3–6 % je K. Strom: der vom Netzzähler bestätigte. Tabelle je 5-K-Stufe,
    relativ zur häufigsten Stufe, auf die mittlere Außentemperatur umgerechnet (ab 1.8.1).
  - `jetzt`: Wärmeleistung jetzt und „COP jetzt (geschätzt)“ = Wärme ÷ Leistung laut Steuerung (ohne Inverter ÷ Zähler).
- In `analyse/waermepumpe.py`: `_messung_kennzahlen` (Kennzahlen `cop_jetzt`, `netz_abgleich`, `effizienz_je_kelvin`;
  Kennzahl-Sensoren `cop_jetzt`, `waerme_jetzt`, `effizienz_je_kelvin` in `KENNZAHLEN`) und `_waerme_pruefen` (Befund
  `waerme_zu_hoch`, Stufe info; liefert den Faktor, um den die Wärmemengen mindestens zu hoch sind). Ist der Zähler
  bestätigt, wird `messung_plausibel` zur Info „Steuerung zeigt zu viel Strom – gerechnet wird mit dem Zähler“. Mit dem
  Faktor vergleicht `warmwasser_hoch` den höchstens möglichen Wert, `heizwaerme_m2` nennt ihn. Die gemessene Effizienz je
  Kelvin ersetzt den Faustwert `V.COP_JE_KELVIN` bei `vorlauf_hoch`.
- Karte: `_copVorlaufHtml` (Tabelle aus `extra.cop_vorlauf`) zeigt nur die relative Effizienz, bewusst keine absolute Arbeitszahl.
- Abgrenzung zum COP-Verlauf (ab 1.22.0): Der nimmt die COP-Sensoren der ISG, hier rechnet die Hausanalyse selbst – mit Glykol.
- Stand beim Nutzer (7.12.2026): Der Netzzähler bestätigt den Shelly, die Steuerung zeigt etwa das Doppelte. Die
  Wärmemengen der ISG sind deutlich zu hoch, passen aber zu Durchfluss × Spreizung (dieselben Fühler). Glykol: Sorte und
  Anteil nicht bekannt, eingestellt ist Propylenglykol 30 %. Genaue Messwerte bewusst nicht hier (Repo öffentlich, siehe
  „Veröffentlichung“).
- Einstellungen per Werkzeug (`ha_set_integration`, Menü `waermepumpe`) immer mit allen Feldern des Abschnitts schicken –
  `bereinigen` leert Entitätsfelder, die fehlen.
- Tests: `tests/test_analyse.py` (`test_glykol_und_grenze`, `test_messung_netzabgleich_und_plausibilitaet`,
  `test_messung_ohne_volumenstrom_bleibt_still`) mit Testdaten `hausdaten.mit_messung`; Karte in `tests/karte_test.js`.
- Erklärt zugeklappt unter „Wichtig zu wissen“ (`_hilfeAllgemein`, Punkt „Wärmepumpe genauer gemessen (seit 1.8)“ direkt
  nach dem COP-Verlauf, seit 1.25.1). Ändern sich Namen von Kennzahlen oder Befunden, dort mitziehen.

## Grundlast aus peBs Grundlast (ab 1.7.0)

- Wunsch des Nutzers (5.12.2026): die Grundlast zuverlässig messen. Dafür gibt es die eigene Integration peBs Grundlast
  (Repo peBs-ha-grundlastberechnung, Domain `pebs_grundlast`): Grundlast aus ruhigen Nächten, jede Messquelle gegen den offiziellen
  Zähler geprüft. Die Hausanalyse übernimmt deren Wert.
- Einstellung `grundlast_quelle` im Abschnitt `strom` (Feld nach `netz_leistung`, Sensor mit Klasse `power`).
  `erkennung.py` schlägt die Entität mit Plattform `pebs_grundlast` und unique_id `pebs_grundlast_wert` vor. Beim Nutzer
  auf `sensor.grundlast` gesetzt (5.12.2026).
- `analyse/strom.py`: Ist `grundlast_quelle` gesetzt, rechnet `grundlast_aus_integration` statt der eigenen Nachtrechnung
  (nachts 1–5 Uhr ohne Wärmepumpe und Wallbox, bleibt ohne die Einstellung als Ersatz):
  - Mit Wert: `grundlast_befunde` (Kennzahl „Grundlast nachts“, Befunde `grundlast_gestiegen`/`grundlast_hoch`) mit
    `vorher_w` als Vergleich; im „Warum“ die einzeln gemessenen Geräte (`bekannte_geraete`) und der unbekannte Rest
    (`unbekannt_w`).
  - Ohne Wert bei Messqualität `unplausibel`, `keine_leistung` oder `keine_daten` (`UNSICHER`): Kennzahl „unsicher“ und
    Befund `grundlast_messung` (Stufe hinweis, „Grundlast: Messung unsicher“, Text = Attribut `hinweis`, Kosten
    `NUR_AUSWERTUNG`, Tipp: PIN am offiziellen Zähler bzw. Stromwandler prüfen lassen).
  - Sonst Kennzahl „–“ („noch zu wenig ruhige Nächte“ bzw. „noch keine Auswertung“).
- Gelesene Attribute: `qualitaet`, `hinweis`, `vorher_w`, `bekannte_geraete`, `unbekannt_w` – ändern sie sich in peBs
  Grundlast, hier mitziehen (dort in der CLAUDE.md unter „Entitäten, Attribute, Dienst“ vermerkt).
- Stand beim Nutzer (5.12.2026, unverändert am 28.12.2026): noch kein geprüfter Wert (FRITZ-Lesekopf ohne PIN,
  Fronius-Smartmeter misst deutlich zu wenig) – die Hausanalyse zeigt deshalb „Grundlast: Messung unsicher“. Genaue
  Messwerte bewusst nicht hier (Repo öffentlich, siehe „Veröffentlichung“).
- Im Dashboard „Haus“, Tab „Hausanalyse“, steht direkt nach „Kennzahlen“ eine eigene Gruppe „Grundlast“ mit den
  Sensoren von peBs Grundlast (beschrieben in deren CLAUDE.md); die Kachel „Grundlast nachts“ hier blieb.
- Erklärt zugeklappt unter „Wichtig zu wissen“ (`_hilfeAllgemein`, Punkt „Grundlast aus peBs Grundlast (seit 1.7)“
  direkt nach „Wärmepumpe genauer gemessen“, seit 1.25.2 auf Wunsch des Nutzers vom 28.12.2026). Die Gruppe „Grundlast“
  im Dashboard hat dazu die zugeklappte Erklärung „So funktioniert die Grundlast-Messung“ – der Punkt verweist darauf.
  Ändern sich Namen von Kennzahl, Befunden oder Einstellung, an beiden Stellen mitziehen.
- Tests: `tests/test_analyse.py` (`test_grundlast_aus_peBs_grundlast`, `test_grundlast_messung_unsicher`), Karte in
  `tests/karte_test.js` (Erklärung).

## COP-Verlauf der Wärmepumpe (ab 1.22.0)

- Einstellungen `wp_cop_heizen`, `wp_cop_ww` (ISG: „Geschätzter Wasser Inverter COP …“). Die Sensoren haben keine
  Langzeitstatistik und sind ohne laufenden Verdichter „nicht verfügbar“ – deshalb aus dem Verlauf (`VERLAUF_COP`,
  7 Tage, der Recorder hält standardmäßig 10), je Stunde nach Dauer gewichtet, ab 5 Minuten Laufzeit, nur Werte von 1 bis 10
  (Anlaufen und Abtauen liefern Ausreißer bis über 30).
- Ergebnis `extra.cop_verlauf` im Bereich Wärmepumpe: Stundenlisten `heizen`, `ww`, `aussen`, `vorlauf` ab `start`. Die Karte
  zeichnet zwei Felder untereinander mit eigener Achse (nie zwei Achsen in einem Feld), dazu Tabelle je Tag.
- Immer als Schätzung kennzeichnen: gleiche Fühler wie die Wärmemengen der Steuerung. Die Arbeitszahl kommt weiter aus den Zählern.

## Weitere zeigen: Ansicht bleibt stehen (ab 1.20.1)

- Jeder Knopf, der Zeilen nachlädt („Weitere zeigen“, „Alle … zeigen“), bekommt das Attribut `data-pebs-weiter` (bei
  Umschaltern nur zugeklappt). `PebsPosition` hält dann fest, was über dem Knopf steht; die neuen Zeilen wachsen nach unten.

## Dubletten (Regel für alle peBs-Integrationen, festgelegt am 27.12.2026)

- Wunsch des Nutzers: Vor jedem automatischen Anlegen oder Übernehmen prüfen, ob es das schon gibt.
  - Sicher doppelt: das neue Exemplar von selbst weg, das ältere bleibt mit allem, was daran hängt. Nur eine Meldung
    „… war eine Dublette“ – keine Aufgabe, zählt nirgends mit –, mit „Zurückholen“, wo es geht.
  - Unsicher: eine Frage „Ist das doppelt?“ mit Ja und Nein und beiden Dokumenten bzw. Einträgen direkt darunter
    (nebeneinander, am Handy untereinander). Nur dann eine Aufgabe.
  - Anderes Datum, anderer Betrag, andere Nummer oder eine andere Person im Haushalt: kein Doppel, keine Frage.
- Dokumente (Paperless, Synology Drive) prüft und löscht nur peBs Assistent; hier geht es um die eigenen Einträge.
  Vorbild: Repo peBs-ha-assistent, `dubletten_logik.py`, `dubletten.py`, in der Karte `_dublettenHtml` und
  `_dubletteFrageHtml` (dort in der CLAUDE.md: „Dubletten ab“).
- Diese Regel ist hier nur festgehalten. Was es in dieser Integration schon gegen Doppeltes gibt, steht oben; bei der
  nächsten passenden Änderung angleichen. Verlangt eine Regel oben ausdrücklich ein OK vor dem Löschen, vorher fragen.

## Aktualisieren-Knopf und „Zuletzt aktualisiert“ (feste Regel für alle peBs-Karten, 27.12.2026)

- Jeder Knopf, der Daten neu holt, nutzt den gemeinsamen Baustein `PebsAktualisieren` (Attribut `data-pebs-ak`, unverändert
  aus den anderen Karten): Solange es läuft, dreht sich das ⟳; danach kurz ✓ (grün) oder rot mit dem Grund. Holt die
  Integration von selbst Daten, setzt die Karte `data-pebs-ak="laeuft"`.
- Beim Knopf steht immer `pebsStand(zeit)`: „Zuletzt aktualisiert: TT.MM.JJJJ, HH:MM Uhr“ – mit Datum, nicht „Stand“,
  „heute“ oder „vor 5 Min.“. `zeit` ist der letzte gelungene Abruf der Integration; lädt der Knopf nur die Ansicht neu,
  der Zeitpunkt dieses Ladens. Nach dem Aktualisieren muss dort die neue Zeit stehen.
- `pebsStand` steht direkt hinter `PebsAktualisieren` und ist in allen peBs-Karten gleich.

## Kontakt-Prüfung für Fenster und Türen (gehört nicht zu diesem Repo, seit 25.12.2026)

- Hier nur beschrieben, weil die Karte „Kontakt-Prüfung“ im selben Dashboard steht (`dashboard-hausanalyse`, Tab
  „Batterien & Fenster“, Markdown-Karte mit zugeklappter Erklärung). Der Code liegt direkt in Home Assistant:
  `pyscript/fensterkontakte_pruefen.py`. Änderungen dort brauchen keine Versionsnummer und keinen Neustart.
- Wunsch des Nutzers: Ein offenes Fenster bleibt nach einem Neustart offen und wird nicht zurückgesetzt; der echte Zustand
  wird am Sensor geprüft.
- Die Aqara-Kontakte (`lumi.sensor_magnet.aq2` an ZHA) lassen sich nicht abfragen, schicken aber etwa alle 50 Minuten ein
  Lebenszeichen (Attribut 0xFF01). Feld 100 darin: 1 = offen, 0 = zu. ZHA wertet es nicht aus. Das Skript liest es und
  berichtigt den Kontakt direkt in ZHA, dadurch stimmen auch alle Anzeigen, Automationen und die Fenster-Analyse hier.
- `sensor.fensterkontakte_pruefung`: „alle bestätigt“, „x noch unbestätigt“ oder „nicht aktiv“; Attribute `kontakte` und
  `korrekturen` (die letzten 10). Beides beginnt nach jedem Neustart neu.
- Von Hand auf zu (seit 28.12.2026, Wunsch des Nutzers): Knopf „Das Fenster ist nicht geöffnet“ auf den Karten „… bitte
  schließen“ der Startseite (Zeile `custom:pebs-fenster-zu-zeile` in `www/peBs-hinweis-ausblenden/`). Er ruft
  `pyscript.fenster_ist_zu` auf, das den Kontakt in ZHA auf zu stellt. Lebenszeichen mit „offen“ ändern das nicht mehr, bis
  der Kontakt selbst „zu“ meldet oder eine echte Bewegung kommt; gilt auch nach einem Neustart (Attribut `von_hand_seit`,
  in der Karte „(von Hand)“). Andere Kontakte als die Aqara (Haustür): nur der angezeigte Zustand.
- Überwachung auf Fehlstellung und Fehlfunktion (seit 28.12.2026, Wunsch des Nutzers): Karte `custom:pebs-kontakt-pruefung`
  im selben Bereich, dazu Protokoll aller Öffnungen und Schließungen, orange Zahl und Karte auf der Startseite. Code
  `pyscript/fensterkontakte_auffaellig.py`, Beschreibung in Home Assistant unter `www/peBs-kontakt-pruefung/CLAUDE.md`. Das
  Skript hier liefert dafür das Ereignis `pebs_kontakt` (`melden`). Für Auswertungen der Fenster wichtig: Rund um Neustarts
  steht im Verlauf der ZHA-Kontakte 20 bis 60 Sekunden lang fälschlich „offen“.
- Das Skript nutzt Interna von ZHA. Steht dort nach einem Update „nicht aktiv“, zuerst das Skript prüfen.
- Die Automation „Fenster & Türen: nach Neustart auf geschlossen setzen“ (mit `pyscript/kontakte_nach_neustart.py`) ist
  dadurch ersetzt und bleibt ausgeschaltet: Sie hat offene Fenster nach jedem Neustart fälschlich auf „zu“ gesetzt.
- Öffnungszeit, Schließzeit, Zähler und „Geöffnet seit“ je Fenster gab es schon vorher als Helfer. Nach einer Berichtigung
  zählt „Geöffnet seit“ ab der Berichtigung.

## „Antworten“ unter Claudes Antwort (ab 1.18.0, eigene Rückfragen)

- Wunsch des Nutzers (20.12.2026): direkt unter Claudes Antwort antworten können, ohne woandershin zu springen.
- „Antworten“ steht unter der neuesten beantworteten Rückfrage je Bezug (`_rfAntwortenMoeglich`, neueste nach
  `erstellt`). Das Feld (`_rfAntwortFormHtml(x, platz)`) öffnet sich nur dort, wo getippt wurde – dieselbe Rückfrage
  steht oben in der Liste und beim Bereich bzw. Befund: Schlüssel „Ort|Rückfrage“ in `_rfAntwortAuf` (Ort „oben“ =
  Liste „Rückfragen an Claude“, „b“ = beim Bereich/Befund, „v“ = Verlauf; `_auftraegeHtml(bezug, ort)`), Entwurf
  unter `antwort:<Ort>:<id>`, Meldung direkt unter der Rückfrage. Gesendet über `_rfFragen` (`data-auf`/`data-ort`)
  als neue Rückfrage zum selben Bezug; Claude bekommt die letzten Fragen und Antworten dazu als `frueher`. Hilfe in
  `_hilfeRueckfragen` und `_hilfeAllgemein`; Test in `tests/karte_test.js` („Antworten: …“).

## Claude hakt Befunde ab (ab 1.23.0, eigene Rückfragen)

- Wunsch des Nutzers (20./27.12.2026): Rückfragen und Einträge in anderen Bereichen soll Claude selbst als erledigt
  markieren, nicht er. Hier ohne `eintrag_erledigt` (die Rückfragen laufen nicht über den peBs Assistenten): Claude
  speichert mit `auftrag_speichern` zusätzlich `"erledigt": "gewollt" | "geaendert"` (true = gewollt;
  `rueckfragen.antwort_pruefen`).
- Wann: `rueckfragen.abhaken_befund` – Rückfrage zu einem Befund, der gerade besteht (`befund_finden`, auch
  ausgeblendet) und noch keine Antwort „gewollt“/„geaendert“ hat. `frage_kontext` gibt dann `abhaken` (was, erledigt),
  `async_offene` die Regeln `ERLEDIGT_ANLEITUNG` als `erledigt_anleitung` (Arbeitsanweisung des Assistenten: „Für alle
  Rückfragen“ lässt `erledigt_anleitung` als Ausnahme zu).
- `auftraege.async_antwort_speichern` ist seit 1.23.0 async: erst die Antwort prüfen und speichern, dann `_abhaken` →
  `koordinator.async_beantworten(…, von="claude", auftrag=…)` mit der Notiz „Von Claude abgehakt – deine Antwort: …“
  (eine Notiz davor bleibt vorne); `motor` reicht `von` an `x.antwort` weiter. Ergebnis in `a["erledigt"]` (ok, text,
  befund, antwort, frueher, zeit), an Claude nur ok/text; ohne offenen Befund zählt die Antwort trotzdem.
- „Rückgängig“: Dienst `auftrag` mit `aktion: erledigt_zurueck` (`_erledigt_zurueck`) – nur, solange die Antwort noch
  `von`/`auftrag` trägt; `async_beantworten(…, "zuruecksetzen", frueher=…)` stellt eine Notiz von davor wieder her.
  Beides meldet über `verbund.meldung` wie eine eigene Antwort an die Zentrale.
- Karte: `_rfErledigtHtml` unter der Antwort (Aktion `rf_erledigt_zurueck`), Zeile „Von Claude abgehakt: …“ im geteilten
  Text, Hilfe „Claude hakt mit ab (neu in 1.23)“. Test: `test_claude_hakt_befund_ab`.
- Ab 1.24.0 (Zustände wie „Zu tun“, Abschnitt „Befunde abhaken“): gewollt = „nichts zu tun“, geaendert = „erledigt“;
  `abhaken_befund` lässt nur abgeschlossene aus (`antwort.zu`) – zu prüfen, später, „besteht weiterhin“ und eine Notiz
  nicht. Die gespeicherte Antwort trägt weiter `von`/`auftrag` (für „Rückgängig“), „zuruecksetzen“ mit `frueher` lässt
  die Notiz von davor als offene Antwort stehen.
- Ab 1.24.1: `_abhaken` merkt in `frueher` den ganzen Stand davor (status, spaeter, notiz – über `hinweise.neu_lesen`);
  `_erledigt_zurueck` stellt „zu prüfen“, „zu klären“, „wartet“ bzw. „später“ mit Tag über `async_beantworten` wieder
  her, sonst (davor offen oder „später“ inzwischen vorbei) wie bisher `zuruecksetzen` mit `frueher`. Der Knopf
  „Rückgängig“ steht in `span.knoepfe.klein` (sonst sah er wie ein Systemknopf aus und brach am Handy um). Test:
  `test_rueckgaengig_stellt_den_stand_davor_her`.

## Zeitgeber erst nach dem Start (ab 1.24.2, gemeinsamer Baustein)

- `nach_start.py` ist in allen Integrationen mit diesem Baustein gleich (Änderungen überall mitziehen): `async_call_later`
  und `async_track_time_interval` von dort statt aus `homeassistant.helpers.event` nehmen – `tests/test_nach_start.py`
  prüft das. Die Zeit läuft erst ab dem fertigen Start. Grund: Home Assistant wartet am Ende des Starts auf alle
  angemeldeten Aufgaben, höchstens 5 Minuten; das Einlesen hielt den Start so lange auf. Auch der erste Lauf beim Start
  gehört dahin – kein `hass.async_create_task` in `async_start`.
  Eingebaut in (Stand 27.12.2026): Assistent, Kostenaufstellung, Versicherungen, Strom & Wasser, Gehaltsabrechnungen,
  Kontoauszüge, Krankenkassenleistungen, Diabetes-Live, Hausanalyse, Garantieablaufliste, Google Play, Laborwerte,
  Einkäufe, Update-Überwachung, Grundlast, YouTube-Serien, FRITZ!Box-Infos, BVB-Infos, Geräteverwaltung. Bewusst nicht:
  YourLoops und Medikamente (Alarme und Erinnerungen sollen nach einem Neustart nicht später kommen), Warmwasser und
  Aquarium (Steuerung), Logs-Auswertung (misst den Start selbst); Fahrtenbuch und Dawarich warten schon selbst mit
  `async_at_started`; die übrigen haben beim Start keine solche Aufgabe.

## Umrechnen im Hintergrund (ab 1.25.5)

- Wunsch des Nutzers (30.12.2026): die Hänger beseitigen. Die Messung in peBs Logs-Auswertung (Reiter „Tempo“) zeigte bei
  der stündlichen Analyse 1–8 Sekunden Stillstand in `datenquellen.py`: Gelesen wurde im Hintergrund, umgerechnet aber im
  Hauptablauf. Seitdem laufen `_statistik_umrechnen` und `_verlauf_umrechnen` über `async_add_executor_job`.
- Regel: Was über alle Statistikzeilen oder Zustände geht, nie im Hauptablauf rechnen; in diesen Funktionen nichts aus
  `hass` anfassen (Zeitzone vorher holen). Test: `test_umrechnen_im_hintergrund`.

## Fragen an Claude als orange Zahl (ab 1.25.0, eigene Rückfragen)

- Wunsch des Nutzers (27.12.2026): Alles, was er in Home Assistant in ein Claude-Feld eingibt, bekommt eine orange Zahl
  und zählt in jedem Bereich mit, wo das geht – vom Absenden, bis die Antwort gesehen ist. Regel für alle peBs-Karten;
  die anderen machen das über „Claude fragen“ im Baustein „Weitergeben“ (Daten vom peBs Assistenten), hier zählen die
  eigenen Rückfragen.
- Zählt: Status `geplant`, `faellig`, `laeuft` oder `beantwortet` ohne `gelesen` – `rueckfragen.zaehler` → `claude`
  (= offen + neu), Attribut `claude_offen` am Status-Sensor (`sensor.hausanalyse_status`, nicht im Verlauf). peBs
  Menü-Zahlen (ab 2.5.0, Feld `claude` in KARTEN) zählt es unter „Fragen an Claude“ dieser Karte mit – ändert sich das
  Attribut, dort mitziehen.
- Karte: `_rfZaehlt`, `_befundSichtbar`, `_rfZaehlen(sichtbar, messung)` (in `_zeichnen` vor dem Inhalt, `this._rfZ` =
  {ort, key} mit Kennungen; je Rückfrage genau ein Ort: Befund in seinem angezeigten Bereich, Bereich selbst oder
  „messung“, sonst Kasten „Rückfragen an Claude“ oben mit Schlüssel „allgemein“), `_czIds`, `_cz` (Klasse
  `.pebs-claude-zahl` wie im Baustein „Weitergeben“, `data-cz` = Kennungen), `_czAuffrischen` (in `_alsGelesen`:
  Zahlen ohne Neuzeichnen kleiner). Orte: Kopf des Befunds, Kopf des Bereichs (Summe), „Zurückgestellt“/„Erledigt“,
  „Frage an Claude zu …“ eines Bereichs, Kopf der Messung, Kasten oben. Ersetzt die grünen Marker „neue Antwort“/„N neu“
  und „Rückfrage offen“ (`_rfChip`, `_rfImBereich` und seit 1.25.1 auch die Stile `.rf-chip` sind weg); die Antwort
  selbst bleibt grün umrandet, bis die Seite neu geladen wird. Hilfe: „Wichtig zu wissen“ und „So funktioniert's“ der
  Rückfragen. Test: `tests/karte_test.js` (Hilfsfunktion `cz(ids, n)` im Teil „Rückfragen an Claude“, seit 1.25.1 – bis
  dahin erwartete der Test noch die grünen Marker, deshalb schlug die Prüfung bei GitHub ab 1.25.0 fehl).
- Neue Orte mit „Frage an Claude“ bekommen die Zahl ebenso, Bereiche die Summe ihrer Einträge.

## „Als Aufgabe angelegt“ auf jedem Gerät (Baustein „Weitergeben“, ab 1.14.0)

- Wunsch des Nutzers (8.12.2026): den Hinweis „Als Aufgabe angelegt: …“ auf jedem Gerät sehen, nicht nur auf dem, mit
  dem die Aufgabe angelegt wurde. Der Baustein gibt beim Anlegen `verweis` (= `PebsWeitergeben.schluessel`) und Frist
  bzw. Termin (`frist`, `geplant`, JJJJ-MM-TT) an peBs Familienaufgaben (ab 1.13.0); `verweiseLaden` holt
  `familienaufgaben.verweise` für alle Karten der Seite (höchstens einmal je Minute, sofort nach dem Anlegen) und
  ersetzt nur den Hinweis; `angelegt(k)`: Liste aus Familienaufgaben vor dem Speicher des Geräts, erledigt → „· erledigt“,
  gelöscht → kein Hinweis. Gleich in allen peBs-Karten mit diesem Baustein – beim Übernehmen in neue Karten mitnehmen.
  Beschreibung samt Abgleich für Karten mit älterem Baustein: CLAUDE.md im Repo peBs-ha-familienaufgaben.

## Veröffentlichung: Lizenz, Haftungsausschluss, keine echten Daten

Das Repo ist öffentlich. Seit 6.12.2026 gilt (so für alle peBs-Repos festgelegt):

- Lizenz MIT (Datei `LICENSE`). Die README endet mit dem Abschnitt „Haftungsausschluss“ (privates Hobbyprojekt,
  kostenlos und ohne Gewähr, Nutzung auf eigene Gefahr, darunter eine englische Zeile) – beim Überarbeiten der
  README stehen lassen.
- Tests, Beispiele und Kommentare nur mit erfundenen Namen und Orten (z. B. „Musterstadt“): keine echten Namen,
  Adressen, Koordinaten, Kennzeichen, Vertrags- oder Versichertennummern, Zugangsdaten oder Messwerte.

## Fragezeichen und Zahnrad (ab 1.26.0, gemeinsamer Baustein `PebsLeiste`)

- Regel des Nutzers für alle peBs-Karten (30.12.2026, Muster: peBs FRITZ!Box-Infos 1.14.0): Erklärungen stehen nur hinter
  einem Fragezeichen, Einstellungen nur hinter einem Zahnrad – beide rechts außen in einer schmalen Zeile über der Karte.
  Der Bereich geht direkt darunter auf: Erklärungen grün umrandet, Einstellungen blau (`#1976d2`).
- Bausteine `PebsKlappen` und `PebsLeiste` (unverändert aus peBs Familienaufgaben 1.25.0, Stand wie peBs-ha-youtube
  1.26.5) stehen nach „✕ zum Leeren“. `PebsKlappen.anbinden(shadowRoot)` im Konstruktor – gilt für jedes `<details>`;
  die eigenen Pfeile der Karte (`summary > ha-icon.pfeil`, `.pebs-hilfe-pfeil`) sind ausgeblendet bzw. entfernt.
- `_zeichnen()` ruft nach `shadowRoot.innerHTML = …` `_plZeichnen()`: `hilfe` = [„Zu dieser Karte“, `_hilfeBefunde()`],
  [„Allgemein“, `_hilfeAllgemein()`]. Eigene Einstellungen hat die Karte nicht (Geräte & Dienste): kein `einst`;
  `pebsEinstellungenPlatz()` = `PebsLeiste.platz(this)` für die Schalter von „peBs Menü-Zahlen“, `pebsVersion`.
- Die Karte steht im Dashboard dreimal im selben Tab (`messung: false`, `nur_messung`, `nur_messtemperatur`): Die Zeile
  bekommt nur die Hauptkarte. `nur_messung` und `nur_messtemperatur` haben keine Zeile und geben für Menü-Zahlen `null`.
- Kleines Fragezeichen am Kasten (`_hilfeK`, wie in den anderen Karten seit 31.12.2026): „Rückfragen an Claude“
  (`rueckfragen`) und „Heizkörper-Messung“ (`messung`) – Knopf in der Überschrift (`summary`), Text am Anfang des Inhalts.
  Abweichung vom gemeinsamen `_hilfeK` nur hier: Steht der Knopf in der Überschrift eines zugeklappten Kastens, klappt der
  Tipp den Kasten mit auf. Der ältere Knopf `mt_hilfe` der Messtemperatur blieb.
- Geprüft am 31.12.2026: Tests (`pytest`, `tests/karte_test.js`) und im Test-Browser (echtes Chrome, erfundene Daten,
  fast leere Karte): Zeile nur an der Hauptkarte, beide Abschnitte, kleine Fragezeichen öffnen und bleiben nach dem
  Neuzeichnen offen, Handy-Breite ohne Querrollen. Nicht geprüft: Karte mit Befunden und Bereichen im Bild (Abstand des
  Doppelpfeils in den Befund-Zeilen), `nur_messtemperatur`, echtes Home Assistant.

## Entscheiden im peBs Assistenten (ab 1.27.0)

- Wunsch des Nutzers (31.12.2026/1.1.2027): Fragen und Entscheidungen stehen nur noch im Persönlichen Assistenten
  (peBs Assistent ab 1.114.0, „Zu entscheiden“). Aus dieser Integration: die Befunde, die als „zu prüfen“ zählen
  (Stufe warnung/alarm, auch `antwort.stufe_vorher`), und Claudes Vorschläge unter seinen Antworten („Übernehmen“).
  Es bleiben in der Karte (vom Nutzer so entschieden): Gerätedaten/Typenschild; dazu Rückfragen stellen, die Messung
  und Befunde der Stufen info/hinweis (die zählen nicht als „zu prüfen“).
- Regel „jedes Thema nur einmal“ (Nutzer, 1.1.2027): Ein Vorschlag (Art befund/ausblenden) zu einem Befund, der in der
  Gruppe `befunde` offen steht, ist dort die Aktion `vorschlag:<Rückfrage>:<Nr>`; ist der Befund schon beantwortet,
  entfällt er; alle anderen stehen in der Gruppe `vorschlaege` (Aktionen `uebernehmen`, `nicht`). Dieselbe Regel für
  die Karte: `assistent.vorschlag_ziele` → Feld `berater` in der Antwort des Dienstes `rueckfragen`.
- „Nicht übernehmen“: `auftrag` mit aktion `vorschlag_ablehnen` (nur aus dem Assistenten) setzt `abgelehnt` am
  Vorschlag; die Karte zeigt dann „nicht übernommen …“.
- Logik: `assistent.py` (ohne Home Assistant, Test `tests/test_assistent.py`); Dienste `assistent_offen` /
  `assistent_entscheiden`; gespeichert wird über `async_beantworten` bzw. `rueckfragen.async_auftrag` wie aus der Karte.
- Karte: `_imBerater()`, `_zumBerater`, `_beraterKnopf`; `_befundHtml` lässt mit Assistent bei zählenden Befunden Kreis,
  „Stand“ und Notiz weg. `tests/karte_test.js` läuft ohne Assistent (alte Bedienung). In der Karte erklärt unter
  „Wichtig zu wissen“ und „So funktioniert's“.
- 1.27.1: Im Assistenten steht der Name des Bereichs („Wärmepumpe“) statt des Schlüssels – das Feld heißt im Ergebnis `name`.

## Gute und schlechte Nachrichten, Datum, Aufbewahrung (ab 1.28.0)

- Wünsche des Nutzers (1.1.2027): positive Meldungen grün, negative rot kennzeichnen; in jeder Zeile vor dem Titel das
  Datum, wann die Meldung entstand; in der Hilfe steht, wie lange eine Meldung gespeichert bleibt (**für alle
  peBs-Karten: bei Meldungen immer dazuschreiben, wie lange sie gespeichert bleiben** – hinter dem Fragezeichen).
- Wertung: `basis.wertung_von(id, stufe, vorgabe)` → gut | schlecht | neutral. hinweis/warnung/alarm = schlecht, ok =
  gut, info = neutral außer `WERTUNG_INFO_GUT`/`WERTUNG_INFO_SCHLECHT` (Kennung ohne Bereich) oder `wertung=` am
  `B.neu(…)` (Arbeitszahl, Heizkosten-Vergleich, Haushaltsstrom – Ausgang steht erst beim Rechnen fest). Neue Infos
  dort einsortieren. Feld `wertung` am Befund und im Verlauf (`INHALT`, nicht in `VERGLEICH`).
- Karte: `symbolHtml` (Punkt `.w-punkt` unten rechts am Symbol, grün/rot; neutral ohne Punkt; die Symbolfarbe bleibt die
  Stufe), Betrag `.euro.w-gut`/`.w-schlecht`; ältere Verlaufseinträge ohne Feld: nach der Stufe (`wertungVon`).
- Datum: `verlauf.zeiten` (seit = erstmals festgestellt, über die täglichen „neu“-Abschlüsse hinweg; stand = jetziger
  Text) → `koordinator._verlauf_fortschreiben` hängt `seit`/`stand` an jeden Befund (Ergebnis, Bereiche,
  `_alle_befunde`). Karte: `datumKurz` vor dem Titel (`.seit`), `seitText` aufgeklappt und im geteilten Text.
- Aufbewahrung (in „So funktioniert's“ erklärt – ändern sich die Werte, dort mitziehen): Verlauf
  `AUFBEWAHREN_TAGE` 400 / `HOECHSTENS` 2500, „erledigt“ `GEAENDERT_STUNDEN` 12, Rückfragen 400 Tage / 300 / 20 je
  Bezug, Messwerte 8/36/400 Tage, Wissen 300, eigene Antworten 40.
- Aufgeklappter Befund: Rahmen (`details.befund[open]`), Abschnitte `.abschnitt` mit `.ab-titel` – „Deine
  Entscheidung“ (Stand + Notiz gehören zusammen) und „Frage an Claude“ (Wunsch des Nutzers: klar abgegrenzt).

## „Stimmt nicht“, Wissen und eigene Antworten (ab 1.28.0)

- Wunsch des Nutzers (1.1.2027): Er will sagen können, dass eine Meldung falsch war, und eingeben, was wirklich war; die
  Integration soll daraus für später lernen. Die Auswahl „Stand“ will er von Hand erweitern; neue Antworten soll die
  Integration möglichst selbst verstehen und sonst im Persönlichen Assistenten nachfragen.
- Zustand `falsch` („stimmt nicht“, Alias `stimmt_nicht`; Abschluss ohne Tun; Verbund: ignoriert). Gilt, solange der
  Befund besteht – ist er weg, fällt die Antwort weg (`motor._antworten_anwenden`).
- Wissen: `zustand["wissen"]` = Liste {befund, zeit, titel, text, notiz, eigen} (höchstens 300).
  `koordinator.async_beantworten` merkt beim Wechsel auf `falsch` (`hinweise.wissen_merken`), nimmt beim Wechsel weg
  davon den letzten Eintrag zurück (`wissen_zurueck`), eine neue Notiz ersetzt ihn. `motor._wissen_anwenden`: Befund mit
  gleicher Kennung bekommt `wissen` {anzahl, zuletzt, notiz}; ab 2 Meldungen wird hinweis → info/neutral
  (`zurueckgestuft`), Warnung und Störung nie. Karte: `wissenHtml` (blauer Kasten im Befund). Claude: `frueher_falsch`
  am Befund der Rückfrage und `wissen` (letzte 15) in `offene_auftraege`.
- Eigene Antworten: `zustand["eigene_antworten"]` {Schlüssel: {text, bedeutung, zeit, gedeutet}} (höchstens 40).
  Dienst `befund_beantworten` mit `antwort: eigen`, `eigen: <Text>`; `hinweise.deuten` (Muster `DEUTUNG`, Reihenfolge
  zählt) → Bedeutung aus `BEDEUTUNGEN`, sonst „“ = Befund auf „zu klären“. Die Antwort am Befund trägt `eigen`.
  Bedeutung setzen: `koordinator.async_antwort_bedeutung` (Dienst `befund_beantworten` mit `antwort: eigen`, `eigen`,
  `bedeutung`; aus dem Assistenten Gruppe `antworten`, Aktion = Bedeutung) – stellt alle so beantworteten Befunde um.
- Karte: `statusWahl(st, spaeter, eigene, eigen)` mit Gruppe „eigene Antworten“ (Wert `eigen:<Text>`; neu anlegen seit
  1.31.0 über das Suchfeld, siehe „„Stand“ als Feld mit Liste“), Liste vom Status-Sensor (Attribut `eigene_antworten`, nicht im Verlauf) bzw. aus der Dienst-Antwort.
- Assistent: `FORM_ZUSTAND` mit `falsch`, Auswahl zusätzlich `eigen:<Text>`, Feld `eigene_antwort` (freier Text geht
  vor), Gruppe `GRUPPE_ANTWORTEN` („Hausanalyse: neue Antworten“, `antwort_eintraege`). Der Assistent zeigt Gruppen und
  Felder allgemein – dort war nichts zu ändern.
- Tests: `test_eigene_antworten_deuten`, `test_stimmt_nicht_wird_wissen`, `tests/test_ha.py` (Ablauf), Karte.
- Erledigt am 1.1.2027: „Stand“ sieht in allen Karten mit Zustand gleich aus (Baustein `PebsAuswahl`); „stimmt nicht“, eigene
  Antworten und das Lernen daraus (`lernen.py`) gibt es auch in den anderen acht.

## Fensterkontakte plausibel lesen (ab 1.28.0)

- Anlass (1.1.2027): „Küche ist seit 8 h offen“ – das Fenster war zu. Befund: „seit“ kam aus `last_changed`, das bei
  jedem Neustart von Home Assistant neu beginnt (alle Kontakte zeigten die Uhrzeit des Neustarts); der Kontakt hatte
  beim letzten Schalten binnen 3 Sekunden fünfmal gewechselt und blieb auf „offen“ hängen.
- `fenster.seit_laut_verlauf(D, f)` → (seit, mindestens, wechsel): Beginn des jetzigen Zustands aus dem Verlauf
  (36 Tage), „nicht verfügbar“ mitten in „offen“ zählt als offen; `mindestens`, wenn der Verlauf nicht weiter reicht.
- Flattern: ≥ `FLATTERN_WECHSEL` kurze Abschnitte in den `FLATTERN_S` Sekunden vor dem Beginn → statt `offen_<f>` der
  Befund `unsicher_<f>` („… meldet ‚offen‘ – vermutlich ist es zu“, hinweis, keine Lüftungskosten).
- Nicht gebaut: Abgleich mit der Raumtemperatur (keine verlässliche Zuordnung Fenster → Raumfühler); die Summen
  „gestern offen“ zählen einen hängenden Kontakt weiter mit.
- Regel daraus für neue Befunde: Zeitangaben nie aus `D.seit` (zuletzt geändert) nehmen, wenn es einen Verlauf gibt.


## Stufe vor jeder Zeile (ab 1.29.0)

- Wunsch des Nutzers (1.1.2027): vor jeder Befund-Zeile steht, was es ist. Karte: `stufe-marke` für jeden Befund
  (`STUFE_TEXT[s.stufe_vorher || f.stufe]`: Info, Verbesserung, Warnung, Störung) direkt nach dem Symbol, vor Datum
  und Titel – vorher nur bei Warnung/Störung hinter dem Titel. Assistent: `assistent.STUFE_NAME` mit denselben
  Wörtern, als „<Stufe>: “ vor dem Titel des Eintrags (nicht mehr in der Unterzeile).
- Entschieden am 1.1.2027: „Verbesserung“ steht auch im Assistenten, „Info“ bleibt in der Karte (ab 1.32.0, siehe unten).

## Jede Notiz wird gemerkt, „i“ für neutral (ab 1.30.0)

- Wunsch des Nutzers (1.1.2027): Das Notizfeld soll nicht nur bei „stimmt nicht“ gemerkt werden, sondern immer – „sodass
  man aus den Antworten lernt“. Und: „nur zur Kenntnis“ nicht ohne Punkt, sondern mit einem schrägen „i“.
- `hinweise.merkbar(antwort)`: Stand `falsch` oder eine Notiz. `koordinator.async_beantworten` hält dann einen Eintrag
  in `zustand["wissen"]` mit `status` fest (Einträge von 1.28/1.29 ohne `status` gelten als `falsch`). Der Eintrag
  gehört zur gültigen Antwort (gleiche `zeit`): Ändert sich Stand oder Notiz, wird er ersetzt (`wissen_zurueck` mit
  `zeit`); fällt eine Antwort weg, weil der Befund weg ist, bleibt er – so sammeln sich frühere Antworten.
- `hinweise.wissen_zu(wissen, befund, ohne_zeit)`: `anzahl`/`zuletzt`/`notiz` nur aus `falsch` (nur das stuft zurück),
  dazu `antworten` = die letzten drei anderen mit Notiz, ohne die gerade gültige. Karte: `wissenHtml` („Früher dazu
  geantwortet: …“). Claude: `wissen` in `offene_auftraege` mit `status` je Eintrag.
- Grenze, so auch in der Hilfe gesagt: Die Integration versteht den Text nicht – sie zeigt ihn wieder und gibt ihn an
  Claude weiter. Schlüsse aus dem Text zieht nur Claude bei einer Rückfrage.
- Karte: `symbolHtml` zeichnet für neutral `.w-punkt.w-i` (blaues, kursives „i“) – jede Zeile hat eine Kennzeichnung.

## „Stand“ als Feld mit Liste (ab 1.31.0, Vorlage für alle peBs-Karten)

- Wunsch des Nutzers (1.1.2027): Auswahlfelder, die er selbst erweitern kann, sollen aussehen wie „Gerätekategorie“ in
  peBs Geräteverwaltung (`_katHtml`): helles Feld mit Wert und Pfeil, darunter klappt ein Kasten mit „Suchen oder neu …“
  und der Liste auf. Die Hausanalyse ist die erste Karte damit; **die übrigen Karten erst umbauen, wenn er diese
  freigegeben hat – dann alle in einem Rutsch** (er will nicht je Karte einzeln „weiter“ sagen).
- Karte: `statusGruppen`, `statusText` (Text auf dem Knopf), `statusWahl(st, spaeter, eigene, eigen, text)` liefert die
  Zeilen (`button.zu-treffer[data-wert]`, Gruppen `.zu-gruppe`, der jetzige Stand `.an`); passt `text` zu keiner Zeile
  genau, unten „… als eigene Antwort anlegen“ (`data-wert="__eigen"`, `data-text`). `_hWahlKnopf` (`button.kat-knopf.st-knopf`,
  Aktion `h-wahl-auf`), `_hWahlHtml` (`.suche-box`), Zustand `_hWahlAuf` {id, text, st, spaeter, eigen}, `_hWahlAnbinden`
  (Liste filtert ohne Neuzeichnen, Klick per Delegation, Enter nimmt den einzigen Treffer), `_hStatusWahl(wert, text)`.
  Das Formular „eigene Antwort eintippen“ (`_hEigenHtml`, `h-eigen-ok`) gibt es nicht mehr – neu anlegen geht über das Suchfeld.
- Klassen und Maße wie in der Geräteverwaltung (`kat-knopf`, `suche-box`, `such`, `zu-liste`, `zu-treffer`). Abweichungen
  hier: Gruppenüberschriften, Liste bis 70 % der Bildhöhe (dort 300 px), das Suchfeld bekommt beim Aufklappen keinen
  Fokus (am Handy ginge sonst die Tastatur über der Liste auf).
- Dazu behoben: In Handybreite schob ein langer Titel den Betrag aus dem Bild (Querrollen) – die Befund-Zeile bricht
  jetzt um (`flex-wrap`), der Betrag steht rechts (`margin-left: auto`).
- Hilfe: „Wichtig zu wissen“ („„Stand“ als Feld mit Liste (neu in 1.31)“). Test: `tests/karte_test.js`.

## „Verbesserung“ im peBs Assistenten (ab 1.32.0)

- Entscheidung des Nutzers (1.1.2027, nach zwei Beispielen und der Stufe vor jeder Zeile): Befunde der Stufe
  „Verbesserung“ (`hinweis`) stehen auch im Assistenten, „Info“ bleibt in der Karte. `assistent.ZAEHLT` =
  hinweis, warnung, alarm; Reihenfolge `RANG` (Störung, Warnung, Verbesserung). Die Menü-Zahl bei „Haus“ zählt
  unverändert nur warnung/alarm – `ZAEHLT` im Assistenten ist davon unabhängig.
- Karte: `imBerater` in `_befundHtml` gilt für dieselben drei Stufen (auch `stufe_vorher`).

## Bedeutung eigener Antworten gilt überall (ab 1.33.0)

- Wunsch des Nutzers (1.1.2027): Lernen und Nachfragen in allen peBs-Integrationen mit „Stand“/„Zustand“. Die anderen acht
  haben dafür `lernen.py`; die Hausanalyse behält ihr eigenes Wissen (`analyse/hinweise.py`).
- Ereignis `pebs_antwort_bedeutung` {text, bedeutung, von}: `async_antwort_bedeutung` sendet es, `_bedeutung_von_anderen`
  übernimmt die der anderen (ohne wieder zu senden) – dieselbe Frage kommt nur einmal. Test in `tests/test_ha.py`.

## Raumtemperatur als zweiter Beweis für Fenster (ab 1.34.0)

- Wunsch des Nutzers (1.1.2027): Ob ein Fenster wirklich offen ist, soll sich aus anderen Hinweisen erschließen lassen.
- `fenster.fuehler_zuordnung`: Kontakt → Fühler (von Hand aus `options["fenster_fuehler"]`, leer = keiner; sonst Raumfühler
  im selben Raum, sonst Fühler im Thermostat). Einstellbar im Options-Schritt `fensterfuehler` (je Kontakt ein Feld, der Name
  des Kontakts ist der Feldname); gespeichert wird nur, was von der Automatik abweicht.
- `fenster.temperatur_urteil`: „zu“ = nach ≥ 1 K Abfall wieder ≥ 1 K wärmer, „offen“ = ≥ 1 K kälter, „unklar“, „“ = keine
  Aussage (draußen < 6 K kälter, keine Werte). Grundlage: 5-Minuten-Werte (8 Tage), dazu der jetzige Wert.
- An echten Öffnungen aus zehn Tagen geprüft (18 mit mindestens 40 Minuten, 5 Fenster): „zu“ kam genau einmal, beim hängenden
  Kontakt. Umgekehrt taugt „kaum kälter“ nicht als Beweis für „zu“: Auch wirklich offene (gekippte) Fenster änderten den Fühler
  teils stundenlang um weniger als 1 K – deshalb bleibt das „unklar“. Nicht verschärfen, ohne neu zu prüfen.
- Lehre aus dem Anlass: Die Flatter-Regel aus 1.28.0 sagte „vermutlich zu“, obwohl der Raum danach um mehrere Grad auskühlte –
  das Fenster war stundenlang wirklich offen und erst später zu. Deshalb geht „wirklich offen“ jetzt vor dem Flattern.
- Der Kontakt wird nie umgestellt (das macht nur der Nutzer auf der Startseite). `_fenster_offen` in `raeume.py` bleibt, wie es
  ist: Der Regler pausiert ja wirklich, solange der Kontakt „offen“ meldet.
- Karte: `_fensterFuehlerHtml` (`extra.fenster_fuehler`), zugeklappt im Bereich. Test: `tests/test_fenster_temperatur.py`.
- Übergangslösung für die Küche (1.1.2027, nur in Home Assistant, nicht in diesem Repo): Der Heizungsregler ThermoSmart hört dort
  auf `binary_sensor.kuche_fenster_furs_heizen` statt auf den Kontakt. Die Automation „Küche: hängenden Fensterkontakt an der
  Temperatur erkennen“ nutzt dieselbe Regel wie `temperatur_urteil` (erst ≥ 1 K kälter, dann ≥ 1 K wärmer) und lässt dann wieder
  heizen. Anleitung samt Rückbau und eigenem Raumfühler: Dashboard „Haus“, Tab „Heizung“, Abschnitt „Küche“. Bekommt die Küche
  einen eigenen Fühler, an drei Stellen ändern: ThermoSmart, Automation und hier im Options-Schritt `fensterfuehler`.

## Jede Frage bringt ihre Messwerte mit (ab 1.35.0)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Integrationen: Was er entscheiden soll, muss er dort ansehen können, wo er
  entscheidet – Dokumente, Buchungen, Messwerte, Quellen. Kein „ansehen in der Karte“, kein bloßer Dateiname; und erst
  selbst nachsehen, dann fragen. Neue Fragen ohne Belege nicht ausliefern (Prüfung: `pebs_assistent.fragen_pruefen`).
- `koordinator._messwerte(b)` → `tabelle` (Stand jetzt) und `verlauf` (`entitaeten`, `stunden`; Diagramm ab peBs Assistent
  1.119.0). Welche Entitäten: `assistent.entitaeten` – in der Kennung bzw. mit Name oder Raum genannt, sonst
  `FELDER_BEFUND`/`FELDER_BEREICH` (Felder aus `const.py`). Neue Befunde dort eintragen. Test: `test_messwerte_in_der_frage`.

- Ab 1.35.1: „Was bedeutet deine Antwort …?“ zeigt unter `details` die Befunde, bei denen so geantwortet wurde, aus `wissen`
  (auch wenn es den Befund nicht mehr gibt). Test: `test_unklare_antwort_zeigt_den_befund`.
- Ab 1.35.2: `assistent.antworten_mit_wissen` nimmt dazu die gültigen Antworten (`zustand["antworten"]`) – `wissen` enthält nur
  Antworten mit Notiz oder „stimmt nicht“ (`hinweise.merkbar`). Ist gerade kein Befund so beantwortet, entfällt die Frage.

## Groß ansehen und drucken (ab 1.37.0, gemeinsame Ansicht im peBs Assistenten)

- Wunsch des Nutzers vom 2.1.2027: „Drucken“ und Zoomen mit zwei Fingern überall, wo ein Dokument, ein Foto „oder sonst
  irgendwas“ angezeigt oder geöffnet wird. Die Ansicht liegt einmal im peBs Assistenten (ab 1.122.0,
  `frontend/pebs-ansehen.js`; Abschnitt „Gemeinsame Ansicht“ in dessen CLAUDE.md, Angaben in dessen README).
- Hier nur das Merkmal `data-pebs-ansehen` (Helfer `pebsAnsehen`, `pebsAnsehenDa`, `pebsPaperless` – gleich in allen
  peBs-Karten): Den Tipp fängt der Assistent am `document` ab, die Karte sieht ihn nicht. Ohne Assistenten bleibt alles wie
  vorher. Stellen: Foto vom Typenschild (`_geraeteHtml`).
- Neue Stellen, die eine Datei zeigen oder öffnen, ebenso bauen – nicht mit `window.open` auf eine Datei. Ausdrückliche
  Knöpfe „In Paperless“ und „Öffnen“ bleiben.


## Aufklappen statt Springen, Doppelpfeil an jeder Zeile (ab 1.38.0)

- Regeln des Nutzers (2.1.2027) für alle peBs-Karten: (1) „So wenig wie möglich rumspringen“ – was er antippt, öffnet sich
  genau dort als aufklappender Bereich; springen darf nur der Weg in den Persönlichen Berater. (2) Jede aufklappbare Zeile
  hat rechts einen Doppelpfeil (kein einfacher Pfeil links – der sieht aus wie ein Haken), reagiert auf ganzer Breite und
  hat unten eine Zeile „Zuklappen“, ebenfalls auf ganzer Breite.
- Baustein `PebsKlappen` (Stand 02.01.2027, gleich in allen Karten) kann das auch für Bereiche mit eigenem Verfahren:
  `${PebsKlappen.kopf(offen)}` in die Zeile oben (`kopf(offen, true)` mit dem Wort „aufklappen“, `kopf(offen, false, true)`,
  wenn der Inhalt in derselben Zeile steckt), `${PebsKlappen.fuss('data-aktion="…"')}` ans Ende mit denselben data-Angaben,
  `${PebsKlappen.kopfKlein(offen)}` an kleine Knöpfe. Keine eigenen `mdi:chevron-up/down` mehr in solche Zeilen.

## Volle Breite

Regel des Nutzers (30.12.2026) für alle peBs-Karten: Die Karte nutzt immer die ganze Breite, passend zum Gerät. Keine feste
Höchstbreite (`max-width` in Pixeln) und kein `margin: 0 auto` am äußeren Rahmen (`:host`, `ha-card`, äußerster Behälter); begrenzt
werden dürfen nur Teile im Inneren. Steht eine Karte allein auf einer Ansicht, gehört sie in eine Ansicht vom Typ `panel`.
In der Karte hinter dem Fragezeichen erklärt („Volle Breite“).

## Rückweg aus dem peBs Assistenten (Erklärung ab 1.38.2)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Karten: Ein Sprung in den Berater endet genau beim Eintrag, „Zurück zu …“ und die
  Zurück-Geste führen wieder an dieselbe Stelle hier – ist der Eintrag dort erledigt, zum nächsten.
- Das macht allein `pebs-rueckweg.js` im Repo peBs-ha-assistent (ab 1.126.0, Abschnitt „Sprung direkt zum Eintrag“ in dessen
  CLAUDE.md); hier ist dafür kein Code nötig. Voraussetzung: Der Knopf trägt die Kennung in einem `data-`Merkmal, und dieselbe geht
  als `eintrag` an `oeffnen`. Neue Felder für Reiter oder Filter dort in `FELDER` aufnehmen oder in `pebsZustand()` nennen.
- Erklärt hinter dem Fragezeichen („Sprung in den Berater – und genau dorthin zurück“); `werkzeuge/karten_pruefen.py` prüft das.
