import { DepotHistory } from './history.js';
import { Analytics } from './analytics.js';

export class TaxCalculator {
  static SOLI = 0.055;
  static TF_OPTIONS = [[0,'0 % Aktie/Sonstige'],[0.30,'30 % Aktienfonds'],[0.15,'15 % Mischfonds'],[0.60,'60 % Immobilienfonds'],[0.80,'80 % Immo (Ausland)']];
  /** Vorschlag für die Teilfreistellung anhand der Anlageklasse */
  static defaultTf(assetClass){ return /FUND|ETF/i.test(assetClass||'') ? 0.30 : 0; }
  constructor(allowance,used,church,loss={}){
    this.allowance=allowance; this.used=used; this.church=church; // church: 0 | 0.08 | 0.09
    this.lossStock=Math.max(0,loss.stock||0); this.lossGeneral=Math.max(0,loss.general||0); // vorhandene Verlusttöpfe (positive Beträge)
  }
  /** Gesetzlicher Sparer-Pauschbetrag je Jahr: bis 2022 801 € (Ehepaare 1.602 €), ab 2023 1.000 € (2.000 €) */
  static allowanceForYear(configured,year){
    if(+year<=2022&&configured===1000) return 801;
    if(+year<=2022&&configured===2000) return 1602;
    return configured;
  }
  /** Verlusttopf, der für diese Position verrechenbar ist: Aktien nutzen beide Töpfe, alles andere nur den allgemeinen */
  lossFor(isStock){ return isStock?this.lossStock+this.lossGeneral:this.lossGeneral; }
  get remaining(){ return Math.max(0,this.allowance-this.used); }
  /** Gesamtsteuersatz: KapESt (mit KiSt-Abzug) + Soli + Kirchensteuer */
  get rate(){ const kest=0.25/(1+0.25*this.church); return kest*(1+TaxCalculator.SOLI+this.church); }
  /** Steuer auf einen Gewinn nach Teilfreistellung und Restfreibetrag */
  tax(gain,tf,isStock=false){ return Math.max(0,gain*(1-tf)-this.lossFor(isStock)-this.remaining)*this.rate; }
  /**
   * FIFO-Verkaufsplan: Wie viele Stück müssen verkauft werden, bis der steuerpflichtige
   * Gewinn (nach Teilfreistellung) genau dem Restfreibetrag plus verrechenbarem Verlusttopf entspricht?
   * Rückgabe: {shares, gain, all} – all=true: auch der Komplettverkauf schöpft ihn nicht aus.
   */
  plan(lots,price,tf,isStock=false,credit=null){ // credit(lot): bereits versteuerte Vorabpauschale je Stück, mindert den Gewinn
    const need=(this.remaining+this.lossFor(isStock))/(1-tf); // nötiger Bruttogewinn vor Teilfreistellung
    if(need<=0) return {shares:0,gain:0,all:false};
    let shares=0, gain=0;
    for(const l of lots){
      const g=price-l.cost-(credit?credit(l):0); // Gewinn je Stück dieses Lots (abzgl. angerechneter Vorabpauschale)
      const room=need-gain;
      if(g>0 && g*l.shares>=room){ shares+=room/g; gain+=room; return {shares,gain,all:false}; }
      shares+=l.shares; gain+=g*l.shares;
    }
    return {shares,gain,all:true};
  }
}

