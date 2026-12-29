import { TaxCalculator } from '../js/depot/tax.js';
import { Categorizer } from '../js/depot/categorize.js';
import assert from 'node:assert';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
// ohne Verlusttopf: Freibetrag 1000, Gewinn 1500 (Aktie, tf 0) -> 500 steuerpflichtig
let c=new TaxCalculator(1000,0,0); near(c.tax(1500,0,true),500*c.rate);
// Aktienverlust 400 mindert nur Aktiengewinne
c=new TaxCalculator(1000,0,0,{stock:400,general:0});
near(c.tax(1500,0,true),100*c.rate); near(c.tax(1500,0,false),500*c.rate);
// allgemeiner Verlust gilt für alle
c=new TaxCalculator(1000,0,0,{stock:0,general:300}); near(c.tax(1500,0,false),200*c.rate); near(c.tax(1500,0,true),200*c.rate);
// Teilfreistellung 30 %: 2000 -> 1400 steuerpflichtig, minus 400 Verlust und 1000 Freibetrag = 0
near(new TaxCalculator(1000,0,0,{general:400}).tax(2000,0.3,false),0);
// Plan: Verkauf bis Freibetrag + Verlusttopf ausgeschöpft: need = (1000+400)/1 = 1400
const p=new TaxCalculator(1000,0,0,{general:400}).plan([{shares:200,cost:10}],20,0,false); near(p.gain,1400); near(p.shares,140); assert.equal(p.all,false);
// Freibetrag je Jahr
assert.equal(TaxCalculator.allowanceForYear(1000,2022),801); assert.equal(TaxCalculator.allowanceForYear(1000,2023),1000); assert.equal(TaxCalculator.allowanceForYear(2000,2021),1602);
// Zinsen
const z=Categorizer.categoryOf({counterparty:'Bank',name:'Bank',description:'Abschluss · Habenzinsen 01.-12.',amount:1.2},{});
assert.equal(z,'Zinsen');
assert.equal(Categorizer.categoryOf({counterparty:'ALDI',name:'ALDI',description:'Kartenzahlung',amount:-5},{})==='Zinsen',false);
console.log('Tax-Tests bestanden');

// Anrechnung bereits versteuerter Vorabpauschalen: mindert den Gewinn je Stück, mehr Stück für denselben Freibetrag
{
  const { TaxCalculator } = await import('../js/depot/tax.js');
  const c=new TaxCalculator(1000,0,0);
  const lots=()=>[{shares:100,cost:100,ts:0}];
  const a=c.plan(lots(),120,0,false), b=c.plan(lots(),120,0,false,()=>5);
  if(Math.abs(a.shares-50)>1e-9||Math.abs(b.shares-1000/15)>1e-9) throw new Error('Vorabpauschale-Anrechnung im Verkaufsplan falsch');
  console.log('Vorabpauschale-Anrechnung bestanden');
}
