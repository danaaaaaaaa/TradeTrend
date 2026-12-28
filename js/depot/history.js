import { Analytics } from './analytics.js';

export class DepotHistory {
  constructor(tx,priceService){ this.tx=tx; this.prices=priceService; }
  /** Letzter Schlusskurs bis einschließlich Tag `day` (Binärsuche), sonst null */
  static lookup(series,day){
    if(!series||day<series.d[0]) return null;
    let lo=0, hi=series.d.length-1;
    while(lo<hi){ const mid=(lo+hi+1)>>1; if(series.d[mid]<=day) lo=mid; else hi=mid-1; }
    return series.c[lo];
  }
  /**
   * Berechnet je Stichtag (wöchentlich ab erstem Kauf bis heute):
   * {dates[], value[], cost[], byKey: Map(key -> Werte), names: Map(key -> Name), fallbackKeys: Set}
   */
  compute(){
    const trades=this.tx.filter(t=>(t.kind==='buy'||t.kind==='sell')&&(t.symbol||t.name)&&t.shares)
      .sort((a,b)=>a.ts-b.ts);
    if(!trades.length) return null;
    const DAY=86400000, today=Date.now();
    const grid=[]; for(let ts=trades[0].ts; ts<today; ts+=7*DAY) grid.push(ts); grid.push(today);
    // Fusionen/Tausch (Stück und Einstand wechseln die ISIN) als zusätzliche Ereignisse einarbeiten
    const an=new Analytics(this.tx);
    const events=[...trades,...(an.transferGroups||[]).map(g=>({xfer:g,ts:g.ts}))].sort((a,b)=>a.ts-b.ts);
    const lots=new Map(), lastPrice=new Map(), lastTs=new Map(), names=new Map(), fallbackKeys=new Set();
    const out={dates:[],value:[],cost:[],byKey:new Map(),names,fallbackKeys};
    let i=0;
    for(const ts of grid){
      // alle Trades bis zum Stichtag einarbeiten (FIFO-Lots je Position)
      while(i<events.length&&events[i].ts<=ts){
        const t=events[i++];
        if(t.xfer){
          Analytics.applyTransfer(lots,t.xfer);
          for(const [k,net] of t.xfer.nets) if(net>0){
            const q=lots.get(k); const r=this.tx.find(x=>(x.symbol||x.name)===k);
            names.set(k,r?.name||k); if(q&&q.length){ lastPrice.set(k,q[q.length-1].cost); lastTs.set(k,t.ts); }
          }
          continue;
        }
        const k=t.symbol||t.name, sh=Math.abs(t.shares), px=Math.abs(t.amount)>0.005?Math.abs(t.amount)/sh:Math.abs(t.price);
        names.set(k,t.name||k); if(px>0){ lastPrice.set(k,px); lastTs.set(k,t.ts); }
        if(!lots.has(k)) lots.set(k,[]);
        const q=lots.get(k);
        if(t.kind==='buy') q.push({shares:sh,cost:Analytics.costOf(t)/sh,ts:t.ts});
        else { let rest=sh; while(rest>1e-9&&q.length){ const take=Math.min(q[0].shares,rest); q[0].shares-=take; rest-=take; if(q[0].shares<=1e-9) q.shift(); } }
      }
      const day=Math.floor(ts/DAY);
      let value=0, cost=0;
      for(const [k,q] of lots){
        const sh=q.reduce((s,l)=>s+l.shares,0); if(sh<=1e-9) continue;
        let px=DepotHistory.lookup(this.prices.series(k),day);
        // Plausibilitätsprüfung: weicht der Verlaufskurs stark vom eigenen Handelskurs der letzten Wochen ab,
        // gehört die Kursreihe vermutlich zu einem anderen Papier (falsch gefundener Ticker) -> eigener Kurs
        const lp=lastPrice.get(k), recent=lp&&(ts-(lastTs.get(k)||0))<=60*DAY;
        if(px!=null&&recent&&(px>lp*2||px<lp/2)) px=null;
        if(px==null){ px=lp; fallbackKeys.add(k); }
        const v=sh*px; value+=v; cost+=q.reduce((s,l)=>s+l.shares*l.cost,0);
        if(!out.byKey.has(k)) out.byKey.set(k,[]);
        const arr=out.byKey.get(k); arr[out.dates.length]=v;
      }
      out.dates.push(ts); out.value.push(value); out.cost.push(cost);
    }
    return out;
  }
}
