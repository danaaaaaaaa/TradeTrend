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
    this.inst[id]=new Chart(document.getElementById(id),{
      type, data,
      options:{
        responsive:true, maintainAspectRatio:false, indexAxis:h?'y':'x',
        interaction:{mode:pie?'nearest':'index',intersect:pie},
        plugins:{
          legend:{display:!!opts.legend||pie,position:'bottom',labels:{color:text,boxWidth:12}},
          tooltip:{callbacks:{label:c=>{
            const v=typeof c.parsed==='number'?c.parsed:(h?c.parsed.x:c.parsed.y);
            return `${c.dataset.label&&!pie?c.dataset.label:c.label}: ${opts.plain?Fmt.num(v,0):Fmt.eur(v)}`;
          }}}
        },
        scales:pie?{}:{x:h?money:cat,y:h?cat:money}
      }
    });
  }
  resizeAll(){ Object.values(this.inst).forEach(c=>c.resize()); }
}
