import { Fmt, PALETTE, MCC_LABELS, $, toast, download, csvCell, LIMITS, filesFromDrop } from '../util.js';
import { CsvParser, Transaction } from './csv.js';
import { AutoPots } from './autopots.js';
import { Analytics } from './analytics.js';
import { CategoryMembers } from './members.js';
import { CategoryAddPanel } from './catadd.js';
import { IndexMapper } from './indexmap.js';
import { Charts } from './charts.js';
import { DataTable } from './table.js';
import { DepotHistory } from './history.js';
import { TaxCalculator, VorabCalculator } from './tax.js';
import { Categorizer, PurposeAnalyzer } from './categorize.js';
import { BalanceCheck } from './balance.js';
import { TxFilter } from './filter.js';
import { AccountProfile } from './profile.js';
import { Recurring } from './recurring.js';
import { accountSummary } from './summary.js';
import { VIEW_HTML } from './template.js';

/**
 * Ansicht eines Kontos (oder aller Konten zusammen, readonly).
 * host: Element, in das gerendert wird; account: Konto-Objekt; ctx: {prices, save(account), importer, onBack, onLock, readonly}
 */
export class AccountView {
  constructor(host,account,ctx){
    // eigener Container, damit Ereignis-Listener mit der Ansicht verschwinden
    this.parent=host; host=document.createElement('div'); this.parent.appendChild(host);
    this.host=host; this.account=account; this.ctx=ctx; this.prices=ctx.prices; this.readonly=!!ctx.readonly;
    this.charts=new Charts(); this.all=[]; this.view=[]; this.an=null;
    this.taxCfg=account.cfg.taxCfg;
    host.innerHTML=VIEW_HTML;
    this.$=id=>host.querySelector('#'+id);
    $('toast').classList.remove('show');
    this.$('accTitle').textContent=account.name;
    this.buildTables();
    this.bind();
    this.reload();
  }

  /** Aufräumen beim Verlassen der Ansicht */
  destroy(){ Object.values(this.charts.inst).forEach(c=>c.destroy()); this.charts.inst={}; this.host.remove(); }

  get cashAdj(){ return this.account.cfg.cashAdj||0; }
  persist(){ if(!this.readonly) return this.ctx.save(this.account); }

  buildTables(){
    // Positionen: Marktwert und Gewinn/Verlust beziehen sich immer auf den gesamten Bestand (unabhängig vom Zeitraum-Filter)
    const gv=v=>`<span class="${Fmt.cls(v)}">${Fmt.eur(v)}</span>`;
    this.posTable=new DataTable(this.$('posTable'),[
      {label:'Name',val:p=>p.name.toLowerCase(),html:p=>`${Fmt.esc(p.name)}<br><small class="muted">${Fmt.esc(p.symbol)}</small>`},
      {label:'Status',val:p=>p.open?1:0,html:p=>`<span class="badge">${p.open?'offen':'geschlossen'}</span>`},
      {label:'Stück',right:1,val:p=>p.shares,html:p=>Fmt.num(p.shares),sum:p=>0,sumHtml:()=>''},
      {label:'Einstand je Stück',right:1,val:p=>p.avg,html:p=>Fmt.eur(p.avg)},
      {label:'Aktueller Kurs',right:1,val:p=>p.price||0,html:p=>this.priceCell(p)},
      {label:'Einstand (offen)',right:1,val:p=>p.cost||0,html:p=>p.open?Fmt.eur(p.cost):'',sum:p=>p.cost||0,sumHtml:v=>Fmt.eur(v)},
      {label:'Marktwert',right:1,val:p=>p.value||0,html:p=>p.open?Fmt.eur(p.value):'',sum:p=>p.value||0,sumHtml:v=>Fmt.eur(v)},
      {label:'Unrealisiert',right:1,val:p=>p.gain||0,html:p=>p.open?`${gv(p.gain)}<br><small class="${Fmt.cls(p.gain)}">${Fmt.num(p.pct,2)} %</small>`:'',sum:p=>p.open?p.gain:0},
      {label:'Realisiert',right:1,val:p=>p.realized||0,html:p=>p.realized?gv(p.realized):'',sum:p=>p.realized||0},
      {label:'Dividenden',right:1,val:p=>p.dividends,html:p=>`<span class="${Fmt.cls(p.dividends)}">${Fmt.eur(p.dividends)}</span>`,sum:p=>p.dividends},
      {label:'Ergebnis gesamt',right:1,val:p=>p.total||0,html:p=>gv(p.total||0),sum:p=>p.total||0}
    ],{sortIndex:6,searchFn:p=>(p.name+' '+p.symbol).toLowerCase()});
    this.txTable=new DataTable(this.$('txTable'),[
      {label:'Datum',val:t=>t.ts,html:t=>Fmt.date(t.date)},
      {label:'Typ',val:t=>Fmt.label(t.type),html:t=>`<span class="badge">${Fmt.esc(Fmt.label(t.type))}</span>`},
      {label:'Name',val:t=>(t.name||t.counterparty).toLowerCase(),html:t=>Fmt.esc(t.name||t.counterparty)},
      {label:'Stück',right:1,val:t=>t.shares,html:t=>t.shares?Fmt.num(t.shares):''},
      {label:'Kurs',right:1,val:t=>t.price,html:t=>t.price?Fmt.eur(t.price):''},
      {label:'Betrag',right:1,val:t=>t.amount,sum:t=>t.amount,html:t=>`<span class="${Fmt.cls(t.amount)}">${Fmt.eur(t.amount)}</span>`},
      {label:'Gebühr',right:1,val:t=>t.fee,sum:t=>t.fee,html:t=>t.fee?Fmt.eur(t.fee):''},
      {label:'Steuer',right:1,val:t=>t.tax,sum:t=>t.tax,html:t=>t.tax?Fmt.eur(t.tax):''},
      {label:'Kategorie',val:t=>this.catLabel(t),html:t=>Fmt.esc(this.catLabel(t))},
      {label:'Beschreibung',val:t=>t.description,html:t=>Fmt.esc(t.description)}
    ],{sortIndex:0,sumTop:true,searchFn:t=>[t.name,t.symbol,t.counterparty,t.description,t.type,t.date].join(' ').toLowerCase()});
  }

