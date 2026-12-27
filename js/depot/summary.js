import { Analytics } from './analytics.js';

/**
 * Kennzahlen "jetzt": Portfoliowert, Cash, Gesamtvermögen. Wird von der Konto-Ansicht
 * und der Startseite gleichermaßen verwendet.
 * tx: Transaktionen (zeitlich sortiert), prices: PriceService, cfg: {taxCfg,cashAdj}
 */
export function accountSummary(tx,prices,cfg){
  const an=new Analytics(tx), lots=an.lots(), last=an.lastTradePrices();
  const r={value:0,cost:0,count:0,fallback:0,rows:[]};
  const names=new Map(tx.filter(t=>t.symbol||t.name).map(t=>[t.symbol||t.name,t.name||t.symbol]));
  const px=cfg.taxCfg.px||{};
  for(const [k,q] of lots){
    const sh=q.reduce((s,l)=>s+l.shares,0); if(sh<=1e-9) continue;
    const hs=prices.series(k), auto=prices.get(k);
    // Kursquelle: manuell > online (prices.json) > Wochenverlauf > letzter eigener Handelskurs (nur Notbehelf)
    let p,source;
    if(px[k]!=null){ p=px[k]; source='manuell'; }
    else if(auto&&auto.price!=null){ p=auto.price; source='online'; }
    else if(hs){ p=hs.c[hs.c.length-1]; source='online'; }
    else { p=last.get(k); source='letzter Handelskurs'; r.fallback++; }
    const cost=q.reduce((s,l)=>s+l.shares*l.cost,0);
    r.count++; r.value+=sh*p; r.cost+=cost;
    r.rows.push({key:k,name:names.get(k)||k,shares:sh,cost,price:p,source,value:sh*p,gain:sh*p-cost,pct:cost?(sh*p-cost)/cost*100:0});
  }
  r.gain=r.value-r.cost;
  // Cash = Summe aller Buchungen (Betrag + Gebühr + Steuer) + manuelle Korrektur.
  // Verlässlich nur, wenn Ein-/Auszahlungen oder Kontoauszüge vorliegen (sonst fehlen die Gegenbuchungen der Käufe).
  r.cashAdj=cfg.cashAdj||0;
  r.cash=tx.reduce((s,t)=>s+t.amount+t.fee+t.tax,0)+r.cashAdj;
  r.cashReliable=tx.some(t=>t.kind==='deposit'||t.kind==='bankIn')||r.cashAdj!==0;
  // Gesamtansicht: Cash wurde je Konto bereits ermittelt (unzuverlässige Konten zählen nicht mit)
  if(cfg.cashOverride){ r.cash=cfg.cashOverride.cash; r.cashReliable=cfg.cashOverride.reliable; }
  r.total=r.value+(r.cashReliable?r.cash:0);
  return r;
}
