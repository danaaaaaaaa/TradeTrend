import { Fmt } from '../util.js';
import { CategoryMembers } from './members.js';

/**
 * Panel "Buchungen zu einer Kategorie hinzufügen": zeigt alle noch nicht zugeordneten Buchungen mit Suche und Filtern,
 * Einzelauswahl per Klick und optional automatischem Hinzufügen aller Buchungen desselben Empfängers/Absenders
 * oder mit ähnlichem Verwendungszweck.
 * env: {cfg, rows(), payeeOf(t), catOf(t), tokens(t), onChange(), toast(msg)}
 */
export class CategoryAddPanel {
  constructor(root,env){
    this.root=root; this.env=env; this.cat=null; this.sel=new Set(); this.terms=new Set();
    root.addEventListener('input',e=>{ if(e.target.closest('.addf')) this.renderList(); });
    root.addEventListener('change',e=>{ if(e.target.closest('.addf')) this.renderList(); if(e.target.matches('[data-term]')){ e.target.checked?this.terms.add(e.target.dataset.term):this.terms.delete(e.target.dataset.term); } });
    root.addEventListener('click',e=>this.click(e));
  }

  open(cat){
    this.cat=cat; this.sel=new Set(); this.terms=new Set();
    this.root.hidden=false;
    this.root.innerHTML=`<div class="row between"><h3 class="m0">Buchungen zu „${Fmt.esc(cat)}“ hinzufügen</h3><button data-act="close">Schließen</button></div>
      <p class="note">Angezeigt werden alle Buchungen, die noch nicht zu dieser Kategorie gehören. Suche: Begriffe mit Komma trennen (ODER), mehrere Wörter in einem Begriff müssen alle vorkommen, „-begriff“ schließt aus. Gesucht wird in Name und Verwendungszweck.</p>
      <div class="sugg">${CategoryMembers.SUGGESTIONS.map((s,i)=>`<button class="chip" data-act="sugg" data-i="${i}" title="${Fmt.esc(s[1])}">${Fmt.esc(s[0])}</button>`).join('')}</div>
      <div class="row addf">
        <input type="search" id="addQ" placeholder="Suche, z. B. obi, bauhaus, farbe">
        <label>Von <input type="date" id="addFrom"></label><label>Bis <input type="date" id="addTo"></label>
        <label>Betrag ab (€) <input type="number" id="addMin" min="0" step="1" placeholder="0"></label>
        <select id="addDir"><option value="all">Ein- und Ausgänge</option><option value="out">Nur Ausgänge</option><option value="in">Nur Eingänge</option></select>
        <label class="chk"><input type="checkbox" id="addOpen"> nur ohne eigene Kategorie (Sonstiges/Umbuchung)</label>
      </div>
      <div class="row between mt"><span id="addCount" class="muted"></span><span><button data-act="all">Alle angezeigten auswählen</button> <button data-act="none">Auswahl aufheben</button></span></div>
      <div class="tbl-wrap addlist" id="addList"></div>
      <div class="addbar" id="addBar"></div>`;
    this.renderList();
    this.root.scrollIntoView({behavior:'smooth',block:'start'});
  }

  /** Buchungen, die noch nicht zur Kategorie gehören und den Filtern entsprechen */
  candidates(){
    const e=this.env, q=this.root.querySelector('#addQ').value, from=this.root.querySelector('#addFrom').value, to=this.root.querySelector('#addTo').value;
    const min=parseFloat(this.root.querySelector('#addMin').value)||0, dir=this.root.querySelector('#addDir').value, openOnly=this.root.querySelector('#addOpen').checked;
    const match=CategoryMembers.matcher(q), idx=CategoryMembers.index(e.cfg);
    return e.rows().filter(t=>{
      const p=e.payeeOf(t), c=e.catOf(t);
      if(c===this.cat||CategoryMembers.how(idx,this.cat,t,p)) return false;
      if(from&&t.date<from) return false; if(to&&t.date>to) return false;
      if(Math.abs(t.amount)<min) return false;
      if(dir==='out'&&t.amount>=0||dir==='in'&&t.amount<=0) return false;
      if(openOnly&&!/^(Sonstiges|Umbuchung)/.test(c)) return false;
      return match(t);
    }).sort((a,b)=>b.ts-a.ts);
  }

