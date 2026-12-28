import { Fmt, $, toast, download, LIMITS } from './util.js';
import { Analytics } from './depot/analytics.js';
import { accountSummary } from './depot/summary.js';
import { AccountProfile } from './depot/profile.js';

/**
 * Startseite: Kontenübersicht mit Kennzahlen, Konten anlegen/umbenennen/löschen,
 * Gesamtansicht, Passwort ändern, verschlüsseltes Backup.
 * ctx: {manager, prices, open(id), openAll(), lock(), toggleTheme()}
 */
export class StartPage {
  constructor(root,ctx){ this.root=root; this.ctx=ctx; }

  /** Kennzahlen eines Kontos (setzt dabei t.kind) */
  stats(a){
    const tx=[...a.tx].sort((x,y)=>x.ts-y.ts); new Analytics(tx);
    const s=accountSummary(tx,this.ctx.prices,a.cfg); s.profile=new AccountProfile(tx); return s;
  }

  render(){
    const m=this.ctx.manager, list=m.list();
    const giro=s=>s.profile.type==='giro'; // Girokonto: kein Portfolio, nur Saldo
    const cards=list.map(a=>{
      const s=this.stats(a), has=a.tx.length>0;
      return `<div class="card acc" data-id="${Fmt.esc(a.id)}">
        <h3 class="m0 accname">${Fmt.esc(a.name)}</h3>
        <div class="muted small"><span class="badge">${Fmt.esc(s.profile.label)}</span> ${Fmt.num(a.tx.length,0)} Transaktionen</div>
        <div class="value">${has?Fmt.eur(giro(s)?s.cash:s.total):'–'}</div>
        <div class="muted small">${has?(giro(s)?'Saldo der importierten Buchungen':`Portfolio ${Fmt.eur(s.value)}${s.cashReliable?` · Cash ${Fmt.eur(s.cash)}`:''}`):'noch keine Daten'}</div>
        <div class="row mt"><button class="primary" data-act="open">Öffnen</button><button data-act="rename">Umbenennen</button><button class="danger" data-act="delete">Löschen</button></div>
      </div>`;}).join('');
    this.root.innerHTML=`
      <header><h1 class="brand">Depot-Auswertung</h1><button id="btnTheme" title="Hell/Dunkel wechseln">Design</button><button id="btnLock">Sperren</button></header>
      <main>
        <div class="row between mb"><h2 class="m0">Konten</h2>
          <form id="newAcc" class="row"><input type="text" name="name" maxlength="60" placeholder="Name des neuen Kontos" required><button class="primary" type="submit">Konto anlegen</button></form></div>
        <div class="grid accs">${cards||'<div class="card muted">Noch kein Konto. Lege oben dein erstes Konto an (z. B. „Trade Republic“).</div>'}</div>
        ${list.length>1?`<div class="card mb"><div class="row between"><div><b>Alle Konten zusammen</b><div class="muted small">Gemeinsame Auswertung (nur Ansicht)</div></div><button class="primary" data-act="all">Gesamtansicht öffnen</button></div></div>`:''}
        <div class="card"><h3>Sicherheit &amp; Backup</h3>
          <div class="row"><button id="btnPw">Passwort ändern</button><button id="btnBackup">Verschlüsseltes Backup laden</button><button id="btnRestore">Backup einspielen</button></div>
          <form id="pwForm" class="row mt" hidden autocomplete="off"><input type="password" name="p1" placeholder="Neues Passwort (mind. 10 Zeichen)" autocomplete="new-password" required><input type="password" name="p2" placeholder="Wiederholen" autocomplete="new-password" required><button class="primary" type="submit">Speichern</button></form>
          <form id="restoreForm" class="row mt" hidden autocomplete="off"><input type="file" name="f" accept=".json,application/json" required><input type="password" name="p" placeholder="Passwort des Backups" autocomplete="off" required><button class="primary" type="submit">Einspielen</button></form>
          <p class="note m0">Das Backup enthält nur verschlüsselte Daten und ist ohne Passwort wertlos. Die automatische Sperre greift nach 15 Minuten Inaktivität; ein Neuladen (F5) verlangt das Passwort nicht erneut.</p>
        </div>
      </main>`;
    this.bind();
  }

  bind(){
    const q=s=>this.root.querySelector(s), m=this.ctx.manager;
    q('#btnTheme').onclick=()=>this.ctx.toggleTheme();
    q('#btnLock').onclick=()=>this.ctx.lock();
    q('#newAcc').onsubmit=async e=>{ e.preventDefault(); await m.create(new FormData(e.target).get('name')); this.render(); };
    this.root.onclick=async e=>{
      const b=e.target.closest('[data-act]'); if(!b) return;
      const id=b.closest('[data-id]')?.dataset.id, act=b.dataset.act;
      if(act==='open') this.ctx.open(id);
      else if(act==='all') this.ctx.openAll();
      else if(act==='rename'){ const n=prompt('Neuer Name',m.get(id).name); if(n){ await m.rename(id,n); this.render(); } }
      else if(act==='delete'){
        if(confirm(`Konto „${m.get(id).name}“ mit allen Daten unwiderruflich löschen?`)){ await m.remove(id); this.render(); }
      }
    };
    q('#btnPw').onclick=()=>{ q('#pwForm').hidden=!q('#pwForm').hidden; };
    q('#btnRestore').onclick=()=>{ q('#restoreForm').hidden=!q('#restoreForm').hidden; };
    q('#pwForm').onsubmit=async e=>{
      e.preventDefault(); const f=new FormData(e.target), p=f.get('p1');
      if(p.length<10) return toast('Das Passwort braucht mindestens 10 Zeichen');
      if(p!==f.get('p2')) return toast('Die Passwörter stimmen nicht überein');
      toast('Daten werden neu verschlüsselt …'); await m.changePassword(p); e.target.reset(); e.target.hidden=true; toast('Passwort geändert');
    };
    q('#btnBackup').onclick=async()=>{ download('tradetrend-backup-verschluesselt.json',await m.exportBackup(),'application/json'); toast('Verschlüsseltes Backup erstellt'); };
    q('#restoreForm').onsubmit=async e=>{
      e.preventDefault(); const f=new FormData(e.target), file=f.get('f');
      try{
        if(file.size>LIMITS.backup) throw new Error('Datei zu groß');
        const n=await m.importBackup(await file.text(),f.get('p'));
        toast(`${n} Konto/Konten eingespielt`); this.render();
      }catch(err){ toast('Backup nicht eingespielt: '+err.message); }
    };
  }
}