export class VorabCalculator {
  // Basiszins laut BMF-Schreiben (2022: negativ, keine Vorabpauschale)
  static BASISZINS = {2023:0.0255, 2024:0.0229, 2025:0.0253, 2026:0.032};
  constructor(tx,priceService){ this.tx=tx; this.prices=priceService; this.an=new Analytics(tx); }
  /**
   * Vorabpauschale eines Kalenderjahres für eine Position, brutto (vor Teilfreistellung):
   * min(Basisertrag, Wertsteigerung + Ausschüttungen) - Ausschüttungen, nicht unter 0.
   * Basisertrag = Kurs am 1.1. x 70 % x Basiszins; Teilmonatsregel für Käufe im Jahr; Verkäufe im Jahr ohne Vorabpauschale.
   * Kurs am 1.1./31.12.: Wochenverlauf (history.json), sonst letzter eigener Handelskurs. Rückgabe null: nicht berechenbar.
   */
  position(key,year){
    const z=VorabCalculator.BASISZINS[year]; if(z==null) return null;
    const DAY=86400000, start=Date.UTC(year,0,1), end=Date.UTC(year+1,0,1)-1;
    const trades=this.tx.filter(t=>(t.kind==='buy'||t.kind==='sell')&&(t.symbol||t.name)===key&&t.shares).sort((a,b)=>a.ts-b.ts);
    // Fusionen/Tausch als Zu-/Abgang mit dem Datum des ältesten Kaufs (steuerneutral, Anschaffungsdatum bleibt)
    const events=[...trades];
    for(const g of this.an.transferGroups||[]){
      const net=g.nets.get(key); if(!net) continue;
      const olds=[...g.nets].filter(([k,v])=>v<0).map(([k])=>k);
      const oldest=Math.min(g.ts,...this.tx.filter(x=>x.kind==='buy'&&olds.includes(x.symbol||x.name)&&x.ts<g.ts).map(x=>x.ts));
      events.push({xfer:true,ts:g.ts,net,origin:g.taxed?g.ts:oldest});
    }
    events.sort((a,b)=>a.ts-b.ts);
    const lots=[]; let last0=null, firstIn=null, last1=null;
    for(const t of events){
      if(t.xfer){
        if(t.ts>end) break;
        if(t.net>0) lots.push({shares:t.net,ts:t.origin});
        else { let rest=-t.net; while(rest>1e-9&&lots.length){ const take=Math.min(lots[0].shares,rest); lots[0].shares-=take; rest-=take; if(lots[0].shares<=1e-9) lots.shift(); } }
        continue;
      }
      if(t.ts>end) break;
      const sh=Math.abs(t.shares), px=Math.abs(t.amount)/sh;
      if(t.ts<start) last0=px; else if(firstIn==null) firstIn=px;
      last1=px;
      if(t.kind==='buy'){ lots.push({shares:sh,ts:t.ts}); continue; }
      let rest=sh; // Verkauf: FIFO
      while(rest>1e-9&&lots.length){ const take=Math.min(lots[0].shares,rest); lots[0].shares-=take; rest-=take; if(lots[0].shares<=1e-9) lots.shift(); }
    }
    const open=lots.filter(l=>l.shares>1e-9);
    if(!open.length) return {vorab:0,approx:false};
    const series=this.prices.series(key);
    const h0=series?DepotHistory.lookup(series,Math.floor(start/DAY)):null, h1=series?DepotHistory.lookup(series,Math.floor(end/DAY)):null;
    const approx=h0==null||h1==null; // sonst Kurse aus Wochenverlauf
    // Kein Kurs zum 1.1. (Fonds erst durch Fusion/Tausch entstanden): Kurs der alten ISIN mal Umtauschverhältnis als Näherung
    let proxy0=null;
    if(h0==null&&last0==null){
      for(const g of this.an.transferGroups||[]){
        const net=g.nets.get(key); if(!(net>0)||g.ts<start) continue;
        const old=[...g.nets].filter(([k,v])=>v<0); if(!old.length) continue;
        const oldShares=old.reduce((s,[,v])=>s-v,0);
        const pxs=old.map(([k])=>{ const tr=this.tx.filter(x=>(x.kind==='buy'||x.kind==='sell')&&(x.symbol||x.name)===k&&x.shares&&x.ts<start).sort((a,b)=>b.ts-a.ts)[0]; return tr?Math.abs(tr.amount)/Math.abs(tr.shares):null; });
        if(pxs.every(x=>x!=null)) proxy0=old.reduce((s,[,v],i)=>s+(-v)*pxs[i],0)/net; // Gesamtwert der alten Stücke je neuem Stück
        break;
      }
    }
    const P0=h0??last0??proxy0??firstIn, P1=h1??last1;
    if(P0==null||P1==null) return null;
    const dist=this.tx.filter(t=>t.kind==='dividend'&&(t.symbol||t.name)===key&&t.ts>=start&&t.ts<=end).reduce((a,t)=>a+t.amount,0);
    let basis=0, growth=0;
    for(const l of open){
      const f=(12-(l.ts>=start?new Date(l.ts).getUTCMonth():0))/12; // volle Monate vor dem Kauf mindern anteilig
      basis+=l.shares*P0*0.7*z*f; growth+=l.shares*Math.max(0,P1-P0)*f;
    }
    return {vorab:Math.max(0,Math.min(basis,growth+dist)-dist),approx,shares:open.reduce((s,l)=>s+l.shares,0)};
  }

  /**
   * Bereits versteuerte Vorabpauschalen je Stück (brutto) für Verkäufe in beforeYear: Die Vorabpauschale eines Jahres Y gilt am
   * 2. Januar Y+1 als zugeflossen und mindert beim späteren Verkauf den Veräußerungsgewinn (§ 19 InvStG).
   * Rückgabe: [{year, ps, endTs}] – ps = Vorabpauschale je Stück zum Jahresende Y, endTs = Ende von Y (nur davor erworbene Stücke erhalten sie).
   */
  credits(key,beforeYear){
    const out=[];
    for(const y of Object.keys(VorabCalculator.BASISZINS).map(Number).filter(y=>y<beforeYear)){
      const r=this.position(key,y); if(r&&r.vorab>0&&r.shares>1e-9) out.push({year:y,ps:r.vorab/r.shares,endTs:Date.UTC(y+1,0,1)-1});
    }
    return out;
  }
  /** Angerechnete Vorabpauschale je Stück für ein Lot (nur wenn es das Jahresende erlebt hat) */
  static lotCredit(credits,lot){ return credits.reduce((s,c)=>s+((lot.ts==null||lot.ts<=c.endTs)?c.ps:0),0); }
}
