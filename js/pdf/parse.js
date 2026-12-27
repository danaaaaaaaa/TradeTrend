/**
 * Erkennung und Auswertung von Dokumenten anhand ihrer Textzeilen (rein funktional, ohne Browser-Abhängigkeit).
 * Ergebnis je Dokument: {type, label, tx:[Felder für Transaction.build ohne src], warnings:[]}
 * Unterstützt: Sammelabrechnung/Sparplan, Wertpapierabrechnung (Kauf/Verkauf), Ertragsabrechnung, Kontoauszug.
 * Nur die Sammelabrechnung ist mit einem echten Beispiel getestet, die übrigen Parser sind allgemeine Heuristiken –
 * Unsicheres wird als Warnung am Dokument vermerkt.
 */
const NUM='[\\d.]*\\d,\\d+';
const DATE='\\d{2}\\.\\d{2}\\.\\d{4}';

/** "1.234,56" -> 1234.56 (Zahlen mit Vorzeichen am Ende oder Anfang werden unterstützt) */
export function num(s){
  if(s==null) return NaN;
  let t=String(s).trim(), neg=false;
  if(/^-|-$/.test(t)) neg=true;
  t=t.replace(/[^\d.,]/g,'').replace(/\./g,'').replace(',','.');
  const v=parseFloat(t); return neg?-v:v;
}
export function isoDate(s){ const m=/(\d{2})\.(\d{2})\.(\d{4})/.exec(s||''); return m?`${m[3]}-${m[2]}-${m[1]}`:null; }

/** ISIN-Prüfsumme (Luhn über die in Zahlen umgewandelten Buchstaben) */
export function isValidIsin(s){
  if(!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(s)) return false;
  const digits=[...s].map(c=>/\d/.test(c)?c:String(c.charCodeAt(0)-55)).join('');
  let sum=0, dbl=false;
  for(let i=digits.length-1;i>=0;i--){ let d=+digits[i]; if(dbl){ d*=2; if(d>9) d-=9; } sum+=d; dbl=!dbl; }
  return sum%10===0;
}
/** Versucht typische OCR-Verwechslungen (O/0, I/1, S/5, B/8, Z/2) zu korrigieren */
export function repairIsin(s){
  if(isValidIsin(s)) return s;
  const alt={O:'0',0:'O',I:'1',1:'I',S:'5',5:'S',B:'8',8:'B',Z:'2',2:'Z'};
  const pos=[...s].map((c,i)=>i>=2&&alt[c]?i:-1).filter(i=>i>=0).slice(0,6);
  for(let mask=1;mask<(1<<pos.length);mask++){
    const a=[...s]; pos.forEach((p,j)=>{ if(mask&(1<<j)) a[p]=alt[a[p]]; });
    const c=a.join(''); if(isValidIsin(c)) return c;
  }
  return null;
}
/** Erste gültige ISIN im Text (optional mit OCR-Reparatur) */
export function findIsin(text){
  for(const m of text.matchAll(/\b[A-Z]{2}[A-Z0-9]{9}[\dOIlSB]\b/g)){
    const r=repairIsin(m[0].replace('l','1')); if(r) return r;
  }
  return null;
}

/** Schneller, nicht kryptografischer Hash (FNV-1a) für Schlüssel */
export function fnv(s){ let h=0x811c9dc5; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,0x01000193); } return (h>>>0).toString(36); }

const assetClassOf=name=>/ETF|FUND|FONDS|UCITS|ISHARES|XTRACKERS|LYXOR|AMUNDI|VANGUARD|SPDR/i.test(name||'')?'FUND':'STOCK';
const sumMatches=(lines,re)=>lines.reduce((s,l)=>{ const m=re.exec(l); return m?s+Math.abs(num(m[1])):s; },0);
const fix2=v=>Math.round(v*100)/100;
/** Entfernt führende OCR-Zeichen (Doppelpunkt, Striche, Rahmenreste) von Namen */
const clean=s=>String(s).replace(/\s+/g,' ').replace(/^[\s:|.\-—_]+/,'').trim();

/** Zählt gleiche Schlüssel innerhalb eines Dokuments hoch (gleiche Zeile zweimal im selben PDF bleibt erhalten) */
function uniqueKeys(list){
  const seen=new Map();
  for(const t of list){ const n=(seen.get(t.key)||0)+1; seen.set(t.key,n); if(n>1) t.key+='|'+n; }
}

