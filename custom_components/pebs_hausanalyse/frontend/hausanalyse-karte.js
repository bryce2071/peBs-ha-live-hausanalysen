/*
 * peBs Hausanalyse Live – Karte „hausanalyse-karte“
 *
 * Zeigt den Gesamtstatus, je Bereich (Wärmepumpe, Räume, Strom, PV, Wallbox, Geräte, Licht, Fenster, Messwerte) eine
 * aufklappbare Zeile mit Kennzahlen und Befunden (Was ist los – was kostet es – warum – was tun), den Verlauf aller
 * Befunde der letzten Tage und die geführte Heizkörper-Messung mit Anleitung, Fortschritt, Knöpfen und Ergebnissen.
 * Rückfragen an Claude (allgemein, je Bereich, je Befund, zur Messung) über den Dienst auftrag; beantwortet werden sie
 * von der geplanten Claude-Aufgabe des peBs Assistenten. Geladen werden sie mit dem Dienst rueckfragen, sobald sich
 * rueckfragen_stand am Status-Sensor ändert. Antworten lassen sich kopieren, teilen (Android: Auswahl der App) und als
 * Aufgabe in peBs Familienaufgaben anlegen (deren Formular, vorausgefüllt über dieser Seite). Dieselben Knöpfe haben
 * jeder Befund (auch im Verlauf) und das Ergebnis der Heizkörper-Messung (Baustein „Weitergeben“).
 *
 *   type: custom:hausanalyse-karte
 *   titel: Hausanalyse             # optional
 *   bereiche: [waermepumpe, heizung]   # optional, sonst alle
 *   nur_auffaellig: false          # nur Bereiche mit Hinweis/Warnung/Störung zeigen
 *   verlauf: true                  # Verlauf der Befunde anzeigen (Standard: ja)
 *   messung: true                  # Heizkörper-Messung anzeigen (Standard: ja)
 *   nur_messung: false             # nur die Heizkörper-Messung zeigen
 *   nur_messtemperatur: false      # nur die Mess-Solltemperatur als Kachel: Wert, „?“ daneben klappt die Erklärung
 *                                  # auf und zu, darunter − / + (der Titel ist dann der Name der Kachel)
 *   rueckfragen: true              # oben „Rückfragen an Claude“ zeigen (Standard: ja); die Fragen je Befund und
 *                                  # Bereich gibt es immer
 *
 * Wird von der Integration automatisch geladen – eine Ressource ist nicht nötig.
 */

(() => {
  const VERSION = "1.38.2";
  const TYP = "hausanalyse-karte";
  const DOMAIN = "pebs_hausanalyse";
  const STATUS = "sensor.hausanalyse_status";
  const MESSUNG = "sensor.hausanalyse_heizkoerper_messung";
  const MESSTEMP = "number.hausanalyse_messtemperatur";
  const RANG = { ok: 0, info: 1, hinweis: 2, warnung: 3, alarm: 4, inaktiv: -1 };
  const FARBE = {
    ok: "var(--success-color, #43a047)",
    info: "var(--info-color, #039be5)",
    hinweis: "#f9a825",
    warnung: "var(--warning-color, #ef6c00)",
    alarm: "var(--error-color, #db4437)",
    inaktiv: "var(--disabled-text-color, #9e9e9e)",
  };
  const STUFE_TEXT = {
    ok: "In Ordnung", info: "Info", hinweis: "Verbesserung", warnung: "Warnung", alarm: "Störung", inaktiv: "nicht eingerichtet",
  };
  const STUFE_MEHRZAHL = { info: "Infos", hinweis: "Verbesserungen", warnung: "Warnungen", alarm: "Störungen" };
  // diese Stufen zählt die Zusammenfassung oben – in derselben Reihenfolge stehen die Schildchen am Bereich
  const GEZAEHLT = ["alarm", "warnung", "hinweis"];
  const KNOPF = {
    starten: ["Messung starten", "mdi:play"],
    weiter: ["Weiter", "mdi:skip-next"],
    neu_zuordnen: ["Zuordnung neu", "mdi:restore"],
    rundgang: ["Rundgang starten", "mdi:skip-next"],
    beenden: ["Messung beenden", "mdi:flag-checkered"],
    abbrechen: ["Abbrechen", "mdi:stop"],
  };
  const RUECKFRAGE = {
    abbrechen: "Messung wirklich abbrechen? Thermostate und Regler werden zurückgestellt.",
    beenden: "Messung hier beenden? Das Ergebnis der bisherigen Runden bleibt.",
  };

  // Knopf aus der Ansicht: neues Format {aktion, text, icon, art} oder alter Text-Schlüssel
  const knopfDaten = (k) => {
    if (k && typeof k === "object") {
      return { aktion: k.aktion, text: k.text || (KNOPF[k.aktion] || [k.aktion])[0], icon: k.icon || (KNOPF[k.aktion] || [0, "mdi:circle"])[1], art: k.art || "" };
    }
    const [text, icon] = KNOPF[k] || [k, "mdi:circle"];
    return { aktion: k, text, icon, art: k === "weiter" || k === "starten" ? "haupt" : k === "abbrechen" ? "gefahr" : "" };
  };
  const URTEIL_FARBE = { ok: FARBE.ok, hinweis: FARBE.hinweis, warnung: FARBE.warnung, info: FARBE.info };

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  /* Groß ansehen, zoomen und drucken in der gemeinsamen Ansicht des peBs Assistenten (ab dessen 1.122.0; gleich in allen
     peBs-Karten): Merkmal für einen Link, Knopf oder ein Bild, den Tipp fängt der Assistent ab. Ohne ihn bleibt ein Link ein
     gewöhnlicher Link; Knöpfe nur zeigen, wenn pebsAnsehenDa(). */
  const pebsAnsehen = (o) => ` data-pebs-ansehen="${esc(JSON.stringify(o))}"`;
  const pebsAnsehenDa = () => typeof window.pebsAssistent?.ansehen === "function";

  /** „1 Warnung“, „2 Warnungen“, „3 Verbesserungen“ … */
  const anzahlText = (s, n) => `${n} ${n === 1 ? STUFE_TEXT[s] : STUFE_MEHRZAHL[s] || STUFE_TEXT[s]}`;

  /** Befunde je Stufe eines Bereichs: vom Status-Sensor („stufen“, gleiche Quelle wie die Zusammenfassung oben),
   *  bei älterer Integration aus den Befunden des Bereichs gezählt. */
  const stufenZahlen = (bereich, befunde) => {
    if (bereich && bereich.stufen && typeof bereich.stufen === "object") return bereich.stufen;
    const zahlen = {};
    for (const x of befunde || []) if (GEZAEHLT.includes(x.stufe)) zahlen[x.stufe] = (zahlen[x.stufe] || 0) + 1;
    return zahlen;
  };

  /** Schildchen am Bereich: je Stufe eins mit eigener Zahl und Farbe – zusammen ergeben sie die Zahlen oben.
   *  Ohne Zahlen (Befunde noch nicht geladen) nur die höchste Stufe ohne Zahl. */
  const stufenChips = (zahlen, status) => {
    const chips = GEZAEHLT.filter((s) => (zahlen && zahlen[s]) > 0)
      .map((s) => `<span class="chip" style="background:${FARBE[s]}">${esc(anzahlText(s, zahlen[s]))}</span>`);
    if (!chips.length && (RANG[status] ?? 0) >= RANG.hinweis) {
      chips.push(`<span class="chip" style="background:${FARBE[status]}">${esc(STUFE_TEXT[status])}</span>`);
    }
    return chips.length ? `<span class="chips">${chips.join("")}</span>` : "";
  };

  // Befunde abhaken (ab 1.24.0) – dieselben Zustände wie „Zu tun“ im peBs Assistenten, gleich in den peBs-Karten mit
  // Hinweisen. Abgeschlossen sind erledigt und die drei ohne Tun (nichts zu tun, nein – mache ich nicht, ignoriert);
  // „später“ stellt einen Befund bis zu einem Tag zurück.
  const AUFGABE_STATUS = [["offen", "offen"], ["zu_pruefen", "zu prüfen"], ["zu_klaeren", "zu klären"], ["wartet", "wartet auf Antwort"], ["erledigt", "erledigt"], ["hat_sich_erledigt", "nichts zu tun"], ["abgelehnt", "nein – mache ich nicht"], ["ignoriert", "ignoriert"], ["falsch", "stimmt nicht – die Meldung war falsch"]];
  const STATUS_NAME = { ...Object.fromEntries(AUFGABE_STATUS), falsch: "stimmt nicht", spaeter: "später" };
  const STATUS_ABSCHLUSS = ["erledigt", "hat_sich_erledigt", "abgelehnt", "ignoriert", "falsch"];
  const STATUS_OHNE_TUN = { hat_sich_erledigt: "mdi:minus-circle-outline", abgelehnt: "mdi:close-circle-outline", ignoriert: "mdi:cancel", falsch: "mdi:alert-remove-outline" };
  // ab 1.28.0: eigene Antworten (freier Text) in der Auswahl „Stand“ – Wert „eigen:<Text>“, „__eigen“ = neue eintippen
  const EIGEN = "eigen:";
  const EIGEN_NEU = "__eigen";
  const tagIso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const tagPlus = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return tagIso(d); };
  const monatPlus = (n) => {
    const d = new Date(); d.setHours(12, 0, 0, 0);
    const t = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(t, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return tagIso(d);
  };
  const tagText = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: String(iso).slice(0, 4) === String(new Date().getFullYear()) ? undefined : "2-digit" });
  const SPAETER_WAHL = [["Morgen", () => tagPlus(1)], ["In 3 Tagen", () => tagPlus(3)], ["In 1 Woche", () => tagPlus(7)], ["In 2 Wochen", () => tagPlus(14)], ["In 1 Monat", () => monatPlus(1)]];
  // Auswahl an jedem Befund: was noch zu tun ist (mit „später …“), darunter die Abschlüsse – wie im Assistenten
  const statusGruppen = (st, spaeter = "", eigene = []) => [
    ["noch zu tun", [...AUFGABE_STATUS.filter(([k]) => !STATUS_ABSCHLUSS.includes(k)), ["spaeter", st === "spaeter" && spaeter ? `später – ab ${tagText(spaeter)}` : "später …"]]],
    ["abschließen", AUFGABE_STATUS.filter(([k]) => STATUS_ABSCHLUSS.includes(k))],
    ["eigene Antworten", (eigene || []).map((e) => [EIGEN + e.text, `${e.text} (= ${e.bedeutung ? e.name : "noch unklar"})`, e.text])],
  ];
  /** Was auf dem Knopf „Stand“ steht: die eigene Antwort in deinen Worten, sonst der Name des Stands. */
  const statusText = (st, spaeter = "", eigen = "") => eigen || (st === "spaeter" && spaeter ? `später – ab ${tagText(spaeter)}` : STATUS_NAME[st] && st !== "falsch" ? (AUFGABE_STATUS.find(([k]) => k === st) || [0, STATUS_NAME[st]])[1] : st === "falsch" ? "stimmt nicht – die Meldung war falsch" : st);
  /** Auswahl „Stand“ (ab 1.31.0 wie „Gerätekategorie“ in peBs Geräteverwaltung): Zeilen zum Antippen, nach `text`
   *  gefiltert; passt der Text zu keiner Zeile genau, steht unten „… als eigene Antwort anlegen“ (Wert „__eigen“). */
  const statusWahl = (st, spaeter = "", eigene = [], eigen = "", text = "") => {
    const t = String(text || "").trim().replace(/\s+/g, " ");
    const klein = t.toLowerCase();
    let gleich = false;
    const zeile = (wert, inhalt, an, extra = "") => `<button type="button" class="zu-treffer${an ? " an" : ""}" data-wert="${esc(wert)}"${extra}>${inhalt}</button>`;
    const html = statusGruppen(st, spaeter, eigene).map(([titel, liste]) => {
      const passt = liste.filter(([k, n, roh]) => {
        if (klein && (n.toLowerCase() === klein || (roh || "").toLowerCase() === klein)) gleich = true;
        return !klein || n.toLowerCase().includes(klein);
      });
      return passt.length ? `<div class="zu-gruppe">${titel}</div>` + passt.map(([k, n]) => zeile(k, esc(n), eigen ? k === EIGEN + eigen : k === st)).join("") : "";
    }).join("");
    return html + (t && !gleich ? zeile(EIGEN_NEU, `<b>„${esc(t)}“ als eigene Antwort anlegen</b>`, false, ` data-text="${esc(t)}"`) : "")
      || `<div class="zu-gruppe">nichts gefunden</div>`;
  };
  /** Stand der Antwort an einem Befund (ab 1.24.0 {status, offen, zu, spaeter, wieder, besteht, zeit, von, notiz,
   *  stufe_vorher}); Antworten bis 1.23 (Verlauf) hießen gewollt = nichts zu tun, geaendert = erledigt, notiz. */
  const befundStand = (a) => {
    if (!a || (!a.status && !a.art)) return { status: "offen", offen: true, zu: false };
    if (a.status) return a;
    const status = a.art === "gewollt" ? "hat_sich_erledigt" : a.art === "geaendert" && !a.besteht ? "erledigt" : "offen";
    const zu = STATUS_ABSCHLUSS.includes(status);
    return { ...a, status, zu, offen: !zu };
  };
  /** Der Stand in Worten („nichts zu tun“, „später – kommt Mo., 04.01. wieder“, „erledigt – besteht aber weiterhin“),
   *  leer bei offen ohne Notiz; nur eine Notiz heißt „Notiz“. */
  const antwortWort = (a) => {
    const s = befundStand(a);
    if (s.besteht) return "erledigt – besteht aber weiterhin";
    if (s.status === "spaeter") return `später – kommt ${tagText(s.spaeter)} wieder`;
    if (s.status === "offen") return s.wieder ? "wieder da" : s.notiz ? "Notiz" : "";
    return STATUS_NAME[s.status] || s.status;
  };

  // Ab 1.20.0: Zahlen vom Menü bis zum Befund – im Menü zählen nur Störungen und Warnungen
  const zuTun = (zahlen) => ((zahlen && zahlen.alarm) || 0) + ((zahlen && zahlen.warnung) || 0);
  const zahlChip = (n) => (n ? `<span class="g-zahl" title="${n} zu prüfen – zählt links im Menü mit">${n}</span>` : "");

  const zeit = (iso) => {
    const d = new Date(iso || "");
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  };

  const datum = (iso) => {
    const d = new Date(iso || "");
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const tagSchluessel = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const tagKurz = (d) => d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
  const uhr = (d) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const VERLAUF_TAGE = [14, 30, 90, 400];
  // ab 1.28.0: gute und schlechte Nachrichten (Punkt am Symbol) und das Datum vor dem Titel
  const WERTUNG_FARBE = { gut: "var(--success-color, #43a047)", schlecht: "var(--error-color, #db4437)" };
  const WERTUNG_TEXT = { gut: "Gute Nachricht", schlecht: "Kostet Geld, stört oder verfälscht die Auswertung", neutral: "Nur zur Kenntnis" };
  /** „gut“, „schlecht“ oder „neutral“: vom Server (ab 1.28.0), sonst – ältere Einträge im Verlauf – nach der Stufe. */
  const wertungVon = (f) => {
    if (f && (f.wertung === "gut" || f.wertung === "schlecht" || f.wertung === "neutral")) return f.wertung;
    const st = (f && ((f.antwort && f.antwort.stufe_vorher) || f.stufe)) || "";
    return st === "hinweis" || st === "warnung" || st === "alarm" ? "schlecht" : "neutral";
  };
  /** Symbol eines Befunds, bei guter/schlechter Nachricht mit grünem bzw. rotem Punkt unten rechts. */
  const symbolHtml = (f, farbe) => {
    const w = wertungVon(f);
    return `<span class="sym w-${w}" title="${WERTUNG_TEXT[w]}">`
      + `<ha-icon icon="${esc(f.symbol || "mdi:information-outline")}" style="color:${farbe}"></ha-icon>`
      + (WERTUNG_FARBE[w] ? `<span class="w-punkt" style="background:${WERTUNG_FARBE[w]}" role="img" aria-label="${WERTUNG_TEXT[w]}"></span>`
        : `<span class="w-punkt w-i" role="img" aria-label="${WERTUNG_TEXT[w]}">i</span>`) // ab 1.30.0: „i“ statt ohne Punkt
      + `</span>`;
  };
  /** Datum für die Titelzeile: „28.12.“, in einem anderen Jahr „28.12.26“. */
  const datumKurz = (iso) => {
    const d = datum(iso);
    if (!d) return "";
    return d.getFullYear() === new Date().getFullYear() ? tagKurz(d) : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
  };
  const datumLang = (iso) => {
    const d = datum(iso);
    return d ? `${d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}, ${uhr(d)} Uhr` : "";
  };
  /** Ab 1.28.0: Diesen Befund hast du schon als falsch gemeldet („stimmt nicht“) – steht beim nächsten Mal dabei. */
  const wissenHtml = (f) => {
    const w = f && f.wissen;
    const frueher = (w && w.antworten) || [];
    if (!w || (!w.anzahl && !frueher.length)) return "";
    const falsch = w.anzahl ? `<b>Vorsicht:</b> Diese Meldung hast du schon ${w.anzahl === 1 ? "einmal" : `${w.anzahl}-mal`} als falsch gemeldet`
      + `${datum(w.zuletzt) ? ` (zuletzt ${tagKurz(datum(w.zuletzt))})` : ""}${w.notiz ? ` – damals: „${esc(w.notiz)}“` : ""}.`
      + `${w.zurueckgestuft ? " Sie steht deshalb nur noch als Info da." : ""}` : "";
    // ab 1.30.0: auch was du früher mit Notiz geantwortet hast
    const alt = frueher.length ? `${falsch ? " " : ""}<b>Früher dazu geantwortet:</b> ` + frueher.map((a) => `${datum(a.zeit) ? `${datumKurz(a.zeit)} ` : ""}${esc(a.name || a.status || "")} – „${esc(a.notiz)}“`).join("; ") + "." : "";
    return `<p class="wissen"><ha-icon icon="mdi:school-outline"></ha-icon><span>${falsch}${alt}</span></p>`;
  };
  /** „Festgestellt seit … · dieser Stand seit …“ – leer ohne Datum (Server vor 1.28.0). */
  const seitText = (f) => {
    if (!f || !datum(f.seit)) return "";
    const anders = datum(f.stand) && String(f.stand) !== String(f.seit);
    return `Festgestellt seit ${datumLang(f.seit)}${anders ? ` · dieser Stand seit ${datumLang(f.stand)}` : ""}`;
  };
  /** Rückfrage vor dem Ausblenden eines Geräts. */
  const ausblendenFrage = (name) => `„${name}“ für immer ausblenden?\n\nEs wird dann nicht mehr ausgewertet und nirgends mehr `
    + "angezeigt – auch nicht, wenn die Erkennung es wieder vorschlägt. Wieder einblenden geht unter Haushaltsgeräte → "
    + "Gerätedaten und Typenschilder → Ausgeblendete Geräte.";
  const zahlText = (x) => Number(x).toLocaleString("de-DE", { maximumFractionDigits: 2 });

  // ---------------------------------------------------------------- Rückfragen an Claude
  const FA_KARTE = "familienaufgaben-karte"; // peBs Familienaufgaben: Formular „Neue Aufgabe“ für andere Karten
  const FA_SENSOR = "sensor.familienaufgaben"; // … und Sensor mit dem Link auf ihre Seite
  const FA_NOTIZ_MAX = 5000;
  const HERKUNFT = "peBs Hausanalyse Live";
  const RF_OFFEN = ["geplant", "faellig", "laeuft"];
  const RF_PLATZHALTER = {
    befund: "z. B. „Woran liegt das, und was kostet es mich im Jahr?“",
    bereich: "z. B. „Warum war der Verbrauch gestern so hoch?“",
    messung: "z. B. „Was heißen die Ergebnisse fürs Wohnzimmer – was soll ich als Nächstes tun?“",
    allgemein: "z. B. „Wo kann ich im Haus am meisten Strom sparen?“",
  };
  const BEREICH_NAMEN = { messung: "Heizkörper-Messung" };
  /** Zeitpunkt als „heute 19:33“, „morgen 07:00“, „gestern 18:02“ oder „09.12.2026 07:00“. */
  const zeitText = (iso, jetzt = new Date()) => {
    if (!iso) return "–";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const um = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const tag = (versatz) => new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + versatz).toDateString();
    if (d.toDateString() === tag(0)) return `heute ${um}`;
    if (d.toDateString() === tag(1)) return `morgen ${um}`;
    if (d.toDateString() === tag(-1)) return `gestern ${um}`;
    return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })} ${um}`;
  };
  /** Zeitpunkt fest als „07.12.2026 21:06“ (für Texte, die später gelesen werden – „heute“ stimmt dann nicht mehr). */
  const datumUhr = (iso) => {
    const d = new Date(iso);
    if (!iso || Number.isNaN(d.getTime())) return "";
    return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })} ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
  };
  const mehrzeilig = (t) => esc(t).replace(/\n/g, "<br>");
  const kuerzen = (t, n) => { const x = String(t || "").trim(); return x.length <= n ? x : `${x.slice(0, n - 1).trimEnd()}…`; };
  /** Innerhalb von Home Assistant zu einem Pfad wechseln (wie navigate() im Frontend). */
  const navigieren = (pfad) => {
    if (!pfad) return;
    if (/^https?:/i.test(pfad)) { window.location.assign(pfad); return; }
    window.history.pushState(null, "", pfad);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  };
  /** Schlüssel einer Gruppe von Rückfragen: „befund:<id>“, „bereich:<key>“ oder „allgemein“. */
  const bezugKey = (bezug) => (bezug && ["befund", "bereich"].includes(bezug.art) ? `${bezug.art}:${bezug.id}` : "allgemein");
  /** Bereich eines Befunds – seine Kennung beginnt mit ihm („strom.netz_wallbox“). */
  const befundBereich = (id) => String(id || "").split(".")[0];
  /** Beantwortet und noch nicht gelesen. */
  const istNeu = (x) => !!x && x.status === "beantwortet" && !x.gelesen;
  /** Auswahl „Wann?“: sofort, in n Stunden, heute Mittag/Abend (solange nicht vorbei), morgen früh, nächster Lauf. */
  const wannOptionen = (rf = {}, jetzt = new Date()) => {
    const st = rf.assistent || {};
    const uhrzeit = { mittag: "12:00", abend: "18:00", morgen: "07:00", ...(rf.uhrzeiten || {}) };
    const hm = `${String(jetzt.getHours()).padStart(2, "0")}:${String(jetzt.getMinutes()).padStart(2, "0")}`;
    const opt = [["sofort", st.aktiv ? "Sofort" : "Sofort (ohne Sofort-Start: beim nächsten Lauf)"]];
    for (const n of rf.stunden || [1, 2, 3, 6, 12]) opt.push([`stunden:${n}`, n === 1 ? "In 1 Stunde" : `In ${n} Stunden`]);
    if (hm < uhrzeit.mittag) opt.push(["mittag", `Heute Mittag (${uhrzeit.mittag})`]);
    if (hm < uhrzeit.abend) opt.push(["abend", `Heute Abend (${uhrzeit.abend})`]);
    opt.push(["morgen", `${hm < uhrzeit.morgen ? "Heute" : "Morgen"} früh (${uhrzeit.morgen})`]);
    opt.push(["lauf", `Mit dem nächsten Lauf${st.naechster_lauf ? ` (${zeitText(st.naechster_lauf, jetzt)})` : ""}`]);
    return opt;
  };
  /** COP-Verlauf der Integration (Stundenlisten ab „start“) → [{zeit, heizen, ww, vorlauf, aussen}]. */
  const copPunkte = (v) => {
    const start = v && v.start ? new Date(v.start).getTime() : NaN;
    if (!Number.isFinite(start)) return [];
    const n = Math.max(0, ...["heizen", "ww", "vorlauf", "aussen"].map((k) => (v[k] || []).length));
    return Array.from({ length: n }, (_, i) => ({ zeit: new Date(start + i * 3600000),
      ...Object.fromEntries(["heizen", "ww", "vorlauf", "aussen"].map((k) => [k, (v[k] || [])[i] ?? null])) }));
  };

  /** Tagesmittel der Stundenwerte, neuester Tag zuerst; Tage ohne Wert fallen weg. */
  const copTage = (punkte) => {
    const tage = new Map();
    for (const p of punkte) {
      const k = p.zeit.toDateString();
      if (!tage.has(k)) tage.set(k, []);
      tage.get(k).push(p);
    }
    const mittel = (liste, k) => {
      const w = liste.map((p) => p[k]).filter((z) => z !== null);
      return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null;
    };
    return [...tage.values()].map((l) => ({ tag: l[0].zeit, heizen: mittel(l, "heizen"), ww: mittel(l, "ww"), vorlauf: mittel(l, "vorlauf"), aussen: mittel(l, "aussen") }))
      .filter((t) => t.heizen !== null || t.ww !== null).reverse();
  };

  /** Zahl auf Deutsch mit min bis max Nachkommastellen: zahlDe(23, 1, 1) = „23,0“, zahlDe(23.5) = „23,5“. */
  const zahlDe = (x, min = 0, max = 1) => Number(x).toLocaleString("de-DE", { minimumFractionDigits: min, maximumFractionDigits: max });

  /** Nächster Wert nach − (richtung −1) oder + (richtung 1): auf das Raster der Entität (step) und in ihre Grenzen. */
  const stufe = (wert, richtung, attr = {}) => {
    const schritt = Number(attr.step) > 0 ? Number(attr.step) : 0.5;
    const min = attr.min !== undefined && Number.isFinite(Number(attr.min)) ? Number(attr.min) : -Infinity;
    const max = attr.max !== undefined && Number.isFinite(Number(attr.max)) ? Number(attr.max) : Infinity;
    const roh = Math.round((Number(wert) + richtung * schritt) / schritt) * schritt;
    return Math.min(max, Math.max(min, Math.round(roh * 1000) / 1000));
  };

  /** Erklärung hinter dem „?“ der Mess-Solltemperatur (Bereich aus der Entität). */
  const messtempHilfe = (attr = {}) => {
    const einheit = attr.unit_of_measurement || "°C";
    const grenzen = Number.isFinite(Number(attr.min)) && Number.isFinite(Number(attr.max)) && attr.min !== undefined && attr.max !== undefined
      ? `Einstellbar von ${zahlDe(attr.min)} bis ${zahlDe(attr.max)} ${einheit}, Standard 24 ${einheit}.`
      : `Standard 24 ${einheit}.`;
    return "<p>Auf diesen Wert stellt die Hausanalyse während einer Messrunde die Funk-Thermostate der gemessenen Heizkörper. "
      + "Er soll über der Raumtemperatur liegen, damit die Ventile offen bleiben. Dann zeigt die Messung, wie viel warmes "
      + "Wasser wirklich am Heizkörper ankommt, und nicht, wie stark das Thermostat gerade drosselt.</p><ul>"
      + "<li>Wirkt erst, wenn eine Messrunde läuft. Änderungen während der Messung gelten sofort.</li>"
      + "<li>Betroffen sind nur die Thermostate der Heizkörper in der laufenden Runde. Der Raum-Regler dieser Räume "
      + "(z. B. Thermosmart) macht so lange Pause. Alle 5 Minuten wird nachgestellt, falls jemand am Thermostat dreht.</li>"
      + "<li>Nach jeder Runde und beim Abbrechen kommen die alten Sollwerte zurück. Heizkörper ohne Funk-Thermostat "
      + "betrifft das nicht.</li>"
      + "<li>Faustregel: 2–3 °C über dem, was die Thermostate sonst anzeigen. Sie messen direkt am Heizkörper, dort ist es "
      + "oft wärmer als im Raum. Wird der Raum fast so warm wie dieser Wert, drosseln die Thermostate – das Ergebnis "
      + "weist dann darauf hin.</li>"
      + `<li>${esc(grenzen)}</li></ul>`;
  };

  /** Foto fürs Hochladen verkleinern (längste Seite 2400 px, JPEG) – die Schrift auf dem Typenschild bleibt lesbar. */
  const verkleinern = async (datei, max = 2400) => {
    try {
      let bild;
      try {
        bild = await createImageBitmap(datei, { imageOrientation: "from-image" });
      } catch (err) {
        bild = await createImageBitmap(datei);
      }
      const f = Math.min(1, max / Math.max(bild.width, bild.height));
      const leinwand = document.createElement("canvas");
      leinwand.width = Math.round(bild.width * f);
      leinwand.height = Math.round(bild.height * f);
      leinwand.getContext("2d").drawImage(bild, 0, 0, leinwand.width, leinwand.height);
      return await new Promise((fertig) => leinwand.toBlob((b) => fertig(b || datei), "image/jpeg", 0.88));
    } catch (err) {
      return datei;
    }
  };

  /** Verlauf nach dem Tag des Beginns gruppieren, neueste zuerst: „Heute“, „Gestern“, „Mi., 02.12.“ … */
  const verlaufGruppen = (eintraege, jetzt = new Date(), nurBeendet = false) => {
    const heute = tagSchluessel(jetzt);
    const gestern = tagSchluessel(new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() - 1));
    const gruppen = new Map();
    for (const e of eintraege || []) {
      if (nurBeendet && !e.bis) continue;
      const d = datum(e.seit);
      if (!d) continue;
      const k = tagSchluessel(d);
      if (!gruppen.has(k)) {
        const titel = k === heute ? "Heute" : k === gestern ? "Gestern"
          : d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
        gruppen.set(k, { tag: k, titel, eintraege: [] });
      }
      gruppen.get(k).eintraege.push(e);
    }
    return [...gruppen.values()].sort((a, b) => (a.tag < b.tag ? 1 : a.tag > b.tag ? -1 : 0));
  };

  /** Die Antwort des Nutzers auf einen Befund als Absatz (leer ohne Antwort) – ab 1.24.0 der Stand wie bei „Zu tun“. */
  const antwortText = (a) => {
    const wort = antwortWort(a);
    if (!wort) return "";
    const s = befundStand(a);
    const d = datum(a.zeit);
    return `<p><span class="lbl">Deine Antwort: </span>${esc(s.besteht ? "erledigt" : wort)}${a.notiz && wort !== "Notiz" ? ` – „${esc(a.notiz)}“` : a.notiz ? `: „${esc(a.notiz)}“` : ""}`
      + `${d ? ` (${esc(tagKurz(d))} ${esc(uhr(d))})` : ""}${s.besteht ? " – <b>besteht aber weiterhin.</b>" : ""}</p>`;
  };

  /** Von wann bis wann ein Befund bestand: „04.12. 08:04 – 13:04 · danach nicht mehr festgestellt“. */
  const zeitraumText = (e) => {
    const s = datum(e.seit);
    const b = datum(e.bis);
    if (!s) return "";
    if (!b) return `seit ${tagKurz(s)} ${uhr(s)} · besteht noch`;
    const bis = tagSchluessel(s) === tagSchluessel(b) ? uhr(b) : `${tagKurz(b)} ${uhr(b)}`;
    return `${tagKurz(s)} ${uhr(s)} – ${bis} · ${e.ende === "neu" ? "danach neuer Stand" : "danach nicht mehr festgestellt"}`;
  };

  /** Bereiche in Anzeige-Reihenfolge: auffällige zuerst, innerhalb gleicher Stufe wie geliefert. */
  const ordnen = (bereiche, auswahl, nurAuffaellig) => {
    let liste = (bereiche || []).filter((b) => b.key !== "messung");
    if (Array.isArray(auswahl) && auswahl.length) liste = liste.filter((b) => auswahl.includes(b.key));
    if (nurAuffaellig) liste = liste.filter((b) => (RANG[b.status] ?? 0) >= RANG.hinweis);
    return liste
      .map((b, i) => ({ ...b, _i: i }))
      .sort((a, b) => (RANG[b.status] ?? 0) - (RANG[a.status] ?? 0) || a._i - b._i);
  };

  /** Sehr einfaches Markdown als Ersatz, falls ha-markdown (noch) fehlt: **fett**, Listen, Absätze. */
  const miniMarkdown = (text) => {
    const zeilen = String(text || "").split("\n");
    let html = "";
    let liste = null;
    const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    for (const z of zeilen) {
      const m = z.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
      if (m) {
        const art = /^\s*\d+\./.test(z) ? "ol" : "ul";
        if (liste !== art) {
          if (liste) html += `</${liste}>`;
          html += `<${art}>`;
          liste = art;
        }
        html += `<li>${inline(m[1])}</li>`;
      } else {
        if (liste) {
          html += `</${liste}>`;
          liste = null;
        }
        if (z.trim()) html += `<p>${inline(z)}</p>`;
      }
    }
    if (liste) html += `</${liste}>`;
    return html;
  };

  let markdownWarten = null;
  const markdownBereit = () => {
    if (customElements.get("ha-markdown")) return Promise.resolve(true);
    if (!markdownWarten) {
      markdownWarten = Promise.race([
        customElements.whenDefined("ha-markdown").then(() => true),
        new Promise((r) => setTimeout(() => r(false), 3000)),
      ]);
    }
    return markdownWarten;
  };

  const STIL = `
    :host { display: block; }
    ha-card { padding: 12px 14px 14px; }
    .kopf { display: flex; align-items: center; gap: 10px; }
    .kopf ha-icon.status { --mdc-icon-size: 34px; }
    .kopf .text { flex: 1; min-width: 0; }
    .kopf .titel { font-size: 1.15em; font-weight: 600; }
    .kopf .zus { color: var(--secondary-text-color); font-size: 0.92em; line-height: 1.35; }
    .kopf .stand { color: var(--secondary-text-color); font-size: 0.8em; margin-top: 2px; }
    button.icon { background: none; border: none; color: var(--secondary-text-color); cursor: pointer; padding: 6px; border-radius: 50%; }
    button.icon:hover { background: var(--secondary-background-color); }
    button.icon.dreht ha-icon { animation: drehen 1s linear infinite; }
    @keyframes drehen { to { transform: rotate(360deg); } }
    details { border-top: 1px solid var(--divider-color); }
    details.bereich > summary { display: flex; align-items: center; gap: 10px; padding: 10px 2px; cursor: pointer; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    details.bereich > summary .name { font-weight: 500; }
    details.bereich > summary .unter { display: block; color: var(--secondary-text-color); font-size: 0.85em; font-weight: 400;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    details.bereich > summary .mitte { flex: 1; min-width: 0; }
    .chip { font-size: 0.75em; padding: 2px 8px; border-radius: 10px; color: #fff; white-space: nowrap; }
    .chips { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; flex: none; }
    .pfeil { transition: transform 0.2s; color: var(--secondary-text-color); }
    details[open] > summary .pfeil { transform: rotate(180deg); }
    details > summary > ha-icon.pfeil { display: none; } /* ab 1.26.0: der Doppelpfeil kommt vom Baustein PebsKlappen */
    summary > .hk-knopf { margin: -9px 0; }
    .inhalt { padding: 0 2px 10px 34px; }
    .cop-verlauf { margin: 10px 0; max-width: 640px; }
    .cop-titel { font-weight: 600; margin-bottom: 4px; }
    .cop-verlauf svg { display: block; width: 100%; height: auto; touch-action: pan-y; cursor: crosshair; }
    .cop-verlauf svg text { font-size: 9px; fill: var(--secondary-text-color); }
    .cop-verlauf .gitter, .cop-verlauf .tag { stroke: var(--divider-color, #ddd); stroke-width: 0.6; }
    .cop-verlauf .faden { stroke: var(--primary-text-color); stroke-width: 0.8; }
    .cop-verlauf .ring { stroke: var(--card-background-color, #fff); stroke-width: 1; }
    .cop-legende { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 0.8em; color: var(--secondary-text-color); }
    .cop-legende i { display: inline-block; width: 10px; height: 10px; border-radius: 5px; margin-right: 5px; }
    .cop-wert { font-size: 0.85em; min-height: 2.6em; margin-top: 4px; }
    .cop-verlauf summary { cursor: pointer; font-size: 0.85em; color: var(--primary-color); }
    .kennzahlen { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; margin: 2px 0 8px; }
    .kz { background: var(--secondary-background-color); border-radius: 8px; padding: 6px 8px; }
    .kz .n { font-size: 0.75em; color: var(--secondary-text-color); }
    .kz .w { font-weight: 600; }
    .kz .v { font-size: 0.72em; color: var(--secondary-text-color); }
    .kz.mit-aus { position: relative; }
    .kz.mit-aus .n { padding-right: 20px; }
    button.kz-aus { position: absolute; top: 2px; right: 2px; display: flex; padding: 3px; border: none; border-radius: 50%;
      background: none; color: var(--secondary-text-color); opacity: 0.6; cursor: pointer; }
    button.kz-aus:hover { opacity: 1; background: var(--card-background-color, #fff); }
    button.kz-aus ha-icon { --mdc-icon-size: 16px; }
    .knoepfe button.leise { border-color: var(--divider-color); color: var(--secondary-text-color); }
    .aus-zeile { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
    .aus-zeile .t { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .aus-zeile .wann { display: block; font-size: 0.78em; color: var(--secondary-text-color); }
    .aus-zeile .knoepfe { margin: 0; flex: none; }
    details.befund { border: none; margin: 4px 0; }
    .g-zahl { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; font-size: 12px; font-weight: 600; line-height: 1; letter-spacing: 0; flex: none; background: var(--accent-color, #ff9800); color: var(--text-accent-color, #fff); }
      .g-zahl.grau { background: color-mix(in srgb, var(--secondary-text-color, #727272) 20%, transparent); color: var(--primary-text-color, #212121); }
      .g-summe { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 10px 0; font-size: 14px; } .g-gesamt { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; } .g-plus { color: var(--secondary-text-color); }
      .g-chip { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 13px; cursor: pointer; color: var(--primary-text-color); background: color-mix(in srgb, var(--f, var(--primary-color)) 13%, var(--card-background-color, #fff)); border: 1px solid color-mix(in srgb, var(--f, var(--primary-color)) 40%, transparent); border-radius: 18px; padding: 5px 10px; }
      .g-chip ha-icon { --mdc-icon-size: 18px; color: var(--f, var(--primary-color)); }
      .g-bereich { background: color-mix(in srgb, var(--f, var(--primary-color)) 13%, var(--card-background-color, #fff)); border: 1px solid color-mix(in srgb, var(--f, var(--primary-color)) 40%, transparent); border-left: 6px solid var(--f, var(--primary-color)); border-radius: 12px; padding: 10px 12px; margin: 18px 0; }
      .g-bereich > h3, .g-bereich > h4 { display: flex; align-items: center; gap: 8px; font-size: 16px; margin: 0 0 8px; } .g-bereich > h3 ha-icon, .g-bereich > h4 ha-icon { --mdc-icon-size: 21px; color: var(--f, var(--primary-color)); flex: none; }
    details.bereich.mit-zahl { background: color-mix(in srgb, var(--f) 9%, transparent); border: 1px solid color-mix(in srgb, var(--f) 40%, transparent); border-left: 6px solid var(--f); border-radius: 12px; padding: 0 8px; margin: 10px 0; }
    details.befund.zaehlt { background: var(--card-background-color, #fff); border: 1px solid color-mix(in srgb, var(--f) 45%, transparent); border-left: 4px solid var(--f); border-radius: 10px; padding: 2px 8px; }
    details.befund > summary { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: flex-start; cursor: pointer; list-style: none; padding: 4px 0; }
    details.befund > summary ha-icon { --mdc-icon-size: 20px; flex: none; }
    details.befund > summary .t { flex: 1 1 150px; min-width: 0; overflow-wrap: anywhere; } /* ab 1.31.0: am Handy rutscht der Titel unter Stufe und Datum, statt den Betrag aus dem Bild zu schieben */
    .befund .koerper { padding: 2px 0 6px 28px; font-size: 0.92em; line-height: 1.4; }
    .befund .koerper p { margin: 4px 0; }
    .befund .koerper .lbl { font-weight: 600; }
    details.befund > summary .euro { margin-left: auto; font-size: 0.8em; color: var(--secondary-text-color); white-space: nowrap; padding-top: 2px; }
    details.befund > summary .sym { position: relative; flex: none; display: inline-flex; }
    details.befund > summary .w-punkt { position: absolute; right: -4px; bottom: -3px; width: 9px; height: 9px; border-radius: 50%;
      border: 2px solid var(--card-background-color, #fff); }
    details.befund > summary .w-punkt.w-i { width: 11px; height: 11px; right: -5px; bottom: -4px; background: var(--info-color, #039be5); color: #fff;
      font: italic 700 9px/11px Georgia, "Times New Roman", serif; text-align: center; }
    details.befund > summary .euro.w-gut { color: var(--success-color, #43a047); font-weight: 600; }
    details.befund > summary .euro.w-schlecht { color: var(--error-color, #db4437); }
    details.befund > summary .seit { flex: none; font-size: 0.8em; color: var(--secondary-text-color); white-space: nowrap; padding-top: 2px;
      font-variant-numeric: tabular-nums; min-width: 3.1em; }
    /* ab 1.28.0: ein aufgeklappter Befund ist eingerahmt; innen trennen Linien Information, Entscheidung und Frage an Claude */
    details.befund[open] { border: 1px solid color-mix(in srgb, var(--primary-text-color) 28%, transparent); border-radius: 10px; padding: 2px 8px 4px;
      margin: 8px 0; background: var(--card-background-color, #fff); }
    details.befund.zaehlt[open] { border-color: color-mix(in srgb, var(--f) 45%, transparent); border-left: 4px solid var(--f); }
    .befund .koerper .abschnitt { margin: 10px 0 0; padding-top: 8px; border-top: 2px solid color-mix(in srgb, var(--primary-text-color) 18%, transparent); }
    .befund .koerper .ab-titel { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 0.85em; text-transform: none;
      color: var(--secondary-text-color); margin-bottom: 6px; }
    .befund .koerper .ab-titel ha-icon { --mdc-icon-size: 16px; }
    .befund .koerper .wissen { display: flex; gap: 6px; align-items: flex-start; padding: 5px 8px; border-radius: 8px;
      background: color-mix(in srgb, var(--info-color, #039be5) 10%, transparent); border: 1px solid color-mix(in srgb, var(--info-color, #039be5) 40%, transparent); }
    .befund .koerper .wissen ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--info-color, #039be5); }
    .befund .koerper .seit-lang { color: var(--secondary-text-color); font-size: 0.85em; }
    .befund .wann { display: block; font-size: 0.78em; color: var(--secondary-text-color); }
    .verlauf .tag { font-weight: 600; font-size: 0.85em; margin: 12px 0 2px; color: var(--secondary-text-color); }
    .verlauf .fuss { color: var(--secondary-text-color); font-size: 0.8em; }
    .filter { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 6px; }
    .filter button { display: flex; align-items: center; border: 1px solid var(--divider-color); border-radius: 14px; background: none;
      color: var(--primary-text-color); padding: 3px 10px; cursor: pointer; font: inherit; font-size: 0.85em; }
    .filter button.an { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
    .filter button ha-icon { --mdc-icon-size: 16px; }
    .marke { font-size: 0.75em; padding: 1px 7px; border-radius: 10px; color: #fff; background: var(--success-color, #43a047);
      white-space: nowrap; align-self: center; }
    details.befund > summary .marke.stufe-marke { align-self: flex-start; margin-top: 2px; }
    .antwort { margin: 8px 0 4px; }
    .antwort textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 0.92em; padding: 6px 8px; border-radius: 8px;
      border: 1px solid var(--divider-color); background: var(--card-background-color, #fff); color: var(--primary-text-color);
      resize: vertical; }
    .knoepfe.klein { margin: 6px 0 4px; gap: 6px; }
    .knoepfe.klein button { padding: 3px 10px; font-size: 0.85em; }
    .knoepfe.klein button ha-icon { --mdc-icon-size: 16px; }
    .knoepfe label.knopf { display: flex; align-items: center; gap: 4px; border: 1px solid var(--primary-color); border-radius: 18px;
      padding: 3px 10px; color: var(--primary-color); cursor: pointer; font-size: 0.85em; }
    .knoepfe label.knopf ha-icon { --mdc-icon-size: 16px; }
    details.geraet { margin: 4px 0; border-top: 1px solid var(--divider-color); }
    details.geraet > summary { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; list-style: none; padding: 6px 0; }
    details.geraet > summary .t { flex: 1; font-weight: 500; }
    details.geraet > summary .euro { font-size: 0.8em; color: var(--secondary-text-color); text-align: right; }
    .geraet .koerper { padding: 0 0 8px; font-size: 0.92em; }
    .feld { display: block; margin: 6px 0; }
    .feld span { display: block; font-size: 0.8em; color: var(--secondary-text-color); margin-bottom: 2px; }
    .feld input { width: 100%; box-sizing: border-box; font: inherit; padding: 6px 8px; border-radius: 8px;
      border: 1px solid var(--divider-color); background: var(--card-background-color, #fff); color: var(--primary-text-color); }
    .pebs-zb { overflow: auto; max-width: 100%; max-height: 75vh; touch-action: pan-x pan-y; -webkit-overflow-scrolling: touch; }
    img.typenschild { display: block; max-width: 100%; max-height: 280px; border-radius: 8px; margin: 4px 0 8px; }
    .befund .quelle { color: var(--secondary-text-color); font-size: 0.8em; }
    /* Befunde abhaken (ab 1.24.0) – wie „Zu tun“ im peBs Assistenten */
    button.h-haken { flex: none; border: 0; background: none; cursor: pointer; padding: 0; margin: 0 -2px 0 -2px; color: var(--secondary-text-color); line-height: 0; }
    button.h-haken.an { color: var(--success-color, #43a047); } button.h-haken.an.ohne-tun { color: var(--secondary-text-color); }
    details.befund.zu > summary .t, details.befund.zurueck > summary .t { color: var(--secondary-text-color); }
    details.befund.zu:not(.ohne-tun) > summary .t { text-decoration: line-through; } details.befund.ohne-tun > summary .t { font-style: italic; }
    .h-chips { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 4px; max-width: 48%; padding-top: 1px; }
    .h-chip { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; border-radius: 10px; padding: 0 7px; border: 1px solid var(--divider-color); color: var(--secondary-text-color); white-space: nowrap; line-height: 18px; }
    details.befund > summary .h-chip ha-icon { --mdc-icon-size: 13px; }
    .h-chip.gut { color: var(--success-color, #43a047); border-color: color-mix(in srgb, var(--success-color, #43a047) 50%, transparent); }
    .h-chip.spaeter { color: var(--primary-color); border-color: color-mix(in srgb, var(--primary-color) 50%, transparent); }
    .h-chip.wieder { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); font-weight: 600; }
    .h-chip.st-zu_pruefen { color: color-mix(in srgb, var(--warning-color, #ffa600) 70%, var(--primary-text-color, #212121)); border-color: color-mix(in srgb, var(--warning-color, #ffa600) 60%, transparent); font-weight: 600; }
    .h-chip.st-zu_klaeren { color: color-mix(in srgb, #e65100 75%, var(--primary-text-color, #212121)); border-color: color-mix(in srgb, #e65100 60%, transparent); font-weight: 600; }
    .h-chip.st-wartet { color: var(--primary-color); border-color: color-mix(in srgb, var(--primary-color) 60%, transparent); font-weight: 600; }
    /* Auswahl „Stand“ (ab 1.31.0): Knopf und Liste wie „Gerätekategorie“ in peBs Geräteverwaltung */
    .h-wahl { display: grid; gap: 4px; margin: 0 0 6px; } .h-wahl .lbl { font-size: 0.85em; font-weight: 400; color: var(--secondary-text-color); }
    .h-wahl .h-link { justify-self: start; }
    button.kat-knopf { display:flex; align-items:center; gap:6px; width:100%; box-sizing:border-box; font:inherit; text-align:left; padding:7px 9px; border-radius:10px; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); cursor:pointer; }
    .kat-knopf span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .kat-knopf ha-icon { --mdc-icon-size:18px; flex:none; color: var(--secondary-text-color); }
    .suche-box { border:1px solid var(--divider-color); border-radius:12px; padding:8px 10px; margin:0 0 8px; background:var(--secondary-background-color, rgba(127,127,127,.04)); }
    .such { display:flex; gap:6px; align-items:center; flex-wrap:wrap; width:100%; }
    .such input { flex:1 1 180px; min-width:0; font:inherit; font-size:.88rem; padding:7px 9px; border-radius:10px; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); box-sizing:border-box; }
    .zu-liste { max-height:min(70vh, 560px); overflow-y:auto; overscroll-behavior:contain; margin-top:6px; }
    button.zu-treffer { display:block; width:100%; box-sizing:border-box; text-align:left; font:inherit; font-size:.86rem; color:inherit; background:none; border:0; border-top:1px solid var(--divider-color); padding:9px 8px; cursor:pointer; overflow-wrap:anywhere; }
    button.zu-treffer b { display:block; font-weight:500; }
    button.zu-treffer.an { background:rgba(37,125,224,.12); }
    button.zu-treffer:hover { background:rgba(127,127,127,.12); }
    .zu-gruppe { font-size:.72rem; letter-spacing:.04em; text-transform:uppercase; color:var(--secondary-text-color); padding:8px 8px 3px; }
    .zu-gruppe + button.zu-treffer { border-top:0; }
    .zu-hinweis { font-size:.78rem; color:var(--secondary-text-color); padding:6px 8px 0; border-top:1px solid var(--divider-color); margin-top:4px; }
    .st-knopf.st-zu_pruefen span { color: color-mix(in srgb, var(--warning-color, #ffa600) 70%, var(--primary-text-color, #212121)); font-weight: 600; }
    .st-knopf.st-zu_klaeren span { color: color-mix(in srgb, #e65100 75%, var(--primary-text-color, #212121)); font-weight: 600; }
    .st-knopf.st-wartet span, .st-knopf.st-spaeter span { color: var(--primary-color); font-weight: 600; }
    .st-knopf.st-erledigt span { color: var(--success-color, #43a047); }
    button.h-link { border: 0; background: none; padding: 0; font: inherit; font-size: 0.9em; color: var(--primary-color); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
    .spaeter-form { display: grid; gap: 6px; margin: 4px 0 8px; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--primary-color) 45%, transparent); border-radius: 10px; background: var(--card-background-color, #fff); }
    .spaeter-form .sf-text { font-size: 0.9em; color: var(--secondary-text-color); } .spaeter-form .sf-text ha-icon { --mdc-icon-size: 16px; margin-right: 4px; vertical-align: -3px; }
    .spaeter-form .knoepfe { margin: 0; } .spaeter-form button small { opacity: .85; font-weight: 400; margin-left: 2px; }
    .sf-zeile { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; } .sf-zeile input { font: inherit; padding: 4px 6px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color, #fff); color: var(--primary-text-color); }
    .aufklapp { border: 0; font: inherit; cursor: pointer; display: flex; align-items: center; }
    .aufklapp.bereich { width: 100%; box-sizing: border-box; margin: 12px 0 6px; padding: 6px 10px; border-radius: 8px; gap: 8px; background: color-mix(in srgb, var(--primary-text-color, #212121) 6%, transparent); color: var(--secondary-text-color); font-size: 14px; font-weight: 600; text-align: left; }
    .aufklapp.bereich ha-icon { --mdc-icon-size: 18px; color: var(--secondary-text-color); flex: none; }
    .aufklapp .ek-text { min-width: 0; display: inline-flex; align-items: center; gap: 6px; }
    .aufklapp.fuss-knopf { width: 100%; box-sizing: border-box; justify-content: flex-end; gap: 2px; margin: 8px 0 12px; padding: 6px 10px; border-radius: 8px; background: color-mix(in srgb, var(--primary-text-color, #212121) 6%, transparent); color: var(--secondary-text-color); font-size: 12px; font-weight: 600; }
    .aufklapp.fuss-knopf ha-icon { --mdc-icon-size: 18px; flex: none; }
    .h-meldung { position: sticky; top: 8px; z-index: 3; margin: 6px 0; padding: 8px 12px; border-radius: 10px; font-size: 0.9em; background: var(--card-background-color, #fff); border: 1px solid color-mix(in srgb, var(--primary-color) 45%, transparent); box-shadow: 0 2px 6px rgba(0, 0, 0, .12); }
    .h-meldung-knopf { font-weight: 600; margin-left: 6px; } .h-meldung-knopf ha-icon { --mdc-icon-size: 15px; vertical-align: -2px; margin-right: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88em; margin: 4px 0 8px; }
    th, td { text-align: left; padding: 3px 4px; border-bottom: 1px solid var(--divider-color); vertical-align: top; }
    th { color: var(--secondary-text-color); font-weight: 500; }
    .punkt { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 4px; }
    .messung { border-top: 1px solid var(--divider-color); padding-top: 10px; margin-top: 2px; }
    .messung .mt { display: flex; align-items: center; gap: 8px; font-weight: 600; }
    .balken { height: 8px; background: var(--secondary-background-color); border-radius: 4px; overflow: hidden; margin: 8px 0; }
    .balken > div { height: 100%; background: var(--primary-color); }
    .anleitung { font-size: 0.92em; line-height: 1.45; }
    .knoepfe { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0 4px; }
    .knoepfe button { display: flex; align-items: center; gap: 4px; border: 1px solid var(--primary-color); border-radius: 18px;
      padding: 6px 14px; background: none; color: var(--primary-color); cursor: pointer; font: inherit; }
    .knoepfe button.haupt { background: var(--primary-color); color: var(--text-primary-color, #fff); }
    .knoepfe button.gefahr { border-color: var(--error-color, #db4437); color: var(--error-color, #db4437); }
    .meldung { font-size: 0.85em; color: var(--secondary-text-color); }
    details.hilfe { margin: 6px 0; }
    details.hilfe > summary { cursor: pointer; color: var(--primary-color); font-size: 0.9em; padding: 4px 0; list-style: none; }
    table.punkte td:first-child { width: 60%; }
    .leer { color: var(--secondary-text-color); padding: 8px 2px; }
    /* Mess-Solltemperatur als Kachel (nur_messtemperatur) – angelehnt an die Kachel-Karte von Home Assistant */
    ha-card.kachel { padding: 0; overflow: hidden; }
    .kachel .leer { padding: 12px; }
    .mt-kopf { display: flex; align-items: center; gap: 10px; padding: 10px; }
    .mt-symbol { flex: none; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; padding: 0;
      border: none; border-radius: 50%; background: none; color: var(--state-icon-color, #44739e); cursor: pointer; }
    .mt-symbol ha-icon { --mdc-icon-size: 24px; }
    .mt-text { flex: 1; min-width: 0; }
    .mt-name { font-size: var(--ha-font-size-m, 14px); font-weight: 500; line-height: 20px; letter-spacing: 0.1px; cursor: pointer;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mt-wert { display: flex; align-items: center; font-size: var(--ha-font-size-s, 12px); line-height: 16px; letter-spacing: 0.4px; }
    button.frage { display: inline-flex; flex: none; padding: 6px; margin: -6px 0 -6px 2px; border: none; border-radius: 50%;
      background: none; color: var(--secondary-text-color); cursor: pointer; }
    button.frage:hover { background: var(--secondary-background-color); }
    button.frage.an { color: var(--primary-color); }
    button.frage ha-icon { --mdc-icon-size: 18px; }
    .mt-hilfe { margin: 0 12px 10px; padding: 8px 12px; border-radius: 10px; background: var(--secondary-background-color);
      font-size: 0.9em; line-height: 1.45; }
    .mt-hilfe p { margin: 4px 0; }
    .mt-hilfe ul { margin: 4px 0; padding-left: 18px; }
    .mt-hilfe li { margin: 3px 0; }
    /* Kleines Fragezeichen am Abschnitt (gleich in allen peBs-Karten mit Abschnitts-Erklärungen) */
    .hk-knopf { flex: none; align-self: center; width: 40px; height: 40px; margin: -9px -8px -9px auto; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--success-color, #43a047); cursor: pointer; display: inline-grid; place-items: center; font: inherit; vertical-align: middle; }
    .hk-knopf ha-icon, h2 .hk-knopf ha-icon, h3 .hk-knopf ha-icon, h4 .hk-knopf ha-icon { --mdc-icon-size: 22px; color: var(--success-color, #43a047); }
    .hk-knopf:hover, .hk-knopf:focus-visible { background: color-mix(in srgb, var(--success-color, #43a047) 18%, transparent); outline: none; }
    .hk-kopf { display: flex; align-items: center; gap: 6px; }
    .hk-text { margin: 6px 0 8px; border: 2px solid var(--success-color, #43a047); border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--success-color, #43a047) 9%, var(--card-background-color, #fff)); font-weight: 400; text-align: left; }
    .hk-text[hidden] { display: none; }
    .hk-inhalt { padding: 8px 12px; font-size: 13px; line-height: 1.45; color: var(--primary-text-color); }
    .hk-inhalt ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; } .hk-inhalt p { margin: 6px 0 0; } .hk-inhalt b { font-weight: 600; }
    .hk-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--success-color, #43a047); color: #fff; font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
    .hk-zu ha-icon { color: #fff; --mdc-icon-size: 16px; }
    details.pebs-hilfe { border: 1px dashed var(--divider-color); border-radius: 10px; padding: 6px 10px; margin: 6px 0; }
    details.pebs-hilfe > summary { cursor: pointer; list-style: none; display: flex; gap: 6px; align-items: center; color: var(--primary-color); font-size: 0.9em; font-weight: 500; }
    details.pebs-hilfe > summary ha-icon { --mdc-icon-size: 18px; flex: none; }
    .pebs-hilfe-text { font-size: 0.88em; line-height: 1.45; padding-top: 6px; color: var(--primary-text-color); }
    .pebs-hilfe-text ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
    .pebs-hilfe-text p { margin: 6px 0 0; }
    .pebs-hilfe-text b { font-weight: 600; }
    .mt-steuer { position: relative; display: flex; align-items: center; justify-content: space-between; height: 42px;
      margin: 0 12px 12px; border-radius: 12px; overflow: hidden; }
    .mt-steuer::before { content: ""; position: absolute; inset: 0; background: var(--disabled-color, #bdbdbd); opacity: 0.2;
      pointer-events: none; }
    .mt-steuer button { position: relative; width: 48px; height: 100%; display: flex; align-items: center; justify-content: center;
      border: none; background: none; color: var(--primary-text-color); cursor: pointer; }
    .mt-steuer button:disabled { color: var(--disabled-text-color, #bdbdbd); cursor: default; }
    .mt-steuer button ha-icon { --mdc-icon-size: 20px; }
    .mt-zahl { position: relative; font-size: var(--ha-font-size-m, 14px); font-weight: 500; }
    /* Rückfragen an Claude */
    .pebs-claude-zahl { display:inline-flex; align-items:center; justify-content:center; gap:2px; box-sizing:border-box;
      min-width:20px; height:20px; padding:0 6px 0 4px; margin-inline-start:6px; border-radius:10px; font-size:12px; font-weight:600; line-height:1;
      letter-spacing:0; vertical-align:middle; flex:none; white-space:nowrap; align-self:center; background:var(--accent-color, #ff9800); color:var(--text-accent-color, #fff); }
    .pebs-claude-zahl ha-icon { --mdc-icon-size:13px; width:13px; height:13px; display:inline-flex; flex:none; margin:0; color:inherit; }
    .rf-status { font-size: 0.85em; color: var(--secondary-text-color); margin: 4px 0 6px; line-height: 1.4; }
    .warn { color: var(--warning-color, #ef6c00); }
    .gruen { color: var(--success-color, #43a047); }
    .auftraege { margin: 6px 0; }
    .auftrag { border: 1px solid var(--divider-color); border-radius: 10px; padding: 6px 10px; margin: 6px 0; font-size: 0.92em;
      line-height: 1.4; background: var(--card-background-color, #fff); }
    .auftrag.neu { border-color: #0aac23; box-shadow: 0 0 0 1px #0aac23 inset; }
    .auftrag.fehler { border-color: var(--warning-color, #ef6c00); }
    .auftrag .bezug { font-size: 0.85em; color: var(--secondary-text-color); margin-bottom: 4px; }
    .auftrag a, .quellen a { color: var(--primary-color); cursor: pointer; text-decoration: underline; }
    .auftrag .q, .a-antwort, .vorschlag { display: flex; gap: 8px; align-items: flex-start; }
    .auftrag .q > div, .a-antwort > div, .vorschlag > div { min-width: 0; flex: 1; overflow-wrap: anywhere; }
    .auftrag ha-icon { --mdc-icon-size: 18px; color: var(--secondary-text-color); flex: none; margin-top: 1px; }
    .auftrag .klein { font-size: 0.85em; color: var(--secondary-text-color); }
    .auftrag .klein.gruen, .auftrag b.gruen { color: var(--success-color, #43a047); }
    .a-antwort { margin-top: 6px; padding-top: 6px; border-top: 1px dashed var(--divider-color); }
    .a-antwort > ha-icon { color: var(--primary-color); }
    .quellen { font-size: 0.85em; color: var(--secondary-text-color); margin-top: 4px; }
    .vorschlag { margin-top: 6px; background: var(--secondary-background-color); border-radius: 8px; padding: 6px 8px; }
    .vorschlag > ha-icon { color: #f18a59; }
    .vorschlag .knoepfe { margin: 4px 0 0; }
    .auftrag .knoepfe button ha-icon { color: inherit; margin: 0; }
    .knoepfe button.rechts { margin-left: auto; }
    .knoepfe button.erledigt-knopf { color: var(--success-color, #43a047); border-color: var(--success-color, #43a047); }
    .a-aufgabe { display: flex; gap: 4px; align-items: center; margin-top: 6px; }
    .auftrag .a-aufgabe ha-icon { --mdc-icon-size: 15px; color: var(--primary-color); margin: 0; }
    .auftrag .a-aufgabe > ha-icon, .auftrag .a-aufgabe > .knoepfe { flex: none; margin: 0; }
    .auftrag .a-aufgabe > span:not(.knoepfe) { flex: 1; min-width: 0; }
    .auftrag .a-aufgabe button { white-space: nowrap; }
    details.rueckfrage { border: none; margin: 2px 0 4px; }
    details.rueckfrage > summary { cursor: pointer; list-style: none; color: var(--primary-color); font-size: 0.88em; padding: 4px 0; }
    details.rueckfrage > summary ha-icon { --mdc-icon-size: 16px; vertical-align: -3px; }
    .rf-form { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 2px; }
    .rf-form textarea { width: 100%; box-sizing: border-box; min-height: 48px; font: inherit; font-size: 0.92em; padding: 6px 8px;
      border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color, #fff);
      color: var(--primary-text-color); resize: vertical; }
    .rf-zeile { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .knoepfe.rf-zeile { margin: 0; }
    .rf-zeile select { flex: 1 1 200px; min-width: 0; font: inherit; font-size: 0.9em; padding: 5px 8px; border-radius: 8px;
      border: 1px solid var(--divider-color); background: var(--card-background-color, #fff); color: var(--primary-text-color); }
    details.rf-aeltere { border: none; }
    details.rf-aeltere > summary { cursor: pointer; list-style: none; color: var(--secondary-text-color); font-size: 0.85em; padding: 6px 0; }
    .rf-meldung { font-size: 0.85em; color: var(--primary-color); margin: 4px 0; }
    .rf-antwort { margin: 4px 0 4px 22px; padding-left: 8px; border-left: 2px solid var(--primary-color); } .rf-antwort > .klein { opacity: .8; }
  `;

  // ------------------------------------------------------------------ Position halten (gleich in allen peBs-Karten)
  // Was man antippt, bleibt beim Neuzeichnen der Karte genau an seiner Stelle auf dem Bildschirm – auch wenn sie kurz
  // nachlädt (solange hält die Karte ihre Höhe). Verschwindet es (z. B. ein erledigter Eintrag), rückt das Nächste an
  // seine Stelle. Zeichnet die Karte ohne Tippen neu (neue Daten), bleibt stehen, was oben im Bild ist. Rollt man selbst
  // (Wischen, Mausrad, Tasten), tippt man außerhalb der Karte oder ändert sich die Größe des Bildes (Tastatur auf dem
  // Handy), hält der Baustein nichts mehr fest; Elemente in einem Fenster über der Seite hält er nie. Von selbst rollt
  // eine Karte nie mehr ganz nach oben: PebsPosition.zeigen(el) bringt Aufgeklapptes nur so weit ins Bild, dass sein
  // Anfang zu sehen ist ({ ganz: true }: das ganze Element, wenn es passt); nur Sprünge aus einer anderen Karte dürfen
  // mit { oben: true } an den oberen Rand. Erkannt werden Elemente am Merkmal (data-…, id, name, for, href; sonst Tag und
  // Klassen) und ihrer Nummer darunter – so übersteht der Halt das Neuzeichnen (innerHTML).
  // „Weitere zeigen“ (Attribut data-pebs-weiter am Knopf, bei Umschaltern nur im zugeklappten Zustand): gehalten wird,
  // was über dem Knopf steht, nicht der Knopf oder das Nächste – neue Zeilen wachsen nach unten, die Ansicht bleibt stehen.
  // Einbinden: PebsPosition.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
  class PebsPosition {
    static anbinden(wurzel) {
      if (!wurzel || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return null;
      let p = PebsPosition.gebunden.get(wurzel);
      if (!p) {
        try {
          p = new PebsPosition(wurzel);
        } catch (_e) {
          return null; // Tests ohne echtes DOM: ohne Halt
        }
        PebsPosition.gebunden.set(wurzel, p);
      }
      return p;
    }

    // Element ins Bild bringen, ohne zu springen: nur wenn sein Anfang nicht zu sehen ist, und nur so weit wie nötig.
    static zeigen(el, { oben = false, ganz = false, glatt = true } = {}) {
      if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") return;
      for (const w of [el.shadowRoot, el.getRootNode?.()]) {
        const p = w && PebsPosition.gebunden.get(w);
        if (!p) continue;
        p.loslassen(); // die Karte will selbst dorthin – nichts mehr festhalten …
        p.frei = Date.now() + 1200; // … auch nicht beim gleich folgenden Neuzeichnen
      }
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return;
      const kopf = PebsPosition.kopf(el);
      const hoehe = window.innerHeight || document.documentElement.clientHeight || 0;
      let dy = 0;
      if (oben || r.top < kopf) dy = r.top - kopf - 8;
      else {
        // so viel vom Anfang soll zu sehen sein: ein Drittel des Bildes – mit ganz das ganze Element, wenn es passt
        const passt = ganz && r.height <= hoehe - kopf - 16;
        const anfang = passt ? r.height : Math.min(r.height, Math.max(80, (hoehe - kopf) * 0.33));
        if (r.top + anfang > hoehe) dy = Math.min(r.top + anfang - hoehe + 8, r.top - kopf - 8);
      }
      if (Math.abs(dy) >= 1) PebsPosition.rollen(el, dy, glatt);
    }

    // Unterkante der Kopfleiste von Home Assistant (Titel und Tabs) – darunter beginnt das Sichtbare
    static kopf(start) {
      let n = start;
      for (let i = 0; i < 40 && n; i += 1) {
        const host = n.getRootNode?.()?.host;
        if (!host) break;
        if (host.localName === "hui-root") {
          const r = host.shadowRoot?.querySelector(".header")?.getBoundingClientRect();
          if (r) return r.height > 0 ? Math.max(0, r.bottom) : 0;
          break;
        }
        n = host;
      }
      try {
        const h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height"));
        return Number.isFinite(h) && h > 0 ? h : 56;
      } catch (_e) {
        return 56;
      }
    }

    // Der Bereich, in dem die Karte rollt (in Home Assistant meist die ganze Seite)
    static rollbar(start) {
      for (let n = start; n;) {
        n = n.assignedSlot || n.parentElement || n.parentNode?.host || null;
        if (!n || n === document.body || n === document.documentElement) break;
        let oy = "";
        try {
          oy = getComputedStyle(n).overflowY;
        } catch (_e) {
          oy = "";
        }
        if (["auto", "scroll", "overlay"].includes(oy) && n.scrollHeight > n.clientHeight + 1) return n;
      }
      return document.scrollingElement || document.documentElement;
    }

    // Rollen; gibt den Bereich zurück und wie weit er sich (sofort) bewegt hat
    static rollen(start, dy, glatt = false) {
      const s = PebsPosition.rollbar(start);
      const vorher = s.scrollTop;
      let ruhig = false;
      try {
        ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch (_e) {
        ruhig = false;
      }
      try {
        s.scrollBy({ top: dy, behavior: glatt && !ruhig ? "smooth" : "instant" });
      } catch (_e) {
        s.scrollTop += dy;
      }
      return { s, bewegt: s.scrollTop - vorher };
    }

    // Merkmal eines Elements, das das Neuzeichnen übersteht (leer: keins)
    static merkmal(el) {
      if (!el || el.nodeType !== 1 || !el.attributes) return "";
      const teile = [];
      for (const a of el.attributes) {
        const stark = (a.name.startsWith("data-") && !a.name.startsWith("data-pebs")) ||
          ["id", "name", "for", "href"].includes(a.name);
        if (stark && a.value.length <= 300) teile.push(`[${a.name}="${window.CSS.escape(a.value)}"]`);
      }
      if (teile.length) return el.localName + teile.join("");
      const klassen = [...(el.classList || [])].filter((k) => !/^(auf|zu|offen|aktiv|an|aus|busy|laeuft|neu|gewaehlt|markiert)$/.test(k));
      return klassen.length ? el.localName + klassen.map((k) => `.${window.CSS.escape(k)}`).join("") : "";
    }

    static global() {
      if (PebsPosition.angemeldet) return;
      PebsPosition.angemeldet = true;
      const nutzer = () => {
        const t = Date.now();
        for (const p of PebsPosition.alle) {
          if (!p.wurzel.host?.isConnected) PebsPosition.alle.delete(p); // kommt beim nächsten Tippen wieder dazu
          p.bewegt = t;
          p.loslassen();
        }
      };
      let startY = null;
      window.addEventListener("wheel", nutzer, { passive: true, capture: true });
      window.addEventListener("touchstart", (ev) => { startY = ev.touches?.[0]?.clientY ?? null; }, { passive: true, capture: true });
      window.addEventListener("touchmove", (ev) => {
        const y = ev.touches?.[0]?.clientY;
        if (startY === null || y === undefined || Math.abs(y - startY) > 10) nutzer(); // kleines Zittern beim Tippen zählt nicht
      }, { passive: true, capture: true });
      window.addEventListener("keydown", (ev) => {
        const t = ev.composedPath?.()[0];
        if (t && (t.isContentEditable || ["input", "textarea", "select"].includes(t.localName))) return;
        if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(ev.key)) nutzer();
      }, true);
      // Ein Tipp außerhalb einer Karte (auch auf die Bildlaufleiste) beendet ihren Halt
      window.addEventListener("pointerdown", (ev) => {
        const pfad = ev.composedPath?.() || [];
        for (const p of PebsPosition.alle) if (!pfad.includes(p.wurzel)) p.loslassen();
      }, { passive: true, capture: true });
      // Tastatur auf dem Handy, Drehen, anderes Fenster: das Bild ändert sich – der Browser rollt dann selbst
      window.addEventListener("resize", nutzer, { passive: true });
      window.visualViewport?.addEventListener("resize", nutzer, { passive: true });
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.halt = null; // nach dem Tippen: { kette, seit, ende, max, hoehe }
      this.oben = null; // ohne Tippen: was oben im Bild ist
      this.bewegt = 0;
      this.gerollt = 0;
      this.min = null;
      this.box = null;
      this.uhr = null;
      this.bild = 0;
      this.frei = 0; // bis dahin hält der Baustein nichts fest (die Karte rollt selbst, zeigen)
      const merken = (ev) => this.tippen(ev);
      wurzel.addEventListener("pointerdown", merken, true);
      wurzel.addEventListener("click", merken, true);
      wurzel.addEventListener("change", merken, true);
      wurzel.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") merken(ev); }, true);
      PebsPosition.global();
      this.zeichnenAbfangen();
      this.beob = new MutationObserver(() => this.neu());
      this.beob.observe(wurzel, { childList: true, subtree: true });
    }

    // Zeichnet die Karte alles neu (wurzel.innerHTML = …), ist die neue ha-card einen Moment lang leer. Der Browser
    // rollte dann ganz nach oben. Deshalb vorher die Höhe festhalten; neu() gibt sie wieder frei.
    zeichnenAbfangen() {
      const art = typeof ShadowRoot === "undefined" ? null : Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "innerHTML")
        || Object.getOwnPropertyDescriptor(window.Element?.prototype || {}, "innerHTML");
      if (!art?.set || !(this.wurzel instanceof ShadowRoot)) return;
      const p = this;
      Object.defineProperty(this.wurzel, "innerHTML", {
        configurable: true,
        get() { return art.get.call(this); },
        set(html) {
          const host = this.host;
          if (!p.min && host?.isConnected && host.style) {
            const h = host.getBoundingClientRect().height;
            if (h && PebsPosition.rollbar(host).scrollTop >= 1) {
              p.min = { alt: host.style.minHeight };
              host.style.minHeight = `${Math.round(h)}px`;
            }
          }
          art.set.call(this, html);
        },
      });
    }

    // Die neue ha-card, solange sie ihren Inhalt noch nicht zeigt (Lit zeichnet erst im nächsten Schritt)
    unfertig() {
      const k = this.wurzel.querySelector("ha-card");
      return k?.shadowRoot && !k.shadowRoot.querySelector("slot") ? k : null;
    }

    tippen(ev) {
      const jetzt = Date.now();
      if (ev.type !== "pointerdown" && this.halt && jetzt - this.halt.seit < 800) return; // schon gemerkt
      const host = this.wurzel.host;
      if (!host?.isConnected) return;
      const pfad = ev.composedPath?.() || [];
      const ziel = pfad.find((n) => n?.nodeType === 1 && n.getRootNode?.() === this.wurzel);
      const kette = [];
      for (let el = ziel; el && kette.length < 8; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) kette.push(k);
      }
      // Eindeutige Merkmale (data-…, id) zuerst: Klassen allein treffen nach dem Aufklappen leicht die nächste Zeile
      kette.sort((a, b) => b.sel.includes("[") - a.sel.includes("["));
      const oben = this.obenFinden();
      if (oben) kette.push(oben); // zur Not: was oben im Bild ist
      const weiter = pfad.find((n) => n?.nodeType === 1 && n.hasAttribute?.("data-pebs-weiter"));
      const fest = weiter ? this.darueber(weiter) : null;
      if (fest) kette.splice(0, kette.length, fest);
      if (!kette.length) return;
      PebsPosition.alle.add(this);
      this.anschliessen();
      this.mindestEnde();
      this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
        hoehe: host.getBoundingClientRect().height || 0 };
      this.wecker();
    }

    // Was über einem Knopf „Weitere zeigen“ steht (am Knopf hochsteigen, bis davor etwas mit Merkmal kommt)
    darueber(knopf) {
      for (let n = knopf; n && n.getRootNode?.() === this.wurzel; n = n.parentElement) {
        const oben = n.getBoundingClientRect().top;
        for (let v = n.previousElementSibling; v; v = v.previousElementSibling) {
          const k = v.getBoundingClientRect().bottom <= oben + 1 ? this.eintrag(v) : null;
          if (k) return { ...k, danach: null, davor: null };
        }
      }
      return null;
    }

    eintrag(el) {
      const sel = PebsPosition.merkmal(el);
      if (!sel) return null;
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return null;
      return { sel, nr: this.nummer(el, sel), top: r.top, danach: this.nachbar(el, "nextElementSibling"),
        davor: this.nachbar(el, "previousElementSibling") };
    }

    nachbar(el, richtung) {
      let n = el[richtung];
      for (let i = 0; n && i < 6; i += 1, n = n[richtung]) {
        const sel = PebsPosition.merkmal(n);
        const r = n.getBoundingClientRect();
        if (sel && (r.height || r.width)) return { sel, nr: this.nummer(n, sel), top: r.top };
      }
      return null;
    }

    nummer(el, sel) {
      try {
        return Math.max(0, [...this.wurzel.querySelectorAll(sel)].indexOf(el));
      } catch (_e) {
        return 0;
      }
    }

    finden(sel, nr) {
      try {
        return this.wurzel.querySelectorAll(sel)[nr] || null;
      } catch (_e) {
        return null;
      }
    }

    // Nach dem Neuzeichnen (MutationObserver – noch vor dem nächsten Bild)
    neu(versuch = 0) {
      const jetzt = Date.now();
      if (this.halt && jetzt > this.halt.ende) this.loslassen(false);
      const host = this.wurzel.host;
      if (!host?.isConnected) {
        this.mindestEnde();
        return;
      }
      const karte = versuch < 5 ? this.unfertig() : null;
      if (karte) { // erst messen, wenn die ha-card fertig ist – noch vor dem nächsten Bild, notfalls im nächsten
        const weiter = () => this.neu(versuch + 1);
        if (versuch < 4) Promise.resolve(karte.updateComplete).then(weiter, weiter);
        else requestAnimationFrame(weiter);
        return;
      }
      PebsPosition.alle.add(this);
      this.anschliessen(); // ab jetzt merkt sich der Baustein beim Rollen, was oben im Bild ist
      if (jetzt < this.frei) {
        // die Karte rollt gerade selbst (zeigen) – nichts festhalten
      } else if (this.halt) {
        this.halt.ende = Math.min(this.halt.max, Math.max(this.halt.ende, jetzt + PebsPosition.NACHLAUF));
        this.mindestHalten(); // erst die Höhe halten, dann messen – sonst rollt der Browser schon nach oben
        if (this.halten(this.halt.kette, true)) this.mindestEnde();
        this.wecker();
      } else if (this.oben && jetzt - this.bewegt > 400 && jetzt - this.gerollt > 200) {
        this.halten([this.oben], false); // nicht, während die Seite noch rollt (Schwung nach dem Wischen)
      }
      if (!this.halt) this.mindestEnde();
      this.oben = this.obenFinden();
    }

    halten(kette, tipp) {
      for (const k of kette) {
        let el = this.finden(k.sel, k.nr);
        let soll = k.top;
        if (!el && k.danach) el = this.finden(k.danach.sel, k.danach.nr); // das Nächste rückt an die Stelle
        if (!el && k.davor) {
          el = this.finden(k.davor.sel, k.davor.nr);
          soll = k.davor.top;
        }
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!r.height && !r.width) continue;
        const dy = r.top - soll;
        if (Math.abs(dy) < 1) return true;
        const { s, bewegt } = PebsPosition.rollen(this.wurzel.host, dy, false);
        if (Math.abs(bewegt) >= 1 && Math.abs(el.getBoundingClientRect().top - r.top) < 0.5) {
          // bleibt beim Rollen stehen (z. B. in einem Fenster über der Seite): zurück, das Nächste versuchen
          try {
            s.scrollBy({ top: -bewegt, behavior: "instant" });
          } catch (_e) {
            s.scrollTop -= bewegt;
          }
          continue;
        }
        return true;
      }
      return !tipp;
    }

    // Was oben im Bild ist (nur wenn die Karte oben aus dem Bild ragt)
    obenFinden() {
      const host = this.wurzel.host;
      if (!host?.isConnected || typeof this.wurzel.elementFromPoint !== "function") return null;
      const kopf = PebsPosition.kopf(host);
      const h = host.getBoundingClientRect();
      if (h.top >= kopf || h.bottom <= kopf + 20) return null;
      const x = Math.min(Math.max(h.left + h.width / 2, 1), (window.innerWidth || 1) - 1);
      let el = this.wurzel.elementFromPoint(x, kopf + 12);
      for (; el && el.getRootNode?.() === this.wurzel; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) return k;
      }
      return null;
    }

    anschliessen() {
      const s = PebsPosition.rollbar(this.wurzel.host);
      if (s === this.box) return;
      const auf = s === document.scrollingElement || s === document.documentElement ? window : s;
      if (this.box) (this.box === document.scrollingElement || this.box === document.documentElement ? window : this.box)
        .removeEventListener("scroll", this.beimRollen);
      this.beimRollen = this.beimRollen || (() => {
        this.gerollt = Date.now();
        if (this.bild) return;
        this.bild = requestAnimationFrame(() => {
          this.bild = 0;
          if (!this.halt) this.oben = this.obenFinden();
        });
      });
      auf.addEventListener("scroll", this.beimRollen, { passive: true });
      this.box = s;
    }

    mindestHalten() {
      const host = this.wurzel.host;
      if (this.min || !host?.style || !this.halt?.hoehe) return;
      this.min = { alt: host.style.minHeight };
      host.style.minHeight = `${Math.round(this.halt.hoehe)}px`;
    }

    mindestEnde() {
      const host = this.wurzel.host;
      if (!this.min) return;
      if (host?.style) host.style.minHeight = this.min.alt;
      this.min = null;
    }

    wecker() {
      clearTimeout(this.uhr);
      const h = this.halt;
      if (!h) return;
      this.uhr = setTimeout(() => {
        if (this.halt === h && Date.now() >= h.ende) this.loslassen();
        else if (this.halt === h) this.wecker();
      }, Math.max(50, h.ende - Date.now() + 20));
    }

    loslassen(freigeben = true) {
      this.halt = null;
      clearTimeout(this.uhr);
      if (freigeben) this.mindestEnde();
    }
  }
  PebsPosition.gebunden = new WeakMap();
  PebsPosition.alle = new Set();
  PebsPosition.angemeldet = false;
  PebsPosition.FENSTER = 2500; // so lange nach dem Tippen hält der Baustein fest …
  PebsPosition.NACHLAUF = 1500; // … und nach jedem Neuzeichnen noch so lange (die Antwort des Diensts kommt später) …
  PebsPosition.MAX = 10000; // … höchstens aber so lange

  // ------------------------------------------------------------------ Rückmeldung beim Speichern (gleich in allen peBs-Karten)
  // Der gedrückte Knopf blinkt „Wird gespeichert …“, danach steht dort „✓ Gespeichert“ oder „✗ Nicht gespeichert“ mit dem
  // Grund darunter. Der Zustand hängt am Merkmal des Knopfs (Aktion, Formular, Kennung, Beschriftung) und übersteht so
  // das Neuzeichnen der Karte. arbeit() meldet: false = nicht gespeichert, Text = nicht gespeichert mit Grund,
  // Fehler werfen = nicht gespeichert mit Fehlertext, null = abgebrochen bzw. Rückfrage (keine Anzeige),
  // alles andere = gespeichert.
  class PebsSpeichern {
    constructor(wurzel) {
      this.wurzel = wurzel;
      this.stand = null;
      this.geaendert = new Set();
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsSpeichern.STIL);
        wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
      } catch (e) {
        /* ohne eigenen Stil: nur der Text am Knopf wechselt */
      }
      this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
    }

    static merkmal(knopf) {
      const attr = (el) => [...el.attributes]
        .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name))
        .map((a) => `${a.name}=${a.value}`).join(",");
      const teile = [`${knopf.tagName}[${attr(knopf)}]`];
      const form = knopf.closest("form");
      if (form) {
        teile.push(`form[${attr(form)}]`);
        form.querySelectorAll('input[type="hidden"]').forEach((i) => teile.push(`${i.name}=${i.value}`));
      }
      for (let el = knopf.parentElement; el; el = el.parentElement) {
        const d = el.dataset || {};
        if (el !== form && (d.id || d.key || d.uid)) {
          teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
          break;
        }
      }
      teile.push(knopf._pebsSp ? knopf._pebsSp.text : (knopf.textContent || "").trim());
      return teile.join("|");
    }

    // arbeit ausführen und den Stand am Knopf zeigen; texte: {laeuft, ok, fehler} ersetzt die Standardtexte
    async speichern(knopf, arbeit, texte = {}) {
      if (!knopf || !knopf.isConnected) return arbeit();
      const merkmal = PebsSpeichern.merkmal(knopf);
      if (this.stand && this.stand.merkmal === merkmal && this.stand.phase === "laeuft") return undefined; // läuft schon
      this.beenden();
      const s = {
        merkmal, phase: "laeuft", grund: "",
        texte: { laeuft: "Wird gespeichert …", ok: "✓ Gespeichert", fehler: "✗ Nicht gespeichert", ...texte },
      };
      this.stand = s;
      this.anwenden();
      const beginn = Date.now();
      let ergebnis;
      let grund = "";
      try {
        ergebnis = await arbeit();
      } catch (e) {
        ergebnis = false;
        grund = String(e?.message || e || "");
      }
      if (ergebnis === null && !grund) {
        if (this.stand === s) this.beenden();
        return null;
      }
      if (typeof ergebnis === "string") grund = ergebnis;
      const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
      const rest = 450 - (Date.now() - beginn); // „Wird gespeichert …“ kurz sichtbar lassen
      if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
      if (this.stand !== s) return ergebnis;
      s.phase = ok ? "ok" : "fehler";
      s.grund = ok ? "" : grund;
      this.anwenden();
      clearTimeout(this.uhr);
      this.uhr = setTimeout(() => {
        if (this.stand === s) this.beenden();
      }, ok ? 2500 : 6000);
      return ergebnis;
    }

    anwenden() {
      const s = this.stand;
      if (!s || !this.wurzel) return;
      this.beobachter?.disconnect();
      try {
        for (const k of this.wurzel.querySelectorAll("button")) {
          const merk = k._pebsSp ? k._pebsSp.merkmal : PebsSpeichern.merkmal(k);
          if (merk === s.merkmal) this.zeigen(k, s);
        }
      } finally {
        this.beobachter?.observe(this.wurzel, { childList: true, subtree: true });
      }
    }

    zeigen(k, s) {
      if (!k._pebsSp) {
        k._pebsSp = { merkmal: s.merkmal, html: k.innerHTML, text: (k.textContent || "").trim(), phase: "" };
        this.geaendert.add(k);
      }
      if (k._pebsSp.phase === s.phase) return;
      k._pebsSp.phase = s.phase;
      k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
      k.classList.add(`pebs-sp-${s.phase}`);
      k.textContent = s.texte[s.phase];
      if (s.phase === "laeuft") k.setAttribute("aria-busy", "true");
      else k.removeAttribute("aria-busy");
      // Liegt der Knopf nach dem Neuzeichnen in einem zugeklappten Bereich, steht der Stand an dessen Überschrift
      let zu = null;
      for (let el = k.parentElement; el && el !== this.wurzel; el = el.parentElement) {
        if (el.tagName === "DETAILS" && !el.open) zu = el;
      }
      const ueberschrift = zu && zu.querySelector(":scope > summary");
      k._pebsSpMarke?.remove();
      k._pebsSpMarke = null;
      if (ueberschrift) {
        const m = document.createElement("span");
        m.className = `pebs-sp-marke pebs-sp-${s.phase}`;
        m.textContent = s.texte[s.phase];
        ueberschrift.appendChild(m);
        k._pebsSpMarke = m;
      }
      k._pebsSpGrund?.remove();
      if (s.phase === "fehler" && s.grund) {
        const g = document.createElement("span");
        g.className = "pebs-sp-grund";
        g.setAttribute("role", "alert");
        g.textContent = s.grund;
        if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
        else k.insertAdjacentElement("afterend", g);
        k._pebsSpGrund = g;
      }
    }

    beenden() {
      clearTimeout(this.uhr);
      this.stand = null;
      this.beobachter?.disconnect();
      for (const k of this.geaendert) {
        k._pebsSpGrund?.remove();
        k._pebsSpMarke?.remove();
        if (k.isConnected && k._pebsSp) {
          k.innerHTML = k._pebsSp.html;
          k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
          k.removeAttribute("aria-busy");
        }
        delete k._pebsSp;
        delete k._pebsSpGrund;
        delete k._pebsSpMarke;
      }
      this.geaendert.clear();
    }
  }
  PebsSpeichern.STIL = `
    .pebs-sp-laeuft { pointer-events:none; cursor:progress; animation:pebs-sp-blinken .9s ease-in-out infinite; }
    .pebs-sp-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
    .pebs-sp-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important; }
    .pebs-sp-marke { display:inline-block; margin-left:8px; padding:1px 8px; border-radius:10px; font-size:.78rem; font-weight:600; vertical-align:middle; }
    .pebs-sp-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
    @keyframes pebs-sp-blinken { 50% { opacity:.35; } }
    @media (prefers-reduced-motion: reduce) { .pebs-sp-laeuft { animation:none; opacity:.6; } }
  `;

  // ------------------------------------------------------------------ Animierter Aktualisieren-Knopf (gleich in allen peBs-Karten)
  // Knöpfe, die Daten neu holen, tragen data-pebs-ak. Gedrückt dreht sich das ⟳, ein Lichtstreifen läuft über den Knopf und
  // dort steht „Wird aktualisiert …“; danach steht kurz „Aktualisiert“ mit ✓ (grün) oder „Nicht aktualisiert“ (rot, Grund
  // darunter). Läuft eine Aktualisierung im Hintergrund (Zeitplan, anderes Gerät), setzt die Karte data-pebs-ak="laeuft" –
  // dann dreht sich der Knopf ebenso (ohne ✓ am Ende). Der Zustand hängt am Merkmal des Knopfs (Aktion,
  // Kennung, Beschriftung) und übersteht das Neuzeichnen der Karte; die Drehung läuft dabei ohne Sprung weiter. Eigene
  // Texte: data-pebs-ak-text="Wird eingelesen …|Eingelesen|Nicht eingelesen" am Knopf oder optionen beim Drücken.
  // Einbinden: PebsAktualisieren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  // Drücken: PebsAktualisieren.anbinden(wurzel).aktualisieren(knopf, arbeit, optionen). arbeit() meldet: false = nicht
  // aktualisiert, Text = nicht aktualisiert mit Grund, Fehler werfen = nicht aktualisiert mit Fehlertext, null = abgebrochen
  // (keine Anzeige), alles andere = aktualisiert. optionen: { laeuft, ok, fehler } ersetzt die Texte; warten (ms, Standard
  // 15 s): so lange weiterdrehen, wie die Karte den Knopf danach noch als laufend zeigt.
  class PebsAktualisieren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let a = PebsAktualisieren.gebunden.get(wurzel);
      if (!a) {
        a = new PebsAktualisieren(wurzel);
        PebsAktualisieren.gebunden.set(wurzel, a);
      }
      return a;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.staende = new Map(); // Merkmal → { phase, beginn, texte, grund }
      this.extern = new Map(); // Merkmal → Beginn einer Aktualisierung, die die Karte als laufend zeigt
      this.geaendert = new Set();
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsAktualisieren.STIL);
        wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
      } catch (e) {
        /* ohne eigenen Stil: nur Symbol und Text wechseln */
      }
      this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
      this.anwenden();
    }

    static merkmal(knopf) {
      if (knopf._pebsAk) return knopf._pebsAk.merkmal;
      const attr = (el) => [...el.attributes]
        .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name) && !a.name.startsWith("data-pebs-"))
        .map((a) => `${a.name}=${a.value}`).join(",");
      const teile = [`${knopf.tagName}[${attr(knopf)}]`];
      for (let el = knopf.parentElement; el; el = el.parentElement) {
        const d = el.dataset || {};
        if (d.id || d.key || d.uid) {
          teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
          break;
        }
      }
      teile.push((knopf.textContent || "").trim());
      return teile.join("|");
    }

    static texte(knopf, s) {
      const [laeuft, ok, fehler] = String(knopf.getAttribute("data-pebs-ak-text") || "").split("|");
      const eigen = Object.fromEntries(Object.entries({ laeuft, ok, fehler }).filter(([, t]) => t));
      return { ...PebsAktualisieren.TEXTE, ...eigen, ...(s ? s.texte : {}) };
    }

    // Zeigt die Karte den Knopf (nach dem Neuzeichnen) als laufend?
    laeuftExtern(merkmal) {
      if (typeof this.wurzel.querySelectorAll !== "function") return false;
      return [...this.wurzel.querySelectorAll('[data-pebs-ak="laeuft"]')].some((k) => PebsAktualisieren.merkmal(k) === merkmal);
    }

    // arbeit ausführen und den Stand am Knopf zeigen
    async aktualisieren(knopf, arbeit, optionen = {}) {
      if (!knopf || !knopf.isConnected) return arbeit();
      if (!knopf.hasAttribute("data-pebs-ak")) knopf.setAttribute("data-pebs-ak", "");
      const merkmal = PebsAktualisieren.merkmal(knopf);
      const alt = this.staende.get(merkmal);
      if (alt && alt.phase === "laeuft") return undefined; // läuft schon
      clearTimeout(alt?.uhr);
      const { warten = 15000, ...texte } = optionen || {};
      const s = { merkmal, phase: "laeuft", beginn: this.extern.get(merkmal) ?? Date.now(), grund: "", texte };
      this.staende.set(merkmal, s);
      this.anwenden();
      const start = Date.now();
      let ergebnis;
      let grund = "";
      try {
        ergebnis = await arbeit();
      } catch (e) {
        ergebnis = false;
        grund = String(e?.message || e || "");
      }
      if (ergebnis === null && !grund) {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
        return null;
      }
      if (typeof ergebnis === "string") grund = ergebnis;
      const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
      const rest = 1000 - (Date.now() - start); // mindestens eine Umdrehung – man sieht, dass der Druck ankam
      if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
      // Zeigt die Karte noch „läuft“ (Arbeit im Hintergrund), weiterdrehen, bis sie fertig meldet
      const bis = Date.now() + warten;
      while (ok && this.staende.get(merkmal) === s && Date.now() < bis && this.laeuftExtern(merkmal)) {
        await new Promise((fertig) => setTimeout(fertig, 250));
      }
      if (this.staende.get(merkmal) !== s) return ergebnis;
      this.extern.delete(merkmal); // das ✓ kommt von hier, nicht noch einmal vom Ende im Hintergrund
      s.phase = ok ? "ok" : "fehler";
      s.grund = ok ? "" : grund;
      this.anwenden();
      s.uhr = setTimeout(() => {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
      }, ok ? 2200 : 6000);
      return ergebnis;
    }

    loesen(merkmal) {
      clearTimeout(this.staende.get(merkmal)?.uhr);
      this.staende.delete(merkmal);
      this.anwenden();
    }

    anwenden() {
      if (!this.wurzel || typeof this.wurzel.querySelectorAll !== "function") return;
      this.beobachter?.disconnect();
      try {
        const jetzt = Date.now();
        const knoepfe = [...this.wurzel.querySelectorAll("[data-pebs-ak]")];
        const gesehen = new Map(); // Merkmal → läuft laut Karte
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          gesehen.set(m, gesehen.get(m) || k.getAttribute("data-pebs-ak") === "laeuft");
        }
        // Lauf im Hintergrund zu Ende (oder Knopf nicht mehr zu sehen): einfach wieder normal – das ✓ gibt es nur nach dem Drücken
        for (const m of this.extern.keys()) {
          if (!gesehen.get(m)) this.extern.delete(m);
        }
        for (const [m, laeuft] of gesehen) {
          if (laeuft && !this.extern.has(m)) this.extern.set(m, this.staende.get(m)?.beginn ?? jetzt);
        }
        for (const k of this.geaendert) {
          if (!k.isConnected) {
            k._pebsAkGrund?.remove();
            this.geaendert.delete(k);
          }
        }
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          const s = this.staende.get(m);
          const phase = s ? s.phase : this.extern.has(m) ? "laeuft" : "";
          this.zeigen(k, phase, s, s?.beginn ?? this.extern.get(m) ?? jetzt);
        }
      } finally {
        this.beobachter?.observe(this.wurzel, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-pebs-ak"] });
      }
    }

    zeigen(k, phase, s, beginn) {
      if (!phase) {
        if (k._pebsAk) this.zuruecksetzen(k);
        return;
      }
      const grund = phase === "fehler" && s ? s.grund : "";
      if (!k._pebsAk) {
        k._pebsAk = {
          merkmal: PebsAktualisieren.merkmal(k), html: k.innerHTML, phase: "", grund: "",
          titel: k.getAttribute("title"), aria: k.getAttribute("aria-label"),
        };
        this.geaendert.add(k);
      }
      if (k._pebsAk.phase === phase && k._pebsAk.grund === grund) return;
      if (phase === "laeuft" && k._pebsAk.phase !== "laeuft") {
        k.style.setProperty("--pebs-ak-phase", `-${(Date.now() - beginn) % 1000}ms`); // Drehung ohne Sprung fortsetzen
      }
      k._pebsAk.phase = phase;
      k._pebsAk.grund = grund;
      const texte = PebsAktualisieren.texte(k, s);
      const vorlage = document.createElement("template");
      vorlage.innerHTML = k._pebsAk.html;
      const inhalt = vorlage.content;
      const symbol = { laeuft: "mdi:refresh", ok: "mdi:check", fehler: "mdi:alert-circle-outline" }[phase];
      let ikon = inhalt.querySelector("ha-icon");
      if (!ikon) {
        ikon = document.createElement("ha-icon");
        const anderes = inhalt.querySelector("ha-svg-icon, svg");
        if (anderes) anderes.replaceWith(ikon);
        else inhalt.prepend(ikon);
      }
      ikon.setAttribute("icon", symbol);
      ikon.classList.add("pebs-ak-ikon");
      // Beschriftung: der erste Text außerhalb des Symbols bekommt den neuen Text (Leerzeichen davor und danach bleiben),
      // weitere Texte werden leer
      let beschriftet = false;
      const gang = document.createTreeWalker(inhalt, NodeFilter.SHOW_TEXT);
      for (let t = gang.nextNode(); t; t = gang.nextNode()) {
        if (ikon.contains(t) || !t.nodeValue.trim()) continue;
        const [, vor, , nach] = t.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
        t.nodeValue = beschriftet ? "" : vor + texte[phase] + nach;
        beschriftet = true;
      }
      k.replaceChildren(inhalt);
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler");
      k.classList.add(`pebs-ak-${phase}`);
      k.classList.toggle("pebs-ak-rund", !beschriftet);
      if (phase === "laeuft") k.setAttribute("aria-busy", "true");
      else k.removeAttribute("aria-busy");
      const titel = grund ? `${texte[phase]}: ${grund}` : texte[phase];
      k.setAttribute("title", titel);
      if (!beschriftet) k.setAttribute("aria-label", titel);
      k._pebsAkGrund?.remove();
      k._pebsAkGrund = null;
      if (grund && beschriftet) {
        const g = document.createElement("span");
        g.className = "pebs-ak-grund";
        g.setAttribute("role", "alert");
        g.textContent = grund;
        if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
        else k.insertAdjacentElement("afterend", g);
        k._pebsAkGrund = g;
      }
    }

    zuruecksetzen(k) {
      const a = k._pebsAk;
      k._pebsAkGrund?.remove();
      k.innerHTML = a.html;
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler", "pebs-ak-rund");
      k.removeAttribute("aria-busy");
      k.style.removeProperty("--pebs-ak-phase");
      if (a.titel === null) k.removeAttribute("title");
      else k.setAttribute("title", a.titel);
      if (a.aria === null) k.removeAttribute("aria-label");
      else k.setAttribute("aria-label", a.aria);
      delete k._pebsAk;
      delete k._pebsAkGrund;
      this.geaendert.delete(k);
    }
  }
  PebsAktualisieren.gebunden = new WeakMap();
  PebsAktualisieren.TEXTE = { laeuft: "Wird aktualisiert …", ok: "Aktualisiert", fehler: "Nicht aktualisiert" };
  PebsAktualisieren.STIL = `
    [data-pebs-ak] { transition:transform .12s ease, background-color .25s ease, border-color .25s ease, color .25s ease; }
    [data-pebs-ak]:active { transform:scale(.94); }
    [data-pebs-ak] ha-icon { display:inline-flex; transition:transform .45s ease; }
    @media (hover: hover) {
      [data-pebs-ak]:not(.pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler, :disabled):hover ha-icon { transform:rotate(180deg); }
    }
    .pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler { position:relative; overflow:hidden; opacity:1 !important; }
    .pebs-ak-laeuft { pointer-events:none; cursor:progress; }
    .pebs-ak-laeuft .pebs-ak-ikon { animation:pebs-ak-drehen 1s linear infinite; animation-delay:var(--pebs-ak-phase, 0ms); }
    .pebs-ak-laeuft:not(.pebs-ak-rund)::after {
      content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
      background:linear-gradient(105deg, transparent 30%, rgba(255,255,255,.5) 50%, transparent 70%) no-repeat;
      background:linear-gradient(105deg, transparent 30%, color-mix(in srgb, currentColor 40%, transparent) 50%, transparent 70%) no-repeat;
      background-size:250% 100%; animation:pebs-ak-streifen 1.4s ease-in-out infinite;
    }
    .pebs-ak-laeuft.pebs-ak-rund { color:var(--primary-color, #03a9f4) !important; animation:pebs-ak-puls 1.2s ease-out infinite; }
    .pebs-ak-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
    .pebs-ak-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important;
      animation:pebs-ak-wackeln .45s ease-in-out; }
    .pebs-ak-ok .pebs-ak-ikon { animation:pebs-ak-hupf .5s cubic-bezier(.3, 1.6, .5, 1) both; }
    .pebs-ak-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
    @keyframes pebs-ak-drehen { to { transform:rotate(360deg); } }
    @keyframes pebs-ak-streifen { from { background-position:130% 0; } to { background-position:-30% 0; } }
    @keyframes pebs-ak-puls {
      from { box-shadow:0 0 0 0 rgba(3, 169, 244, .45); box-shadow:0 0 0 0 color-mix(in srgb, var(--primary-color, #03a9f4) 45%, transparent); }
      to { box-shadow:0 0 0 10px rgba(3, 169, 244, 0); box-shadow:0 0 0 10px color-mix(in srgb, var(--primary-color, #03a9f4) 0%, transparent); }
    }
    @keyframes pebs-ak-hupf { from { transform:scale(.2) rotate(-120deg); opacity:0; } to { transform:none; opacity:1; } }
    @keyframes pebs-ak-wackeln { 20%, 60% { transform:translateX(-3px); } 40%, 80% { transform:translateX(3px); } }
    @media (prefers-reduced-motion: reduce) {
      .pebs-ak-laeuft .pebs-ak-ikon { animation-duration:2.5s; }
      .pebs-ak-laeuft::after, .pebs-ak-laeuft.pebs-ak-rund, .pebs-ak-ok .pebs-ak-ikon, .pebs-ak-fehler { animation:none; }
    }
  `;

  // ------------------------------------------------------------------ Zeile „Zuletzt aktualisiert“ (gleich in allen peBs-Karten)
  // Steht neben jedem Aktualisieren-Knopf: immer mit Datum und Uhrzeit, z. B. „Zuletzt aktualisiert: 27.12.2026, 17:13 Uhr“.
  // zeit: ISO-Text, Millisekunden oder leer (dann „noch nie“). Reiner Text ohne HTML.
  const pebsStand = (zeit) => {
    const d = new Date(typeof zeit === "string" ? zeit.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T") : zeit || NaN);
    if (Number.isNaN(d.getTime())) return "Zuletzt aktualisiert: noch nie";
    const z = (n) => String(n).padStart(2, "0");
    return `Zuletzt aktualisiert: ${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}, ${z(d.getHours())}:${z(d.getMinutes())} Uhr`;
  };
  // ------------------------------------------------------------------ Ende „Animierter Aktualisieren-Knopf“

  // ------------------------------------------------------------------ Mit zwei Fingern zoomen (gleich in allen peBs-Karten)
  // Jede angezeigte Datei (Seiten eines PDFs, Bild, Foto) lässt sich mit zwei Fingern größer und kleiner ziehen – die Stelle
  // zwischen den Fingern bleibt dabei stehen. Am Rechner dasselbe mit Strg + Mausrad bzw. der Zwei-Finger-Geste am Touchpad.
  // Gezoomt wird nur die Datei in ihrem Rahmen (der Behälter mit eigenem Rollbalken), nie die ganze Seite.
  // Einbinden: PebsZoom.anbinden(shadowRoot, { wahl, stand, ende, min, max }) – mehrfaches Anbinden schadet nicht.
  //   wahl   CSS-Auswahl der Behälter (rollbar, enthalten <img> bzw. <canvas>), z. B. ".ent-dok-seiten"
  //   stand  (behaelter) → jetziger Zoom der Karte (1 = so breit wie der Platz); fehlt er, merkt sich der Baustein den Zoom
  //   ende   (behaelter, zoom) → nach der Geste: die Karte übernimmt den Zoom (Knöpfe, Prozent, PDF scharf neu zeichnen)
  // Während der Geste setzt der Baustein nur die Breite der Bilder/Seiten (Höhe folgt) und hält die Stelle fest; der Behälter
  // trägt solange die Klasse „pebs-zoomt“, mit Zoom über 1 die Klasse „pebs-gezoomt“ (z. B. für align-items: flex-start).
  // Im CSS der Karte für die Behälter: touch-action: pan-x pan-y (sonst zoomt mancher Browser die ganze Seite).
  // Einzelnes Foto ohne Zoom-Knöpfe: <div class="pebs-zb"><img …></div>, dazu { wahl: ".pebs-zb", min: 1 } ohne stand/ende und
  // im CSS .pebs-zb { overflow: auto; max-height: …; touch-action: pan-x pan-y; } – bei 100 % sieht es aus wie vorher.
  // PDF nach der Geste: PebsZoom.scharf(…) zeichnet die Seiten in der neuen Größe nach und tauscht sie erst aus, wenn sie
  // fertig sind (kein weißes Aufblitzen, der Ausschnitt bleibt). PebsZoom.skala(…) begrenzt die Bildpunkte je Seite.
  const PebsZoom = {
    MIN: 0.5,
    MAX: 5, // gleiche Grenzen wie in der Vorschau des peBs Assistenten (dort eigenes Verfahren: _fingerZoom)
    PIXEL: 16000000, // höchstens so viele Bildpunkte je gezeichneter Seite – mehr zeigt das Gerät als leere Fläche
    PIXEL_ALLE: 80000000, // und für alle gezeichneten Seiten zusammen (Arbeitsspeicher am Handy)
    /* Maßstab für pdf.js: Seite v1 (Maßstab 1) in css Pixel Breite, scharf für die Pixeldichte, aber nie zu groß */
    skala(v1, css, seiten = 1) {
      const dichte = Math.min(window.devicePixelRatio || 1, 3);
      const grenze = Math.min(PebsZoom.PIXEL, PebsZoom.PIXEL_ALLE / Math.max(1, seiten));
      return Math.min((css / v1.width) * dichte, Math.sqrt(grenze / Math.max(1, v1.width * v1.height)));
    },
    /* Gezeichnete Seiten (canvas 1 = Seite 1 …) in ihrer jetzigen Breite scharf neu zeichnen. gilt() = false bricht ab. */
    async scharf(pdf, behaelter, gilt, aufgaben = []) {
      const alte = [...behaelter.querySelectorAll("canvas")];
      for (let i = 0; i < alte.length; i++) {
        if (!gilt()) return;
        try {
          const seite = await pdf.getPage(i + 1);
          const alt = alte[i];
          const viewport = seite.getViewport({ scale: PebsZoom.skala(seite.getViewport({ scale: 1 }), alt.offsetWidth, alte.length) });
          const neu = document.createElement("canvas");
          neu.width = Math.floor(viewport.width);
          neu.height = Math.floor(viewport.height);
          neu.className = alt.className;
          neu.style.cssText = alt.style.cssText;
          const aufgabe = seite.render({ canvas: neu, viewport });
          aufgaben.push(aufgabe);
          await aufgabe.promise;
          if (!gilt()) return;
          neu.style.cssText = alt.style.cssText;
          alt.replaceWith(neu);
        } catch (_err) { return; } // abgebrochen: die bisherigen Seiten bleiben stehen
      }
    },
    anbinden(wurzel, wahlen = {}) {
      if (!wurzel || !wahlen.wahl) return;
      const liste = wurzel.__pebsZoom || (wurzel.__pebsZoom = []);
      if (liste.some((w) => w.wahl === wahlen.wahl)) return;
      liste.push(wahlen);
      if (liste.length > 1) return; // die Hörer gibt es schon
      let g = null; // laufende Geste
      const finde = (ziel) => {
        for (const w of liste) {
          const el = ziel?.closest?.(w.wahl);
          if (el) return { el, w };
        }
        return null;
      };
      const teile = (el) => [...el.querySelectorAll("img, canvas")].filter((t) => t.offsetWidth > 0);
      const beginnen = (el, w, x, y) => {
        const jetzt = Number(w.stand ? w.stand(el) : el.__pebsZ) || 1;
        const alle = teile(el);
        // die Stelle unter den Fingern: das Bild bzw. die Seite dort und der Punkt darin als Anteil
        const weg = (t) => { const q = t.getBoundingClientRect(); return Math.max(q.top - y, y - q.bottom, 0); };
        const bei = alle.length ? alle.reduce((m, t) => (weg(t) < weg(m) ? t : m)) : null;
        const q = bei?.getBoundingClientRect();
        return {
          el, w, z0: jetzt, z: jetzt, bei,
          rx: q ? (x - q.left) / q.width : 0, ry: q ? (y - q.top) / q.height : 0,
          teile: alle.map((t) => ({ t, basis: t.offsetWidth / jetzt })),
        };
      };
      const setzen = (z, x, y) => {
        z = Math.min(g.w.max || PebsZoom.MAX, Math.max(g.w.min || PebsZoom.MIN, z));
        g.z = z; g.x = x; g.y = y;
        const normal = !g.w.ende && z <= 1.01; // einzelnes Foto: bei 100 % wieder genau wie vorher
        for (const { t, basis } of g.teile) {
          t.style.maxWidth = t.style.maxHeight = normal ? "" : "none";
          t.style.width = normal ? "" : `${Math.round(basis * z)}px`;
          t.style.height = normal ? "" : "auto";
        }
        g.el.classList.add("pebs-zoomt");
        g.el.classList.toggle("pebs-gezoomt", z > 1.01);
        const q = g.bei?.getBoundingClientRect();
        if (!q) return;
        g.el.scrollLeft += q.left + g.rx * q.width - x;
        g.el.scrollTop += q.top + g.ry * q.height - y;
      };
      const beenden = () => {
        if (!g) return;
        if (g.x !== undefined && g.z !== 1 && Math.abs(g.z - 1) < 0.06) setzen(1, g.x, g.y); // knapp daneben: wieder volle Breite
        const fertig = g;
        g = null;
        fertig.el.classList.remove("pebs-zoomt");
        const z = Math.round(fertig.z * 100) / 100;
        fertig.el.__pebsZ = z;
        if (Math.abs(z - fertig.z0) < 0.005) return;
        try { fertig.w.ende?.(fertig.el, z); } catch (_err) { /* die Ansicht bleibt, wie sie ist */ }
      };
      const mitte = (a, b) => [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2];
      const abstand = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;

      wurzel.addEventListener("touchstart", (ev) => {
        if (ev.touches.length !== 2) { if (ev.touches.length > 2) beenden(); return; }
        const f = finde(ev.target);
        if (!f) return;
        const [a, b] = ev.touches;
        const [x, y] = mitte(a, b);
        g = beginnen(f.el, f.w, x, y);
        g.d0 = abstand(a, b);
        if (ev.cancelable) ev.preventDefault();
      }, { passive: false });
      wurzel.addEventListener("touchmove", (ev) => {
        if (!g || ev.touches.length !== 2) return;
        if (ev.cancelable) ev.preventDefault();
        const [a, b] = ev.touches;
        const [x, y] = mitte(a, b);
        setzen(g.z0 * (abstand(a, b) / g.d0), x, y);
      }, { passive: false });
      const los = (ev) => { if (g && ev.touches.length < 2) beenden(); };
      wurzel.addEventListener("touchend", los);
      wurzel.addEventListener("touchcancel", los);

      // Rechner: Strg + Mausrad, Zwei-Finger-Geste am Touchpad (kommt als Mausrad mit Strg an)
      let radZeit = 0;
      wurzel.addEventListener("wheel", (ev) => {
        if (!ev.ctrlKey) return;
        const f = finde(ev.target);
        if (!f) return;
        ev.preventDefault();
        if (!g || g.el !== f.el || g.rad !== true) {
          beenden();
          g = beginnen(f.el, f.w, ev.clientX, ev.clientY);
          g.rad = true;
        }
        const schritt = Math.max(-60, Math.min(60, ev.deltaY));
        setzen(g.z * Math.exp(-schritt / 300), ev.clientX, ev.clientY);
        clearTimeout(radZeit);
        radZeit = setTimeout(() => { if (g?.rad) beenden(); }, 260);
      }, { passive: false });
    },
  };

  // ------------------------------------------------------------------ ✕ zum Leeren (gleich in allen peBs-Karten)
  // Jedes Eingabe- und Suchfeld (Text, Zahl, Suche, E-Mail, Telefon, Passwort, mehrzeilig) zeigt rechts ein ✕, sobald etwas
  // drinsteht: in Suchfeldern immer, in den anderen Feldern, solange man darin schreibt (am Rechner auch beim Darüberfahren).
  // Ein Tipp aufs ✕ leert das Feld und meldet das der Karte wie getippt: „input“ sofort, „change“ beim Verlassen des Felds –
  // oder sofort, wenn das Feld nicht ausgewählt war. Ein Suchfeld, das nicht ausgewählt war, wird dabei nicht ausgewählt
  // (am Handy geht keine Tastatur auf). Strg+Z direkt danach holt den Text zurück. Am Aufbau der Karte ändert sich nichts:
  // Das ✕ ist ein Hintergrundbild im Feld, ein Tipp in seinen Bereich wird abgefangen. Ohne ✕ bleiben Datum und Uhrzeit,
  // schreibgeschützte Felder und Felder mit data-pebs-x="aus" (z. B. mit eigenem Knopf zum Leeren).
  // Einbinden: PebsLeeren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsLeeren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let l = PebsLeeren.gebunden.get(wurzel);
      if (!l) {
        l = new PebsLeeren(wurzel);
        PebsLeeren.gebunden.set(wurzel, l);
      }
      return l;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.treffer = null;
      this.ueber = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsLeeren.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne ✕
      }
      if (typeof wurzel.addEventListener !== "function") return;
      this.markieren(wurzel);
      if (typeof MutationObserver !== "undefined") {
        new MutationObserver((liste) => {
          for (const m of liste) for (const n of m.addedNodes) if (n.nodeType === 1) this.markieren(n);
        }).observe(wurzel, { childList: true, subtree: true });
      }
      const an = (art, f) => wurzel.addEventListener(art, f, true);
      an("pointerdown", (e) => this.runter(e));
      an("mousedown", (e) => {
        // Ohne frisches pointerdown hier prüfen: Am Handy schluckt der Griff zum Vergrößern niedriger Textfelder (unten rechts,
        // für Finger größer) die Berührung, nur mousedown und click kommen an (seit 28.12.2026).
        const t = this.treffer;
        if (!t || t.el !== e.target || Date.now() - t.zeit > 2500) this.runter(e);
        if (this.treffer && this.treffer.el === e.target) e.preventDefault(); // Fokus und Einfügemarke bleiben, wo sie sind
      });
      an("click", (e) => this.klick(e));
      an("pointerover", (e) => {
        if (e.pointerType === "mouse") this.breite(e.target);
      });
      an("pointermove", (e) => this.zeiger(e));
      an("pointerout", (e) => {
        if (e.target === this.ueber) this.zeiger(null);
      });
      an("focusin", (e) => this.breite(e.target));
      an("focusout", (e) => this.verlassen(e.target));
      an("input", (e) => {
        if (e.isTrusted && e.target) delete e.target._pebsLeerAlt; // danach selbst getippt: Strg+Z wie gewohnt
        if (e.target && e.target.localName === "textarea") this.breite(e.target); // Rollbalken kann dazukommen
      });
      an("change", (e) => {
        if (e.target) delete e.target._pebsLeerOffen;
      });
      an("keydown", (e) => this.taste(e));
    }

    static feld(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.localName === "textarea") return true;
      return el.localName === "input" && PebsLeeren.TYPEN.includes(el.type);
    }

    static suche(el) {
      if (el.type === "search" || el.getAttribute("role") === "searchbox") return true;
      const d = el.dataset ? Object.values(el.dataset) : [];
      const text = [el.name, el.getAttribute("class"), el.getAttribute("aria-label"), el.getAttribute("placeholder"), ...d].join(" ");
      return /such|search|filter/i.test(text);
    }

    // Felder kennzeichnen; ohne Platzhalter bekommen sie einen leeren, damit :placeholder-shown „leer“ anzeigt
    markieren(knoten) {
      const liste = PebsLeeren.feld(knoten) ? [knoten] : knoten.querySelectorAll ? knoten.querySelectorAll("input, textarea") : [];
      for (const el of liste) {
        if (!PebsLeeren.feld(el) || el.hasAttribute("data-pebs-x")) continue;
        const suche = PebsLeeren.suche(el);
        el.setAttribute("data-pebs-x", suche ? "suche" : "");
        if (!(el.getAttribute("placeholder") || "").trim()) el.setAttribute("placeholder", " ");
        if (suche && el.isConnected) this.breite(el);
      }
    }

    aktiv(el) {
      const a = el && el.getAttribute("data-pebs-x");
      return a !== null && a !== undefined && a !== "aus";
    }

    // Schmale Felder bekommen ein kleineres ✕; in mehrzeiligen Feldern rückt es links neben den Rollbalken
    breite(el) {
      if (!PebsLeeren.feld(el) || !this.aktiv(el)) return;
      if (el.localName === "textarea") {
        const st = getComputedStyle(el);
        const rb = el.offsetWidth - el.clientWidth - (parseFloat(st.borderLeftWidth) || 0) - (parseFloat(st.borderRightWidth) || 0);
        const neu = rb > 0 ? `${rb}px` : "";
        if (el.style.getPropertyValue("--pebs-x-rb") !== neu) {
          if (neu) el.style.setProperty("--pebs-x-rb", neu);
          else el.style.removeProperty("--pebs-x-rb");
        }
        return;
      }
      const w = el.offsetWidth;
      if (w) el.toggleAttribute("data-pebs-x-eng", w < 110);
    }

    leer(el) {
      try {
        return el.matches(":placeholder-shown");
      } catch (e) {
        return !el.value;
      }
    }

    // Ist das ✕ gerade zu sehen?
    sichtbar(el, e) {
      if (!this.aktiv(el) || el.readOnly || el.disabled || this.leer(el)) return false;
      if (el.getAttribute("data-pebs-x") === "suche" || this.wurzel.activeElement === el) return true;
      if (!e || e.pointerType !== "mouse") return false;
      try {
        return matchMedia("(any-hover: hover)").matches;
      } catch (x) {
        return true;
      }
    }

    // Liegt der Zeiger auf dem ✕? Rechts im Feld, bei mehrzeiligen Feldern oben rechts
    imX(el, e) {
      const r = el.getBoundingClientRect();
      if (!r.width) return false;
      const st = getComputedStyle(el);
      const rechts = el.localName === "textarea" // mehrzeilig: links vom Rollbalken
        ? r.left + (parseFloat(st.borderLeftWidth) || 0) + el.clientWidth
        : r.right - (parseFloat(st.borderRightWidth) || 0);
      const breite = el.hasAttribute("data-pebs-x-eng") ? 26 : 34;
      if (e.clientX < rechts - breite || e.clientX > rechts + 1) return false;
      if (el.localName === "textarea") return e.clientY <= r.top + (parseFloat(st.borderTopWidth) || 0) + 34;
      return true;
    }

    runter(e) {
      this.treffer = null;
      const el = e.target;
      if (e.button || !PebsLeeren.feld(el) || !this.sichtbar(el, e) || !this.imX(el, e)) return;
      this.treffer = { el, fokus: this.wurzel.activeElement === el, zeit: Date.now() };
    }

    klick(e) {
      const t = this.treffer;
      this.treffer = null;
      if (!t || t.el !== e.target || e.button || Date.now() - t.zeit > 2500 || !this.imX(t.el, e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.leeren(t.el, t.fokus);
    }

    leeren(el, fokus) {
      el._pebsLeerAlt = el.value;
      el.value = "";
      this.melden(el, fokus);
      if (fokus && !el.isConnected) this.wiederfinden(el); // die Karte hat das Feld neu gezeichnet: dort weiterschreiben
    }

    // input sofort; change beim Verlassen des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt ist
    melden(el, fokus) {
      let ereignis;
      try {
        ereignis = new InputEvent("input", { bubbles: true, composed: true, inputType: "deleteContentBackward" });
      } catch (x) {
        ereignis = new Event("input", { bubbles: true, composed: true });
      }
      el.dispatchEvent(ereignis);
      if (fokus && el.isConnected && this.wurzel.activeElement === el) el._pebsLeerOffen = true;
      else el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    verlassen(el) {
      if (!el || !el._pebsLeerOffen) return;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    wiederfinden(alt) {
      const merkmal = (el) => [el.localName, el.type, el.name, el.getAttribute("class"),
        ...[...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-pebs-x")).map((a) => `${a.name}=${a.value}`)].join("|");
      const m = merkmal(alt);
      const gleich = [...this.wurzel.querySelectorAll("input, textarea")].filter((el) => merkmal(el) === m);
      if (gleich.length === 1) {
        try {
          gleich[0].focus({ preventScroll: true });
        } catch (x) {
          /* nichts */
        }
      }
    }

    // Strg+Z gleich nach dem Leeren holt den Text zurück
    taste(e) {
      const el = e.target;
      if (!el || el._pebsLeerAlt === undefined || el.value !== "") return;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
      e.preventDefault();
      const alt = el._pebsLeerAlt;
      delete el._pebsLeerAlt;
      el.value = alt;
      const offen = el._pebsLeerOffen;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      if (!offen) el.dispatchEvent(new Event("change", { bubbles: true })); // war das Leeren schon gemeldet, auch das Zurückholen
    }

    // Maus über dem ✕: Hand als Zeiger, ✕ dunkler
    zeiger(e) {
      const el = e && e.pointerType === "mouse" && PebsLeeren.feld(e.target) && this.sichtbar(e.target, e) && this.imX(e.target, e)
        ? e.target : null;
      if (el === this.ueber) return;
      if (this.ueber) this.ueber.removeAttribute("data-pebs-x-ueber");
      this.ueber = el;
      if (el) el.setAttribute("data-pebs-x-ueber", "");
    }

    static stil() {
      const bild = (deckung) => `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><circle cx='12' cy='12' r='10' fill='#7a7a7a' fill-opacity='${deckung}'/>`
        + "<path d='M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6' stroke='#fff' stroke-width='2.2' stroke-linecap='round'/></svg>")}")`;
      const v = '[data-pebs-x]:not([data-pebs-x="aus"]):not(:placeholder-shown):read-write';
      const zu = (z) => [`${v}:is(:focus, [data-pebs-x="suche"])${z}`];
      const ueber = (z) => [`${v}:hover${z}`];
      const regel = (sel, inhalt) => `${sel.join(", ")} { ${inhalt} }`;
      const an = `padding-right:30px !important; background-image:${bild(0.6)} !important; background-repeat:no-repeat !important;
        background-size:18px 18px !important; background-position:right 7px center !important; background-origin:padding-box !important;`;
      const eng = "padding-right:24px !important; background-size:15px 15px !important; background-position:right 5px center !important;";
      const oben = "background-position:right calc(7px + var(--pebs-x-rb, 0px)) top 7px !important;";
      const ohneDreher = "-webkit-appearance:none; appearance:none; margin:0;";
      return `
        ${regel(zu(""), an)}
        ${regel(zu("[data-pebs-x-eng]"), eng)}
        ${regel(zu("").map((s) => `textarea${s}`), oben)}
        ${regel(zu("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
        @media (any-hover: hover) {
          ${regel(ueber(""), an)}
          ${regel(ueber("[data-pebs-x-eng]"), eng)}
          ${regel(ueber("").map((s) => `textarea${s}`), oben)}
          ${regel(ueber("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
          ${v}[data-pebs-x-ueber] { cursor:pointer !important; background-image:${bild(0.9)} !important; }
        }
        textarea[data-pebs-x]:not([data-pebs-x="aus"]):read-write { padding-right:30px !important; }
        input[type="search"][data-pebs-x]:not([data-pebs-x="aus"])::-webkit-search-cancel-button { -webkit-appearance:none; appearance:none; display:none; }
      `;
    }
  }
  PebsLeeren.TYPEN = ["text", "search", "number", "email", "url", "tel", "password"];
  PebsLeeren.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „✕ zum Leeren“

  // ------------------------------------------------------------------ Auf- und Zuklappen (gleich in allen peBs-Karten)
  // Jeder aufklappbare Bereich (<details>) zeigt rechts in seiner Überschrift einen Doppelpfeil als Markierung: nach unten =
  // lässt sich aufklappen, nach oben = ist offen. Die ganze Zeile der Überschrift reagiert auf Tipp und Klick, ein Tipp auf
  // eine offene Überschrift klappt den Bereich wieder zu. Ist ein Bereich offen, steht an seinem Ende die Zeile „Zuklappen“
  // mit Doppelpfeil nach oben – auch sie reagiert auf ganzer Breite. Danach rollt die Überschrift wieder ins Bild, falls sie
  // nach oben hinausgeschoben war. Am Aufbau der Karte ändert sich nichts: Pfeil und Zeile unten sind reine Gestaltung
  // (::after), der Tipp auf die Zeile unten wird an der Wurzel abgefangen; die Karte erfährt das Zuklappen wie gewohnt über
  // „toggle“. Ausnehmen: <details data-pebs-klapp="aus"> (z. B. Menüs, die nur wie ein Aufklapp-Bereich gebaut sind).
  // Bereiche mit eigenem Verfahren (die Karte merkt sich selbst, was offen ist, und zeichnet neu; ab 02.01.2027): In die Zeile
  // oben kommt ${PebsKlappen.kopf(offen)} – Doppelpfeil rechts, mit kopf(offen, true) steht davor „aufklappen“ bzw.
  // „zuklappen“, mit kopf(offen, false, true) sitzt der Pfeil oben (der aufgeklappte Inhalt steckt in derselben Zeile). Ans
  // Ende des offenen Bereichs kommt ${PebsKlappen.fuss(`data-aktion="…"`)} mit genau den data-Angaben der Zeile oben: eine
  // Zeile über die ganze Breite, die dasselbe auslöst; danach rollt die Zeile oben wieder ins Bild. Ein kleiner Knopf oder Link,
  // der darunter etwas aufklappt, bekommt ${PebsKlappen.kopfKlein(offen)}: kleiner Doppelpfeil hinter dem Text.
  // Einbinden: PebsKlappen.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsKlappen {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let k = PebsKlappen.gebunden.get(wurzel);
      if (!k) {
        k = new PebsKlappen(wurzel);
        PebsKlappen.gebunden.set(wurzel, k);
      }
      return k;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsKlappen.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne Pfeil und ohne Zeile unten
      }
      if (typeof wurzel.addEventListener !== "function") return;
      wurzel.addEventListener("click", (e) => this.klick(e));
      wurzel.addEventListener("click", (e) => this.fussKlick(e), true);
      wurzel.addEventListener("keydown", (e) => {
        if (e.defaultPrevented || (e.key !== "Enter" && e.key !== " ") || !e.target?.classList?.contains("pebs-klapp-fuss")) return;
        e.preventDefault();
        e.target.click();
      });
    }

    // Angaben für die Zeile oben eines Bereichs mit eigenem Verfahren
    static kopf(auf, wort = false, innen = false) {
      return ` data-pebs-kopf="${auf ? "auf" : "zu"}"${wort ? " data-pebs-wort" : ""}${innen ? " data-pebs-innen" : ""}`;
    }

    // kleiner Doppelpfeil hinter einem Knopf oder Link, der darunter etwas aufklappt
    static kopfKlein(auf) {
      return ` data-pebs-auf="${auf ? "auf" : "zu"}"`;
    }

    // Zeile „Zuklappen“ unten; angaben = dieselben data-Angaben wie in der Zeile oben
    static fuss(angaben, text = "Zuklappen") {
      return `<div class="pebs-klapp-fuss" role="button" tabindex="0" ${angaben}>${text}</div>`;
    }

    // Tipp auf „Zuklappen“ unten: Die Karte klappt selbst zu (gleiche data-Angaben) – hier rollt nur die Zeile oben ins Bild
    fussKlick(e) {
      const f = e.target?.closest?.(".pebs-klapp-fuss");
      if (!f || typeof requestAnimationFrame !== "function") return;
      const daten = [...f.attributes].filter((a) => a.name.startsWith("data-") && !/^data-pebs-(kopf|auf|wort|innen|weiter)$/.test(a.name));
      if (!daten.length) return;
      const passt = (el) => daten.every((a) => el.getAttribute(a.name) === a.value);
      const wahl = daten.map((a) => `[${a.name}]`).join("");
      const zeigen = (rest) => {
        const kopf = [...this.wurzel.querySelectorAll(`[data-pebs-kopf]${wahl}, [data-pebs-auf]${wahl}`)].find(passt);
        if (kopf && (kopf.getAttribute("data-pebs-kopf") || kopf.getAttribute("data-pebs-auf")) === "zu") {
          if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) return PebsPosition.zeigen(kopf);
          const r = kopf.getBoundingClientRect();
          const hoehe = window.innerHeight || document.documentElement.clientHeight;
          if (r.top < 64 || r.top > hoehe - 40) kopf.scrollIntoView({ block: "center", behavior: "auto" });
        } else if (rest) setTimeout(() => zeigen(rest - 1), 120);
      };
      requestAnimationFrame(() => requestAnimationFrame(() => zeigen(5)));
    }

    // Ein Klick, der den Bereich selbst trifft (nicht seinen Inhalt), und zwar in der Zeile ganz unten
    klick(e) {
      const d = e.target;
      if (!d || d.localName !== "details" || !d.open || d.getAttribute("data-pebs-klapp") === "aus") return;
      if (!PebsKlappen.inZeileUnten(d, e.clientY)) return;
      e.preventDefault();
      d.open = false;
      const kopf = d.querySelector(":scope > summary") || d;
      const zeigen = () => {
        const r = kopf.getBoundingClientRect();
        const hoehe = window.innerHeight || document.documentElement.clientHeight;
        if (r.top < 64 || r.bottom > hoehe) kopf.scrollIntoView({ block: "center", behavior: "auto" });
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(zeigen);
      else zeigen();
    }

    static inZeileUnten(d, y) {
      const r = d.getBoundingClientRect();
      let hoehe = 40, rand = 0;
      try {
        const zeile = getComputedStyle(d, "::after"), eigen = getComputedStyle(d);
        const px = (v) => parseFloat(v) || 0;
        hoehe = (px(zeile.height) || 20) + px(zeile.paddingTop) + px(zeile.paddingBottom) + px(zeile.borderTopWidth);
        rand = px(eigen.paddingBottom) + px(eigen.borderBottomWidth);
      } catch (e) {
        /* dann mit den üblichen Maßen */
      }
      return y >= r.bottom - rand - hoehe - 1 && y <= r.bottom;
    }

    static pfeil(pfad) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#8a8a8a" d="${pfad}"/></svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }

    static stil() {
      const K = `details:not([data-pebs-klapp="aus"])`;
      const runter = PebsKlappen.pfeil("M16.59,5.59L18,7L12,13L6,7L7.41,5.59L12,10.17L16.59,5.59M16.59,11.59L18,13L12,19L6,13L7.41,11.59L12,16.17L16.59,11.59Z");
      const hoch = PebsKlappen.pfeil("M7.41,18.41L6,17L12,11L18,17L16.59,18.41L12,13.83L7.41,18.41M7.41,12.41L6,11L12,5L18,11L16.59,12.41L12,7.83L7.41,12.41Z");
      return `
        ${K} > summary { cursor: pointer; list-style: none; position: relative; box-sizing: border-box; padding-right: 30px;
          min-height: 28px; -webkit-tap-highlight-color: transparent; }
        ${K} > summary::-webkit-details-marker { display: none; }
        ${K} > summary::marker { content: ""; }
        ${K} > summary::after { content: ""; position: absolute; right: 4px; top: 50%; width: 22px; height: 22px;
          margin: -11px 0 0; padding: 0; border: 0; transform: none; background: ${runter} center / 22px 22px no-repeat; }
        ${K}[open] > summary::after { background-image: ${hoch}; }
        ${K}[open]::after { content: "Zuklappen"; display: block; box-sizing: content-box; height: 20px; line-height: 20px;
          margin: 8px 0 0; padding: 10px 30px 10px 4px; border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
          color: var(--secondary-text-color, #727272); font-size: 13px; font-weight: 400; text-align: left; cursor: pointer;
          background: ${hoch} right 4px center / 22px 22px no-repeat; -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf] { position: relative; box-sizing: border-box; cursor: pointer; padding-right: 34px !important;
          -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf][data-pebs-innen] { padding-right: 0 !important; }
        [data-pebs-kopf]::after { content: ""; position: absolute; right: 6px; top: 50%; width: 22px; height: 22px; margin: -11px 0 0;
          padding: 0; border: 0; transform: none; background: #8a8a8a; pointer-events: none;
          -webkit-mask: ${runter} center / 22px 22px no-repeat; mask: ${runter} center / 22px 22px no-repeat; }
        [data-pebs-kopf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        [data-pebs-kopf][data-pebs-innen]::after { top: 10px; margin: 0; }
        [data-pebs-kopf][data-pebs-wort] { padding-right: 112px !important; }
        [data-pebs-kopf][data-pebs-wort]::before { content: "aufklappen"; position: absolute; right: 31px; top: 50%; height: 20px;
          margin: -10px 0 0; line-height: 20px; font-size: 12px; font-weight: 600; color: var(--primary-color, #03a9f4);
          white-space: nowrap; pointer-events: none; }
        [data-pebs-kopf="auf"][data-pebs-wort]::before { content: "zuklappen"; }
        [data-pebs-kopf][data-pebs-wort]::after { background: var(--primary-color, #03a9f4); }
        [data-pebs-auf]::after { content: ""; display: inline-block; flex: none; width: 16px; height: 16px; margin: 0 -2px 0 4px; padding: 0;
          border: 0; vertical-align: -3px; background: currentColor; -webkit-mask: ${runter} center / 16px 16px no-repeat;
          mask: ${runter} center / 16px 16px no-repeat; }
        [data-pebs-auf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        :is(.kpi, .kachel)[data-pebs-auf] { position: relative; }
        :is(.kpi, .kachel)[data-pebs-auf]::after { position: absolute; top: 7px; right: 8px; margin: 0; background: #8a8a8a; }
        .pebs-klapp-fuss { display: block; box-sizing: border-box; width: 100%; margin: 8px 0 2px; padding: 8px 34px 8px 10px;
          min-height: 36px; line-height: 20px; border: 0; border-radius: 8px; font-size: 13px; font-weight: 600; text-align: left;
          color: var(--secondary-text-color, #727272); cursor: pointer; user-select: none; -webkit-user-select: none;
          background: ${hoch} right 6px center / 22px 22px no-repeat rgba(127, 127, 127, 0.14);
          -webkit-tap-highlight-color: transparent; }
        @media (max-width: 480px) {
          [data-pebs-kopf][data-pebs-wort] { padding-right: 34px !important; }
          [data-pebs-kopf][data-pebs-wort]::before { display: none; }
        }
      `;
    }
  }
  PebsKlappen.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „Auf- und Zuklappen“

  // ------------------------------------------------------------------ Fragezeichen und Zahnrad (gleich in allen peBs-Karten)
  // Über der Karte steht rechts außen eine schmale Zeile mit zwei Zeichen: Fragezeichen = Erklärungen (grün umrandet),
  // Zahnrad = Einstellungen (blau umrandet). Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten); der Bereich
  // geht direkt darunter auf und schiebt die Karte nach unten. Oben und unten hat er je eine Zeile in der Rahmenfarbe mit
  // Pfeil nach oben, die auf ganzer Breite schließt. Die Erklärungen sind nach Abschnitten gegliedert (Balken über die
  // ganze Breite): „Zu den Einstellungen“ (nur solange sie offen sind), „Zum Reiter …“ (nur der gerade offene), „Allgemein“.
  // Muster: peBs FRITZ!Box-Infos 1.14.0 (Wünsche des Nutzers vom 30.12.2026); Stand des Bausteins: 30.12.2026.
  //
  // Einbinden (Karten, die alles neu zeichnen – shadowRoot.innerHTML = …):
  //   direkt nach dem Zeichnen, vor dem Anbinden der Klicks:
  //     PebsLeiste.zeichnen(this, { hilfe: () => [[titel, html], …], einst: () => html, geaendert: bool, neu: () => this._render() });
  //   hilfe  – Abschnitte der Erklärungen; leere fallen weg. Fehlt hilfe, gibt es kein Fragezeichen.
  //   einst  – eigene Einstellungen der Karte als HTML (wird in den blauen Bereich gesetzt). Fehlt einst, zeigt die Karte
  //            das Zahnrad nur, wenn „peBs Menü-Zahlen“ Schalter für sie hat (es fragt dann pebsEinstellungenPlatz() ab).
  //   einstHilfe – Erklärung zu den Einstellungen (HTML), steht bei offenen Einstellungen als erster Abschnitt.
  //   geaendert – oranger Punkt am Zahnrad (nicht gespeicherte Änderungen).
  //   schonen – true: Erklärungen und Einstellungen nur bei Änderung neu setzen, die Einstellungen nie, während darin
  //            getippt wird (für Karten, die nur Teile neu zeichnen und ihre Klicks an der Wurzel abfangen).
  //   neu    – zeichnet die Karte neu, wenn ein Bereich auf- oder zugeht. Fehlt neu (Karten, die ihr Gerüst nur einmal bauen),
  //            zeichnet nur der Baustein seine Zeile und Bereiche neu.
  //   In der Karte außerdem: pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
  // Der Baustein hält seine Zeile und die beiden Bereiche in einem eigenen Knoten und setzt ihn nach jedem Zeichnen wieder
  // an den Anfang – so überleben die Schalter von „peBs Menü-Zahlen“ das Neuzeichnen. Offen/zu merkt er sich selbst:
  // PebsLeiste.offen(karte, "einst" | "hilfe") und PebsLeiste.oeffnen(karte, name, auf = true, zeichnen = true).
  class PebsLeiste {
    static stand(karte) {
      return (karte._pl ||= { hilfe: false, einst: false, mz: 0, knoten: null, opt: {}, gebunden: false });
    }

    static offen(karte, name) { return !!PebsLeiste.stand(karte)[name === "hilfe" ? "hilfe" : "einst"]; }

    static oeffnen(karte, name, auf = true, zeichnen = true) {
      const p = PebsLeiste.stand(karte), n = name === "hilfe" ? "hilfe" : "einst";
      if (p[n] === !!auf) return;
      p[n] = !!auf;
      if (!zeichnen) return;
      if (typeof p.opt.neu === "function") p.opt.neu(); else PebsLeiste.zeichnen(karte, p.opt); // ohne „neu“ zeichnet nur der Baustein neu
    }

    // Für „peBs Menü-Zahlen“ (ab 2.14.0): Platz für seine Schalter, solange die Einstellungen offen sind
    static platz(karte) {
      const p = PebsLeiste.stand(karte), neu = !PebsLeiste.mzDa(p);
      p.mz = Date.now();
      if (neu && p.knoten) PebsLeiste.leiste(karte); // jetzt ist bekannt, dass es Schalter gibt: Zahnrad zeigen
      return p.einst && p.knoten ? p.knoten.querySelector("#pl-mz") : null;
    }

    static mzDa(p) { return Date.now() - p.mz < 20000; }

    static esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

    static bauen(karte) {
      const p = PebsLeiste.stand(karte);
      if (p.knoten) return p.knoten;
      const k = p.knoten = document.createElement("div");
      k.id = "pl";
      const zu = (name, icon, text) => `<div id="pl-${name}" class="pl pl-${name}" hidden><button type="button" class="pl-zu" data-pl="${name}-zu" title="${text} schließen"><ha-icon icon="${icon}"></ha-icon><span>${text}</span><i class="pl-version"></i><b>▴</b></button><div id="pl-${name}-inhalt" class="pl-inhalt"></div>${name === "einst" ? `<div id="pl-mz" class="pl-inhalt pl-mz"></div>` : ""}<button type="button" class="pl-zu unten" data-pl="${name}-zu" data-unten="1" title="${text} schließen"><b>▴</b>${text} schließen</button></div>`;
      k.innerHTML = `<style>${PebsLeiste.stil()}</style><div id="pl-leiste"></div>${zu("hilfe", "mdi:help-circle-outline", "Erklärungen")}${zu("einst", "mdi:cog-outline", "Einstellungen")}`;
      return k;
    }

    static binden(karte) {
      const p = PebsLeiste.stand(karte), w = karte.shadowRoot;
      if (p.gebunden || !w || typeof w.addEventListener !== "function") return;
      p.gebunden = true;
      w.addEventListener("click", (ev) => {
        const el = (ev.composedPath?.() || []).find((x) => x?.dataset?.pl);
        if (!el || !p.knoten?.contains(el)) return;
        ev.stopPropagation();
        const a = el.dataset.pl;
        if (a === "hilfe") PebsLeiste.oeffnen(karte, "hilfe", !p.hilfe);
        else if (a === "einst") PebsLeiste.oeffnen(karte, "einst", !p.einst);
        else if (a === "hilfe-zu" || a === "einst-zu") {
          PebsLeiste.oeffnen(karte, a.startsWith("hilfe") ? "hilfe" : "einst", false);
          // unten geschlossen: die Zeile mit den Zeichen wieder ins Bild holen (nur so weit wie nötig)
          if (el.dataset.unten) {
            const z = p.knoten.querySelector("#pl-leiste");
            if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) PebsPosition.zeigen(z);
          }
        }
      }, true);
    }

    static leiste(karte) {
      const p = PebsLeiste.stand(karte), o = p.opt, ziel = p.knoten.querySelector("#pl-leiste");
      const mitHilfe = typeof o.hilfe === "function", mitEinst = typeof o.einst === "function" || PebsLeiste.mzDa(p);
      if (!mitEinst && p.einst) p.einst = false;
      const html = !mitHilfe && !mitEinst ? "" : `<div class="pl-leiste">${mitHilfe ? `<button type="button" class="pl-knopf pl-k-hilfe${p.hilfe ? " an" : ""}" data-pl="hilfe" aria-expanded="${p.hilfe}" aria-label="Erklärungen" title="Erklärungen zu dem, was gerade offen ist"><ha-icon icon="mdi:help-circle-outline"></ha-icon></button>` : ""}${mitEinst ? `<button type="button" class="pl-knopf pl-k-einst${p.einst ? " an" : ""}" data-pl="einst" aria-expanded="${p.einst}" aria-label="Einstellungen" title="Einstellungen${o.geaendert ? " – nicht gespeicherte Änderungen" : ""}"><ha-icon icon="mdi:cog-outline"></ha-icon>${o.geaendert ? `<span class="pl-punkt">•</span>` : ""}</button>` : ""}</div>`;
      if (p.leisteHtml !== html) { ziel.innerHTML = html; p.leisteHtml = html; }
    }

    static zeichnen(karte, opt = {}) {
      const w = karte.shadowRoot;
      if (!w || typeof document === "undefined" || typeof w.insertBefore !== "function") return; // Tests ohne echtes DOM: ohne Zeile
      const p = PebsLeiste.stand(karte);
      p.opt = opt;
      const k = PebsLeiste.bauen(karte);
      PebsLeiste.binden(karte);
      if (w.firstChild !== k) w.insertBefore(k, w.firstChild);
      // Versionsnummer der Karte rechts in der Kopfzeile beider Bereiche (opt.version), statt unten in den Erklärungen
      k.querySelectorAll(".pl-version").forEach((v) => { const nr = opt.version || karte.pebsVersion; const s = nr ? `Version ${nr}` : ""; if (v.textContent !== s) v.textContent = s; });
      PebsLeiste.leiste(karte);
      const teil = (titel, html) => (html ? `<div class="pl-teil"><div class="pl-titel">${titel}</div>${html}</div>` : "");
      const hilfe = k.querySelector("#pl-hilfe"), einst = k.querySelector("#pl-einst");
      // zuerst die Einstellungen: Ihre Erklärung („Zu den Einstellungen“) kann dabei erst entstehen
      einst.hidden = !p.einst;
      const eigen = p.einst && typeof opt.einst === "function" ? opt.einst() || "" : "";
      const ziel = k.querySelector("#pl-einst-inhalt");
      // schonen: Bereich nur bei Änderung neu setzen und nie, während darin getippt wird (Karten, die nur Teile neu zeichnen)
      const aktiv = w.activeElement, tippt = opt.schonen && aktiv && ziel.contains(aktiv) && /^(INPUT|TEXTAREA|SELECT)$/.test(aktiv.tagName);
      if (!(opt.schonen && (tippt || p.einstHtml === eigen))) { ziel.innerHTML = eigen; p.einstHtml = eigen; }
      ziel.hidden = !eigen;
      const hilfeAuf = p.hilfe && typeof opt.hilfe === "function";
      hilfe.hidden = !hilfeAuf;
      const hilfeHtml = hilfeAuf
        ? (p.einst && opt.einstHilfe ? teil("Zu den Einstellungen", typeof opt.einstHilfe === "function" ? opt.einstHilfe() : opt.einstHilfe) : "")
          + (opt.hilfe() || []).filter(Boolean).map(([t, h]) => teil(t, h)).join("")
        : "";
      // schonen: Aufgeklapptes bleibt offen, solange sich der Text nicht ändert
      if (!(opt.schonen && p.hilfeHtml === hilfeHtml)) { k.querySelector("#pl-hilfe-inhalt").innerHTML = hilfeHtml; p.hilfeHtml = hilfeHtml; }
    }

    static stil() {
      const grund = "var(--card-background-color, var(--ha-card-background, #fff))";
      return `
        #pl { display: block; color: var(--primary-text-color); font-size: 14px; }
        .pl-leiste { display: flex; justify-content: flex-end; align-items: center; gap: 2px; min-height: 32px; padding: 0 8px; }
        .pl-knopf { position: relative; flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
        .pl-knopf:hover, .pl-knopf:focus-visible { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 10%, transparent); outline: none; }
        .pl-knopf.pl-k-einst.an { color: #1976d2; } .pl-knopf.pl-k-hilfe.an { color: var(--success-color, #43a047); }
        .pl-punkt { position: absolute; top: -2px; right: 4px; font-size: 20px; line-height: 1; color: var(--accent-color, #ff9800); }
        .pl { --pl-farbe: #1976d2; --pl-grund: color-mix(in srgb, var(--primary-text-color) 7%, ${grund}); --pl-kopf: color-mix(in srgb, var(--primary-text-color) 28%, ${grund});
          margin: 0 8px 8px; border: 2px solid var(--pl-farbe); border-radius: 12px; overflow: hidden; background: var(--pl-grund); color: var(--primary-text-color); }
        .pl[hidden], .pl-inhalt[hidden] { display: none; }
        .pl-hilfe { --pl-farbe: var(--success-color, #43a047); --pl-grund: color-mix(in srgb, var(--success-color, #43a047) 9%, ${grund}); --pl-kopf: color-mix(in srgb, var(--success-color, #43a047) 46%, ${grund}); }
        .pl-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--pl-farbe); font: inherit; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
        .pl-zu span { flex: 1; min-width: 0; } .pl-zu .pl-version { flex: none; font-style: normal; font-weight: 400; font-size: 12px; opacity: .9; } .pl-zu b { flex: none; font-size: 13px; padding: 0 6px; }
        .pl-zu.unten { justify-content: center; font-weight: 500; } .pl-zu.unten b { padding: 0 6px 0 0; }
        .pl-inhalt { padding: 6px 12px 8px; } .pl-mz:empty { display: none; } .pl-inhalt:not([hidden]) + .pl-mz { border-top: 1px solid var(--divider-color); }
        .pl-titel { margin: 10px -12px 4px; padding: 6px 12px; background: var(--pl-kopf); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--primary-text-color); }
        .pl-hilfe .pl-inhalt { padding-top: 0; } .pl-hilfe .pl-teil:first-child > .pl-titel { margin-top: 0; }
        .pl-einst #pl-einst-inhalt h3, .pl-einst #pl-einst-inhalt h4 { margin: 14px -12px 8px; padding: 6px 12px; background: var(--pl-kopf); font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
        .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: -6px; }
        /* Einstellungen, die die Karte bisher als eigenen Kasten (.einst) in sich zeigte: ohne dessen Rahmen */
        #pl .pl-einst .einst { border: 0; border-radius: 0; padding: 0; margin: 0; background: none; }
        /* Einstellungen, die die Karte bisher als Fenster (.dialog) zeigte: hier ohne Kasten, Schatten und feste Breite */
        #pl .pl-einst .dialog { position: static; width: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; overflow: visible; transform: none; animation: none; }
        /* … oder als Kasten in der Kopfzeile (.panel.settings mit eigener Überschrift .p-title) */
        #pl .pl-einst .panel { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; }
        #pl .pl-einst .panel > .p-title:first-child { display: none; }
        /* Erklärungen als Zeilen – gleich, wie die Karte ihre zugeklappten Erklärungen baut (details.pebs-hilfe, .hilfe, .erkl …) */
        #pl .pl-hilfe details { margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
        #pl .pl-hilfe details + details { border-top: 1px solid color-mix(in srgb, var(--pl-farbe) 18%, transparent); }
        #pl .pl-hilfe details > summary { display: flex; align-items: center; gap: 6px; margin: 0; padding: 8px 0; font-size: 14px; font-weight: 400; color: var(--primary-text-color); cursor: pointer; list-style: none; }
        #pl .pl-hilfe details > summary::-webkit-details-marker { display: none; }
        #pl .pl-hilfe details > summary ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--secondary-text-color); transform: none; }
        #pl .pl-hilfe details > summary .pebs-hilfe-pfeil, #pl .pl-hilfe details > summary .pfeil, #pl .pl-hilfe details > summary ha-icon[icon^="mdi:chevron"] { display: none; }
        #pl .pl-hilfe details > :not(summary) { font-size: 13.5px; line-height: 1.45; color: var(--primary-text-color); }
        #pl .pl-hilfe details ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
        #pl .pl-hilfe details p { margin: 6px 0 0; }
        /* Aufklappbare Zeilen hinterlegt: zugeklappt grau, aufgeklappt oben und unten in der Farbe des Bereichs (hellgrün bzw. hellblau) */
        .pl { --pl-zeile: color-mix(in srgb, var(--primary-text-color) 9%, var(--pl-grund)); --pl-zeile-offen: color-mix(in srgb, var(--pl-farbe) 26%, var(--pl-grund)); }
        #pl .pl details > summary { background-color: var(--pl-zeile); }
        #pl .pl details[open] > summary, #pl .pl details[open]::after { background-color: var(--pl-zeile-offen); }
        #pl .pl details[open]::after { border-top: 0; color: var(--primary-text-color); }
        #pl .pl-hilfe details > summary { margin: 0 -12px; padding: 4px 42px 4px 12px; min-height: 0; }
        #pl .pl-hilfe details > summary::after { right: 12px; }
        #pl .pl-hilfe details[open]::after { margin: 10px -12px 0; padding: 2px 42px 2px 12px; background-position: right 12px center; }
        #pl .pl-einst details[open]::after { padding-top: 2px; padding-bottom: 2px; }
        /* Keine feinen Trennlinien zwischen den Abschnitten der Einstellungen: Die Überschriften-Balken trennen schon */
        #pl .pl-einst #pl-einst-inhalt section { border-top: 0; border-bottom: 0; margin: 0; padding: 0; }
        /* Kein Leerraum vor den Überschriften-Balken: oben direkt unter der Kopfzeile, dazwischen nur 6 px Luft zum Inhalt davor */
        #pl .pl-einst .pl-inhalt { padding-top: 0; }
        #pl .pl-einst #pl-einst-inhalt h3, #pl .pl-einst #pl-einst-inhalt h4 { margin-top: 6px; }
        #pl .pl-einst #pl-einst-inhalt > :first-child > h3:first-child, #pl .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, #pl .pl-einst #pl-einst-inhalt > h3:first-child, #pl .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: 0; }
        #pl .pl-einst #pl-einst-inhalt section > :last-child { margin-bottom: 0; }
        #pl .pl-einst #pl-einst-inhalt hr { display: none; }
        #pl .pl-hilfe details > :not(summary) { margin-top: 8px; }
        @media print { #pl { display: none; } }
      `;
    }
  }
  // ------------------------------------------------------------------ Ende „Fragezeichen und Zahnrad“

  // ------------------------------------------------------------------ Markieren und kopieren (gleich in allen peBs-Karten)
  // Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none). Der Baustein macht Texte und Zahlen der
  // Karte wieder markierbar (am Handy lange drücken, am Rechner ziehen oder doppelklicken); Knöpfe, Reiter und Schalter
  // bleiben ausgenommen. Solange etwas markiert oder ein Zettel offen ist, hält halten() das Neuzeichnen an und holt es
  // danach nach. Der Klick am Ende einer Markierung löst nichts aus. In Diagrammen öffnet ein Tipp auf einen Teil mit
  // data-tip (HTML) oder SVG-<title> einen Zettel mit den Werten: Er bleibt stehen, bis woanders getippt wird, lässt sich
  // markieren und kopiert mit „Kopieren“ alles. zeigen(html|{text}, ereignis, element[, behaelter]) öffnet ihn auch für eigene Tooltips.
  // Optionen: nurIn = nur diese Teile markierbar, tips = eigene Tooltips der Karte (bei offenem Zettel ausgeblendet),
  // aktionen = weitere Teile, die selbst etwas tun (dort kein Zettel), titel = auch der Hinweistext (title) von HTML-Teilen.
  class PebsMarkieren {
    constructor(wurzel, optionen = {}) {
      this.wurzel = wurzel;
      this.opt = optionen;
      this.wartet = new Map(); // aufgeschobenes Neuzeichnen, je Aufruf nur das letzte
      this.zettelEl = null;
      this.tippsBlatt = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsMarkieren.stil(optionen));
        const neu = [blatt];
        if (optionen.tips) {
          this.tippsBlatt = new CSSStyleSheet();
          this.tippsBlatt.replaceSync(`${optionen.tips} { visibility:hidden !important; }`);
          this.tippsBlatt.disabled = true;
          neu.push(this.tippsBlatt);
        }
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), ...neu];
      } catch (e) {
        /* ältere Browser: ohne eigenen Stil */
      }
      if (!wurzel || typeof wurzel.addEventListener !== "function") return; // ohne echtes DOM (Tests)
      wurzel.addEventListener("pointerdown", (e) => this._runter(e), true);
      wurzel.addEventListener("click", (e) => this._klickVorher(e), true);
      wurzel.addEventListener("click", (e) => this._klickNachher(e));
      PebsMarkieren.global();
    }

    static stil(o) {
      return `${o.nurIn || ":host"} { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
      ${PebsMarkieren.NICHT_MARKIERBAR} { -webkit-user-select:none; user-select:none; }
      input, textarea, [contenteditable]:not([contenteditable="false"]) { -webkit-user-select:text; user-select:text; }
      .pebs-mk-zettel { position:absolute; z-index:30; box-sizing:border-box; min-width:130px; max-width:min(300px, calc(100% - 8px));
        padding:8px 10px 6px; border-radius:10px; border:1px solid var(--divider-color, #ddd); text-align:left; white-space:normal;
        background:var(--card-background-color, var(--ha-card-background, #fff)); color:var(--primary-text-color, #212121);
        box-shadow:0 4px 14px rgba(0,0,0,.22); font-size:.82rem; line-height:1.4; font-weight:normal; letter-spacing:normal;
        -webkit-user-select:text; user-select:text; pointer-events:auto; cursor:auto; }
      .pebs-mk-inhalt { overflow-wrap:anywhere; }
      .pebs-mk-inhalt.pebs-mk-text { white-space:pre-line; }
      .pebs-mk-leiste { display:flex; justify-content:flex-end; gap:6px; margin-top:6px; }
      .pebs-mk-zettel button { all:unset; display:inline-flex; align-items:center; box-sizing:border-box; padding:3px 10px; min-height:26px;
        border-radius:13px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.78rem; line-height:1.2;
        color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
      .pebs-mk-zettel button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
      .pebs-mk-zettel button.pebs-mk-zu { color:var(--secondary-text-color, #727272); }`;
    }

    // Markierter Text in dieser Karte?
    markiert() {
      let s = null;
      try {
        s = this.wurzel.getSelection ? this.wurzel.getSelection() : document.getSelection();
      } catch (e) {
        s = null;
      }
      if (!s || s.isCollapsed || !s.rangeCount || !String(s).trim()) return false;
      const drin = (n) => !!n && (n === this.wurzel.host || this.wurzel.contains(n));
      if (drin(s.anchorNode) || drin(s.focusNode)) return true;
      try {
        const r = s.getComposedRanges ? s.getComposedRanges({ shadowRoots: [this.wurzel] })[0] : null;
        return !!r && (drin(r.startContainer) || drin(r.endContainer));
      } catch (e) {
        return false;
      }
    }

    belegt() {
      if (this.zettelEl && !this.zettelEl.isConnected) this.zettelZu(false);
      return !!this.zettelEl || this.markiert();
    }

    // Am Anfang des Neuzeichnens: if (this._mk.halten(() => this._render())) return; – später kommt jeder Aufruf einmal dran
    halten(weiter) {
      if (!this.belegt()) return false;
      const k = String(weiter);
      this.wartet.delete(k);
      this.wartet.set(k, weiter);
      PebsMarkieren.wartende.add(this);
      return true;
    }

    nachholen() {
      if (PebsMarkieren.unten || this.belegt()) return;
      PebsMarkieren.wartende.delete(this);
      const alle = [...this.wartet.values()];
      this.wartet.clear();
      alle.forEach((f) => {
        try {
          f();
        } catch (e) {
          console.error(e);
        }
      });
    }

    // Knopf antippen beendet die Markierung, damit er wirkt; in Text tippen erledigt der Browser selbst
    _runter(e) {
      if (e.button || !this.markiert()) return;
      let weg = !!this.opt.nurIn;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) {
          weg = true;
          break;
        }
        const st = getComputedStyle(el);
        const us = st.userSelect || st.webkitUserSelect;
        if (us && us !== "auto") {
          weg = us === "none";
          break;
        }
      }
      if (weg) {
        try {
          document.getSelection().removeAllRanges();
        } catch (e2) {
          /* nichts */
        }
      }
    }

    // Ende einer Markierung (ziehen, doppelt oder dreifach klicken): nicht auf- und zuklappen oder auswählen
    _klickVorher(e) {
      if (e.button || !this.markiert()) return;
      let zusammenfassung = false;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) return;
        if (el.localName === "summary") zusammenfassung = true;
      }
      e.stopImmediatePropagation();
      e.stopPropagation();
      if (zusammenfassung) e.preventDefault();
    }

    _klickNachher(e) {
      if (e.button || this.markiert()) return;
      let quelle = null;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.classList.contains("pebs-mk-zettel") || el.matches(PebsMarkieren.AKTION)) return;
        if (this.opt.aktionen && el.matches(this.opt.aktionen)) return;
        if (!quelle) quelle = PebsMarkieren.quelle(el, this.opt.titel);
      }
      if (!quelle) return;
      // erst nach den Klick-Handlern der Karte: zeichnet sie dabei neu, war es eine Aktion – dann kein Zettel
      const pfad = e.composedPath();
      const ort = { clientX: e.clientX, clientY: e.clientY, composedPath: () => pfad };
      setTimeout(() => {
        if (quelle.el.isConnected && !this.markiert()) {
          this.zeigen(quelle.html != null ? quelle.html : { text: quelle.text }, ort, quelle.el);
        }
      }, 0);
    }

    static quelle(el, mitTitel) {
      const tip = el.getAttribute("data-tip");
      if (tip && tip.trim()) return { el, html: tip };
      if (typeof SVGElement !== "undefined" && el instanceof SVGElement) {
        const t = [...el.children].find((k) => k.localName === "title");
        const text = t ? t.textContent.trim() : "";
        if (text) return { el, text };
      }
      const titel = mitTitel ? (el.getAttribute("title") || "").trim() : "";
      return titel ? { el, text: titel } : null;
    }

    // Zettel mit den Werten (html: Text mit HTML der Karte, sonst { text }); behaelter: wohin (auch die Wurzel selbst)
    zeigen(inhaltWert, ereignis, el, behaelter) {
      this.zettelZu(false);
      const pfad = ereignis && ereignis.composedPath ? ereignis.composedPath() : [];
      // Kind ohne eigenes Schatten-DOM (dort würde der Zettel nicht gezeigt), sonst die Wurzel selbst
      const ohne = (x) => x && x.nodeType === 1 && !x.shadowRoot && !/^(style|link|script|template)$/.test(x.localName);
      behaelter = behaelter
        || pfad.find((x) => x && x.localName === "ha-card" && this.wurzel.contains(x))
        || (el && el.closest && el.closest("ha-card"))
        || this.wurzel.querySelector("ha-card")
        || [...this.wurzel.children].find(ohne)
        || this.wurzel;
      const mass = behaelter.host || behaelter; // an der Wurzel selbst: an der Karte messen
      const z = document.createElement("div");
      z.className = "pebs-mk-zettel";
      z.setAttribute("role", "dialog");
      z.setAttribute("aria-label", "Werte");
      z.innerHTML = '<div class="pebs-mk-inhalt"></div><div class="pebs-mk-leiste">'
        + '<button type="button" class="pebs-mk-kopieren">Kopieren</button>'
        + '<button type="button" class="pebs-mk-zu" title="Schließen" aria-label="Schließen">✕</button></div>';
      const inhalt = z.firstElementChild;
      if (typeof inhaltWert === "string") inhalt.innerHTML = inhaltWert;
      else {
        inhalt.textContent = (inhaltWert && inhaltWert.text) || "";
        inhalt.classList.add("pebs-mk-text");
      }
      z.querySelector(".pebs-mk-kopieren").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const k = ev.currentTarget;
        const ok = await PebsMarkieren.kopieren(inhalt.innerText.trim());
        k.textContent = ok ? "✓ Kopiert" : "✗ Nicht kopiert";
        clearTimeout(k._uhr);
        k._uhr = setTimeout(() => { k.textContent = "Kopieren"; }, 1800);
      });
      z.querySelector(".pebs-mk-zu").addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.zettelZu();
      });
      if (getComputedStyle(mass).position === "static") mass.style.position = "relative";
      behaelter.appendChild(z);
      this.zettelEl = z;
      PebsMarkieren.offen.add(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = false;
      this._legen(z, mass, ereignis, el);
    }

    _legen(z, b, e, el) {
      const er = el && el.getBoundingClientRect ? el.getBoundingClientRect() : b.getBoundingClientRect();
      const x = e && e.clientX ? e.clientX : er.left + er.width / 2;
      const y = e && e.clientY ? e.clientY : er.top + er.height / 2;
      const br = b.getBoundingClientRect();
      const ox = br.left + b.clientLeft;
      const oy = br.top + b.clientTop;
      const zb = z.offsetWidth;
      const zh = z.offsetHeight;
      const bb = b.clientWidth;
      const bh = b.clientHeight;
      const links = Math.max(4, Math.min(x - ox - zb / 2, bb - zb - 4));
      let oben = y - oy + 16;
      if (oben + zh > bh - 4 && y - oy - zh - 16 >= 4) oben = y - oy - zh - 16;
      const st = getComputedStyle(b);
      const schneidet = st.overflowX !== "visible" || st.overflowY !== "visible";
      if (schneidet && (oben + zh > bh - 2 || oben < 2 || zb > bb - 8)) {
        // Karte zu klein und schneidet ab: über allem am Bildschirm festmachen
        z.style.position = "fixed";
        const fl = Math.max(4, Math.min(x - zb / 2, window.innerWidth - zb - 4));
        const fo = y + 16 + zh > window.innerHeight - 4 ? Math.max(4, y - zh - 16) : y + 16;
        z.style.left = `${fl}px`;
        z.style.top = `${fo}px`;
        const ist = z.getBoundingClientRect(); // ein Vorfahr mit transform verschiebt „fixed“ – ausgleichen
        z.style.left = `${2 * fl - ist.left}px`;
        z.style.top = `${2 * fo - ist.top}px`;
        return;
      }
      z.style.left = `${links}px`;
      z.style.top = `${oben}px`;
    }

    zettelZu(nachholen = true) {
      if (this.zettelEl) this.zettelEl.remove();
      this.zettelEl = null;
      PebsMarkieren.offen.delete(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = true;
      if (nachholen) PebsMarkieren.spaeter();
    }

    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    static spaeter(ms = 150) {
      clearTimeout(PebsMarkieren.uhr);
      PebsMarkieren.uhr = setTimeout(() => [...PebsMarkieren.wartende].forEach((m) => m.nachholen()), ms);
    }

    static global() {
      if (PebsMarkieren.bereit || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
      PebsMarkieren.bereit = true;
      document.addEventListener("selectionchange", () => PebsMarkieren.spaeter());
      window.addEventListener("pointerdown", (e) => {
        PebsMarkieren.unten = true;
        const pfad = e.composedPath();
        [...PebsMarkieren.offen].forEach((m) => {
          if (!pfad.includes(m.zettelEl)) m.zettelZu();
        });
        // Tipp außerhalb einer wartenden Karte beendet deren Markierung – wo nichts markierbar ist, hebt der Browser
        // sie sonst nicht auf und die Karte bliebe angehalten
        if (!e.button) {
          [...PebsMarkieren.wartende].forEach((m) => {
            if (!pfad.includes(m.wurzel.host) && m.markiert()) {
              try {
                document.getSelection().removeAllRanges();
              } catch (e2) {
                /* nichts */
              }
            }
          });
        }
      }, true);
      const hoch = () => {
        PebsMarkieren.unten = false;
        PebsMarkieren.spaeter(300);
      };
      window.addEventListener("pointerup", hoch, true);
      window.addEventListener("pointercancel", hoch, true);
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") [...PebsMarkieren.offen].forEach((m) => m.zettelZu());
      }, true);
    }
  }
  PebsMarkieren.wartende = new Set();
  PebsMarkieren.offen = new Set();
  PebsMarkieren.unten = false;
  PebsMarkieren.LEER = { halten: () => false, zeigen() {}, zettelZu() {}, markiert: () => false };
  PebsMarkieren.STEUERUNG = "button, a[href], input, select, textarea, label, option, [role=tab], [role=link], [role=menuitem], "
    + "[role=option], [role=checkbox], [role=switch], [role=slider], [contenteditable]:not([contenteditable=false]), ha-icon-button, "
    + "ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-select, ha-textfield, ha-slider, ha-formfield";
  PebsMarkieren.AKTION = `${PebsMarkieren.STEUERUNG}, summary, [role=button], [data-aktion], [data-action], [data-a], [data-tab], [data-pick], [onclick]`;
  PebsMarkieren.NICHT_MARKIERBAR = "button, label, select, option, [role=tab], [role=switch], [role=checkbox], [draggable=true], "
    + "ha-icon, ha-svg-icon, ha-state-icon, ha-icon-button, ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-slider, ha-select";
  // ------------------------------------------------------------------ Ende „Markieren und kopieren“

  // ------------------------------------------------------------------ Weitergeben (gleich in allen peBs-Karten)
  // Unter Einschätzungen – Befunden, Hinweisen, Empfehlungen, Auswertungen und Antworten von Claude – stehen drei Knöpfe:
  // „Kopieren“ legt Titel und Text in die Zwischenablage (auch ohne HTTPS). „Teilen“ schickt sie an eine App: in der
  // Android-App von Home Assistant über die Android-Auswahl „Teilen mit …“ (ein intent:-Link, den die App an Android
  // weiterreicht), im Browser mit HTTPS über die Teilen-Funktion des Systems, sonst wird kopiert. „Als Aufgabe“ öffnet das
  // Formular „Neue Aufgabe“ von peBs Familienaufgaben vorausgefüllt über der Seite (ohne Familienaufgaben fehlt der Knopf).
  // Angelegte Aufgaben merkt sich peBs Familienaufgaben (ab 1.13.0, Feld „verweis“ = Schlüssel des Eintrags): In der
  // Leiste steht dann auf jedem Gerät „Als Aufgabe angelegt: …“ mit Link (bei älteren Fassungen nur auf diesem Gerät).
  // Karte: PebsWeitergeben.knoepfe(this, { id, titel, text, quelle, tags, aufgabe, notiz, kopieren, betreff }) gibt die
  // Leiste als HTML zurück – id = fester Schlüssel des Eintrags (sonst der Titel), quelle = Name der Integration, aufgabe =
  // Titel der Aufgabe (sonst titel), notiz = Notiz der Aufgabe (sonst Titel, Text und Herkunft), kopieren = nur dieser Text
  // beim Kopieren, frist bzw. geplant = Frist bzw. Termin der Aufgabe (JJJJ-MM-TT; ab peBs Familienaufgaben 1.13.0).
  // Die Klicks fängt der Baustein selbst an this.shadowRoot ab, in der Erfassungsphase – so klappt ein
  // umgebender Klick-Bereich nichts auf oder zu. PebsWeitergeben.text(...teile) setzt Zeilen ohne leere Teile zusammen.
  class PebsWeitergeben {
    static knoepfe(karte, e, opt = {}) {
      if (!karte || !e || !(e.titel || e.text)) return "";
      const k = PebsWeitergeben.schluessel(e);
      PebsWeitergeben.ablegen(karte, k, e);
      PebsWeitergeben.binden(karte);
      const esc = PebsWeitergeben.esc;
      const knopf = (art, icon, text, hinweis) => `<button type="button" class="pebs-wg-knopf" data-pebs-wg="${art}" data-pebs-wg-k="${k}" title="${esc(hinweis)}"><ha-icon icon="${icon}"></ha-icon><span>${text}</span></button>`;
      return `<div class="pebs-wg${opt.klasse ? ` ${esc(opt.klasse)}` : ""}" data-pebs-wg-leiste="${k}">`
        + knopf("kopieren", "mdi:content-copy", "Kopieren", "Text in die Zwischenablage kopieren")
        + knopf("teilen", "mdi:share-variant", "Teilen", "An eine App senden, z. B. WhatsApp oder E-Mail")
        + (PebsWeitergeben.aufgabenDa(karte) ? knopf("aufgabe", "mdi:clipboard-plus-outline", "Als Aufgabe", "Als Aufgabe in peBs Familienaufgaben anlegen – das Formular öffnet sich vorausgefüllt") : "")
        + PebsWeitergeben.angelegtHtml(k) + "</div>";
    }

    // Zeilen zusammensetzen: leere Teile fallen weg, Listen werden aufgelöst
    static text(...teile) {
      return teile.flat(3).map((t) => (t === null || t === undefined || t === false ? "" : String(t).trim())).filter(Boolean).join("\n");
    }

    static schluessel(e) {
      const s = `${e.quelle || ""}|${e.id || e.titel || e.text || ""}`;
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return `w${h.toString(36)}`;
    }

    static ablegen(karte, k, e) {
      if (!karte.__pebsWg) karte.__pebsWg = new Map();
      const m = karte.__pebsWg;
      m.delete(k);
      m.set(k, e);
      if (m.size > 600) [...m.keys()].slice(0, 300).forEach((alt) => m.delete(alt));
    }

    static binden(karte) {
      const w = karte.shadowRoot;
      if (!w || typeof w.addEventListener !== "function") return;
      if (!w.__pebsWgBlatt) {
        try {
          w.__pebsWgBlatt = new CSSStyleSheet();
          w.__pebsWgBlatt.replaceSync(PebsWeitergeben.STIL);
        } catch (x) {
          w.__pebsWgBlatt = "ohne"; // ältere Browser: ohne eigenen Stil
        }
      }
      // Setzt eine Karte ihre Stile später neu, den eigenen wieder dazunehmen
      if (w.__pebsWgBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsWgBlatt)) {
        try {
          w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsWgBlatt];
        } catch (x) {
          /* ohne eigenen Stil */
        }
      }
      if (!PebsWeitergeben.karten) PebsWeitergeben.karten = new Set();
      PebsWeitergeben.karten.add(karte);
      PebsWeitergeben.verweiseLaden(karte);
      if (w.__pebsWgAn) return;
      w.__pebsWgAn = true;
      w.addEventListener("click", (ev) => {
        const el = ev.target && ev.target.closest ? ev.target.closest("[data-pebs-wg]") : null;
        if (!el) return;
        ev.preventDefault();
        ev.stopPropagation();
        PebsWeitergeben.klick(karte, el);
      }, true);
    }

    static async klick(karte, el) {
      const art = el.dataset.pebsWg;
      if (art === "oeffnen") {
        PebsWeitergeben.navigieren(el.getAttribute("href"));
        return;
      }
      if (el.disabled) return;
      const k = el.dataset.pebsWgK;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      if (!e) return;
      if (art === "kopieren") {
        const ok = await PebsWeitergeben.kopieren(PebsWeitergeben.kopierText(e));
        PebsWeitergeben.meldung(karte, el, ok ? "Kopiert" : "Kopieren ging nicht", ok);
      } else if (art === "teilen") {
        await PebsWeitergeben.teilen(karte, el, e);
      } else if (art === "aufgabe") {
        await PebsWeitergeben.alsAufgabe(karte, el, e, k);
      }
    }

    static kopierText(e) {
      if (e.kopieren !== undefined && e.kopieren !== null) return String(e.kopieren);
      return [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean).join("\n\n");
    }

    static teilText(e) {
      const teile = [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean);
      if (e.quelle) teile.push(`– aus ${e.quelle} (Home Assistant)`);
      return teile.join("\n\n");
    }

    static kuerzen(t, n) {
      const x = String(t || "").trim();
      return x.length <= n ? x : `${x.slice(0, n - 1).trimEnd()}…`;
    }

    // Zwischenablage – ohne HTTPS (lokale Adresse, VPN) gibt es navigator.clipboard nicht, dann über ein Textfeld
    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (x) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      try {
        feld.setSelectionRange(0, text.length);
      } catch (x) {
        /* nicht überall nötig */
      }
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (x) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    // Android-App von Home Assistant (WebView mit der Schnittstelle „externalApp“)
    static androidApp() {
      const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
      return !!window.externalApp || (/Android/i.test(ua) && /Home ?Assistant\//i.test(ua));
    }

    // Die WebView der Android-App kennt navigator.share nicht – dort öffnet ein intent:-Link die Auswahl „Teilen mit …“
    static async teilen(karte, el, e) {
      const titel = e.betreff || e.titel || "";
      const text = PebsWeitergeben.teilText(e);
      if (PebsWeitergeben.androidApp()) {
        const k = encodeURIComponent;
        window.location.href = `intent:#Intent;action=android.intent.action.SEND;type=text/plain;S.android.intent.extra.SUBJECT=${k(titel)};S.android.intent.extra.TEXT=${k(text)};end`;
        return;
      }
      if (navigator.share) {
        try {
          await navigator.share({ title: titel, text });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return; // Auswahl geschlossen
        }
      }
      const ok = await PebsWeitergeben.kopieren(text);
      PebsWeitergeben.meldung(karte, el, ok ? "Kopiert – in der App einfügen" : "Teilen geht hier nicht", ok);
    }

    static aufgabenDa(karte) {
      const h = karte && karte._hass;
      return !!((h && h.services && h.services.familienaufgaben)
        || (typeof customElements !== "undefined" && customElements.get(PebsWeitergeben.FA_KARTE)));
    }

    // Sprunglink zur Aufgabe auf der Seite mit der Karte von peBs Familienaufgaben (Option „Link“ der Integration)
    static faLink(hass, id) {
      const st = (hass && hass.states) || {};
      let s = st["sensor.familienaufgaben"];
      if (!s) {
        const n = Object.keys(st).find((x) => x.startsWith("sensor.familienaufgaben") && "in_planung" in ((st[x] && st[x].attributes) || {}));
        s = n ? st[n] : null;
      }
      const basis = (s && s.attributes && s.attributes.link) || "/familienaufgaben";
      return `${basis}${basis.includes("?") ? "&" : "?"}aufgabe=${encodeURIComponent(id)}`;
    }

    // Formular von peBs Familienaufgaben vorausgefüllt über dieser Seite (ab Familienaufgaben 1.10.0); ältere Fassungen
    // legen nach Rückfrage direkt an. Abbrechen, Schließen oder die Zurück-Taste legen nichts an.
    static async alsAufgabe(karte, el, e, k) {
      const hass = karte._hass;
      const vorlage = {
        titel: PebsWeitergeben.kuerzen(String(e.aufgabe || e.titel || e.text || "").replace(/\s+/g, " "), 120),
        notiz: PebsWeitergeben.kuerzen(e.notiz || PebsWeitergeben.teilText(e), 5000),
        tags: Array.isArray(e.tags) ? e.tags : e.tags ? [e.tags] : [],
        quelle: e.quelle || "",
        verweis: k,
      };
      const tag = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || "")) ? String(x) : "");
      if (tag(e.frist)) vorlage.frist = tag(e.frist);
      if (tag(e.geplant)) vorlage.geplant = tag(e.geplant);
      const K = typeof customElements !== "undefined" ? customElements.get(PebsWeitergeben.FA_KARTE) : null;
      let r = null;
      el.disabled = true;
      try {
        if (K && typeof K.neueAufgabe === "function") {
          r = await K.neueAufgabe(hass, vorlage); // null = abgebrochen
        } else if (hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.speichern) {
          // eslint-disable-next-line no-alert
          if (!confirm(`Aufgabe „${vorlage.titel}“ in peBs Familienaufgaben anlegen?`)) return;
          const aufgabe = { titel: vorlage.titel, notiz: vorlage.notiz, tags: vorlage.tags };
          if (vorlage.frist) aufgabe.frist = vorlage.frist;
          if (vorlage.geplant) aufgabe.geplant = vorlage.geplant;
          aufgabe.verweis = k;
          const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "speichern", service_data: { aufgabe }, return_response: true });
          const a = (w && w.response) || {};
          if (!a.ok || !a.aufgabe) throw new Error(a.fehler || "Speichern ging nicht.");
          r = { id: a.aufgabe.id, titel: a.aufgabe.titel };
          PebsWeitergeben.meldung(karte, el, "Aufgabe angelegt", true);
        } else {
          PebsWeitergeben.meldung(karte, el, "peBs Familienaufgaben fehlt", false);
        }
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      } finally {
        el.disabled = false;
      }
      if (r && r.id) {
        const mitVerweis = !!(hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.verweise);
        PebsWeitergeben.merken(k, { id: r.id, titel: r.titel || vorlage.titel, link: r.link || PebsWeitergeben.faLink(hass, r.id), verweis: mitVerweis });
        PebsWeitergeben.angelegtZeigen(karte, k);
        PebsWeitergeben.verweiseLaden(karte, true);
      }
    }

    // Angelegte Aufgaben aus peBs Familienaufgaben (ab 1.13.0): Verweis → { id, titel, status, link } – für alle Karten
    // der Seite zusammen, höchstens einmal je Minute (sofort = nach dem Anlegen); ohne den Dienst bleibt es beim Gerät
    static async verweiseLaden(karte, sofort = false) {
      const hass = karte && karte._hass;
      if (!hass || !hass.services || !hass.services.familienaufgaben || !hass.services.familienaufgaben.verweise) return;
      const s = PebsWeitergeben.server || (PebsWeitergeben.server = { zeit: 0, laeuft: null, liste: null });
      if (s.laeuft) {
        if (!sofort) return;
        await s.laeuft;
      }
      if (!sofort && Date.now() - s.zeit < 60000) return;
      const start = Date.now();
      s.zeit = start;
      s.laeuft = (async () => {
        try {
          const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "verweise", service_data: {}, return_response: true });
          const v = w && w.response && w.response.verweise;
          if (v && typeof v === "object") {
            s.liste = v;
            s.stand = start;
          }
        } catch (x) {
          /* ohne Liste: nur, was dieses Gerät sich gemerkt hat */
        }
      })();
      await s.laeuft;
      s.laeuft = null;
      for (const k of [...PebsWeitergeben.karten || []]) {
        if (!k.isConnected) PebsWeitergeben.karten.delete(k);
        else if (k.shadowRoot && typeof k.shadowRoot.querySelectorAll === "function") {
          k.shadowRoot.querySelectorAll("[data-pebs-wg-leiste]").forEach((l) => PebsWeitergeben.angelegtZeigen(k, l.dataset.pebsWgLeiste));
        }
      }
    }

    // Aufgabe zu einem Eintrag: aus peBs Familienaufgaben (jedes Gerät), sonst was sich dieses Gerät gemerkt hat
    static angelegt(k) {
      const liste = PebsWeitergeben.server && PebsWeitergeben.server.liste;
      const a = liste && liste[k];
      if (a && a.id) return { id: a.id, titel: a.titel, link: a.link, erledigt: a.status === "erledigt" };
      const g = PebsWeitergeben.gemerkt()[k] || null;
      // mit Verweis angelegt, laut der Liste (geholt nach dem Anlegen) aber nicht mehr da: inzwischen gelöscht
      if (g && g.verweis && liste && (PebsWeitergeben.server.stand || 0) > (g.zeit || 0)) return null;
      return g;
    }

    // Angelegte Aufgaben je Eintrag – nur auf diesem Gerät (Browser bzw. App)
    static gemerkt() {
      if (!PebsWeitergeben.liste) {
        let d = {};
        try {
          d = JSON.parse(window.localStorage.getItem(PebsWeitergeben.SPEICHER) || "{}") || {};
        } catch (x) {
          d = {};
        }
        PebsWeitergeben.liste = d && typeof d === "object" ? d : {};
      }
      return PebsWeitergeben.liste;
    }

    static merken(k, a) {
      PebsWeitergeben.liste = null; // andere Karten haben vielleicht inzwischen etwas gemerkt
      const d = PebsWeitergeben.gemerkt();
      d[k] = { ...a, zeit: Date.now() };
      const alle = Object.entries(d);
      if (alle.length > 300) alle.sort((x, y) => (x[1].zeit || 0) - (y[1].zeit || 0)).slice(0, alle.length - 300).forEach(([n]) => delete d[n]);
      try {
        window.localStorage.setItem(PebsWeitergeben.SPEICHER, JSON.stringify(d));
      } catch (x) {
        /* ohne Speicher nur bis zum Neuladen */
      }
    }

    static angelegtHtml(k) {
      const a = PebsWeitergeben.angelegt(k);
      if (!a || !a.link) return "";
      const esc = PebsWeitergeben.esc;
      return `<span class="pebs-wg-angelegt"><ha-icon icon="mdi:clipboard-check-outline"></ha-icon><span>Als Aufgabe angelegt: <a href="${esc(a.link)}" data-pebs-wg="oeffnen" title="In peBs Familienaufgaben öffnen">${esc(a.titel || "öffnen")}</a>${a.erledigt ? " · erledigt" : ""}</span></span>`;
    }

    static angelegtZeigen(karte, k) {
      const w = karte.shadowRoot;
      if (!w || typeof w.querySelectorAll !== "function") return;
      w.querySelectorAll(`[data-pebs-wg-leiste="${k}"]`).forEach((l) => {
        const alt = l.querySelector(".pebs-wg-angelegt");
        if (alt) alt.remove();
        l.insertAdjacentHTML("beforeend", PebsWeitergeben.angelegtHtml(k));
      });
    }

    // Kurze Rückmeldung am Knopf (ist er inzwischen neu gezeichnet, am neuen)
    static meldung(karte, el, text, ok = true) {
      const w = karte.shadowRoot;
      if (el && !el.isConnected && w && typeof w.querySelector === "function") {
        el = w.querySelector(`[data-pebs-wg="${el.dataset.pebsWg}"][data-pebs-wg-k="${el.dataset.pebsWgK}"]`) || el;
      }
      if (!el || !el.isConnected) return;
      if (el.__pebsWgVorher === undefined) el.__pebsWgVorher = el.innerHTML;
      el.innerHTML = `<ha-icon icon="${ok ? "mdi:check" : "mdi:alert-circle-outline"}"></ha-icon><span>${PebsWeitergeben.esc(text)}</span>`;
      el.classList.toggle("pebs-wg-ok", !!ok);
      el.classList.toggle("pebs-wg-fehler", !ok);
      clearTimeout(el.__pebsWgUhr);
      el.__pebsWgUhr = setTimeout(() => {
        el.innerHTML = el.__pebsWgVorher;
        el.__pebsWgVorher = undefined;
        el.classList.remove("pebs-wg-ok", "pebs-wg-fehler");
      }, 2500);
    }

    static navigieren(pfad) {
      if (!pfad) return;
      if (/^https?:/i.test(pfad)) {
        window.open(pfad, "_blank", "noopener");
        return;
      }
      window.history.pushState(null, "", pfad);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    static esc(s) {
      return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
  }
  PebsWeitergeben.FA_KARTE = "familienaufgaben-karte";
  PebsWeitergeben.SPEICHER = "pebs-weitergeben-aufgaben";
  PebsWeitergeben.liste = null;
  PebsWeitergeben.server = null; // angelegte Aufgaben laut peBs Familienaufgaben (für alle Karten der Seite)
  PebsWeitergeben.karten = null; // Karten mit Leisten – nach dem Laden der Liste die Hinweise auffrischen
  PebsWeitergeben.STIL = `.pebs-wg { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:8px 0 2px; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; min-height:30px;
      padding:4px 12px; margin:0; border-radius:16px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.85rem; line-height:1.2;
      white-space:nowrap; color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:0; color:inherit; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .08); }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf[disabled] { opacity:.55; cursor:progress; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-ok { color:var(--success-color, #43a047); border-color:currentColor; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-fehler { color:var(--error-color, #db4437); border-color:currentColor; white-space:normal; }
    .pebs-wg .pebs-wg-angelegt { flex-basis:100%; display:flex; align-items:center; gap:6px; font-size:.82rem; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-angelegt ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:0; color:var(--success-color, #43a047); }
    .pebs-wg .pebs-wg-angelegt a { color:var(--primary-color, #03a9f4); cursor:pointer; text-decoration:none; }
    @media print { .pebs-wg { display:none !important; } }`;
  // ------------------------------------------------------------------ Ende „Weitergeben“

  // ------------------------------------------------------------------ Verbund (gleich in allen peBs-Karten)
  // peBs-Verbund: Unter jedem Eintrag (Meldung, Hinweis, Aufgabe, Frage …) steht eingeklappt eine Kurzzeile „Dazu in
  // anderen Integrationen: …“ – was die Zentrale im peBs Assistenten (Dienst zusammenhang, ab Assistent 1.69.0) zu
  // diesem Eintrag in den anderen peBs-Integrationen findet: dieselbe Sache dort (mit Stand), Buchungen, Bestellungen,
  // Dokumente, Mails, Claude-Fragen und Aufgaben. Antippen klappt alles auf, „Öffnen“ springt zum Eintrag. Wurde
  // dieselbe Sache woanders erledigt, steht darunter „Erledigt in … am …“. Ohne die Zentrale fehlt die Zeile; findet
  // sie nichts, auch.
  // Karte: PebsVerbund.html(karte, { herkunft, id, schluessel, bezuege }) gibt die Zeile als HTML zurück – herkunft =
  // Domain der Integration, id = Kennung des Eintrags dort, schluessel = Schlüssel aus „Weitergeben“
  // (PebsWeitergeben.schluessel, daran hängen Claude-Fragen und Aufgaben), bezuege = Liste „art:wert“ (buchung:…,
  // vertrag:…, bestellnr:…, vertragsnr:…, paperless:…, mail:…; Beschreibung in docs/verbund.md im Repo
  // peBs-ha-assistent). Die Kurzzeilen aller gezeigten Einträge holt der Baustein gesammelt mit einem Aufruf kurz nach
  // dem Zeichnen (gemerkt PebsVerbund.MERKEN_MS), das Aufgeklappte beim Antippen. Er zeichnet nur seine eigene Zeile
  // neu – die Karte muss dafür nichts tun. Klicks fängt er an this.shadowRoot ab (Erfassungsphase).
  // Buchungen an Ort und Stelle (ab 02.01.2027, statt Sprung in die Kontoauszüge): PebsVerbund.buchungen(karte, id, filter,
  // text) gibt eine Zeile „Buchungen: <text>“ zurück, die beim Antippen die Buchungen aus peBs Kontoauszüge darunter zeigt –
  // filter wie im Dienst „buchungen“ (suche, ids, vertraege …). Fehlt peBs Kontoauszüge, fehlt die Zeile.
  class PebsVerbund {
    static html(karte, e) {
      if (!karte || !e || !e.herkunft || !e.id || !PebsVerbund.da(karte)) return "";
      const k = PebsVerbund.schluessel(e);
      PebsVerbund.eintraege.set(k, {
        herkunft: String(e.herkunft), id: String(e.id), schluessel: e.schluessel ? String(e.schluessel) : "",
        bezuege: (Array.isArray(e.bezuege) ? e.bezuege : []).map(String).slice(0, 80),
      });
      PebsVerbund.binden(karte);
      PebsVerbund.planen(karte, k);
      return `<div class="pebs-vb" data-pebs-vb="${k}">${PebsVerbund.zeile(k)}</div>`;
    }

    static da(karte) {
      const s = karte && karte._hass && karte._hass.services;
      return !!(s && s.pebs_assistent && s.pebs_assistent.zusammenhang);
    }

    static schluessel(e) {
      const s = `${e.herkunft}|${e.id}`;
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return `v${h.toString(36)}`;
    }

    // Kurzzeile (zugeklappt) bzw. alles (aufgeklappt)
    static zeile(k) {
      const esc = PebsVerbund.esc;
      const r = PebsVerbund.cache.get(k);
      if (!r || !r.daten) return "";
      const d = r.daten;
      const erledigt = d.erledigt && d.erledigt.text
        ? `<div class="pebs-vb-erledigt"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>${esc(d.erledigt.text)}</span></div>` : "";
      if (!d.anzahl) return erledigt;
      const auf = PebsVerbund.offen.has(k);
      const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" title="${auf ? "Zuklappen" : "Alles zeigen, was die anderen peBs-Integrationen dazu wissen"}">`
        + `<ha-icon icon="mdi:link-variant"></ha-icon><span><b>Dazu in anderen Integrationen:</b> ${esc(d.kurz || `${d.anzahl} Treffer`)}</span></div>`;
      return kopf + erledigt + (auf ? `<div class="pebs-vb-inhalt">${PebsVerbund.voll(k)}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}` : "");
    }

    // Zeile „Buchungen“, die sich an Ort und Stelle öffnet
    static buchungen(karte, id, filter, text = "") {
      if (!karte?._hass?.services?.pebs_kontoauszuege?.buchungen || !filter) return "";
      const k = `b${PebsVerbund.schluessel({ herkunft: "buchungen", id: `${id}|${JSON.stringify(filter)}` })}`;
      const alt = PebsVerbund.listen.get(k) || {};
      PebsVerbund.listen.set(k, { ...alt, filter, text, zeigen: alt.zeigen || 25 });
      PebsVerbund.binden(karte);
      return `<div class="pebs-vb pebs-vb-b" data-pebs-vb="${k}">${PebsVerbund.buchZeile(k)}</div>`;
    }

    static buchZeile(k) {
      const esc = PebsVerbund.esc;
      const e = PebsVerbund.listen.get(k);
      if (!e) return "";
      const auf = PebsVerbund.offen.has(k);
      const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" aria-expanded="${auf}"><ha-icon icon="mdi:bank-outline"></ha-icon><span><b>Buchungen:</b> ${esc(e.text || "aus den Kontoauszügen")}</span></div>`;
      if (!auf) return kopf;
      const r = e.r;
      const eur = (v) => `${Number(v || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
      const tag = (s) => String(s || "").slice(0, 10).split("-").reverse().join(".");
      const liste = (r && r.buchungen) || [];
      const innen = e.fehler ? `<div class="pebs-vb-klein">${esc(e.fehler)}</div>` : !r ? `<div class="pebs-vb-klein">Buchungen werden geladen …</div>`
        : liste.map((b) => {
          const fund = b.zweck_fund || {};
          return `<div class="pebs-vb-buchung"><div class="pebs-vb-btitel"><b>${esc(b.name_eigen || b.gegenpartei || "Buchung")}</b><b class="${b.betrag < 0 ? "minus" : "plus"}">${eur(b.betrag)}</b></div>`
            + `<div class="pebs-vb-klein">${tag(b.datum)} · ${esc(b.konto || "")} · ${esc(b.kategorie || "")}${b.umbuchung ? " · Umbuchung, zählt nicht mit" : ""}</div>`
            + `<div>${b.betrag > 0 ? "Absender" : "Empfänger"}: <b>${esc(b.empfaenger || b.gegenpartei || "nicht angegeben")}</b></div>`
            + (fund.text ? `<div class="pebs-vb-zweck">${esc(fund.text)}</div>` : "")
            + (b.zweck ? `<div class="${fund.text ? "pebs-vb-klein" : "pebs-vb-zweck"}">${esc(b.zweck)}</div>` : fund.text ? "" : `<div class="minus">Kein Verwendungszweck angegeben</div>`)
            + (b.notiz ? `<div class="pebs-vb-klein">Notiz: ${esc(b.notiz)}</div>` : "") + "</div>";
        }).join("") || `<div class="pebs-vb-klein">Keine passende Buchung in den Kontoauszügen gefunden.</div>`;
      const rest = r ? r.anzahl - liste.length : 0;
      return `${kopf}<div class="pebs-vb-inhalt">${innen}${rest > 0 ? `<div><button type="button" class="pebs-vb-mehr" data-pebs-vb-mehr="${k}" data-pebs-weiter>Weitere ${Math.min(50, rest)} von ${rest} zeigen</button></div>` : ""}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}`;
    }

    static async buchLaden(karte, k) {
      const e = PebsVerbund.listen.get(k);
      if (!e || !karte?._hass) return;
      try {
        const w = await karte._hass.callWS({ type: "call_service", domain: "pebs_kontoauszuege", service: "buchungen", service_data: { sortierung: "datum_ab", ...e.filter, pro_seite: e.zeigen }, return_response: true });
        PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), r: (w && w.response) || { buchungen: [], anzahl: 0 }, fehler: "" });
      } catch (x) {
        PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), fehler: `Buchungen nicht geladen: ${x.message || x}` });
      }
      PebsVerbund.zeichnen(k);
    }

    // Treffer aus den Kontoauszügen: statt „Öffnen“ die Buchung bzw. die Zahlungen des Vertrags gleich dort
    static buchTreffer(t) {
      const q = new URLSearchParams(String(t.link?.pfad || "").split("?")[1] || "");
      const suche = q.get("pebs_suche"), vertrag = q.get("pebs_vertrag");
      const karte = PebsVerbund.karteZuletzt || [...PebsVerbund.karten][0];
      if ((!suche && !vertrag) || !/kontoausz/i.test(t.domain || "") && !vertrag) return "";
      return PebsVerbund.buchungen(karte, `treffer:${suche || vertrag}`, suche ? { suche } : { vertraege: [vertrag] }, suche ? "diese Buchung ganz" : "alle Zahlungen dieses Vertrags");
    }

    static voll(k) {
      const esc = PebsVerbund.esc;
      const r = PebsVerbund.cache.get(k);
      const v = r && r.voll;
      if (!v) return `<div class="pebs-vb-klein">${r && r.vollFehler ? esc(r.vollFehler) : "Wird geladen …"}</div>`;
      const gruppen = v.gruppen || [];
      if (!gruppen.length) return `<div class="pebs-vb-klein">Nichts mehr gefunden.</div>`;
      return gruppen.map((g) => `<div class="pebs-vb-gruppe"><div class="pebs-vb-gname">${g.icon ? `<ha-icon icon="${esc(g.icon)}"></ha-icon>` : ""}${esc(g.name || g.domain || "")}</div>`
        + (g.treffer || []).map((t) => {
          const stand = t.status_text ? `<span class="pebs-vb-stand${t.status && t.status !== "offen" ? " zu" : ""}">${esc(t.status_text)}</span>` : "";
          const buch = PebsVerbund.buchTreffer({ ...t, domain: g.domain || t.domain || "" });
          const link = !buch && t.link && t.link.pfad ? `<a href="#" data-pebs-vb-link="${esc(t.link.pfad)}" title="Dort öffnen">Öffnen</a>` : "";
          return `<div class="pebs-vb-treffer"><div class="pebs-vb-titel">${esc(t.titel || "")}${stand}${link}</div>${t.text ? `<div class="pebs-vb-text">${esc(t.text)}</div>` : ""}${buch}</div>`;
        }).join("") + "</div>").join("");
    }

    // Kurzzeilen gesammelt holen: alle Einträge der Karte ohne frische Antwort mit einem Aufruf
    static planen(karte, k) {
      const r = PebsVerbund.cache.get(k);
      if (r && (r.laedt || Date.now() - r.zeit < PebsVerbund.MERKEN_MS)) return;
      PebsVerbund.wartend.add(k);
      PebsVerbund.karteZuletzt = karte;
      clearTimeout(PebsVerbund.uhr);
      PebsVerbund.uhr = setTimeout(() => PebsVerbund.laden(), 80);
    }

    static async laden() {
      const karte = PebsVerbund.karteZuletzt;
      const hass = karte && karte._hass;
      const keys = [...PebsVerbund.wartend].slice(0, 120);
      PebsVerbund.wartend.clear();
      if (!hass || typeof hass.callWS !== "function" || !keys.length) return;
      const liste = keys.map((k) => ({ ref: k, ...PebsVerbund.eintraege.get(k) })).filter((e) => e.herkunft);
      keys.forEach((k) => PebsVerbund.cache.set(k, { ...(PebsVerbund.cache.get(k) || {}), laedt: true, zeit: Date.now() }));
      let antwort = null;
      try {
        const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: liste }, return_response: true });
        antwort = (w && w.response && w.response.eintraege) || {};
      } catch (x) {
        antwort = {};
      }
      keys.forEach((k) => {
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, laedt: false, zeit: Date.now(), daten: antwort[k] || { anzahl: 0 }, voll: alt.voll && antwort[k] ? alt.voll : null });
        PebsVerbund.zeichnen(k);
      });
    }

    static async vollLaden(karte, k) {
      const hass = karte && karte._hass;
      const e = PebsVerbund.eintraege.get(k);
      if (!hass || !e) return;
      try {
        const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: [{ ref: k, ...e }], voll: true }, return_response: true });
        const d = w && w.response && w.response.eintraege && w.response.eintraege[k];
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, daten: d || alt.daten, voll: d || { gruppen: [] }, vollFehler: "", zeit: Date.now() });
      } catch (x) {
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, vollFehler: `Nicht geladen: ${x.message || x}` });
      }
      PebsVerbund.zeichnen(k);
    }

    // nur die eigene Zeile neu zeichnen – in allen Karten, die sie zeigen
    static zeichnen(k) {
      for (const karte of PebsVerbund.karten) {
        const w = karte.shadowRoot;
        if (!w || typeof w.querySelectorAll !== "function") continue;
        w.querySelectorAll(`[data-pebs-vb="${k}"]`).forEach((el) => { el.innerHTML = PebsVerbund.listen.has(k) ? PebsVerbund.buchZeile(k) : PebsVerbund.zeile(k); });
      }
    }

    static binden(karte) {
      PebsVerbund.karten.add(karte);
      const w = karte.shadowRoot;
      if (!w || typeof w.addEventListener !== "function") return;
      if (!w.__pebsVbBlatt) {
        try {
          w.__pebsVbBlatt = new CSSStyleSheet();
          w.__pebsVbBlatt.replaceSync(PebsVerbund.STIL);
        } catch (x) {
          w.__pebsVbBlatt = "ohne";
        }
      }
      if (w.__pebsVbBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsVbBlatt)) {
        try {
          w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsVbBlatt];
        } catch (x) {
          /* ohne eigenen Stil */
        }
      }
      if (w.__pebsVbAn) return;
      w.__pebsVbAn = true;
      const handeln = (ev) => {
        const t = ev.target && ev.target.closest ? ev.target : null;
        if (!t) return;
        const link = t.closest("[data-pebs-vb-link]");
        const mehr = t.closest("[data-pebs-vb-mehr]");
        const auf = link || mehr ? null : t.closest("[data-pebs-vb-auf]");
        if (!link && !auf && !mehr) return;
        if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
        ev.preventDefault();
        ev.stopPropagation();
        if (link) {
          PebsVerbund.navigieren(link.dataset.pebsVbLink);
          return;
        }
        if (mehr) {
          const e = PebsVerbund.listen.get(mehr.dataset.pebsVbMehr);
          if (e) e.zeigen += 50;
          PebsVerbund.buchLaden(karte, mehr.dataset.pebsVbMehr);
          return;
        }
        const k = auf.dataset.pebsVbAuf;
        if (PebsVerbund.offen.has(k)) PebsVerbund.offen.delete(k);
        else {
          PebsVerbund.offen.add(k);
          const r = PebsVerbund.cache.get(k);
          if (PebsVerbund.listen.has(k)) PebsVerbund.buchLaden(karte, k);
          else if (!r || !r.voll) PebsVerbund.vollLaden(karte, k);
        }
        PebsVerbund.zeichnen(k);
      };
      w.addEventListener("click", handeln, true);
      w.addEventListener("keydown", handeln, true);
    }

    static navigieren(pfad) {
      if (!pfad) return;
      window.history.pushState(null, "", pfad);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    // nach einer eigenen Antwort (Erledigt, Ignorieren …): Kurzzeilen neu holen
    static vergessen() {
      PebsVerbund.cache.clear();
    }

    static esc(s) {
      return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
  }
  PebsVerbund.MERKEN_MS = 120000;
  PebsVerbund.eintraege = new Map(); // Schlüssel → { herkunft, id, schluessel, bezuege }
  PebsVerbund.cache = new Map(); // Schlüssel → { zeit, laedt, daten, voll, vollFehler }
  PebsVerbund.listen = new Map(); // Buchungen an Ort und Stelle: Schlüssel → { filter, text, zeigen, r, fehler }
  PebsVerbund.offen = new Set();
  PebsVerbund.wartend = new Set();
  PebsVerbund.karten = new Set();
  PebsVerbund.karteZuletzt = null;
  PebsVerbund.uhr = null;
  PebsVerbund.STIL = `.pebs-vb { margin:6px 0 0; font-size:.85rem; line-height:1.35; }
    .pebs-vb:empty { display:none; }
    .pebs-vb .pebs-vb-kopf { min-height:34px; box-sizing:border-box; }
    .pebs-vb .pebs-vb-buchung { padding:5px 0; border-bottom:1px solid var(--divider-color, #ddd); overflow-wrap:anywhere; color:var(--primary-text-color, #212121); }
    .pebs-vb .pebs-vb-btitel { display:flex; justify-content:space-between; gap:10px; }
    .pebs-vb .pebs-vb-btitel .minus, .pebs-vb .minus { color:var(--error-color, #db4437); } .pebs-vb .plus { color:var(--success-color, #43a047); }
    .pebs-vb .pebs-vb-zweck { color:var(--info-color, #039be5); font-weight:500; }
    .pebs-vb .pebs-vb-mehr { font:inherit; font-size:.8rem; border:1px solid var(--divider-color, #ddd); border-radius:14px; padding:4px 10px; cursor:pointer;
      background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-vb .pebs-vb-kopf { display:flex; align-items:center; gap:6px; padding:5px 8px; border-radius:8px; cursor:pointer;
      border:1px dashed var(--divider-color, #ddd); color:var(--secondary-text-color, #727272); -webkit-user-select:none; user-select:none; }
    .pebs-vb .pebs-vb-kopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .06); }
    .pebs-vb .pebs-vb-kopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-vb .pebs-vb-kopf b { color:var(--primary-text-color, #212121); font-weight:600; }
    .pebs-vb .pebs-vb-kopf > span { flex:1; min-width:0; overflow-wrap:anywhere; }
    .pebs-vb ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:1px 0 0; }
    .pebs-vb .pebs-vb-kopf > ha-icon:first-child { color:var(--primary-color, #03a9f4); }
    .pebs-vb .pebs-vb-erledigt { display:flex; align-items:center; gap:6px; margin:4px 2px 0; color:var(--success-color, #43a047); font-size:.82rem; }
    .pebs-vb .pebs-vb-inhalt { margin:4px 0 0 10px; padding-left:10px; border-left:2px solid var(--divider-color, #ddd); display:flex; flex-direction:column; gap:8px; }
    .pebs-vb .pebs-vb-gname { display:flex; align-items:center; gap:5px; font-weight:600; font-size:.8rem; color:var(--secondary-text-color, #727272);
      text-transform:none; margin-bottom:2px; }
    .pebs-vb .pebs-vb-treffer { padding:3px 0; }
    .pebs-vb .pebs-vb-titel { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; color:var(--primary-text-color, #212121); overflow-wrap:anywhere; }
    .pebs-vb .pebs-vb-titel a { color:var(--primary-color, #03a9f4); text-decoration:none; font-size:.8rem; cursor:pointer; }
    .pebs-vb .pebs-vb-text { font-size:.8rem; color:var(--secondary-text-color, #727272); white-space:pre-line; overflow-wrap:anywhere; }
    .pebs-vb .pebs-vb-stand { font-size:.72rem; padding:0 6px; border-radius:8px; border:1px solid var(--warning-color, #ffa600); color:var(--warning-color, #ffa600); }
    .pebs-vb .pebs-vb-stand.zu { border-color:var(--success-color, #43a047); color:var(--success-color, #43a047); }
    .pebs-vb .pebs-vb-klein { font-size:.8rem; color:var(--secondary-text-color, #727272); }
    @media print { .pebs-vb { display:none !important; } }`;
  // ------------------------------------------------------------------ Ende „Verbund“

  class HausanalyseKarte extends HTMLElement {
    // Rückmeldung beim Speichern (Knopf blinkt, dann ✓ oder ✗)
    get _sp() {
      if (!this.__sp) this.__sp = new PebsSpeichern(this.shadowRoot);
      return this.__sp;
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      PebsPosition.anbinden(this.shadowRoot);
      this._mk = new PebsMarkieren(this.shadowRoot);
      PebsLeeren.anbinden(this.shadowRoot); // ✕ zum Leeren in allen Eingabe- und Suchfeldern
      PebsZoom.anbinden(this.shadowRoot, { wahl: ".pebs-zb", min: 1 }); // Foto mit zwei Fingern größer ziehen
      PebsKlappen.anbinden(this.shadowRoot); // Doppelpfeil und Zeile „Zuklappen“ an allem Aufklappbaren
      PebsAktualisieren.anbinden(this.shadowRoot); // animierte Aktualisieren-Knöpfe
      this._offen = new Map();
      this._schluessel = "";
      this._laedt = false;
      this._verlauf = null;
      this._verlaufLaedt = false;
      this._verlaufFehler = "";
      this._nurBeendet = false;
      this._entwuerfe = new Map();
      this._spaeter = false;
      this._geraetMeldung = null;
      this._mt = null; // Mess-Solltemperatur nach − / +, bis Home Assistant den neuen Wert meldet
      this._mtUhr = null;
      this._mtFrist = null;
      // Rückfragen an Claude: Antwort des Dienstes rueckfragen, geladener Stand, Entwürfe je Bezug, neue Antworten
      this._rf = null;
      this._rfStand = undefined;
      this._rfLaedt = false;
      this._rfNochmal = false;
      this._rfFehler = "";
      this._rfEntwurf = {};
      this._rfMeldung = null;
      this._rfAntwortAuf = new Set(); // „Ort|Rückfrage“, unter denen das Feld „Antworten“ offen ist
      this._neuGezeigt = new Set(); // beim Ansehen neu – bleiben grün umrandet, bis die Seite neu geladen wird
      this._gelesenGesendet = new Set();
      this._rfZ = { ort: {}, key: {} }; // orange Zahlen (Fragen an Claude), je Darstellung neu
    }

    /** Wird gerade in ein Eingabefeld getippt? Dann nicht neu zeichnen (sonst ginge der Text verloren). */
    _tippt() {
      const aktiv = this.shadowRoot && this.shadowRoot.activeElement;
      return !!aktiv && (aktiv.tagName === "TEXTAREA" || (aktiv.tagName === "INPUT" && aktiv.type !== "file"));
    }

    static getStubConfig() {
      return { titel: "Hausanalyse" };
    }

    static getConfigElement() {
      return document.createElement(`${TYP}-editor`);
    }

    setConfig(config) {
      this._cfg = { messung: true, verlauf: true, rueckfragen: true, ...(config || {}) };
      this._schluessel = "";
      if (this._hass) this._zeichnen();
    }

    getCardSize() {
      return this._cfg && this._cfg.nur_messtemperatur ? 2 : 8;
    }

    getGridOptions() {
      return this._cfg && this._cfg.nur_messtemperatur ? { columns: 6, rows: "auto", min_columns: 4 } : {};
    }

    set hass(hass) {
      this._hass = hass;
      const nurMt = !!(this._cfg && this._cfg.nur_messtemperatur);
      const teile = nurMt ? [MESSTEMP] : [STATUS, MESSUNG];
      if (!nurMt) {
        const s = hass.states[STATUS];
        for (const b of (s && s.attributes.bereiche) || []) teile.push(b.entity_id);
        const m = hass.states[MESSUNG];
        for (const p of (m && m.attributes.messpunkte) || []) if (p.fuehler) teile.push(p.fuehler);
      }
      const schluessel = teile.map((e) => (hass.states[e] ? hass.states[e].last_updated : "-")).join("|");
      if (schluessel !== this._schluessel) {
        this._schluessel = schluessel;
        this._rfPruefen();
        if (this._tippt()) {
          this._spaeter = true;
          return;
        }
        this._zeichnen();
        // offener Verlauf: nach neuen Analysen nachladen (höchstens alle 10 Minuten)
        if (this._verlauf && this._istOffen("verlauf", false) && Date.now() - this._verlauf.geladen > 10 * 60 * 1000) {
          this._verlaufLaden(this._verlauf.tage);
        }
      }
    }

    _zustand(eid) {
      return this._hass && this._hass.states[eid];
    }

    _istOffen(k, standard) {
      return this._offen.has(k) ? this._offen.get(k) : standard;
    }

    async _verlaufLaden(tage) {
      if (this._verlaufLaedt || !this._hass) return;
      this._verlaufLaedt = true;
      this._verlaufFehler = "";
      this._zeichnen();
      try {
        const antwort = await this._hass.callWS({
          type: "call_service", domain: DOMAIN, service: "verlauf", service_data: { tage }, return_response: true,
        });
        const r = (antwort && antwort.response) || {};
        this._verlauf = { tage, eintraege: r.eintraege || [], gespeichert: r.gespeichert || 0, aeltester: r.aeltester, geladen: Date.now() };
      } catch (err) {
        this._verlaufFehler = err && err.message ? err.message : String(err);
      }
      this._verlaufLaedt = false;
      this._zeichnen();
    }

    // still: kein Fenster bei einem Fehler – der Fehler steht dann in this._letzterFehler (z. B. unter dem Knopf)
    async _dienst(name, daten, still = false) {
      try {
        await this._hass.callService(DOMAIN, name, daten || {});
        return true;
      } catch (err) {
        this._letzterFehler = `Fehler: ${err && err.message ? err.message : err}`;
        // eslint-disable-next-line no-alert
        if (!still) alert(this._letzterFehler);
        return false;
      }
    }

    _zeichnen() {
      if (this._mk.halten(() => this._zeichnen())) return;
      if (!this._hass || !this._cfg) return;
      if (this._cfg.nur_messtemperatur) {
        this.shadowRoot.innerHTML = `<style>${STIL}</style>${this._messtempHtml()}`;
        this._verbinden();
        return;
      }
      const status = this._zustand(STATUS);
      const cfg = this._cfg;
      let html = `<style>${STIL}</style><ha-card>`;
      if (!status) {
        html += `<div class="leer">peBs Hausanalyse Live ist noch nicht eingerichtet oder lädt gerade.</div></ha-card>`;
        this.shadowRoot.innerHTML = html;
        return;
      }
      const a = status.attributes || {};
      const st = status.state;
      const zeigeMessung = cfg.nur_messung || (cfg.messung !== false && !(Array.isArray(cfg.bereiche) && cfg.bereiche.length && !cfg.bereiche.includes("messung")));
      // orange Zahlen (Fragen an Claude): je Rückfrage genau ein Ort – angezeigter Bereich, Messung oder der Kasten oben
      const sichtbarZ = new Set(cfg.nur_messung ? [] : ordnen(a.bereiche, cfg.bereiche, cfg.nur_auffaellig).map((b) => b.key));
      this._rfZ = this._rfDa() ? this._rfZaehlen(sichtbarZ, zeigeMessung) : { ort: {}, key: {} };
      if (!cfg.nur_messung) {
        const titel = cfg.titel || "Hausanalyse";
        const symbol = st === "alarm" ? "mdi:home-alert" : st === "warnung" ? "mdi:home-alert-outline" : st === "hinweis" ? "mdi:home-edit-outline" : "mdi:home-heart";
        html += `<div class="kopf"><ha-icon class="status" icon="${symbol}" style="color:${FARBE[st] || FARBE.info}"></ha-icon>`
          + `<div class="text"><div class="titel">${esc(titel)}</div><div class="zus">${esc(a.zusammenfassung || "Noch keine Analyse – die erste läuft kurz nach dem Start.")}</div>`
          + `<div class="stand">${pebsStand(a.letzte_analyse)}${a.naechste_analyse ? ` · nächste ${esc(zeit(a.naechste_analyse))}` : ""}</div></div>`
          + `<button class="icon" data-aktion="analysieren" data-pebs-ak title="Jetzt analysieren"><ha-icon icon="mdi:refresh"></ha-icon></button></div>`;
        html += this._hMeldungHtml();
        if (cfg.rueckfragen !== false) html += this._rfBereichHtml();
        const bereiche = ordnen(a.bereiche, cfg.bereiche, cfg.nur_auffaellig);
        if (!bereiche.length && cfg.nur_auffaellig) html += `<div class="leer">Nichts Auffälliges.</div>`;
        const mitZahl = (a.bereiche || []).map((b) => ({ b, n: b.status === "inaktiv" ? 0 : zuTun(stufenZahlen(b, null)) }))
          .filter((x) => x.n && (bereiche.some((y) => y.key === x.b.key) || x.b.key === "messung"));
        if (mitZahl.length) {
          html += `<div class="g-summe"><span class="g-gesamt">${zahlChip(mitZahl.reduce((n, x) => n + x.n, 0))} zu prüfen =</span>`
            + mitZahl.map((x, i) => `${i ? '<span class="g-plus">+</span>' : ""}<button class="g-chip" style="--f:${FARBE[x.b.status] || FARBE.warnung}" data-aktion="rf_zu" data-art="bereich" data-id="${esc(x.b.key)}" title="Zum Bereich „${esc(x.b.name)}“"><ha-icon icon="${esc(x.b.symbol || "mdi:circle")}"></ha-icon><span>${esc(x.b.name)}</span>${zahlChip(x.n)}</button>`).join("") + `</div>`;
        }
        for (const b of bereiche) html += this._bereichHtml(b);
        if (cfg.verlauf !== false) html += this._verlaufHtml(a.bereiche);
      }
      if (zeigeMessung) html += this._messungHtml();
      html += `</ha-card>`;
      this.shadowRoot.innerHTML = html;
      if (!cfg.nur_messung) this._plZeichnen();
      this._verbinden();
    }

    /* Zeile mit Fragezeichen und Zahnrad über der Karte (Baustein PebsLeiste, ab 1.26.0): „So funktioniert's“ und „Wichtig
       zu wissen“ stehen nur noch hinter dem Fragezeichen. Eigene Einstellungen hat die Karte nicht (die stehen unter
       Geräte & Dienste); das Zahnrad erscheint, wenn „peBs Menü-Zahlen“ Schalter für sie hat. Die Karten „nur Messung“
       und „nur Messtemperatur“ bekommen keine Zeile – ihre Erklärung steht am Kasten selbst. */
    _plZeichnen() {
      PebsLeiste.zeichnen(this, {
        hilfe: () => [["Zu dieser Karte", this._hilfeBefunde()], ["Allgemein", this._hilfeAllgemein()]],
        neu: () => this._zeichnen(),
      });
    }

    pebsEinstellungenPlatz() { return this._cfg && (this._cfg.nur_messung || this._cfg.nur_messtemperatur) ? null : PebsLeiste.platz(this); }

    get pebsVersion() { return VERSION; } // steht rechts in der Kopfzeile des grünen und des blauen Bereichs

    /* Zugeklappte Erklärung; ob offen oder zu, bleibt beim Neuzeichnen erhalten. Leere Punkte (false, "") fallen weg. */
    /* Kleines Fragezeichen am Abschnitt (ab 1.26.0, Wunsch des Nutzers vom 31.12.2026, gleich in allen peBs-Karten mit
       Abschnitts-Erklärungen): Die Erklärung eines einzelnen Abschnitts steht nicht oben hinter dem großen Fragezeichen,
       sondern hinter einem kleinen grünen Fragezeichen rechts in der Überschrift des Abschnitts. Liefert { knopf, text }:
       knopf gehört in die Überschrift, text direkt darunter. Tippen öffnet und schließt ohne Neuzeichnen; was offen ist,
       bleibt beim Neuzeichnen offen (_hkOffen). */
    _hilfeK(key, titel, punkte, nachsatz = "") {
      const liste = (punkte || []).filter(Boolean);
      if (!liste.length && !nachsatz) return { knopf: "", text: "" };
      if (!this._hkOffen) {
        this._hkOffen = new Set();
        const hoerer = this.shadowRoot || this;
        if (typeof hoerer.addEventListener === "function") hoerer.addEventListener("click", (ev) => {
          const b = ev.target && ev.target.closest ? ev.target.closest("[data-hk]") : null;
          if (!b) return;
          ev.preventDefault();
          ev.stopPropagation();
          const k = b.dataset.hk, auf = !this._hkOffen.has(k), wurzel = this.shadowRoot || this;
          if (auf) this._hkOffen.add(k); else this._hkOffen.delete(k);
          wurzel.querySelectorAll(".hk-knopf").forEach((x) => {
            if (x.dataset.hk !== k) return;
            x.classList.toggle("an", auf);
            x.setAttribute("aria-expanded", String(auf));
            const i = x.querySelector("ha-icon");
            if (i) i.setAttribute("icon", auf ? "mdi:help-circle" : "mdi:help-circle-outline");
          });
          wurzel.querySelectorAll(".hk-text").forEach((x) => { if (x.dataset.hkText === k) x.hidden = !auf; });
          // steht das Fragezeichen in der Überschrift eines zugeklappten Kastens, klappt es ihn mit auf – sonst sähe man nichts
          const kasten = auf && b.closest("summary") ? b.closest("details") : null;
          if (kasten && !kasten.open) kasten.open = true;
        }, true);
      }
      const auf = this._hkOffen.has(String(key));
      const k = String(key).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const knopf = `<button type="button" class="hk-knopf${auf ? " an" : ""}" data-hk="${k}" aria-expanded="${auf}" aria-label="Erklärung: ${titel}" title="Erklärung: ${titel}"><ha-icon icon="${auf ? "mdi:help-circle" : "mdi:help-circle-outline"}"></ha-icon></button>`;
      const text = `<div class="hk-text" data-hk-text="${k}"${auf ? "" : " hidden"}><div class="hk-inhalt"><ul>${liste.map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div><button type="button" class="hk-zu" data-hk="${k}"><ha-icon icon="mdi:chevron-up"></ha-icon>Zuklappen</button></div>`;
      return { knopf, text };
    }

    _hilfe(key, titel, punkte, nachsatz = "") {
      if (!this._hilfeOffen) {
        this._hilfeOffen = new Set();
        const wurzel = this.shadowRoot || this;
        // Der Klick merkt den neuen Zustand sofort (falls gleich neu gezeichnet wird), „toggle“ gleicht danach ab.
        if (typeof wurzel.addEventListener === "function") wurzel.addEventListener("click", (ev) => {
          const d = ev.target.closest ? ev.target.closest("summary")?.parentElement : null;
          if (d?.dataset?.hilfe) { if (d.open) this._hilfeOffen.delete(d.dataset.hilfe); else this._hilfeOffen.add(d.dataset.hilfe); }
        }, true);
        if (typeof wurzel.addEventListener === "function") wurzel.addEventListener("toggle", (ev) => {
          const d = ev.target;
          if (d?.dataset?.hilfe) { if (d.open) this._hilfeOffen.add(d.dataset.hilfe); else this._hilfeOffen.delete(d.dataset.hilfe); }
        }, true);
      }
      return `<details class="pebs-hilfe" data-hilfe="${key}"${this._hilfeOffen.has(key) ? " open" : ""}><summary><ha-icon icon="mdi:help-circle-outline"></ha-icon><span>${titel}</span></summary><div class="pebs-hilfe-text"><ul>${punkte.filter(Boolean).map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div></details>`;
    }

    _hilfeAllgemein() {
      return this._hilfe("allgemein", "Wichtig zu wissen", [
        "<b>Mit zwei Fingern zoomen (neu in 1.36):</b> Das Foto eines Typenschilds lässt sich mit zwei Fingern größer und kleiner ziehen; die Stelle zwischen den Fingern bleibt stehen, mit einem Finger schiebst du den Ausschnitt. Am Rechner: Strg + Mausrad. Gezoomt wird nur die Datei in ihrem Rahmen, nicht die ganze Seite.",
        "<b>Groß ansehen und drucken (neu in 1.37):</b> Das Foto eines Typenschilds öffnet beim Antippen groß (bisher in einem neuen Fenster), darunter steht „Drucken“. Dort gibt es Plus und Minus, zwei Finger zum Zoomen und „Drucken“: Das schickt es direkt an den Drucker zu Hause (Schwarzweiß voreingestellt; Farbe, Seiten und Exemplare wählst du vorher), gespeichert wird nichts. Das Kreuz oder die Zurück-Taste schließt die Ansicht, du bist wieder an derselben Stelle. Braucht den peBs Assistenten (ab 1.122).",
        "<b>Auch „Verbesserung“ im Persönlichen Assistenten (neu in 1.32):</b> Befunde der Stufe <b>Verbesserung</b> beantwortest du jetzt ebenfalls im peBs Assistenten unter „Zu tun“ › „Zu entscheiden“ – wie schon Warnungen und Störungen. Sie haben hier statt Kreis, „Stand“ und Notiz den Knopf „Im Berater entscheiden“, der direkt zum Eintrag springt; dort steht vor dem Titel, was es ist („Verbesserung: …“). <b>Info</b> bleibt hier in der Karte: Das sind reine Mitteilungen, bei denen es nichts zu entscheiden gibt. Die Zahl links bei „Haus“ zählt weiter nur Warnungen und Störungen.",
        "<b>Stufe vor jeder Zeile (neu in 1.29):</b> Vor jedem Befund steht jetzt, was er ist: <b>Info</b> (reine Mitteilung), <b>Verbesserung</b> (du kannst etwas tun oder bewusst lassen), <b>Warnung</b> (bitte prüfen) oder <b>Störung</b>. Bisher stand das nur bei Warnungen und Störungen, und zwar hinter dem Titel. Bei beantworteten Befunden bleibt die ursprüngliche Stufe stehen. Im peBs Assistenten steht dieselbe Stufe vor dem Titel des Eintrags.",
        "<b>Entscheiden im Persönlichen Assistenten (neu in 1.27):</b> Alles, was als „zu prüfen“ zählt (Störungen und Warnungen – die Zahl links bei „Haus“) und seit 1.32 auch jede Verbesserung beantwortest du nicht mehr hier, sondern im peBs Assistenten unter „Zu tun“ › „Zu entscheiden“ („Hausanalyse: Störungen, Warnungen, Verbesserungen“). Der Befund bleibt hier mit allen Messwerten und Erklärungen stehen; statt Kreis, „Stand“ und Notiz hat er den Knopf <b>Im Berater entscheiden</b> – der Tipp springt direkt zu genau diesem Eintrag. Dort: Erledigt, Nichts zu tun, Anders beantworten … (zu prüfen, zu klären, wartet auf Antwort, später, nein – mache ich nicht, ignoriert, mit Grund oder Notiz). <b>Vorschläge von Claude</b> unter seinen Antworten haben statt „Übernehmen“ denselben Knopf: Gehört der Vorschlag zu einem Befund, der im Berater offen steht, ist er dort eine zusätzliche Antwort an diesem Befund („Claudes Vorschlag: …“) – jedes Thema steht nur einmal da; alle anderen stehen unter „Hausanalyse: Vorschläge von Claude“ mit „Übernehmen“ und „Nicht übernehmen“. Was du dort abhakst, verschwindet auch hier aus der Zahl. <b>Hier bleiben:</b> Gerätedaten und Typenschild, Rückfragen stellen, die geführte Messung und Befunde, die nur „Info“ sind. Ohne den Assistenten (oder mit einer Fassung vor 1.114) bleibt alles wie bisher in dieser Karte.",
        "<b>Sprung in den Berater – und genau dorthin zurück (neu mit peBs Assistent 1.126):</b> „Im Berater entscheiden“ und „Im Berater ansehen“ landen genau beim betroffenen Eintrag – auch wenn er dort schon zurückgestellt oder erledigt ist. Er ist umrandet und steht oben im Bild. „Zurück zur Hausanalyse“ und die Zurück-Geste führen wieder an dieselbe Stelle – mit allem, was dort aufgeklappt war. Ist der Eintrag im Berater inzwischen erledigt oder zurückgestellt, geht es hier beim nächsten weiter. Gemerkt wird das nur auf diesem Gerät.",
        "<b>Fragezeichen und Zahnrad (neu in 1.26):</b> „So funktioniert's“ und „Wichtig zu wissen“ stehen jetzt hinter dem <b>Fragezeichen</b> rechts über der Karte. Das <b>Zahnrad</b> daneben öffnet die Schalter „Im Menü mitzählen“; eigene Einstellungen hat diese Karte nicht – welche Zähler und Sensoren genutzt werden, steht weiter unter Einstellungen → Geräte &amp; Dienste. Beide Bereiche schließt du oben oder unten an der farbigen Zeile.",
        "<b>Kleines Fragezeichen am Kasten (neu in 1.26):</b> Die Erklärung zu „Rückfragen an Claude“ und zur Heizkörper-Messung steht direkt dort – hinter dem kleinen grünen Fragezeichen rechts in der Überschrift des Kastens. Tippen öffnet sie grün umrandet (ein zugeklappter Kasten klappt dabei mit auf), ein zweiter Tipp oder „Zuklappen“ schließt sie.",
        "<b>Auf- und Zuklappen (neu in 1.26):</b> Jede aufklappbare Zeile zeigt rechts einen Doppelpfeil und reagiert auf ganzer Breite. Ist sie offen, steht an ihrem Ende die Zeile „Zuklappen“. Neu in 1.38: „Zurückgestellt“ und „Erledigt“ haben rechts den Doppelpfeil mit dem Wort „aufklappen“, reagieren auf ganzer Breite und schließen unten mit „Zuklappen“.",
        "<b>Fragen an Claude als orange Zahl (neu in 1.25):</b> Jede Rückfrage, die du hier abschickst, zählt mit einer orangen Zahl mit Sprechblase – vom Absenden, bis du die Antwort gesehen hast. Sie steht am Befund, am Bereich und im Kasten „Rückfragen an Claude“ (allgemeine Fragen), links im Menü unter „Fragen an Claude“. Mehr unter „Rückfragen an Claude“ → „So funktioniert's“.",
        "<b>Nach einem Neustart (neu in 1.24.2):</b> Neu geholt wird erst, wenn Home Assistant fertig gestartet ist – ein paar Minuten danach ist alles aktuell. So hält das Einlesen den Start nicht auf.",
        "<b>Abhaken wie „Zu tun“ (neu in 1.24):</b> Vor jedem Befund steht ein Kreis – antippen hakt ihn als erledigt ab, noch einmal antippen öffnet ihn wieder. Im aufgeklappten Befund wählst du unter „Stand“ dieselben Antworten wie unter „Zu tun“ im peBs Assistenten: offen, zu prüfen, zu klären, wartet auf Antwort, später … (bis zu einem Tag), erledigt, nichts zu tun, nein – mache ich nicht, ignoriert. Nach jeder Änderung steht oben „Rückgängig“. Abgeschlossene und zurückgestellte Befunde zählen nicht mehr mit und stehen zugeklappt am Ende ihres Bereichs unter „Erledigt“ bzw. „Zurückgestellt“; ein zurückgestellter kommt am gewählten Tag mit „wieder da“ zurück. „Erledigt“ heißt: du hast etwas geändert – besteht der Befund nach 12 Stunden noch, steht er wieder offen mit „besteht weiterhin“. Frühere Antworten gelten weiter: „So gewollt“ ist jetzt „nichts zu tun“, „Geändert“ ist „erledigt“, „7 Tage ausblenden“ ist „später“.",
        "<b>Aufgaben und Fragen schließen sich mit (peBs-Verbund, neu in 1.19):</b> Hast du zu einem Befund „Als Aufgabe“ oder „Claude fragen“ genutzt, hakt peBs Familienaufgaben die Aufgabe ab und die Claude-Frage wird abgelegt, sobald du den Befund abhakst („erledigt“ oder „nichts zu tun“; „nein – mache ich nicht“ und „ignoriert“ legen sie als ignoriert ab) – „offen“ öffnet die Aufgabe wieder. Unter jedem Befund steht zugeklappt „Dazu in anderen Integrationen“ mit Aufgabe und Frage samt Stand.",
        "Jede Stunde analysiert die Integration das ganze Haus: Wärmepumpe, Heizkörper und Räume, Strom, PV und Akku, Wallbox und E-Auto, Haushaltsgeräte, Licht, Fenster und Messwerte. ⟳ startet sofort eine Analyse.",
        "<b>COP-Verlauf der Wärmepumpe (neu in 1.22):</b> Im Bereich Wärmepumpe siehst du die letzten 7 Tage in Stunden: wie viel Wärme sie je Kilowattstunde Strom macht, getrennt nach Heizen und Warmwasser, darunter Vorlauf- und Außentemperatur. So siehst du, wie der COP fällt, wenn der Vorlauf steigt oder es draußen kälter wird. Diagramm antippen zeigt die Werte einer Stunde, „Als Tabelle je Tag“ die Tagesmittel. Die Werte schätzt die Steuerung der Wärmepumpe selbst, sie sind keine Messung.",
        "<b>Wärmepumpe genauer gemessen (seit 1.8):</b> Mit Volumenstrom und Inverter-Leistung der Steuerung (Einstellungen → Wärmepumpe) rechnet die Hausanalyse die Wärme selbst aus: Durchfluss × Spreizung zwischen Vor- und Rücklauf, verringert um das Frostschutzmittel im Heizkreis (Wärmeträger und Glykol-Anteil, z. B. Propylenglykol 30 %). „Abgleich mit dem Netzzähler“ prüft, wenn keine Sonne scheint, kein Auto lädt und der Akku ruht, ob Zähler und Steuerung den Strom richtig messen (×1,00 = stimmt) – gerechnet wird mit der Messung, die der Netzzähler bestätigt. Ergäbe sich mehr Wärme je Kilowattstunde, als physikalisch möglich ist, meldet die Info „Wärmemengen der Steuerung sind zu hoch“; die Hinweise zu Warmwasser und Heizwärme je m² rechnen dann mit dem höchstens möglichen Wert. Dazu kommen „COP jetzt (geschätzt)“ (Wärmeleistung gerade ÷ Leistung laut Steuerung) und „Je Kelvin weniger Vorlauf“: wie viel Prozent Effizienz ein Kelvin weniger Vorlauf bei euch bringt, aus euren eigenen Heizstunden – darunter eine Tabelle je 5-K-Stufe (100 % = häufigste Stufe, auf gleiche Außentemperatur umgerechnet). Absolute Arbeitszahlen zeigt die Tabelle bewusst nicht: Die Temperaturfühler sind dieselben wie die der Steuerung, eine echte Arbeitszahl misst nur ein Wärmemengenzähler. Anders als der COP-Verlauf rechnet das die Hausanalyse selbst, mit Glykol.",
        "<b>Grundlast aus peBs Grundlast (seit 1.7):</b> Ist unter Einstellungen → Strom, PV und Akku „Grundlast aus peBs Grundlast“ eingetragen, nimmt die Hausanalyse für „Grundlast nachts“ deren Wert statt der eigenen Nachtrechnung. peBs Grundlast zählt nur ruhige Nachtstunden (Wärmepumpe, Wallbox und große Geräte aus), nimmt den Median der letzten Nächte und prüft jede Messquelle gegen den offiziellen Stromzähler. Mit Wert stehen bei „Grundlast ist gestiegen“ bzw. „Grundlast eher hoch“ auch die einzeln gemessenen Dauerverbraucher und der unbekannte Rest. Misst keine Quelle plausibel, steht dort „unsicher“ und es kommt der Hinweis „Grundlast: Messung unsicher“ mit dem Grund – meist fehlt am Zähler die PIN („PIN oFF“, „InF on“) oder ein Stromwandler ist falsch angeschlossen. Der Wert erscheint dann von selbst, sobald eine geprüfte Quelle misst. Wie genau gemessen wird, erklärt die Grundlast-Gruppe im Dashboard (zugeklappt: „So funktioniert die Grundlast-Messung“).",
        "Verglichen wird mit deinen eigenen Vortagen – wetterbereinigt – und mit ähnlichen Haushalten. Woher ein Vergleichswert kommt (z. B. Stromspiegel, Heizspiegel, Feldtest Wärmepumpen), steht beim Befund.",
        "Kosten rechnet die Analyse mit deinem Strompreis; wo Sonnenstrom im Spiel ist, mit der entgangenen Einspeisevergütung.",
        "Was an Zählern und Sensoren fehlt, wird ausgelassen. Welche genutzt werden, legst du unter Einstellungen → Geräte &amp; Dienste → peBs Hausanalyse Live → Konfigurieren fest.",
        "Bereiche mit Warnung oder Störung sind beim Öffnen aufgeklappt, die übrigen zu.",
        "<b>Rückfragen an Claude</b> – allgemein, zu jedem Bereich, jedem Befund und zur Heizkörper-Messung – beantwortet die Claude-Aufgabe des peBs Assistenten. Claude liest dafür die Analyse und die Messwerte (nur lesen) und ändert nichts selbst; Einzelheiten stehen bei „Rückfragen an Claude“. Unter der neuesten Antwort steht <b>Antworten</b> (neu in 1.18): Das Feld öffnet sich direkt darunter.",
        "<b>Weitergeben:</b> Unter jedem Befund (auch im Verlauf), unter dem Ergebnis der Heizkörper-Messung und unter jeder Antwort von Claude stehen <b>Kopieren</b>, <b>Teilen</b> (an eine App, z. B. WhatsApp oder E-Mail – in der Android-App von Home Assistant erscheint „Teilen mit …“, dort „Nur einmal“ wählen) und <b>Als Aufgabe</b> (Formular „Neue Aufgabe“ von peBs Familienaufgaben, vorausgefüllt über dieser Seite, Tag #Haus).",
        "<b>Speichern</b> (z. B. Gerätedaten): Der Knopf blinkt „Wird gespeichert …“ und zeigt danach „✓ Gespeichert“ – klappt es nicht, steht dort rot „✗ Nicht gespeichert“ mit dem Grund darunter.",
        "<b>Markieren und kopieren:</b> Texte und Zahlen lange antippen (Handy, Tablet) oder mit der Maus ziehen bzw. doppelt klicken – dann wie gewohnt kopieren. Solange etwas markiert ist, aktualisiert sich die Karte nicht, damit die Markierung bleibt; danach holt sie es nach.",
        "<b>Volle Breite:</b> Die Karte nutzt immer die ganze Breite des Fensters – am Handy, am Tablet und am Rechner.",
        "<b>✕ zum Leeren:</b> Steht in einem Such- oder Eingabefeld etwas, zeigt es rechts ein ✕ – in Suchfeldern immer, in den anderen Feldern, während du darin schreibst (am Rechner auch beim Darüberfahren). Ein Tipp darauf leert das Feld; ein Suchfeld leert sich, ohne dass die Tastatur aufgeht. Strg+Z holt den Text gleich danach zurück. Datum und Uhrzeit haben kein ✕.",
        "<b>Zuletzt aktualisiert (neu in 1.21):</b> Beim ⟳ steht immer mit Datum und Uhrzeit, wann die Daten zuletzt geholt wurden. Drückst du darauf, dreht es sich, bis es fertig ist – danach steht dort die neue Zeit.",
        "<b>Aktualisieren:</b> Drückst du das ⟳ oben („Jetzt analysieren“), dreht es sich mit pulsierendem Ring, bis die Analyse fertig ist – danach kurz ein grünes ✓, bei einem Problem ein rotes ⚠ (Grund im Hinweis). Genauso das ⟳ im Verlauf, bis die Befunde neu geladen sind.",
        "<b>Ansicht bleibt stehen (neu in 1.17):</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Verschwindet es (etwa weil es erledigt ist), rückt das Nächste an seinen Platz. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist – nie mehr von selbst ganz nach oben. Sobald du selbst rollst, hält die Karte nichts mehr fest.",
      ]);
    }

    _hilfeBefunde() {
      return this._hilfe("befunde", "So funktioniert's", [
        "<b>Auch „Verbesserung“ im Persönlichen Assistenten (neu in 1.32):</b> Befunde der Stufe <b>Verbesserung</b> beantwortest du jetzt ebenfalls im peBs Assistenten unter „Zu tun“ › „Zu entscheiden“ – wie schon Warnungen und Störungen. Sie haben hier statt Kreis, „Stand“ und Notiz den Knopf „Im Berater entscheiden“, der direkt zum Eintrag springt; dort steht vor dem Titel, was es ist („Verbesserung: …“). <b>Info</b> bleibt hier in der Karte: Das sind reine Mitteilungen, bei denen es nichts zu entscheiden gibt. Die Zahl links bei „Haus“ zählt weiter nur Warnungen und Störungen.",
        "<b>„Stand“ als Feld mit Liste (neu in 1.31):</b> „Stand“ ist kein schwarzes Auswahlfeld des Geräts mehr, sondern sieht aus wie „Gerätekategorie“ in der Geräteverwaltung: ein helles Feld mit dem jetzigen Stand und einem Pfeil. Antippen klappt darunter die Liste auf – <b>noch zu tun</b>, <b>abschließen</b> und deine <b>eigenen Antworten</b>, der jetzige Stand ist blau hinterlegt. Eine Zeile antippen speichert sofort (oben erscheint die Meldung mit „Rückgängig“); noch einmal aufs Feld tippen klappt die Liste ohne Änderung zu. Im Feld <b>Suchen oder neu …</b> darüber kannst du die Liste eingrenzen oder eine eigene Antwort eintippen: Passt sie zu keiner Zeile, steht unten „… als eigene Antwort anlegen“. Die Tastatur geht erst auf, wenn du ins Suchfeld tippst.",
        "<b>Jede Notiz wird gemerkt (neu in 1.30):</b> Nicht nur bei „stimmt nicht“: Was du im Feld unter „Stand“ als Grund oder Notiz schreibst, hält die Hausanalyse bei jedem Stand dauerhaft fest (die letzten 300 Antworten, mit Befund, Stand und Datum). Kommt derselbe Befund später wieder, steht blau hinterlegt dabei „Früher dazu geantwortet: 20.12. nichts zu tun – ‚…‘“. Claude bekommt die gemerkten Antworten bei jeder Rückfrage mit und soll nichts noch einmal empfehlen, was du schon abgelehnt oder erklärt hast. Ehrlich dazu: Die Hausanalyse selbst liest den Text nicht wie ein Mensch – sie zeigt ihn wieder an und gibt ihn an Claude weiter; von selbst zurückgestuft wird ein Befund nur nach zweimal „stimmt nicht“. Änderst du die Notiz oder den Stand, gilt die neue Antwort.",
        "<b>„i“ für nur zur Kenntnis (neu in 1.30):</b> Befunde, die weder gut noch schlecht sind, haben am Symbol jetzt ein kleines blaues, schräges „i“ statt gar keinem Punkt – so trägt jede Zeile eine Kennzeichnung: grün, rot oder „i“.",
        "<b>Stufe vor jeder Zeile (neu in 1.29):</b> Vor jedem Befund steht jetzt, was er ist: <b>Info</b> (reine Mitteilung), <b>Verbesserung</b> (du kannst etwas tun oder bewusst lassen), <b>Warnung</b> (bitte prüfen) oder <b>Störung</b>. Bisher stand das nur bei Warnungen und Störungen, und zwar hinter dem Titel. Bei beantworteten Befunden bleibt die ursprüngliche Stufe stehen. Im peBs Assistenten steht dieselbe Stufe vor dem Titel des Eintrags.",
        "<b>„Stimmt nicht“ – die Hausanalyse lernt dazu (neu in 1.28):</b> War eine Meldung falsch (das Fenster war gar nicht offen, der Wert war ein Messfehler), wähle unter „Stand“ <b>stimmt nicht – die Meldung war falsch</b> und schreib ins Feld darunter, was wirklich war. Der Befund ist damit abgeschlossen, solange er besteht. Die Hausanalyse merkt sich den Fall dauerhaft (die letzten 300): Kommt dieselbe Meldung wieder, steht blau hinterlegt dabei „Vorsicht: schon einmal als falsch gemeldet – damals: …“; nach zwei Meldungen wird eine Verbesserung nur noch als neutrale Info gezeigt (Warnungen und Störungen bleiben, was sie sind). Claude bekommt die gemerkten Fälle bei jeder Rückfrage mit. Nimmst du „stimmt nicht“ zurück (Rückgängig, anderer Stand), ist der Fall wieder vergessen. Im Persönlichen Assistenten gibt es denselben Stand unter „Anders beantworten …“.",
        "<b>Bedeutung gilt überall (neu in 1.33):</b> Sagst du im Persönlichen Assistenten einmal, was eine eigene Antwort bedeutet, gilt das in allen peBs-Karten mit „Stand“ oder „Zustand“ – auch umgekehrt. Dieselbe Frage kommt so nur einmal. Die anderen Karten lernen jetzt genauso aus deinen Antworten.",
        "<b>Eigene Antworten (neu in 1.28):</b> Unter „Stand“ tippst du oben ins Feld <b>Suchen oder neu …</b> deine Antwort in deinen Worten (höchstens 60 Zeichen) und tippst darunter auf <b>„…“ als eigene Antwort anlegen</b>. Die Hausanalyse liest heraus, was gemeint ist – „war gar nicht so“ = stimmt nicht, „Handwerker bestellt“ = wartet auf Antwort, „passt so“ = nichts zu tun, „getauscht“ = erledigt – und zeigt dir das sofort an („… verstanden als …“). Jede eigene Antwort steht danach in allen Auswahlen mit ihrer Bedeutung dahinter (die letzten 40). <b>Versteht sie eine Antwort nicht</b>, steht der Befund auf „zu klären“, und im Persönlichen Assistenten fragt „Zu tun“ › „Zu entscheiden“ › „Hausanalyse: neue Antworten“ einmal, was sie bedeutet – das gilt dann für alle Befunde mit dieser Antwort und ändert sich dort auch wieder.",
        "<b>Aufgeklappter Befund klar gegliedert (neu in 1.28):</b> Ein offener Befund hat einen Rahmen, damit du siehst, wo der nächste beginnt. Innen trennen Linien drei Teile: oben die <b>Information</b> (Text, Kosten, Warum, Tipp, dazu Kopieren, Teilen, Als Aufgabe), dann <b>Deine Entscheidung</b> (Stand und das Notizfeld gehören zusammen: Die Notiz ist der Grund zu deinem Stand – sie steht am Befund und im Verlauf, Claude bekommt sie bei jeder Rückfrage mit, und bei „stimmt nicht“ merkt sich die Hausanalyse sie als das, was wirklich war), zuletzt <b>Frage an Claude</b>.",
        "<b>Raumtemperatur prüft die Fensterkontakte (neu in 1.34):</b> Meldet ein Kontakt „offen“, schaut die Hausanalyse auf den Temperaturfühler im selben Raum. Wurde es erst mindestens 1 °C kälter und danach wieder 1 °C wärmer, heißt der Befund <b>„… vermutlich ist es wieder zu“</b> – mit der ungefähren Uhrzeit des Schließens, und Lüftungskosten zählen nur bis dahin (auch in „gestern offen“). Wurde es kälter und bleibt so, steht dabei, dass es wohl wirklich offen ist. Ändert sich kaum etwas, ist es gekippt oder zu – das lässt sich nicht entscheiden. Geprüft wird nur, wenn es draußen mindestens 6 °C kälter ist; die Temperaturen reichen 8 Tage zurück. Der Kontakt selbst wird dabei nie umgestellt. Welcher Fühler zu welchem Fenster gehört, steht zugeklappt im Bereich „Fenster & Lüften“; ändern unter Geräte & Dienste › peBs Hausanalyse Live › Konfigurieren › „Fenster und Temperaturfühler“.",
        "<b>Fensterkontakte genauer gelesen (neu in 1.28):</b> „Seit wann“ ein Fenster offen oder ein Kontakt nicht erreichbar ist, kommt jetzt aus dem Verlauf der letzten 36 Tage – vorher stand dort nach jedem Neustart von Home Assistant die Uhrzeit des Neustarts („mindestens“ heißt: schon länger, als der Verlauf reicht). Wechselte ein Kontakt beim letzten Schalten binnen Sekunden mehrmals zwischen offen und zu und blieb auf „offen“ stehen, heißt der Befund <b>„… meldet ‚offen‘ – vermutlich ist es zu“</b> und rechnet keine Lüftungskosten: So sieht ein geschlossenes Fenster aus, dessen Magnet an der Schaltgrenze sitzt.",
        "<b>Gute und schlechte Nachrichten (neu in 1.28):</b> Am Symbol jedes Befunds sitzt unten rechts ein kleiner Punkt. <b>Grün</b> = gute Nachricht (z. B. „Arbeitszahl über Durchschnitt“, „Heizkosten-Vergleich: niedrig“, weniger Strom als üblich) – der Betrag rechts steht dann ebenfalls grün. <b>Rot</b> = kostet Geld, stört oder verfälscht die Auswertung: alle Verbesserungen, Warnungen und Störungen, dazu Infos wie „Zählerstände springen“ oder „Leistung wird negativ gemessen“ – der Betrag steht rot. <b>Kleines blaues „i“</b> (seit 1.30, vorher ohne Punkt) = nur zur Kenntnis, weder gut noch schlecht. Die Farbe des Symbols selbst zeigt weiter die Stufe (blau Info, gelb Verbesserung, orange Warnung, rot Störung). Im Verlauf haben die Einträge denselben Punkt; Einträge von vor 1.28 bekommen ihn nach ihrer Stufe.",
        "<b>Datum in der Zeile (neu in 1.28):</b> Vor dem Titel steht, seit wann die Hausanalyse den Befund feststellt (z. B. „28.12.“, in einem anderen Jahr mit Jahreszahl). Aufgeklappt steht es genau: „Festgestellt seit Mo., 28.12.2026, 08:04 Uhr“ und – wenn sich die Zahlen im Text seither geändert haben – „dieser Stand seit …“. Geprüft wird jeder Befund bei jeder Analyse neu: stündlich, aktuelle Zustände (Fenster, Licht, Störungen) alle 5 Minuten; wann zuletzt, steht oben bei „Zuletzt aktualisiert“. Das Datum erscheint nach der ersten Analyse mit Version 1.28.",
        "<b>Wie lange bleibt eine Meldung gespeichert? (neu in 1.28 erklärt)</b> <b>Angezeigt</b> wird ein Befund genau so lange, wie die Analyse ihn feststellt – trifft er nicht mehr zu, verschwindet er von selbst aus der Liste. <b>Im Verlauf</b> bleibt jeder Befund mit allen Texten, Kosten und deiner Antwort noch 400 Tage nach seinem Ende stehen (höchstens 2.500 Einträge, darüber fallen die ältesten beendeten zuerst weg); ändern sich die Zahlen an einem neuen Tag, wird der alte Stand abgeschlossen und ein neuer Eintrag beginnt – so bleibt jeder Tag nachlesbar. <b>Deine Antworten:</b> „erledigt“ gilt 12 Stunden (besteht der Befund danach noch, steht er wieder offen), „später“ bis zum gewählten Tag, „nichts zu tun“, „nein – mache ich nicht“ und „ignoriert“ so lange, bis du den Befund wieder öffnest. <b>Rückfragen an Claude</b> samt Antworten: 400 Tage, höchstens 300 insgesamt und 20 erledigte je Befund bzw. Bereich. <b>Messwerte</b> speichert die Hausanalyse nicht selbst – sie liest sie aus Home Assistant: 5-Minuten-Werte der letzten 8 Tage, Stundenwerte der letzten 36 Tage, Tageswerte der letzten 400 Tage.",
        "<b>Entscheiden im Persönlichen Assistenten (neu in 1.27):</b> Alles, was als „zu prüfen“ zählt (Störungen und Warnungen – die Zahl links bei „Haus“) und seit 1.32 auch jede Verbesserung beantwortest du nicht mehr hier, sondern im peBs Assistenten unter „Zu tun“ › „Zu entscheiden“ („Hausanalyse: Störungen, Warnungen, Verbesserungen“). Der Befund bleibt hier mit allen Messwerten und Erklärungen stehen; statt Kreis, „Stand“ und Notiz hat er den Knopf <b>Im Berater entscheiden</b> – der Tipp springt direkt zu genau diesem Eintrag. Dort: Erledigt, Nichts zu tun, Anders beantworten … (zu prüfen, zu klären, wartet auf Antwort, später, nein – mache ich nicht, ignoriert, mit Grund oder Notiz). <b>Vorschläge von Claude</b> unter seinen Antworten haben statt „Übernehmen“ denselben Knopf: Gehört der Vorschlag zu einem Befund, der im Berater offen steht, ist er dort eine zusätzliche Antwort an diesem Befund („Claudes Vorschlag: …“) – jedes Thema steht nur einmal da; alle anderen stehen unter „Hausanalyse: Vorschläge von Claude“ mit „Übernehmen“ und „Nicht übernehmen“. Was du dort abhakst, verschwindet auch hier aus der Zahl. <b>Hier bleiben:</b> Gerätedaten und Typenschild, Rückfragen stellen, die geführte Messung und Befunde, die nur „Info“ sind. Ohne den Assistenten (oder mit einer Fassung vor 1.114) bleibt alles wie bisher in dieser Karte.",
        "<b>Orange Zahlen (neu in 1.20):</b> Die Zahl links bei „Haus“ sind die Störungen und Warnungen. Oben steht, auf welche Bereiche sie sich verteilt („… zu prüfen = …“) – antippen öffnet den Bereich. Dort steht dieselbe Zahl neben dem Namen, der Bereich ist farbig hinterlegt, und die einzelnen Befunde, die zählen, haben einen farbigen Rahmen. Verbesserungen und Infos zählen nicht mit.",
        "<b>Dazu in anderen Integrationen</b> (neu in 1.19): Unter jedem Befund steht zugeklappt, welche Aufgabe und welche Claude-Frage daraus entstanden ist und wie weit sie ist. Dein Stand hier („erledigt“, „nichts zu tun“) hakt die Aufgabe in peBs Familienaufgaben mit ab.",
        "Jeder Befund hat eine Stufe – Info (blaues Symbol), Verbesserung (gelb), Warnung (orange, bitte prüfen) oder Störung (rot) – und sagt, was ist, was es kostet oder sparen würde, warum es so ist und was du tun kannst.",
        "<b>Zählen</b>: Oben steht, wie viele Störungen, Warnungen und Verbesserungen es gerade gibt. Die Schildchen an den Bereichen (und an der Heizkörper-Messung) zählen dieselben Befunde je Stufe getrennt – zusammen ergeben sie die Zahlen oben. Warnungen und Störungen tragen ihr Schildchen auch am Befund selbst. Infos, abgeschlossene und zurückgestellte Befunde zählen nicht mit.",
        "<b>Abhaken (neu in 1.24)</b>: Der Kreis vor dem Befund hakt ihn als erledigt ab. Unter „Stand“ im Befund: zu prüfen, zu klären und wartet auf Antwort zählen weiter mit; später … stellt ihn bis zu einem Tag zurück; erledigt (du hast etwas geändert – besteht er nach 12 Stunden noch, steht er wieder offen mit „besteht weiterhin“), nichts zu tun (so gewollt, früher „So gewollt“), nein – mache ich nicht und ignoriert schließen ihn ab. Abgeschlossene und zurückgestellte stehen zugeklappt am Ende des Bereichs unter „Erledigt“ bzw. „Zurückgestellt“. Den Grund oder eine Notiz schreibst du ins Feld darunter – sie geht mit der nächsten Auswahl mit oder mit „Notiz speichern“. Nach jeder Änderung steht oben „Rückgängig“.",
        "Unter Haushaltsgeräte → „Gerätedaten und Typenschilder“ trägst du Hersteller, Modell und den Verbrauch laut Energielabel ein und fotografierst das Typenschild – dann vergleicht die Analyse das Gerät mit sich selbst. Das kleine Auge in einer Kachel blendet eine Messsteckdose, die kein echtes Gerät ist, für immer aus.",
        this._cfg.verlauf !== false ? "<b>Verlauf</b> zeigt alle Befunde mit Texten, Kosten und Antworten nach Tagen – auch die, die gerade nicht mehr angezeigt werden." : "",
        "<b>Rückfrage an Claude</b> unter jedem Befund und am Ende jedes Bereichs (im Verlauf auch zu nicht mehr angezeigten Befunden): Frage oder Auftrag eintippen, Zeitpunkt wählen, senden. Bis du die Antwort gesehen hast, zählt die Frage mit einer orangen Zahl am Befund und am Bereich (neu in 1.25, vorher grün „neue Antwort“).",
        "<b>Kopieren, Teilen, Als Aufgabe</b> unter jedem Befund (über „Stand“): mit Stufe und Titel, Kosten, Text, Warum, Tipp, Vergleichswert, Bereich und deiner Antwort – im Verlauf auch mit dem Zeitraum. Als Aufgabe: Titel = Befund, Notiz = alles davon. Danach steht dort „Als Aufgabe angelegt: …“ mit Link – auf jedem Gerät (die Aufgabe merkt sich in peBs Familienaufgaben ab 1.13.0, aus welchem Befund sie kommt; erledigt mit „erledigt“ dahinter, gelöscht ohne Hinweis; vorher angelegte nur auf dem Gerät, mit dem sie angelegt wurden).",
      ]);
    }

    _hilfeRueckfragen() {
      return this._hilfeK("rueckfragen", "So funktionieren die Rückfragen an Claude", [
        "Frag Claude oder gib einen Auftrag – <b>allgemein</b> hier unten, <b>zu einem Bereich</b> am Ende jedes Bereichs, <b>zu einem Befund</b> direkt beim Befund (im Verlauf auch zu nicht mehr angezeigten) und <b>zur Heizkörper-Messung</b> ganz unten in der Messung.",
        "<b>Wann</b>: sofort, in 1–12 Stunden, heute Mittag oder Abend, morgen früh oder mit dem nächsten Lauf. Beantwortet wird von der Claude-Aufgabe des peBs Assistenten – sofort nur mit dem Token dort, sonst beim nächsten geplanten Lauf.",
        "Claude bekommt den Befund mit allen Texten und seinem Verlauf, die Kennzahlen des Bereichs und die Einstellungen der Integration (welcher Sensor wofür, mit aktuellem Wert). Dazu liest es bei Bedarf die Messwerte der Hausanalyse: 5-Minuten-Werte der letzten 8 Tage, Stundenwerte der letzten 36 Tage, Tageswerte und Zustandswechsel. Richtwerte schlägt es im Web nach. Es schaltet und ändert nichts.",
        "<b>Vorschläge</b> unter einer Antwort übernimmst du mit „Übernehmen“: einen Befund abhaken („So gewollt“ wird „nichts zu tun“, „Geändert“ wird „erledigt“, oder eine Notiz) oder ein paar Tage zurückstellen (wie „später“), Gerätedaten eintragen (z. B. Verbrauch laut Energielabel) oder eine Einstellung der Integration ändern – dafür startet die Hausanalyse neu.",
        "<b>Orange Zahl (neu in 1.25):</b> Jede Rückfrage zählt mit einer orangen Zahl mit Sprechblase – vom Absenden, bis du die Antwort gesehen hast (geplant, wartet, läuft oder beantwortet und noch nicht gelesen). Sie steht am Befund, am Bereich, an „Zurückgestellt“/„Erledigt“, an der Messung und – für allgemeine Fragen und Fragen zu gerade nicht angezeigten Befunden oder Bereichen – hier oben; links im Menü zählen alle unter „Fragen an Claude“ (peBs Menü-Zahlen, ausgeschaltet grau). Gelesen ist eine Antwort, sobald sie aufgeklappt zu sehen ist; bis zum Neuladen der Seite bleibt sie grün umrandet.",
        "Jede Antwort lässt sich <b>kopieren</b>, <b>teilen</b> (an eine App, z. B. WhatsApp oder E-Mail – in der Android-App von Home Assistant dort „Nur einmal“ wählen) und <b>als Aufgabe</b> in peBs Familienaufgaben anlegen (Tag #Haus); darunter steht dann ein Link zur Aufgabe.",
        "<b>Claude hakt mit ab (neu in 1.23):</b> Fragst du Claude zu einem Befund und schreibst, dass er so gewollt ist („passt so“, „ist Absicht“) oder dass du es schon geändert hast, hakt Claude den Befund selbst ab – ab 1.24 mit „nichts zu tun“ bzw. „erledigt“ – unter der Antwort steht „Von Claude abgehakt: …“ mit „Rückgängig“; am Befund steht deine Antwort als Notiz. Einstellungen und Geräte ändert Claude nie – das bleiben Vorschläge zum Übernehmen.",
        "<b>Claude antworten (neu in 1.18):</b> Unter der neuesten Antwort von Claude – allgemein, zu einem Bereich, einem Befund oder zur Messung – steht <b>Antworten</b>. Das Feld öffnet sich genau dort, auch hier oben in der Liste, ohne irgendwo anders hinzuspringen. Deine Antwort geht als neue Rückfrage zum selben Thema, und Claude sieht dabei die Frage und seine Antwort davor.",
        "„Abbrechen“ nimmt eine offene Rückfrage zurück, „Entfernen“ löscht eine erledigte. Antworten bleiben gespeichert, je Befund bzw. Bereich die letzten 20.",
      ]);
    }

    _hilfeMessung() {
      return this._hilfeK("messung", "So funktioniert die Heizkörper-Messung", [
        "Mit Anlegefühlern an Vor- und Rücklauf misst die Integration, wie viel Wärme an jedem Heizkörper ankommt und ob ein Raum vom Flur-Heizkörper abhängt.",
        "Ablauf: Fühler koppeln und zuordnen (durch Anwärmen in der Hand), Flur-Test – Flur wie immer, dann zu, dann wieder auf, je mindestens 12 Stunden –, danach ein Rundgang über die übrigen Heizkörper. Die Anleitung hier führt Schritt für Schritt, die Knöpfe gehen jeweils weiter.",
        "Während der Messung stehen die Thermostate der gemessenen Heizkörper auf der Messtemperatur (Standard 24 °C), damit die Ventile offen sind. Am Ende wird alles zurückgestellt.",
        "Das Ergebnis zeigt je Heizkörper, wie die Vorlauftemperatur ankommt und wie groß die Spreizung ist – mit Urteil und Empfehlung. Darunter <b>Kopieren</b>, <b>Teilen</b> und <b>Als Aufgabe</b> für alle Ergebnisse zusammen (Tags #Haus, #Heizung).",
        "Ganz unten: <b>Rückfrage an Claude</b> zur Messung – Claude bekommt dafür Plan, Messpunkte und Ergebnisse und kann die Fühlerwerte lesen.",
      ]);
    }

    _bereichHtml(b) {
      const sensor = this._zustand(b.entity_id);
      const attr = (sensor && sensor.attributes) || {};
      const status = b.status || "ok";
      const befunde = attr.befunde || [];
      const offen = this._istOffen(`b|${b.key}`, (RANG[status] ?? 0) >= RANG.warnung);
      const n = status === "inaktiv" ? 0 : zuTun(stufenZahlen(b, befunde));
      let html = `<details class="bereich${n ? " mit-zahl" : ""}"${n ? ` style="--f:${FARBE[status] || FARBE.warnung}"` : ""}${offen ? " open" : ""} data-k="b|${esc(b.key)}"><summary>`
        + `<ha-icon icon="${esc(b.symbol || "mdi:circle")}" style="color:${FARBE[status] || FARBE.info}"></ha-icon>`
        + `<span class="mitte"><span class="name">${esc(b.name)}</span> ${zahlChip(n)}<span class="unter">${esc(b.zusammenfassung || "")}</span></span>`
        + this._cz(this._rfZ.ort[b.key])
        + (status !== "inaktiv" ? stufenChips(stufenZahlen(b, befunde), status) : "")
        + `<ha-icon class="pfeil" icon="mdi:chevron-double-down"></ha-icon></summary><div class="inhalt">`;
      const extra = attr.extra || {};
      if (attr.aktiv === false) {
        html += `<div class="leer">${esc(attr.zusammenfassung || "Nicht eingerichtet.")} In den Optionen der Integration einstellbar.</div>`;
        if (b.key === "geraete") html += this._ausgeblendetHtml(extra.geraete_ausgeblendet);
      } else {
        const kz = attr.kennzahlen || [];
        if (kz.length) {
          html += `<div class="kennzahlen">`;
          for (const k of kz) {
            // weitere Geräte (Messsteckdosen): lassen sich für immer ausblenden
            const geraet = b.key === "geraete" && String(k.key || "").startsWith("weitere_") ? String(k.key).slice(8) : "";
            html += `<div class="kz${geraet ? " mit-aus" : ""}">`
              + (geraet ? `<button class="kz-aus" data-aktion="geraet_ausblenden" data-geraet="${esc(geraet)}" data-name="${esc(k.name)}" `
                + `title="Gerät für immer ausblenden" aria-label="${esc(k.name)} ausblenden"><ha-icon icon="mdi:eye-off-outline"></ha-icon></button>` : "")
              + `<div class="n">${esc(k.name)}</div><div class="w">${esc(k.text)}</div>`
              + (k.vergleich ? `<div class="v">${esc(k.vergleich)}</div>` : "") + `</div>`;
          }
          html += `</div>`;
        }
        if (b.key === "heizung" && attr.extra && Array.isArray(attr.extra.raeume) && attr.extra.raeume.length) {
          html += this._raeumeHtml(attr.extra.raeume);
        }
        if (b.key === "waermepumpe" && extra.cop_vorlauf && Array.isArray(extra.cop_vorlauf.stufen) && extra.cop_vorlauf.stufen.length) {
          html += this._copVorlaufHtml(extra.cop_vorlauf);
        }
        if (b.key === "waermepumpe" && extra.cop_verlauf) html += this._copVerlaufHtml(extra.cop_verlauf);
        if (b.key === "fenster" && Array.isArray(extra.fenster_fuehler) && extra.fenster_fuehler.length) {
          html += this._fensterFuehlerHtml(extra.fenster_fuehler);
        }
        if (b.key === "geraete") {
          const daten = Array.isArray(extra.geraete_daten) ? extra.geraete_daten : [];
          const aus = Array.isArray(extra.geraete_ausgeblendet) ? extra.geraete_ausgeblendet : [];
          if (daten.length || aus.length) html += this._geraeteHtml(daten, aus);
        }
        // ab 1.24.0: abgeschlossene und zurückgestellte Befunde stehen zugeklappt darunter (zählen nicht mit)
        const offene = befunde.filter((f) => befundStand(f.antwort).offen !== false);
        if (!befunde.length) html += `<div class="leer">Keine Befunde – alles im grünen Bereich.</div>`;
        else if (!offene.length) html += `<div class="leer">Keine offenen Befunde.</div>`;
        for (const f of offene) html += this._befundHtml(f);
        html += this._hBereichHtml(b.key, "spaeter", befunde.filter((f) => befundStand(f.antwort).status === "spaeter"))
          + this._hBereichHtml(b.key, "erledigt", befunde.filter((f) => befundStand(f.antwort).zu));
      }
      html += this._auftraegeHtml({ art: "bereich", id: b.key })
        + this._frageDetails({ art: "bereich", id: b.key }, `Frage an Claude zu „${b.name || b.key}“`);
      return `${html}</div></details>`;
    }

    /** Gerätedaten je Gerät: Hersteller/Modell, Verbrauch laut Energielabel …, Foto vom Typenschild; weitere Geräte
     *  lassen sich für immer ausblenden, die ausgeblendeten stehen darunter. */
    _geraeteHtml(liste, ausgeblendet = []) {
      const eingetragen = liste.filter((g) => g.hersteller_modell || g.etikett_kwh || g.foto).length;
      let html = `<details class="hilfe geraete" data-k="geraete_daten"${this._istOffen("geraete_daten", false) ? " open" : ""}>`
        + `<summary>Gerätedaten und Typenschilder (${eingetragen} von ${liste.length} eingetragen)</summary>`;
      for (const g of liste) {
        const k = `g|${g.key}`;
        const wert = (feld) => (this._entwuerfe.has(`${k}|${feld}`) ? this._entwuerfe.get(`${k}|${feld}`)
          : g[feld] === null || g[feld] === undefined ? "" : String(g[feld]).replace(".", feld === "etikett_kwh" ? "," : "."));
        const bild = g.bild ? this._zustand(g.bild) : null;
        const bildUrl = g.foto && bild && bild.attributes && bild.attributes.entity_picture
          ? `${bild.attributes.entity_picture}${bild.attributes.entity_picture.includes("?") ? "&" : "?"}v=${encodeURIComponent(g.foto)}` : "";
        const kurzText = [g.hersteller_modell, g.etikett_kwh ? `Etikett ${zahlText(g.etikett_kwh)} ${g.einheit}` : "",
          g.foto ? "Foto ✓" : ""].filter(Boolean).join(" · ");
        const feld = (name, titel, platzhalter = "", zahl = false) =>
          `<label class="feld"><span>${esc(titel)}</span><input type="text" data-feld="${name}" data-k="${esc(k)}"`
          + `${zahl ? ' inputmode="decimal"' : ""} placeholder="${esc(platzhalter)}" value="${esc(wert(name))}"></label>`;
        html += `<details class="geraet" data-k="${esc(k)}"${this._istOffen(k, false) ? " open" : ""}><summary>`
          + `<span class="t">${esc(g.name)}</span><span class="euro">${esc(kurzText || "noch nichts eingetragen")}</span></summary>`
          + `<div class="koerper">`
          + (bildUrl ? `<div class="pebs-zb"><a href="${esc(bildUrl)}" target="_blank" rel="noopener"${pebsAnsehen({ bild: bildUrl, titel: `Typenschild ${g.name}` })}><img class="typenschild" src="${esc(bildUrl)}" `
            + `alt="Typenschild ${esc(g.name)}"></a></div>` : "")
          + feld("hersteller_modell", "Hersteller und Modell", "wie auf dem Typenschild, z. B. Bosch KGV36VL32")
          + feld("art", "Art", g.key === "kuehlschrank" ? "z. B. Kühl-Gefrier-Kombi, 2 Türen, 300 l" : "")
          + (g.einheit ? feld("etikett_kwh", `Verbrauch laut Energielabel (${g.einheit})`, g.einheit_hilfe || "", true) : "")
          + feld("klasse", "Energieeffizienzklasse", "z. B. A++ (altes Label) oder D (neues Label)")
          + feld("baujahr", "Baujahr", "z. B. 2008", true)
          + feld("notiz", "Notiz")
          + `<div class="knoepfe klein">`
          + `<button data-aktion="geraet_speichern" data-geraet="${esc(g.key)}"><ha-icon icon="mdi:content-save-outline"></ha-icon>Speichern</button>`
          + `<label class="knopf"><input type="file" accept="image/*" capture="environment" data-typenschild="${esc(g.key)}" hidden>`
          + `<ha-icon icon="mdi:camera-outline"></ha-icon>${g.foto ? "Neu fotografieren" : "Typenschild fotografieren"}</label>`
          + `<label class="knopf"><input type="file" accept="image/*" data-typenschild="${esc(g.key)}" hidden>`
          + `<ha-icon icon="mdi:image-outline"></ha-icon>Foto auswählen</label>`
          + (bildUrl && pebsAnsehenDa() ? `<button${pebsAnsehen({ bild: bildUrl, titel: `Typenschild ${g.name}`, drucken: true })}><ha-icon icon="mdi:printer-outline"></ha-icon>Drucken</button>` : "")
          + (g.ausblendbar ? `<button class="leise" data-aktion="geraet_ausblenden" data-geraet="${esc(g.key)}" data-name="${esc(g.name)}">`
            + `<ha-icon icon="mdi:eye-off-outline"></ha-icon>Ausblenden</button>` : "")
          + `</div>`
          + (this._geraetMeldung && this._geraetMeldung.key === g.key ? `<div class="meldung">${esc(this._geraetMeldung.text)}</div>` : "")
          + `</div></details>`;
      }
      html += `<p class="meldung">Das Typenschild sitzt beim Kühlschrank meist innen an der Seitenwand (oft hinter dem Gemüsefach), `
        + `bei Waschmaschine und Trockner in der Tür bzw. hinter der Klappe unten, beim Geschirrspüler am Türrand. Mit Hersteller und `
        + `Modell lässt sich der Verbrauch laut Energielabel in der EU-Datenbank EPREL nachschlagen.</p>`;
      return `${html}${this._ausgeblendetHtml(ausgeblendet)}</details>`;
    }

    /** Gerät für immer ausblenden (nach Rückfrage) oder wieder einblenden. */
    async _geraetAusblenden(key, name, einblenden = false) {
      // eslint-disable-next-line no-alert
      if (!einblenden && !confirm(ausblendenFrage(name || key))) return false;
      return this._dienst("geraet_ausblenden", einblenden ? { geraet: key, einblenden: true } : { geraet: key });
    }

    /** Für immer ausgeblendete Geräte – jedes lässt sich wieder einblenden. */
    _ausgeblendetHtml(liste) {
      if (!Array.isArray(liste) || !liste.length) return "";
      let html = `<details class="geraet" data-k="g_aus"${this._istOffen("g_aus", false) ? " open" : ""}><summary>`
        + `<span class="t">Ausgeblendete Geräte</span><span class="euro">${liste.length}</span></summary><div class="koerper">`
        + `<p class="meldung">Werden nicht ausgewertet und nicht angezeigt – auch nicht, wenn die Erkennung sie wieder vorschlägt. `
        + `Gerätedaten und Fotos bleiben gespeichert.</p>`;
      for (const g of liste) {
        const seit = datum(g.seit);
        html += `<div class="aus-zeile"><div class="t">${esc(g.name || g.key)}`
          + `<span class="wann">${esc(g.key)}${seit ? ` · seit ${esc(tagKurz(seit))}` : ""}</span></div>`
          + `<div class="knoepfe klein"><button data-aktion="geraet_einblenden" data-geraet="${esc(g.key)}">`
          + `<ha-icon icon="mdi:eye-outline"></ha-icon>Wieder einblenden</button></div></div>`;
      }
      return `${html}</div></details>`;
    }

    /** Meldung beim Gerät anzeigen; Erfolgsmeldungen verschwinden nach einer Weile wieder. */
    _meldung(key, text, dauer = 0) {
      this._geraetMeldung = { key, text };
      clearTimeout(this._meldungUhr);
      if (dauer) {
        this._meldungUhr = setTimeout(() => {
          this._geraetMeldung = null;
          if (this._tippt()) this._spaeter = true;
          else this._zeichnen();
        }, dauer);
      }
      if (this._tippt()) this._spaeter = true;
      else this._zeichnen();
    }

    async _typenschildHochladen(key, datei) {
      this._meldung(key, "Foto wird hochgeladen …");
      try {
        const bild = await verkleinern(datei);
        const antwort = await this._hass.fetchWithAuth(`/api/pebs_hausanalyse/typenschild/${encodeURIComponent(key)}`, {
          method: "POST", body: bild, headers: { "Content-Type": bild.type || "image/jpeg" },
        });
        const daten = await antwort.json().catch(() => ({}));
        if (antwort.ok) this._meldung(key, "Foto vom Typenschild gespeichert.", 15000);
        else this._meldung(key, `Hochladen fehlgeschlagen: ${daten.message || antwort.status}`);
      } catch (err) {
        this._meldung(key, `Hochladen fehlgeschlagen: ${err && err.message ? err.message : err}`);
      }
    }

    _raeumeHtml(raeume) {
      let html = `<table><tr><th>Raum</th><th>Ist</th><th>Soll</th><th>Wohlfühl 24 h</th></tr>`;
      for (const r of raeume) {
        const fmt = (x) => (x === null || x === undefined ? "–" : Number(x).toLocaleString("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
        const farbe = FARBE[r.status] || FARBE.ok;
        html += `<tr><td><span class="punkt" style="background:${farbe}"></span>${esc(r.name)}${r.fenster_offen ? " 🪟" : ""}</td>`
          + `<td>${fmt(r.ist)} °C${r.geschaetzt ? "*" : ""}</td><td>${fmt(r.soll)} °C</td>`
          + `<td>${r.komfort_24h === null || r.komfort_24h === undefined ? "–" : Math.round(r.komfort_24h * 100) + " %"}</td></tr>`;
      }
      html += `</table>`;
      if (raeume.some((r) => r.geschaetzt)) html += `<div class="quelle">* am Thermostat gemessen (ohne Raumfühler)</div>`;
      return html;
    }

    /** Effizienz der Wärmepumpe je 5-K-Stufe Vorlauf (Heizbetrieb), relativ zur häufigsten Stufe. Absolute Arbeitszahlen
     *  zeigt die Tabelle bewusst nicht: Durchfluss × Spreizung ist nur eine Schätzung, das Verhältnis der Stufen bleibt aber gültig. */
    _fensterFuehlerHtml(liste) {
      let html = `<details class="hilfe" data-k="fenster_fuehler"${this._istOffen("fenster_fuehler", false) ? " open" : ""}>`
        + `<summary>Welcher Temperaturfühler gehört zu welchem Fenster?</summary>`
        + `<table><tr><th>Fenster</th><th>Fühler</th><th>jetzt</th></tr>`;
      for (const z of liste) {
        const art = [z.raum, z.art === "heizkoerper" ? "am Heizkörper, gröber" : "", z.wahl === "hand" ? "von dir gewählt" : "",
          z.erreichbar === false ? "Kontakt nicht erreichbar" : ""].filter(Boolean).join(" · ");
        html += `<tr><td>${esc(z.fenster)}${art ? `<div class="quelle">${esc(art)}</div>` : ""}</td><td>${esc(z.fuehler || "keiner")}</td>`
          + `<td>${z.temp === null || z.temp === undefined ? "–" : `${zahlDe(z.temp, 1)} °C`}</td></tr>`;
      }
      return `${html}</table><div class="quelle">Ändern: Einstellungen › Geräte &amp; Dienste › peBs Hausanalyse Live › Konfigurieren › `
        + `„Fenster und Temperaturfühler“.</div></details>`;
    }

    _copVorlaufHtml(e) {
      const fmt = (x, n = 1) => (x === null || x === undefined ? "–" : Number(x).toLocaleString("de-DE", { maximumFractionDigits: n, minimumFractionDigits: n }));
      let html = `<table><tr><th>Vorlauf</th><th>Heizbetrieb</th><th>Effizienz</th></tr>`;
      for (const s of e.stufen) {
        html += `<tr><td>${esc(s.von)}–${esc(s.bis)} °C</td><td>${fmt(s.stunden)} h</td><td>${Math.round(Number(s.relativ) * 100)} %</td></tr>`;
      }
      html += `</table><div class="quelle">Je Kelvin weniger Vorlauf ≈ ${fmt(e.prozent_je_k)} % mehr Effizienz – aus ${fmt(e.stunden, 0)} h `
        + `Heizbetrieb ohne Abtauen und Warmwasser, 100 % = häufigste Stufe`
        + (e.aussen === null || e.aussen === undefined ? "" : `, umgerechnet auf ${fmt(e.aussen)} °C draußen`)
        + ` (Wärme aus Durchfluss × Spreizung, ${esc(e.traeger)}).</div>`;
      return html;
    }

    /** COP laut Schätzung der Steuerung (ab 1.22): 7 Tage in Stunden, darunter mit eigener Achse Vorlauf und Außen. */
    _copVerlaufHtml(v) {
      const punkte = copPunkte(v);
      if (!punkte.length) return "";
      this._copVerlauf = v;
      const zahl = (z, e = "") => (z === null ? "–" : `${zahlDe(z, 1)}${e}`);
      const dunkel = !!(this._hass && this._hass.themes && this._hass.themes.darkMode);
      const F = dunkel ? { heizen: "#338ced", ww: "#e76624", vorlauf: "#00a888", aussen: "#d28e05" }
        : { heizen: "#257de0", ww: "#f47230", vorlauf: "#00b894", aussen: "#f2a600" };
      const N = { heizen: "COP Heizen", ww: "COP Warmwasser", vorlauf: "Vorlauf", aussen: "Außen" };
      const B = 360, L = 26, R = 8, n = punkte.length;
      const x = (i) => L + (i + 0.5) * (B - L - R) / n;
      const feld = (keys, oben, hoehe, einheit, vonNull) => {
        const w = punkte.flatMap((p) => keys.map((k) => p[k])).filter((z) => z !== null);
        if (!w.length) return "";
        const spanne = Math.max(...w) - (vonNull ? 0 : Math.min(...w));
        const schritt = [1, 2, 5, 10, 20].find((z) => spanne / z <= 4) || 25;
        const min = vonNull ? 0 : Math.floor(Math.min(...w) / schritt) * schritt;
        const max = Math.max(min + schritt, Math.ceil(Math.max(...w) / schritt) * schritt);
        const y = (z) => oben + hoehe - (z - min) / (max - min) * hoehe;
        let h = "";
        for (let z = min; z <= max + 0.001; z += schritt) {
          h += `<line class="gitter" x1="${L}" x2="${B - R}" y1="${y(z).toFixed(1)}" y2="${y(z).toFixed(1)}"/>`
            + `<text x="${L - 4}" y="${(y(z) + 3).toFixed(1)}" text-anchor="end">${z}${einheit}</text>`;
        }
        for (const k of keys) {
          let d = "", offen = false;
          punkte.forEach((p, i) => {
            if (p[k] === null) { offen = false; return; }
            const allein = (i === 0 || punkte[i - 1][k] === null) && (i === n - 1 || punkte[i + 1][k] === null);
            if (k === "ww" || allein) h += `<circle class="ring" cx="${x(i).toFixed(1)}" cy="${y(p[k]).toFixed(1)}" r="3" fill="${F[k]}"/>`;
            d += `${offen ? "L" : "M"}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`;
            offen = true;
          });
          if (k !== "ww") h += `<path d="${d}" fill="none" stroke="${F[k]}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;
        }
        return h;
      };
      let tage = "";
      punkte.forEach((p, i) => {
        if (p.zeit.getHours() !== 0) return;
        tage += `<line class="tag" x1="${(x(i) - 1).toFixed(1)}" x2="${(x(i) - 1).toFixed(1)}" y1="8" y2="206"/>`;
        if (x(i) < B - 34) tage += `<text x="${(x(i) + 3).toFixed(1)}" y="218">${p.zeit.toLocaleDateString("de-DE", { weekday: "short", day: "numeric" })}</text>`;
      });
      const legende = (keys) => `<div class="cop-legende">${keys.filter((k) => punkte.some((p) => p[k] !== null))
        .map((k) => `<span><i style="background:${F[k]}"></i>${N[k]}</span>`).join("")}</div>`;
      const zeilen = copTage(punkte).map((t) => `<tr><td>${t.tag.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}</td>`
        + ["heizen", "ww"].map((k) => `<td>${zahl(t[k])}</td>`).join("") + ["vorlauf", "aussen"].map((k) => `<td>${zahl(t[k], " °C")}</td>`).join("") + "</tr>").join("");
      const offen = this._istOffen("cop-tabelle", false);
      return `<div class="cop-verlauf"><div class="cop-titel">COP-Verlauf, 7 Tage (Schätzung der Steuerung)</div>`
        + `${legende(["heizen", "ww"])}<svg viewBox="0 0 ${B} 224" data-cop='${esc(JSON.stringify({ L, R, B, n }))}' role="img" aria-label="COP Heizen und Warmwasser je Stunde, darunter Vorlauf- und Außentemperatur">`
        + `${tage}${feld(["heizen", "ww"], 10, 96, "", true)}${feld(["vorlauf", "aussen"], 126, 78, "°", false)}<line class="faden" y1="8" y2="206" x1="-9" x2="-9"/></svg>`
        + `${legende(["vorlauf", "aussen"])}<div class="cop-wert" aria-live="polite">Diagramm antippen: Werte der Stunde</div>`
        + `<details data-k="cop-tabelle"${offen ? " open" : ""}><summary>Als Tabelle je Tag</summary><table><tr><th>Tag</th><th>Heizen</th><th>Warmw.</th><th>Vorlauf</th><th>Außen</th></tr>${zeilen}</table></details>`
        + `<div class="quelle">COP = Wärme je Kilowattstunde Strom. Die Steuerung schätzt ihn aus der Inverterleistung, das ist keine Messung. Lücken: Die Wärmepumpe lief in der Stunde nicht.</div></div>`;
    }

    /** Inhalt eines Befunds: Was ist los – was kostet es – warum – was tun – Vergleichswert – deine Antwort. */
    _befundKoerper(f) {
      let html = `<p>${esc(f.text)}</p>`;
      if (f.kosten) html += `<p><span class="lbl">Kosten: </span>${esc(f.kosten)}</p>`;
      if (f.warum) html += `<p><span class="lbl">Warum: </span>${esc(f.warum)}</p>`;
      if (f.tipp) html += `<p><span class="lbl">Tipp: </span>${esc(f.tipp)}</p>`;
      if (f.quelle) html += `<p class="quelle">Vergleichswert: ${esc(f.quelle)}</p>`;
      html += antwortText(f.antwort);
      return html;
    }

    /** Kopieren, Teilen, Als Aufgabe für einen Befund (auch im Verlauf): Kosten, Text, Warum, Tipp, Vergleichswert,
     *  Bereich und deine Antwort. */
    _befundWg(f, opt = {}) {
      const a = f.antwort;
      const wort = antwortWort(a);
      const antwort = wort ? `Deine Antwort: ${wort}${a.notiz && wort !== "Notiz" ? ` – ${a.notiz}` : a.notiz ? `: ${a.notiz}` : ""}` : "";
      const bereich = opt.bereich || this._bereichName(befundBereich(f.befund || f.id));
      const text = [f.kosten ? `Kosten: ${f.kosten}` : "", f.text, f.warum ? `Warum: ${f.warum}` : "", f.tipp ? `Tipp: ${f.tipp}` : "",
        f.quelle ? `Vergleichswert: ${f.quelle}` : "", [bereich ? `Bereich: ${bereich}` : "", opt.verlauf ? zeitraumText(f) : seitText(f)].filter(Boolean).join(" · "), antwort]
        .filter(Boolean).join("\n\n");
      const id = `${opt.verlauf ? "verlauf" : "befund"}:${f.id}`;
      // ab 1.19.0 (peBs-Verbund): darunter zugeklappt Aufgaben und Claude-Fragen, die aus dem Befund entstanden sind
      return PebsWeitergeben.knoepfe(this, { id, titel: `${STUFE_TEXT[f.stufe] || "Info"}: ${f.titel}`, aufgabe: f.titel, text, quelle: HERKUNFT, tags: ["Haus"] })
        + PebsVerbund.html(this, { herkunft: DOMAIN, id, schluessel: PebsWeitergeben.schluessel({ quelle: HERKUNFT, id }) });
    }

    /* ab 1.27.0: Befunde „zu prüfen“ und Claudes Vorschläge werden im peBs Assistenten („Persönlicher Assistent“) unter
       „Zu entscheiden“ beantwortet – hier bleibt der Befund mit allen Einzelheiten, statt Kreis, „Stand“ und Notiz steht
       „Im Berater entscheiden“ mit Sprung direkt zum Eintrag. Ohne Assistent (nicht eingerichtet oder älter als 1.114)
       bleibt die bisherige Bedienung; Befunde, die nicht als „zu prüfen“ zählen, beantwortest du weiter hier. */
    _imBerater() {
      const pa = (typeof window !== "undefined" ? window : globalThis).pebsAssistent;
      return !!(pa && pa.oeffnen && pa.da && pa.da(this._hass) && this._hass && this._hass.services && this._hass.services[DOMAIN] && this._hass.services[DOMAIN].assistent_entscheiden);
    }

    async _zumBerater(gruppe, id) {
      const pa = (typeof window !== "undefined" ? window : globalThis).pebsAssistent;
      const ok = pa && pa.oeffnen && await pa.oeffnen(this._hass, { ansicht: "entscheiden", ziel: DOMAIN, gruppe, eintrag: id,
        zurueck: location.pathname + location.search, zurueckText: "Zurück zur Hausanalyse", herkunft: HERKUNFT });
      if (!ok) this._hMeldung("Der peBs Assistent ist gerade nicht erreichbar.");
    }

    _beraterKnopf(gruppe, id, offen = true) {
      return `<button data-aktion="berater" data-gruppe="${esc(gruppe)}" data-id="${esc(id)}"><ha-icon icon="mdi:account-tie-voice-outline"></ha-icon>${offen ? "Im Berater entscheiden" : "Im Berater ansehen"}</button>`;
    }

    _befundHtml(f) {
      const k = `f|${f.id}`;
      const offen = this._istOffen(k, false);
      const s = befundStand(f.antwort);
      const st = s.status;
      const zu = !!s.zu;
      const zurueck = st === "spaeter";
      // abgeschlossen oder zurückgestellt: Stufe „ok“ (zählt nicht), die eigentliche steht in stufe_vorher
      const farbe = FARBE[s.stufe_vorher || f.stufe] || FARBE.info;
      const zaehlt = f.stufe === "warnung" || f.stufe === "alarm";
      const ohneTun = zu ? STATUS_OHNE_TUN[st] || "" : "";
      const id = esc(f.id);
      const entwurf = this._entwuerfe.has(f.id) ? this._entwuerfe.get(f.id) : (s.notiz || "");
      const imBerater = this._imBerater() && ["hinweis", "warnung", "alarm"].includes(s.stufe_vorher || f.stufe); // ab 1.27.0, ab 1.32.0 auch „Verbesserung“
      const haken = imBerater ? "" : `<button class="h-haken${zu ? " an" : ""}${ohneTun ? " ohne-tun" : ""}" data-aktion="h-haken" data-id="${id}" data-wert="${zu ? "offen" : "erledigt"}" `
        + `data-vorher="${esc(st)}" data-spaeter="${esc(s.spaeter || "")}" title="${zu ? `Wieder öffnen (jetzt „${esc(STATUS_NAME[st] || st)}“)` : "Erledigt"}" `
        + `aria-label="${zu ? "Wieder öffnen" : "Als erledigt abhaken"}"><ha-icon icon="${zu ? ohneTun || "mdi:checkbox-marked-circle" : "mdi:checkbox-blank-circle-outline"}"></ha-icon></button>`;
      return `<details class="befund${zaehlt ? " zaehlt" : ""}${zu ? " zu" : ""}${ohneTun ? " ohne-tun" : ""}${zurueck ? " zurueck" : ""}" style="--f:${farbe}"${offen ? " open" : ""} data-k="${esc(k)}"><summary>`
        + haken
        + symbolHtml(f, farbe)
        // ab 1.29.0 (Wunsch vom 1.1.2027): vor jeder Zeile steht, was es ist – Info, Verbesserung, Warnung, Störung
        + `<span class="marke stufe-marke" style="background:${farbe}">${esc(STUFE_TEXT[s.stufe_vorher || f.stufe] || STUFE_TEXT.info)}</span>`
        + (datumKurz(f.seit) ? `<span class="seit" title="${esc(seitText(f))}">${esc(datumKurz(f.seit))}</span>` : "")
        + `<span class="t">${esc(f.titel)}</span>`
        + this._cz(this._czIds(`befund:${f.id}`))
        + this._hChips(s)
        + (f.kosten_kurz ? `<span class="euro w-${wertungVon(f)}">${esc(f.kosten_kurz)}</span>` : "")
        + `</summary><div class="koerper">${seitText(f) ? `<p class="seit-lang">${esc(seitText(f))}</p>` : ""}${wissenHtml(f)}${this._befundKoerper(f)}${this._befundWg(f)}`
        + (imBerater ? `<div class="antwort abschnitt"><div class="ab-titel"><ha-icon icon="mdi:checkbox-marked-circle-outline"></ha-icon>Deine Entscheidung</div><div class="knoepfe klein">${this._beraterKnopf("befunde", f.id, !zu && !zurueck)}</div></div>` : `<div class="antwort abschnitt"><div class="ab-titel"><ha-icon icon="mdi:checkbox-marked-circle-outline"></ha-icon>Deine Entscheidung</div><div class="h-wahl"><span class="lbl">Stand</span>`
        + this._hWahlKnopf(f, s, st)
        + (zurueck ? `<button class="h-link" data-aktion="h-zurueckholen" data-id="${id}" data-spaeter="${esc(s.spaeter)}">jetzt zurückholen</button>` : "")
        + `</div>`
        + (this._hWahlAuf && this._hWahlAuf.id === f.id ? this._hWahlHtml(f.id) : "")
        + (this._hSpaeterAuf && this._hSpaeterAuf.id === f.id ? this._hSpaeterHtml(f.id) : "")
        + `<textarea rows="2" data-entwurf="${id}" `
        + `placeholder="${st === "falsch" ? "Was war wirklich? – z. B. „Das Fenster war zu, der Kontakt hing“. Das merkt sich die Hausanalyse für später." : "Grund oder Notiz (optional) – z. B. warum nichts zu tun ist, was du geändert hast oder was wirklich war"}">${esc(entwurf)}</textarea>`
        + `<div class="knoepfe klein"><button data-aktion="h-notiz" data-id="${id}"><ha-icon icon="mdi:note-edit-outline"></ha-icon>Notiz speichern</button></div></div>`)
        + (this._rfDa() ? `<div class="abschnitt ab-claude"><div class="ab-titel"><ha-icon icon="mdi:robot-outline"></ha-icon>Frage an Claude</div>`
          + this._auftraegeHtml({ art: "befund", id: f.id }) + this._frageDetails({ art: "befund", id: f.id }) + `</div>` : "")
        + `</div></details>`;
    }

    // ---------------------------------------------------------------- Befunde abhaken (ab 1.24.0) – wie „Zu tun“ im peBs Assistenten

    /** Schildchen in der Titelzeile: „besteht weiterhin“, „wieder da“, „kommt … wieder“, „erledigt am …“, „zu prüfen“ … */
    _hChips(s) {
      const st = s.status;
      const teile = [];
      if (s.besteht) teile.push(`<span class="h-chip wieder" title="Als erledigt markiert${s.zeit ? ` am ${esc(tagText(s.zeit))}` : ""} – der Befund besteht aber weiterhin"><ha-icon icon="mdi:alert-circle-outline"></ha-icon>besteht weiterhin</span>`);
      else if (s.wieder) teile.push(`<span class="h-chip wieder"><ha-icon icon="mdi:alarm"></ha-icon>wieder da</span>`);
      if (st === "spaeter") teile.push(`<span class="h-chip spaeter"><ha-icon icon="mdi:alarm-snooze"></ha-icon>kommt ${esc(tagText(s.spaeter))} wieder</span>`);
      if (s.eigen) teile.push(`<span class="h-chip" title="Deine eigene Antwort – gilt als „${esc(STATUS_NAME[st] || st)}“"><ha-icon icon="mdi:tag-outline"></ha-icon>${esc(s.eigen)}</span>`);
      if (st === "spaeter") { /* steht schon da */ } else if (s.zu) teile.push(`<span class="h-chip${st === "erledigt" ? " gut" : ""}"${s.notiz ? ` title="${esc(s.notiz)}"` : ""}>${esc(STATUS_NAME[st] || st)}${s.zeit ? ` am ${esc(tagText(s.zeit))}` : ""}${s.von === "claude" ? " · von Claude" : ""}</span>`);
      else if (st !== "offen") teile.push(`<span class="h-chip st-${esc(st)}">${esc(STATUS_NAME[st] || st)}</span>`);
      if (!s.zu && st !== "spaeter" && s.notiz) teile.push(`<span class="h-chip" title="${esc(s.notiz)}"><ha-icon icon="mdi:note-text-outline"></ha-icon>Notiz</span>`);
      return teile.length ? `<span class="h-chips">${teile.join("")}</span>` : "";
    }

    /** Zugeklappter Bereich als Balken – offen mit „… zuklappen“ auch am Ende; die Zahl ist grau, sie zählt nicht mit. */
    _hBereichHtml(bkey, art, liste) {
      if (!liste.length) return "";
      const key = `${art}:${bkey}`;
      const auf = !!(this._hBereich && this._hBereich.has(key));
      const titel = art === "spaeter" ? "Zurückgestellt" : "Erledigt";
      const oben = `<button class="aufklapp bereich" data-aktion="h-bereich" data-key="${esc(key)}" data-anker="h-bereich:${esc(key)}"${PebsKlappen.kopf(auf, true)} aria-expanded="${auf}">`
        + `<ha-icon icon="${art === "spaeter" ? "mdi:alarm-snooze" : "mdi:check-circle-outline"}"></ha-icon><span class="ek-text">${titel} <span class="g-zahl grau" title="zählt nicht mit">${liste.length}</span>${this._cz(this._czIds(...liste.map((f) => `befund:${f.id}`)))}</span>`
        + `</button>`;
      if (!auf) return oben;
      return `${oben}${liste.map((f) => this._befundHtml(f)).join("")}`
        + `${PebsKlappen.fuss(`data-aktion="h-bereich" data-key="${esc(key)}"`, `„${titel}“ zuklappen`)}`;
    }

    /** Wann soll der Befund wiederkommen? Ein Tipp auf einen Tag stellt ihn zurück, ein eigener Tag mit „Übernehmen“. */
    _hSpaeterHtml(id) {
      const knopf = ([text, tag]) => { const t = tag(); return `<button data-aktion="h-spaeter" data-id="${esc(id)}" data-tag="${t}">${text} <small>${esc(tagText(t))}</small></button>`; };
      return `<div class="spaeter-form" data-anker="h-spaeter:${esc(id)}">`
        + `<div class="sf-text"><ha-icon icon="mdi:alarm-snooze"></ha-icon>Wann soll der Befund wiederkommen? Bis dahin steht er zugeklappt unter „Zurückgestellt“ und zählt nicht mit, ab dem Tag wieder oben – mit „wieder da“.</div>`
        + `<div class="knoepfe klein">${SPAETER_WAHL.map(knopf).join("")}</div>`
        + `<div class="sf-zeile"><input type="date" data-h-spaeter="${esc(id)}" min="${tagPlus(1)}" max="${tagPlus(730)}" aria-label="Eigener Tag">`
        + `<span class="knoepfe klein"><button data-aktion="h-spaeter-datum" data-id="${esc(id)}">Übernehmen</button><button data-aktion="h-spaeter-weg">Abbrechen</button></span></div></div>`;
    }

    /** Eigene Antworten des Nutzers (ab 1.28.0): vom Status-Sensor, nach einer Antwort sofort aus dem Dienst. */
    _eigeneAntworten() {
      if (this._eigene) return this._eigene;
      const s = this._zustand(STATUS);
      return (s && s.attributes.eigene_antworten) || [];
    }

    /** Knopf „Stand“ (ab 1.31.0): sieht aus wie „Gerätekategorie“ in peBs Geräteverwaltung – Wert, Pfeil, klappt die Liste auf. */
    _hWahlKnopf(f, s, st) {
      const auf = !!(this._hWahlAuf && this._hWahlAuf.id === f.id);
      const text = statusText(st, s.spaeter || "", s.eigen || "");
      return `<button type="button" class="kat-knopf st-knopf st-${esc(st)}" data-aktion="h-wahl-auf" data-id="${esc(f.id)}" data-vorher="${esc(st)}" data-spaeter="${esc(s.spaeter || "")}" data-eigen="${esc(s.eigen || "")}" `
        + `aria-expanded="${auf}" title="Stand ändern" aria-label="Stand von „${esc(f.titel)}“: ${esc(text)}"><span>${esc(text)}</span><ha-icon icon="mdi:chevron-${auf ? "up" : "down"}"></ha-icon></button>`;
    }

    _hWahlHtml(id) {
      const w = this._hWahlAuf;
      return `<div class="suche-box" data-anker="h-wahl:${esc(id)}"><div class="such"><input type="search" data-h-suche="${esc(id)}" maxlength="60" value="${esc(w.text)}" placeholder="Suchen oder neu …" aria-label="Stand suchen oder eigene Antwort eingeben" autocomplete="off"></div>`
        + `<div class="zu-liste" data-h-liste="${esc(id)}">${statusWahl(w.st, w.spaeter, this._eigeneAntworten(), w.eigen, w.text)}</div>`
        + `<div class="zu-hinweis">Eigene Antwort: oben eintippen, dann „… als eigene Antwort anlegen“ antippen.</div></div>`;
    }

    /** Dienst befund_beantworten mit Antwort (ok, status, spaeter, text, vorher) – null bei einem Fehler. */
    async _hDienst(daten) {
      try {
        const r = await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "befund_beantworten", service_data: daten, return_response: true });
        return (r && r.response) || { ok: true };
      } catch (err) {
        this._letzterFehler = `Fehler: ${err && err.message ? err.message : err}`;
        return null;
      }
    }

    /** Stand eines Befunds setzen; zurueck = Stand davor für „Rückgängig“. Was im Notizfeld getippt ist, geht mit. */
    async _hAntwort(id, status, spaeter = "", zurueck = null, eigen = "") {
      const notiz = this._entwuerfe.has(id) ? this._entwuerfe.get(id) : undefined;
      const r = await this._hDienst({ befund_id: id, antwort: status, ...(spaeter ? { spaeter } : {}), ...(eigen ? { eigen } : {}), ...(notiz !== undefined ? { notiz } : {}) });
      if (!r || r.ok === false) {
        this._hMeldung((r && r.fehler) || this._letzterFehler || "Nicht gespeichert.");
        return;
      }
      if (notiz !== undefined) this._entwuerfe.delete(id);
      if (Array.isArray(r.eigene_antworten)) this._eigene = r.eigene_antworten;
      this._hSpaeterAuf = null;
      this._hWahlAuf = null;
      PebsVerbund.vergessen(); // die Zentrale schließt Aufgaben und Claude-Fragen aus dem Befund
      const v = zurueck || r.vorher || { status: "offen", spaeter: "" };
      const z = { id, status: v.status === "spaeter" && v.spaeter ? "spaeter" : v.status || "offen", spaeter: v.status === "spaeter" ? v.spaeter || "" : "" };
      z.text = z.status === "spaeter" ? `Wieder zurückgestellt – kommt ${tagText(z.spaeter)} wieder.` : `Wieder „${STATUS_NAME[z.status] || z.status}“.`;
      this._hZurueck = z;
      this._hMeldung(r.text || "Gespeichert.", { aktion: "h-zurueck", text: "Rückgängig" });
      this._zeichnen();
    }

    // Zeile in der Auswahl „Stand“ angetippt; „später …“ fragt erst nach dem Tag
    async _hStatusWahl(neu, text = "") {
      const w = this._hWahlAuf;
      if (!w) return;
      const id = w.id;
      const zurueck = { status: w.st, spaeter: w.spaeter || "" };
      this._hWahlAuf = null;
      if (neu === "spaeter") {
        this._hSpaeterAuf = { id, vorher: zurueck };
        this._zeichnen();
        PebsPosition.zeigen(this.shadowRoot.querySelector(`[data-anker="h-spaeter:${CSS.escape(id)}"]`), { ganz: true });
        return;
      }
      if (neu === EIGEN_NEU) {
        if (!text.trim()) return this._zeichnen();
        return this._hAntwort(id, "eigen", "", zurueck, text.trim());
      }
      if (neu.startsWith(EIGEN)) {
        if (neu.slice(EIGEN.length) === w.eigen) return this._zeichnen();
        return this._hAntwort(id, "eigen", "", zurueck, neu.slice(EIGEN.length));
      }
      if (neu === w.st && !w.eigen) return this._zeichnen();
      await this._hAntwort(id, neu, "", zurueck);
    }

    // Suchfeld der Auswahl „Stand“: die Liste wird ohne Neuzeichnen gefiltert, Enter nimmt den einzigen Treffer
    _hWahlAnbinden(root) {
      root.querySelectorAll("input[data-h-suche]").forEach((feld) => {
        const liste = feld.closest(".suche-box").querySelector(".zu-liste");
        feld.addEventListener("input", () => {
          const w = this._hWahlAuf;
          if (!w) return;
          w.text = feld.value;
          liste.innerHTML = statusWahl(w.st, w.spaeter, this._eigeneAntworten(), w.eigen, w.text);
        });
        feld.addEventListener("keydown", (ev) => {
          if (ev.key !== "Enter") return;
          ev.preventDefault();
          const z = liste.querySelectorAll("button.zu-treffer");
          const neu = liste.querySelector(`button[data-wert="${EIGEN_NEU}"]`);
          const ziel = z.length === 1 ? z[0] : neu && z.length ? neu : null;
          if (ziel) this._hStatusWahl(ziel.dataset.wert, ziel.dataset.text || "");
        });
      });
      root.querySelectorAll(".zu-liste[data-h-liste]").forEach((liste) => {
        liste.addEventListener("click", (ev) => {
          const z = ev.target.closest && ev.target.closest("button.zu-treffer");
          if (!z) return;
          ev.preventDefault();
          ev.stopPropagation();
          this._hStatusWahl(z.dataset.wert, z.dataset.text || "");
        });
      });
    }

    async _hAktion(el, aktion) {
      const id = el.dataset.id;
      const spaeterVorher = this._hSpaeterAuf && this._hSpaeterAuf.vorher;
      if (aktion === "h-haken") return this._hAntwort(id, el.dataset.wert, "", { status: el.dataset.vorher || "offen", spaeter: el.dataset.spaeter || "" });
      if (aktion === "h-zurueckholen") return this._hAntwort(id, "offen", "", { status: "spaeter", spaeter: el.dataset.spaeter || "" });
      if (aktion === "h-spaeter") return this._hAntwort(id, "spaeter", el.dataset.tag, spaeterVorher);
      if (aktion === "h-spaeter-datum") {
        const feld = this.shadowRoot.querySelector(`input[data-h-spaeter="${CSS.escape(id)}"]`);
        const tag = (feld && feld.value) || "";
        if (!tag || tag < tagPlus(1)) return this._hMeldung("Bitte einen Tag ab morgen wählen.");
        return this._hAntwort(id, "spaeter", tag, spaeterVorher);
      }
      if (aktion === "h-wahl-auf") {
        const auf = !(this._hWahlAuf && this._hWahlAuf.id === id);
        this._hWahlAuf = auf ? { id, text: "", st: el.dataset.vorher || "offen", spaeter: el.dataset.spaeter || "", eigen: el.dataset.eigen || "" } : null;
        this._hSpaeterAuf = null;
        this._zeichnen();
        if (auf) PebsPosition.zeigen(this.shadowRoot.querySelector(`[data-anker="h-wahl:${CSS.escape(id)}"]`), { ganz: true });
        return;
      }
      if (aktion === "h-spaeter-weg") {
        this._hSpaeterAuf = null;
        return this._zeichnen();
      }
      if (aktion === "h-notiz") {
        const feld = el.closest(".antwort") && el.closest(".antwort").querySelector("textarea");
        const notiz = feld ? feld.value : this._entwuerfe.get(id) || "";
        el.disabled = true;
        const r = await this._hDienst({ befund_id: id, antwort: "notiz", notiz });
        el.disabled = false;
        if (r && r.ok !== false) this._entwuerfe.delete(id);
        this._hMeldung(!r ? this._letzterFehler || "Nicht gespeichert." : r.ok === false ? r.fehler || "Nicht gespeichert." : r.text || "Notiz gespeichert.");
        return this._zeichnen();
      }
      if (aktion === "h-zurueck") {
        const z = this._hZurueck;
        if (!z) return undefined;
        this._hZurueck = null;
        const r = await this._hDienst({ befund_id: z.id, antwort: z.status, ...(z.status === "spaeter" ? { spaeter: z.spaeter } : {}) });
        PebsVerbund.vergessen();
        this._hMeldung(!r ? this._letzterFehler || "Nicht zurückgesetzt." : r.ok === false ? r.fehler || "Nicht zurückgesetzt." : z.text);
        return this._zeichnen();
      }
      if (aktion === "h-bereich") {
        this._hBereich = this._hBereich || new Set();
        const key = el.dataset.key;
        if (this._hBereich.has(key)) this._hBereich.delete(key); else this._hBereich.add(key);
        this._zeichnen();
        PebsPosition.zeigen(this.shadowRoot.querySelector(`[data-anker="h-bereich:${CSS.escape(key)}"]`));
      }
      return undefined;
    }

    /** Meldung oben in der Karte (bleibt beim Rollen sichtbar), auf Wunsch mit Knopf („Rückgängig“); übersteht das Neuzeichnen. */
    _hMeldung(text, aktion = null) {
      this._hMeldungText = text;
      this._hMeldungAktion = aktion;
      clearTimeout(this._hMeldungUhr);
      this._hMeldungUhr = setTimeout(() => {
        this._hMeldungText = "";
        this._hMeldungAktion = null;
        this._hMeldungZeigen();
      }, aktion ? 15000 : 6000);
      this._hMeldungZeigen();
    }

    _hMeldungInhalt() {
      const a = this._hMeldungAktion;
      return `${esc(this._hMeldungText || "")}${a && this._hMeldungText ? ` <button class="h-link h-meldung-knopf" data-aktion="${esc(a.aktion)}"><ha-icon icon="mdi:undo-variant"></ha-icon>${esc(a.text)}</button>` : ""}`;
    }

    _hMeldungHtml() {
      return `<div class="h-meldung" role="status"${this._hMeldungText ? "" : ' style="display:none"'}>${this._hMeldungInhalt()}</div>`;
    }

    _hMeldungZeigen() {
      const el = this.shadowRoot && this.shadowRoot.querySelector && this.shadowRoot.querySelector(".h-meldung");
      if (!el) return;
      el.innerHTML = this._hMeldungInhalt();
      el.style.display = this._hMeldungText ? "" : "none";
      const knopf = el.querySelector("[data-aktion]");
      if (knopf) knopf.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); this._hAktion(knopf, knopf.dataset.aktion); });
    }

    // ---------------------------------------------------------------- Rückfragen an Claude

    _rfDa() {
      return !!this._rf && !(this._cfg && this._cfg.nur_messtemperatur);
    }

    _auftraege() {
      return (this._rf && this._rf.auftraege) || [];
    }

    _rfFuer(bezug) {
      const k = bezugKey(bezug);
      return this._auftraege().filter((x) => bezugKey(x.bezug) === k);
    }

    /** Lädt die Rückfragen neu, wenn sich ihr Stand am Status-Sensor geändert hat (oder beim ersten Mal). */
    _rfPruefen() {
      if (!this._hass || !this._cfg || this._cfg.nur_messtemperatur) return;
      const s = this._hass.states[STATUS];
      if (!s) return;
      const stand = s.attributes.rueckfragen_stand ?? null;
      if (stand !== this._rfStand) this._rfLaden();
    }

    async _rfLaden() {
      if (this._rfLaedt) {
        this._rfNochmal = true;
        return;
      }
      this._rfLaedt = true;
      const s = this._hass && this._hass.states[STATUS];
      this._rfStand = s ? (s.attributes.rueckfragen_stand ?? null) : null;
      try {
        const r = await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "rueckfragen", service_data: {}, return_response: true });
        this._rf = (r && r.response) || {};
        this._rfFehler = "";
      } catch (err) {
        this._rfFehler = err && err.message ? err.message : String(err);
      }
      this._rfLaedt = false;
      if (this._rfNochmal) {
        this._rfNochmal = false;
        await this._rfLaden();
        return;
      }
      if (this._tippt()) this._spaeter = true;
      else this._zeichnen();
    }

    async _rfDienst(daten) {
      try {
        const r = await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "auftrag", service_data: daten, return_response: true });
        return (r && r.response) || {};
      } catch (err) {
        // eslint-disable-next-line no-alert
        alert(`Fehler: ${err && err.message ? err.message : err}`);
        return null;
      }
    }

    _bereichName(key) {
      const s = this._zustand(STATUS);
      const b = ((s && s.attributes.bereiche) || []).find((x) => x.key === key);
      return (b && b.name) || BEREICH_NAMEN[key] || "";
    }

    _befund(id) {
      const s = this._zustand(`sensor.hausanalyse_${befundBereich(id)}`);
      return ((s && s.attributes.befunde) || []).find((b) => b.id === id) || null;
    }

    /* Fragen an Claude als orange Zahl (ab 1.25.0; Regel für alle peBs-Karten): Eine Rückfrage zählt vom Absenden, bis
       ihre Antwort gesehen ist – geplant, fällig, läuft oder beantwortet und ungelesen (wie im peBs Assistenten). Jede
       zählt an genau einem Ort: am Befund in seinem Bereich, am Bereich selbst (Frage zum Bereich, auch „messung“) oder –
       allgemein bzw. ohne angezeigten Befund/Bereich – im Kasten „Rückfragen an Claude“ oben (Schlüssel „allgemein“).
       Ersetzt die grünen Marker „neue Antwort“/„Rückfrage offen“ (bis 1.24). Stil wie .pebs-claude-zahl im Baustein
       „Weitergeben“ der anderen Karten – peBs Menü-Zahlen färbt sie grau, wenn „Fragen an Claude“ nicht mitzählt; die Zahl
       im Menü kommt aus dem Attribut claude_offen des Status-Sensors. */
    _rfZaehlt(x) {
      return !!x && (RF_OFFEN.includes(x.status) || istNeu(x));
    }

    _befundSichtbar(id, sichtbar) {
      const ber = befundBereich(id);
      if (!sichtbar.has(ber)) return false;
      const s = this._zustand(`sensor.hausanalyse_${ber}`);
      return !!s && (s.attributes || {}).aktiv !== false && !!this._befund(id);
    }

    /** Je Darstellung einmal: Kennungen der zählenden Rückfragen je Ort (Bereich, „messung“, „rf“) und je Eintrag. */
    _rfZaehlen(sichtbar, messung) {
      const z = { ort: {}, key: {} };
      for (const x of this._auftraege()) {
        if (!x.id || !this._rfZaehlt(x)) continue;
        const b = x.bezug || {};
        let ort = "";
        if (b.art === "befund" && this._befundSichtbar(b.id, sichtbar)) ort = befundBereich(b.id);
        else if (b.art === "bereich" && (sichtbar.has(b.id) || (b.id === "messung" && messung))) ort = b.id;
        const key = ort ? bezugKey(b) : "allgemein";
        if (!ort) ort = "rf";
        (z.ort[ort] = z.ort[ort] || []).push(x.id);
        (z.key[key] = z.key[key] || []).push(x.id);
      }
      return z;
    }

    _czIds(...keys) {
      const k = (this._rfZ && this._rfZ.key) || {};
      return keys.flatMap((x) => k[x] || []);
    }

    /** Die orange Zahl; data-cz merkt die Kennungen, damit „gelesen“ sie ohne Neuzeichnen kleiner machen kann. */
    _cz(ids, titel = "") {
      const liste = [...new Set(ids || [])];
      if (!liste.length) return "";
      const n = liste.length;
      return `<span class="pebs-claude-zahl" data-cz="${esc(liste.join(" "))}"${titel ? ' data-cz-fest="1"' : ""} title="${esc(titel || this._czTitel(n))}">`
        + `<ha-icon icon="mdi:chat-question-outline"></ha-icon>${n > 99 ? "99+" : n}</span>`;
    }

    _czTitel(n) {
      return `${n === 1 ? "1 Frage" : `${n} Fragen`} an Claude – offen oder die Antwort noch nicht gesehen`;
    }

    _czAuffrischen() {
      if (!this.shadowRoot) return;
      const zaehlt = new Set(this._auftraege().filter((x) => this._rfZaehlt(x)).map((x) => x.id));
      for (const el of this.shadowRoot.querySelectorAll(".pebs-claude-zahl[data-cz]")) {
        const n = el.dataset.cz.split(" ").filter((id) => zaehlt.has(id)).length;
        if (!n) { el.remove(); continue; }
        if (el.lastChild) el.lastChild.nodeValue = n > 99 ? "99+" : String(n);
        if (!el.dataset.czFest) el.title = this._czTitel(n);
      }
    }

    _rfStatus() {
      const rf = this._rf || {};
      const st = rf.assistent || {};
      const lauf = st.naechster_lauf ? ` (${zeitText(st.naechster_lauf)})` : "";
      let s;
      if (!st.da) s = `<span class="warn">Beantwortet werden Rückfragen von der geplanten Claude-Aufgabe des peBs Assistenten – der ist in Home Assistant nicht eingerichtet.</span>`;
      else if (st.aktiv) s = `Claude beantwortet sie über die Aufgabe des peBs Assistenten – sofort oder zum gewählten Zeitpunkt. Nächster geplanter Lauf${esc(lauf)}.`;
      else s = `Ohne Sofort-Start (API-Token im peBs Assistenten) kommen Rückfragen beim nächsten geplanten Lauf dran${esc(lauf)}.`;
      const fehler = (rf.sofort && rf.sofort.fehler) || "";
      return s + (fehler ? ` <span class="warn">Letzter Start: ${esc(fehler)}</span>` : "");
    }

    /** Oben: alle Rückfragen (neueste zuerst, ältere zugeklappt) und die allgemeine Frage. */
    _rfBereichHtml() {
      // zuletzt gestellt oder beantwortet zuerst
      const zuletzt = (x) => Date.parse(x.beantwortet || x.beendet || x.erstellt || "") || 0;
      const liste = this._auftraege().map((x, i) => [x, i]).sort((a, b) => zuletzt(b[0]) - zuletzt(a[0]) || b[1] - a[1]).map(([x]) => x);
      const neu = liste.filter(istNeu).length;
      const offen = liste.filter((x) => RF_OFFEN.includes(x.status)).length;
      let unter;
      if (!this._rf) unter = this._rfFehler ? `nicht abrufbar: ${this._rfFehler}` : "lädt …";
      else {
        unter = [neu ? `${neu} neue ${neu === 1 ? "Antwort" : "Antworten"}` : "", offen ? `${offen} in Arbeit` : ""].filter(Boolean).join(" · ")
          || (liste.length ? `${liste.length} ${liste.length === 1 ? "Rückfrage" : "Rückfragen"} – allgemein, zu Bereichen und Befunden`
            : "Frage oder Auftrag an Claude – allgemein, zu einem Bereich oder einem Befund");
      }
      const hkRf = this._hilfeRueckfragen();
      let html = `<details class="bereich rf-bereich"${this._istOffen("rueckfragen", false) ? " open" : ""} data-k="rueckfragen"><summary>`
        + `<ha-icon icon="mdi:robot-outline" style="color:var(--primary-color)"></ha-icon>`
        + `<span class="mitte"><span class="name">Rückfragen an Claude</span><span class="unter">${esc(unter)}</span></span>`
        + hkRf.knopf
        + this._cz(this._czIds("allgemein"), "Allgemeine Fragen an Claude (und Fragen zu Befunden oder Bereichen, die gerade nicht angezeigt werden) – offen oder die Antwort noch nicht gesehen. Fragen zu einem Bereich oder Befund zählen dort.")
        + `<ha-icon class="pfeil" icon="mdi:chevron-double-down"></ha-icon></summary><div class="inhalt">`;
      html += hkRf.text;
      if (!this._rf) return `${html}<div class="leer">${esc(unter)}</div></div></details>`;
      html += `<div class="rf-status">${this._rfStatus()}</div>`;
      const grenze = Date.now() - 30 * 86400000;
      const aktuell = (x) => RF_OFFEN.includes(x.status) || istNeu(x) || this._neuGezeigt.has(x.id)
        || new Date(x.beantwortet || x.beendet || x.erstellt).getTime() > grenze;
      const jetzt = liste.filter(aktuell);
      const alt = liste.filter((x) => !aktuell(x));
      html += jetzt.map((x) => this._auftragHtml(x, true)).join("");
      if (alt.length) {
        html += `<details class="rf-aeltere" data-k="rf_aeltere"${this._istOffen("rf_aeltere", false) ? " open" : ""}>`
          + `<summary>Ältere Rückfragen (${alt.length})</summary>${alt.map((x) => this._auftragHtml(x, true)).join("")}</details>`;
      }
      html += this._frageDetails({ art: "allgemein", id: "" }, "Allgemeine Frage an Claude");
      return `${html}</div></details>`;
    }

    /** Aufklappbares Formular: Frage oder Auftrag, Zeitpunkt, Senden. ``ort`` trennt gleiche Bezüge (z. B. im Verlauf). */
    _frageDetails(bezug, label = "Rückfrage an Claude", ort = "") {
      if (!this._rfDa()) return "";
      const k = bezugKey(bezug);
      const dk = `rf${ort}|${k}`;
      const entwurf = this._rfEntwurf[k] || {};
      const opt = wannOptionen(this._rf);
      const wahl = opt.some(([w]) => w === entwurf.wann) ? entwurf.wann : "sofort";
      const art = bezug.art === "bereich" && bezug.id === "messung" ? "messung" : bezug.art;
      const meldung = this._rfMeldung && this._rfMeldung.k === k ? `<div class="rf-meldung">${esc(this._rfMeldung.text)}</div>` : "";
      return `${meldung}<details class="rueckfrage" data-k="${esc(dk)}"${this._istOffen(dk, false) ? " open" : ""}>`
        + `<summary><ha-icon icon="mdi:chat-question-outline"></ha-icon> ${esc(label)}${bezug.art === "bereich" && !ort ? this._cz(this._czIds(k)) : ""}</summary>`
        + `<div class="rf-form"><textarea rows="2" data-rf="${esc(k)}" placeholder="${esc(RF_PLATZHALTER[art] || RF_PLATZHALTER.allgemein)}">${esc(entwurf.text || "")}</textarea>`
        + `<div class="rf-zeile knoepfe klein"><select data-rf-wann="${esc(k)}" aria-label="Wann?">`
        + opt.map(([w, n]) => `<option value="${esc(w)}"${w === wahl ? " selected" : ""}>${esc(n)}</option>`).join("")
        + `</select><button class="haupt" data-aktion="rf_fragen" data-art="${esc(bezug.art)}" data-id="${esc(bezug.id || "")}">`
        + `<ha-icon icon="mdi:send"></ha-icon>Senden</button></div></div></details>`;
    }

    /** ``ort`` trennt gleiche Rückfragen an verschiedenen Stellen (z. B. im Verlauf) – für das Feld „Antworten“. */
    _auftraegeHtml(bezug, ort = "") {
      if (!this._rfDa()) return "";
      const liste = this._rfFuer(bezug);
      return liste.length ? `<div class="auftraege">${liste.map((x) => this._auftragHtml(x, false, ort)).join("")}</div>` : "";
    }

    _bezugText(bezug) {
      if (!bezug || bezug.art === "allgemein") return "Allgemeine Frage";
      if (bezug.art === "bereich") {
        const name = this._bereichName(bezug.id) || bezug.titel || bezug.id;
        return `Zum Bereich <a data-aktion="rf_zu" data-art="bereich" data-id="${esc(bezug.id)}">${esc(name)}</a>`;
      }
      return this._befund(bezug.id)
        ? `Zum Befund <a data-aktion="rf_zu" data-art="befund" data-id="${esc(bezug.id)}">${esc(bezug.titel || bezug.id)}</a>`
        : `Zum Befund „${esc(bezug.titel || bezug.id)}“ (wird gerade nicht angezeigt)`;
    }

    _quelleLink(q) {
      if (q.url) return `<a href="${esc(q.url)}" target="_blank" rel="noopener">${esc(q.titel || q.url)}</a>`;
      if (q.entitaet) return `<a data-aktion="rf_entitaet" data-id="${esc(q.entitaet)}" title="${esc(q.entitaet)}">${esc(q.titel || q.entitaet)}</a>`;
      return esc(q.titel || "");
    }

    _auftragHtml(x, mitBezug = false, ort = "") {
      const st = (this._rf && this._rf.assistent) || {};
      const lauf = `beim nächsten geplanten Lauf${st.naechster_lauf ? ` (${zeitText(st.naechster_lauf)})` : ""}`;
      const stand = {
        geplant: `geplant für ${zeitText(x.faellig)}`,
        faellig: !st.da ? "wartet – der peBs Assistent ist nicht eingerichtet"
          : x.wann === "lauf" || !st.aktiv || (x.starts || 0) >= 2 ? `kommt ${lauf} dran` : "Claude wird gestartet …",
        laeuft: `Claude arbeitet daran (seit ${zeitText(x.gestartet)})`,
        beantwortet: `beantwortet ${zeitText(x.beantwortet)}`,
        abgebrochen: "abgebrochen",
        fehler: x.fehler || "nicht beantwortet",
      }[x.status] || x.status;
      const offen = RF_OFFEN.includes(x.status);
      const neu = istNeu(x) || this._neuGezeigt.has(x.id);
      let html = `<div class="auftrag${neu ? " neu" : ""}${x.status === "fehler" ? " fehler" : ""}" data-auftrag="${esc(x.id)}">`
        + (mitBezug ? `<div class="bezug">${this._bezugText(x.bezug)}</div>` : "")
        + `<div class="q"><ha-icon icon="mdi:account-question-outline"></ha-icon><div><div>${mehrzeilig(x.text)}</div>`
        + `<div class="klein">${esc(stand)}${neu ? ' · <b class="gruen">neu</b>' : ""}</div></div></div>`;
      if (x.antwort) {
        const quellen = (x.quellen || []).map((q) => this._quelleLink(q)).join(" · ");
        const vorschlaege = (x.vorschlaege || []).map((v, i) => `<div class="vorschlag"><ha-icon icon="mdi:lightbulb-on-outline"></ha-icon><div><div>${esc(v.text)}</div>`
          + (v.uebernommen ? `<div class="klein gruen">übernommen ${esc(zeitText(v.uebernommen))}</div>`
            : v.abgelehnt ? `<div class="klein">nicht übernommen ${esc(zeitText(v.abgelehnt))}</div>`
            : this._imBerater() ? (() => { // ab 1.27.0: entschieden wird im Berater
              const ziel = ((this._rf && this._rf.berater) || {})[`${x.id}:${i}`];
              return ziel === null ? `<div class="klein">Der Befund dazu ist schon beantwortet.</div>` : `<div class="knoepfe klein">${this._beraterKnopf(ziel ? ziel.gruppe : "vorschlaege", ziel ? ziel.id : `${x.id}:${i}`)}</div>`;
            })()
            : `<div class="knoepfe klein"><button data-aktion="rf_uebernehmen" data-auftrag="${esc(x.id)}" data-nr="${i}"><ha-icon icon="mdi:check"></ha-icon>Übernehmen</button></div>`)
          + `</div></div>`).join("");
        const aufgaben = (x.aufgaben || []).map((t) => `<div class="klein a-aufgabe"><ha-icon icon="mdi:clipboard-check-outline"></ha-icon>`
          + `<span>Als Aufgabe angelegt: <a href="${esc(this._faLink(t.id))}" data-aktion="rf_aufgabe_oeffnen" data-id="${esc(t.id)}" title="In peBs Familienaufgaben öffnen">${esc(t.titel || "öffnen")}</a></span></div>`).join("");
        html += `<div class="a-antwort"><ha-icon icon="mdi:robot-outline"></ha-icon><div><div class="antwort-text">${mehrzeilig(x.antwort)}</div>`
          + `${quellen ? `<div class="quellen">Quellen: ${quellen}</div>` : ""}${this._rfErledigtHtml(x)}${vorschlaege}${aufgaben}</div></div>`;
      }
      // dieselbe Rückfrage steht oben in der Liste und beim Bereich bzw. Befund: das Feld nur dort, wo getippt wurde
      const platz = mitBezug ? "oben" : ort || "b";
      const auf = this._rfAntwortAuf.has(`${platz}|${x.id}`);
      const antworten = this._rfAntwortenMoeglich(x)
        ? `<button data-aktion="rf_antworten" data-auftrag="${esc(x.id)}" data-ort="${platz}" title="Claude direkt hier antworten – Claude sieht dabei die Frage und seine Antwort davor"><ha-icon icon="mdi:reply-outline"></ha-icon>Antworten</button>`
        : "";
      const weitergeben = antworten + (x.antwort ? this._antwortKnoepfe(x) : "");
      const ak = `antwort:${platz}:${x.id}`;
      const meldung = this._rfMeldung && this._rfMeldung.k === ak ? `<div class="rf-meldung">${esc(this._rfMeldung.text)}</div>` : "";
      html += `<div class="knoepfe klein">${weitergeben}<button class="${offen ? "" : "gefahr"}${weitergeben ? " rechts" : ""}" `
        + `data-aktion="${offen ? "rf_abbrechen" : "rf_entfernen"}" data-auftrag="${esc(x.id)}">${offen ? "Abbrechen" : "Entfernen"}</button></div>`
        + `${antworten && auf ? this._rfAntwortFormHtml(x, platz) : ""}${meldung}</div>`;
      return html;
    }

    /** Ab 1.23: Claude hat den Befund der Rückfrage abgehakt (Feld erledigt) – mit „Rückgängig“, solange es so steht. */
    _rfErledigtHtml(x) {
      const e = x.erledigt;
      if (!e) return "";
      if (!e.ok) return `<div class="klein a-aufgabe"><ha-icon icon="mdi:information-outline"></ha-icon><span>${esc(e.text || "Nicht abgehakt.")}</span></div>`;
      if (e.zurueck) return `<div class="klein a-aufgabe"><ha-icon icon="mdi:undo"></ha-icon><span>Abhaken zurückgenommen ${esc(zeitText(e.zurueck))} – ${esc(e.text)}</span></div>`;
      return `<div class="klein a-aufgabe"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>Von Claude abgehakt: ${esc(e.text)}</span>`
        + `<span class="knoepfe klein"><button data-aktion="rf_erledigt_zurueck" data-auftrag="${esc(x.id)}" title="Den Befund wieder so stellen wie davor">Rückgängig</button></span></div>`;
    }

    /** „Antworten“ nur unter der neuesten Rückfrage zum selben Bezug, wenn sie beantwortet ist – kommt danach schon eine
     * neue, wartet man auf deren Antwort. */
    _rfAntwortenMoeglich(x) {
      if (!this._rfDa() || x.status !== "beantwortet" || !x.antwort) return false;
      const zeit = (y) => Date.parse(y.erstellt || "") || 0;
      const liste = this._rfFuer(x.bezug);
      const neueste = liste.reduce((n, y) => (!n || zeit(y) >= zeit(n) ? y : n), null);
      return !!neueste && neueste.id === x.id;
    }

    /** Feld für die Antwort direkt unter der Antwort von Claude: geht als neue Rückfrage zum selben Bezug – Claude bekommt
     * dabei die letzten Fragen und Antworten dazu (frueher) und sieht so, worauf du antwortest. */
    _rfAntwortFormHtml(x, platz) {
      const k = `antwort:${platz}:${x.id}`;
      const entwurf = this._rfEntwurf[k] || {};
      const opt = wannOptionen(this._rf);
      const wahl = opt.some(([w]) => w === entwurf.wann) ? entwurf.wann : "sofort";
      const b = x.bezug || { art: "allgemein", id: "" };
      return `<div class="rf-form rf-antwort"><textarea rows="2" data-rf="${esc(k)}" placeholder="Deine Antwort – z. B. „Passt so, ist für mich in Ordnung“ oder eine Nachfrage">${esc(entwurf.text || "")}</textarea>`
        + `<div class="rf-zeile knoepfe klein"><select data-rf-wann="${esc(k)}" aria-label="Wann?">`
        + opt.map(([w, n]) => `<option value="${esc(w)}"${w === wahl ? " selected" : ""}>${esc(n)}</option>`).join("")
        + `</select><button class="haupt" data-aktion="rf_fragen" data-art="${esc(b.art || "allgemein")}" data-id="${esc(b.id || "")}" data-auf="${esc(x.id)}" data-ort="${platz}">`
        + `<ha-icon icon="mdi:send"></ha-icon>Senden</button><button data-aktion="rf_antworten" data-auftrag="${esc(x.id)}" data-ort="${platz}">Abbrechen</button></div>`
        + `<div class="klein">Geht als neue Rückfrage zum selben Thema; Claude sieht dabei die Frage und seine Antwort davor.</div></div>`;
    }

    // ---------------------------------------------------------------- Antwort kopieren, teilen, als Aufgabe

    _antwortKnoepfe(x) {
      const id = esc(x.id);
      const aufgabe = this._faDa() ? `<button data-aktion="rf_aufgabe" data-auftrag="${id}" title="Als Aufgabe in peBs Familienaufgaben anlegen – das Formular öffnet sich vorausgefüllt"><ha-icon icon="mdi:clipboard-plus-outline"></ha-icon>Als Aufgabe</button>` : "";
      return `<button data-aktion="rf_kopieren" data-auftrag="${id}" title="Antwort in die Zwischenablage kopieren"><ha-icon icon="mdi:content-copy"></ha-icon>Kopieren</button>`
        + `<button data-aktion="rf_teilen" data-auftrag="${id}" title="Frage und Antwort an eine App senden"><ha-icon icon="mdi:share-variant"></ha-icon>Teilen</button>${aufgabe}`;
    }

    /** Worum es geht: Befund, Bereich oder allgemeine Frage. */
    _worum(x) {
      const bezug = x.bezug || { art: "allgemein" };
      if (bezug.art === "befund") {
        const b = this._befund(bezug.id);
        return { art: "Befund", titel: (b && b.titel) || bezug.titel || "Befund", befund: b };
      }
      if (bezug.art === "bereich") return { art: "Bereich", titel: this._bereichName(bezug.id) || bezug.titel || bezug.id };
      return { art: "", titel: "Allgemeine Frage" };
    }

    _quellenText(x) {
      return (x.quellen || []).map((q) => {
        if (q.url) return q.titel && q.titel !== q.url ? `${q.titel}: ${q.url}` : q.url;
        if (q.entitaet) return `${q.titel || q.entitaet} (${q.entitaet})`;
        return q.titel || "";
      }).filter(Boolean);
    }

    /** Frage und Antwort als Text – zum Teilen (kurz) bzw. als Notiz einer Aufgabe (mit Befund und Vorschlägen). */
    _antwortText(x, notiz = false) {
      const w = this._worum(x);
      const z = [w.art ? `${w.art}: ${w.titel}` : w.titel];
      if (notiz && w.befund) {
        if (w.befund.text) z.push(kuerzen(w.befund.text, 900));
        if (w.befund.kosten) z.push(`Kosten: ${kuerzen(w.befund.kosten, 300)}`);
        if (w.befund.tipp) z.push(`Tipp: ${kuerzen(w.befund.tipp, 300)}`);
      }
      z.push("", `Frage${notiz && x.erstellt ? ` (${datumUhr(x.erstellt)})` : ""}:`, x.text || "");
      z.push("", `Antwort von Claude${x.beantwortet ? ` (${datumUhr(x.beantwortet)})` : ""}:`, x.antwort || "");
      if (x.erledigt && x.erledigt.ok && !x.erledigt.zurueck) z.push("", `Von Claude abgehakt: ${x.erledigt.text}`);
      if (notiz) for (const v of x.vorschlaege || []) z.push("", `Vorschlag${v.uebernommen ? " (übernommen)" : ""}: ${v.text}`);
      const quellen = this._quellenText(x);
      if (quellen.length) z.push("", "Quellen:", ...quellen.map((q) => `• ${q}`));
      z.push("", `– aus ${HERKUNFT} (Home Assistant)`);
      let t = z.join("\n");
      if (notiz && t.length > FA_NOTIZ_MAX) t = `${t.slice(0, FA_NOTIZ_MAX - 1).trimEnd()}…`;
      return t;
    }

    /** Kurze Rückmeldung direkt am Knopf (eine Meldung oben ist beim Weiterscrollen nicht zu sehen). */
    _knopfMeldung(el, text, icon = "mdi:check") {
      if (el && !el.isConnected) {
        el = this.shadowRoot.querySelector(`[data-aktion="${el.dataset.aktion}"][data-auftrag="${CSS.escape(el.dataset.auftrag || "")}"]`);
      }
      if (!el) return;
      if (el._vorher === undefined) el._vorher = el.innerHTML;
      el.innerHTML = `<ha-icon icon="${icon}"></ha-icon>${esc(text)}`;
      el.classList.add("erledigt-knopf");
      clearTimeout(el._zeit);
      el._zeit = setTimeout(() => {
        el.innerHTML = el._vorher;
        el._vorher = undefined;
        el.classList.remove("erledigt-knopf");
      }, 2500);
    }

    /** In die Zwischenablage – ohne HTTPS gibt es navigator.clipboard nicht, dann über ein unsichtbares Textfeld. */
    async _kopieren(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (err) { /* weiter mit dem Rückfall */ }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      (this.shadowRoot.querySelector("ha-card") || this.shadowRoot).appendChild(feld);
      feld.select();
      feld.setSelectionRange(0, text.length);
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      feld.remove();
      return ok;
    }

    async _antwortKopieren(el, x) {
      const ok = await this._kopieren(x.antwort || "");
      this._knopfMeldung(el, ok ? "Kopiert" : "Kopieren ging nicht", ok ? "mdi:check" : "mdi:alert-circle-outline");
    }

    _androidApp() {
      const ua = navigator.userAgent || "";
      return !!window.externalApp || (/Android/i.test(ua) && /Home ?Assistant\//i.test(ua));
    }

    /** Teilen: In der Android-App von Home Assistant öffnet ein intent:-Link die Auswahl „Teilen mit …“; im Browser
     *  (HTTPS) die Teilen-Funktion des Systems, sonst kopieren. */
    async _antwortTeilen(el, x) {
      const titel = `Rückfrage an Claude: ${this._worum(x).titel}`;
      const text = this._antwortText(x);
      if (this._androidApp()) {
        const k = encodeURIComponent;
        window.location.href = `intent:#Intent;action=android.intent.action.SEND;type=text/plain;S.android.intent.extra.SUBJECT=${k(titel)};S.android.intent.extra.TEXT=${k(text)};end`;
        return;
      }
      if (navigator.share) {
        try {
          await navigator.share({ title: titel, text });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return; // Auswahl geschlossen
        }
      }
      const ok = await this._kopieren(text);
      this._knopfMeldung(el, ok ? "Kopiert – in der App einfügen" : "Teilen geht hier nicht", ok ? "mdi:check" : "mdi:alert-circle-outline");
    }

    _faSensor() {
      const st = (this._hass && this._hass.states) || {};
      if (st[FA_SENSOR]) return st[FA_SENSOR];
      const id = Object.keys(st).find((e) => e.startsWith(FA_SENSOR) && "in_planung" in (st[e].attributes || {}));
      return id ? st[id] : null;
    }

    _faDa() {
      return !!((this._hass && this._hass.services && this._hass.services.familienaufgaben) || customElements.get(FA_KARTE));
    }

    /** Sprunglink zur Aufgabe auf der Seite mit der Karte von peBs Familienaufgaben (Option „Link“ der Integration). */
    _faLink(id) {
      const s = this._faSensor();
      const basis = (s && s.attributes && s.attributes.link) || "/familienaufgaben";
      return `${basis}${basis.includes("?") ? "&" : "?"}aufgabe=${encodeURIComponent(id)}`;
    }

    _aufgabeVorlage(x) {
      const w = this._worum(x);
      const frage = String(x.text || "").split("\n")[0];
      const titel = w.art === "Befund" ? w.titel : w.art === "Bereich" ? `${w.titel}: ${frage}` : frage;
      return { titel: kuerzen(titel, 120), notiz: this._antwortText(x, true), tags: ["Haus"], quelle: HERKUNFT };
    }

    /** Als Aufgabe: Formular von peBs Familienaufgaben vorausgefüllt über dieser Seite; bei älteren Fassungen nach
     *  Rückfrage direkt anlegen. Die angelegte Aufgabe merkt sich die Rückfrage (Sprunglink unter der Antwort). */
    async _alsAufgabe(el, x) {
      const vorlage = this._aufgabeVorlage(x);
      const K = customElements.get(FA_KARTE);
      let r = null;
      el.disabled = true;
      try {
        if (K && typeof K.neueAufgabe === "function") {
          r = await K.neueAufgabe(this._hass, vorlage); // null = abgebrochen
        } else if (this._hass.services && this._hass.services.familienaufgaben && this._hass.services.familienaufgaben.speichern) {
          // eslint-disable-next-line no-alert
          if (!confirm(`Aufgabe „${vorlage.titel}“ in peBs Familienaufgaben anlegen?\n\nNotiz: Frage, Antwort und Quellen.`)) return;
          const w = await this._hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "speichern", service_data: { aufgabe: { titel: vorlage.titel, notiz: vorlage.notiz, tags: vorlage.tags } }, return_response: true });
          const antwort = (w && w.response) || {};
          if (!antwort.ok || !antwort.aufgabe) throw new Error(antwort.fehler || "Speichern ging nicht.");
          r = { id: antwort.aufgabe.id, titel: antwort.aufgabe.titel };
        } else {
          // eslint-disable-next-line no-alert
          alert("peBs Familienaufgaben ist nicht eingerichtet.");
        }
      } catch (err) {
        // eslint-disable-next-line no-alert
        alert(`Aufgabe anlegen: ${err && err.message ? err.message : err}`);
      } finally {
        el.disabled = false;
      }
      if (r && r.id) {
        await this._rfDienst({ aktion: "aufgabe", auftrag: x.id, aufgabe_id: r.id, aufgabe_titel: r.titel || vorlage.titel });
        await this._rfLaden();
      }
    }

    // ---------------------------------------------------------------- Bedienung der Rückfragen

    async _rfFragen(el) {
      const bezug = { art: el.dataset.art || "allgemein", id: el.dataset.id || "" };
      const auf = el.dataset.auf || ""; // Antwort auf eine Antwort von Claude: eigenes Feld direkt darunter
      const platz = el.dataset.ort || "";
      const k = auf ? `antwort:${platz}:${auf}` : bezugKey(bezug);
      const form = el.closest(".rf-form");
      const feld = form && form.querySelector("textarea");
      const auswahl = form && form.querySelector("select");
      const text = ((feld && feld.value) || "").trim();
      const wahl = (auswahl && auswahl.value) || "sofort";
      if (!text) {
        this._rfMeldung = { k, text: "Bitte eine Frage oder einen Auftrag eingeben." };
        this._zeichnen();
        return;
      }
      const [wann, stunden] = wahl.split(":");
      const daten = { aktion: "neu", text, wann };
      if (stunden) daten.stunden = Number(stunden);
      if (bezug.art === "befund") daten.befund_id = bezug.id;
      if (bezug.art === "bereich") daten.bereich = bezug.id;
      el.disabled = true;
      const r = await this._rfDienst(daten);
      el.disabled = false;
      if (!r) return;
      delete this._rfEntwurf[k];
      if (auf) this._rfAntwortAuf.delete(`${platz}|${auf}`);
      for (const key of [...this._offen.keys()]) if (key.startsWith("rf") && key.endsWith(`|${k}`)) this._offen.set(key, false);
      this._rfMeldungZeigen(k, r.hinweis || "Gesendet.");
      const aktiv = this.shadowRoot.activeElement;
      if (aktiv && aktiv.blur) aktiv.blur(); // sonst wartet das Neuzeichnen auf das Verlassen des Textfelds
      await this._rfLaden();
    }

    _rfMeldungZeigen(k, text) {
      this._rfMeldung = { k, text };
      clearTimeout(this._rfMeldungUhr);
      this._rfMeldungUhr = setTimeout(() => {
        this._rfMeldung = null;
        if (this._tippt()) this._spaeter = true;
        else this._zeichnen();
      }, 20000);
    }

    /** Zum Bezug einer Rückfrage springen: Bereich (und Befund) aufklappen und hinscrollen. */
    _rfZu(art, id) {
      const ziel = art === "bereich" ? (id === "messung" ? "messung" : `b|${id}`) : `f|${id}`;
      if (art === "befund") this._offen.set(`b|${befundBereich(id)}`, true);
      this._offen.set(ziel, true);
      this._zeichnen();
      const el = this.shadowRoot.querySelector(`details[data-k="${CSS.escape(ziel)}"]`);
      if (el) PebsPosition.zeigen(el);
    }

    async _rfAktion(el, aktion) {
      if (aktion === "rf_fragen") return this._rfFragen(el);
      if (aktion === "rf_zu") return this._rfZu(el.dataset.art, el.dataset.id);
      if (aktion === "rf_entitaet") {
        this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: el.dataset.id }, bubbles: true, composed: true }));
        return undefined;
      }
      if (aktion === "rf_aufgabe_oeffnen") {
        navigieren(this._faLink(el.dataset.id));
        return undefined;
      }
      const x = this._auftraege().find((y) => y.id === el.dataset.auftrag);
      if (!x) return undefined;
      if (aktion === "rf_antworten") {
        const platz = el.dataset.ort || "";
        const sk = `${platz}|${x.id}`;
        if (this._rfAntwortAuf.has(sk)) this._rfAntwortAuf.delete(sk); else this._rfAntwortAuf.add(sk);
        this._zeichnen();
        const feld = [...this.shadowRoot.querySelectorAll("textarea[data-rf]")].find((t) => t.dataset.rf === `antwort:${platz}:${x.id}`);
        if (feld && typeof feld.focus === "function") {
          feld.focus({ preventScroll: true });
          PebsPosition.zeigen((feld.closest && feld.closest(".rf-antwort")) || feld, { ganz: true });
        }
        return undefined;
      }
      if (aktion === "rf_kopieren") return this._antwortKopieren(el, x);
      if (aktion === "rf_teilen") return this._antwortTeilen(el, x);
      if (aktion === "rf_aufgabe") return this._alsAufgabe(el, x);
      const art = { rf_abbrechen: "abbrechen", rf_entfernen: "entfernen", rf_uebernehmen: "uebernehmen", rf_erledigt_zurueck: "erledigt_zurueck" }[aktion];
      if (!art) return undefined;
      const daten = { aktion: art, auftrag: x.id };
      if (art === "uebernehmen") {
        const v = (x.vorschlaege || [])[Number(el.dataset.nr)];
        // eslint-disable-next-line no-alert
        if (v && v.art === "einstellung" && !confirm(`${v.text}\n\nÜbernehmen? Die Hausanalyse startet dafür neu.`)) return undefined;
        daten.vorschlag = Number(el.dataset.nr);
      }
      el.disabled = true;
      const r = await this._rfDienst(daten);
      el.disabled = false;
      if (r && art === "uebernehmen") this._rfMeldungZeigen(bezugKey(x.bezug), r.hinweis || "Übernommen.");
      if (r && art === "erledigt_zurueck") this._rfMeldungZeigen(bezugKey(x.bezug), r.text || "Der Befund ist wieder offen.");
      await this._rfLaden();
      return undefined;
    }

    /** Neue Antworten als gelesen melden, sobald sie wirklich zu sehen sind (aufgeklappt und im Bild) – sie bleiben
     *  bis zum Neuladen der Seite grün umrandet. Ohne IntersectionObserver: sobald sie aufgeklappt angezeigt werden. */
    _gelesenPruefen() {
      if (!this._rf || !this._hass || !this.isConnected) return;
      const neue = [...this.shadowRoot.querySelectorAll(".auftrag.neu[data-auftrag]")]
        .filter((el) => istNeu(this._auftraege().find((y) => y.id === el.dataset.auftrag)));
      if (typeof IntersectionObserver === "function") {
        if (!this._beobachter) {
          this._beobachter = new IntersectionObserver((eintraege) => {
            for (const e of eintraege) {
              if (e.isIntersecting && (e.intersectionRatio >= 0.3 || e.intersectionRect.height >= 120)) this._alsGelesen(e.target.dataset.auftrag);
            }
          }, { threshold: [0, 0.3, 0.6] });
        }
        this._beobachter.disconnect();
        neue.forEach((el) => this._beobachter.observe(el));
        return;
      }
      neue.forEach((el) => { if (el.getClientRects().length) this._alsGelesen(el.dataset.auftrag); });
    }

    _alsGelesen(id) {
      if (!id || this._gelesenGesendet.has(id) || document.visibilityState === "hidden") return;
      const x = this._auftraege().find((y) => y.id === id);
      if (!istNeu(x)) return;
      this._gelesenGesendet.add(id);
      this._neuGezeigt.add(id);
      x.gelesen = new Date().toISOString();
      this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "auftrag", service_data: { aktion: "gelesen", auftrag: id }, return_response: true }).catch(() => {});
      this._czAuffrischen();
    }

    connectedCallback() {
      if (this._rf) setTimeout(() => this._gelesenPruefen(), 100);
    }

    disconnectedCallback() {
      if (this._beobachter) this._beobachter.disconnect();
    }

    _verlaufHtml(bereiche) {
      const offen = this._istOffen("verlauf", false);
      const v = this._verlauf;
      const namen = Object.fromEntries((bereiche || []).map((b) => [b.key, b.name]));
      let html = `<details class="bereich verlauf"${offen ? " open" : ""} data-k="verlauf"><summary>`
        + `<ha-icon icon="mdi:history" style="color:var(--primary-color)"></ha-icon>`
        + `<span class="mitte"><span class="name">Verlauf</span><span class="unter">${esc(v
          ? `${v.eintraege.length} Befunde in den letzten ${v.tage} Tagen – auch die nicht mehr angezeigten`
          : "alle Befunde der letzten Tage mit allen Texten – auch die nicht mehr angezeigten")}</span></span>`
        + `<ha-icon class="pfeil" icon="mdi:chevron-double-down"></ha-icon></summary><div class="inhalt">`;
      if (this._verlaufFehler) html += `<div class="leer">Verlauf nicht abrufbar: ${esc(this._verlaufFehler)}</div>`;
      if (!v) return `${html}<div class="leer">${this._verlaufLaedt ? "Lädt …" : ""}</div></div></details>`;
      html += `<div class="filter">`
        + `<button class="${this._nurBeendet ? "" : "an"}" data-aktion="verlauf_filter" data-wert="alle">Alle</button>`
        + `<button class="${this._nurBeendet ? "an" : ""}" data-aktion="verlauf_filter" data-wert="beendet">Nur nicht mehr angezeigte</button>`
        + `<button data-aktion="verlauf_laden" data-wert="${v.tage}" data-pebs-ak title="Neu laden"><ha-icon icon="mdi:refresh"></ha-icon></button></div>`;
      const gruppen = verlaufGruppen(v.eintraege, new Date(), this._nurBeendet);
      if (!gruppen.length) html += `<div class="leer">Keine Befunde in diesem Zeitraum.</div>`;
      for (const g of gruppen) {
        html += `<div class="tag">${esc(g.titel)}</div>`;
        for (const e of g.eintraege) {
          const k = `v|${e.id}`;
          const farbe = FARBE[e.stufe] || FARBE.info;
          html += `<details class="befund"${this._istOffen(k, false) ? " open" : ""} data-k="${esc(k)}"><summary>`
            + symbolHtml(e, farbe)
            + `<span class="t">${esc(e.titel)}<span class="wann">${esc(zeitraumText(e))}</span></span>`
            + (e.kosten_kurz ? `<span class="euro w-${wertungVon(e)}">${esc(e.kosten_kurz)}</span>` : "")
            + `</summary><div class="koerper">${this._befundKoerper(e)}`
            + `<p class="quelle">Bereich: ${esc(namen[e.bereich] || e.bereich || "")}</p>`
            + this._befundWg(e, { verlauf: true, bereich: namen[e.bereich] || e.bereich || "" })
            + (e.bis ? this._auftraegeHtml({ art: "befund", id: e.befund }, "v") + this._frageDetails({ art: "befund", id: e.befund }, "Rückfrage an Claude", "v") : "")
            + `</div></details>`;
        }
      }
      const mehr = VERLAUF_TAGE.find((t) => t > v.tage);
      html += `<div class="knoepfe">${mehr ? `<button data-aktion="verlauf_laden" data-wert="${mehr}" data-pebs-weiter>Ältere laden (${mehr} Tage)</button>` : ""}</div>`;
      html += `<div class="fuss">Gespeichert sind ${esc(v.gespeichert)} Einträge${v.aeltester ? ` seit ${esc(tagKurz(new Date(v.aeltester)))}` : ""}`
        + ` – ${this._verlaufLaedt ? "lädt …" : `Stand ${esc(uhr(new Date(v.geladen)))}`}.</div>`;
      return `${html}</div></details>`;
    }

    _messungHtml() {
      const s = this._zustand(MESSUNG);
      if (!s) return "";
      const v = s.attributes || {};
      const offen = this._istOffen("messung", ["zuordnung", "bereit", "messen", "warten", "zwischenergebnis"].includes(s.state) || !!this._cfg.nur_messung);
      // Befunde der Messung zählen oben in der Zusammenfassung mit – deshalb auch hier ihre Schildchen
      const mb = ((this._zustand(STATUS) || {}).attributes?.bereiche || []).find((x) => x.key === "messung");
      const hkM = this._hilfeMessung();
      let html = `<details class="bereich messung"${offen ? " open" : ""} data-k="messung"><summary>`
        + `<ha-icon icon="mdi:clipboard-pulse-outline" style="color:var(--primary-color)"></ha-icon>`
        + `<span class="mitte"><span class="name">${esc(v.titel || "Heizkörper-Messung")}</span> ${mb && mb.status !== "inaktiv" ? zahlChip(zuTun(stufenZahlen(mb, null))) : ""}`
        + `<span class="unter">${esc(v.runde && v.runden_gesamt ? `Runde ${v.runde} von ${v.runden_gesamt}` : "geführte Messung mit Anlegefühlern")}</span></span>`
        + hkM.knopf
        + this._cz(this._rfZ.ort.messung)
        + (mb && mb.status !== "inaktiv" ? stufenChips(stufenZahlen(mb, null), mb.status) : "")
        + `<ha-icon class="pfeil" icon="mdi:chevron-double-down"></ha-icon></summary><div class="inhalt">`;
      html += hkM.text;
      if (typeof v.fortschritt === "number") {
        html += `<div class="balken"><div style="width:${Math.round(v.fortschritt * 100)}%"></div></div>`;
      }
      const knoepfe = (v.knoepfe || []).map(knopfDaten);
      const knopfHtml = () => {
        if (!knoepfe.length) return "";
        let k = `<div class="knoepfe">`;
        for (const b of knoepfe) {
          k += `<button class="${esc(b.art)}" data-aktion="messung" data-wert="${esc(b.aktion)}"><ha-icon icon="${esc(b.icon)}"></ha-icon>${esc(b.text)}</button>`;
        }
        return `${k}</div>`;
      };
      html += knopfHtml();
      html += `<div class="anleitung" data-markdown="anleitung"></div>`;
      const punkte = v.messpunkte || [];
      if (punkte.length) {
        html += `<table class="punkte"><tr><th>Messstelle</th><th>Fühler jetzt</th></tr>`;
        for (const p of punkte) {
          const st = p.fuehler ? this._zustand(p.fuehler) : null;
          const wert = st && !Number.isNaN(parseFloat(st.state)) ? `${parseFloat(st.state).toLocaleString("de-DE", { maximumFractionDigits: 1 })} °C` : "–";
          const name = st ? (st.attributes.friendly_name || p.fuehler) : "";
          html += `<tr><td>${p.fuehler ? "✅" : "⬜"} ${esc(p.text)}</td><td>${p.fuehler ? `<b>${esc(wert)}</b><br><small>${esc(name)}</small>` : "<small>noch offen</small>"}</td></tr>`;
        }
        html += `</table>`;
      }
      if (v.hilfe) {
        const hilfeOffen = this._istOffen("hilfe", false);
        html += `<details class="hilfe" data-k="hilfe"${hilfeOffen ? " open" : ""}><summary>Anleitung: koppeln und anbringen</summary>`
          + `<div class="anleitung" data-markdown="hilfe"></div></details>`;
      }
      if (v.meldung) html += `<div class="meldung">${esc(v.meldung)}</div>`;
      const erg = v.ergebnisse || [];
      if (erg.length) {
        html += `<table><tr><th>Heizkörper</th><th>Ergebnis</th></tr>`;
        for (const e of erg) {
          const farbe = URTEIL_FARBE[e.stufe] || FARBE.info;
          html += `<tr><td><span class="punkt" style="background:${farbe}"></span>${esc(e.heizkoerper)}<br><small>${esc(e.thermostat_name || "")}</small></td>`
            + `<td><b>${esc(e.titel)}</b><br><small>${esc(e.text)}</small>${e.empfehlung ? `<br><small><b>Tipp:</b> ${esc(e.empfehlung)}</small>` : ""}</td></tr>`;
        }
        html += `</table>`;
        // Weitergeben: alle Ergebnisse der Messung als Text
        const ergText = erg.map((e) => [`${e.heizkoerper}${e.thermostat_name ? ` (${e.thermostat_name})` : ""}: ${e.titel}`, e.text, e.empfehlung ? `Tipp: ${e.empfehlung}` : ""].filter(Boolean).join("\n")).join("\n\n");
        html += PebsWeitergeben.knoepfe(this, { id: "messung:ergebnis", titel: `${v.titel || "Heizkörper-Messung"}: Ergebnis`, text: ergText, quelle: HERKUNFT, tags: ["Haus", "Heizung"] });
      }
      html += this._auftraegeHtml({ art: "bereich", id: "messung" })
        + this._frageDetails({ art: "bereich", id: "messung" }, "Frage an Claude zur Heizkörper-Messung");
      return `${html}</div></details>`;
    }

    /** Gewählten Wert verwerfen, sobald Home Assistant ihn meldet (oder die Frist abgelaufen ist). */
    _mtAbgleichen(s) {
      const zahl = parseFloat(s.state);
      if (this._mt !== null && !this._mtUhr && Number.isFinite(zahl) && Math.abs(zahl - this._mt) < 1e-6) {
        this._mt = null;
        clearTimeout(this._mtFrist);
        this._mtFrist = null;
      }
    }

    _messtempHtml() {
      const s = this._zustand(MESSTEMP);
      const name = this._cfg.titel || "Mess-Solltemperatur";
      if (!s) {
        return `<ha-card class="kachel"><div class="leer">${esc(name)}: nicht gefunden – ist peBs Hausanalyse Live eingerichtet?</div></ha-card>`;
      }
      this._mtAbgleichen(s);
      const a = s.attributes || {};
      const einheit = a.unit_of_measurement || "°C";
      const zahl = parseFloat(s.state);
      const istZahl = Number.isFinite(zahl);
      const wert = this._mt !== null ? this._mt : istZahl ? zahl : null;
      const anzeige = istZahl ? `${zahlDe(zahl, 1, 1)} ${einheit}` : s.state === "unavailable" ? "nicht verfügbar" : "unbekannt";
      const offen = this._istOffen("mt_hilfe", false);
      const min = a.min !== undefined && Number.isFinite(Number(a.min)) ? Number(a.min) : -Infinity;
      const max = a.max !== undefined && Number.isFinite(Number(a.max)) ? Number(a.max) : Infinity;
      const aus = wert === null;
      let html = `<ha-card class="kachel"><div class="mt-kopf">`
        + `<button class="mt-symbol" data-aktion="mt_info" title="Verlauf und Details"><ha-icon icon="${esc(this._cfg.icon || a.icon || "mdi:thermometer-check")}"></ha-icon></button>`
        + `<div class="mt-text"><div class="mt-name" data-aktion="mt_info">${esc(name)}</div>`
        + `<div class="mt-wert"><span>${esc(anzeige)}</span>`
        + `<button class="frage${offen ? " an" : ""}" data-aktion="mt_hilfe" aria-expanded="${offen}" aria-label="Erklärung ${offen ? "zuklappen" : "aufklappen"}" title="Was bewirkt das?">`
        + `<ha-icon icon="${offen ? "mdi:help-circle" : "mdi:help-circle-outline"}"></ha-icon></button></div></div></div>`;
      if (offen) html += `<div class="mt-hilfe">${messtempHilfe(a)}</div>`;
      html += `<div class="mt-steuer">`
        + `<button data-aktion="mt_stufe" data-wert="-1" title="Niedriger"${aus || wert <= min ? " disabled" : ""}><ha-icon icon="mdi:minus"></ha-icon></button>`
        + `<span class="mt-zahl">${aus ? "–" : `${esc(zahlDe(wert))} ${esc(einheit)}`}</span>`
        + `<button data-aktion="mt_stufe" data-wert="1" title="Höher"${aus || wert >= max ? " disabled" : ""}><ha-icon icon="mdi:plus"></ha-icon></button>`
        + `</div></ha-card>`;
      return html;
    }

    /** − / +: Wert sofort zeigen, erst nach einer kurzen Pause an Home Assistant senden (mehrmals tippen = ein Aufruf). */
    _mtStufe(richtung) {
      const s = this._zustand(MESSTEMP);
      if (!s || !this._hass) return;
      const basis = this._mt !== null ? this._mt : parseFloat(s.state);
      if (!Number.isFinite(basis)) return;
      const neu = stufe(basis, richtung, s.attributes || {});
      if (neu === basis) return;
      this._mt = neu;
      clearTimeout(this._mtFrist);
      this._mtFrist = null;
      clearTimeout(this._mtUhr);
      this._mtUhr = setTimeout(() => this._mtSenden(), 700);
      this._zeichnen();
    }

    async _mtSenden() {
      this._mtUhr = null;
      const wert = this._mt;
      if (wert === null || !this._hass) return;
      try {
        await this._hass.callService("number", "set_value", { entity_id: MESSTEMP, value: wert });
      } catch (err) {
        this._mt = null;
        this._zeichnen();
        // eslint-disable-next-line no-alert
        alert(`Fehler: ${err && err.message ? err.message : err}`);
        return;
      }
      // bis Home Assistant den neuen Wert meldet, den gewählten zeigen – höchstens 8 Sekunden
      this._mtFrist = setTimeout(() => {
        this._mtFrist = null;
        if (this._mt === wert && !this._mtUhr) {
          this._mt = null;
          this._zeichnen();
        }
      }, 8000);
      this._zeichnen();
    }

    async _verbinden() {
      const root = this.shadowRoot;
      root.querySelectorAll("svg[data-cop]").forEach((svg) => {
        const punkte = copPunkte(this._copVerlauf);
        const { L, R, B, n } = JSON.parse(svg.dataset.cop);
        const zeigen = (ev) => {
          const r = svg.getBoundingClientRect();
          const i = Math.max(0, Math.min(n - 1, Math.floor(((ev.clientX - r.left) / r.width * B - L) / ((B - L - R) / n))));
          const p = punkte[i];
          if (!p) return;
          const x = L + (i + 0.5) * (B - L - R) / n;
          const faden = svg.querySelector(".faden");
          faden.setAttribute("x1", x);
          faden.setAttribute("x2", x);
          const teil = (name, w, e = "") => (w === null ? "" : `${name} ${zahlDe(w, 1)}${e}`);
          svg.parentElement.querySelector(".cop-wert").textContent = [
            `${p.zeit.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })} ${String(p.zeit.getHours()).padStart(2, "0")}–${String((p.zeit.getHours() + 1) % 24).padStart(2, "0")} Uhr`,
            teil("Heizen", p.heizen), teil("Warmwasser", p.ww), p.heizen === null && p.ww === null ? "aus" : "",
            teil("Vorlauf", p.vorlauf, " °C"), teil("außen", p.aussen, " °C")].filter(Boolean).join(" · ");
        };
        svg.addEventListener("pointermove", zeigen);
        svg.addEventListener("pointerdown", zeigen);
      });
      root.querySelectorAll("input[data-typenschild]").forEach((eingabe) => {
        eingabe.addEventListener("change", () => {
          const datei = eingabe.files && eingabe.files[0];
          if (datei) this._typenschildHochladen(eingabe.dataset.typenschild, datei);
        });
      });
      root.querySelectorAll("textarea[data-entwurf], input[data-feld]").forEach((t) => {
        t.addEventListener("input", () => this._entwuerfe.set(t.dataset.entwurf || `${t.dataset.k}|${t.dataset.feld}`, t.value));
        t.addEventListener("blur", () => {
          // erst nach einem Klick auf „Notiz speichern“ & Co. neu zeichnen, sonst ginge der Klick ins Leere
          setTimeout(() => {
            if (this._spaeter && !this._tippt()) {
              this._spaeter = false;
              this._zeichnen();
            }
          }, 400);
        });
      });
      // Rückfragen: Entwurf und Zeitpunkt über das Neuzeichnen hinweg behalten
      root.querySelectorAll("textarea[data-rf]").forEach((t) => {
        t.addEventListener("input", () => { (this._rfEntwurf[t.dataset.rf] ||= {}).text = t.value; });
        t.addEventListener("blur", () => {
          setTimeout(() => {
            if (this._spaeter && !this._tippt()) {
              this._spaeter = false;
              this._zeichnen();
            }
          }, 400);
        });
      });
      root.querySelectorAll("select[data-rf-wann]").forEach((sel) => {
        sel.addEventListener("change", () => { (this._rfEntwurf[sel.dataset.rfWann] ||= {}).wann = sel.value; });
      });
      // Befunde abhaken (ab 1.24.0): Stand wählen
      this._hWahlAnbinden(root);
      root.querySelectorAll("details[data-k]").forEach((d) => {
        d.addEventListener("toggle", () => {
          this._offen.set(d.dataset.k, d.open);
          if (d.dataset.k === "verlauf" && d.open && !this._verlauf) this._verlaufLaden(VERLAUF_TAGE[0]);
          // ohne IntersectionObserver: neue Antworten beim Aufklappen als gelesen prüfen (sonst merkt er es selbst)
          if (d.open && typeof IntersectionObserver !== "function") setTimeout(() => this._gelesenPruefen(), 60);
        });
      });
      // Fragefeld nur nach einem Tipp auf „Rückfrage an Claude“ fokussieren – nicht, wenn es beim Neuzeichnen offen ist
      root.querySelectorAll("details.rueckfrage > summary").forEach((sum) => {
        sum.addEventListener("click", () => setTimeout(() => {
          const d = sum.parentElement;
          const t = d && d.open ? d.querySelector("textarea") : null;
          if (t) t.focus();
        }, 60));
      });
      root.querySelectorAll("[data-aktion]").forEach((el) => {
        el.addEventListener("click", async (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const aktion = el.dataset.aktion;
          if (aktion === "berater") { await this._zumBerater(el.dataset.gruppe, el.dataset.id); return; } // ab 1.27.0
          if (aktion.startsWith("rf_")) {
            await this._rfAktion(el, aktion);
            return;
          }
          if (aktion.startsWith("h-")) {
            await this._hAktion(el, aktion);
            return;
          }
          if (aktion === "analysieren") {
            // Animierter Knopf: ⟳ dreht sich, bis die Analyse fertig ist, danach ✓ bzw. ⚠
            await PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(el,
              async () => (await this._dienst("analysieren")) || this._letzterFehler || false,
              { laeuft: "Wird analysiert …", ok: "Analysiert", fehler: "Nicht analysiert" });
          } else if (aktion === "geraet_speichern") {
            const kasten = el.closest("details.geraet");
            const daten = { geraet: el.dataset.geraet };
            (kasten ? kasten.querySelectorAll("[data-feld]") : []).forEach((f) => { daten[f.dataset.feld] = f.value.trim(); });
            for (const z of ["etikett_kwh", "baujahr"]) {
              if (z in daten) {
                const n = parseFloat(String(daten[z]).replace(/\./g, z === "baujahr" ? "" : ".").replace(",", "."));
                daten[z] = Number.isFinite(n) ? n : 0;
              }
            }
            // Der Knopf zeigt „Wird gespeichert …“, dann „✓ Gespeichert“ oder „✗ Nicht gespeichert“ mit Grund
            await this._sp.speichern(el, async () => {
              this._letzterFehler = "";
              if (!(await this._dienst("geraet_angaben", daten, true))) return this._letzterFehler || false;
              for (const s of [...this._entwuerfe.keys()]) if (s.startsWith(`g|${el.dataset.geraet}|`)) this._entwuerfe.delete(s);
              this._meldung(el.dataset.geraet, "Gerätedaten gespeichert.", 15000);
              return true;
            });
          } else if (aktion === "geraet_ausblenden" || aktion === "geraet_einblenden") {
            el.disabled = true;
            await this._geraetAusblenden(el.dataset.geraet, el.dataset.name, aktion === "geraet_einblenden");
            el.disabled = false;
          } else if (aktion === "verlauf_laden") {
            const laden = async () => {
              await this._verlaufLaden(Number(el.dataset.wert) || VERLAUF_TAGE[0]);
              return this._verlaufFehler || true;
            };
            // ⟳ im Verlauf: animierter Knopf („Ältere laden“ ohne)
            if (el.hasAttribute("data-pebs-ak")) await PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(el, laden);
            else await laden();
          } else if (aktion === "verlauf_filter") {
            this._nurBeendet = el.dataset.wert === "beendet";
            this._zeichnen();
          } else if (aktion === "mt_hilfe") {
            this._offen.set("mt_hilfe", !this._istOffen("mt_hilfe", false));
            this._zeichnen();
          } else if (aktion === "mt_stufe") {
            this._mtStufe(Number(el.dataset.wert) || 0);
          } else if (aktion === "mt_info") {
            this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: MESSTEMP }, bubbles: true, composed: true }));
          } else if (aktion === "messung") {
            const wert = el.dataset.wert;
            // eslint-disable-next-line no-alert
            if (RUECKFRAGE[wert] && !confirm(RUECKFRAGE[wert])) return;
            el.disabled = true;
            await this._dienst("messung", { aktion: wert });
            el.disabled = false;
          }
        });
      });
      this._gelesenPruefen();
      const ziele = root.querySelectorAll(".anleitung[data-markdown]");
      if (ziele.length) {
        const s = this._zustand(MESSUNG);
        const attr = (s && s.attributes) || {};
        const bereit = await markdownBereit();
        ziele.forEach((ziel) => {
          const text = attr[ziel.dataset.markdown] || "";
          if (bereit) {
            const md = document.createElement("ha-markdown");
            md.breaks = true;
            md.content = text;
            ziel.replaceChildren(md);
          } else {
            ziel.innerHTML = miniMarkdown(text);
          }
        });
      }
    }
  }

  class HausanalyseKarteEditor extends HTMLElement {
    setConfig(config) {
      this._cfg = { ...config };
      this._zeichnen();
    }

    set hass(hass) {
      this._hass = hass;
      if (this._form) this._form.hass = hass;
    }

    _zeichnen() {
      if (!this._form) {
        this._form = document.createElement("ha-form");
        this._form.computeLabel = (s) => ({
          titel: "Titel",
          bereiche: "Nur diese Bereiche (leer = alle)",
          nur_auffaellig: "Nur Bereiche mit Hinweisen zeigen",
          verlauf: "Verlauf der Befunde anzeigen",
          messung: "Heizkörper-Messung anzeigen",
          nur_messung: "Nur die Heizkörper-Messung zeigen",
          nur_messtemperatur: "Nur die Mess-Solltemperatur zeigen (Kachel mit Erklärung hinter „?“)",
          rueckfragen: "Rückfragen an Claude oben anzeigen",
        })[s.name] || s.name;
        this._form.addEventListener("value-changed", (ev) => {
          this._cfg = { ...this._cfg, ...ev.detail.value };
          this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._cfg }, bubbles: true, composed: true }));
        });
        this.appendChild(this._form);
      }
      this._form.schema = [
        { name: "titel", selector: { text: {} } },
        {
          name: "bereiche",
          selector: {
            select: {
              multiple: true,
              options: [
                { value: "waermepumpe", label: "Wärmepumpe" },
                { value: "heizung", label: "Räume & Heizkörper" },
                { value: "strom", label: "Strom & Verbrauch" },
                { value: "pv", label: "PV & Akku" },
                { value: "mobilitaet", label: "Wallbox & E-Auto" },
                { value: "geraete", label: "Haushaltsgeräte" },
                { value: "licht", label: "Licht" },
                { value: "fenster", label: "Fenster & Lüften" },
                { value: "messwerte", label: "Messwerte & Sensoren" },
                { value: "messung", label: "Heizkörper-Messung" },
              ],
            },
          },
        },
        { name: "nur_auffaellig", selector: { boolean: {} } },
        { name: "verlauf", selector: { boolean: {} } },
        { name: "messung", selector: { boolean: {} } },
        { name: "nur_messung", selector: { boolean: {} } },
        { name: "nur_messtemperatur", selector: { boolean: {} } },
        { name: "rueckfragen", selector: { boolean: {} } },
      ];
      this._form.data = this._cfg;
      if (this._hass) this._form.hass = this._hass;
    }
  }

  if (!customElements.get(TYP)) customElements.define(TYP, HausanalyseKarte);
  if (!customElements.get(`${TYP}-editor`)) customElements.define(`${TYP}-editor`, HausanalyseKarteEditor);
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === TYP)) {
    window.customCards.push({
      type: TYP,
      name: "peBs Hausanalyse",
      description: "Status, Befunde mit Kosten, Begründung und Tipp, Kennzahlen, Verlauf, Rückfragen an Claude und die geführte Heizkörper-Messung der peBs Hausanalyse Live.",
      preview: false,
      documentationURL: "https://github.com/bryce2071/peBs-ha-live-hausanalysen",
    });
  }
  globalThis.hausanalyseKarte = {
    ordnen, miniMarkdown, esc, RANG, wertungVon, symbolHtml, datumKurz, seitText, wissenHtml, statusWahl, statusText, verlaufGruppen, zeitraumText, antwortText, zahlDe, stufe, messtempHilfe, ausblendenFrage,
    bezugKey, befundBereich, istNeu, wannOptionen, zeitText, copPunkte, copTage, HausanalyseKarte,
    befundStand, antwortWort, statusWahl, tagText,
  };
  console.info(`%c HAUSANALYSE-KARTE %c ${VERSION} `, "color:#fff;background:#43a047", "color:#43a047");
})();
