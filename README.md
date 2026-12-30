# TradeTrend

Depot-Auswertung als reine Browser-App (GitHub Pages, ES-Module unter `js/`, Bibliotheken lokal unter `vendor/`).

- **Passwortschutz:** Beim ersten Start wird ein Passwort festgelegt (mind. 10 Zeichen). Alle Konten liegen verschlüsselt im Browser (AES-256-GCM, Schlüssel per PBKDF2-SHA256 mit 600.000 Iterationen). Das Passwort wird nirgends gespeichert und kann **nicht wiederhergestellt** werden. Automatische Sperre nach 15 Minuten Inaktivität; ein Neuladen (F5) im selben Tab fragt das Passwort nicht erneut ab, solange die Sitzung nicht abgelaufen ist (der nicht auslesbare Schlüssel liegt dafür im Browser-Speicher; beim Sperren, Zeitablauf oder Schließen des Tabs ist er weg), Bremse bei Fehlversuchen, Passwort änderbar.
- **Mehrere Konten:** Startseite mit Kontenkarten (Gesamtvermögen, Portfolio, Cash), Konten anlegen/umbenennen/löschen, Gesamtansicht „Alle Konten“ (nur Ansicht), verschlüsseltes Backup (Export/Import).
- **Datenquellen je Konto:** Ein gemeinsames Ablagefeld (Drag & Drop oder Klick): PDF, CSV und JSON-Backup werden automatisch erkannt. Duplikate werden erkannt (CSV: `transaction_id`; PDF: Datei-Hash und aus dem Inhalt abgeleiteter Schlüssel). Jeder Import ist im Protokoll aufgeführt und lässt sich rückgängig machen.
- **PDF-Import:** Mehrfachauswahl (ca. 200 Dokumente), Textebene per pdf.js, bei Scans/Bildern OCR (Tesseract, lokal). Erkannt werden Sammelabrechnungen/Sparpläne, Wertpapierabrechnungen, Ertragsabrechnungen und Kontoauszüge (auch mehrzeilige Buchungen wie bei C24; mit Summenprüfung Anfangs-/Endsaldo, fehlende Vorzeichen aus dem OCR werden darüber korrigiert). Nicht Erkanntes wird gemeldet, nicht still ignoriert. Nur Sammelabrechnungen sind mit einem echten Beispiel getestet, die übrigen Formate sind allgemeine Heuristiken – Warnungen im Import-Protokoll beachten.
- **Girokonten:** Kontoauszugs-Buchungen werden Zahlungsempfängern/-absendern zugeordnet (z. B. „REWE Richrath SM G“ → „REWE“) und automatisch kategorisiert. Im Reiter „Konto“ lässt sich die Kategorie je Empfänger ändern (bleibt gespeichert). Umbuchungen zwischen eigenen Konten/Sparfächern werden aus Einnahmen/Ausgaben herausgerechnet.
- **Wiederkehrende Zahlungen:** Erkennt Verträge, Abos, Gehalt und Daueraufträge (monatlich, vierteljährlich, jährlich), zeigt feste Ein- und Ausgänge getrennt oder zusammen, eine Monatsmatrix der letzten 12 Monate und Auffälligkeiten (ausgefallene Zahlungen, vermutlich beendete Verträge, geänderte Beträge). Monate ohne hochgeladene Auszüge zählen nicht als Ausfall.
- **Passende Reiter:** Die App erkennt, ob ein Konto Depot, Girokonto oder beides ist, und blendet nicht passende oder leere Reiter aus.
- Alles läuft lokal: strikte Content-Security-Policy (keine Fremdserver, keine Inline-Skripte/-Styles), Daten verlassen den Browser nicht.
- Auswertungen mit Diagrammen: Übersicht, Depot, Erträge, Ausgaben & Kosten, Transaktionen
- **Depotverlauf (nur Vergangenheit):** Depotwert vs. Einstand, unrealisierter Gewinn und Wert je Position im Zeitverlauf (Reiter „Depot“)
- **Freibetrag-Rechner:** Je Position wird berechnet, wie viel (FIFO) verkauft werden muss, um den Freistellungsauftrag auszuschöpfen – inkl. Abgeltungsteuer, Soli, Kirchensteuer und Teilfreistellung
- **Einstand je Stück und Sortierung:** Depot- und Steuertabelle zeigen den Einstand je Stück (Gesamteinstand / Stückzahl, inkl. durch Fusionen übertragener Stücke); die Positionstabelle im Freibetrag-Rechner lässt sich per Klick auf die Überschriften auf-/absteigend sortieren (z. B. nach unrealisiertem Gewinn); Layout nutzt die volle Bildschirmbreite; unrealisierter Gewinn auch in Prozent
- **Besteuerte Fondsfusion:** Bucht der Broker zur Fusion Steuer (CASH/MERGER mit Steuerbetrag), wird sie wie Verkauf der alten und Kauf der neuen Stücke zum Marktwert behandelt (realisierter Gewinn, neuer Einstand = Marktwert, wie im Trade-Republic-Depot). Ohne Steuerbuchung bleibt der Tausch steuerneutral mit übernommenem Einstand.
- **Design Liquid Glass (weiß/hellblau, dunkel anthrazit, kein Violett):** transparente Glasflächen mit Unschärfe, feinen Lichtkanten und weichem Farbverlauf im Hintergrund (hell und dunkel); bei fehlender Unterstützung oder reduzierter Transparenz deckende Flächen.
- **Doppelte Buchungen:** Eine Hinweisleiste unter der Kopfzeile meldet Buchungen mit gleichem Datum, Betrag, Empfänger und Verwendungszweck (Quelle und „verschiedene Importe“ werden gezeigt). Pro Gruppe: „Doppelte löschen“ (eine bleibt) oder „Ist korrekt“ (Hinweis ausblenden).
- **Reiter Kategorien:** Kategorien, Empfänger-/Verwendungszweck-Zuordnung und Projekt-Auswertung an einem Ort. „Buchungen hinzufügen“ listet alle noch nicht zugeordneten Buchungen mit Suche (ODER mit Komma, „-begriff“ schließt aus, ca. 25 Suchvorschläge von Baustoffen und Möbeln bis Streaming, Versicherungen, Mobilität und Lebensmittel), Datum-/Betragsfilter und Einzelauswahl; optional werden alle Buchungen desselben Empfängers/Absenders oder mit ähnlichem Verwendungszweck mit übernommen (auch für künftige Importe). Eine Buchung kann mehreren Kategorien angehören; die Diagramme „Ausgaben nach Kategorie“ zählen weiter nur die Hauptkategorie. Die Auswertung zeigt Kosten, Erstattungen, Monatsverlauf, Anteile je Empfänger und exportiert als CSV (z. B. Renovierungskosten). In der Transaktionsliste zeigt eine Spalte alle Kategorien einer Buchung.
- **Töpfe (Reiter Feste Zahlungen):** Töpfe füllen sich automatisch: regelmäßige Zahlungen werden anhand von Empfänger und Verwendungszweck erkannt (Miete, Nebenkosten, Strom/Gas, Internet, Versicherungen, Abos, Fitness, Sparen, Gehalt u. a.). Steht bei einer Kreditrate „Zinsen: … Tilgung: …“ im Verwendungszweck, entstehen je Kredit drei Töpfe: Gesamtzahlung, Zins, Tilgung (Anteile je Monat). Die Automatik lässt sich je Zahlung überschreiben oder mit „Kein Topf“ abschalten; eigene Zuordnung per Spalte „Topf“ geht weiterhin. Je Topf: Summe bisher, Anzahl, Zeitraum, aktueller Monatsbetrag und ein kumuliertes Diagramm.
- **Keine Seitenwechsel:** Alle Tabellen zeigen sämtliche Zeilen (lange Detaillisten scrollen mit fester Kopfzeile). Bei den Transaktionen steht die Summenzeile oberhalb der Liste (Suche und Sortierung bleiben).
- **Prozentanteile:** Alle Kuchendiagramme zeigen die Anteile in Prozent (auf den Segmenten ab 4 %, in der Legende und im Tooltip).
- **Aufteilung nach Anlageklasse und Index (Reiter Depot):** Kuchendiagramme des aktuellen Marktwerts. ETFs verschiedener Anbieter auf denselben Index (z. B. MSCI World von Amundi, Xtrackers, iShares) werden zusammengefasst; die Erkennung läuft über den Namen, in der Tabelle „Zuordnung zu Indizes“ lässt sie sich je Position überschreiben.
- **Vorabpauschale beim Verkauf (optional, Standard aus, Schalter im Freibetrag-Rechner):** Früher versteuerte Vorabpauschalen (Zufluss am 2. Januar des Folgejahres) werden bei Fonds vom Verkaufsgewinn abgezogen, im Verkaufsplan, in der Steuertabelle (Spalte „abzgl. Vorabpauschale“) und in der Freibetrag-Schätzung. Die CSV nennt nur die abgeführte Steuer, nicht die Bemessungsgrundlage; der Betrag wird deshalb wie die Vorabpauschale selbst berechnet (geschätzt).
- **Kurs überschreiben:** Kurse kommen automatisch aus der Online-Quelle, lassen sich aber in der Depot- und der Steuer-Tabelle jederzeit mit einem eigenen Kurs überschreiben (zeigt dann den Online-Kurs zum Vergleich); „zurücksetzen“ oder ein leeres Feld stellt den Online-Kurs wieder her.
- **Diagramme mit Zeitraum:** Jedes Diagramm hat einen eigenen Umschalter Woche / Monat / Jahr / Gesamt (aktuelle Woche Mo–So, aktueller Monat, aktuelles Jahr); Woche und Monat zeigen Tageswerte, die Auswahl wird je Konto gespeichert.
- **Datenstand:** Oben rechts steht das Datum der neuesten Buchung mit Alter (grün bis 7 Tage, gelb bis 31 Tage, sonst rot); der Tooltip nennt Depot/CSV und Kontoauszüge getrennt.
- **Kategorien im Überblick (Reiter Konto):** je Kategorie aufklappbar mit Empfängern/Absendern und allen Buchungen; Zuordnung jederzeit änderbar, eigene Kategorien umbenennen oder löschen.

