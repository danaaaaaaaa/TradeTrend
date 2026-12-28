import { Analytics } from '../js/depot/analytics.js';
import assert from 'node:assert';
const D=86400000, t0=Date.parse('2026-03-01T12:00:00Z');
const mk=(o,i=0)=>({ts:t0+i*D,date:new Date(t0+i*D).toISOString().slice(0,10),year:'2026',month:'2026-03',type:'BUY',category:'TRADING',symbol:'X1',name:'X',shares:0,price:0,amount:0,fee:0,tax:0,...o});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
// normaler Kauf mit Gebühr
let an=new Analytics([mk({shares:10,price:10,amount:-100,fee:-1})]); near(an.lots().get('X1')[0].cost,10.1);
// Staking-Prämie: Preis, aber kein Betrag -> Einstand = Kurs
an=new Analytics([mk({shares:2,price:5,amount:0,symbol:'BTC',name:'Bitcoin'})]); near(an.lots().get('BTC')[0].cost,5);
// IPO auf zwei Zeilen: Stück ohne Betrag + Zahlung ohne Stück -> Einstand aus Zahlung, kein Doppelzählen
an=new Analytics([mk({shares:10,price:0,amount:0},0),mk({shares:0,amount:-200},1)]);
near(an.lots().get('X1')[0].cost,20); near(an.lots().get('X1')[0].shares,10);
near(an.summary().buy,200); // Cash/Kaufsumme nur einmal
// Bezugsrecht: Zuteilung ohne Geldfluss (Einstand 0), späterer Verfall zu 0 -> kein Verlust
an=new Analytics([mk({shares:5,price:3,amount:0,category:'CORPORATE_ACTION',symbol:'R1'},0),mk({type:'SELL',shares:-5,amount:0,category:'CORPORATE_ACTION',symbol:'R1'},9)]);
const r=an.realized(); assert.equal(r.length,1); near(r[0].gain,0);
// Verkauf nach FIFO mit Gebühr
an=new Analytics([mk({shares:10,price:10,amount:-100},0),mk({type:'SELL',shares:-5,price:20,amount:100,fee:-1},5)]); near(an.realized()[0].gain,100-1-50);
console.log('Analytics-Tests bestanden');
import { CsvParser } from '../js/depot/csv.js';
assert.equal(Analytics.taxYear({description:'Interest tax correction for May 2025 Payout',year:'2026'}),'2025');
assert.equal(Analytics.taxYear({description:'',year:'2026'}),'2026');
assert.equal(CsvParser.isoDate('31.03.2026'),'2026-03-31'); assert.equal(CsvParser.isoDate('2021-02-04T10:00:00Z'),'2021-02-04');
// Erstattung mindert die Steuersumme
an=new Analytics([mk({type:'INTEREST_PAYMENT',tax:0.22,symbol:'',name:''}),mk({type:'DIVIDEND',amount:10,tax:-2})]); near(an.summary().taxes,1.78);
console.log('Analytics-Zusatztests bestanden');
// Fondsfusion: Stück und Einstand wechseln die ISIN; Tausch mit Storno und Wiederholung am selben Tag saldiert sich
{
  const ca=(type,sym,sh,i)=>mk({category:'CORPORATE_ACTION',type,symbol:sym,name:sym,shares:sh},i);
  const an2=new Analytics([mk({shares:100,price:10,amount:-1000,symbol:'OLD'},0),ca('MERGER','OLD',-100,5),ca('MERGER','NEW',20,5),mk({shares:5,price:60,amount:-300,symbol:'NEW'},9)]);
  const l=an2.lots(); assert.equal(l.get('OLD').length,0); near(l.get('NEW').reduce((s,x)=>s+x.shares,0),25); near(l.get('NEW')[0].cost,50);
  assert.equal(JSON.stringify(an2.tx).includes('xfer'),false);
  const an3=new Analytics([mk({shares:7,price:10,amount:-70,symbol:'A'},0),ca('TAX_EXCHANGE','A',-7,3),ca('TAX_EXCHANGE','B',7,3),ca('TAX_EXCHANGE_CANCELLED','A',7,3),ca('TAX_EXCHANGE_CANCELLED','B',-7,3),ca('TAX_EXCHANGE','B',7,3),ca('TAX_EXCHANGE','A',-7,3)]);
  assert.equal(an3.lots().get('A').length,0); near(an3.lots().get('B')[0].shares,7); near(an3.lots().get('B')[0].cost,10);
  const pos=an3.positions(); assert.equal(pos.find(p=>p.symbol==='A').open,false); assert.equal(pos.find(p=>p.symbol==='B').open,true);
}
// IPO: Zeichnung, Gebühr und Rückzahlung ergeben die Kosten der zugeteilten Stücke
{
  const an4=new Analytics([mk({type:'IPO_SUBSCRIPTION',category:'CASH',amount:-150,fee:-1,symbol:'S1'},0),mk({shares:0.166134,price:116.76,amount:0,symbol:'S1'},5),mk({type:'IPO_SUBSCRIPTION',category:'CASH',amount:130.6,symbol:'S1'},5)]);
  near(an4.lots().get('S1')[0].cost*0.166134,20.4);
}
console.log('Fusions-/IPO-Tests bestanden');
