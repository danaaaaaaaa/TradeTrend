import { TxFilter } from '../js/depot/filter.js';
import assert from 'node:assert';
const ctx={category:t=>t.cat,payee:t=>t.n,purpose:t=>t.p||''};
const T=[{date:'2026-01-05',amount:-50,n:'Netflix Abo',cat:'Abos',type:'x'},{date:'2026-02-05',amount:2500,n:'Gehalt',cat:'Einkommen',type:'x'},{date:'2026-03-05',amount:-900,n:'Miete',cat:'Wohnen',type:'x'}];
const run=c=>T.filter(t=>new TxFilter(c).matches(t,ctx)).map(t=>t.n);
assert.deepEqual(run({}),['Netflix Abo','Gehalt','Miete']);
assert.deepEqual(run({from:'2026-02-01',to:'2026-02-28'}),['Gehalt']);
assert.deepEqual(run({dir:'out',min:100}),['Miete']);                       // UND
assert.deepEqual(run({dir:'out',min:100,mode:'or'}),['Netflix Abo','Gehalt','Miete']); // ODER: ausgehend ODER >=100
assert.deepEqual(run({payee:['netflix','gehalt']}),['Netflix Abo','Gehalt']);
assert.deepEqual(run({payee:'-netflix',dir:'out'}),['Miete']);
assert.deepEqual(run({cats:['Wohnen','Abos'],mode:'or',payee:'gehalt',from:'2026-02-01'}),['Gehalt','Miete']);
T[0].p='Rechnung 5';T[1].p='Dezember';
assert.deepEqual(run({payee:'netflix,miete',purpose:'rechnung'}),['Netflix Abo']);
assert.deepEqual(run({payee:'netflix,miete',purpose:'dezember',mode:'or'}),['Netflix Abo','Gehalt','Miete']);
assert.deepEqual(run({purposeEx:'rechnung'}),['Gehalt','Miete']);
assert.deepEqual(run({dir:'out',mode:'or',payee:'gehalt',purposeEx:'dezember'}),['Netflix Abo','Miete']); // Ausschluss gilt auch bei ODER
console.log('Filter-Tests bestanden');
