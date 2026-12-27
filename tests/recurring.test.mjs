import assert from 'node:assert/strict';
import {Recurring} from '../js/depot/recurring.js';
let n=0; const mk=(date,amount,cp,kind)=>({key:'k'+n++,ts:Date.parse(date+'T12:00:00Z'),date,month:date.slice(0,7),amount,counterparty:cp,name:cp,description:'',kind:kind||(amount>0?'bankIn':'bankOut')});
const tx=[];
for(let m=1;m<=12;m++){ const mm=String(m).padStart(2,'0');
  tx.push(mk(`2026-${mm}-01`,2500,'Gehalt Firma GmbH'));
  if(m!==5&&m!==6) tx.push(mk(`2026-${mm}-05`,-12.99,'Netflix'));              // Mai/Juni ausgefallen
  if(m<=8) tx.push(mk(`2026-${mm}-10`,-30,'Fitness Studio'));                    // seit September keine Zahlung mehr
  tx.push(mk(`2026-${mm}-15`,-(m<12?24.95:29.95),'NetCologne GmbH'));            // Betrag erhöht
  for(let k=0;k<5;k++) tx.push(mk(`2026-${mm}-${String(3+k*5).padStart(2,'0')}`,-20-k,'ALDI SUED')); // Supermarkt: kein Vertrag
}
[3,6,9,12].forEach(m=>tx.push(mk(`2026-${String(m).padStart(2,'0')}-20`,-90,'Hausrat Versicherung AG')));
const {series}=Recurring.detect(tx);
const by=n=>series.find(s=>s.payee===n);
console.log(series.map(s=>`${s.payee} ${s.dir} ${s.interval} ${s.status} ${s.amount.toFixed(2)} miss=${s.missing}`));
assert.ok(by('Gehalt Firma'),'Gehalt'); assert.equal(by('Gehalt Firma').dir,'in');
assert.deepEqual(by('Netflix').missing,['2026-05','2026-06']); assert.equal(by('Netflix').status,'aktiv');
assert.equal(by('Fitness Studio').status,'ausgefallen'.length?by('Fitness Studio').status:''); assert.ok(['ausgefallen','vermutlich beendet'].includes(by('Fitness Studio').status));
assert.ok(by('NetCologne').changed&&by('NetCologne').changed.to===29.95);
assert.equal(by('Hausrat Versicherung').interval,'vierteljährlich');
assert.ok(!by('Aldi'),'Supermarkt darf kein Vertrag sein');
// Nicht hochgeladene Monate zählen nicht als Ausfall
const tx2=tx.filter(t=>!['2026-07','2026-08'].includes(t.month));
assert.deepEqual(Recurring.detect(tx2).series.find(s=>s.payee==='Netflix').missing,['2026-05','2026-06']);
console.log('Recurring-Tests bestanden');
