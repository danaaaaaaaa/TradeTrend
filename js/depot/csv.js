/** CSV-Import: Parser und Normalisierung einer Zeile */
export class CsvParser {
  static parse(text){
    text = text.replace(/^\uFEFF/,'');
    const first = text.split(/\r?\n/,1)[0];
    // Trennzeichen: Tab (aus Tabellen kopiert), Semikolon oder Komma – das häufigste in der Kopfzeile
    const cnt=ch=>first.split(ch).length;
    const delim = [['\t',cnt('\t')],[';',cnt(';')],[',',cnt(',')]].sort((x,y)=>y[1]-x[1])[0][0];
    const rows=[]; let row=[], field='', quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quoted){
        if(c==='"'){ if(text[i+1]==='"'){field+='"';i++;} else quoted=false; }
        else field+=c;
      } else if(c==='"') quoted=true;
      else if(c===delim){ row.push(field); field=''; }
      else if(c==='\n'||c==='\r'){
        if(c==='\r'&&text[i+1]==='\n') i++;
        row.push(field); field='';
        if(row.length>1||row[0]!=='') rows.push(row);
        row=[];
      } else field+=c;
    }
    if(field!==''||row.length){ row.push(field); rows.push(row); }
    if(!rows.length) return [];
    const header = rows.shift().map(h=>h.trim());
    return rows.map(r=>{ const o={}; header.forEach((h,i)=>o[h]=r[i]??''); return o; });
  }
}

/** Datum als yyyy-mm-dd: akzeptiert ISO (auch mit Uhrzeit) und deutsches Format dd.mm.yyyy (z. B. nach Bearbeitung in Excel) */
CsvParser.isoDate=v=>{
  const s=String(v||'').trim();
  if(/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
  const m=/^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:'';
};

export class Transaction {
  /**
   * Baut eine Transaktion direkt aus Feldern (PDF-Import). Vorzeichen wie im Trade-Republic-CSV:
   * amount = Geldfluss brutto (Kauf negativ, Verkauf/Ertrag positiv), fee/tax negativ = Abzug.
   */
  static build(f){
    const date=f.date; // ISO yyyy-mm-dd
    const ts=Date.parse(date+'T12:00:00Z');
    if(isNaN(ts)||!f.key) return null;
    const raw={transaction_id:f.key,date,type:f.type,name:f.name||'',symbol:f.symbol||'',shares:f.shares||0,price:f.price||0,
      amount:f.amount||0,fee:f.fee||0,tax:f.tax||0,currency:f.currency||'EUR',description:f.description||'',
      asset_class:f.assetClass||'',counterparty_name:f.counterparty||''};
    return {key:f.key,ts,date,month:date.slice(0,7),year:date.slice(0,4),category:f.category||'',type:f.type,assetClass:f.assetClass||'',
      name:raw.name,symbol:raw.symbol,shares:raw.shares,price:raw.price,amount:raw.amount,fee:raw.fee,tax:raw.tax,
      currency:raw.currency,description:raw.description,counterparty:raw.counterparty_name,mcc:'',raw,src:f.src||''};
  }
  static from(raw){
    const dt = raw.datetime || raw.date;
    if(!dt) return null;
    const d = new Date(dt);
    if(isNaN(d)) return null;
    const n = v => { const x=parseFloat(v); return isNaN(x)?0:x; };
    const date = CsvParser.isoDate(raw.date) || d.toISOString().slice(0,10);
    // Eindeutiger Schlüssel: transaction_id, sonst Kombination aus Feldern
    const key = raw.transaction_id || ['x',raw.datetime,raw.type,raw.amount,raw.symbol||raw.name,raw.shares].join('|');
    return {
      key, ts:d.getTime(), date, month:date.slice(0,7), year:date.slice(0,4),
      category:raw.category||'', type:raw.type||'', assetClass:raw.asset_class||'',
      name:raw.name||'', symbol:raw.symbol||'',
      shares:n(raw.shares), price:n(raw.price), amount:n(raw.amount), fee:n(raw.fee), tax:n(raw.tax),
      currency:raw.currency||'EUR', description:raw.description||'',
      counterparty:raw.counterparty_name||'', mcc:raw.mcc_code||'', raw
    };
  }
}