/* ---------- Sammelabrechnung / Sparplan ---------- */
function parseSettlement(lines,text){
  const rowRe=new RegExp(`(Verkauf|Kauf|Kaut)\\s+(${DATE})\\s+(${DATE})\\s+(${NUM})\\s+(${NUM})\\s*(EUR|USD|CHF|GBP)?\\s*(${NUM})`);
  const rows=lines.map(l=>rowRe.exec(l)).filter(Boolean);
  if(!rows.length) return null;
  const warnings=[], isin=findIsin(text);
  if(!isin) warnings.push('ISIN nicht lesbar – Position über Namen zugeordnet');
  const name=clean((/Bezeichnung\s+(.+)/i.exec(text)||[])[1]||isin||'Unbekannt');
  const order=(/Auftrags-?\s*Nr\.?\s*[:.]?\s*(\d+)/i.exec(text)||[])[1]||'';
  const tx=rows.map(m=>{
    const buy=m[1]!=='Verkauf', shares=num(m[4]), price=num(m[5]), amt=num(m[7]), date=isoDate(m[2]);
    if(Math.abs(shares*price-amt)>Math.max(0.05,amt*0.01)) warnings.push(`${m[2]}: Stück × Kurs ≠ Betrag (${shares} × ${price} ≠ ${amt}) – bitte prüfen`);
    return {key:['pdf-s',isin||name,buy?'B':'S',date,shares,amt,order].join('|'),date,type:buy?'BUY':'SELL',name,symbol:isin||'',
      shares,price,amount:buy?-amt:amt,currency:m[6]||'EUR',assetClass:assetClassOf(name),description:'Sparplan-Sammelabrechnung '+order};
  });
  return {type:'settlement',label:'Sammelabrechnung / Sparplan',tx,warnings};
}

/* ---------- Einzelabrechnung Kauf/Verkauf ---------- */
function parseOrder(lines,text){
  const head=lines.slice(0,40).join('\n');
  const dir=(/\b(Verkauf|Kauf)\b/i.exec(head)||[])[1]; if(!dir) return null;
  const isin=findIsin(text); if(!isin) return null;
  const sh=new RegExp(`(?:Stück|St\\.|Nominale?)\\s*:?\\s*(${NUM}|\\d+)`,'i').exec(text);
  const kw=new RegExp(`Kurswert\\s*:?\\s*(?:EUR\\s*)?(${NUM})`,'i').exec(text);
  if(!sh||!kw) return null;
  const px=new RegExp(`(?:Ausf\\.?-?\\s*Kurs|Kurs)\\s*:?\\s*(?:EUR\\s*)?(${NUM})`,'i').exec(text);
  const date=isoDate((new RegExp(`(?:Schlusstag|Handelstag|Ausführungstag|Geschäftstag)\\D{0,25}(${DATE})`,'i').exec(text)||[])[1]||(new RegExp(DATE).exec(text)||[])[0]);
  if(!date) return null;
  const buy=/^kauf/i.test(dir), shares=num(sh[1]), gross=num(kw[1]);
  const fee=sumMatches(lines,new RegExp(`(?:Provision|Entgelt|Gebühr|Spesen|Courtage)[^\\d\\n]*(${NUM})`,'i'));
  const tax=sumMatches(lines,new RegExp(`(?:Kapitalertragsteuer|Solidaritätszuschlag|Kirchensteuer)[^\\d\\n]*(${NUM})`,'i'));
  const name=clean((/(?:Wertpapier-?Bezeichnung|Bezeichnung|Wertpapier)\s*:?\s*(.+)/i.exec(text)||[])[1]||isin).slice(0,80);
  const order=(/Auftrags-?\s*Nr\.?\s*[:.]?\s*(\d+)/i.exec(text)||[])[1]||'';
  const warnings=[];
  if(px&&Math.abs(shares*num(px[1])-gross)>Math.max(0.05,gross*0.01)) warnings.push('Stück × Kurs ≠ Kurswert – bitte prüfen');
  return {type:'order',label:buy?'Wertpapierkauf':'Wertpapierverkauf',warnings,tx:[{
    key:['pdf-o',isin,buy?'B':'S',date,shares,gross,order].join('|'),date,type:buy?'BUY':'SELL',name,symbol:isin,shares,
    price:px?num(px[1]):gross/shares,amount:buy?-gross:gross,fee:-fix2(fee),tax:buy?0:-fix2(tax),currency:'EUR',assetClass:assetClassOf(name),description:'Abrechnung '+order}]};
}

