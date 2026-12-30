/** Ein gemeinsames Ablagefeld für alle Dateiarten; die Ansicht erkennt PDF, CSV und JSON selbst */
const DROPZONE = `
  <div class="dz" role="button" tabindex="0" aria-label="Dateien hochladen">
    <div class="dz-title">Dateien hier ablegen</div>
    <div class="dz-sub">oder klicken zum Auswählen. Mehrere Dateien oder ganze Ordner, auch ca. 200 auf einmal.</div>
    <div class="dz-tags"><span>PDF: Kontoauszüge und Abrechnungen</span><span>CSV: Trade-Republic-Export</span><span>JSON: App-Backup</span></div>
  </div>`;

/** HTML-Gerüst der Konto-Ansicht (statisch, enthält keine Nutzerdaten) */
export const VIEW_HTML = `<header>
  <button id="btnBack" title="Zur Kontenübersicht">Zurück zu den Konten</button>
  <h1 id="accTitle" class="brand"></h1>
  <span id="stand" class="stand" hidden></span>
  <select id="period" title="Zeitraum"></select>
  <button class="primary" id="btnUpload">Dateien hochladen</button>
  <button id="btnTheme" title="Hell/Dunkel wechseln">Design</button>
  <button id="btnLock" title="App sperren">Sperren</button>
</header>
<div id="dupNote" class="dupbar" hidden></div>
<nav id="tabs">
  <button data-tab="overview" class="active">Übersicht</button>
  <button data-tab="depot">Depot</button>
  <button data-tab="income">Erträge</button>
  <button data-tab="tax">Freibetrag-Rechner</button>
  <button data-tab="bank">Konto</button>
  <button data-tab="cats">Kategorien</button>
  <button data-tab="recurring">Wiederkehrende Zahlungen</button>
  <button data-tab="spend">Ausgaben &amp; Kosten</button>
  <button data-tab="tx">Transaktionen</button>
  <button data-tab="data">Daten</button>
</nav>

<main>
  <details class="card mb filter" id="advFilter" hidden>
    <summary><span class="ftitle">Filter</span><span class="badge" id="filterState">aus</span></summary>
    <div class="fsec">
      <div class="fcol">
        <span class="flabel">Zeitraum</span>
        <div class="frow"><input type="date" id="fFrom" aria-label="Von"><span class="fsep">bis</span><input type="date" id="fTo" aria-label="Bis"></div>
      </div>
      <div class="fcol">
        <span class="flabel">Richtung</span>
        <div class="seg" id="fDirSeg"><label><input type="radio" name="fdir" value="all" checked><span>Alle</span></label><label><input type="radio" name="fdir" value="in"><span>Eingänge</span></label><label><input type="radio" name="fdir" value="out"><span>Ausgänge</span></label></div>
      </div>
      <div class="fcol">
        <span class="flabel">Betrag (€, absolut)</span>
        <div class="frow"><input type="number" id="fMin" min="0" step="0.01" placeholder="ab"><span class="fsep">–</span><input type="number" id="fMax" min="0" step="0.01" placeholder="bis"></div>
      </div>
    </div>
    <div class="fsec">
      <div class="fcol wide">
        <span class="flabel">Name (Empfänger / Absender) – mehrere möglich</span>
        <div class="chips" id="payeeChips"><input type="text" id="fPayeeIn" list="payeeList" placeholder="Namen eingeben, Enter zum Hinzufügen"></div>
        <datalist id="payeeList"></datalist>
      </div>
      <div class="fcol wide">
        <span class="flabel">Verwendungszweck – Begriffe mit Komma, „-“ schließt aus</span>
        <input type="text" id="fPurpose" placeholder="z. B. miete, rechnung, -storno">
        <span class="flabel">Verwendungszweck ausschließen</span>
        <input type="text" id="fPurposeEx" placeholder="z. B. umbuchung, storno">
      </div>
    </div>
    <div class="fsec">
      <div class="fcol wide"><span class="flabel">Kategorien</span><select id="fCats" multiple size="5"></select></div>
      <div class="fcol wide"><span class="flabel">Buchungsarten</span><select id="fTypes" multiple size="5"></select></div>
    </div>
    <div class="fsec foot">
      <div class="fcol">
        <span class="flabel">Bedingungen verknüpfen</span>
        <div class="seg" id="fModeSeg"><label><input type="radio" name="fmode" value="and" checked><span>UND</span></label><label><input type="radio" name="fmode" value="or"><span>ODER</span></label></div>
      </div>
      <div class="fcol grow">
        <span class="flabel">Gespeicherte Suchen</span>
        <div class="frow"><select id="fSlots" title="Gespeicherte Suchen"></select><input type="text" id="fSlotName" maxlength="40" placeholder="Name der Suche"><button id="fSave">Speichern</button><button id="fDel">Löschen</button></div>
      </div>
      <button id="fReset">Zurücksetzen</button>
    </div>
    <p class="note">Zeitraum gilt immer zusätzlich. Name, Verwendungszweck, Betrag, Richtung, Kategorie und Art werden mit UND (alle) oder ODER (mindestens eine) verknüpft. Mehrfachauswahl in Listen mit Strg/Cmd-Klick.</p>
  </details>
  <div id="empty" class="card" hidden>
    <h2>Willkommen</h2>
    <p class="muted">Lege Dateien ab, um die Auswertung zu starten. Die App erkennt selbst, ob es sich um PDF-Dokumente (Abrechnungen, Kontoauszüge), eine CSV-Datei oder ein Backup handelt.<br>Spätere Importe ergänzen nur neue Transaktionen – nichts wird doppelt gespeichert.</p>
    <div class="dzs">${DROPZONE}</div>
  </div>

  <!-- Übersicht -->
  <section class="tab active" id="tab-overview">
    <div class="grid kpis big" id="kpiNow"></div>
    <div class="grid kpis" id="kpiOverview"></div>
    <div class="grid charts">
      <div class="card"><h3>Kumulierte Netto-Einzahlungen &amp; Netto-Investition</h3><div class="chart"><canvas id="cCum"></canvas></div></div>
      <div class="card"><h3>Ein- &amp; Auszahlungen pro Monat</h3><div class="chart"><canvas id="cFlow"></canvas></div></div>
      <div class="card"><h3>Umsatz nach Transaktionstyp (Volumen)</h3><div class="chart"><canvas id="cTypes"></canvas></div></div>
      <div class="card"><h3>Aktivität: Transaktionen pro Monat</h3><div class="chart"><canvas id="cCount"></canvas></div></div>
    </div>
    <div class="card"><h3>Jahresübersicht</h3><div class="tbl-wrap" id="yearTable"></div></div>
  </section>

  <!-- Depot -->
  <section class="tab" id="tab-depot">
    <div class="card mb warnbox" id="priceWarn" hidden></div>
    <div class="grid kpis" id="kpiDepot"></div>
    <div class="grid kpis" id="kpiHist"></div>
    <div class="grid charts">
      <div class="card"><h3>Depotwert vs. Einstand (Vergangenheit)</h3><div class="chart"><canvas id="cHistVal"></canvas></div></div>
      <div class="card"><h3>Unrealisierter Gewinn/Verlust im Zeitverlauf</h3><div class="chart"><canvas id="cHistGain"></canvas></div></div>
      <div class="card"><h3>Wert je Position (gestapelt)</h3><div class="chart"><canvas id="cHistPos"></canvas></div></div>
    </div>
    <p id="histNote" class="note histnote"></p>
    <div class="grid charts">
      <div class="card"><h3>Top 10 Positionen (netto investiert)</h3><div class="chart"><canvas id="cTop"></canvas></div></div>
      <div class="card"><h3>Käufe &amp; Verkäufe pro Monat</h3><div class="chart"><canvas id="cBuySell"></canvas></div></div>
      <div class="card"><h3>Verteilung nach Anlageklasse (Käufe)</h3><div class="chart"><canvas id="cAsset"></canvas></div></div>
      <div class="card"><h3>Aktuelle Aufteilung nach Anlageklasse</h3><div class="chart"><canvas id="cAllocClass" data-norange></canvas></div></div>
      <div class="card"><h3>Aktuelle Aufteilung nach Index</h3><div class="chart"><canvas id="cAllocIndex" data-norange></canvas></div></div>
    </div>
    <div class="card"><h3>Zuordnung zu Indizes</h3><p class="note">ETFs desselben Index werden im Diagramm zusammengefasst. Die Erkennung läuft über den Namen; bei Bedarf kannst du den Index hier überschreiben (leer lassen = automatisch).</p><div id="indexTable" class="tbl-wrap"></div><datalist id="indexList"></datalist></div>
    <div class="card"><h3>Positionen</h3><div id="posTable"></div></div>
  </section>

  <!-- Erträge -->
  <section class="tab" id="tab-income">
    <div class="grid kpis" id="kpiIncome"></div>
    <div class="grid charts">
      <div class="card"><h3>Dividenden &amp; Zinsen pro Monat</h3><div class="chart"><canvas id="cInc"></canvas></div></div>
      <div class="card"><h3>Kumulierte Erträge</h3><div class="chart"><canvas id="cIncCum"></canvas></div></div>
      <div class="card"><h3>Top 10 Dividendenzahler</h3><div class="chart"><canvas id="cDivTop"></canvas></div></div>
    </div>
  </section>

  <!-- Freibetrag-Rechner -->
  <section class="tab" id="tab-tax">
    <div class="card mb">
      <h3>Einstellungen</h3>
      <div class="row">
        <label>Freistellungsauftrag (€)<br><input type="number" id="taxAllowance" min="0" step="1" value="1000"></label>
        <label>Bereits genutzt (€)<br><input type="number" id="taxUsed" min="0" step="0.01" value="0"></label>
        <label>Kirchensteuer<br>
          <select id="taxChurch"><option value="0">keine</option><option value="0.08">8 % (BY, BW)</option><option value="0.09">9 % (übrige)</option></select>
        </label>
        <label>Verlustvortrag Aktien (€)<br><input type="number" id="taxCarryStock" min="0" step="0.01" value="0"></label>
        <label>Verlustvortrag allgemein (€)<br><input type="number" id="taxCarryGeneral" min="0" step="0.01" value="0"></label>
        <label class="chk"><input type="checkbox" id="taxVorab"> Bereits versteuerte Vorabpauschale anrechnen (Abschätzung)</label>
        <label>Jahr für Schätzung<br><select id="taxYear"></select></label>
        <button id="btnUsedEstimate" title="Summe aus Dividenden und Zinsen des laufenden Jahres laut CSV, ohne Teilfreistellung">Genutzt aus CSV schätzen</button>
      </div>
      <p id="taxSummary" class="muted small mt"></p>
      <div id="usedBreakdown" class="tbl-wrap"></div>
    </div>
    <div class="card mb">
      <div class="row between">
        <h3 class="m0">Positionen: Verkauf bis zum Freibetrag (FIFO)</h3>
        <div class="row">
          <span id="priceInfo" class="muted small"></span>
          <button id="btnReloadPrices">Kurse neu laden</button>
          <button id="btnIsins" title="Datei für den automatischen Kursabruf (data/isins.txt im Repo)">ISIN-Liste laden</button>
        </div>
      </div>
      <p id="vorabNote" class="note mt"></p>
      <div class="tbl-wrap mt"><table id="taxTable"></table></div>
      <p class="note m0">
        Jede Zeile gilt für sich: Verkauft wird nur diese Position, sodass der verbleibende Freibetrag genau ausgeschöpft wird. Die Einstandskosten werden nach FIFO aus der CSV berechnet; Splits und andere Kapitalmaßnahmen sind nicht berücksichtigt. Teilfreistellung je Position wählbar (Standard: Aktie 0 %, Fonds 30 %). Kurse lassen sich in der Spalte „Kurs" überschreiben. Verrechnet wird in dieser Reihenfolge: Verlusttöpfe des laufenden Jahres (Aktienverluste nur mit Aktiengewinnen, allgemeine Verluste mit allem; inkl. eingetragenem Vortrag), dann der Restfreibetrag. Gebühren beim Verkauf und die Vorabpauschale bleiben unberücksichtigt. Keine Steuerberatung.
      </p>
    </div>
  </section>

  <!-- Konto (Kontoauszüge aus PDF) -->
  <section class="tab" id="tab-bank">
    <div class="card mb" id="balanceCheck" hidden></div>
    <div class="grid kpis" id="kpiBank"></div>
    <div class="grid charts">
      <div class="card"><h3>Eingänge &amp; Ausgänge pro Monat</h3><div class="chart"><canvas id="cBankFlow"></canvas></div></div>
      <div class="card"><h3>Kontostand-Verlauf (kumulierte Buchungen)</h3><div class="chart"><canvas id="cBankBal"></canvas></div></div>
      <div class="card"><h3>Top 10 Empfänger (Ausgaben)</h3><div class="chart"><canvas id="cPayees"></canvas></div></div>
      <div class="card"><h3>Top 10 Absender (Eingänge)</h3><div class="chart"><canvas id="cSenders"></canvas></div></div>
      <div class="card"><h3>Ausgaben nach Kategorie</h3><div class="chart"><canvas id="cCats"></canvas></div></div>
      <div class="card"><h3>Ausgaben je Empfänger (Anteil)</h3><div class="chart"><canvas id="cPiePayees"></canvas></div></div>
      <div class="card"><h3>Eingänge je Absender (Anteil)</h3><div class="chart"><canvas id="cPieSenders"></canvas></div></div>
    </div>
    <div class="card mt" id="interestCard" hidden></div>
  </section>

  <!-- Kategorien: Zuordnung, Mehrfachzuordnung, Projekt-Auswertung -->
  <section class="tab" id="tab-cats">
    <div class="card" id="catCard"><div class="row between"><h3 class="m0">Kategorien im Überblick</h3><span class="note m0">Klappe eine Kategorie auf: Empfänger/Absender und Buchungen. Mit „Buchungen hinzufügen“ ordnest du auch andere Buchungen zu, eine Buchung kann mehreren Kategorien angehören.</span></div><div id="catOverview" class="mt"></div></div>
    <div class="card mt" id="catAdd" hidden></div>
    <div class="card mt" id="payeeDetail" hidden></div>
    <div class="card mt" id="catAnalysis">
      <div class="row between"><h3 class="m0">Auswertung einer Kategorie / eines Projekts</h3>
        <span class="row"><select id="anaCat" title="Kategorie"></select><button id="anaExport">Als CSV exportieren</button></span></div>
      <p class="note">Alle Buchungen der Kategorie (inklusive der zusätzlich zugeordneten), z. B. für die Kosten einer Renovierung. Der Zeitraum richtet sich nach dem Filter oben.</p>
      <div class="grid kpis" id="anaKpi"></div>
      <div class="grid charts">
        <div class="card"><h3>Kosten pro Monat</h3><div class="chart"><canvas id="cCatMonth"></canvas></div></div>
        <div class="card"><h3>Anteile je Empfänger</h3><div class="chart"><canvas id="cCatPayees"></canvas></div></div>
      </div>
    </div>
    <div class="card mt"><div class="row between"><h3 class="m0">Empfänger &amp; Absender – Kategorien zuordnen</h3><select id="bankDir" title="Richtung"><option value="all">Eingänge und Ausgänge</option><option value="in">Nur Eingänge</option><option value="out">Nur Ausgänge</option></select></div><p class="note">Die Kategorie wird automatisch vorgeschlagen. Eine Änderung gilt für alle Buchungen mit diesem Namen und bleibt gespeichert.</p><div class="row bulk" id="bulkBar"><select id="bulkCat" title="Kategorie"></select><button id="btnBulk">Auswahl zuweisen</button><input id="newCat" type="text" maxlength="30" placeholder="Neue Kategorie"><button id="btnNewCat">Anlegen</button></div><div class="tbl-wrap" id="payeeTable"></div></div>
    <div class="card mt"><h3>Häufige Verwendungszwecke</h3><p class="note">Begriffe, die in mindestens drei Buchungen vorkommen (z. B. Umbuchung), werden automatisch ausgewertet. Eine Kategorie hier gilt für alle Buchungen mit diesem Begriff, sofern der Empfänger nicht selbst zugeordnet ist.</p><div class="tbl-wrap" id="purposeTable"></div></div>
  </section>

  <!-- Wiederkehrende Zahlungen -->
  <section class="tab" id="tab-recurring">
    <div class="grid kpis" id="kpiRec"></div>
    <div class="card mb">
      <div class="row between"><h3 class="m0">Verträge und regelmäßige Zahlungen</h3>
        <select id="recDir" title="Richtung"><option value="all">Eingänge und Ausgänge</option><option value="in">Nur Eingänge</option><option value="out">Nur Ausgänge</option></select></div>
      <div class="tbl-wrap mt" id="recTable"></div>
    </div>
    <div class="card mb" id="potCard"><div class="row between"><h3 class="m0">Töpfe: Summe fester Zahlungen</h3><span class="note m0">Ordne feste Zahlungen in der Tabelle oben einem Topf zu (Spalte „Topf“), z. B. „Miete“. Hier siehst du, wie viel dafür insgesamt schon gezahlt wurde.</span></div><div id="potBody" class="mt"></div></div>
    <div class="card mb"><h3>Auffälligkeiten: ausgefallen, beendet, Betrag geändert</h3><div id="recIssues"></div></div>
    <div class="grid charts"><div class="card"><h3>Feste Zahlungen pro Monat</h3><div class="chart"><canvas id="cRecFlow"></canvas></div></div>
      <div class="card"><h3>Töpfe: kumulierte Zahlungen</h3><div class="chart"><canvas id="cPots"></canvas></div></div></div>
    <div class="card"><h3>Monatsübersicht der letzten 12 Monate</h3><div class="tbl-wrap" id="recMatrix"></div></div>
  </section>

  <!-- Ausgaben -->
  <section class="tab" id="tab-spend">
    <div class="grid kpis" id="kpiSpend"></div>
    <div class="grid charts">
      <div class="card"><h3>Kartenzahlungen pro Monat</h3><div class="chart"><canvas id="cCard"></canvas></div></div>
      <div class="card"><h3>Top 10 Händler</h3><div class="chart"><canvas id="cMerch"></canvas></div></div>
      <div class="card"><h3>Kartenzahlungen nach Branche (MCC)</h3><div class="chart"><canvas id="cMcc"></canvas></div></div>
      <div class="card"><h3>Gebühren &amp; Steuern pro Monat</h3><div class="chart"><canvas id="cCost"></canvas></div></div>
    </div>
  </section>

  <!-- Transaktionen -->
  <section class="tab" id="tab-tx">
    <div class="card">
      <div class="row mb">
        <select id="typeFilter"></select>
      </div>
      <div id="txTable"></div>
    </div>
  </section>

  <!-- Daten -->
  <section class="tab" id="tab-data">
    <div class="card mb">
      <div class="dzs">${DROPZONE}</div>
      <div id="pdfProgress" class="pdfprog" hidden></div>
      <p class="muted small m0">Beim Import wird jede Transaktion anhand ihrer <code>transaction_id</code> bzw. eines aus dem PDF abgeleiteten Schlüssels geprüft. Bereits gespeicherte Einträge und bereits importierte PDF-Dateien werden übersprungen. Die Daten liegen nur lokal und verschlüsselt in deinem Browser.</p>
    </div>
    <div class="card mb">
      <h3>Bestand</h3><div id="dataInfo"></div>
      <div class="row mt">
        <button id="btnExportCsv">Als CSV exportieren</button>
        <button id="btnExportJson">Backup (JSON)</button>
        <button class="danger" id="btnClear">Alle Daten dieses Kontos löschen</button>
      </div>
    </div>
    <div class="card mb">
      <h3>Diagnose-Auszug ohne persönliche Daten</h3>
      <p class="note">Für Fehlersuche: nur Wertpapier-Buchungen mit Datum, Art, Name, ISIN, Stück, Kurs, Betrag, Gebühr, Steuer und Herkunft (CSV/PDF). Nicht enthalten sind IBAN, Gegenkonto, Verwendungszweck, Transaktions-IDs, Kartenzahlungen und Überweisungen. Du kannst den Text vorher durchsehen und kürzen.</p>
      <div class="row">
        <label>Nur diese ISIN / dieser Name (optional)<br><input type="text" id="diagFilter" placeholder="z. B. LU1781541179"></label>
        <label class="row"><input type="checkbox" id="diagMonth"> Datum nur Monat</label>
        <button id="btnDiag">Auszug erstellen</button>
      </div>
      <textarea id="diagOut" class="diag" rows="8" readonly hidden></textarea>
    </div>
    <div class="card mb">
      <h3>Cash-Korrektur</h3>
      <div class="row">
        <label>Korrektur (€, auch negativ)<br><input type="number" id="cashAdj" step="0.01" value="0"></label>
      </div>
      <p class="note m0">Der Cash-Bestand ergibt sich aus der Summe aller Buchungen der CSV (Betrag + Gebühr + Steuer). Weicht er vom Saldo in deiner Banking-App ab, trage hier die Differenz ein.</p>
    </div>
    <div class="card"><h3>Import-Protokoll</h3><div class="tbl-wrap" id="importLog"></div></div>
  </section>
</main>

<input type="file" id="file" accept=".pdf,.csv,.tsv,.json,application/pdf,text/csv,application/json" multiple hidden>`;
