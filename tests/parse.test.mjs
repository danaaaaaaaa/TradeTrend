// Tests der PDF-Auswertung (ohne Browser):  node tests/parse.test.mjs
import assert from 'node:assert/strict';
import { parseDocument, isValidIsin, repairIsin, num } from '../js/pdf/parse.js';

// Zahlen und ISIN
assert.equal(num('1.234,56'),1234.56); assert.equal(num('-12,50'),-12.5);
assert.ok(isValidIsin('LU0444605645')); assert.ok(isValidIsin('US0378331005')); assert.ok(!isValidIsin('LU0444605646'));
assert.equal(repairIsin('LU0444605645'),'LU0444605645'); assert.equal(repairIsin('LUO444605645'),'LU0444605645'); // O statt 0

// Sammelabrechnung (Zeilen wie aus dem OCR des Beispiel-PDFs, mit typischen Störzeichen)
const spar=['flatex Sammelabrechnung aus Sparplan','Auftrags-Nr. 0001031189','ISIN LU0444605645','— Bezeichnung : C-IBO.E.L.S.D.O.T.U.ETF I',
 '| Kauf 16.08.2016 19.08.2016 6,095346 164,0596 EUR 1.000,00 EUR','z— Kauf 15.09.2016 20.09.2016 3,063001 163,2386 EUR 500,00 EUR'];
let r=parseDocument(spar); assert.equal(r.type,'settlement'); assert.equal(r.tx.length,2);
assert.equal(r.tx[0].amount,-1000); assert.equal(r.tx[0].symbol,'LU0444605645'); assert.equal(r.tx[0].date,'2016-08-16'); assert.equal(r.tx[0].name,'C-IBO.E.L.S.D.O.T.U.ETF I');
assert.equal(r.warnings.length,0);

// Einzelabrechnung
r=parseDocument(['Wertpapierabrechnung Kauf','Auftrags-Nr. 123456','Wertpapier-Bezeichnung: Apple Inc.','ISIN US0378331005','Schlusstag 02.01.2024','Stück 10','Kurs 150,00 EUR','Kurswert 1.500,00 EUR','Provision 1,00']);
assert.equal(r.type,'order'); assert.equal(r.tx[0].amount,-1500); assert.equal(r.tx[0].fee,-1); assert.equal(r.tx[0].shares,10);

// Ertragsabrechnung
r=parseDocument(['Dividendengutschrift','Wertpapier-Bezeichnung: Apple Inc.','ISIN US0378331005','Zahltag 15.05.2024','Brutto 10,00 EUR','Kapitalertragsteuer 2,50','Solidaritätszuschlag 0,14','Ausmachender Betrag 7,36 EUR']);
assert.equal(r.type,'income'); assert.equal(r.tx[0].amount,10); assert.equal(r.tx[0].tax,-2.64); assert.equal(r.warnings.length,0);

// Kontoauszug mit Summenprüfung (stimmig / unstimmig) und Vorzeichen
const st=['Kontoauszug Nr 4/2008 vom 28.04.2008','IBAN DE89 3704 0044 0532 0130 00','Alter Kontostand -298,87 H','01.04. 01.04. Gehalt Firma GmbH 953,87 H','10.04. 10.04. Stadtwerke Strom 294,44 S','Neuer Kontostand 360,56 H'];
r=parseDocument(st); assert.equal(r.type,'statement'); assert.equal(r.tx.length,2); assert.equal(r.tx[1].amount,-294.44); assert.equal(r.tx[1].type,'BANK_OUT'); assert.equal(r.warnings.length,0);
st[5]='Neuer Kontostand 999,00 H'; r=parseDocument(st);
assert.ok(r.warnings.some(w=>w.includes('fehlen vermutlich')&&w.includes('2008-04-01')&&w.includes('2008-04-10'))); assert.equal(r.check.diff,-638.44+0);
// identische Zeilen im selben Dokument bleiben beide erhalten (eindeutige Schlüssel)
r=parseDocument(['Kontoauszug vom 30.06.2020','IBAN DE89 3704 0044 0532 0130 00','03.06. 03.06. Kaffee 3,00 S','03.06. 03.06. Kaffee 3,00 S']); assert.equal(new Set(r.tx.map(t=>t.key)).size,2);
// Unbekanntes Dokument
assert.equal(parseDocument(['Hallo Welt','nichts Verwertbares']),null);

// Kontoauszug mit mehrzeiligen Buchungen (Aufbau C24, OCR-Zeilen); "48,19" hat das Minus verloren -> Summenprüfung korrigiert
{
  const L=['C24 Gemeinschaftskonto','Vorläufiger Kontoauszug 12/2026   Kontostand 440,93 €','01.12.2026 - 27.12.2026','Buchung Valuta       Transaktionsinformation     Betrag',
   '24.12.       24.12.        Kartenzahlung       -68,99 €','ALDI SUED',
   '21.12.       21.12.        Sparen        +6,00 €','C24 Smartkonto','Einkommensverteiler',
   '11.12.        11.12.        Lastschrift        48,19 €','GC RE OCTOPUS ENERGY GERMANY GMBH','REF-B33972ECA5D0E936A7','IBAN: FR7617118820080000002438012 / BIC: GOAAFRP1',
   'C24 Bank GmbH','Seite 1 von 2','Zusammenfassung','Startsaldo      1.000,00 €','Endsaldo      888,82 €'];
  const r=parseDocument(L); assert.equal(r.type,'statement'); assert.equal(r.tx.length,3); assert.deepEqual(r.tx.map(t=>t.amount),[-68.99,6,-48.19]);
  assert.equal(r.tx[0].counterparty,'ALDI SUED'); assert.equal(r.tx[2].counterparty,'GC RE OCTOPUS ENERGY GERMANY GMBH'); assert.equal(r.tx[0].date,'2026-12-24'); assert.equal(r.warnings.length,0);
  const {Categorizer:C}=await import('../js/depot/categorize.js');
  assert.equal(C.payeeOf(r.tx[0]),'Aldi'); assert.equal(C.categoryOf(r.tx[0]),'Lebensmittel'); assert.equal(C.categoryOf(r.tx[1]),'Umbuchung/Sparen');
  assert.equal(C.payeeOf(r.tx[2]),'Octopus Energy'); assert.equal(C.categoryOf(r.tx[0],{Aldi:'Sonstiges'}),'Sonstiges');
}
console.log('Alle Parser-Tests bestanden');
