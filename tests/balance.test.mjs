import assert from 'node:assert/strict';
import { BalanceCheck } from '../js/depot/balance.js';
const ck=(iban,from,to,open,close,sum)=>({kind:'pdf',name:`${from}.pdf`,check:{iban,from,to,open,close,sum,diff:Math.round((open+sum-close)*100)/100}});
let r=BalanceCheck.analyze([ck('DE1','2026-01-01','2026-01-31',100,150,50),ck('DE1','2026-02-01','2026-02-28',150,170,20)]);
assert.equal(r.issues.length,0);
// Auszug in sich unstimmig
r=BalanceCheck.analyze([ck('DE1','2026-01-01','2026-01-31',100,150,40)]);
assert.equal(r.issues.length,1); assert.match(r.issues[0].text,/fehlen vermutlich/); assert.equal(r.issues[0].from,'2026-01-01');
// Kette: Schlusssaldo Januar != Anfangssaldo März -> Februar fehlt (Lücke und Differenz)
r=BalanceCheck.analyze([ck('DE1','2026-01-01','2026-01-31',100,150,50),ck('DE1','2026-03-01','2026-03-31',190,200,10)]);
assert.equal(r.issues.length,1); assert.equal(r.issues[0].from,'2026-01-31'); assert.equal(r.issues[0].to,'2026-03-01');
// Lücke ohne Saldenunterschied: nur Hinweis
r=BalanceCheck.analyze([ck('DE1','2026-01-01','2026-01-31',100,150,50),ck('DE1','2026-03-01','2026-03-31',150,200,50)]);
assert.equal(r.issues[0].level,'info'); assert.equal(r.issues[0].from,'2026-02-01'); assert.equal(r.issues[0].to,'2026-02-28');
// Überlappung (vorläufiger + endgültiger Auszug) wird nicht verglichen
r=BalanceCheck.analyze([ck('DE1','2026-12-01','2026-12-27',100,150,50),ck('DE1','2026-12-01','2026-12-31',100,160,60)]);
assert.equal(r.issues.length,0);
console.log('Balance-Tests bestanden');
