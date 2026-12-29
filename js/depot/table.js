import { Fmt } from '../util.js';

/**
 * Tabelle mit Sortierung, Suche und Seitenwechsel.
 * Spalten mit sum:row=>Zahl erhalten in einer Summenzeile die Summe über ALLE gefilterten Zeilen (nicht nur die sichtbare Seite).
 */
export class DataTable {
  constructor(root,cols,opts={}){
    this.root=root; this.cols=cols; this.pageSize=opts.pageSize||Infinity; this.sumTop=!!opts.sumTop; // pageSize Infinity: alles in einer Liste; sumTop: Summenzeile oberhalb der Zeilen
    this.sort={i:opts.sortIndex??0,dir:opts.sortDir??-1};
    this.searchFn=opts.searchFn||(r=>JSON.stringify(r).toLowerCase());
    this.rows=[]; this.page=0; this.q='';
    root.innerHTML=`<div class="tbl-tools"><input type="search" placeholder="Suchen…"><span class="count"></span></div>
      <div class="tbl-wrap"><table><thead></thead><tbody></tbody><tfoot></tfoot></table></div><div class="pager"></div>`;
    root.querySelector('input').addEventListener('input',e=>{ this.q=e.target.value.toLowerCase(); this.page=0; this.render(); });
    root.querySelector('thead').addEventListener('click',e=>{
      const th=e.target.closest('th'); if(!th) return;
      const i=+th.dataset.i;
      this.sort = this.sort.i===i ? {i,dir:-this.sort.dir} : {i,dir:1};
      this.render();
    });
    root.querySelector('.pager').addEventListener('click',e=>{
      const a=e.target.dataset.act; if(!a) return;
      this.page += a==='next'?1:-1; this.render();
    });
  }
  setData(rows){ this.rows=rows; this.page=0; this.render(); }
  render(){
    let r=this.rows;
    if(this.q) r=r.filter(x=>this.searchFn(x).includes(this.q));
    const c=this.cols[this.sort.i], d=this.sort.dir;
    r=[...r].sort((a,b)=>{ const x=c.val(a), y=c.val(b); return (x>y?1:x<y?-1:0)*d; });
    const pages=Math.max(1,Math.ceil(r.length/this.pageSize));
    this.page=Math.min(this.page,pages-1);
    const slice=r.slice(this.page*this.pageSize,(this.page+1)*this.pageSize);
    const head='<tr>'+this.cols.map((c,i)=>
      `<th data-i="${i}" class="${c.right?'r':''}">${c.label}${i===this.sort.i?(this.sort.dir>0?' ▲':' ▼'):''}</th>`).join('')+'</tr>';
    this.root.querySelector('tbody').innerHTML=slice.map(row=>'<tr>'+this.cols.map(c=>
      `<td class="${c.right?'r':''}">${c.html(row)}</td>`).join('')+'</tr>').join('')
      || `<tr><td colspan="${this.cols.length}" class="muted">Keine Einträge</td></tr>`;
    // Summenzeile über alle gefilterten Zeilen
    const hasSum=this.cols.some(c=>c.sum)&&r.length>0;
    const sumRow=hasSum?'<tr class="sum">'+this.cols.map((c,i)=>{
      if(c.sum){ const v=r.reduce((s,x)=>s+(c.sum(x)||0),0); return `<td class="r"><b>${c.sumHtml?c.sumHtml(v):`<span class="${Fmt.cls(v)}">${Fmt.eur(v)}</span>`}</b></td>`; }
      return i===0?`<td><b>Summe (${r.length} Zeilen)</b></td>`:'<td></td>';
    }).join('')+'</tr>':'';
    this.root.querySelector('thead').innerHTML=head+(this.sumTop?sumRow:'');
    this.root.querySelector('tfoot').innerHTML=this.sumTop?'':sumRow;
    this.filtered=r;
    this.root.querySelector('.count').textContent=`${r.length} Einträge`;
    this.root.querySelector('.pager').innerHTML= pages>1
      ? `<button data-act="prev" ${this.page===0?'disabled':''}>Zurück</button> Seite ${this.page+1} / ${pages} <button data-act="next" ${this.page>=pages-1?'disabled':''}>Weiter</button>` : '';
  }
}