  renderList(){
    const e=this.env, list=this.candidates(), MAX=3000; this.list=list;
    this.root.querySelector('#addCount').textContent=`${list.length} Buchungen gefunden${list.length>MAX?` (die ersten ${MAX} werden angezeigt, bitte Suche eingrenzen)`:''}`;
    this.root.querySelector('#addList').innerHTML='<table><thead><tr><th></th><th>Datum</th><th>Empfänger / Absender</th><th class="r">Betrag</th><th>Verwendungszweck</th><th>Kategorie</th></tr></thead><tbody>'+
      list.slice(0,MAX).map(t=>`<tr data-k="${Fmt.esc(t.key)}" class="${this.sel.has(t.key)?'sel':''}"><td><input type="checkbox" data-pick="${Fmt.esc(t.key)}"${this.sel.has(t.key)?' checked':''}></td><td>${Fmt.date(t.date)}</td><td>${Fmt.esc(e.payeeOf(t))}</td><td class="r ${Fmt.cls(t.amount)}">${Fmt.eur(t.amount)}</td><td class="wrap">${Fmt.esc(t.description||'')}</td><td>${Fmt.esc(e.catOf(t))}</td></tr>`).join('')+'</tbody></table>';
    this.renderBar();
  }

  /** Aktionsleiste: Optionen für Empfänger/Absender und ähnliche Verwendungszwecke, Hinzufügen */
  renderBar(){
    const e=this.env, sel=this.list.filter(t=>this.sel.has(t.key));
    const terms=sel.length?CategoryMembers.commonTerms(sel,e.tokens,e.rows()):[];
    this.terms=new Set([...this.terms].filter(w=>terms.includes(w)));
    const payees=[...new Set(sel.map(e.payeeOf))];
    this.root.querySelector('#addBar').innerHTML=sel.length?`<b>${sel.length} Buchung(en) ausgewählt</b>
      <label class="chk"><input type="checkbox" id="optPayee"> Auch alle Buchungen dieser Empfänger/Absender hinzufügen (${payees.length}: ${Fmt.esc(payees.slice(0,3).join(', '))}${payees.length>3?' …':''}), künftige Importe eingeschlossen</label>
      ${terms.length?`<div class="chk">Auch Buchungen mit ähnlichem Verwendungszweck hinzufügen, Begriffe: ${terms.map(w=>`<label class="chip"><input type="checkbox" data-term="${Fmt.esc(w)}"${this.terms.has(w)?' checked':''}> ${Fmt.esc(w)}</label>`).join(' ')}</div>`:''}
      <button class="primary" data-act="add">Zu „${Fmt.esc(this.cat)}“ hinzufügen</button>`:'<span class="muted">Buchungen anklicken, um sie auszuwählen.</span>';
  }

  click(e){
    const b=e.target.closest('[data-act]'), row=e.target.closest('tr[data-k]');
    if(b){
      const a=b.dataset.act;
      if(a==='close'){ this.root.hidden=true; this.root.innerHTML=''; return; }
      if(a==='sugg'){ this.root.querySelector('#addQ').value=CategoryMembers.SUGGESTIONS[+b.dataset.i][1]; this.renderList(); return; }
      if(a==='all'){ this.list.forEach(t=>this.sel.add(t.key)); this.renderList(); return; }
      if(a==='none'){ this.sel.clear(); this.renderList(); return; }
      if(a==='add') return this.apply();
    }
    if(row){ const k=row.dataset.k; this.sel.has(k)?this.sel.delete(k):this.sel.add(k); this.renderList(); }
  }

  /** Auswahl (und optional Empfänger/Begriffe) der Kategorie hinzufügen */
  apply(){
    const e=this.env, m=CategoryMembers.entry(e.cfg,this.cat), sel=this.list.filter(t=>this.sel.has(t.key));
    if(!sel.length) return;
    const before=new Set(this.list.map(t=>t.key));
    sel.forEach(t=>CategoryMembers.add(m.tx,t.key));
    if(this.root.querySelector('#optPayee')?.checked) sel.forEach(t=>CategoryMembers.add(m.payees,e.payeeOf(t)));
    this.terms.forEach(w=>CategoryMembers.add(m.terms,w));
    this.sel.clear();
    e.onChange(); // speichert und zeichnet neu
    this.renderList();
    e.toast(`${before.size-this.list.length} Buchungen hinzugefügt`);
  }
}
