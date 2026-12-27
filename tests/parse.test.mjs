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
st[5]='Neuer Kontostand 999,00 H'; assert.equal(parseDocument(st).warnings.length,1);
// identische Zeilen im selben Dokument bleiben beide erhalten (eindeutige Schlüssel)
r=parseDocument(['Kontoauszug vom 30.06.2020','IBAN DE89 3704 0044 0532 0130 00','03.06. 03.06. Kaffee 3,00 S','03.06. 03.06. Kaffee 3,00 S']); assert.equal(new Set(r.tx.map(t=>t.key)).size,2);
// Unbekanntes Dokument
assert.equal(parseDocument(['Hallo Welt','nichts Verwertbares']),null);
console.log('Alle Parser-Tests bestanden');