/* ---------- Ertragsabrechnung ---------- */
function parseIncome(lines,text){
  if(!/Dividende|Ertragsgutschrift|Ausschüttung|Zinsgutschrift|Zinsabrechnung|Ertragsabrechnung/i.test(text)||/\b(Kauf|Verkauf)abrechnung/i.test(text)) return null;
  const isInterest=/Zinsgutschrift|Zinsabrechnung|Habenzinsen/i.test(text)&&!/Dividende|Ausschüttung/i.test(text);
  const isin=findIsin(text); if(!isin&&!isInterest) return null;
  const date=isoDate((new RegExp(`(?:Zahltag|Valuta|Zahlbarkeitstag|Gutschrift|Datum)\\D{0,25}(${DATE})`,'i').exec(text)||[])[1]||(new RegExp(DATE).exec(text)||[])[0]);
  if(!date) return null;
  const g=new RegExp(`(?:Brutto(?:betrag)?|Ertrag|Zinsertrag)\\D{0,25}(${NUM})`,'i').exec(text);
  const n=new RegExp(`(?:Ausmachender Betrag|Nettobetrag|Gutschrift)\\D{0,25}(${NUM})`,'i').exec(text);
  const tax=sumMatches(lines,new RegExp(`(?:Kapitalertragsteuer|Solidaritätszuschlag|Kirchensteuer|Quellensteuer)[^\\d\\n]*(${NUM})`,'i'));
  if(!g&&!n) return null;
  const warnings=[]; let gross=g?num(g[1]):num(n[1])+tax;
  const net=n?num(n[1]):gross-tax;
  if(g&&n&&Math.abs(gross-tax-net)>0.02) warnings.push('Brutto − Steuern ≠ Netto – bitte prüfen');
  const name=clean((/(?:Wertpapier-?Bezeichnung|Bezeichnung)\s*:?\s*(.+)/i.exec(text)||[])[1]||isin||'Zinsen').slice(0,80);
  const type=isInterest?'INTEREST_PAYMENT':(/Ausschüttung|Fonds|ETF/i.test(text)?'DISTRIBUTION':'DIVIDEND');
  return {type:'income',label:isInterest?'Zinsabrechnung':'Ertragsabrechnung',warnings,tx:[{
    key:['pdf-i',isin||'zins',type,date,gross,net].join('|'),date,type,name,symbol:isin||'',amount:gross,tax:-fix2(tax),assetClass:isInterest?'':assetClassOf(name),description:'Ertragsabrechnung'}]};
}

/* ---------- Kontoauszug ---------- */
function parseStatement(lines,text){
  if(!/Kontoauszug|Kontostand|Buchungstag|Umsatz/i.test(text)) return null;
  const iban=((/\b(DE\d{2}(?:\s?\d{4}){4}\s?\d{2})\b/.exec(text)||[])[1]||'konto').replace(/\s/g,'');
  const dm=new RegExp(DATE).exec(text), docYear=dm?+dm[0].slice(6):new Date().getFullYear(), docMonth=dm?+dm[0].slice(3,5):12;
  const rowRe=new RegExp(`^\\D{0,3}(\\d{2})\\.(\\d{2})\\.(\\d{4})?\\s+(?:\\d{2}\\.\\d{2}\\.(?:\\d{4})?\\s+)?(.+?)\\s+([+-]?\\s?${NUM})\\s*([SH+-])?$`);
  const rows=[]; let cur=null;
  for(const l of lines){
    const m=rowRe.exec(l);
    if(m&&!/Kontostand|Saldo/i.test(l)){
      const mo=+m[2]; let y=m[3]?+m[3]:docYear; if(!m[3]&&mo>docMonth+6) y--;
      let amt=num(m[5].replace(/\s/g,'')), sign=m[6]||'';
      cur={date:`${y}-${m[2]}-${m[1]}`,text:m[4].trim(),amt:Math.abs(amt),neg:amt<0||sign==='S'||sign==='-',sure:!!sign||/[+-]/.test(m[5])};
      rows.push(cur);
    } else if(cur&&!/Kontostand|Saldo|Seite \d|IBAN|BIC/i.test(l)&&l.length<90&&!/^\d{2}\.\d{2}\./.test(l)) cur.text+=' '+l;
    else cur=null;
  }
  if(rows.length<1) return null;
  const warnings=[]; let unsure=0;
  for(const r of rows) if(!r.sure){ unsure++; r.neg=!/Gutschrift|Eingang|Gehalt|Zinsen|Lohn|Erstattung|Rückbuchung/i.test(r.text); }
  if(unsure) warnings.push(`${unsure} Buchung(en) ohne Vorzeichen – Eingang/Ausgang geschätzt`);
  // Plausibilität: Anfangssaldo + Buchungen = Endsaldo
  const bal=re=>{ const m=new RegExp(`${re}\\D{0,30}?(-?\\s?${NUM})\\s*([SH+-])?`,'i').exec(text); if(!m) return null; const v=num(m[1].replace(/\\s/g,'')); return m[2]==='S'?-Math.abs(v):v; };
  const open=bal('(?:Alter Kontostand|Anfangssaldo|Saldo alt|Kontostand alt)'), close=bal('(?:Neuer Kontostand|Endsaldo|Saldo neu|Kontostand neu)');
  const sum=rows.reduce((s,r)=>s+(r.neg?-r.amt:r.amt),0);
  const rowDates=rows.map(r=>r.date).sort();
  const tx=rows.map(r=>({key:['pdf-b',iban,r.date,(r.neg?-r.amt:r.amt).toFixed(2),fnv(r.text)].join('|'),date:r.date,type:r.neg?'BANK_OUT':'BANK_IN',
    name:r.text.slice(0,70),counterparty:r.text.slice(0,70),amount:r.neg?-r.amt:r.amt,description:r.text.slice(0,200)}));
  const check=open!=null&&close!=null?balanceCheck(iban,open,close,tx,rowDates[0],rowDates[rowDates.length-1],warnings):null;
  return {type:'statement',label:'Kontoauszug',tx,warnings,check};
}


