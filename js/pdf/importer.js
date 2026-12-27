import { sha256Hex, LIMITS } from '../util.js';
import { Transaction } from '../depot/csv.js';
import { PdfExtractor, OcrPool } from './extract.js';
import { parseDocument } from './parse.js';

/**
 * Massenimport von PDF-Dokumenten (ca. 200 gleichzeitig): mehrere Dokumente parallel, OCR-Seiten über einen
 * Worker-Pool, Fortschritt, Abbrechen, Ergebnisliste. Alle Texte aus Dateien werden nur per textContent angezeigt.
 */
export class PdfImporter {
  static CONCURRENCY = 3;

  /**
   * files: File[]; opts: {knownHashes:Set, box:Element, add(items,entry)->entry, persist()}
   * Liefert {docs, added, skipped, failed, dupFiles, cancelled}
   */
  async run(files,opts){
    const ocr=new OcrPool(), extractor=new PdfExtractor(ocr);
    const ui=new ImportUi(opts.box,files.length);
    const res={docs:0,added:0,skipped:0,failed:0,dupFiles:0,cancelled:false};
    const seen=new Set(opts.knownHashes);
    let next=0, done=0;
    // Reihenfolge nach Dateiname: stabile, nachvollziehbare Verarbeitung
    const queue=[...files].sort((a,b)=>a.name.localeCompare(b.name,'de',{numeric:true}));

    const worker=async()=>{
      while(next<queue.length&&!ui.cancelled){
        const f=queue[next++];
        try{ await this.one(f,extractor,seen,opts,res,ui); }
        catch(e){ res.failed++; ui.problem(f.name,e.name==='PasswordException'?'passwortgeschützt':e.message); }
        ui.progress(++done);
        if(done%20===0) await opts.persist(); // Zwischenstand sichern
      }
    };
    try{ await Promise.all(Array.from({length:PdfImporter.CONCURRENCY},worker)); }
    finally{ await ocr.stop(); }
    res.cancelled=ui.cancelled; ui.finish(res);
    return res;
  }

  async one(f,extractor,seen,opts,res,ui){
    if(f.size>LIMITS.pdf) throw new Error('Datei zu groß (max. 60 MB)');
    const buf=await f.arrayBuffer();
    if(new TextDecoder().decode(buf.slice(0,5))!=='%PDF-') throw new Error('keine PDF-Datei');
    const hash=await sha256Hex(buf);
    if(seen.has(hash)){ res.dupFiles++; ui.note(f.name+': bereits importiert (übersprungen)'); return; }
    ui.status(f.name);
    const {lines,usedOcr}=await extractor.extract(buf,{onProgress:m=>ui.status(f.name+' – '+m)});
    const doc=parseDocument(lines);
    if(!doc||!doc.tx.length){ res.failed++; ui.problem(f.name,'Dokumentart nicht erkannt'); return; }
    const id=crypto.randomUUID();
    const items=doc.tx.map(t=>Transaction.build({...t,src:id})).filter(Boolean);
    const warnings=[...doc.warnings]; if(usedOcr) warnings.push('per OCR gelesen');
    const entry=opts.add(items,{id,when:new Date().toLocaleString('de-DE'),name:f.name,kind:'pdf',type:doc.label,hash,warnings,check:doc.check||null});
    seen.add(hash); res.docs++; res.added+=entry.added; res.skipped+=entry.skipped;
    if(doc.warnings.length) ui.problem(f.name,doc.warnings.join(' · '),true);
  }
}

/** Fortschrittsanzeige (nur DOM-APIs mit textContent – keine HTML-Zeichenketten aus Dateinamen) */
class ImportUi {
  constructor(box,total){
    this.cancelled=false; this.total=total; box.replaceChildren();
    const mk=(tag,cls,txt)=>{ const e=document.createElement(tag); if(cls) e.className=cls; if(txt!=null) e.textContent=txt; return e; };
    this.bar=mk('progress'); this.bar.max=total; this.bar.value=0;
    this.label=mk('div','small',`0 / ${total}`); this.cur=mk('div','muted small','');
    this.cancel=mk('button',null,'Abbrechen'); this.cancel.onclick=()=>{ this.cancelled=true; this.cancel.disabled=true; this.cur.textContent='Wird nach den laufenden Dokumenten beendet …'; };
    this.list=mk('ul','problems');
    box.append(this.bar,this.label,this.cur,this.cancel,this.list); this.box=box; this.mk=mk;
  }
  progress(n){ this.bar.value=n; this.label.textContent=`${n} / ${this.total} Dokumente verarbeitet`; }
  status(t){ this.cur.textContent=t; }
  note(t){ if(this.list.children.length<300) this.list.append(this.mk('li','muted',t)); }
  problem(name,msg,warn){ if(this.list.children.length<300) this.list.append(this.mk('li',warn?'warn':'neg',`${name}: ${msg}`)); }
  finish(res){
    this.cancel.remove(); this.cur.textContent='';
    this.label.textContent=`Fertig: ${res.docs} Dokument(e) ausgewertet, ${res.added} neue Buchungen, ${res.skipped} schon vorhanden, ${res.dupFiles} Datei(en) schon importiert, ${res.failed} nicht auswertbar`+(res.cancelled?' (abgebrochen)':'');
  }
}
