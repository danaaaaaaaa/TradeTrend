# Eingebundene Bibliotheken (lokal, ohne CDN)

Alle Dateien werden von der App selbst ausgeliefert. Die Sicherheitsrichtlinie (CSP) erlaubt keine fremden Server.
`SHA256SUMS` enthält die Prüfsummen; Kontrolle mit `cd vendor && sha256sum -c SHA256SUMS`.

| Ordner | Paket | Version | Lizenz |
|---|---|---|---|
| chart | chart.js | 4.6.4 | MIT |
| pdfjs | pdfjs-dist | 6.5.438 | Apache-2.0 |
| tesseract | tesseract.js | 7.0.0 | Apache-2.0 |
| tesseract/core | tesseract.js-core | 7.0.0 | Apache-2.0 |
| tesseract/lang | @tesseract.js-data/deu (4.0.0_best_int) | 1.0.0 | Apache-2.0 |

Aktualisieren: Pakete per `npm install` holen, die genannten Dateien hierher kopieren, `SHA256SUMS` neu erzeugen.