/**
 * Kontostandprüfung eines Auszugs: Anfangssaldo + Summe der Buchungen muss dem Endsaldo entsprechen.
 * Bei Abweichung wird eine Warnung mit dem betroffenen Zeitraum ergänzt (dort fehlen vermutlich Buchungen).
 */
function balanceCheck(iban,open,close,tx,from,to,warnings){
  const sum=Math.round(tx.reduce((s,t)=>s+t.amount,0)*100)/100;
  const diff=Math.round((open+sum-close)*100)/100;      // berechnet minus ausgewiesen
  if(Math.abs(diff)>0.009&&!warnings.some(w=>w.startsWith('Summenprüfung')))
    warnings.push(`Summenprüfung: Anfangssaldo ${open.toFixed(2)} + Buchungen ${sum.toFixed(2)} ≠ Endsaldo ${close.toFixed(2)}`);
  if(Math.abs(diff)>0.009) warnings.push(`Kontostand weicht um ${Math.abs(diff).toFixed(2)} € ab: Im Zeitraum ${from} bis ${to} fehlen vermutlich Buchungen (netto ${(-diff).toFixed(2)} €).`);
  return {iban,open,close,sum,diff,from,to,count:tx.length};
}

/* ---------- Kontoauszug mit mehrzeiligen Buchungen (z. B. C24): "Buchung Valuta Transaktionsinformation Betrag" ---------- */
/** Behebt OCR-Fehler beim Vorzeichen: Welche Buchungen ohne Vorzeichen müssen Gutschriften sein, damit die Summe stimmt? */
function solveUnsure(rows,target){
  const base=rows.reduce((s,r)=>s+(r.neg?-r.cents:r.cents),0), diff=target-base;
  const idx=rows.map((r,i)=>r.sure?-1:i).filter(i=>i>=0).slice(0,22);
  if(diff===0) return {ok:true,flip:[]};
  let found=[], n=idx.length;
  const dfs=(i,sum,pick)=>{ if(found.length>1) return; if(i===n){ if(sum===diff) found.push([...pick]); return; }
    dfs(i+1,sum,pick); pick.push(idx[i]); dfs(i+1,sum+2*rows[idx[i]].cents,pick); pick.pop(); };
  dfs(0,0,[]);
  return found.length===1?{ok:true,flip:found[0]}:{ok:false,flip:[],ambiguous:found.length>1};
}

