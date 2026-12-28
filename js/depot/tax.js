import { DepotHistory } from './history.js';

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
  plan(lots,price,tf,isStock=false){
    const need=(this.remaining+this.lossFor(isStock))/(1-tf); // nötiger Bruttogewinn vor Teilfreistellung
    if(need<=0) return {shares:0,gain:0,all:false};
    let shares=0, gain=0;
    for(const l of lots){
      const g=price-l.cost; // Gewinn je Stück dieses Lots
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
  constructor(tx,priceService){ this.tx=tx; this.prices=priceService; }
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
    const lots=[]; let last0=null, firstIn=null, last1=null;
    for(const t of trades){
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
    const P0=h0??last0??firstIn, P1=h1??last1;
    if(P0==null||P1==null) return null;
    const dist=this.tx.filter(t=>t.kind==='dividend'&&(t.symbol||t.name)===key&&t.ts>=start&&t.ts<=end).reduce((a,t)=>a+t.amount,0);
    let basis=0, growth=0;
    for(const l of open){
      const f=(12-(l.ts>=start?new Date(l.ts).getUTCMonth():0))/12; // volle Monate vor dem Kauf mindern anteilig
      basis+=l.shares*P0*0.7*z*f; growth+=l.shares*Math.max(0,P1-P0)*f;
    }
    return {vorab:Math.max(0,Math.min(basis,growth+dist)-dist),approx};
  }
}