## Automatische Kurse

Der Browser darf Finanzportale nicht direkt abfragen (CORS). Deshalb holt eine GitHub Action
(`.github/workflows/update-prices.yml`, werktags und bei Änderung von `data/isins.txt`) die Kurse
über `scripts/fetch-prices.mjs` und schreibt aktuelle Kurse nach `data/prices.json` und Wochenverläufe nach `data/history.json`. Die App liest diese Dateien.

1. In der App im Reiter „Freibetrag-Rechner“ auf „ISIN-Liste laden“ klicken (enthält auch bereits verkaufte Positionen, die der Depotverlauf braucht)
2. Inhalt in `data/isins.txt` einfügen und committen
3. Die Action läuft automatisch (oder manuell unter *Actions → Kurse aktualisieren → Run workflow*)

Fehlende Kurse lassen sich im Rechner manuell eintragen.

## Hinweise

Die Steuerberechnung ist eine Näherung (FIFO aus der CSV, keine Kapitalmaßnahmen, keine Gebühren,
keine Vorabpauschale) und keine Steuerberatung.

## Sicherheit

- Strikte CSP (Meta-Tag + Service Worker `sw.js` für alle Dateien inkl. Worker), `nosniff`, `no-referrer`, kein Framing.
- Alle Bibliotheken liegen unter `vendor/` (Prüfsummen in `vendor/SHA256SUMS`, Quellen in `vendor/README.md`); kein CDN.
- Ausgaben werden HTML-escaped, CSV-Export schützt vor Formel-Injection, Dateigrößen und Backup-Struktur werden geprüft.
- **Das Repository ist öffentlich:** `data/isins.txt`, `data/prices.json` und `data/history.json` zeigen, welche Wertpapiere du hältst. Wer das nicht möchte, nutzt ein privates Repository oder trägt Kurse manuell ein.
- Tests: `node tests/parse.test.mjs` (PDF-Auswertung), `node tests/recurring.test.mjs` (wiederkehrende Zahlungen).


