import { Fmt } from '../util.js';

/** Diagramme (Chart.js, global geladen aus vendor/) */
export class Charts {
  constructor(){ this.inst={}; }
  css(v){ return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }
  /** opts: horizontal, stacked, legend */
  draw(id,type,data,opts={}){
    this.inst[id]?.destroy();
    const text=this.css('--muted'), grid=this.css('--line'), pie=type==='doughnut', h=!!opts.horizontal;
    const money={stacked:!!opts.stacked,ticks:{color:text,callback:v=>Fmt.short(v)},grid:{color:grid}};
    const cat={stacked:!!opts.stacked,ticks:{color:text,maxTicksLimit:h?12:10},grid:{display:false}};
    // Kuchendiagramme: Prozentanteile in Legende, Tooltip und auf den Segmenten
    const total=pie?(data.datasets[0].data||[]).reduce((a,b)=>a+b,0):0, pct=v=>total?Fmt.num(v/total*100,1)+' %':'';
    const pctPlugin={id:'pct',afterDatasetsDraw(ch){
      if(!pie||!total) return;
      const ctx=ch.ctx, meta=ch.getDatasetMeta(0);
      ctx.save(); ctx.font='600 12px sans-serif'; ctx.fillStyle='#fff'; ctx.textAlign='center'; ctx.textBaseline='middle';
      meta.data.forEach((arc,i)=>{ const v=data.datasets[0].data[i]; if(v/total<0.04) return; // kleine Segmente: nur Legende/Tooltip
        const pos=arc.tooltipPosition(); ctx.fillText(pct(v),pos.x,pos.y); });
      ctx.restore();
    }};
    this.inst[id]=new Chart(document.getElementById(id),{
      type, data, plugins:[pctPlugin],
      options:{
        responsive:true, maintainAspectRatio:false, indexAxis:h?'y':'x',
        interaction:{mode:pie?'nearest':'index',intersect:pie},
        plugins:{
          legend:{display:!!opts.legend||pie,position:'bottom',labels:{color:text,boxWidth:12,
            generateLabels:pie?ch=>{ const d=ch.data; return d.labels.map((l,i)=>({text:`${l} (${pct(d.datasets[0].data[i])})`,fillStyle:d.datasets[0].backgroundColor[i],strokeStyle:d.datasets[0].backgroundColor[i],fontColor:text,hidden:!ch.getDataVisibility(i),index:i})); }:undefined}},
          tooltip:{callbacks:{label:c=>{
            const v=typeof c.parsed==='number'?c.parsed:(h?c.parsed.x:c.parsed.y);
            return `${c.dataset.label&&!pie?c.dataset.label:c.label}: ${opts.plain?Fmt.num(v,0):Fmt.eur(v)}${pie?' ('+pct(v)+')':''}`;
          }}}
        },
        scales:pie?{}:{x:h?money:cat,y:h?cat:money}
      }
    });
  }
  resizeAll(){ Object.values(this.inst).forEach(c=>c.resize()); }
}