function parseStatementMulti(lines,text){
  const rowRe=new RegExp(`^\\D{0,3}(\\d{2})\\.(\\d{2})\\.\\s+\\d{2}\\.\\d{2}\\.\\s+([A-Za-zÄÖÜäöüß][\\wÄÖÜäöüß -]{3,40}?)\\s+([+-]?\\s?${NUM})\\s*€?$`);
  const STOP=/Seite \d+ von|Ust\.?-?ID|Bank GmbH|Buchung\s+Valuta|Gemeinschaftskonto|Zusammenfassung|Startsaldo|Endsaldo|Kontobelastungen|Kontogutschriften|Weitere Informationen/i;
  const rows=[]; let cur=null;
  for(const l of lines){
    const m=rowRe.exec(l);
    if(m){ const raw=m[4].replace(/\s/g,''); const cents=Math.round(Math.abs(num(raw))*100);
      cur={dm:[m[1],m[2]],art:m[3].trim(),cents,sure:/^[+-]/.test(raw),neg:raw.startsWith('-'),lines:[]}; rows.push(cur); }
    else if(STOP.test(l)) cur=null;
    else if(cur&&l.replace(/[^A-Za-zÄÖÜäöüß0-9]/g,'').length>=3&&cur.lines.length<5) cur.lines.push(l);
  }
  if(!rows.length||!/Buchung\s+Valuta|Transaktionsinformation|Kontoauszug/i.test(text)) return null;
  const warnings=[];
  // Zeitraum und Jahr: "01.12.2026 - 27.12.2026"
  const per=new RegExp(`(${DATE})\\s*[-–]\\s*(${DATE})`).exec(text);
  const endYear=per?+per[2].slice(6):new Date().getFullYear(), endMonth=per?+per[2].slice(3,5):12;
  const g=re=>{ const m=new RegExp(`${re}[^\\d-]{0,250}?(-?\\s?${NUM})`,'i').exec(text); return m?Math.round(num(m[1].replace(/\s/g,''))*100):null; };
  const open=g('Startsaldo'), close=g('Endsaldo');
  // Vorzeichen ohne +/-: Standard Ausgang (Karte, Lastschrift …), Gutschriftsworte Eingang
  for(const r of rows) if(!r.sure) r.neg=!/Gutschrift|Gehalt|Eingang|Lohn|Erstattung/i.test(r.art);
  const unsure=rows.filter(r=>!r.sure).length;
  let sumOk=null;
  if(open!=null&&close!=null){
    const sol=solveUnsure(rows,close-open);
    if(sol.ok) sol.flip.forEach(i=>{ rows[i].neg=!rows[i].neg; if(sol.flip.length) warnings.push(`Vorzeichen einer Buchung per Summenprüfung korrigiert (${rows[i].dm.join('.')}.)`); });
    else warnings.push('Summenprüfung: Anfangssaldo + Buchungen ≠ Endsaldo'+(sol.ambiguous?' (Vorzeichen nicht eindeutig korrigierbar)':'')+' – bitte prüfen');
  } else if(unsure) warnings.push(`${unsure} Buchung(en) ohne Vorzeichen – Eingang/Ausgang geschätzt`);
  const iban=((/\bIBAN\D{0,3}\s*(DE\d{2}(?:\s?\d{4}){4}\s?\d{2})/.exec(text)||[])[1]||'konto').replace(/\s/g,'');
  const tx=rows.map(r=>{
    const mo=+r.dm[1], y=mo>endMonth+6?endYear-1:endYear, date=`${y}-${r.dm[1]}-${r.dm[0]}`;
    const cp=r.lines.find(x=>!/^(IBAN|REF|RG|Kunde)\b/i.test(x))||'';
    const purpose=r.lines.filter(x=>x!==cp).join(' ').replace(/\s+/g,' ');
    const sgn=r.neg?-1:1;
    return {key:['pdf-b',iban,date,(sgn*r.cents/100).toFixed(2),fnv((cp||r.art).toLowerCase().replace(/[^a-z]/g,'').slice(0,20))].join('|'),
      date,type:r.neg?'BANK_OUT':'BANK_IN',name:(cp||r.art).slice(0,70),counterparty:(cp||r.art).slice(0,70),
      amount:sgn*r.cents/100,description:(r.art+(purpose?' · '+purpose:'')).slice(0,250)};
  });
  const iso=d=>d?d.slice(6)+'-'+d.slice(3,5)+'-'+d.slice(0,2):null;
  const dates=tx.map(t=>t.date).sort();
  const check=open!=null&&close!=null?balanceCheck(iban,open/100,close/100,tx,per?iso(per[1]):dates[0],per?iso(per[2]):dates[dates.length-1],warnings):null;
  return {type:'statement',label:'Kontoauszug',tx,warnings,check};
}

/** Erkennt die Dokumentart und liefert die Buchungen; null = nicht erkannt */
export function parseDocument(lines){
  const text=lines.join('\n');
  const isDepotDoc=/Sammelabrechnung|Wertpapierabrechnung/i.test(text);
  const res=(!isDepotDoc&&parseStatementMulti(lines,text))||(!isDepotDoc&&parseStatement(lines,text))
    ||parseSettlement(lines,text)||parseOrder(lines,text)||parseIncome(lines,text)||parseStatement(lines,text);
  if(!res) return null;
  uniqueKeys(res.tx);
  return res;
}
