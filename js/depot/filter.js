/**
 * Kombinierbarer Filter für Buchungen.
 *  - Zeitraum (von/bis) gilt immer zusätzlich (UND).
 *  - Die übrigen Bedingungen (Text, Kategorie, Typ, Richtung, Betrag) werden je nach Modus mit UND (alle) oder ODER (mindestens eine) verknüpft;
 *    nicht ausgefüllte Bedingungen zählen nicht mit.
 *  - Text: mehrere Begriffe mit Komma getrennt (ODER); ein vorangestelltes "-" schließt den Begriff aus.
 */
export class TxFilter {
  constructor(c={}){
    this.from=c.from||''; this.to=c.to||''; this.mode=c.mode==='or'?'or':'and';
    this.dir=c.dir||'all'; this.min=c.min===''||c.min==null?null:Number(c.min); this.max=c.max===''||c.max==null?null:Number(c.max);
    this.cats=new Set(c.cats||[]); this.types=new Set(c.types||[]);
    const terms=String(c.text||'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
    this.inc=terms.filter(s=>!s.startsWith('-')); this.exc=terms.filter(s=>s.startsWith('-')&&s.length>1).map(s=>s.slice(1).trim());
  }
  /** Anzahl gesetzter Bedingungen (für die Anzeige) */
  count(){ return this.conditions().length+(this.from?1:0)+(this.to?1:0); }
  conditions(){
    const c=[];
    if(this.inc.length||this.exc.length) c.push('text'); if(this.cats.size) c.push('cat'); if(this.types.size) c.push('type');
    if(this.dir!=='all') c.push('dir'); if(this.min!=null&&!isNaN(this.min)||this.max!=null&&!isNaN(this.max)) c.push('amount');
    return c;
  }
  /** ctx: {payee(t), category(t), text(t)} */
  matches(t,ctx){
    if(this.from&&t.date<this.from) return false;
    if(this.to&&t.date>this.to) return false;
    const conds=this.conditions(); if(!conds.length) return true;
    const test={
      text:()=>{ const s=ctx.text(t).toLowerCase();
        const okInc=!this.inc.length||this.inc.some(x=>s.includes(x)), okExc=!this.exc.some(x=>s.includes(x)); return okInc&&okExc; },
      cat:()=>this.cats.has(ctx.category(t)),
      type:()=>this.types.has(t.type),
      dir:()=>this.dir==='in'?t.amount>0:t.amount<0,
      amount:()=>{ const a=Math.abs(t.amount); return (this.min==null||isNaN(this.min)||a>=this.min)&&(this.max==null||isNaN(this.max)||a<=this.max); }
    };
    return this.mode==='or'?conds.some(k=>test[k]()):conds.every(k=>test[k]());
  }
}