## Konto- und Depot-Auswertung (Ergänzungen)

- **Kontostandprüfung**: Bei jedem Kontoauszug wird Anfangssaldo + Buchungen mit dem ausgewiesenen Schlusssaldo verglichen. Bei Abweichung zeigt der Reiter Konto den Zeitraum, in dem Buchungen fehlen müssen, und den Fehlbetrag; zusätzlich werden Lücken zwischen aufeinanderfolgenden Auszügen erkannt.
- **Empfänger/Absender**: Klick auf den Namen zeigt alle Einzelbuchungen (mit Summenzeile). Kategorien lassen sich einzeln, per Mehrfachauswahl und mit eigenen Kategorien zuweisen.
- **Verwendungszwecke**: Häufige Begriffe (ab 3 Buchungen, z. B. „Umbuchung“) werden automatisch ausgewertet und kategorisiert; die Zuordnung ist änderbar.
- **Summenzeilen** unter gefilterten Tabellen.
- **Depot**: Spalten Kurs, Marktwert, unrealisierter/realisierter Gewinn. Aktuelle Kurse kommen nur über die GitHub Action (ISINs in `data/isins.txt`); fehlt ein Kurs, wird gewarnt und kann ein Kurs manuell eingetragen werden.

## Kombinierter Filter und Kuchendiagramme

