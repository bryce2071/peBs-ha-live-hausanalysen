# peBs Hausanalyse Live

Analysiert jede Stunde das ganze Haus – **Wärmepumpe, Heizkörper und Räume, PV, Akku, Wallbox, E-Auto, Haushaltsgeräte,
Kühlschrank, Licht und Fenster** – vergleicht mit den eigenen Vortagen (wetterbereinigt) und mit ähnlichen Haushalten
und zeigt live, ob alles in Ordnung ist, was sich verbessern lässt und **warum** etwas anders ist als sonst.
Dazu kommt eine **geführte Heizkörper-Messung mit Anlegefühlern** (z. B. SONOFF SNZB-02LD): wie viel Wärme an jedem
Heizkörper ankommt und ob ein Raum vom Flur-Heizkörper abhängt – mit Ergebnis und was zu tun ist.

Zu jedem Befund, jedem Bereich und allgemein lassen sich **Rückfragen an Claude** stellen – beantwortet von der
Claude-Aufgabe des [peBs Assistenten](https://github.com/bryce2071/peBs-ha-assistent), mit Vorschlägen, die man mit einem
Tipp übernimmt.

*English: Hourly whole-house analysis for Home Assistant (heat pump, radiators and rooms, PV, battery, wallbox, EV,
appliances, fridge, lights, windows) with weather-normalised comparisons against your own history and against typical
households, findings with reasons and tips, a guided radiator measurement using your smart thermostats and questions to
Claude about any finding or area. German UI.*

> **Start von Home Assistant (ab 1.24.2):** Neu geholt wird erst, wenn Home Assistant fertig gestartet ist – so hält das
> Einlesen den Start nicht auf. Ein paar Minuten danach ist alles aktuell.

## Was sie prüft (Auswahl)

| Bereich | Beispiele |
| --- | --- |
| Wärmepumpe | Arbeitszahl gestern/7 Tage/Saison, schlechter als bei ähnlichem Wetter (mit Grund), Heizwärme je Gradtag und hochgerechnet je m², Takten, Abtauen, Sperrzeit, Vorlauf über Soll, Spreizung, Heizkurve aus den Daten, Warmwasser-Anteil, **Plausibilität**: Strom laut Steuerung gegen echten Zähler und gegen die Energiebilanz des Hauses, **Abgleich mit dem Netzzähler**, Wärmemengen gegen die physikalische Grenze, COP jetzt, **Effizienz je Kelvin Vorlauf** aus Durchfluss × Spreizung (mit Glykol), Zählersprünge, Störung |
| Räume & Heizkörper | Ist/Soll je Raum, Wohlfühlbereich (24 h), zu kalt/zu warm **mit Begründung** (Fenster offen, Soll gerade erhöht, Wärmepumpe macht Warmwasser, Heizkörper bleibt kalt, Ziel unrealistisch, Sonne, Regler-Boost, FRITZ!-Komfort „AN“), Batterie, offline, Räume ohne Fühler, Vorschlag zur Heizkurve |
| Heizkörper-Messung | Anlegefühler an Vor- und Rücklauf, Zuordnen durch Anwärmen in der Hand, Flur-Test (Flur wie immer → zu → wieder auf, je ≥ 12 h), Rundgang über alle übrigen Heizkörper, Ankommen der Vorlauftemperatur und Spreizung je Heizkörper, Urteil mit Empfehlung, alles wird zurückgestellt |
| Strom & Verbrauch | Verbrauch heute/gestern gegen üblich, **Treiber des Mehrverbrauchs** (Wärmepumpe wegen Kälte, Auto geladen, Geräte …), Haushaltsstrom gegen Stromspiegel (aus Tagen ohne Autoladen), Grundlast nachts und ob sie steigt (mit [peBs Grundlast](https://github.com/bryce2071/peBs-ha-grundlastberechnung) deren gegen den offiziellen Zähler geprüfter Wert samt einzeln gemessener Geräte – misst die Quelle falsch, ein Hinweis statt einer Zahl), Bilanz-Prüfung, **Netzzähler gegen Wallbox** (sieht der Hauszähler die ganze Ladeleistung?) |
| PV & Akku | Ist gegen Prognose, Wechselrichter untereinander, Fehlermeldungen, Eigenverbrauch, Autarkie, Akku-Zyklen, Akku-Wirkungsgrad, Akku nachts leer, Tipp an Sonnentagen (nur, wenn an ähnlich sonnigen Tagen zuletzt wirklich Strom übrig war) |
| Wallbox & E-Auto | geladene Energie, Verbrauch je 100 km (winterbereinigt), Netzstrom fürs Auto obwohl PV übrig war, Ladegrenze 100 %, Akku-Gesundheit |
| Haushaltsgeräte | Läufe von Waschmaschine, Trockner, Spülmaschine je Woche und kWh je Lauf gegen ähnliche Haushalte – oder, mit **Gerätedaten**, gegen den Verbrauch laut Energielabel des eigenen Geräts, Läufe ohne Sonnenstrom (nur, wenn der Überschuss sie gedeckt hätte), **Kühlschrank** (gegen effiziente Geräte bzw. das eigene Etikett, plötzlich mehr, Dauerlauf), weitere Geräte mit plötzlichem Mehrverbrauch |
| Licht | Lampen, die sehr lange oder nachts brennen, mehr Licht als sonst, Licht bei Abwesenheit oder kräftiger Sonne – jeweils mit Kosten aus der Leistung jeder Lampe (gemessen z. B. per Powercalc, eingetragen oder geschätzt) |
| Fenster | lange offen bei Kälte, gestern lange gekippt, Kontakte nicht erreichbar, hängende Kontakte (Raumtemperatur steigt trotz „offen“ wieder) |
| Messwerte | nicht verfügbare Sensoren, unbekannte Anwesenheit, Zähler mit Sprüngen |

Jeder Befund hat **Stufe** (Info, Verbesserung, Warnung, Störung), **Was ist**, **Kosten** (was es kostet oder sparen
würde, in € bzw. ct – bei Befunden ohne Geldwert steht „keine direkten“), **Warum**, **Tipp** und – bei Vergleichen –
die **Quelle** des Vergleichswerts. Gerechnet wird mit dem eingestellten Strompreis; wo Sonnenstrom im Spiel ist, mit
der entgangenen Einspeisevergütung.

**Zählen:** Die Zusammenfassung oben nennt die Zahl der Störungen, Warnungen und Verbesserungen. In der Karte trägt jeder
Bereich (und die Heizkörper-Messung) je Stufe ein eigenes Schildchen mit Zahl – zusammen ergeben sie die Zahlen oben;
Warnungen und Störungen sind auch am Befund beschriftet. Infos zählen nicht mit. Die Zahlen je Bereich stehen am
Status-Sensor unter `bereiche[].stufen`.

**Abhaken wie „Zu tun“ (ab 1.24.0):** Jeder Befund hat vorn einen Kreis zum Abhaken und im aufgeklappten Befund die
Auswahl „Stand“ mit denselben Antworten wie „Zu tun“ im peBs Assistenten: offen, zu prüfen, zu klären, wartet auf
Antwort, später … (bis zu einem Tag), erledigt, nichts zu tun, nein – mache ich nicht, ignoriert – dazu ein Grund oder
eine Notiz als Text und nach jeder Änderung „Rückgängig“. Abgeschlossene und zurückgestellte Befunde zählen nicht mehr als
Problem und stehen zugeklappt am Ende ihres Bereichs unter „Erledigt“ bzw. „Zurückgestellt“; ein zurückgestellter kommt am
Tag mit „wieder da“ zurück. „Erledigt“ gilt 12 Stunden – besteht der Befund danach noch, steht er wieder offen mit
„besteht weiterhin“. Frühere Antworten gelten weiter („So gewollt“ = nichts zu tun, „Geändert“ = erledigt, „7 Tage
ausblenden“ = später). Wer Komfort „AN“ oder ein hohes Ziel mit „nichts zu tun“ oder „nein – mache ich nicht“ abhakt
(Ventile offen, Regelung über die Heizkurve), bekommt dazu passende Empfehlungen.

**Verlauf:** Alle Befunde werden mit allen Texten, Kosten und Antworten gespeichert (seit wann, bis wann) – auch die, die
gerade nicht mehr angezeigt werden. In der Karte im Bereich „Verlauf“, nach Tagen sortiert.

**Gerätedaten und Typenschilder:** In der Karte unter *Haushaltsgeräte → Gerätedaten und Typenschilder* lassen sich je
Gerät Hersteller und Modell, Art, Verbrauch laut Energielabel, Effizienzklasse, Baujahr und eine Notiz eintragen und das
Typenschild fotografieren (oder ein vorhandenes Foto wählen). Mit dem Etikett-Wert vergleicht die Analyse das eigene
Gerät mit sich selbst: Braucht der Kühlschrank deutlich mehr als laut Etikett, deutet das auf ein Problem (Dichtung,
Eis, Einstellung, Defekt); braucht er so viel wie angegeben, ist er schlicht ein Stromfresser – beides mit Kosten. Die
Fotos liegen in `config/pebs_hausanalyse/` und sind als `image.hausanalyse_typenschild_<gerät>` abrufbar (z. B. für einen
Assistenten, der Modell und Verbrauch abliest); eintragen geht auch per Dienst `pebs_hausanalyse.geraet_angaben`.

**Geräte für immer ausblenden:** Weitere Geräte (die Messsteckdosen aus den Energie-Einstellungen), die keine echten
Geräte sind – z. B. eine Steckdose ohne Namen oder ein Zwischenzähler –, lassen sich dauerhaft ausblenden: in der Karte mit
dem kleinen Auge oben rechts in ihrer Kachel oder mit **Ausblenden** unter *Gerätedaten und Typenschilder*. Sie werden dann
nicht mehr geholt, ausgewertet und angezeigt (keine Kachel, keine Befunde, kein Bild vom Typenschild, nicht in der Bilanz
der Wärmepumpe) – auch nicht, wenn die Erkennung sie wieder vorschlägt. Die Optionen bleiben unverändert; Gerätedaten und
Foto bleiben gespeichert. Unter *Gerätedaten und Typenschilder → Ausgeblendete Geräte* holt **Wieder einblenden** ein
Gerät zurück. Kühlschrank, Waschmaschine, Trockner und Geschirrspüler werden in den Optionen eingestellt (Feld leeren =
kein solches Gerät). Per Dienst: `pebs_hausanalyse.geraet_ausblenden` mit `geraet` (und `einblenden: true` zum Zurückholen).

**Rückfragen an Claude:** In der Karte lässt sich zu jedem Befund (auch zu nicht mehr angezeigten im Verlauf), am Ende
jedes Bereichs, zur Heizkörper-Messung und oben unter *Rückfragen an Claude* allgemein eine Frage oder ein Auftrag an
Claude stellen – sofort, in 1–12 Stunden, heute Mittag, heute Abend, morgen früh oder mit dem nächsten geplanten Lauf.

- Beantwortet wird von der geplanten Claude-Aufgabe des [peBs Assistenten](https://github.com/bryce2071/peBs-ha-assistent)
  – dieselbe, die dort Dokumente auswertet. Ein eigener Token ist nicht nötig: Für „sofort“ bittet die Integration den
  Assistenten über `pebs_assistent.claude_starten`, die Aufgabe zu starten (mit dessen Sammelpause und Stundengrenze;
  im Text des Starts steht „hausanalyse-auftraege ids=…“). Ohne Token kommt die Rückfrage beim nächsten geplanten Lauf
  dran. Die Ergänzung für die Anweisung der Aufgabe steht in [`docs/rueckfragen-vorlage.md`](docs/rueckfragen-vorlage.md).
- Claude bekommt den Befund mit allen Texten und seinem Verlauf, die Kennzahlen des Bereichs, die Einstellungen der
  Integration (welche Entität wofür, mit aktuellem Wert) und liest bei Bedarf mit `pebs_hausanalyse.daten_lesen` die
  Werte, die die Hausanalyse ohnehin holt: Zähler (Verbrauch je Zeitraum), Messwerte (Mittel, Minimum, Maximum) und
  Zustandswechsel – in 5 Minuten (8 Tage), Stunden (36 Tage), Tagen und als Verlauf. Claude schaltet und ändert nichts.
- **Vorschläge** aus der Antwort übernimmt man in der Karte mit einem Tipp: Befund abhaken („gewollt“ = nichts zu tun,
  „geändert“ = erledigt, Notiz) oder ein paar Tage zurückstellen (wie „später“), Gerätedaten eintragen (z. B. Verbrauch laut Energielabel) oder eine Einstellung
  der Integration ändern (danach startet sie neu).
- Ungelesene Antworten sind grün markiert – „neue Antwort“ am Befund, die Zahl am Bereich und oben. Antworten lassen
  sich kopieren, teilen (an eine App) und als Aufgabe in
  [peBs Familienaufgaben](https://github.com/bryce2071/peBs-ha-familienaufgaben) anlegen (Tag #Haus, mit Link zur Aufgabe).
- **Claude antworten (ab 1.18):** Unter der neuesten Antwort von Claude zu einem Thema steht „Antworten“ – das Feld
  öffnet sich genau dort (oben in der Liste wie beim Bereich bzw. Befund). Die Antwort geht als neue Rückfrage zum selben
  Thema; Claude bekommt dabei die letzten Fragen und Antworten dazu (`frueher`).
- Gespeichert in `.storage/pebs_hausanalyse.<eintrag>.rueckfragen`; am Status-Sensor stehen `rueckfragen_offen`,
  `rueckfragen_neu` und `rueckfragen_stand` (nicht in der Datenbank).

## Vergleichswerte

- Haushaltsstrom: Stromspiegel für Deutschland 2025 (co2online), Einfamilienhaus, Wasser nicht elektrisch erwärmt (4 Personen Ø 3.800 kWh)
- Wärmepumpen-Strom je m²: Heizspiegel für Deutschland 2025 (co2online), Einfamilienhaus mit Wärmepumpe (niedrig ≤ 20, mittel ≤ 36, erhöht ≤ 82 kWh/m²)
- Arbeitszahl: Fraunhofer ISE, Feldtest Wärmepumpen im Bestand (2025): Luft/Wasser Ø 3,4, mit Heizkörpern Ø 3,1
- Warmwasser: DIN V 4701-10, 12,5 kWh/(m²·a)
- Waschgänge (4 Personen ≈ 211/Jahr), Spülgänge (280/Jahr, EU-Label), Trocknungen (160/Jahr, EU-Label)
- Kühlgeräte: effiziente Kühl-Gefrier-Kombi ≈ 150 kWh/Jahr, Altgerät von 2002 bis 330 kWh/Jahr (co2online/Öko-Institut)
- Raumtemperatur: je Grad weniger rund 6 % Heizenergie (Umweltbundesamt)

## Voraussetzungen

- Home Assistant 2025.10 oder neuer mit Recorder (Langzeitstatistik).
- Zähler für Netz, PV, Akku (am besten in den Energie-Einstellungen eingetragen), Wärmepumpen-Werte (z. B. Stiebel Eltron ISG),
  Thermostate (z. B. FRITZ!DECT 301), Raumfühler, Messsteckdosen – je mehr, desto mehr Auswertungen. Was fehlt, wird ausgelassen.

## Installation

1. **Einstellungen → Marketplace → ⋮ → Benutzerdefinierte Repositories** und
   `https://github.com/bryce2071/peBs-ha-live-hausanalysen` als **Integration** hinzufügen.
2. „peBs Hausanalyse Live“ installieren und Home Assistant neu starten.
3. **Einstellungen → Geräte & Dienste → Integration hinzufügen → peBs Hausanalyse Live**: Wohnfläche, Personen, Baujahr.
   Zähler und Sensoren werden aus den Energie-Einstellungen und typischen Namen erkannt.
4. Unter **Konfigurieren** je Abschnitt prüfen/ergänzen (Wärmepumpe, Räume und Heizkörper, Strom/PV/Akku, Wallbox/E-Auto,
   Geräte und Licht, Heizkörper-Messung).
5. Karte auf ein Dashboard legen (wird automatisch geladen):

   ```yaml
   type: custom:hausanalyse-karte
   titel: Hausanalyse
   ```

   Optional: `bereiche: [waermepumpe, heizung]`, `nur_auffaellig: true`, `verlauf: false`, `messung: false`, `nur_messung: true`,
   `rueckfragen: false` (blendet nur den Kasten „Rückfragen an Claude“ oben aus) – alles auch im visuellen Editor.

   Die Mess-Solltemperatur als eigene Kachel – mit einem **?** neben dem Wert, das die Erklärung auf- und zuklappt
   (auf jedem Gerät für sich, nach dem Neuladen wieder zu), darunter − / + wie bei der Kachel-Karte:

   ```yaml
   type: custom:hausanalyse-karte
   nur_messtemperatur: true
   titel: Messtemperatur   # optional, Name der Kachel
   ```

## Entitäten

| Entität | Inhalt |
| --- | --- |
| `sensor.hausanalyse_status` | Gesamtstatus (ok, info, hinweis, warnung, alarm), Zusammenfassung, Bereiche, wichtigste Befunde, Stand der Rückfragen an Claude |
| `sensor.hausanalyse_befunde` | Anzahl Hinweise/Warnungen/Störungen, alle Befunde als Attribut |
| `sensor.hausanalyse_<bereich>` | je Bereich Status, Kennzahlen, Befunde (`waermepumpe`, `heizung`, `strom`, `pv`, `mobilitaet`, `geraete`, `licht`, `fenster`, `messwerte`) |
| `sensor.hausanalyse_kennzahl_*` | Kennzahlen mit Langzeitstatistik (Arbeitszahl, COP jetzt, Wärmeleistung jetzt, Effizienz je Kelvin Vorlauf, Heizwärme je Gradtag, Grundlast, Autarkie, Kühlschrank je Tag …) |
| `sensor.hausanalyse_heizkoerper_messung` | Phase der Messung, Anleitung, Fortschritt, Ergebnisse |
| `button.hausanalyse_*` | Jetzt analysieren, Messung starten / weiter / abbrechen |
| `number.hausanalyse_messtemperatur` | Mess-Solltemperatur (Standard 24 °C): darauf stehen die Funk-Thermostate der gemessenen Heizkörper, damit die Ventile offen sind |
| `image.hausanalyse_typenschild_<gerät>` | Foto vom Typenschild je Gerät (Zustand: Zeitpunkt des Fotos; ausgeblendete Geräte haben keins) |

Dienste: `pebs_hausanalyse.analysieren`, `pebs_hausanalyse.messung` (starten, weiter, neu_zuordnen, rundgang, beenden, abbrechen),
`pebs_hausanalyse.befund_ausblenden` (z. B. 7 Tage – ab 1.24.0 dasselbe wie „später“, 0 holt zurück),
`pebs_hausanalyse.befund_beantworten` (ab 1.24.0 Zustand wie „Zu tun“: offen, zu_pruefen, zu_klaeren, wartet, spaeter mit
`spaeter` = Tag, erledigt, hat_sich_erledigt, abgelehnt, ignoriert oder notiz – mit Grund in `notiz`; frühere Werte
gewollt, geaendert, zuruecksetzen gelten weiter; Antwort `{ok, status, spaeter, text, vorher}`), `pebs_hausanalyse.verlauf` (gespeicherte Befunde der letzten Tage als Antwort),
`pebs_hausanalyse.geraet_angaben` (Hersteller/Modell, Verbrauch laut Etikett … je Gerät; leer bzw. 0 löscht ein Feld),
`pebs_hausanalyse.geraet_ausblenden` (weiteres Gerät für immer ausblenden, mit `einblenden: true` wieder zurück),
`pebs_hausanalyse.ergebnis` (liefert alles als Antwort).

Rückfragen an Claude: `pebs_hausanalyse.auftrag` (Karte: neu, abbrechen, entfernen, gelesen, uebernehmen, aufgabe),
`pebs_hausanalyse.rueckfragen` (Karte: alle Rückfragen und der Stand des Assistenten), für die Claude-Aufgabe
`pebs_hausanalyse.offene_auftraege` (fällige Rückfragen mit Zusammenhang; mit `nur_anzahl` nur die Zahl),
`pebs_hausanalyse.daten_lesen` (Werte einer Entität, nur lesen) und `pebs_hausanalyse.auftrag_speichern` (Antwort mit
Vorschlägen und Quellen; ab 1.23.0 mit `erledigt` – `gewollt` oder `geaendert` – beantwortet Claude den Befund der
Rückfrage gleich selbst, „Rückgängig“ in der Karte über `auftrag` mit `aktion: erledigt_zurueck`).

## So arbeitet die Integration

| Schritt | Wie |
| --- | --- |
| Daten | Jede Stunde (hh:04): Langzeitstatistik je Stunde (36 Tage), je Tag (400 Tage), je 5 Minuten (8 Tage) und der Verlauf von Verdichter, Lampen, Fenstern und Thermostaten. Alle 5 Minuten werden die aktuellen Zustände neu bewertet. |
| Zähler | Verbrauch je Stunde aus der Langzeitstatistik. Kurze Ausreißer (z. B. Steuerung meldet 0) und riesige Sprünge werden ausgelassen und gezählt. |
| Wetterbereinigung | Gradtage G20/15 aus der eigenen Außentemperatur; Heizwärme je Gradtag statt absoluter kWh. |
| Vergleich | Gestern gegen den Median der 14 Tage davor, 7 Tage gegen die Wochen davor, Arbeitszahl gegen Tage mit ähnlicher Außentemperatur, dazu die Vergleichswerte oben. |
| Geräte | Läufe aus 5-Minuten-Werten der Messsteckdosen (Pausen werden überbrückt, z. B. Trocknungsphase der Spülmaschine). |
| Sonnenstrom | Übrig ist nur, was ins Netz geht – was Akku, Wärmepumpe oder Auto aufnehmen, zählt nicht. Ein Lauf ohne Sonnenstrom zählt nur, wenn der Überschuss in einem gleich langen Zeitfenster am selben oder nächsten Tag mindestens 80 % davon gedeckt hätte; jede kWh Überschuss wird dabei nur einmal vergeben. Im Winter (keine Einspeisung) und ohne Einspeisezähler gibt es deshalb keinen Hinweis. |

## Wärmepumpe genauer: Durchfluss × Spreizung

Mit **Volumenstrom** (z. B. „Volumenstrom WP1“ der Stiebel-Eltron-ISG), Vor- und Rücklauf an der Wärmepumpe rechnet die
Integration die Wärmeleistung selbst: V̇ · ρ·c · (Vorlauf − Rücklauf). Unter **Wärmeträger** lässt sich Glykol einstellen
(Propylen- oder Ethylenglykol mit Anteil in %) – Glykol speichert weniger Wärme als Wasser, bei 30 % Propylenglykol rund
4 % weniger.

| Was | Wie |
| --- | --- |
| COP jetzt (geschätzt) | Wärmeleistung ÷ Leistung laut Steuerung (Inverter), alle 5 Minuten; ohne Inverter-Leistung ÷ Zähler. Nur eine Schätzung – siehe Plausibilität. |
| Abgleich mit dem Netzzähler | Nachts ohne PV, Autoladen und Akku: Ändert sich die Leistung der Wärmepumpe, muss sich der Netzbezug genauso ändern. Faktor ≈ 1 heißt, die Messung stimmt – so zeigt sich, ob Zähler (z. B. Shelly) oder Steuerung recht hat. |
| Plausibilität der Wärme | Wärme ÷ bestätigtem Strom gegen die höchste mögliche Arbeitszahl (60 % von Carnot bei diesem Vorlauf und dieser Außentemperatur). Liegt sie darüber, sind die Wärmemengen zu hoch; Heizwärme je m² und Warmwasser werden entsprechend vorsichtig bewertet. |
| Effizienz je Kelvin Vorlauf | Regression der Arbeitszahl über Vorlauf (und Außentemperatur) aus den Heizabschnitten der letzten 8 Tage, ohne Abtauen und Warmwasser. Konstante Messfehler kürzen sich heraus, deshalb ist das der belastbarste Wert für die Heizkurve. Ersetzt den Faustwert 2,5 % je K bei „Wärmepumpe heizt wärmer als nötig“. |

Eine echte Arbeitszahl misst nur ein geeichter Wärmemengenzähler.

## Heizkörper-Messung

Gemessen wird mit **Anlegefühlern** – z. B. SONOFF SNZB-02LD (Zigbee, Edelstahlsonde am 1,5-m-Kabel). Fühler dieses
Modells findet die Integration selbst, sobald sie per ZHA oder Zigbee2MQTT gekoppelt sind; andere lassen sich unter
*Konfigurieren → Heizkörper-Messung* eintragen.

1. **Zuordnen** – für jede Messstelle einen Fühler in der Hand anwärmen; die Integration erkennt ihn am Temperaturanstieg
   (+2 K) und hakt die Stelle ab. Dann kommt er ans Rohr: Vorlauf = Zulauf am Thermostatventil, Rücklauf = Ablauf an der
   Rücklaufverschraubung, längs anlegen, festbinden, dick einpacken.
2. **Flur-Test** (Runde 1) – die Heizkörper des Test-Raums (Standard: Wohnzimmer) je Vor- und Rücklauf und der
   Test-Heizkörper (Standard: Flur/Eingang). Drei Abschnitte à mindestens 12 Stunden, davon mindestens 4 Stunden mit
   warmem Heizkreis: *wie immer* → *zugedreht* → *wieder auf*. Zum Umschalten sagt die Karte Bescheid. Die
   Funk-Thermostate im Test-Raum stehen auf der Mess-Solltemperatur, ihr Raum-Regler pausiert.
3. **Rundgang** (freiwillig) – je Runde drei weitere Heizkörper (Vor- und Rücklauf) und ein Fühler in der Raumluft eines
   Raums ohne Raumfühler, mindestens 12 Stunden mit offenen Ventilen.
4. **Ergebnis** – je Heizkörper: Anteil der Heizkreis-Vorlauftemperatur, der am Zulauf ankommt (ab etwa 80 % gut, unter
   etwa 55 % zu wenig), Spreizung Vor-/Rücklauf, Urteil und Empfehlung. Beim Flur-Test: ob der Raum vom Test-Heizkörper
   abhängt und ob dann der ganze Heizkreis leidet (Wärmepumpe taktet, Spreizung steigt) oder nur dieser Raum
   (Rohrführung) – mit „Was tun“. Thermostate und Regler sind nach jeder Runde wieder wie vorher.

Gezählt werden nur 5-Minuten-Werte, in denen der Heizkreis-Vorlauf mindestens 8 K über 20 °C liegt und die Wärmepumpe
nicht abtaut; die erste Stunde jedes Abschnitts zählt nicht.

## Datenschutz

Alles läuft lokal in Home Assistant. Die Integration ruft keine Internetdienste auf. Fotos von Typenschildern bleiben in
`config/pebs_hausanalyse/` und sind nur angemeldet bzw. mit dem Zugriffstoken der Bild-Entität abrufbar. Nur wer eine
Rückfrage an Claude stellt, gibt der Claude-Aufgabe (über den peBs Assistenten und die MCP-Verbindung zu Home Assistant)
die Frage, die Analyse und die Werte, die sie dafür liest.

## Lizenz

MIT

## Neu in 1.31

„Stand“ ist ein helles Feld mit Liste statt des Auswahlfelds des Geräts: antippen, Zeile wählen – oder oben eine eigene Antwort eintippen und anlegen. In Handybreite rollt die Karte nicht mehr quer.

## Neu in 1.30

- Jede Notiz zu einem Befund wird gemerkt und steht dabei, wenn der Befund wiederkommt.
- Befunde „nur zur Kenntnis“ tragen ein kleines blaues „i“ am Symbol.

## Neu in 1.28

- Grüner oder roter Punkt am Symbol jedes Befunds: gute Nachricht bzw. kostet/stört; ohne Punkt = nur zur Kenntnis.
- Datum vor dem Titel: seit wann der Befund festgestellt wird.
- Stand „stimmt nicht“: Die Meldung war falsch – mit Notiz, was wirklich war. Die Integration merkt es sich und zeigt
  es, wenn dieselbe Meldung wiederkommt.
- Eigene Antworten als freier Text; unklare fragt der peBs Assistent unter „Zu entscheiden“ nach.
- Fensterkontakte: „seit“ aus dem Verlauf statt seit dem letzten Neustart; flatternde Kontakte werden als
  „vermutlich zu“ gemeldet.
- Raumtemperatur als zweiter Beweis: Steigt sie trotz „offen“ wieder, gilt das Fenster als vermutlich zu; welcher Fühler zu
  welchem Fenster gehört, lässt sich unter „Konfigurieren“ › „Fenster und Temperaturfühler“ wählen (ab 1.34.0).
- Aufgeklappte Befunde mit Rahmen und getrennten Abschnitten; in der Hilfe steht, wie lange Meldungen gespeichert bleiben.

## Haftungsausschluss

Privates Hobbyprojekt – kostenlos und ohne Gewähr. Die Nutzung erfolgt auf eigene Gefahr; prüfe Ergebnisse und
Einstellungen selbst, bevor du dich darauf verlässt. Für die geführte Heizkörper-Messung verstellt die Integration vorübergehend
Thermostate.

*Private hobby project, provided free of charge and without any warranty – use at your own risk.*
