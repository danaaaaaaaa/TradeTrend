import { TxFilter } from '../js/depot/filter.js';
import assert from 'node:assert';
const ctx={category:t=>t.cat,text:t=>t.n};
const T=[{date:'2026-01-05',amount:-50,n:'Netflix Abo',cat:'Abos',type:'x'},{date:'2026-02-05',amount:2500,n:'Gehalt',cat:'Einkommen',type:'x'},{date:'2026-03-05',amount:-900,n:'Miete',cat:'Wohnen',type:'x'}];
const run=c=>T.filter(t=>new TxFilter(c).matches(t,ctx)).map(t=>t.n);
assert.deepEqual(run({}),['Netflix Abo','Gehalt','Miete']);
assert.deepEqual(run({from:'2026-02-01',to:'2026-02-28'}),['Gehalt']);
assert.deepEqual(run({dir:'out',min:100}),['Miete']);                       // UND
assert.deepEqual(run({dir:'out',min:100,mode:'or'}),['Netflix Abo','Gehalt','Miete']); // ODER: ausgehend ODER >=100
assert.deepEqual(run({text:'netflix, gehalt'}),['Netflix Abo','Gehalt']);
assert.deepEqual(run({text:'-netflix',dir:'out'}),['Miete']);
assert.deepEqual(run({cats:['Wohnen','Abos'],mode:'or',text:'gehalt',from:'2026-02-01'}),['Gehalt','Miete']);
console.log('Filter-Tests bestanden');
