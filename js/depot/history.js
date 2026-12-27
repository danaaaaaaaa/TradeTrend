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
    const lots=new Map(), lastPrice=new Map(), names=new Map(), fallbackKeys=new Set();
    const out={dates:[],value:[],cost:[],byKey:new Map(),names,fallbackKeys};
    let i=0;
    for(const ts of grid){
      // alle Trades bis zum Stichtag einarbeiten (FIFO-Lots je Position)
      while(i<trades.length&&trades[i].ts<=ts){
        const t=trades[i++], k=t.symbol||t.name, sh=Math.abs(t.shares), px=Math.abs(t.amount)/sh;
        names.set(k,t.name||k); lastPrice.set(k,px);
        if(!lots.has(k)) lots.set(k,[]);
        const q=lots.get(k);
        if(t.kind==='buy') q.push({shares:sh,cost:(Math.abs(t.amount)+Math.abs(t.fee))/sh});
        else { let rest=sh; while(rest>1e-9&&q.length){ const take=Math.min(q[0].shares,rest); q[0].shares-=take; rest-=take; if(q[0].shares<=1e-9) q.shift(); } }
      }
      const day=Math.floor(ts/DAY);
      let value=0, cost=0;
      for(const [k,q] of lots){
        const sh=q.reduce((s,l)=>s+l.shares,0); if(sh<=1e-9) continue;
        let px=DepotHistory.lookup(this.prices.series(k),day);
        if(px==null){ px=lastPrice.get(k); fallbackKeys.add(k); }
        const v=sh*px; value+=v; cost+=q.reduce((s,l)=>s+l.shares*l.cost,0);
        if(!out.byKey.has(k)) out.byKey.set(k,[]);
        const arr=out.byKey.get(k); arr[out.dates.length]=v;
      }
      out.dates.push(ts); out.value.push(value); out.cost.push(cost);
    }
    return out;
  }
}
