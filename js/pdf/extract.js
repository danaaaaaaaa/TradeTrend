/**
 * Text aus PDF-Dateien: pdf.js (Textebene) und, wenn eine Seite keinen Text hat, OCR (Tesseract, lokal aus vendor/).
 * Ergebnis: Zeilen als Textliste je Dokument.
 */
const PDFJS = new URL('../../vendor/pdfjs/', import.meta.url).href;
const TESS = new URL('../../vendor/tesseract/', import.meta.url).href;

/** Lädt pdf.js einmalig */
let pdfjsPromise;
function loadPdfjs(){
  if(!pdfjsPromise) pdfjsPromise=import(PDFJS+'pdf.min.mjs').then(m=>{ m.GlobalWorkerOptions.workerSrc=PDFJS+'pdf.worker.min.mjs'; return m; });
  return pdfjsPromise;
}

/** OCR-Pool: mehrere Tesseract-Worker, die Seiten parallel verarbeiten */
export class OcrPool {
  constructor(){ this.scheduler=null; this.size=Math.max(1,Math.min(4,(navigator.hardwareConcurrency||2)-1)); }

  async _loadScript(){
    if(window.Tesseract) return;
    await new Promise((res,rej)=>{ const s=document.createElement('script'); s.src=TESS+'tesseract.min.js'; s.onload=res; s.onerror=()=>rej(new Error('OCR-Bibliothek nicht ladbar')); document.head.appendChild(s); });
  }

  async start(){
    if(this.scheduler) return;
    await this._loadScript();
    const T=window.Tesseract; this.scheduler=T.createScheduler();
    for(let i=0;i<this.size;i++){
      // workerBlobURL:false -> kein Blob-Worker (CSP erlaubt nur Worker aus der eigenen Herkunft)
      const w=await T.createWorker('deu',1,{workerPath:TESS+'worker.min.js',corePath:TESS+'core',langPath:TESS+'lang',
        workerBlobURL:false,gzip:true,cacheMethod:'none'});
      await w.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
      this.scheduler.addWorker(w);
    }
  }

  async recognize(canvas){
    await this.start();
    const r=await this.scheduler.addJob('recognize',canvas);
    return r.data.text;
  }

  async stop(){ if(this.scheduler){ await this.scheduler.terminate(); this.scheduler=null; } }
}

/** Zeilen einer Textebene: Elemente nach y gruppieren, nach x sortieren, Lücken als Leerzeichen */
function linesFromItems(items){
  const rows=[];
  for(const it of items){
    if(!it.str||!it.str.trim()) continue;
    const y=it.transform[5], x=it.transform[4];
    let row=rows.find(r=>Math.abs(r.y-y)<3);
    if(!row){ row={y,cells:[]}; rows.push(row); }
    row.cells.push({x,w:it.width,s:it.str});
  }
  rows.sort((a,b)=>b.y-a.y);
  return rows.map(r=>{
    r.cells.sort((a,b)=>a.x-b.x);
    let out='', end=null;
    for(const c of r.cells){
      if(end!=null){ const gap=c.x-end; out+=gap>12?'   ':gap>1?' ':''; }
      out+=c.s; end=c.x+c.w;
    }
    return out.trim();
  }).filter(Boolean);
}

export class PdfExtractor {
  constructor(ocr){ this.ocr=ocr; }

  /**
   * buffer: ArrayBuffer der PDF. Liefert {lines, usedOcr, pages}. Wirft bei Passwortschutz mit name 'PasswordException'.
   */
  async extract(buffer,{forceOcr=false,onProgress=()=>{}}={}){
    const pdfjs=await loadPdfjs();
    const task=pdfjs.getDocument({data:new Uint8Array(buffer),standardFontDataUrl:PDFJS+'standard_fonts/',wasmUrl:PDFJS+'wasm/',enableXfa:false});
    const doc=await task.promise;
    const lines=[]; let usedOcr=false;
    try{
      for(let p=1;p<=doc.numPages;p++){
        const page=await doc.getPage(p);
        let pl=[];
        if(!forceOcr){ const tc=await page.getTextContent(); pl=linesFromItems(tc.items); }
        if(forceOcr||pl.join('').replace(/\s/g,'').length<30){
          onProgress(`Seite ${p}/${doc.numPages}: Texterkennung (OCR)`);
          // ca. 200 dpi, Pixelzahl begrenzen (Speicher)
          const base=page.getViewport({scale:1});
          const scale=Math.min(200/72,Math.sqrt(16e6/(base.width*base.height)));
          const vp=page.getViewport({scale});
          const canvas=document.createElement('canvas'); canvas.width=Math.ceil(vp.width); canvas.height=Math.ceil(vp.height);
          await page.render({canvas,viewport:vp,background:'white'}).promise;
          const text=await this.ocr.recognize(canvas);
          canvas.width=canvas.height=0;
          pl=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean); usedOcr=true;
        }
        lines.push(...pl); page.cleanup();
      }
    } finally { await task.destroy(); }
    return {lines,usedOcr,pages:doc.numPages};
  }
}
