/**
 * Kombinierbarer Filter für Buchungen.
 *  - Zeitraum (von/bis) gilt immer zusätzlich (UND).
 *  - Die übrigen Bedingungen (Text, Kategorie, Typ, Richtung, Betrag) werden je nach Modus mit UND (alle) oder ODER (mindestens eine) verknüpft;
 *    nicht ausgefüllte Bedingungen zählen nicht mit.
 *  - Empfänger/Absender und Verwendungszweck sind getrennte Bedingungen. Jeweils mehrere Begriffe möglich (ODER innerhalb des Feldes:
 *    Name1 und Name2 liefern Buchungen von beiden); ein vorangestelltes "-" bzw. das Feld "ausschließen" schließt Begriffe aus.
 *    Ausschlüsse gelten immer (UND NICHT), auch im ODER-Modus.
 */
export class TxFilter {
  constructor(c={}){
    this.from=c.from||''; this.to=c.to||''; this.mode=c.mode==='or'?'or':'and';
    this.dir=c.dir||'all'; this.min=c.min===''||c.min==null?null:Number(c.min); this.max=c.max===''||c.max==null?null:Number(c.max);
    this.cats=new Set(c.cats||[]); this.types=new Set(c.types||[]);
    this.payee=TxFilter.terms(c.payee); this.purpose=TxFilter.terms(c.purpose);
    // Ausschlüsse ("-Begriff" oder eigenes Feld) gelten immer, unabhängig von UND/ODER
    this.purpose.exc.push(...TxFilter.terms(c.purposeEx).inc);
  }
  /** Begriffe (Liste oder Komma-Text) in einschließende und ausschließende aufteilen */
  static terms(v){
    const a=(Array.isArray(v)?v:String(v||'').split(',')).map(s=>String(s).toLowerCase().trim()).filter(Boolean);
    return {inc:a.filter(s=>!s.startsWith('-')),exc:a.filter(s=>s.startsWith('-')&&s.length>1).map(s=>s.slice(1).trim())};
  }
  /** Anzahl gesetzter Bedingungen (für die Anzeige) */
  count(){ return this.conditions().length+this.excCount()+(this.from?1:0)+(this.to?1:0); }
  excCount(){ return (this.payee.exc.length?1:0)+(this.purpose.exc.length?1:0); }
  conditions(){
    const c=[];
    for(const k of ['payee','purpose']) if(this[k].inc.length) c.push(k); if(this.cats.size) c.push('cat'); if(this.types.size) c.push('type');
    if(this.dir!=='all') c.push('dir'); if(this.min!=null&&!isNaN(this.min)||this.max!=null&&!isNaN(this.max)) c.push('amount');
    return c;
  }
  /** ctx: {payee(t) Name/Empfänger, purpose(t) Verwendungszweck, category(t)} */
  matches(t,ctx){
    if(this.from&&t.date<this.from) return false;
    if(this.to&&t.date>this.to) return false;
    if(this.payee.exc.some(x=>ctx.payee(t).toLowerCase().includes(x))||this.purpose.exc.some(x=>ctx.purpose(t).toLowerCase().includes(x))) return false;
    const conds=this.conditions(); if(!conds.length) return true;
    const test={
      payee:()=>this.payee.inc.some(x=>ctx.payee(t).toLowerCase().includes(x)),
      purpose:()=>this.purpose.inc.some(x=>ctx.purpose(t).toLowerCase().includes(x)),
      cat:()=>this.cats.has(ctx.category(t)),
      type:()=>this.types.has(t.type),
      dir:()=>this.dir==='in'?t.amount>0:t.amount<0,
      amount:()=>{ const a=Math.abs(t.amount); return (this.min==null||isNaN(this.min)||a>=this.min)&&(this.max==null||isNaN(this.max)||a<=this.max); }
    };
    return this.mode==='or'?conds.some(k=>test[k]()):conds.every(k=>test[k]());
  }
}