  /* ---------- Ereignisse ---------- */
  bind(){
    const cfg=this.taxCfg;
    this.$('btnBack').onclick=()=>this.ctx.onBack();
    this.$('btnLock').onclick=()=>this.ctx.onLock();
    this.$('btnTheme').onclick=()=>this.ctx.toggleTheme(()=>this.render());
    this.$('period').onchange=()=>this.render();
    this.$('typeFilter').onchange=()=>this.renderTxTable();
    this.$('tabs').onclick=e=>{
      const b=e.target.closest('button'); if(b) this.showTab(b.dataset.tab);
    };
    // Kombinierter Filter: jede Änderung berechnet alle Ansichten neu
    ['fFrom','fTo','fMin','fMax','fCats','fTypes','fDirSeg','fModeSeg'].forEach(id=>this.$(id).onchange=()=>this.render());
    ['fPurpose','fPurposeEx'].forEach(id=>this.$(id).oninput=()=>{ clearTimeout(this.ft); this.ft=setTimeout(()=>this.render(),250); });
    // Namen als Chips: Enter, Komma oder Auswahl aus der Vorschlagsliste fügt hinzu, x entfernt
    this.payeeChips=[];
    const addChip=()=>{ const i=this.$('fPayeeIn'), v=i.value.trim().replace(/,$/,''); i.value=''; if(v&&!this.payeeChips.includes(v)){ this.payeeChips.push(v); this.renderChips(); this.render(); } };
    this.$('fPayeeIn').onkeydown=e=>{ if(e.key==='Enter'||e.key===','){ e.preventDefault(); addChip(); } else if(e.key==='Backspace'&&!e.target.value&&this.payeeChips.length){ this.payeeChips.pop(); this.renderChips(); this.render(); } };
    // Auswahl aus der Vorschlagsliste (kein Tastatur-Input) fügt direkt hinzu
    this.$('fPayeeIn').oninput=e=>{ if(e.inputType==null||e.inputType==='insertReplacementText') addChip(); };
    this.$('fPayeeIn').onchange=()=>{ if([...this.$('payeeList').options].some(o=>o.value===this.$('fPayeeIn').value)) addChip(); };
    this.$('payeeChips').addEventListener('click',e=>{ const x=e.target.closest('[data-rm]'); if(!x) return; this.payeeChips.splice(+x.dataset.rm,1); this.renderChips(); this.render(); });
    this.$('fReset').onclick=()=>{
      ['fFrom','fTo','fMin','fMax','fPurpose','fPurposeEx'].forEach(id=>this.$(id).value=''); this.setRadio('fdir','all'); this.setRadio('fmode','and'); this.payeeChips=[]; this.renderChips();
      [...this.$('fCats').options,...this.$('fTypes').options].forEach(o=>o.selected=false); this.render();
    };
    // Gespeicherte Suchen (Slots): Auswahl lädt den Filter, Speichern legt/aktualisiert einen Slot
    this.$('fSlots').onchange=()=>this.loadSlot(this.$('fSlots').value);
    this.$('fSave').onclick=()=>this.saveSlot();
    this.$('fDel').onclick=()=>this.deleteSlot();
    this.$('recDir').onchange=()=>this.renderRecurring();
    this.$('bankDir').onchange=()=>this.renderBank();
    this.host.addEventListener('click',e=>{ // Zeitraum-Umschalter der Diagramme
      const b=e.target.closest('.rsw button'); if(!b) return;
      const cfg=this.account.cfg; (cfg.chartRange||={})[b.parentNode.dataset.for]=b.dataset.r;
      this.persist(); this.render();
    });
    // Panel "Buchungen zu einer Kategorie hinzufügen" (Mehrfachzuordnung)
    const view=this;
    this.catAdd=new CategoryAddPanel(this.$('catAdd'),{
      get cfg(){ return view.account.cfg; },
      rows:()=>view.all.filter(t=>t.kind==='bankIn'||t.kind==='bankOut'),
      payeeOf:t=>Categorizer.payeeOf(t),
      catOf:t=>Categorizer.categoryOf(t,view.account.cfg.catMap||{},view.extra),
      tokens:t=>Categorizer.tokens(t),
      onChange:()=>{ view.persist(); view.refresh(); },
      toast:m=>toast(m)
    });
    this.$('dupNote').addEventListener('click',e=>this.dupClick(e));
    this.$('anaCat').onchange=()=>{ this.anaCatSel=this.$('anaCat').value; this.renderCatAnalysis(); };
    this.$('anaExport').onclick=()=>this.exportCategory();
    // Kategorien-Übersicht: Zuordnung ändern, eigene Kategorien umbenennen/löschen, Buchungen beim Aufklappen laden
    const co=this.$('catOverview');
    co.addEventListener('change',e=>{
      const k=e.target.dataset.payee; if(k==null||this.readonly) return;
      (this.account.cfg.catMap||={})[k]=e.target.value; this.persist(); this.refresh();
    });
    co.addEventListener('click',e=>{
      const b=e.target.closest('[data-catact]'); if(!b||this.readonly) return;
      const a=b.dataset.catact, name=b.dataset.name;
      if(a==='add') return this.catAdd.open(name);
      if(a==='rm'){ // Zuordnungsregel oder Einzelbuchung entfernen
        const m=this.account.cfg.catMembers?.[name]; if(!m) return;
        const list=m[b.dataset.kind]; const i=list.indexOf(b.dataset.v); if(i>=0) list.splice(i,1);
        this.persist(); return this.refresh();
      }
      this.editCategory(a,name);
    });
    co.addEventListener('toggle',e=>{
      const d=e.target; if(!d.dataset||!d.dataset.cat) return;
      this.catOpen=this.catOpen||new Set(); d.open?this.catOpen.add(d.dataset.cat):this.catOpen.delete(d.dataset.cat);
      if(d.open) this.fillCategory(d);
    },true);
    this.$('indexTable').addEventListener('change',e=>{ // eigene Index-Zuordnung
      const k=e.target.dataset.ix; if(k==null||this.readonly) return;
      const m=(this.account.cfg.indexMap||={}), v=e.target.value.trim().slice(0,40);
      if(v) m[k]=v; else delete m[k];
      this.persist(); this.renderAllocation();
    });
    this.$('recTable').addEventListener('change',e=>{ // Topf einer festen Zahlung wählen
      const k=e.target.dataset.pot; if(k==null||this.readonly) return;
      const m=(this.account.cfg.recPots||={});
      let v=e.target.value;
      if(v==='__new') v=(prompt('Name des neuen Topfs (z. B. Miete)')||'').trim().slice(0,30);
      if(v) m[k]=v; else delete m[k];
      this.persist(); this.renderRecurring();
    });
    this.$('potBody').addEventListener('click',e=>{ // Topf umbenennen/auflösen
      const b=e.target.closest('[data-potact]'); if(!b||this.readonly) return;
      const m=(this.account.cfg.recPots||={}), name=b.dataset.name, info=this.potInfo?.get(name);
      if(b.dataset.potact==='delete'){ if(!confirm(`Topf „${name}“ auflösen? Die Zahlungen bleiben erhalten.`)) return;
        for(const k of Object.keys(m)) if(m[k]===name) delete m[k];
        for(const k of info?.keys||[]) if(!m[k]) m[k]=AutoPots.NONE;   // automatisch zugeordnete Zahlungen nicht erneut einsortieren
      } else { const n=(prompt('Neuer Name des Topfs',name)||'').trim().slice(0,30); if(!n||n===name) return;
        for(const k of Object.keys(m)) if(m[k]===name) m[k]=n;
        for(const k of info?.keys||[]) if(!m[k]||m[k]===AutoPots.NONE) m[k]=n; }
      this.persist(); this.renderRecurring();
    });
    this.$('btnExportCsv').onclick=()=>this.exportCsv();
    this.$('btnDiag').onclick=()=>this.diagnosticExtract();
    // Kategorie eines Empfängers/Absenders ändern
    this.$('payeeTable').addEventListener('change',e=>{
      const k=e.target.dataset.payee; if(k==null||this.readonly) return;
      (this.account.cfg.catMap||={})[k]=e.target.value; this.persist(); this.refresh();
    });
    // Empfänger anklicken: Einzelbuchungen anzeigen (auch aus der Liste der wiederkehrenden Zahlungen)
    this.host.addEventListener('click',e=>{
      const d=e.target.closest('[data-drill]'); if(!d) return;
      if(d.dataset.from==='rec') this.showTab('cats');
      this.showPayee(d.dataset.drill);
    });
    this.$('payeeDetail').addEventListener('click',e=>{ if(e.target.closest('[data-close]')){ this.drill=null; this.$('payeeDetail').hidden=true; } });
    // Verwendungszweck-Begriff einer Kategorie zuordnen
    this.$('purposeTable').addEventListener('change',e=>{
      const k=e.target.dataset.term; if(k==null||this.readonly) return;
      (this.account.cfg.purposeMap||={})[k]=e.target.value; this.persist(); this.refresh();
    });
    // Mehrfachauswahl: Kategorie für mehrere Empfänger auf einmal; eigene Kategorien
    this.$('btnBulk').onclick=()=>{
      if(this.readonly) return;
      const c=this.$('bulkCat').value, map=(this.account.cfg.catMap||={});
      const sel=[...this.$('payeeTable').querySelectorAll('input[data-pick]:checked')];
      if(!sel.length) return toast('Bitte zuerst Empfänger/Absender ankreuzen');
      sel.forEach(i=>{ map[i.dataset.pick]=c; }); this.persist(); this.refresh();
      toast(`${sel.length} Empfänger/Absender: Kategorie „${c}“ zugewiesen`);
    };
    this.$('btnNewCat').onclick=()=>{
      if(this.readonly) return;
      const v=this.$('newCat').value.trim().slice(0,30); if(!v) return;
      const list=(this.account.cfg.customCats||=[]);
      if(!this.cats().includes(v)) list.push(v);
      this.$('newCat').value=''; this.persist(); this.renderBank();
    };
    this.$('payeeTable').addEventListener('change',e=>{
      if(e.target.id==='pickAll') this.$('payeeTable').querySelectorAll('input[data-pick]').forEach(i=>{ i.checked=e.target.checked; });
    });
    if(this.readonly){
      // Gesamtansicht: nur lesen – Import, Rechner und Datenverwaltung gehören zu den einzelnen Konten
      this.$('btnUpload').hidden=true;
      this.host.querySelectorAll('[data-tab=tax],[data-tab=data]').forEach(b=>b.hidden=true);
      this.host.querySelectorAll('.dz').forEach(z=>z.hidden=true);
      return;
    }
    const pick=()=>this.$('file').click();
    this.$('btnUpload').onclick=pick;
    this.$('file').onchange=e=>{ this.handleFiles([...e.target.files]); e.target.value=''; };
    // Ablagefeld: Klick/Enter öffnet die Dateiauswahl, Ablegen startet den Import
    this.host.querySelectorAll('.dz').forEach(z=>{
      z.onclick=pick;
      z.onkeydown=e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); pick(); } };
      z.ondragover=e=>{ e.preventDefault(); z.classList.add('over'); };
      z.ondragleave=()=>z.classList.remove('over');
      z.ondrop=async e=>{ e.preventDefault(); e.stopPropagation(); z.classList.remove('over'); this.handleFiles(await filesFromDrop(e)); };
    });
    // Außerhalb der Felder: Browser soll abgelegte Dateien nicht selbst öffnen
    this.host.addEventListener('dragover',e=>e.preventDefault());
    this.host.addEventListener('drop',e=>e.preventDefault());
    // Freibetrag-Rechner
    this.$('taxAllowance').value=cfg.allowance; this.$('taxUsed').value=cfg.used; this.$('taxChurch').value=String(cfg.church);
    ['taxAllowance','taxUsed','taxChurch'].forEach(id=>this.$(id).onchange=()=>{
      cfg.allowance=Math.max(0,parseFloat(this.$('taxAllowance').value)||0);
      cfg.used=Math.max(0,parseFloat(this.$('taxUsed').value)||0);
      cfg.church=parseFloat(this.$('taxChurch').value)||0;
      this.persist(); this.renderTax();
    });
    this.$('btnUsedEstimate').onclick=()=>{
      const y=this.$('taxYear').value||String(new Date().getFullYear()), cur=y===String(new Date().getFullYear());
      const e=this.usedAllowanceEstimate(y);
      // nur für das laufende Jahr wird der Wert in den Rechner übernommen; frühere Jahre dienen dem Abgleich mit dem Steuerreport
      if(cur){ cfg.used=Math.round(e.used*100)/100; this.$('taxUsed').value=cfg.used; this.persist(); this.renderTax(); }
      this.renderUsedBreakdown(e);
      toast(`Genutzter Freibetrag ${e.year}: ${Fmt.eur(e.used)} von ${Fmt.eur(e.cap)}${cur?' (übernommen)':' (nur Anzeige)'}`);
    };
    this.$('taxVorab').checked=!!cfg.useVorab; // Anrechnung der Vorabpauschale: optional, standardmäßig aus
    this.$('taxVorab').onchange=()=>{ cfg.useVorab=this.$('taxVorab').checked; this.persist(); this.renderTax(); };
    ['taxCarryStock','taxCarryGeneral'].forEach(id=>{
      this.$(id).value=cfg[id==='taxCarryStock'?'carryStock':'carryGeneral']||0;
      this.$(id).onchange=()=>{ cfg.carryStock=Math.max(0,parseFloat(this.$('taxCarryStock').value)||0); cfg.carryGeneral=Math.max(0,parseFloat(this.$('taxCarryGeneral').value)||0); this.persist(); this.renderTax(); };
    });
    this.$('cashAdj').value=this.cashAdj;
    this.$('cashAdj').onchange=()=>{
      this.account.cfg.cashAdj=parseFloat(this.$('cashAdj').value)||0;
      this.persist(); this.renderNow();
    };
    this.$('btnReloadPrices').onclick=async()=>{ await this.prices.load(); this.renderTax(); this.renderNow(); this.renderHistory(); toast('Kurse neu geladen'); };
    this.$('btnIsins').onclick=()=>this.exportIsins();
    this.$('posTable').addEventListener('click',e=>{
      const k=e.target.closest('[data-pxreset]')?.dataset.pxreset; if(k==null) return;
      delete cfg.px[k]; this.persist(); this.render();
    });
    this.$('taxTable').addEventListener('click',e=>{
      const k=e.target.closest('[data-pxreset]')?.dataset.pxreset; if(k==null) return;
      delete cfg.px[k]; this.persist(); this.renderTax(); this.renderNow(); this.renderHistory();
    });
    this.$('posTable').addEventListener('change',e=>{
      const k=e.target.dataset.px; if(k==null) return;
      const v=parseFloat(e.target.value.replace(',','.'));
      if(isNaN(v)||v<=0) delete cfg.px[k]; else cfg.px[k]=v;
      this.persist(); this.render();
    });
    this.$('taxTable').addEventListener('click',e=>{
      const th=e.target.closest('th[data-i]'); if(!th) return;
      const i=+th.dataset.i, st=this.taxSort||(this.taxSort={i:0,dir:1});
      this.taxSort=st.i===i?{i,dir:-st.dir}:{i,dir:i===0?1:-1}; // Zahlenspalten zuerst absteigend
      this.drawTaxTable();
    });
    this.$('taxTable').addEventListener('change',e=>{
      const el=e.target, k=el.dataset.k; if(!k) return;
      if(el.classList.contains('tf')) cfg.tf[k]=parseFloat(el.value);
      else { const v=parseFloat(el.value.replace(',','.')); if(isNaN(v)||v<=0) delete cfg.px[k]; else cfg.px[k]=v; }
      this.persist(); this.renderTax(); this.renderNow(); this.renderHistory(); // Kurs wirkt auch auf Depotwert
    });
    this.$('btnExportJson').onclick=()=>download('depot-backup.json',JSON.stringify(this.all.map(t=>t.raw)),'application/json');
    this.$('btnClear').onclick=async()=>{
      if(confirm('Wirklich alle Daten dieses Kontos löschen?')){ this.account.tx=[]; this.account.log=[]; await this.persist(); this.reload(); toast('Alle Daten des Kontos gelöscht'); }
    };
    this.$('importLog').addEventListener('click',async e=>{
      const id=e.target.dataset.undo; if(!id) return;
      if(!confirm('Diesen Import rückgängig machen? Die zugehörigen Transaktionen werden entfernt.')) return;
      this.account.tx=this.account.tx.filter(t=>t.src!==id); this.account.log=this.account.log.filter(l=>l.id!==id);
      await this.persist(); this.reload(); toast('Import rückgängig gemacht');
    });
  }

  /* ---------- Import ---------- */
  /** Fügt neue Transaktionen hinzu (Duplikate über den Schlüssel erkannt); liefert {added, skipped} */
  addTransactions(items,logEntry){
    const known=new Set(this.account.tx.map(t=>t.key)); let added=0;
    for(const t of items){ if(known.has(t.key)) continue; known.add(t.key); t.src=logEntry.id; this.account.tx.push(t); added++; }
    Object.assign(logEntry,{added,skipped:items.length-added});
    this.account.log.unshift(logEntry); this.account.log=this.account.log.slice(0,500);
    return logEntry;
  }

  /** Erkennt die Dateiart (PDF per Dateikopf, JSON/CSV per Endung und Inhalt) und startet den passenden Import */
  async handleFiles(files){
    const pdf=[], data=[], other=[];
    for(const f of files){
      const head=new TextDecoder().decode(await f.slice(0,8).arrayBuffer());
      if(head.startsWith('%PDF-')) pdf.push(f);
      else if(/\.(csv|tsv|json|txt)$/i.test(f.name)||/^[\[{\uFEFF]|^datetime|^"?date/i.test(head)) data.push(f);
      else other.push(f.name);
    }
    if(other.length) toast(`Nicht unterstützt (übersprungen): ${other.slice(0,5).join(', ')}${other.length>5?' …':''}`);
    if(data.length) await this.handleCsv(data);
    if(pdf.length) await this.handlePdf(pdf);
  }

  async handleCsv(files){
    if(!files.length) return;
    let added=0, skipped=0; const errors=[];
    for(const f of files){
      try{
        if(f.size>LIMITS.csv) throw new Error('Datei zu groß (max. 25 MB)');
        const text=await f.text();
        let raws=f.name.toLowerCase().endsWith('.json')?JSON.parse(text):CsvParser.parse(text);
        if(!Array.isArray(raws)||raws.some(r=>!r||typeof r!=='object')) throw new Error('unerwartetes Format');
        const items=raws.map(r=>Transaction.from(r)).filter(Boolean);
        if(!items.length){ errors.push(`${f.name}: keine gültigen Zeilen`); continue; }
        const l=this.addTransactions(items,{id:crypto.randomUUID(),when:new Date().toLocaleString('de-DE'),name:f.name,kind:'csv',type:'CSV',warnings:[]});
        added+=l.added; skipped+=l.skipped;
      }catch(e){ errors.push(`${f.name}: ${e.message}`); }
    }
    await this.persist(); this.reload();
    toast(`${added} neu gespeichert, ${skipped} bereits vorhanden`+(errors.length?` – Fehler: ${errors.join('; ')}`:''));
  }

  async handlePdf(files){
    if(!files.length) return;
    if(this.busy) return toast('Es läuft bereits ein PDF-Import');
    this.busy=true; this.ctx.setBusy(true);
    const box=this.$('pdfProgress'); box.hidden=false;
    try{
      const res=await this.ctx.importer.run(files,{
        knownHashes:new Set(this.account.log.filter(l=>l.hash).map(l=>l.hash)),
        box, tabs:this.$('tabs'),
        add:(items,entry)=>this.addTransactions(items,entry),
        persist:()=>this.persist()
      });
      await this.persist(); this.reload();
      this.renderBalanceCheck();
      const bi=BalanceCheck.analyze(this.account.log,{date:Fmt.date,eur:Fmt.eur}).issues.filter(i=>i.level==='error');
      if(bi.length) toast(`Kontostandprüfung: ${bi.length} Abweichung(en) – Details im Reiter Konto`);
      toast(`PDF-Import: ${res.docs} Dokument(e), ${res.added} neue Buchungen, ${res.skipped} bereits vorhanden, ${res.failed} nicht auswertbar`);
    }catch(e){ toast('PDF-Import fehlgeschlagen: '+e.message); }
    finally{ this.busy=false; this.ctx.setBusy(false); }
  }

  /* ---------- Daten laden / filtern ---------- */
  reload(){
    this.all=[...this.account.tx].sort((a,b)=>a.ts-b.ts);
    new Analytics(this.all); // setzt t.kind
    const cur=this.all.find(t=>t.currency)?.currency; if(cur) Fmt.currency=cur;
    this.buildPeriods(); this.buildTypeFilter(); this.render();
  }

  buildPeriods(){
    const sel=this.$('period'), keep=sel.value;
    const years=[...new Set(this.all.map(t=>t.year))].sort().reverse();
    sel.innerHTML='<option value="all">Gesamter Zeitraum</option><option value="12m">Letzte 12 Monate</option>'+years.map(y=>`<option value="${Fmt.esc(y)}">${Fmt.esc(y)}</option>`).join('');
    if([...sel.options].some(o=>o.value===keep)) sel.value=keep;
  }

  buildTypeFilter(){
    const sel=this.$('typeFilter'), keep=sel.value;
    const types=[...new Set(this.all.map(t=>t.type))].sort();
    sel.innerHTML='<option value="">Alle Typen</option>'+types.map(t=>`<option value="${Fmt.esc(t)}">${Fmt.esc(Fmt.label(t))}</option>`).join('');
    if([...sel.options].some(o=>o.value===keep)) sel.value=keep;
  }

  /** Zeitraum-Auswahl und kombinierter Filter anwenden */
  filtered(){
    const p=this.$('period').value;
    let r=this.all;
    if(p==='12m'){ const c=new Date(); c.setFullYear(c.getFullYear()-1); r=r.filter(t=>t.ts>=c.getTime()); }
    else if(p!=='all') r=r.filter(t=>t.year===p);
    const f=this.readFilter();
    this.$('filterState').textContent=f.count()?`${f.count()} Bedingung(en) aktiv`:'aus';
    if(!f.count()) return r;
    const catMap=this.account.cfg.catMap||{};
    const ctx={category:t=>Categorizer.categoryOf(t,catMap,this.extra),
      payee:t=>[Categorizer.payeeOf(t),t.name,t.counterparty,t.symbol].join(' '),
      purpose:t=>{ const d=t.description||''; return d.includes(' · ')?d.split(' · ').slice(1).join(' '):d; }};
    return r.filter(t=>f.matches(t,ctx));
  }

  /** Radio-Gruppe lesen/setzen */
  radio(name){ return this.host.querySelector(`input[name=${name}]:checked`)?.value; }
  setRadio(name,v){ const r=this.host.querySelector(`input[name=${name}][value="${v}"]`)||this.host.querySelector(`input[name=${name}]`); r.checked=true; }

  /** Namens-Chips zeichnen (Texte nur per Fmt.esc) */
  renderChips(){
    const box=this.$('payeeChips'), inp=this.$('fPayeeIn');
    box.querySelectorAll('.chip').forEach(c=>c.remove());
    this.payeeChips.forEach((n,i)=>{ const c=document.createElement('span'); c.className='chip'; c.textContent=n;
      const b=document.createElement('button'); b.type='button'; b.dataset.rm=i; b.title='Entfernen'; b.textContent='\u00d7'; c.appendChild(b); box.insertBefore(c,inp); });
  }

  /** Rohwerte aller Filterfelder (zum Speichern) */
  filterState(){
    const sel=id=>[...this.$(id).selectedOptions].map(o=>o.value);
    return {period:this.$('period').value,from:this.$('fFrom').value,to:this.$('fTo').value,dir:this.radio('fdir'),min:this.$('fMin').value,max:this.$('fMax').value,
      payee:[...this.payeeChips],purpose:this.$('fPurpose').value,purposeEx:this.$('fPurposeEx').value,mode:this.radio('fmode'),cats:sel('fCats'),types:sel('fTypes')};
  }

  /** Felder aus gespeichertem Zustand setzen und neu rendern */
  applyFilterState(s){
    const set=(id,v)=>{ this.$(id).value=v??''; };
    if([...this.$('period').options].some(o=>o.value===s.period)) set('period',s.period);
    set('fFrom',s.from); set('fTo',s.to); set('fMin',s.min); set('fMax',s.max);
    set('fPurpose',s.purpose??s.text); set('fPurposeEx',s.purposeEx); this.payeeChips=[...(s.payee||[])]; this.renderChips();
    this.setRadio('fdir',s.dir||'all'); this.setRadio('fmode',s.mode||'and');
    const mark=(id,vals)=>[...this.$(id).options].forEach(o=>{ o.selected=(vals||[]).includes(o.value); });
    mark('fCats',s.cats); mark('fTypes',s.types); this.render();
  }

  /** Slots (max. 12) in der Auswahlliste anzeigen */
  buildSlots(){
    const list=this.account.cfg.savedFilters||[], keep=this.$('fSlots').value;
    this.$('fSlots').innerHTML='<option value="">Gespeicherte Suchen ('+list.length+'/12)</option>'+list.map(s=>`<option value="${Fmt.esc(s.id)}">${Fmt.esc(s.name)}</option>`).join('');
    if(list.some(s=>s.id===keep)) this.$('fSlots').value=keep;
    this.$('fDel').disabled=this.readonly||!this.$('fSlots').value; this.$('fSave').disabled=this.readonly;
  }
  loadSlot(id){
    const s=(this.account.cfg.savedFilters||[]).find(x=>x.id===id);
    if(s){ this.$('fSlotName').value=s.name; this.applyFilterState(s.state); } this.buildSlots();
  }
  saveSlot(){
    if(this.readonly) return;
    const name=this.$('fSlotName').value.trim().slice(0,40); if(!name) return toast('Bitte einen Namen für die Suche eingeben');
    const list=(this.account.cfg.savedFilters||=[]);
    let s=list.find(x=>x.name.toLowerCase()===name.toLowerCase());
    if(!s){ if(list.length>=12) return toast('Alle 12 Plätze sind belegt – bitte zuerst eine Suche löschen'); s={id:'f'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),name}; list.push(s); }
    s.name=name; s.state=this.filterState(); this.persist(); this.buildSlots(); this.$('fSlots').value=s.id; this.$('fDel').disabled=false;
    toast(`Suche „${name}“ gespeichert`);
  }
  deleteSlot(){
    const id=this.$('fSlots').value; if(!id||this.readonly) return;
    const cfg=this.account.cfg; cfg.savedFilters=(cfg.savedFilters||[]).filter(x=>x.id!==id);
    this.persist(); this.$('fSlotName').value=''; this.buildSlots();
  }

  /** Werte der Filterfelder einlesen */
  readFilter(){
    const st=this.filterState(); return new TxFilter(st);
  }

  /** Auswahllisten für Kategorien und Buchungsarten (Auswahl bleibt erhalten) */
  buildFilterLists(){
    const fill=(id,vals,label)=>{ const s=this.$(id), keep=new Set([...s.selectedOptions].map(o=>o.value));
      s.innerHTML=vals.map(v=>`<option value="${Fmt.esc(v)}"${keep.has(v)?' selected':''}>${Fmt.esc(label(v))}</option>`).join(''); };
    this.buildSlots();
    const names=[...new Set(this.all.filter(t=>t.kind==='bankIn'||t.kind==='bankOut').map(t=>Categorizer.payeeOf(t)))].sort((a,b)=>a.localeCompare(b,'de')).slice(0,500);
    this.$('payeeList').innerHTML=names.map(n=>`<option value="${Fmt.esc(n)}">`).join('');
    fill('fCats',this.cats(),x=>x);
    fill('fTypes',[...new Set(this.all.map(t=>t.type))].sort(),x=>Fmt.label(x));
  }

  /** Alle Kategorien (Standard + eigene) */
  cats(){ return [...Categorizer.CATEGORIES,...(this.account.cfg.customCats||[]).filter(c=>!Categorizer.CATEGORIES.includes(c))]; }

  /** Automatisch aus den Verwendungszwecken gelernte Zuordnungen (Begriff -> Kategorie) */
  computeExtra(){
    const cfg=this.account.cfg, bank=this.all.filter(t=>t.kind==='bankIn'||t.kind==='bankOut');
    this.purpose=PurposeAnalyzer.learn(bank,cfg.catMap||{},cfg.purposeMap||{});
    this.extra={purposeMap:cfg.purposeMap||{},learned:this.purpose.map};
  }

  /** Nach Änderung von Kategorien: Erkennung neu berechnen und alles aktualisieren */
  refresh(){ this.computeExtra(); this.rec=Recurring.detect(this.all,this.account.cfg.catMap||{},this.extra); this.render(); }

  /** Eigene Kategorie umbenennen oder löschen (Zuordnungen ziehen mit bzw. fallen auf die Automatik zurück) */
  editCategory(act,name){
    const cfg=this.account.cfg, list=(cfg.customCats||=[]);
    const remap=(f)=>{ for(const m of [cfg.catMap||{},cfg.purposeMap||{}]) for(const k of Object.keys(m)) if(m[k]===name){ const n=f(); if(n==null) delete m[k]; else m[k]=n; } };
    if(act==='rename'){
      const n=(prompt('Neuer Name der Kategorie',name)||'').trim().slice(0,30);
      if(!n||n===name) return;
      if(this.cats().includes(n)) return toast('Diese Kategorie gibt es schon');
      cfg.customCats=list.map(c=>c===name?n:c); remap(()=>n);
      if(cfg.catMembers?.[name]){ cfg.catMembers[n]=cfg.catMembers[name]; delete cfg.catMembers[name]; }
    } else if(act==='delete'){
      if(!confirm(`Kategorie „${name}“ löschen? Die Zuordnungen fallen auf die automatische Erkennung zurück.`)) return;
      cfg.customCats=list.filter(c=>c!==name); remap(()=>null); if(cfg.catMembers) delete cfg.catMembers[name];
    }
    this.catOpen?.delete(name); this.persist(); this.refresh();
  }

  /** Alle Kategorien einer Buchung: Hauptkategorie zuerst, dann zusätzliche Zuordnungen (Mehrfachzuordnung) */
  catLabel(t){
    if(t.kind!=='bankIn'&&t.kind!=='bankOut') return '';
    const cfg=this.account.cfg, p=Categorizer.payeeOf(t), c=Categorizer.categoryOf(t,cfg.catMap||{},this.extra);
    return [c,...CategoryMembers.extraCats(this.memIdx||new Map(),t,p).filter(x=>x!==c)].join(', ');
  }

  /** Kategorien-Übersicht: je Kategorie Kennzahlen (inkl. zusätzlich zugeordneter Buchungen); Inhalt erst beim Aufklappen */
  renderCategories(bank,cat,payee){
    const box=this.$('catOverview'), by=new Map(), idx=this.memIdx||new Map();
    const slot=c=>by.get(c)||by.set(c,{rows:[],how:new Map(),inn:0,out:0}).get(c);
    for(const t of bank){
      const c=cat(t); slot(c).rows.push(t);
      for(const x of idx.keys()){ const h=x!==c&&CategoryMembers.how(idx,x,t,payee(t)); if(h){ const e=slot(x); e.rows.push(t); e.how.set(t.key,h); } }
    }
    for(const c of this.cats()) slot(c);
    for(const e of by.values()) for(const t of e.rows){ if(t.amount>0) e.inn+=t.amount; else e.out-=t.amount; }
    this.catData=by; this.catPayee=payee; this.catFn=cat;
    const list=[...by].sort((a,b)=>(b[1].out+b[1].inn)-(a[1].out+a[1].inn));
    const maxOut=Math.max(1,...list.map(([,e])=>e.out)), custom=new Set(this.account.cfg.customCats||[]);
    box.innerHTML=list.map(([c,e])=>`<details class="catrow" data-cat="${Fmt.esc(c)}"${this.catOpen?.has(c)?' open':''}>
      <summary><span class="cname">${Fmt.esc(c)}</span><span class="muted cn">${e.rows.length} Buchungen</span>
      <span class="cbar"><i data-w="${(e.out/maxOut*100).toFixed(1)}"></i></span>
      <span class="cin pos">${e.inn?'+'+Fmt.eur(e.inn):''}</span><span class="cout neg">${e.out?'-'+Fmt.eur(e.out):''}</span><span class="csal ${Fmt.cls(e.inn-e.out)}" title="Saldo = Eingänge minus Ausgänge">${Fmt.eur(e.inn-e.out)}</span></summary>
      <div class="catbody"></div></details>`).join('');
    box.querySelectorAll('i[data-w]').forEach(i=>{ i.style.width=i.dataset.w+'%'; }); // per Skript (strikte CSP ohne Inline-Styles)
    box.querySelectorAll('details[open]').forEach(d=>this.fillCategory(d));
    this.catCustom=custom;
    this.renderCatAnalysis();
  }

  /** Inhalt einer aufgeklappten Kategorie: Regeln, Empfänger/Absender mit änderbarer Kategorie und alle zugehörigen Buchungen */
  fillCategory(d){
    const c=d.dataset.cat, e=this.catData?.get(c), body=d.querySelector('.catbody'); if(!e||!body) return;
    const ro=this.readonly, cfg=this.account.cfg, m=cfg.catMembers?.[c]||{tx:[],payees:[],terms:[]};
    const by=new Map();
    for(const t of e.rows){ const k=this.catPayee(t), x=by.get(k)||{n:0,extra:0,sum:0}; x.n++; if(e.how.has(t.key)) x.extra++; x.sum+=t.amount; by.set(k,x); }
    const opts=cur=>this.cats().map(x=>`<option${x===cur?' selected':''}>${Fmt.esc(x)}</option>`).join('');
    const rows=[...by].sort((a,b)=>Math.abs(b[1].sum)-Math.abs(a[1].sum));
    const chip=(kind,v,label)=>`<span class="chip">${Fmt.esc(label)}${ro?'':` <button class="x" data-catact="rm" data-name="${Fmt.esc(c)}" data-kind="${kind}" data-v="${Fmt.esc(v)}" title="Entfernen">×</button>`}</span>`;
    const rules=[...m.payees.map(v=>chip('payees',v,'Empfänger/Absender: '+v)),...m.terms.map(v=>chip('terms',v,'Begriff: '+v))].join(' ')+(m.tx.length?` <span class="muted">${m.tx.length} Einzelbuchung(en) manuell</span>`:'');
    const own=!ro&&this.catCustom?.has(c)?`<button data-catact="rename" data-name="${Fmt.esc(c)}">Umbenennen</button><button data-catact="delete" data-name="${Fmt.esc(c)}">Löschen</button>`:'';
    body.innerHTML=`<div class="row">${ro?'':`<button class="primary" data-catact="add" data-name="${Fmt.esc(c)}">Buchungen hinzufügen</button>`}${own}</div>`+
      (rules?`<div class="rules">${rules}</div>`:'')+
      (rows.length?`<table><thead><tr><th>Empfänger / Absender</th><th class="r">Buchungen</th><th class="r">Summe</th><th>Hauptkategorie ändern</th></tr></thead><tbody>`+
      rows.map(([k,x])=>`<tr><td><button class="link" data-drill="${Fmt.esc(k)}" data-from="rec">${Fmt.esc(k)}</button>${x.extra?` <span class="badge" title="Zusätzlich zugeordnet, die Hauptkategorie ist eine andere">zusätzlich${x.extra<x.n?' ('+x.extra+')':''}</span>`:''}</td><td class="r">${x.n}</td><td class="r ${Fmt.cls(x.sum)}">${Fmt.eur(x.sum)}</td><td>${x.extra===x.n?'<span class="muted">–</span>':`<select data-payee="${Fmt.esc(k)}"${ro?' disabled':''}>${opts(c)}</select>`}</td></tr>`).join('')+'</tbody></table>'
      :'<p class="muted">Noch keine Buchungen in dieser Kategorie.</p>')+(rows.length?'<h4 class="mt">Buchungen</h4><div class="catTx"></div>':'');
    if(!rows.length) return;
    new DataTable(body.querySelector('.catTx'),[
      {label:'Datum',val:t=>t.ts,html:t=>Fmt.date(t.date)},
      {label:'Empfänger / Absender',val:t=>this.catPayee(t),html:t=>Fmt.esc(this.catPayee(t))},
      {label:'Betrag',right:1,val:t=>t.amount,sum:t=>t.amount,html:t=>`<span class="${Fmt.cls(t.amount)}">${Fmt.eur(t.amount)}</span>`},
      {label:'Verwendungszweck',val:t=>t.description||'',html:t=>Fmt.esc(t.description||'')},
      {label:'Zuordnung',val:t=>e.how.get(t.key)||'',html:t=>{ const h=e.how.get(t.key); return h?`<span class="badge">${Fmt.esc(h)}</span>${h==='Einzelbuchung'&&!ro?` <button class="x" data-catact="rm" data-name="${Fmt.esc(c)}" data-kind="tx" data-v="${Fmt.esc(t.key)}" title="Zuordnung entfernen">×</button>`:''}`:'<span class="muted">automatisch</span>'; }}
    ],{sortIndex:0,sortDir:-1,searchFn:t=>[t.description,t.name,t.date,t.amount].join(' ').toLowerCase()}).setData(e.rows);
  }

  /** Auswertung einer Kategorie/eines Projekts: Kennzahlen, Kosten pro Monat, Anteile je Empfänger */
  renderCatAnalysis(){
    if(!this.catData) return;
    const sel=this.$('anaCat'), names=[...this.catData].filter(([,e])=>e.rows.length).sort((a,b)=>b[1].out-a[1].out).map(x=>x[0]);
    if(!names.length){ this.$('anaKpi').innerHTML='<span class="muted">Keine Buchungen.</span>'; return; }
    if(!names.includes(this.anaCatSel)) this.anaCatSel=(this.account.cfg.customCats||[]).find(c=>names.includes(c))||names[0];
    sel.innerHTML=names.map(c=>`<option${c===this.anaCatSel?' selected':''}>${Fmt.esc(c)}</option>`).join('');
    const rows=this.catData.get(this.anaCatSel).rows, out=rows.filter(t=>t.amount<0).reduce((s,t)=>s-t.amount,0), inn=rows.filter(t=>t.amount>0).reduce((s,t)=>s+t.amount,0);
    const dates=rows.map(t=>t.date).sort();
    this.$('anaKpi').innerHTML=this.kpi('Kosten (Ausgaben)',Fmt.eur(out),`${rows.filter(t=>t.amount<0).length} Buchungen`)+
      this.kpi('Erstattungen / Eingänge',Fmt.eur(inn),`${rows.filter(t=>t.amount>0).length} Buchungen`,'pos')+
      this.kpi('Netto',Fmt.eur(out-inn),'Ausgaben minus Eingänge')+
      this.kpi('Zeitraum',dates.length?`${Fmt.date(dates[0])} – ${Fmt.date(dates[dates.length-1])}`:'–',`${[...new Set(rows.map(t=>this.catPayee(t)))].length} Empfänger/Absender`);
    const r=this.rangeOf('cCatMonth'), a=new Analytics(Analytics.inRange(rows,r),r);
    this.charts.draw('cCatMonth','bar',{labels:a.labels(),datasets:[{label:'Ausgaben',data:a.series(t=>t.amount<0,t=>-t.amount),backgroundColor:PALETTE[3]},{label:'Eingänge',data:a.series(t=>t.amount>0,t=>t.amount),backgroundColor:PALETTE[1]}]},{legend:1});
    const g=new Analytics(Analytics.inRange(rows,this.rangeOf('cCatPayees'))).groupSum(t=>t.amount<0,this.catPayee,t=>-t.amount);
    const top=g.slice(0,8), rest=g.slice(8).reduce((s,x)=>s+x[1],0), d=rest>0?[...top,['Übrige',rest]]:top;
    this.charts.draw('cCatPayees','doughnut',{labels:d.map(x=>x[0].slice(0,28)),datasets:[{data:d.map(x=>x[1]),backgroundColor:d.map((_,i)=>PALETTE[i%PALETTE.length]),borderWidth:0}]});
  }

  /** Buchungen der ausgewählten Kategorie als CSV (z. B. Renovierungskosten für die Steuererklärung) */
  exportCategory(){
    const c=this.anaCatSel, e=this.catData?.get(c); if(!e||!e.rows.length) return;
    const head=['Datum','Empfänger/Absender','Betrag','Verwendungszweck','Zuordnung'];
    const rows=[...e.rows].sort((a,b)=>a.ts-b.ts).map(t=>[t.date,this.catPayee(t),String(t.amount).replace('.',','),t.description||'',e.how.get(t.key)||'automatisch']);
    download(`kategorie-${c.replace(/[^\wäöüÄÖÜß-]+/g,'_')}.csv`,[head,...rows].map(r=>r.map(csvCell).join(';')).join('\n'),'text/csv');
  }

  /** Einzelbuchungen eines Empfängers/Absenders (mit Summenzeile) */
  showPayee(name){
    this.drill=name;
    const box=this.$('payeeDetail'); box.hidden=false;
    box.innerHTML=`<div class="row between"><h3 class="m0">Buchungen: ${Fmt.esc(name)}</h3><button data-close>Schließen</button></div><div class="mt" id="payeeDetailTbl"></div>`;
    const catMap=this.account.cfg.catMap||{}, dir=this.$('bankDir').value;
    const rows=this.view.filter(t=>(t.kind==='bankIn'||t.kind==='bankOut')&&Categorizer.payeeOf(t)===name);
    const tbl=new DataTable(box.querySelector('#payeeDetailTbl'),[
      {label:'Datum',val:t=>t.ts,html:t=>Fmt.date(t.date)},
      {label:'Betrag',right:1,val:t=>t.amount,sum:t=>t.amount,html:t=>`<span class="${Fmt.cls(t.amount)}">${Fmt.eur(t.amount)}</span>`},
      {label:'Kategorie',val:t=>Categorizer.categoryOf(t,catMap,this.extra),html:t=>Fmt.esc(Categorizer.categoryOf(t,catMap,this.extra))},
      {label:'Verwendungszweck',val:t=>t.description||'',html:t=>Fmt.esc(t.description||'')}
    ],{sortIndex:0,sortDir:-1,searchFn:t=>[t.description,t.date,t.amount].join(' ').toLowerCase()});
    tbl.setData(rows.filter(t=>dir==='all'||(dir==='in'?t.amount>0:t.amount<0)));
    box.scrollIntoView({behavior:'smooth',block:'nearest'});
  }

  /** Zinsen separat: Kennzahlen (Haben-/Sollzinsen) und Liste aller Zinsbuchungen mit Summenzeile */
  interestKpis(bank,cat){
    const rows=bank.filter(t=>cat(t)==='Zinsen'), box=this.$('interestCard');
    if(!rows.length){ box.hidden=true; box.innerHTML=''; return ''; }
    const inn=rows.filter(t=>t.amount>0).reduce((s,t)=>s+t.amount,0), out=rows.filter(t=>t.amount<0).reduce((s,t)=>s+t.amount,0);
    box.hidden=false; box.innerHTML='<h3>Zinsen (Habenzinsen und Sollzinsen)</h3><div id="interestTbl"></div>';
    new DataTable(box.querySelector('#interestTbl'),[
      {label:'Datum',val:t=>t.ts,html:t=>Fmt.date(t.date)},
      {label:'Empfänger / Absender',val:t=>Categorizer.payeeOf(t),html:t=>Fmt.esc(Categorizer.payeeOf(t))},
      {label:'Betrag',right:1,val:t=>t.amount,sum:t=>t.amount,html:t=>`<span class="${Fmt.cls(t.amount)}">${Fmt.eur(t.amount)}</span>`},
      {label:'Verwendungszweck',val:t=>t.description||'',html:t=>Fmt.esc(t.description||'')}
    ],{sortIndex:0,sortDir:-1,searchFn:t=>[t.description,t.name,t.date].join(' ').toLowerCase()}).setData(rows);
    return this.kpi('Zinserträge',Fmt.eur(inn),'Habenzinsen','pos')+(out<0?this.kpi('Zinsaufwand',Fmt.eur(-out),'Soll-/Dispozinsen'):'');
  }

  /** Kontostandprüfung der Kontoauszüge: Abweichungen und der Zeitraum fehlender Buchungen */
  renderBalanceCheck(){
    const box=this.$('balanceCheck'), r=BalanceCheck.analyze(this.account.log,{date:Fmt.date,eur:Fmt.eur});
    if(!r.statements.length){ box.hidden=true; return; }
    box.hidden=false;
    const issues=r.issues.filter(i=>i.level==='error'), infos=r.issues.filter(i=>i.level!=='error');
    const head=issues.length?`<span class="badge bad">${issues.length} Abweichung(en)</span>`:'<span class="badge ok">Kontostände stimmen</span>';
    box.innerHTML=`<div class="row between"><h3 class="m0">Kontostandprüfung der Kontoauszüge</h3>${head}</div>`+
      (issues.length?`<div class="warnbox mt"><b>Möglicherweise fehlen einzelne Buchungen.</b> Bitte im genannten Zeitraum nachsehen und die fehlenden Auszüge bzw. Seiten ergänzen.<ul class="issues">${issues.map(i=>`<li>${Fmt.esc(i.text)}</li>`).join('')}</ul></div>`:
      `<p class="note">Der berechnete Kontostand (Anfangssaldo + Buchungen) stimmt bei allen ${r.statements.length} Auszügen mit dem ausgewiesenen Schlusssaldo überein.</p>`)+
      (infos.length?`<ul class="issues mt">${infos.map(i=>`<li>${Fmt.esc(i.text)}</li>`).join('')}</ul>`:'');
  }

  /** Reiter anzeigen */
  showTab(name){
    this.host.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('active',x.dataset.tab===name));
    this.host.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x.id==='tab-'+name));
    setTimeout(()=>this.charts.resizeAll(),30);
  }

  /** Nur Reiter zeigen, die zu den Daten passen (Girokonto: kein Depot usw.); ist der aktive Reiter weg, wird der erste sichtbare geöffnet */
  applyTabs(){
    this.profile=new AccountProfile(this.all);
    this.computeExtra();
    this.rec=Recurring.detect(this.all,this.account.cfg.catMap||{},this.extra);
    const vis=this.profile.tabs(this.rec.series.length);
    if(this.readonly){ vis.tax=false; vis.data=false; }
    this.vis=vis;
    this.host.querySelectorAll('#tabs button').forEach(b=>{ b.hidden=!vis[b.dataset.tab]; });
    const active=this.host.querySelector('#tabs button.active');
    if(!active||active.hidden){ const first=[...this.host.querySelectorAll('#tabs button')].find(b=>!b.hidden); if(first) this.showTab(first.dataset.tab); }
  }

  /* ---------- Rendering ---------- */
  render(){
    const has=this.all.length>0;
    this.$('empty').hidden=has;
    // ohne Daten: nur die Willkommen-Karte mit dem Ablagefeld (keine leeren Reiter, kein zweites Feld)
    this.$('tabs').hidden=!has; this.host.querySelectorAll('.tab').forEach(t=>t.hidden=!has);
    this.$('advFilter').hidden=!has;
    if(has){ this.computeExtra(); this.buildFilterLists(); }
    this.memIdx=CategoryMembers.index(this.account.cfg);
    this.view=this.filtered(); this.an=new Analytics(this.view);
    this.addRangeSwitches(); this.syncRangeSwitches(); this.renderStand(); this.renderDuplicates();
    this.applyTabs();
    if(!this.readonly) this.renderData();
    if(!has) return;
    const vis=this.vis;
    if(vis.overview){ this.renderNow(); this.renderOverview(); }
    if(vis.depot) this.renderDepot();
    if(vis.income) this.renderIncome();
    if(vis.bank) this.renderBank();
    if(vis.recurring) this.renderRecurring();
    if(vis.spend) this.renderSpend();
    this.renderTxTable();
    if(!this.readonly&&vis.tax) this.renderTax();
  }

  /** Marktwert und Einstand der offenen Positionen, Cash, Gesamtvermögen */
  currentPortfolio(){ return accountSummary(this.all,this.prices,this.account.cfg); }

  renderNow(){
    if(!this.all.length){ this.$('kpiNow').innerHTML=''; return; }
    const p=this.currentPortfolio();
    const upd=this.prices.data.updated;
    const stand=p.fallback?`${p.fallback} von ${p.count} Positionen ohne aktuellen Kurs (letzter Handelskurs)`:(upd?`Kurse vom ${new Date(upd).toLocaleDateString('de-DE')}`:'');
    this.$('kpiNow').innerHTML=
      this.kpi('Gesamtvermögen',Fmt.eur(p.total),p.cashReliable?'Portfolio + Cash':'nur Portfolio (Cash nicht ermittelbar)')+
      this.kpi('Portfoliowert',Fmt.eur(p.value),`${stand}${stand?' · ':''}<span class="${Fmt.cls(p.gain)}">${Fmt.eur(p.gain)} unrealisiert</span>`)+
      this.kpi('Cash',p.cashReliable?Fmt.eur(p.cash):'–',p.cashReliable?'Summe der Buchungen':'Keine Einzahlungen/Kontoauszüge importiert – Cash-Korrektur im Tab „Daten“');
  }

  /** Kachel; label/sub sind feste bzw. bereits formatierte Texte (keine Nutzereingaben) */
  kpi(label,value,sub='',cls=''){ return `<div class="card kpi"><div class="label">${label}</div><div class="value ${cls}">${value}</div><div class="sub">${sub}</div></div>`; }

  renderOverview(){
    const s=this.an.summary(), ms=this.an.months(), L=ms.map(Fmt.month);
    this.$('kpiOverview').innerHTML=
      this.kpi('Einzahlungen',Fmt.eur(s.deposit))+this.kpi('Auszahlungen',Fmt.eur(s.withdrawal))+
      this.kpi('Netto-Einzahlung',Fmt.eur(s.net),'',Fmt.cls(s.net))+this.kpi('Netto investiert',Fmt.eur(s.netInvested),`Käufe ${Fmt.eur(s.buy)}`)+
      this.kpi('Erträge',Fmt.eur(s.income),`Dividenden ${Fmt.eur(s.dividend)}`,'pos')+this.kpi('Gebühren + Steuern',Fmt.eur(s.fees+s.taxes),`Gebühren ${Fmt.eur(s.fees)}`)+
      this.kpi('Transaktionen',Fmt.num(s.count,0),s.first?`${Fmt.date(s.first)} – ${Fmt.date(s.last)}`:'');
    const a1=this.A('cCum'), dep=a1.kindSeries('deposit'), wd=a1.kindSeries('withdrawal'), buy=a1.kindSeries('buy'), sell=a1.kindSeries('sell');
    this.charts.draw('cCum','line',{labels:a1.labels(),datasets:[
      {label:'Netto-Einzahlungen',data:a1.cumulative(dep.map((v,i)=>v-wd[i])),borderColor:PALETTE[0],backgroundColor:PALETTE[0]+'22',fill:true,tension:.25,pointRadius:0},
      {label:'Netto investiert',data:a1.cumulative(buy.map((v,i)=>v-sell[i])),borderColor:PALETTE[2],tension:.25,pointRadius:0}]},{legend:1});
    const a2=this.A('cFlow'), dep2=a2.kindSeries('deposit'), wd2=a2.kindSeries('withdrawal');
    this.charts.draw('cFlow','bar',{labels:a2.labels(),datasets:[
      {label:'Einzahlungen',data:dep2,backgroundColor:PALETTE[1]},
      {label:'Auszahlungen',data:wd2.map(v=>-v),backgroundColor:PALETTE[3]}]},{legend:1});
    const types=this.A('cTypes').groupSum(()=>true,t=>Fmt.label(t.type),t=>Math.abs(t.amount));
    this.charts.draw('cTypes','doughnut',{labels:types.map(x=>x[0]),datasets:[{data:types.map(x=>x[1]),backgroundColor:PALETTE,borderWidth:0}]});
    const a3=this.A('cCount');
    this.charts.draw('cCount','bar',{labels:a3.labels(),datasets:[{label:'Transaktionen',data:a3.series(()=>true,()=>1),backgroundColor:PALETTE[0]}]},{plain:1});
    const y=this.an.yearly();
    this.$('yearTable').innerHTML='<table><thead><tr>'+['Jahr','Einzahlungen','Auszahlungen','Käufe','Verkäufe','Erträge','Gebühren','Steuern'].map((h,i)=>`<th class="${i?'r':''}">${h}</th>`).join('')+'</tr></thead><tbody>'+
      y.map(r=>`<tr><td>${r.year}</td>${[r.deposit,r.withdrawal,r.buy,r.sell,r.income,r.fees,r.taxes].map(v=>`<td class="r">${Fmt.eur(v)}</td>`).join('')}</tr>`).join('')+'</tbody></table>';
  }

  renderDepot(){
    const s=this.an.summary(), pos=this.an.positions(), L=this.an.months().map(Fmt.month);
    const open=pos.filter(p=>p.open);
    const pr=this.positionRows(), tot=pr.totals;
    this.$('kpiDepot').innerHTML=
      this.kpi('Marktwert (offen)',Fmt.eur(tot.value),`Einstand ${Fmt.eur(tot.cost)}`)+
      this.kpi('Unrealisiert',Fmt.eur(tot.unrealized),tot.cost?`${Fmt.num(tot.unrealized/tot.cost*100,2)} % auf den Einstand`:'',Fmt.cls(tot.unrealized))+
      this.kpi('Realisiert (FIFO)',Fmt.eur(tot.realized),'abzüglich Gebühren, vor Steuern',Fmt.cls(tot.realized))+
      this.kpi('Dividenden/Ausschüttungen',Fmt.eur(tot.dividends),'','pos')+
      this.kpi('Ergebnis gesamt',Fmt.eur(tot.total),'unrealisiert + realisiert + Erträge',Fmt.cls(tot.total))+
      this.kpi('Offene Positionen',open.length,`${pos.length} insgesamt`)+this.kpi('Käufe',Fmt.eur(s.buy))+
      this.kpi('Verkäufe',Fmt.eur(s.sell))+this.kpi('Netto investiert',Fmt.eur(s.netInvested));
    const top=[...this.A('cTop').positions()].filter(p=>p.netInvested>0).sort((a,b)=>b.netInvested-a.netInvested).slice(0,10);
    this.charts.draw('cTop','bar',{labels:top.map(p=>p.name.slice(0,26)),datasets:[{label:'Netto investiert',data:top.map(p=>p.netInvested),backgroundColor:PALETTE[0]}]},{horizontal:1});
    const a4=this.A('cBuySell');
    this.charts.draw('cBuySell','bar',{labels:a4.labels(),datasets:[
      {label:'Käufe',data:a4.kindSeries('buy'),backgroundColor:PALETTE[0]},
      {label:'Verkäufe',data:a4.kindSeries('sell'),backgroundColor:PALETTE[2]}]},{legend:1});
    const ac=this.A('cAsset').groupSum(t=>t.kind==='buy',t=>t.assetClass||'Sonstige',t=>Math.abs(t.amount));
    this.charts.draw('cAsset','doughnut',{labels:ac.map(x=>x[0]),datasets:[{data:ac.map(x=>x[1]),backgroundColor:PALETTE,borderWidth:0}]});
    this.renderPositions();
    this.renderAllocation();
    this.renderHistory();
  }

  /** Positionen über den gesamten Bestand inkl. Kurs, Marktwert, unrealisiertem und realisiertem Ergebnis */
  positionRows(){
    const an=new Analytics(this.all), pos=an.positions(), sm=accountSummary(this.all,this.prices,this.account.cfg);
    const byKey=new Map(sm.rows.map(r=>[r.key,r])), real=new Map();
    for(const x of an.realized()) real.set(x.key,(real.get(x.key)||0)+x.gain);
    const rows=pos.map(p=>{
      const k=p.symbol||p.name, r=byKey.get(k)||{}, realized=real.get(k)||0;
      const unreal=p.open?(r.gain||0):0;
      const avg=p.open?(p.shares>0?(r.cost||0)/p.shares:0):p.avgBuy; // offen: Gesamteinstand / Stückzahl (inkl. durch Fusion übertragener Stücke)
      return {...p,avg,key:k,price:r.price,source:r.source,cost:r.cost||0,value:r.value||0,gain:r.gain||0,pct:r.pct||0,realized,total:unreal+realized+p.dividends};
    });
    const sum=f=>rows.reduce((s,x)=>s+f(x),0);
    return {rows,missing:rows.filter(x=>x.open&&x.source==='letzter Handelskurs'),
      totals:{value:sum(x=>x.open?x.value:0),cost:sum(x=>x.open?x.cost:0),unrealized:sum(x=>x.open?x.gain:0),realized:sum(x=>x.realized),dividends:sum(x=>x.dividends),total:sum(x=>x.total)}};
  }

  /** Kurs mit Quelle; ohne aktuellen Kurs Eingabefeld für einen manuellen Kurs */
  priceCell(p){
    if(!p.open) return '';
    const bad=p.source==='letzter Handelskurs', manual=p.source==='manuell', online=this.prices.get(p.key);
    // Der Online-Kurs wird automatisch geladen; das Feld überschreibt ihn jederzeit, leeren/Zurücksetzen stellt ihn wieder her
    const input=this.readonly?'':`<input class="px" data-px="${Fmt.esc(p.key)}" value="${manual?Fmt.esc(String(p.price).replace('.',',')):''}" placeholder="Kurs überschreiben" title="Eigenen Kurs eintragen (überschreibt den Online-Kurs); leer lassen für den Online-Kurs" inputmode="decimal">`;
    const reset=manual&&!this.readonly?` <button class="link" data-pxreset="${Fmt.esc(p.key)}" title="Eigenen Kurs entfernen">zurücksetzen</button>`:'';
    const note=manual?(online?`Online: ${Fmt.eur(online.price)}`:'kein Online-Kurs'):'';
    return `${Fmt.eur(p.price)}<br><small class="${bad?'warn':'muted'}">${Fmt.esc(p.source)}${note?' · '+note:''}</small><br>${input}${reset}`;
  }

  /** Positionstabelle und Hinweis, wenn Kurse fehlen (dann ist das Ergebnis nur ein Notbehelf) */
  renderPositions(){
    const pr=this.positionRows();
    this.posTable.setData(pr.rows);
    const w=this.$('priceWarn');
    if(pr.missing.length){
      w.hidden=false;
      w.innerHTML=`<b>Für ${pr.missing.length} offene Position(en) fehlt ein aktueller Kurs.</b> Gewinn und Verlust werden dort nur mit dem letzten eigenen Handelskurs berechnet und sind deshalb nicht aussagekräftig. `+
        `Trage unten einen Kurs von Hand ein oder lade die ISIN-Liste und füge sie in <code>data/isins.txt</code> im Repository ein – dann holt die tägliche Aktualisierung die Kurse automatisch. `+
        (this.readonly?'':'<button id="btnIsins2">ISIN-Liste laden</button>')+
        `<ul class="issues">${pr.missing.map(x=>`<li><b>${Fmt.esc(x.name)}</b> (${Fmt.esc(x.key)}): ${Fmt.esc(this.priceProblem(x.key))}</li>`).join('')}</ul>`;
      const b=w.querySelector('#btnIsins2'); if(b) b.onclick=()=>this.exportIsins();
    } else w.hidden=true;
  }

  /** Warum fehlt der Kurs? Unterscheidet: ISIN nicht in der Liste / Yahoo findet nichts / Abruf noch nicht gelaufen */
  priceProblem(key){
    const d=this.prices.data||{}, err=(d.errors||{})[key];
    if(Array.isArray(d.listed)){
      if(!d.listed.includes(key)) return 'Die ISIN steht nicht in data/isins.txt (oder die Liste wurde noch nicht verarbeitet).';
      if(err) return `Die ISIN steht in der Liste, der Abruf schlug aber fehl: ${err}. Trage in data/isins.txt hinter der ISIN den Yahoo-Ticker ein (Format: ${key} TICKER) oder gib den Kurs hier von Hand ein.`;
      return 'Die ISIN steht in der Liste, es liegt aber noch kein Kurs vor – die Aktualisierung läuft werktags bzw. manuell unter Actions.';
    }
    if(err) return `Abruf fehlgeschlagen: ${err}. Ticker in data/isins.txt hinter die ISIN schreiben (Format: ${key} TICKER).`;
    return 'Es liegt kein Kurs vor (ISIN fehlt in data/isins.txt oder die Aktualisierung hat noch nicht stattgefunden).';
  }

  /** Aktuelle Aufteilung der offenen Positionen (Marktwert) nach Anlageklasse und Index; ETFs desselben Index werden zusammengefasst */
  renderAllocation(){
    const rows=this.currentPortfolio().rows, map=this.account.cfg.indexMap||{};
    const info=new Map(); this.all.forEach(t=>{ const k=t.symbol||t.name; if(k&&!info.has(k)) info.set(k,{name:t.name,ac:t.assetClass}); });
    const sum=(keyFn)=>{ const m=new Map(); rows.forEach(r=>{ const k=keyFn(r); m.set(k,(m.get(k)||0)+r.value); }); return [...m].filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]); };
    const pie=(id,list)=>this.charts.draw(id,'doughnut',{labels:list.map(x=>x[0].slice(0,32)),datasets:[{data:list.map(x=>x[1]),backgroundColor:list.map((_,i)=>PALETTE[i%PALETTE.length]),borderWidth:0}]});
    const ac=r=>IndexMapper.classLabel(info.get(r.key)?.ac), ix=r=>IndexMapper.indexOf(r.key,r.name,info.get(r.key)?.ac,map);
    pie('cAllocClass',sum(ac)); pie('cAllocIndex',sum(ix));
    // Zuordnungstabelle (nur offene Positionen)
    const known=[...new Set([...IndexMapper.KNOWN.map(x=>x[1]).filter(Boolean),...rows.map(ix)])];
    this.$('indexList').innerHTML=known.map(x=>`<option value="${Fmt.esc(x)}">`).join('');
    this.$('indexTable').innerHTML='<table><thead><tr><th>Position</th><th class="r">Marktwert</th><th>Index (automatisch erkannt oder eigene Zuordnung)</th></tr></thead><tbody>'+
      rows.map(r=>`<tr><td>${Fmt.esc(r.name)}<br><small class="muted">${Fmt.esc(r.key)}</small></td><td class="r">${Fmt.eur(r.value)}</td><td><input list="indexList" data-ix="${Fmt.esc(r.key)}" value="${Fmt.esc(map[r.key]||'')}" placeholder="${Fmt.esc(IndexMapper.indexOf(r.key,r.name,info.get(r.key)?.ac,{}))}"${this.readonly?' disabled':''}></td></tr>`).join('')+'</tbody></table>';
  }

  /* ---------- Töpfe: Summen fester Zahlungen ---------- */
  static potKey(r){ return `${r.payee}|${r.dir}`; }
  /** Auswahl in der Spalte "Topf": automatisch (Standard), kein Topf, vorhandener oder neuer Topf */
  potSelect(r){
    const key=AccountView.potKey(r), map=this.account.cfg.recPots||{}, cur=map[key]||'';
    const auto=this.auto?.names.get(key)||(this.auto?.loans.has(key)?'Kredit: Gesamt, Zins, Tilgung':'');
    const pots=[...new Set([...Object.values(map).filter(v=>v!==AutoPots.NONE),...(this.auto?.names.values()||[])])].sort();
    return `<select data-pot="${Fmt.esc(key)}"${this.readonly?' disabled':''}><option value="">${auto?'Automatisch: '+Fmt.esc(auto):'–'}</option>${auto?`<option value="${AutoPots.NONE}"${cur===AutoPots.NONE?' selected':''}>Kein Topf</option>`:''}${pots.map(p=>`<option${p===cur?' selected':''}>${Fmt.esc(p)}</option>`).join('')}<option value="__new">Neuer Topf …</option></select>`;
  }

  /** Töpfe: je Topf Summe aller bisherigen Zahlungen, Anzahl, Zeitraum, aktueller Monatsbetrag; dazu kumuliertes Diagramm.
   *  Befüllt wird automatisch (Schlagwörter, Kredite mit Zins/Tilgung) oder manuell; manuell hat Vorrang. */
  renderPots(series){
    const map=this.account.cfg.recPots||{}, pots=new Map(), auto=this.auto||AutoPots.assign(series,AccountView.potKey);
    const add=(p,r,key,isAuto,loan)=>{
      const e=pots.get(p)||{items:[],sum:0,n:0,first:'9999',last:'',monthly:0,dirs:new Set(),keys:new Set(),auto:isAuto,loan};
      const vals=Object.values(r.perMonth), tot=vals.reduce((a,b)=>a+b,0);
      e.items.push(r); e.sum+=r.dir==='in'?tot:-tot; e.n+=vals.length; e.dirs.add(r.dir); e.keys.add(key);
      if(r.first<e.first) e.first=r.first; if(r.last>e.last) e.last=r.last;
      if(r.status==='aktiv') e.monthly+=r.dir==='in'?r.monthly:-r.monthly;
      pots.set(p,e);
    };
    for(const r of series){
      const key=AccountView.potKey(r), m=map[key]; if(m===AutoPots.NONE||auto.loans.has(key)&&!m) continue;
      const p=m||auto.names.get(key); if(p) add(p,r,key,!m,false);
    }
    for(const l of AutoPots.loanItems(auto)) if(!map[l.key]) add(l.pot,l.item,l.key,true,true);
    const body=this.$('potBody');
    body.innerHTML=pots.size?'<table><thead><tr><th>Topf</th><th>Enthaltene Zahlungen</th><th class="r">Zahlungen</th><th class="r">Gesamt bisher</th><th>Zeitraum</th><th class="r">Aktuell / Monat</th><th></th></tr></thead><tbody>'+
      [...pots].sort((a,b)=>Math.abs(b[1].sum)-Math.abs(a[1].sum)).map(([p,e])=>{
        const out=e.dirs.size===1&&e.dirs.has('out'), f=v=>Fmt.eur(out?-v:v);  // reine Ausgaben-Töpfe positiv anzeigen
        const names=[...new Set(e.items.map(r=>r.payee))].map(Fmt.esc).join(', ');
        return `<tr><td><b>${Fmt.esc(p)}</b>${e.auto?' <span class="badge ok" title="automatisch erkannt">auto</span>':''}</td><td>${names}</td><td class="r">${e.n}</td><td class="r"><b>${f(e.sum)}</b></td><td>${Fmt.date(e.first)} – ${Fmt.date(e.last)}</td><td class="r">${e.monthly?f(e.monthly):'–'}</td><td class="r">${this.readonly?'':`${e.loan?'':`<button class="link" data-potact="rename" data-name="${Fmt.esc(p)}">umbenennen</button> `}<button class="link" data-potact="delete" data-name="${Fmt.esc(p)}">auflösen</button>`}</td></tr>`;
      }).join('')+'</tbody></table>':'<span class="muted">Noch keine Töpfe erkannt. Sobald feste Zahlungen wie Miete, Versicherungen, Abos oder Kredite vorliegen, entstehen Töpfe automatisch. Eigene Töpfe wählst du in der Spalte „Topf“ der Tabelle oben.</span>';
    this.potInfo=pots;
    // Kumuliertes Diagramm je Topf (Zeitraum wie bei „Feste Zahlungen pro Monat“)
    const rr=this.rangeOf('cPots'), cur=Analytics.rangeInfo('month').keys[0].slice(0,7);
    let months=[...new Set(series.flatMap(r=>Object.keys(r.perMonth)))].sort();
    if(rr==='year') months=Analytics.rangeInfo('year').keys; else if(rr==='week'||rr==='month') months=[cur];
    const ds=[...pots].map(([p,e],i)=>{ let c=0; const out=e.dirs.size===1&&e.dirs.has('out');
      return {label:p,data:months.map(m=>{ c+=e.items.reduce((s,r)=>s+(r.perMonth[m]||0)*(out||r.dir==='in'?1:-1),0); return c; }),borderColor:PALETTE[i%PALETTE.length],backgroundColor:PALETTE[i%PALETTE.length],tension:.25,pointRadius:0}; });
    this.charts.draw('cPots','line',{labels:months.map(Fmt.month),datasets:ds},{legend:1});
  }

  /* ---------- Hinweis auf mögliche doppelte Buchungen ---------- */
  /** Gruppen gleicher Buchungen (Datum, Betrag, Stück, Wertpapier, Empfänger, Verwendungszweck); nicht als gewollt markierte */
  findDuplicates(){
    const norm=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim().slice(0,70), ok=new Set(this.account.cfg.dupOk||[]), g=new Map();
    for(const t of this.all){
      if(!t.date||(!t.amount&&!t.shares)||t.category==='CORPORATE_ACTION') continue; // Fusionen/Tausch buchen bewusst mehrere gleiche Zeilen
      const sig=[t.date,t.amount,t.shares||0,t.symbol||'',norm(Categorizer.payeeOf(t)),norm(t.description)].join('|');
      (g.get(sig)||g.set(sig,[]).get(sig)).push(t);
    }
    return [...g].filter(([sig,l])=>l.length>1&&!ok.has(sig)).map(([sig,l])=>({sig,rows:l,srcs:new Set(l.map(t=>t.src||'')).size}));
  }
  renderDuplicates(){
    const box=this.$('dupNote'), groups=this.findDuplicates(), n=groups.reduce((s,g)=>s+g.rows.length-1,0);
    this.dups=groups; box.hidden=!groups.length||this.readonly; if(box.hidden) return;
    const open=box.querySelector('details')?.open;
    const src=t=>this.account.log.find(l=>l.id===t.src)?.name||'unbekannt';
    box.innerHTML=`<details${open?' open':''}><summary><b>Mögliche doppelte Buchungen:</b> ${groups.length} Gruppe(n), ${n} Buchung(en) vermutlich zu viel <span class="muted">– Details anzeigen</span></summary>
      <p class="note">Gleiches Datum, gleicher Betrag, gleicher Empfänger und Verwendungszweck. Das kann ein doppelter Import sein (z. B. Kontoauszug und CSV derselben Zeit), aber auch echt (zweimal derselbe Einkauf am selben Tag). Prüfe die Gruppen: „Doppelte löschen“ behält je Gruppe eine Buchung, „Ist korrekt“ blendet den Hinweis für diese Gruppe aus.</p>
      <table><thead><tr><th>Datum</th><th>Empfänger / Absender</th><th class="r">Betrag</th><th>Verwendungszweck</th><th>Quelle</th><th class="r">Anzahl</th><th></th></tr></thead><tbody>`+
      groups.map((g,i)=>{ const t=g.rows[0]; return `<tr><td>${Fmt.date(t.date)}</td><td>${Fmt.esc(Categorizer.payeeOf(t))}</td><td class="r ${Fmt.cls(t.amount)}">${Fmt.eur(t.amount)}</td><td class="wrap">${Fmt.esc(t.description||t.name||'')}</td>
        <td class="wrap">${Fmt.esc([...new Set(g.rows.map(src))].join(', '))}${g.srcs>1?' <span class="badge bad" title="Aus verschiedenen Importen">verschiedene Importe</span>':''}</td><td class="r">${g.rows.length}×</td>
        <td class="r"><button data-dup="del" data-i="${i}">Doppelte löschen</button> <button data-dup="ok" data-i="${i}">Ist korrekt</button></td></tr>`; }).join('')+'</tbody></table></details>';
  }
  async dupClick(e){
    const b=e.target.closest('[data-dup]'); if(!b||this.readonly) return;
    const g=this.dups[+b.dataset.i]; if(!g) return;
    if(b.dataset.dup==='ok'){ (this.account.cfg.dupOk||=[]).push(g.sig); await this.persist(); return this.render(); }
    if(!confirm(`${g.rows.length-1} doppelte Buchung(en) löschen und eine behalten?`)) return;
    const drop=new Set(g.rows.slice(1).map(t=>t.key)); // die erste (älteste Quelle) bleibt
    this.account.tx=this.account.tx.filter(t=>!drop.has(t.key));
    await this.persist(); this.reload(); toast('Doppelte Buchungen gelöscht');
  }

  /** Datenstand oben rechts: Datum der neuesten Buchung, farbig nach Alter (grün bis 7 Tage, gelb bis 31 Tage, sonst rot) */
  renderStand(){
    const el=this.$('stand'), tx=this.all.filter(t=>t.date);
    el.hidden=!tx.length; if(!tx.length) return;
    const last=f=>tx.filter(f).reduce((m,t)=>t.date>m?t.date:m,'');
    const newest=last(()=>true), today=new Date(), d=new Date(newest+'T00:00:00');
    const days=Math.max(0,Math.floor((new Date(today.getFullYear(),today.getMonth(),today.getDate())-d)/86400000));
    const bank=last(t=>t.kind==='bankIn'||t.kind==='bankOut'), depot=last(t=>t.kind!=='bankIn'&&t.kind!=='bankOut');
    el.className='stand '+(days<=7?'ok':days<=31?'warn':'bad');
    el.innerHTML=`<span class="lbl">Datenstand</span><b>${Fmt.date(newest)}</b><span class="age">${days===0?'heute':days===1?'vor 1 Tag':`vor ${days} Tagen`}</span>`;
    el.title=`Neueste Buchung${depot?`\nDepot/CSV: ${Fmt.date(depot)}`:''}${bank?`\nKontoauszüge: ${Fmt.date(bank)}`:''}`;
  }

  /** Gewählter Zeitraum eines Diagramms (pro Diagramm gespeichert): week | month | year | all */
  rangeOf(id){ return (this.account.cfg.chartRange||{})[id]||'all'; }

  /** Auswertung über die Buchungen im Zeitraum des Diagramms id (list: Ausgangsmenge, Standard = gefilterte Ansicht) */
  A(id,list=this.view){
    const r=this.rangeOf(id);
    return r==='all'&&list===this.view?this.an:new Analytics(Analytics.inRange(list,r),r);
  }

  /** Setzt je Diagramm einen Umschalter Woche / Monat / Jahr / Gesamt in die Kartenüberschrift (einmalig) */
  addRangeSwitches(){
    this.host.querySelectorAll('.card canvas[id]:not([data-norange])').forEach(cv=>{
      const card=cv.closest('.card'), h=card.querySelector('h3'); if(!h||card.querySelector('.rsw')) return;
      const id=cv.id, wrap=document.createElement('div'); wrap.className='rsw'; wrap.dataset.for=id;
      wrap.innerHTML=[['week','Woche'],['month','Monat'],['year','Jahr'],['all','Gesamt']].map(([k,l])=>`<button type="button" data-r="${k}">${l}</button>`).join('');
      h.parentNode.insertBefore(wrap,h.nextSibling);
    });
  }
  syncRangeSwitches(){
    this.host.querySelectorAll('.rsw').forEach(w=>{ const r=this.rangeOf(w.dataset.for); w.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.r===r)); });
  }

  /** Grenzen des gewählten Zeitraums als Zeitstempel [von, bis] */
  periodBounds(){
    const p=this.$('period').value, now=Date.now();
    if(p==='all') return [0,now];
    if(p==='12m'){ const c=new Date(); c.setFullYear(c.getFullYear()-1); return [c.getTime(),now]; }
    return [new Date(+p,0,1).getTime(),new Date(+p+1,0,1).getTime()-1];
  }

  /** Depotwert-Entwicklung in der Vergangenheit (ohne Prognose) */
  renderHistory(){
    const ids=['cHistVal','cHistGain','cHistPos'];
    const clear=()=>{ this.$('kpiHist').innerHTML=''; this.$('histNote').textContent=''; ids.forEach(id=>{ this.charts.inst[id]?.destroy(); delete this.charts.inst[id]; }); };
    const h=new DepotHistory(this.all,this.prices).compute();
    if(!h) return clear();
    const idxFor=id=>{
      const r=this.rangeOf(id), ri=Analytics.rangeInfo(r);
      const [from,to]=ri?[new Date(ri.from+'T00:00:00').getTime(),new Date(ri.to+'T23:59:59').getTime()]:this.periodBounds();
      return h.dates.map((_,i)=>i).filter(i=>h.dates[i]>=from&&h.dates[i]<=to);
    };
    const idx=idxFor('cHistVal');
    if(!h.dates.length) return clear();
    const lab=ix=>ix.map(i=>Fmt.date(new Date(h.dates[i]).toISOString().slice(0,10)));

    const cur=this.currentPortfolio(), gNow=cur.value-cur.cost, pctNow=cur.cost?gNow/cur.cost*100:0;
    this.$('kpiHist').innerHTML=
      this.kpi('Aktueller Depotwert',Fmt.eur(cur.value),'Wertpapiere, ohne Cash')+
      this.kpi('Einstand (gehaltene Stücke)',Fmt.eur(cur.cost))+
      this.kpi('Unrealisierter Gewinn',Fmt.eur(gNow),`${Fmt.num(pctNow,1)} %`,Fmt.cls(gNow));

    const val=idx.map(i=>h.value[i]), cost=idx.map(i=>h.cost[i]);
    this.charts.draw('cHistVal','line',{labels:lab(idx),datasets:[
      {label:'Depotwert',data:val,borderColor:PALETTE[0],backgroundColor:PALETTE[0]+'22',fill:true,tension:.2,pointRadius:0},
      {label:'Einstand',data:cost,borderColor:PALETTE[2],borderDash:[5,4],tension:.2,pointRadius:0}]},{legend:1});
    const ig=idxFor('cHistGain'), gain=ig.map(i=>h.value[i]-h.cost[i]);
    this.charts.draw('cHistGain','line',{labels:lab(ig),datasets:[
      {label:'Unrealisierter Gewinn',data:gain,borderColor:PALETTE[0],fill:{target:'origin',above:PALETTE[1]+'33',below:PALETTE[3]+'33'},tension:.2,pointRadius:0}]});

    // Wert je Position: die 8 größten einzeln, der Rest als "Übrige"
    const ip=idxFor('cHistPos');
    const series=[...h.byKey.entries()].map(([k,arr])=>({k,data:ip.map(i=>arr[i]||0)}));
    series.sort((a,b)=>Math.max(...b.data)-Math.max(...a.data));
    const top=series.slice(0,8), rest=series.slice(8);
    const sets=top.map((s,n)=>({label:(h.names.get(s.k)||s.k).slice(0,22),data:s.data,backgroundColor:PALETTE[n]+'cc',borderColor:PALETTE[n],fill:true,pointRadius:0,tension:.2}));
    if(rest.length) sets.push({label:'Übrige',data:ip.map((_,j)=>rest.reduce((a,s)=>a+s.data[j],0)),backgroundColor:PALETTE[9]+'cc',borderColor:PALETTE[9],fill:true,pointRadius:0,tension:.2});
    this.charts.draw('cHistPos','line',{labels:lab(ip),datasets:sets},{stacked:1,legend:1});

    const hasHist=Object.keys(this.prices.hist.series||{}).length>0;
    this.$('histNote').textContent=!hasHist
      ? 'Kein Kursverlauf (data/history.json) geladen – Werte beruhen auf den jeweils letzten eigenen Handelskursen.'
      : 'Wochenschlusskurse, nur Wertpapiere ohne Cash; Splits und andere Kapitalmaßnahmen sind nicht berücksichtigt.'
        +(h.fallbackKeys.size?` Bei ${h.fallbackKeys.size} Position(en) fehlt der Kursverlauf (zeitweise) – dort gilt der letzte eigene Handelskurs.`:'');
  }

  renderIncome(){
    const s=this.an.summary(), L=this.an.months().map(Fmt.month);
    const div=this.an.kindSeries('dividend'), int=this.an.kindSeries('interest');
    this.$('kpiIncome').innerHTML=
      this.kpi('Erträge gesamt',Fmt.eur(s.income),'','pos')+this.kpi('Dividenden',Fmt.eur(s.dividend))+this.kpi('Zinsen',Fmt.eur(s.interest))+
      this.kpi('Ø pro Monat',Fmt.eur(L.length?s.income/L.length:0));
    const i1=this.A('cInc'), d1=i1.kindSeries('dividend'), n1=i1.kindSeries('interest');
    this.charts.draw('cInc','bar',{labels:i1.labels(),datasets:[
      {label:'Dividenden',data:d1,backgroundColor:PALETTE[1]},{label:'Zinsen',data:n1,backgroundColor:PALETTE[5]}]},{stacked:1,legend:1});
    const i2=this.A('cIncCum'), d2=i2.kindSeries('dividend'), n2=i2.kindSeries('interest');
    this.charts.draw('cIncCum','line',{labels:i2.labels(),datasets:[{label:'Kumuliert',data:i2.cumulative(d2.map((v,i)=>v+n2[i])),borderColor:PALETTE[1],backgroundColor:PALETTE[1]+'22',fill:true,tension:.25,pointRadius:0}]});
    const top=this.A('cDivTop').groupSum(t=>t.kind==='dividend',t=>t.name||t.symbol,t=>t.amount).slice(0,10);
    this.charts.draw('cDivTop','bar',{labels:top.map(x=>x[0].slice(0,26)),datasets:[{label:'Dividenden',data:top.map(x=>x[1]),backgroundColor:PALETTE[1]}]},{horizontal:1});
  }

  renderSpend(){
    const s=this.an.summary(), L=this.an.months().map(Fmt.month);
    this.$('kpiSpend').innerHTML=
      this.kpi('Kartenzahlungen',Fmt.eur(s.card))+this.kpi('Gebühren',Fmt.eur(s.fees))+this.kpi('Steuern',Fmt.eur(s.taxes))+
      this.kpi('Ø Kartenausgaben / Monat',Fmt.eur(L.length?s.card/L.length:0));
    const c1=this.A('cCard');
    this.charts.draw('cCard','bar',{labels:c1.labels(),datasets:[{label:'Kartenzahlungen',data:c1.kindSeries('card'),backgroundColor:PALETTE[3]}]});
    const merch=this.A('cMerch').groupSum(t=>t.kind==='card',t=>t.counterparty||t.name||'Unbekannt',Analytics.value).slice(0,10);
    this.charts.draw('cMerch','bar',{labels:merch.map(x=>x[0].slice(0,26)),datasets:[{label:'Ausgaben',data:merch.map(x=>x[1]),backgroundColor:PALETTE[3]}]},{horizontal:1});
    const mcc=this.A('cMcc').groupSum(t=>t.kind==='card',t=>t.mcc?(MCC_LABELS[t.mcc]||'MCC '+t.mcc):'Ohne Branche',Analytics.value).slice(0,10);
    this.charts.draw('cMcc','doughnut',{labels:mcc.map(x=>x[0]),datasets:[{data:mcc.map(x=>x[1]),backgroundColor:PALETTE,borderWidth:0}]});
    const c2=this.A('cCost');
    this.charts.draw('cCost','bar',{labels:c2.labels(),datasets:[
      {label:'Gebühren',data:c2.series(()=>true,t=>Math.abs(t.fee)),backgroundColor:PALETTE[2]},
      {label:'Steuern',data:c2.series(()=>true,t=>Math.abs(t.tax)),backgroundColor:PALETTE[4]}]},{stacked:1,legend:1});
  }


  /**
   * Schätzt den genutzten Freibetrag eines Jahres:
   * (Dividenden + realisierte Gewinne/Verluste nach Teilfreistellung + Zinsen), nicht unter 0 und nicht über dem Freistellungsauftrag.
   * Beträge werden so verwendet, wie sie in der CSV stehen.
   */
  /** Gehört die Position in den Aktien-Verlusttopf? (kein Fonds/ETF, keine Anleihe/Krypto/Derivat) */
  isStockKey(k){
    const cls=new Map(); this.all.forEach(t=>{ if(t.assetClass) cls.set(t.symbol||t.name,t.assetClass); });
    const tf=this.taxCfg.tf[k]??TaxCalculator.defaultTf(cls.get(k));
    return !(tf>0||/FUND|ETF/i.test(cls.get(k)||''))&&!/BOND|CRYPTO|DERIV|CFD|PRIVATE/i.test(cls.get(k)||'');
  }

  /** Verrechenbare Verlusttöpfe nach dem Stand des Jahres (inkl. Vortrag): {stock, general} als positive Beträge */
  lossPots(e){
    const stock=Math.max(0,-e.potStock);
    // allgemeiner Verlust mindert auch positive Aktiengewinne des Jahres; was davon dort schon verbraucht ist, steht nicht mehr zur Verfügung
    const general=e.potGeneral<0?Math.max(0,-e.potGeneral-Math.max(0,e.potStock)):0;
    return {stock,general};
  }

  usedAllowanceEstimate(year){
    const cls=new Map(); this.all.forEach(t=>{ if(t.assetClass) cls.set(t.symbol||t.name,t.assetClass); });
    const tfOf=(k,ac)=>this.taxCfg.tf[k]??TaxCalculator.defaultTf(ac||cls.get(k));
    const isFund=k=>tfOf(k)>0||/FUND|ETF/i.test(cls.get(k)||'');
    const isCrypto=k=>/CRYPTO/i.test(cls.get(k)||''); // Krypto: Trade Republic führt keine Steuer ab
    // Aktienverkäufe haben einen eigenen Verlusttopf (Verluste nur mit Aktiengewinnen verrechenbar)
    const isStock=k=>!isFund(k)&&!/BOND|CRYPTO|DERIV|CFD|PRIVATE/i.test(cls.get(k)||'');
    const e={year,div:0,divNet:0,int:0,gain:0,gainNet:0,sales:0,incomplete:0,taxPaid:0,vorab:0,vorabNet:0,vorabApprox:false,vorabMissing:0,vorabYear:+year-1,
             items:[],potStock:0,potGeneral:0,csvVorab:[],csvOther:new Map()};
    // Einzelposten: pot 'A' = Aktienverkäufe, 'G' = allgemeiner Topf (Dividenden, Zinsen, Fonds, Sonstiges)
    const add=(kind,date,name,gross,tf,pot)=>{ const net=gross*(1-tf); e.items.push({kind,date,name,gross,tf,net,pot}); if(pot==='A') e.potStock+=net; else e.potGeneral+=net; return net; };
    for(const t of this.all){
      // alle Steuerbuchungen des Steuerjahres (Abzüge negativ, Erstattungen/Korrekturen positiv); Korrekturen zählen für das Jahr der Auszahlung
      if(Analytics.taxYear(t)===year) e.taxPaid-=t.tax;
      if(t.year!==year) continue;
      const k=t.symbol||t.name;
      // Vorabpauschale, wie sie Trade Republic selbst gebucht hat (Buchungsart PRE_DETERMINED_TAX_BASE), zum Abgleich mit der eigenen Berechnung
      if(/PRE_DETERMINED_TAX_BASE/i.test(t.type)) e.csvVorab.push({date:t.date,key:k,name:t.name||k,amount:t.amount,tax:t.tax});
      // Buchungsarten, die die App nicht auswertet, aber Steuer enthalten, sichtbar machen
      else if(t.kind==='other'&&Math.abs(t.tax)>0.005) e.csvOther.set(t.type||'?',(e.csvOther.get(t.type||'?')||0)-t.tax);
      if(t.kind==='dividend'){ e.div+=t.amount; e.divNet+=add('Dividende/Ausschüttung',t.date,t.name||k,t.amount,tfOf(k),'G'); }
      else if(t.kind==='interest'){ e.int+=t.amount; add('Zinsen',t.date,t.name||'Zinsen',t.amount,0,'G'); }
    }
    const vc=new VorabCalculator(this.all,this.prices), crCache=new Map();
    e.vorabCredit=0;
    for(const s of new Analytics(this.all).realized()){
      if(s.year!==year||isCrypto(s.key)) continue;
      const tf=tfOf(s.key,s.assetClass);
      // bereits versteuerte Vorabpauschalen (aus Vorjahren) mindern den Veräußerungsgewinn von Fonds
      let credit=0;
      if(this.taxCfg.useVorab&&isFund(s.key)&&s.taken&&!s.merger){
        const ck=s.key+'|'+s.year; if(!crCache.has(ck)) crCache.set(ck,vc.credits(s.key,+s.year));
        credit=s.taken.reduce((a,l)=>a+l.shares*VorabCalculator.lotCredit(crCache.get(ck),l),0);
      }
      e.vorabCredit+=credit;
      e.sales++; e.gain+=s.gain-credit; e.gainNet+=add(credit?'Verkauf (abzgl. Vorabpauschale)':'Verkauf',s.date,s.name,s.gain-credit,tf,isStock(s.key)?'A':'G');
      if(s.incomplete) e.incomplete++;
    }
    // Verlustvorträge aus Vorjahren (manuell eingetragen, nur für das laufende Jahr) fließen in die Töpfe ein
    if(+year===new Date().getFullYear()){
      const cs=this.taxCfg.carryStock||0, cg=this.taxCfg.carryGeneral||0;
      if(cs>0) add('Verlustvortrag Aktien',`${year}-01-01`,'Vortrag aus Vorjahren',-cs,0,'A');
      if(cg>0) add('Verlustvortrag allgemein',`${year}-01-01`,'Vortrag aus Vorjahren',-cg,0,'G');
    }
    // Vorabpauschale des Vorjahres (gilt am 2. Januar dieses Jahres als zugeflossen) für alle Fonds
    const keys=new Set(this.all.filter(t=>t.kind==='buy'||t.kind==='sell').map(t=>t.symbol||t.name));
    for(const k of keys){
      if(!isFund(k)) continue;
      const tf=tfOf(k), r=vc.position(k,e.vorabYear);
      if(!r){ e.vorabMissing++; continue; }
      if(r.vorab>0) e.vorabNet+=add('Vorabpauschale '+e.vorabYear,`${e.year}-01-02`,k,r.vorab,tf,'G');
      e.vorab+=r.vorab; if(r.approx) e.vorabApprox=true;
    }
    // Verlustverrechnung: Aktienverluste nur gegen Aktiengewinne; allgemeine Verluste gegen alles
    e.net=e.potStock>0?Math.max(0,e.potStock+e.potGeneral):Math.max(0,e.potGeneral);
    // Wurde bereits Steuer abgeführt, war der Freibetrag bei der Bank aufgebraucht
    e.exhausted=e.taxPaid>0.005;
    e.cap=TaxCalculator.allowanceForYear(this.taxCfg.allowance,year); // 801 € bis 2022, danach 1.000 € (bzw. das Doppelte bei Zusammenveranlagung)
    e.used=e.exhausted?e.cap:Math.min(e.cap,e.net);
    return e;
  }

  /** Aufstellung der Schätzung, damit jede Zahl mit dem Steuerreport der Bank abgeglichen werden kann */
  renderUsedBreakdown(e){
    const row=(l,a,b,bold)=>`<tr${bold?' class="bold"':''}><td>${l}</td><td class="r">${a==null?'':Fmt.eur(a)}</td><td class="r">${b==null?'':Fmt.eur(b)}</td></tr>`;
    const items=[...e.items].sort((x,y)=>x.date.localeCompare(y.date)).map(i=>
      `<tr><td>${Fmt.date(i.date)}</td><td>${Fmt.esc(i.kind)}</td><td>${Fmt.esc(i.name)}</td><td>${i.pot==='A'?'Aktien':'allgemein'}</td><td class="r">${Fmt.eur(i.gross)}</td><td class="r">${Fmt.num(i.tf*100,0)} %</td><td class="r">${Fmt.eur(i.net)}</td></tr>`).join('');
    this.$('usedBreakdown').innerHTML=`<table class="mt"><thead><tr><th>Posten ${e.year}</th><th class="r">laut CSV</th><th class="r">nach Teilfreistellung</th></tr></thead><tbody>`+
      row('Dividenden und Ausschüttungen',e.div,e.divNet)+row('Zinsen',e.int,e.int)+row(`Realisierte Gewinne/Verluste (${e.sales} Verkäufe, FIFO, ohne Krypto)`,e.gain,e.gainNet)+row(`Vorabpauschale ${e.vorabYear} (zum 2. Jan ${e.year} zugeflossen, berechnet)`,e.vorab,e.vorabNet)+
      row('Saldo Verlusttopf Aktien',null,e.potStock)+row('Saldo allgemeiner Topf',null,e.potGeneral)+
      row('Steuerpflichtige Erträge nach Verlustverrechnung',null,e.net,true)+row('Gezahlte Steuern laut CSV (netto, inkl. Erstattungen)',e.taxPaid,null)+row(`Genutzter Freibetrag (höchstens ${Fmt.eur(e.cap)})`,null,e.used,true)+'</tbody></table>'+
      `<p class="note">Gebühren sind in Einstand und Erlös enthalten.${this.taxCfg.useVorab?` Früher versteuerte Vorabpauschalen sind beim Verkauf von Fonds angerechnet${e.vorabCredit?` (${Fmt.eur(e.vorabCredit)})`:''} – das ist eine Abschätzung.`:' Früher versteuerte Vorabpauschalen sind nicht angerechnet und können das Ergebnis verändern (Option „Vorabpauschale anrechnen“).'} Nicht enthalten: Verlustvorträge (außer manuell), Quellensteuer.`+
      (e.vorabApprox?` Vorabpauschale: Fondskurse zum 1.1./31.12. aus eigenen Handelskursen bzw. Wochenkursen geschätzt.`:'')+(e.vorabMissing?` <span class="neg">Für ${e.vorabMissing} Fonds war die Vorabpauschale nicht berechenbar.</span>`:'')+
      (e.exhausted?` <b>Es wurde bereits Steuer abgeführt – der Freibetrag gilt als ausgeschöpft (Ansatz: voller Freistellungsauftrag).</b>`:'')+
      (e.incomplete?` <span class="neg">Bei ${e.incomplete} Verkauf/Verkäufen fehlen Käufe in der CSV – der Gewinn ist dort zu hoch.</span>`:'')+'</p>'+
      this.taxCrossCheck(e)+
      `<details><summary class="link">Einzelposten anzeigen (${e.items.length}) – zum Abgleich mit dem Steuerreport</summary><div class="tbl-wrap"><table><thead><tr><th>Datum</th><th>Art</th><th>Name</th><th>Topf</th><th class="r">Betrag</th><th class="r">Teilfreist.</th><th class="r">steuerpflichtig</th></tr></thead><tbody>${items}</tbody></table></div></details>`;
  }

  /**
   * Abgleich mit der tatsächlich abgeführten Steuer: Wurde Steuer gezahlt, entspricht sie (Erträge nach Verlustverrechnung - Freibetrag) x Steuersatz.
   * Daraus folgt für jeden Kirchensteuersatz der Betrag, der tatsächlich besteuert wurde. Der passende Satz zeigt, ob die Kirchensteuer stimmt;
   * die Differenz zu den eigenen Erträgen zeigt, ob Erträge (z. B. Vorabpauschale) fehlen oder der Freibetrag bei der Bank ein anderer war.
   */
  taxCrossCheck(e){
    let h='';
    if(e.csvVorab.length){
      h+=`<p class="note"><b>Vorabpauschale laut CSV (PRE_DETERMINED_TAX_BASE):</b> ${e.csvVorab.length} Buchung(en), Summe Betrag ${Fmt.eur(e.csvVorab.reduce((s,x)=>s+x.amount,0))}, Summe Steuer ${Fmt.eur(e.csvVorab.reduce((s,x)=>s+x.tax,0))}. `+
        `Die CSV nennt nur die abgeführte Steuer, nicht die Bemessungsgrundlage. Aus der Steuer ergibt sich (bei ${this.taxCfg.church?'eingestellter':'keiner'} Kirchensteuer, ${Fmt.num(new TaxCalculator(0,0,this.taxCfg.church).rate*100,3)} %) eine steuerpflichtige Vorabpauschale von mindestens ${Fmt.eur(-e.csvVorab.reduce((s,x)=>s+x.tax,0)/new TaxCalculator(0,0,this.taxCfg.church).rate)}; die eigene Berechnung für ${e.vorabYear} ergibt ${Fmt.eur(e.vorabNet)} nach Teilfreistellung (${Fmt.eur(e.vorab)} brutto). `+
        `Achtung: Trade Republic bucht die Steuer teils zunächst ab und erstattet sie kurz danach per TAX_OPTIMIZATION (Freistellungsauftrag); maßgeblich ist daher die Netto-Summe aller Steuerbuchungen. </p><ul class="issues">${e.csvVorab.map(x=>`<li>${Fmt.date(x.date)} ${Fmt.esc(x.name)}: Betrag ${Fmt.eur(x.amount)}, Steuer ${Fmt.eur(x.tax)}</li>`).join('')}</ul>`;
    }
    // Abgleich je Fonds: Gibt es eine Buchung in der CSV, wo die eigene Berechnung 0 ergibt (oder umgekehrt)?
    const own=new Set(e.items.filter(i=>i.kind.startsWith('Vorabpauschale')).map(i=>i.name)), csv=new Set(e.csvVorab.map(x=>x.key));
    const onlyCsv=[...csv].filter(k=>!own.has(k)), onlyOwn=[...own].filter(k=>!csv.has(k));
    if(csv.size&&(onlyCsv.length||onlyOwn.length)) h+=`<p class="note"><span class="neg">Abweichung bei der Vorabpauschale:</span>`+
      (onlyCsv.length?` In der CSV gebucht, aber nicht berechnet: ${Fmt.esc(onlyCsv.join(', '))}.`:'')+(onlyOwn.length?` Berechnet, aber nicht in der CSV gebucht: ${Fmt.esc(onlyOwn.join(', '))}.`:'')+`</p>`;
    if(e.csvOther.size) h+=`<p class="note">Steuer in nicht ausgewerteten Buchungsarten: ${[...e.csvOther].map(([k,v])=>`${Fmt.esc(k)} ${Fmt.eur(v)}`).join(', ')}.</p>`;
    if(e.taxPaid>0.005){
      const exp=e.net-e.cap;
      const rows=[0,0.08,0.09].map(c=>{ const r=new TaxCalculator(0,0,c).rate, impl=e.taxPaid/r; return {c,r,impl,diff:exp-impl}; });
      const best=rows.reduce((a,b)=>Math.abs(b.diff)<Math.abs(a.diff)?b:a);
      h+=`<table class="mt"><thead><tr><th>Abgleich mit gezahlter Steuer (${Fmt.eur(e.taxPaid)})</th><th class="r">Steuersatz</th><th class="r">daraus besteuerter Betrag</th><th class="r">erwartet (Erträge - Freibetrag)</th><th class="r">Differenz</th></tr></thead><tbody>`+
        rows.map(x=>`<tr${x===best?' class="bold"':''}><td>Kirchensteuer ${x.c?Fmt.num(x.c*100,0)+' %':'keine'}${x===best?' (passt am besten)':''}</td><td class="r">${Fmt.num(x.r*100,3)} %</td><td class="r">${Fmt.eur(x.impl)}</td><td class="r">${Fmt.eur(exp)}</td><td class="r">${Fmt.eur(x.diff)}</td></tr>`).join('')+
        `</tbody></table><p class="note">Positive Differenz: laut Steuer wurde weniger besteuert als erwartet – es fehlen Erträge in der Rechnung oder der Freistellungsauftrag bei der Bank war höher/anders. Gilt nur, wenn sich Freistellungsauftrag und Kirchensteuer im Jahr nicht geändert haben.</p>`;
    }
    return h;
  }

  renderTax(){
    const cfg=this.taxCfg;
    // Verlusttöpfe des laufenden Jahres (realisierte Verluste + Vortrag) werden in der Simulation vor dem Freibetrag verrechnet
    const est=this.usedAllowanceEstimate(String(new Date().getFullYear())), pots=this.lossPots(est);
    const calc=new TaxCalculator(cfg.allowance,cfg.used,cfg.church,pots);
    const ys=[...new Set([String(new Date().getFullYear()),...this.all.map(t=>t.year)])].sort().reverse(), keepY=this.$('taxYear').value;
    this.$('taxYear').innerHTML=ys.map(y=>`<option>${Fmt.esc(y)}</option>`).join(''); if(ys.includes(keepY)) this.$('taxYear').value=keepY;
    const pct=v=>Fmt.num(v*100,3)+' %';
    this.$('taxSummary').innerHTML=`Restfreibetrag: <b>${Fmt.eur(calc.remaining)}</b> · Steuersatz auf steuerpflichtige Gewinne inkl. Soli`+
      `${cfg.church?' und Kirchensteuer':''}: <b>${pct(calc.rate)}</b>`+(calc.remaining<=0?' · <span class="neg">Freibetrag bereits ausgeschöpft</span>':'')+
      ` · Verlusttopf Aktien: <b>${Fmt.eur(pots.stock)}</b>, allgemein: <b>${Fmt.eur(pots.general)}</b>`;
    const upd=this.prices.data.updated;
    this.$('priceInfo').textContent=upd?`Kurse vom ${new Date(upd).toLocaleString('de-DE')}`:'Keine Kursdatei gefunden – Kurse manuell eintragen';

    const an=new Analytics(this.all), lotsMap=an.lots();
    // Zeilen als Objekte (Anzeige + Sortierwerte), damit die Tabelle nach jeder Spalte sortierbar ist
    const vc=new VorabCalculator(this.all,this.prices), nowYear=new Date().getFullYear();
    this.$('vorabNote').innerHTML=this.taxCfg.useVorab
      ?'<b>Abschätzung:</b> Die bereits versteuerte Vorabpauschale ist nicht Teil der CSV und wird aus Fondskursen berechnet. Der angerechnete Betrag kann von der Abrechnung deiner Bank abweichen.'
      :'<b>Hinweis:</b> Die Vorabpauschale ist nicht berücksichtigt. Bereits versteuerte Vorabpauschalen mindern den Verkaufsgewinn von Fonds, das Ergebnis (Steuer, nötige Verkaufsmenge, genutzter Freibetrag) kann sich dadurch verändern. Zuschaltbar über die Option oben.';
    this.taxRows=an.positions().filter(p=>p.open).map(p=>{
      const k=p.symbol||p.name, lots=lotsMap.get(k)||[];
      const shares=lots.reduce((s,l)=>s+l.shares,0), cost=lots.reduce((s,l)=>s+l.shares*l.cost,0), avg=shares?cost/shares:0;
      const auto=this.prices.get(k), manual=cfg.px[k], price=manual??(auto&&auto.price);
      const tf=cfg.tf[k]??TaxCalculator.defaultTf(p.assetClass);
      const opts=TaxCalculator.TF_OPTIONS.map(([v,l])=>`<option value="${v}" ${v===tf?'selected':''}>${l}</option>`).join('');
      const src=manual?`<span class="badge" title="Eigener Kurs überschreibt den Online-Kurs${auto?' ('+Fmt.eur(auto.price)+')':''}">manuell</span> <button class="link" data-pxreset="${Fmt.esc(k)}" title="Eigenen Kurs entfernen, Online-Kurs verwenden">zurücksetzen</button> `:'';
      let html=`<td>${Fmt.esc(p.name)}<br><small class="muted">${Fmt.esc(p.symbol)}</small></td>
        <td><select class="tf" data-k="${Fmt.esc(k)}">${opts}</select></td>
        <td class="r">${Fmt.num(shares)}</td>
        <td class="r">${src}<input class="px" data-k="${Fmt.esc(k)}" value="${price?+price.toFixed(4):''}" placeholder="Kurs" title="Kurs überschreiben; leeren für den Online-Kurs" inputmode="decimal"></td>
        <td class="r">${Fmt.eur(cost)}</td>
        <td class="r">${Fmt.eur(avg)}</td>`;
      const vals=[p.name.toLowerCase(),tf,shares,price||null,cost,avg,null,null,null,null,null,null,null];
      if(!price) return {vals,html:`<tr>${html}<td class="r muted" colspan="7">Kurs fehlt</td></tr>`};
      const stockPos=this.isStockKey(k), gain=shares*price-cost, pct=cost?gain/cost*100:0;
      // bereits versteuerte Vorabpauschalen (aus Vorjahren) mindern den steuerpflichtigen Gewinn
      const cr=this.taxCfg.useVorab&&(tf>0||/FUND|ETF/i.test(p.assetClass||''))?vc.credits(k,nowYear):[], lotCr=l=>VorabCalculator.lotCredit(cr,l);
      const credit=lots.reduce((a,l)=>a+l.shares*lotCr(l),0), taxGain=gain-credit, plan=calc.plan(lots,price,tf,stockPos,lotCr);
      const noGain=plan.all&&plan.gain<=0;
      const sell=noGain?0:plan.shares, sellAmt=sell*price, realized=noGain?0:plan.gain, taxv=calc.tax(taxGain,tf,stockPos);
      html+=`<td class="r ${Fmt.cls(gain)}">${Fmt.eur(gain)}</td>
        <td class="r ${Fmt.cls(gain)}">${Fmt.num(pct,2)} %</td>
        <td class="r">${credit?Fmt.eur(credit):'–'}</td>
        <td class="r">${noGain?'–':Fmt.num(sell,4)}${plan.all&&!noGain?' <span class="badge" title="Auch der Komplettverkauf schöpft den Freibetrag nicht aus">alles</span>':''}</td>
        <td class="r"><b>${noGain?'kein Gewinn':Fmt.eur(sellAmt)}</b></td>
        <td class="r">${Fmt.eur(realized*(1-tf))}</td>
        <td class="r">${Fmt.eur(taxv)}</td>`;
      vals.splice(6,7,gain,pct,credit,sell,sellAmt,realized*(1-tf),taxv);
      return {vals,html:`<tr>${html}</tr>`};
    });
    this.drawTaxTable();
  }

  /** Positionstabelle der Steuerberechnung zeichnen; Klick auf eine Überschrift sortiert auf-/absteigend */
  drawTaxTable(){
    const heads=['Position','Teilfreistellung','Stück','Kurs','Einstand','Einstand je Stück','Unreal. Gewinn','Unreal. %','abzgl. Vorabpauschale','Stück verkaufen','Verkaufsbetrag','Steuerpfl. Gewinn','Steuer bei Komplettverkauf'];
    const st=this.taxSort||(this.taxSort={i:0,dir:1}), i=st.i;
    // Zeilen ohne Wert (z. B. fehlender Kurs) stehen immer am Ende
    const rows=[...(this.taxRows||[])].sort((a,b)=>{
      const x=a.vals[i], y=b.vals[i];
      if(x==null&&y==null) return 0; if(x==null) return 1; if(y==null) return -1;
      return (x>y?1:x<y?-1:0)*st.dir;
    });
    this.$('taxTable').innerHTML='<thead><tr>'+heads.map((h,n)=>`<th data-i="${n}" class="${n>1?'r':''} sortable">${h}${n===i?(st.dir>0?' ▲':' ▼'):''}</th>`).join('')+'</tr></thead><tbody>'+
      (rows.map(r=>r.html).join('')||'<tr><td colspan="13" class="muted">Keine offenen Positionen</td></tr>')+'</tbody>';
  }

  /** ISIN-Liste aller Positionen (auch verkaufte, für den Depotverlauf) für den Kursabruf (data/isins.txt) */
  exportIsins(){
    const pos=new Analytics(this.all).positions().filter(p=>p.open&&/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(p.symbol)); // nur offene Positionen: geschlossene/fusionierte ISINs liefern oft falsche Kurse
    const seen=new Set(), isins=pos.filter(p=>!seen.has(p.symbol)&&seen.add(p.symbol));
    if(!isins.length){ toast('Keine ISINs in den Positionen gefunden'); return; }
    // Name als Kommentar: dient dem Kursabruf als Ersatzsuche, falls die ISIN bei Yahoo nicht gefunden wird
    download('isins.txt','# Format: ISIN [TICKER]  # Name\n'+isins.map(p=>`${p.symbol}  # ${String(p.name||'').replace(/[\r\n#]/g,' ').slice(0,60)}`).join('\n')+'\n','text/plain');
    toast(`${isins.length} ISINs exportiert – als data/isins.txt ins Repo hochladen`);
  }

  renderTxTable(){
    const ty=this.$('typeFilter').value;
    this.txTable.setData(this.view.filter(t=>!ty||t.type===ty));
  }


  /* ---------- Konto (Kontoauszüge): Empfänger/Absender und Kategorien ---------- */
  renderBank(){
    this.renderBalanceCheck();
    const bank=this.view.filter(t=>t.kind==='bankIn'||t.kind==='bankOut');
    const ids=['cBankFlow','cBankBal','cPayees','cSenders','cCats','cPiePayees','cPieSenders'];
    if(!bank.length){ this.$('catOverview').innerHTML=''; this.$('kpiBank').innerHTML=''; this.$('interestCard').hidden=true; this.$('payeeTable').innerHTML=''; this.$('purposeTable').innerHTML=''; ids.forEach(id=>{ this.charts.inst[id]?.destroy(); delete this.charts.inst[id]; }); return; }
    const catMap=this.account.cfg.catMap||{}, cat=t=>Categorizer.categoryOf(t,catMap,this.extra), payee=t=>Categorizer.payeeOf(t);
    // Umbuchungen zwischen eigenen Konten/Sparfächern verfälschen Einnahmen und Ausgaben -> getrennt behandeln
    const ext=bank.filter(t=>cat(t)!==Categorizer.INTERNAL), internal=bank.length-ext.length;
    const an=new Analytics(ext), s=an.summary(), L=an.months().map(Fmt.month);
    const inn=an.kindSeries('bankIn'), out=an.kindSeries('bankOut');
    this.$('kpiBank').innerHTML=this.kpi('Eingänge',Fmt.eur(s.bankIn),'ohne Umbuchungen/Sparen','pos')+this.kpi('Ausgaben',Fmt.eur(s.bankOut),'ohne Umbuchungen/Sparen')+
      this.kpi('Saldo',Fmt.eur(s.bankIn-s.bankOut),'',Fmt.cls(s.bankIn-s.bankOut))+this.kpi('Buchungen',Fmt.num(bank.length,0),`davon ${internal} Umbuchungen/Sparen`)+this.interestKpis(bank,cat);
    const bf=this.A('cBankFlow',ext), bi=bf.kindSeries('bankIn'), bo=bf.kindSeries('bankOut');
    this.charts.draw('cBankFlow','bar',{labels:bf.labels(),datasets:[{label:'Eingänge',data:bi,backgroundColor:PALETTE[1]},{label:'Ausgaben',data:bo.map(v=>-v),backgroundColor:PALETTE[3]}]},{legend:1});
    const all=this.A('cBankBal',bank), ai=all.kindSeries('bankIn'), ao=all.kindSeries('bankOut');
    this.charts.draw('cBankBal','line',{labels:all.labels(),datasets:[{label:'Kumuliert',data:all.cumulative(ai.map((v,i)=>v-ao[i])),borderColor:PALETTE[0],backgroundColor:PALETTE[0]+'22',fill:true,tension:.2,pointRadius:0}]});
    const top=(id,kind)=>this.A(id,ext).groupSum(t=>t.kind===kind,payee,Analytics.value).slice(0,10);
    const payees=top('cPayees','bankOut'), senders=top('cSenders','bankIn');
    this.charts.draw('cPayees','bar',{labels:payees.map(x=>x[0].slice(0,26)),datasets:[{label:'Ausgaben',data:payees.map(x=>x[1]),backgroundColor:PALETTE[3]}]},{horizontal:1});
    this.charts.draw('cSenders','bar',{labels:senders.map(x=>x[0].slice(0,26)),datasets:[{label:'Eingänge',data:senders.map(x=>x[1]),backgroundColor:PALETTE[1]}]},{horizontal:1});
    const cats=this.A('cCats',ext).groupSum(t=>t.kind==='bankOut',cat,Analytics.value);
    this.charts.draw('cCats','bar',{labels:cats.map(x=>x[0]),datasets:[{label:'Ausgaben',data:cats.map(x=>x[1]),backgroundColor:PALETTE[2]}]},{horizontal:1});
    // Kuchendiagramme: Anteil der größten Empfänger/Absender, Rest als "Übrige"
    const pie=(id,list)=>{
      const top=list.slice(0,8), rest=list.slice(8).reduce((s,x)=>s+x[1],0);
      const d=rest>0?[...top,['Übrige',rest]]:top;
      this.charts.draw(id,'doughnut',{labels:d.map(x=>x[0].slice(0,28)),datasets:[{data:d.map(x=>x[1]),backgroundColor:d.map((_,i)=>PALETTE[i%PALETTE.length]),borderWidth:0}]});
    };
    pie('cPiePayees',this.A('cPiePayees',ext).groupSum(t=>t.kind==='bankOut',payee,Analytics.value));
    pie('cPieSenders',this.A('cPieSenders',ext).groupSum(t=>t.kind==='bankIn',payee,Analytics.value));
    // Tabelle: alle Empfänger/Absender mit änderbarer Kategorie (gilt für alle Buchungen dieses Namens)
    const by=new Map();
    const dir=this.$('bankDir').value;
    for(const t of bank){ if(dir==='in'&&t.amount<=0||dir==='out'&&t.amount>=0) continue; const k=payee(t), e=by.get(k)||{n:0,sum:0,cat:cat(t)}; e.n++; e.sum+=t.amount; by.set(k,e); }
    const rows=[...by].sort((a,b)=>Math.abs(b[1].sum)-Math.abs(a[1].sum)).slice(0,300);
    const opts=c=>this.cats().map(x=>`<option${x===c?' selected':''}>${Fmt.esc(x)}</option>`).join('');
    this.$('bulkCat').innerHTML=opts(''); this.$('bulkBar').hidden=this.readonly;
    const tot=rows.reduce((a,[,e])=>({n:a.n+e.n,sum:a.sum+e.sum}),{n:0,sum:0});
    this.$('payeeTable').innerHTML='<table><thead><tr>'+(this.readonly?'':'<th><input type="checkbox" id="pickAll" title="Alle"></th>')+'<th>Empfänger / Absender</th><th>Kategorie</th><th class="r">Buchungen</th><th class="r">Summe</th></tr></thead><tbody>'+
      rows.map(([k,e])=>`<tr>${this.readonly?'':`<td><input type="checkbox" data-pick="${Fmt.esc(k)}"></td>`}<td><button class="link" data-drill="${Fmt.esc(k)}">${Fmt.esc(k)}</button></td><td><select data-payee="${Fmt.esc(k)}"${this.readonly?' disabled':''}>${opts(e.cat)}</select></td><td class="r">${e.n}</td><td class="r ${Fmt.cls(e.sum)}">${Fmt.eur(e.sum)}</td></tr>`).join('')+`</tbody><tfoot><tr class="sum">${this.readonly?'':'<td></td>'}<td><b>Summe (${rows.length} Empfänger/Absender)</b></td><td></td><td class="r"><b>${tot.n}</b></td><td class="r"><b class="${Fmt.cls(tot.sum)}">${Fmt.eur(tot.sum)}</b></td></tr></tfoot></table>`;
    this.renderCategories(bank,cat,payee);
    if(this.drill) this.showPayee(this.drill);
    // Verwendungszwecke
    const pt=this.purpose?.terms||[];
    this.$('purposeTable').innerHTML=pt.length?'<table><thead><tr><th>Begriff</th><th class="r">Buchungen</th><th class="r">Summe</th><th>Kategorie</th></tr></thead><tbody>'+pt.map(x=>`<tr><td>${Fmt.esc(x.term)}</td><td class="r">${x.count}</td><td class="r ${Fmt.cls(x.sum)}">${Fmt.eur(x.sum)}</td><td><select data-term="${Fmt.esc(x.term)}"${this.readonly?' disabled':''}>${opts(x.category)}</select></td></tr>`).join('')+'</tbody></table>':'<span class="muted">Noch keine wiederkehrenden Begriffe erkannt.</span>';
  }

  /* ---------- Wiederkehrende Zahlungen: Verträge, Abos, Gehalt, Ausfälle ---------- */
  renderRecurring(){
    const dir=this.$('recDir').value, all=this.rec.series;
    this.auto=AutoPots.assign(all.filter(r=>!r.internal),AccountView.potKey);   // automatische Töpfe
    const list=all.filter(r=>dir==='all'||r.dir===dir);
    const fixed=list.filter(r=>!r.internal&&r.status==='aktiv');
    const sum=d=>fixed.filter(r=>r.dir===d).reduce((x,r)=>x+r.monthly,0);
    const issues=list.filter(r=>r.status!=='aktiv'||r.missing.length||r.changed);
    this.$('kpiRec').innerHTML=this.kpi('Feste Eingänge / Monat',Fmt.eur(sum('in')),`${fixed.filter(r=>r.dir==='in').length} aktive Zahlungen`,'pos')+
      this.kpi('Feste Ausgaben / Monat',Fmt.eur(sum('out')),`${fixed.filter(r=>r.dir==='out').length} aktive Verträge und Abos`)+
      this.kpi('Frei verfügbar / Monat',Fmt.eur(sum('in')-sum('out')),'feste Eingänge minus feste Ausgaben',Fmt.cls(sum('in')-sum('out')))+
      this.kpi('Auffälligkeiten',String(issues.length),issues.length?'siehe Liste unten':'alles regelmäßig',issues.length?'neg':'');
    const st=r=>`<span class="badge ${r.status==='aktiv'?'ok':'bad'}">${Fmt.esc(r.status)}</span>`;
    this.$('recTable').innerHTML=list.length?'<table><thead><tr><th>Name</th><th>Kategorie</th><th>Art</th><th>Rhythmus</th><th class="r">Betrag</th><th class="r">Pro Monat</th><th>Zuletzt</th><th>Nächste erwartet</th><th>Status</th><th>Topf</th></tr></thead><tbody>'+
      list.map(r=>`<tr><td><button class="link" data-drill="${Fmt.esc(r.payee)}" data-from="rec">${Fmt.esc(r.payee)}</button></td><td>${Fmt.esc(r.category)}</td><td>${r.dir==='in'?'Eingang':'Ausgang'}</td><td>${Fmt.esc(r.interval)}</td><td class="r ${r.dir==='in'?'pos':''}">${Fmt.eur(r.amount)}</td><td class="r">${Fmt.eur(r.monthly)}</td><td>${Fmt.date(r.last)}</td><td>${r.status==='aktiv'?Fmt.date(r.next):'–'}</td><td>${st(r)}</td><td>${this.potSelect(r)}</td></tr>`).join('')+'</tbody></table>'
      :'<span class="muted">Keine wiederkehrenden Zahlungen in dieser Richtung erkannt.</span>';
    this.renderPots(all.filter(r=>!r.internal));
    const mn=m=>Fmt.month(m);
    this.$('recIssues').innerHTML=issues.length?'<ul class="issues">'+issues.map(r=>{
      const parts=[];
      if(r.status==='ausgefallen') parts.push(`ausgefallen: erwartet am ${Fmt.date(r.next)}, bisher keine Buchung`);
      if(r.status==='vermutlich beendet') parts.push(`vermutlich beendet: letzte Zahlung am ${Fmt.date(r.last)}`);
      if(r.missing.length) parts.push(`fehlte in ${r.missing.map(mn).join(', ')}`);
      if(r.changed) parts.push(`Betrag geändert von ${Fmt.eur(r.changed.from)} auf ${Fmt.eur(r.changed.to)}`);
      return `<li><b>${Fmt.esc(r.payee)}</b> (${r.dir==='in'?'Eingang':'Ausgang'}, ${Fmt.esc(r.interval)}): ${Fmt.esc(parts.join('; '))}</li>`;
    }).join('')+'</ul>':'<span class="muted">Keine Auffälligkeiten erkannt.</span>';
    // Diagramm: feste Zahlungen je Monat
    const rr=this.rangeOf('cRecFlow'), rinfo=Analytics.rangeInfo(rr==='all'?'all':'year'), cur=Analytics.rangeInfo('month').keys[0].slice(0,7);
    let months=[...new Set(list.flatMap(r=>Object.keys(r.perMonth)))].sort();
    if(rr==='year') months=rinfo.keys; else if(rr==='week'||rr==='month') months=[cur]; // feste Zahlungen sind monatlich
    const per=d=>months.map(m=>list.filter(r=>r.dir===d&&!r.internal).reduce((x,r)=>x+(r.perMonth[m]||0),0));
    const ds=[]; if(dir!=='out') ds.push({label:'Eingänge',data:per('in'),backgroundColor:PALETTE[1]}); if(dir!=='in') ds.push({label:'Ausgaben',data:per('out'),backgroundColor:PALETTE[3]});
    this.charts.draw('cRecFlow','bar',{labels:months.map(mn),datasets:ds},{legend:1});
    // Matrix der letzten 12 Monate: Betrag, "fehlt" bei Ausfall
    const last12=months.slice(-12);
    this.$('recMatrix').innerHTML=list.length&&last12.length?'<table><thead><tr><th>Name</th>'+last12.map(m=>`<th class="r">${Fmt.esc(mn(m))}</th>`).join('')+'</tr></thead><tbody>'+
      list.filter(r=>!r.internal).map(r=>`<tr><td>${Fmt.esc(r.payee)}</td>`+last12.map(m=>{
        const v=r.perMonth[m];
        if(v!=null) return `<td class="r ${r.dir==='in'?'pos':''}">${Fmt.eur(v)}</td>`;
        if(r.missing.includes(m)) return '<td class="r neg">fehlt</td>';
        return '<td class="r muted">–</td>';
      }).join('')+'</tr>').join('')+'</tbody></table>':'<span class="muted">Keine Daten.</span>';
  }

  /** Bestand, Import-Protokoll (mit Rückgängig-Knopf je Import) */
  renderData(){
    const n=this.all.length;
    this.$('dataInfo').innerHTML=n?`<b>${Fmt.num(n,0)}</b> Transaktionen gespeichert (${Fmt.date(this.all[0].date)} – ${Fmt.date(this.all[n-1].date)})`:'Noch keine Daten gespeichert.';
    const log=this.account.log;
    this.$('importLog').innerHTML=log.length?'<table><thead><tr><th>Zeitpunkt</th><th>Datei</th><th>Art</th><th class="r">Neu</th><th class="r">Übersprungen</th><th>Hinweise</th><th></th></tr></thead><tbody>'+
      log.slice(0,200).map(l=>`<tr><td>${Fmt.esc(l.when)}</td><td>${Fmt.esc(l.name)}</td><td>${Fmt.esc(l.type||l.kind)}</td><td class="r pos">${Fmt.num(l.added||0,0)}</td><td class="r">${Fmt.num(l.skipped||0,0)}</td><td class="wrap">${Fmt.esc((l.warnings||[]).join(' · '))}</td><td><button data-undo="${Fmt.esc(l.id)}">rückgängig</button></td></tr>`).join('')+'</tbody></table>'
      :'<span class="muted">Noch keine Importe.</span>';
  }

  /* ---------- Export ---------- */
  /**
   * Diagnose-Auszug: nur Wertpapier-Buchungen, ohne IBAN, Gegenkonto, Verwendungszweck und Transaktions-ID.
   * Zusätzlich die Herkunft (CSV/PDF) und eine laufende Nummer, damit doppelte Importe erkennbar sind.
   */
  diagnosticExtract(){
    const f=this.$('diagFilter').value.trim().toLowerCase(), monthOnly=this.$('diagMonth').checked;
    const logKind=new Map((this.account.log||[]).map(l=>[l.id,l.kind==='csv'?'CSV':'PDF '+(l.type||'')]));
    const rows=this.all.filter(t=>['buy','sell','dividend','interest','other'].includes(t.kind)&&!/CARD|TRANSFER|INBOUND|OUTBOUND|BANK/i.test(t.type||''))
      .filter(t=>!f||[t.symbol,t.name].join(' ').toLowerCase().includes(f));
    if(!rows.length){ toast('Keine passenden Buchungen gefunden'); return; }
    const num=x=>String(Math.round(x*1e6)/1e6).replace('.',',');
    const cols=['nr','datum','kategorie','art','klasse','name','isin','stueck','kurs','betrag','gebuehr','steuer','herkunft'];
    const lines=[cols.join(';'),...rows.map((t,i)=>[i+1,monthOnly?t.date.slice(0,7):t.date,t.category,t.type,t.assetClass,String(t.name).replace(/;/g,','),t.symbol,num(t.shares),num(t.price),num(t.amount),num(t.fee),num(t.tax),logKind.get(t.src)||'?'].join(';'))];
    const out=this.$('diagOut'); out.hidden=false; out.value=lines.join('\n'); out.select();
    toast(`${rows.length} Buchungen im Auszug – Text markiert, mit Strg+C kopieren`);
  }

  exportCsv(){
    if(!this.all.length) return;
    const cols=Object.keys(this.all[0].raw);
    const csv=[cols.map(csvCell).join(','),...this.all.map(t=>cols.map(c=>csvCell(t.raw[c])).join(','))].join('\n');
    download('transaktionen.csv',csv,'text/csv');
  }
}
