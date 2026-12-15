# TradeTrend

Depot-Auswertung als reine Browser-App (`index.html`, GitHub Pages).

- CSV-Upload mit Duplikatprüfung über `transaction_id`, Daten bleiben lokal im Browser (IndexedDB)
- Auswertungen mit Diagrammen: Übersicht, Depot, Erträge, Ausgaben & Kosten, Transaktionen
- **Freibetrag-Rechner:** Je Position wird berechnet, wie viel (FIFO) verkauft werden muss, um den Freistellungsauftrag auszuschöpfen – inkl. Abgeltungsteuer, Soli, Kirchensteuer und Teilfreistellung

## Automatische Kurse

Der Browser darf Finanzportale nicht direkt abfragen (CORS). Deshalb holt eine GitHub Action
(`.github/workflows/update-prices.yml`, werktags und bei Änderung von `data/isins.txt`) die Kurse
über `scripts/fetch-prices.mjs` und schreibt sie nach `data/prices.json`. Die App liest diese Datei.

1. In der App im Reiter „Freibetrag-Rechner“ auf „ISIN-Liste laden“ klicken
2. Inhalt in `data/isins.txt` einfügen und committen
3. Die Action läuft automatisch (oder manuell unter *Actions → Kurse aktualisieren → Run workflow*)

Fehlende Kurse lassen sich im Rechner manuell eintragen.

## Hinweise

Die Steuerberechnung ist eine Näherung (FIFO aus der CSV, keine Kapitalmaßnahmen, keine Gebühren,
keine Vorabpauschale) und keine Steuerberatung.
