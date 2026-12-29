import { Fmt } from '../util.js';

/** Auswertungen über eine Transaktionsliste */
export class Analytics {
  /** Ordnet einer Transaktion eine fachliche Art zu */
  static kind(t){
    const ty=(t.type||'').toUpperCase();
    if(ty.includes('INBOUND')) return 'deposit';
    if(ty.includes('OUTBOUND')) return 'withdrawal';
    if(ty==='BUY') return 'buy';
    if(ty==='SELL') return 'sell';
    if(ty.includes('DIVIDEND')||ty==='DISTRIBUTION') return 'dividend'; // DISTRIBUTION = Fondsausschüttung
    if(ty.includes('INTEREST')) return 'interest';
    if(ty.includes('CARD')) return 'card';
    if(ty==='BANK_IN') return 'bankIn';   // Kontoauszug: Gutschrift
    if(ty==='BANK_OUT') return 'bankOut'; // Kontoauszug: Belastung
    return 'other';
  }
  /**
   * Steuerjahr einer Steuerbuchung: Nachträgliche Zinssteuer-Korrekturen ("Interest tax correction for May 2025 Payout") werden
   * dem Jahr der ursprünglichen Auszahlung zugerechnet, nicht dem Buchungsjahr der Korrektur.
   */
  static taxYear(t){
    const m=/tax correction for\s+\w+\s+(\d{4})\s+payout/i.exec(t.description||'');
    return m?m[1]:t.year;
  }
  /** Betrag der Transaktion als positive "Menge" je Art */
  static value(t){
    switch(t.kind){
      case 'deposit': case 'withdrawal': case 'buy': case 'sell': case 'bankIn': case 'bankOut': return Math.abs(t.amount);
      case 'card': return -t.amount;           // Ausgaben positiv, Erstattungen negativ
      default: return t.amount;
    }
  }
  /**
   * Zeitraum eines Diagramms: 'week' (aktuelle Woche Mo–So), 'month' (aktueller Monat), 'year' (aktuelles Jahr), 'all'.
   * Liefert {from,to,keys,gran} mit Datumsgrenzen als 'JJJJ-MM-TT' und der festen Achse (Tage bzw. Monate); 'all' liefert null.
   */
  static rangeInfo(r,now=new Date()){
    const p=n=>String(n).padStart(2,'0'), ymd=d=>`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
    if(r==='week'){
      const s=new Date(now.getFullYear(),now.getMonth(),now.getDate()-((now.getDay()+6)%7)), keys=[];
      for(let i=0;i<7;i++) keys.push(ymd(new Date(s.getFullYear(),s.getMonth(),s.getDate()+i)));
      return {from:keys[0],to:keys[6],keys,gran:'day'};
    }
    if(r==='month'){
      const n=new Date(now.getFullYear(),now.getMonth()+1,0).getDate(), keys=[];
      for(let i=1;i<=n;i++) keys.push(`${now.getFullYear()}-${p(now.getMonth()+1)}-${p(i)}`);
      return {from:keys[0],to:keys[n-1],keys,gran:'day'};
    }
    if(r==='year'){
      const y=now.getFullYear(), keys=[...Array(12)].map((_,i)=>`${y}-${p(i+1)}`);
      return {from:`${y}-01-01`,to:`${y}-12-31`,keys,gran:'month'};
    }
    return null;
  }
  /** Teilmenge der Buchungen im Zeitraum r (bei 'all' unverändert) */
  static inRange(tx,r){ const i=Analytics.rangeInfo(r); return i?tx.filter(t=>t.date>=i.from&&t.date<=i.to):tx; }

  constructor(tx,range='all'){
    this.range=range; this.rinfo=Analytics.rangeInfo(range);
    this.tx = tx;
    this.tx.forEach(t=>{ t.kind = Analytics.kind(t); });
    this.pairSplitBuys();
    this.prepareTransfers();
  }

  /**
   * Außerbörsliche Käufe/IPO-Zeichnungen stehen im Export auf zwei Zeilen: eine mit Stückzahl (Betrag leer) und eine mit der Zahlung
   * (keine Stückzahl). Die Zahlung wird als Anschaffungskosten der Stückzahl-Zeile zugeordnet und nicht noch einmal gezählt.
   * Beträge und Cash-Summen bleiben unverändert; nur die Einstandsberechnung nutzt costAmt/skipCost.
   */
  pairSplitBuys(){
    this.tx.forEach(t=>{ delete t.costAmt; delete t.skipCost; });
    const pays=this.tx.filter(t=>t.kind==='buy'&&!Math.abs(t.shares)&&Math.abs(t.amount)>0.005);
    const open=this.tx.filter(t=>t.kind==='buy'&&Math.abs(t.shares)>0&&Math.abs(t.amount)<=0.005&&t.category!=='CORPORATE_ACTION');
    for(const p of pays){
      const k=p.symbol||p.name; if(!k) continue;
      const m=open.filter(s=>(s.symbol||s.name)===k&&s.costAmt==null&&Math.abs(s.ts-p.ts)<=5*86400000)
                  .sort((x,y)=>Math.abs(x.ts-p.ts)-Math.abs(y.ts-p.ts))[0];
      if(m){ m.costAmt=Math.abs(p.amount); p.skipCost=true; }
    }
    // IPO-Zeichnung (Buchungsart IPO_SUBSCRIPTION): Zeichnungsbetrag und spätere Rückzahlung nicht zugeteilter Stücke ergeben
    // zusammen die Anschaffungskosten der zugeteilten Stücke (Betrag + Gebühr, netto)
    const ipo=new Map();
    this.tx.filter(t=>/IPO_SUBSCRIPTION/i.test(t.type||'')&&(t.symbol||t.name)).forEach(t=>{ const k=t.symbol||t.name; ipo.set(k,(ipo.get(k)||0)+t.amount+t.fee); });
    for(const [k,net] of ipo){
      const m=open.find(s=>(s.symbol||s.name)===k&&s.costAmt==null);
      if(m&&net<0) m.costAmt=-net-Math.abs(m.fee); // Gebühr der Kaufzeile addiert costOf selbst
    }
  }

  /**
   * Fondsfusionen und Tausch (Buchungsart MERGER / TAX_EXCHANGE / TAX_EXCHANGE_CANCELLED in der Kategorie CORPORATE_ACTION):
   * Die Stückzahlen wechseln von einer ISIN zur anderen, die Anschaffungskosten gehen steuerneutral mit.
   * Zeilen desselben Tages werden je ISIN saldiert (Stornos und Wiederholungen heben sich auf) und als Gruppe verarbeitet.
   */
  prepareTransfers(){
    this.tx.forEach(t=>{ delete t.xfer; });
    const rows=this.tx.filter(t=>t.category==='CORPORATE_ACTION'&&/^(MERGER|TAX_EXCHANGE|TAX_EXCHANGE_CANCELLED)$/i.test(t.type||'')&&Math.abs(t.shares)>0&&(t.symbol||t.name));
    const groups=new Map();
    for(const t of rows){
      if(!groups.has(t.date)) groups.set(t.date,{date:t.date,ts:t.ts,nets:new Map(),first:t});
      const g=groups.get(t.date), k=t.symbol||t.name;
      g.nets.set(k,(g.nets.get(k)||0)+t.shares);
      Object.defineProperty(t,'xfer',{value:g,configurable:true,writable:true,enumerable:false}); // nicht enumerierbar: wird nicht mit gespeichert
    }
    for(const g of groups.values()) for(const [k,v] of [...g.nets]) if(Math.abs(v)<1e-4) g.nets.delete(k);
    this.transferGroups=[...groups.values()];
    this.markTaxedTransfers();
  }

  /**
   * Besteuerte Fusion: Bucht der Broker zur Fusion Steuer (CASH-Zeile vom Typ MERGER mit Steuerbetrag, bis 14 Tage danach),
   * gilt der Tausch als Veräußerung der alten und Anschaffung der neuen Stücke zum Marktwert (Trade Republic weist dann
   * den Marktwert als Einstand aus). Der Marktwert je neuem Stück ist der nächste eigene Handelskurs derselben ISIN.
   */
  markTaxedTransfers(){
    for(const g of this.transferGroups){
      g.taxed=false; g.values=null;
      const taxRow=this.tx.find(t=>t.category==='CASH'&&/^MERGER$/i.test(t.type||'')&&Math.abs(t.tax)>0.004&&
        g.nets.has(t.symbol||t.name)&&t.ts>=g.ts&&t.ts-g.ts<=14*86400000);
      if(!taxRow) continue;
      const values=new Map();
      for(const [k,net] of g.nets){
        if(net<=0) continue;
        const trades=this.tx.filter(t=>(t.kind==='buy'||t.kind==='sell')&&(t.symbol||t.name)===k&&t.shares&&Math.abs(t.amount)>0.005);
        const before=trades.filter(t=>t.ts<=g.ts).pop(), after=trades.find(t=>t.ts>g.ts), ref=before||after;
        if(ref) values.set(k,net*Math.abs(ref.amount)/Math.abs(ref.shares));
      }
      if(values.size===[...g.nets].filter(([,n])=>n>0).length){ g.taxed=true; g.values=values; }
    }
  }

  /** Verarbeitet eine Übertragungsgruppe auf den Lots: Abgänge nach FIFO, Kosten gehen anteilig auf die Zugänge über */
  static applyTransfer(lots,g){
    let cost=0, oldest=null, ins=0, proceeds=0;
    for(const [k,net] of g.nets){
      if(net<0){
        const q=lots.get(k)||[]; let rest=-net;
        while(rest>1e-9&&q.length){ const take=Math.min(q[0].shares,rest); cost+=take*q[0].cost; if(q[0].ts!=null&&(oldest==null||q[0].ts<oldest)) oldest=q[0].ts; q[0].shares-=take; rest-=take; if(q[0].shares<=1e-9) q.shift(); }
      } else ins+=net;
    }
    if(ins<=0) return null;
    for(const [k,net] of g.nets){
      if(net<=0) continue;
      if(!lots.has(k)) lots.set(k,[]);
      if(g.taxed){ const v=g.values.get(k); proceeds+=v; lots.get(k).push({shares:net,cost:v/net,ts:g.ts}); } // besteuert: Marktwert als neuer Einstand
      else lots.get(k).push({shares:net,cost:cost/ins,ts:oldest??g.ts});
    }
    return g.taxed?{cost,proceeds}:null; // Veräußerungsgewinn der besteuerten Fusion
  }

  /**
   * Anschaffungskosten einer Kauf-Zeile inkl. Gebühr:
   *  - normaler Kauf: |Betrag|
   *  - zugeordnete Zahlungszeile (IPO/außerbörslich): Betrag der Zahlung
   *  - Kapitalmaßnahme (z. B. Bezugsrecht) ohne Geldfluss: 0, damit der spätere wertlose Verfall keinen Verlust erzeugt
   *  - sonstige kostenlose Zuteilung (z. B. Staking-Prämie): Kurs x Stück
   */
  static costOf(t){
    if(t.skipCost) return 0;
    let amt=t.costAmt!=null?t.costAmt:Math.abs(t.amount);
    if(amt<=0.005&&t.category!=='CORPORATE_ACTION') amt=Math.abs(t.price*t.shares)||0;
    if(t.category==='CORPORATE_ACTION'&&t.costAmt==null&&Math.abs(t.amount)<=0.005) amt=0;
    return amt+Math.abs(t.fee);
  }
  summary(){
    const s={count:this.tx.length,deposit:0,withdrawal:0,buy:0,sell:0,dividend:0,interest:0,card:0,bankIn:0,bankOut:0,fees:0,taxes:0,first:null,last:null};
    for(const t of this.tx){
      if(t.kind!=='other') s[t.kind]+=Analytics.value(t);
      s.fees+=Math.abs(t.fee); s.taxes-=t.tax; // Steuer negativ = gezahlt, Erstattung/Korrektur positiv mindert die Summe
      if(!s.first||t.date<s.first) s.first=t.date;
      if(!s.last||t.date>s.last) s.last=t.date;
    }
    s.net=s.deposit-s.withdrawal; s.income=s.dividend+s.interest; s.netInvested=s.buy-s.sell;
    return s;
  }
  /** Lückenlose Monatsliste vom ersten bis zum letzten Eintrag */
  /** Achsenschlüssel einer Buchung: Tag (Woche/Monat) oder Monat */
  keyOf(t){ return this.rinfo&&this.rinfo.gran==='day'?t.date:t.month; }
  /** Beschriftung der Achse passend zur Granularität */
  labels(){
    const day=this.rinfo&&this.rinfo.gran==='day';
    return this.months().map(k=>day?k.slice(8)+'.'+k.slice(5,7)+'.':Fmt.month(k));
  }
  months(){
    if(this.rinfo) return this.rinfo.keys; // feste Achse des Zeitraums (auch ohne Buchungen)
    if(!this.tx.length) return [];
    const ms=this.tx.map(t=>t.month).sort();
    let [y,m]=ms[0].split('-').map(Number); const end=ms[ms.length-1], out=[];
    while(true){ const k=`${y}-${String(m).padStart(2,'0')}`; out.push(k); if(k>=end) break; if(++m>12){m=1;y++;} }
    return out;
  }
  /** Monatsreihe: Summe von fn(t) über alle t mit pred(t) */
  series(pred,fn){
    const ms=this.months(), idx=new Map(ms.map((m,i)=>[m,i])), vals=ms.map(()=>0);
    this.tx.forEach(t=>{ if(pred(t)) { const i=idx.get(this.keyOf(t)); if(i!=null) vals[i]+=fn(t); } });
    return vals;
  }
  kindSeries(kind){ return this.series(t=>t.kind===kind,Analytics.value); }
  cumulative(arr){ let s=0; return arr.map(v=>s+=v); }
  /** Gruppiert nach Schlüssel und summiert, absteigend sortiert */
  groupSum(pred,keyFn,valFn){
    const m=new Map();
    this.tx.forEach(t=>{ if(pred(t)){ const k=keyFn(t); m.set(k,(m.get(k)||0)+valFn(t)); } });
    return [...m.entries()].sort((a,b)=>b[1]-a[1]);
  }
  /** Positionen aus Käufen, Verkäufen und Dividenden */
  positions(){
    const map=new Map();
    for(const t of this.tx){
      if(!['buy','sell','dividend'].includes(t.kind)) continue;
      const k=t.symbol||t.name; if(!k) continue;
      if(!map.has(k)) map.set(k,{name:t.name||k,symbol:t.symbol,assetClass:t.assetClass,buyShares:0,sellShares:0,xferIn:0,xferOut:0,buyAmt:0,costAmt:0,sellAmt:0,dividends:0});
      const p=map.get(k);
      if(t.kind==='buy'){ p.buyShares+=Math.abs(t.shares); p.buyAmt+=Math.abs(t.amount); p.costAmt+=Analytics.costOf(t)-Math.abs(t.fee); if(t.assetClass) p.assetClass=t.assetClass; }
      else if(t.kind==='sell'){ p.sellShares+=Math.abs(t.shares); p.sellAmt+=Math.abs(t.amount); }
      else p.dividends+=t.amount;
    }
    // Fusionen/Tausch: Stückzahlen wechseln die ISIN (Einstand wandert mit, siehe lots())
    for(const g of this.transferGroups||[]) for(const [k,net] of g.nets){
      if(!map.has(k)){ const r=this.tx.find(x=>(x.symbol||x.name)===k); map.set(k,{name:r?.name||k,symbol:r?.symbol||'',assetClass:r?.assetClass||'',buyShares:0,sellShares:0,xferIn:0,xferOut:0,buyAmt:0,costAmt:0,sellAmt:0,dividends:0}); }
      const p=map.get(k); if(net>0) p.xferIn+=net; else p.xferOut-=net;
    }
    return [...map.values()].map(p=>({...p,
      shares:p.buyShares-p.sellShares+p.xferIn-p.xferOut,
      avgBuy:p.buyShares?p.costAmt/p.buyShares:0, // inkl. Zuteilungen/zugeordneter Zahlungen, ohne Gebühren
      netInvested:p.buyAmt-p.sellAmt,
      open:(p.buyShares-p.sellShares+p.xferIn-p.xferOut)>1e-6}));
  }
  /** FIFO-Lots je Position: offene Restbestände mit Einstandskurs je Stück (tx muss zeitlich sortiert sein) */
  lots(){
    const map=new Map();
    const done=new Set();
    for(const t of this.tx){
      if(t.xfer){ if(!done.has(t.xfer)){ done.add(t.xfer); Analytics.applyTransfer(map,t.xfer); } continue; }
      if(t.kind!=='buy'&&t.kind!=='sell') continue;
      const k=t.symbol||t.name, sh=Math.abs(t.shares);
      if(!k||!sh) continue;
      if(!map.has(k)) map.set(k,[]);
      const q=map.get(k);
      if(t.kind==='buy'){ q.push({shares:sh,cost:Analytics.costOf(t)/sh,ts:t.ts}); continue; } // Kaufgebühr zählt zu den Anschaffungskosten
      let rest=sh; // Verkauf: älteste Lots zuerst abbauen
      while(rest>1e-9&&q.length){
        const take=Math.min(q[0].shares,rest);
        q[0].shares-=take; rest-=take;
        if(q[0].shares<=1e-9) q.shift();
      }
    }
    return map;
  }
  /**
   * Realisierte Gewinne/Verluste je Verkauf nach FIFO (ohne Gebühren): [{key,name,date,year,proceeds,cost,gain,assetClass,incomplete}]
   * incomplete=true: Der Verkauf übersteigt die Käufe in der CSV (Historie unvollständig) – Einstand dann zu niedrig.
   */
  realized(){
    const lots=new Map(), out=[], done=new Set();
    for(const t of this.tx){
      if(t.xfer){
        if(!done.has(t.xfer)){
          done.add(t.xfer); const r=Analytics.applyTransfer(lots,t.xfer);
          if(r){ const olds=[...t.xfer.nets].filter(([,n])=>n<0).map(([k])=>k), o=this.tx.find(x=>(x.symbol||x.name)===olds[0]);
            out.push({key:olds[0],name:(o&&o.name)||olds[0],date:t.date,year:t.year,proceeds:r.proceeds,cost:r.cost,gain:r.proceeds-r.cost,assetClass:t.assetClass,incomplete:false,merger:true}); }
        }
        continue;
      }
      if(t.kind!=='buy'&&t.kind!=='sell') continue;
      const k=t.symbol||t.name, sh=Math.abs(t.shares);
      if(!k||!sh) continue;
      if(!lots.has(k)) lots.set(k,[]);
      const q=lots.get(k);
      if(t.kind==='buy'){ q.push({shares:sh,cost:Analytics.costOf(t)/sh,ts:t.ts}); continue; } // Kaufgebühr zählt zu den Anschaffungskosten
      let rest=sh, cost=0; const taken=[];
      while(rest>1e-9&&q.length){
        const take=Math.min(q[0].shares,rest);
        taken.push({shares:take,ts:q[0].ts});
        cost+=take*q[0].cost; q[0].shares-=take; rest-=take;
        if(q[0].shares<=1e-9) q.shift();
      }
      const proceeds=Math.abs(t.amount)-Math.abs(t.fee); // Verkaufsgebühr mindert den Erlös
      out.push({key:k,name:t.name||k,date:t.date,year:t.year,proceeds,cost,gain:proceeds-cost,assetClass:t.assetClass,incomplete:rest>1e-6,shares:sh,taken});
    }
    return out;
  }
  /** Letzter eigener Handelskurs je Position (tx muss zeitlich sortiert sein) */
  lastTradePrices(){
    const map=new Map();
    for(const t of this.tx){
      if((t.kind!=='buy'&&t.kind!=='sell')||!t.shares) continue;
      const k=t.symbol||t.name; if(!k) continue;
      const px=Math.abs(t.amount)>0.005?Math.abs(t.amount)/Math.abs(t.shares):Math.abs(t.price); // Zuteilung ohne Betrag: Kurs-Spalte
      if(px>0) map.set(k,px);
    }
    return map;
  }
  /** Kennzahlen je Jahr */
  yearly(){
    const m=new Map();
    for(const t of this.tx){
      if(!m.has(t.year)) m.set(t.year,{year:t.year,deposit:0,withdrawal:0,buy:0,sell:0,income:0,fees:0,taxes:0});
      const y=m.get(t.year), v=Analytics.value(t);
      if(['deposit','withdrawal','buy','sell'].includes(t.kind)) y[t.kind]+=v;
      if(t.kind==='dividend'||t.kind==='interest') y.income+=v;
      y.fees+=Math.abs(t.fee); y.taxes-=t.tax;
    }
    return [...m.values()].sort((a,b)=>a.year.localeCompare(b.year));
  }
}
