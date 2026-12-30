import { Categorizer } from './categorize.js';

/**
 * Erkennung wiederkehrender Zahlungen (Verträge, Abos, Gehalt, Daueraufträge) und ausgefallener Zahlungen.
 * Eine Zahlung gilt als wiederkehrend, wenn derselbe Empfänger/Absender in mindestens 3 Abständen
 * regelmäßig (monatlich, vierteljährlich, jährlich) mit ähnlichem Betrag auftaucht und nicht mehrfach pro Monat
 * gebucht wird (damit scheiden Supermärkte aus).
 */
export class Recurring {
  static KINDS=['bankIn','bankOut','card','deposit','withdrawal','interest'];
  static INTERVALS=[{key:'monatlich',months:1,min:24,max:38},{key:'vierteljährlich',months:3,min:80,max:100},{key:'jährlich',months:12,min:350,max:380}];
  static GRACE_DAYS=10;

  /** tx: Transaktionen mit gesetztem kind; catMap: Nutzerzuordnung payee -> Kategorie. Liefert Serien, größte zuerst */
  static detect(tx,catMap={},extra={}){
    const rel=tx.filter(t=>Recurring.KINDS.includes(t.kind)&&t.amount!==0);
    if(!rel.length) return {series:[],ref:null};
    const ref=rel.reduce((m,t)=>t.ts>m?t.ts:m,0);
    // Monate, für die überhaupt Buchungen vorliegen: nur dort kann eine Zahlung "fehlen" (nicht hochgeladene Monate zählen nicht)
    const covered=new Set(rel.map(t=>t.month));
    const groups=new Map();
    for(const t of rel){
      const dir=t.amount>0?'in':'out', k=Categorizer.payeeOf(t)+'|'+dir;
      (groups.get(k)||groups.set(k,[]).get(k)).push(t);
    }
    const series=[];
    for(const [k,list] of groups){
      const s=Recurring.analyze(list,k.endsWith('|in')?'in':'out',ref,catMap,covered,extra);
      if(s) series.push(s);
    }
    series.sort((a,b)=>b.monthly-a.monthly);
    return {series,ref};
  }

  static median(a){ const s=[...a].sort((x,y)=>x-y), m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2; }
  static addMonths(ts,n){ const d=new Date(ts); const day=d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+n);
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate(); d.setUTCDate(Math.min(day,last)); return d.getTime(); }

  static analyze(list,dir,ref,catMap,covered,extra={}){
    list=[...list].sort((a,b)=>a.ts-b.ts);
    const byMonth=new Map();
    for(const t of list) (byMonth.get(t.month)||byMonth.set(t.month,[]).get(t.month)).push(t);
    const months=[...byMonth.keys()].sort();
    if(months.length<3&&!(months.length===2&&Recurring._yearly(byMonth))) return null;
    if(list.length/months.length>1.6) return null;                 // mehrfach pro Monat: kein Vertrag
    // Abstand zwischen den jeweils ersten Buchungen je aktivem Monat
    const firsts=months.map(m=>byMonth.get(m)[0].ts), gaps=firsts.slice(1).map((x,i)=>(x-firsts[i])/86400000);
    const med=Recurring.median(gaps);
    const iv=Recurring.INTERVALS.find(i=>med>=i.min&&med<=i.max); if(!iv) return null;
    const inIv=gaps.filter(g=>g>=iv.min*0.8&&g<=iv.max*1.25).length;
    // monatlich: Lücken (ausgefallene Monate) sind erlaubt, solange der Großteil regelmäßig ist
    if(inIv<Math.max(2,Math.ceil(gaps.length*0.5))&&!(iv.months===12&&gaps.length>=1&&inIv>=1)) return null;
    const amts=firsts.map((_,i)=>byMonth.get(months[i]).reduce((s,t)=>s+Math.abs(t.amount),0));
    const amt=Recurring.median(amts);
    if(amts.filter(a=>Math.abs(a-amt)<=amt*0.35).length<amts.length*0.6) return null;   // Beträge zu unterschiedlich
    // Ausfälle: bei monatlichen Zahlungen Monate zwischen erster und letzter Buchung ohne Buchung
    const missing=[];
    if(iv.months===1){
      let [y,m]=months[0].split('-').map(Number); const [ly,lm]=months[months.length-1].split('-').map(Number);
      while(y<ly||(y===ly&&m<lm)){ const key=`${y}-${String(m).padStart(2,'0')}`; if(!byMonth.has(key)&&(!covered||covered.has(key))) missing.push(key); m++; if(m>12){ m=1; y++; } }
    }
    const last=list[list.length-1], next=Recurring.addMonths(last.ts,iv.months), overdueDays=(ref-next)/86400000;
    let status='aktiv';
    if(overdueDays>Recurring.GRACE_DAYS) status=overdueDays>iv.max*2?'vermutlich beendet':'ausgefallen';
    const prev=amts.slice(0,-1), lastAmt=amts[amts.length-1];
    const changed=prev.length>=2&&Math.abs(lastAmt-Recurring.median(prev))>Recurring.median(prev)*0.05?{from:Recurring.median(prev),to:lastAmt}:null;
    const sample=list[list.length-1], payee=Categorizer.payeeOf(sample);
    const monthly=amt/iv.months;
    const perMonth={}; months.forEach((m,i)=>{ perMonth[m]=amts[i]; });
    const res={payee,dir,category:Categorizer.categoryOf(sample,catMap,extra),interval:iv.key,intervalMonths:iv.months,amount:amt,monthly,
      count:list.length,first:list[0].date,last:last.date,next:new Date(next).toISOString().slice(0,10),status,missing,changed,perMonth,
      internal:Categorizer.categoryOf(sample,catMap,extra)===Categorizer.INTERNAL};
    Object.defineProperty(res,'txs',{value:list});   // Buchungen der Serie (nicht persistiert)
    return res;
  }
  static _yearly(byMonth){ const m=[...byMonth.keys()].sort(); return m.length===2&&m[0].slice(5)===m[1].slice(5); }
}
