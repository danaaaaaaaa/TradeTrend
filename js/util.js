/** Gemeinsame Konstanten und Hilfsfunktionen */
export const PALETTE = ['#3b82f6','#16a34a','#f59e0b','#ef4444','#0ea5e9','#06b6d4','#64748b','#84cc16','#f97316','#1e40af','#14b8a6','#94a3b8'];
export const TYPE_LABELS = {CUSTOMER_INBOUND:'Einzahlung',CUSTOMER_OUTBOUND:'Auszahlung',BUY:'Kauf',SELL:'Verkauf',DIVIDEND:'Dividende',DISTRIBUTION:'Ausschüttung',EARNINGS:'Vorabpauschale',TAX_OPTIMIZATION:'Steuerkorrektur',INTEREST_PAYMENT:'Zinsen',CARD_TRANSACTION:'Kartenzahlung',BANK_IN:'Gutschrift (Konto)',BANK_OUT:'Belastung (Konto)'};
export const MCC_LABELS = {5411:'Supermärkte',5812:'Restaurants',5814:'Fast Food',5541:'Tankstellen',5542:'Tankstellen',4111:'Nahverkehr',4121:'Taxi',5912:'Apotheken',5311:'Kaufhäuser',5999:'Einzelhandel',7011:'Hotels',4511:'Fluglinien',5499:'Lebensmittel',5651:'Bekleidung',4814:'Telekom',5942:'Bücher',5817:'Digitale Güter',5815:'Digitale Medien',7832:'Kino'};

/** Formatierungs-Helfer (deutsches Zahlenformat) */
export class Fmt {
  static currency = 'EUR';
  static eur(v){ return new Intl.NumberFormat('de-DE',{style:'currency',currency:Fmt.currency}).format(v||0); }
  static short(v){ const a=Math.abs(v); return a>=1e6?(v/1e6).toFixed(1)+' Mio':a>=1e3?(v/1e3).toFixed(a>=1e4?0:1)+' Tsd':String(Math.round(v)); }
  static num(v,max=6){ return new Intl.NumberFormat('de-DE',{maximumFractionDigits:max}).format(v||0); }
  static date(s){ return s ? s.split('-').reverse().join('.') : ''; }
  static month(m){ const [y,mo]=m.split('-'); return new Date(+y,+mo-1,1).toLocaleDateString('de-DE',{month:'short',year:'2-digit'}); }
  static esc(s){ return String(s??'').replace(/[&<>"'`]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','`':'&#96;'}[c])); }
  static cls(v){ return v>0?'pos':v<0?'neg':''; }
  static label(t){ return TYPE_LABELS[t]||t||'–'; }
}

/** Kurzform für document.getElementById */
export const $ = id => document.getElementById(id);

/** SHA-256 als Hex-String (für Datei-Duplikate und Schlüssel) */
export async function sha256Hex(data){
  const buf = typeof data==='string' ? new TextEncoder().encode(data) : data;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256',buf));
  return [...h].map(b=>b.toString(16).padStart(2,'0')).join('');
}

/** Zufällige ID (URL-sicher) */
export function uid(){
  const a=crypto.getRandomValues(new Uint8Array(9));
  return btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_');
}

/** CSV-Zelle mit Schutz vor Formel-Injection (Excel/Calc führen Zellen mit = + - @ aus) */
export function csvCell(v){
  let s=String(v??'');
  if(/^[=+\-@\t\r]/.test(s)) s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}

/** Datei-Download aus Text oder Bytes */
export function download(name,content,mime){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type:mime}));
  a.download=name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

/** Meldung einblenden */
let toastTimer;
export function toast(msg){
  const t=$('toast'); t.textContent=msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.classList.remove('show'),5000);
}

/** Maximale Dateigrößen (Schutz vor versehentlich riesigen Dateien) */
export const LIMITS = { csv: 25*1024*1024, pdf: 60*1024*1024, backup: 200*1024*1024 };

/**
 * Dateien aus einem Drop-Ereignis; Ordner werden (soweit der Browser es erlaubt) rekursiv durchsucht.
 */
export async function filesFromDrop(e){
  const items=[...(e.dataTransfer.items||[])];
  const entries=items.map(i=>i.webkitGetAsEntry&&i.webkitGetAsEntry()).filter(Boolean);
  if(!entries.length) return [...e.dataTransfer.files];
  const out=[];
  const walk=async en=>{
    if(en.isFile){ out.push(await new Promise((res,rej)=>en.file(res,rej))); return; }
    const rd=en.createReader();
    for(;;){ // readEntries liefert in Blöcken, bis die Liste leer ist
      const batch=await new Promise((res,rej)=>rd.readEntries(res,rej));
      if(!batch.length) break;
      for(const c of batch) await walk(c);
    }
  };
  for(const en of entries) await walk(en);
  return out;
}