- Der Bereich **Filter** (über den Reitern) kombiniert Zeitraum (von/bis), Richtung, Betragsspanne, Text (Komma = ODER, `-` schließt aus), Kategorien und Buchungsarten. Der Zeitraum gilt immer zusätzlich; die übrigen Bedingungen lassen sich mit **UND** oder **ODER** verknüpfen. Der Filter wirkt auf alle Reiter außer der Positionstabelle im Depot.
- Im Reiter Konto zeigen Kuchendiagramme den Anteil der größten Empfänger (Ausgaben) und Absender (Eingänge).
- **Gespeicherte Suchen**: Der aktuelle Filter (inkl. Zeitraum-Auswahl) lässt sich unter einem Namen in einem von 12 Plätzen speichern, über die Auswahlliste wieder laden und löschen. Gleicher Name überschreibt den Platz. Die Suchen gehören zum Konto und liegen verschlüsselt im Tresor (auch im Backup).
- Der Filter trennt **Name (Empfänger/Absender)** und **Verwendungszweck**. Im Namensfeld lassen sich mehrere Namen als Chips hinzufügen (Enter oder Auswahl aus der Vorschlagsliste); Buchungen jedes dieser Namen werden angezeigt.
- **Filter**: Verwendungszwecke (und Namen mit `-` davor) lassen sich ausschließen; Ausschlüsse gelten immer, auch bei ODER.
- **Zinsen** werden im Reiter Konto als eigene Kategorie, Kennzahl (Zinserträge/Zinsaufwand) und Liste mit Summe ausgewiesen.
- **Verlusttöpfe**: Die Verkaufssimulation verrechnet zuerst die Verlusttöpfe des laufenden Jahres (Aktienverluste nur mit Aktiengewinnen, allgemeine Verluste mit allem, plus eingetragene Verlustvorträge) und danach den Restfreibetrag. Der Sparer-Pauschbetrag wird je Jahr berücksichtigt (bis 2022 801 €, danach 1.000 €).
- **Kursabruf**: `data/isins.txt` akzeptiert `ISIN TICKER  # Name`. Findet Yahoo eine ISIN nicht, kann der Ticker (Format `ISIN TICKER`, den Ticker bei Yahoo Finance nachschlagen) dahinter ergänzt werden; ein Name im Kommentar dient als Ersatzsuche. `data/prices.json` enthält `listed` und `errors`, sodass die App den Grund eines fehlenden Kurses anzeigt.
- **Trade-Republic-Abgleich**: Zuteilungen ohne Betrag (z. B. Staking-Prämien) erhalten den Kurs als Einstand; Bezugsrechte aus Kapitalmaßnahmen (Kategorie CORPORATE_ACTION) ohne Geldfluss den Einstand 0, sodass der wertlose Verfall keinen Verlust erzeugt; IPO-/außerbörsliche Käufe auf zwei Zeilen werden zusammengeführt und nicht doppelt gezählt. Im Freibetrag-Rechner werden Vorabpauschale-Buchungen (PRE_DETERMINED_TAX_BASE) angezeigt und die gezahlte Steuer wird für 0/8/9 % Kirchensteuer gegen die erwarteten Erträge abgeglichen.
- **Zinssteuer-Korrekturen** (`INTEREST_PAYMENT` mit Betrag 0 und positiver Steuer, Text „Interest tax correction for <Monat> <Jahr> Payout") werden als Steuererstattung dem Jahr der ursprünglichen Auszahlung zugerechnet. Steuersummen in den Kennzahlen sind netto (Erstattungen mindern). Import akzeptiert auch Tab-getrennte Dateien und Datum im Format dd.mm.yyyy.
- **Diagnose-Auszug** (Reiter Daten): erzeugt einen Text nur mit Wertpapier-Buchungen (Datum, Art, Name, ISIN, Stück, Kurs, Betrag, Gebühr, Steuer, Herkunft CSV/PDF) – ohne IBAN, Gegenkonto, Verwendungszweck und Transaktions-IDs. Zur Fehlersuche, ohne vertrauliche Daten weiterzugeben.
- **Fondsfusionen und Tausch** (Kategorie CORPORATE_ACTION, Buchungsarten MERGER, TAX_EXCHANGE, TAX_EXCHANGE_CANCELLED): Stückzahl und Einstand wechseln von der alten zur neuen ISIN (Zeilen desselben Tages werden je ISIN saldiert, Stornos heben sich auf). Die alte ISIN gilt danach als geschlossen. IPO-Zeichnungen (IPO_SUBSCRIPTION) ergeben mit Gebühr und Rückzahlung den Einstand der zugeteilten Stücke.
- **Kursreihen-Plausibilität**: Weicht ein Verlaufskurs um mehr als Faktor 2 vom eigenen Handelskurs der letzten 60 Tage ab, wird er verworfen (vermutlich falscher Ticker bei Yahoo) und der eigene Kurs verwendet. Der ISIN-Export enthält nur offene Positionen. Für Fonds, die durch Fusion entstanden sind, nutzt die Vorabpauschale ersatzweise den Kurs der alten ISIN mal Umtauschverhältnis.
