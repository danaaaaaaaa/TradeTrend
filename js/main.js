import { $, Fmt } from './util.js';
import { VaultDb } from './db.js';
import { AccountManager } from './accounts.js';
import { Crypto } from './crypto.js';
import { LockScreen, IdleLock } from './lock.js';
import { LegacyMigration } from './legacy.js';
import { StartPage } from './start.js';
import { accountSummary } from './depot/summary.js';
import { Analytics } from './depot/analytics.js';
import { PriceService } from './depot/prices.js';
import { AccountView } from './depot/view.js';
import { PdfImporter } from './pdf/importer.js';

/** Einstieg: Sperrbildschirm -> Startseite (Konten) -> Konto-Ansicht */
class App {
  static IDLE_MINUTES=15; // Sperre nach so vielen Minuten ohne Eingabe; gilt auch über Neuladen (F5) hinweg
  constructor(){
    this.root=$('app'); this.db=new VaultDb(); this.manager=new AccountManager(this.db);
    this.prices=new PriceService(); this.importer=new PdfImporter(); this.view=null;
    this.idle=new IdleLock(App.IDLE_MINUTES,()=>this.lock(),()=>this.touchSession());
  }

  async init(){
    // Clickjacking-Schutz (zusätzlich zu frame-ancestors im Service Worker)
    if(window.top!==window.self){ document.body.textContent='Diese App darf nicht in einem Frame laufen.'; return; }
    this.applyTheme(localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'));
    if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
    await this.db.open();
    this.prices.load(); // läuft parallel; Ansichten lesen die Daten beim Rendern
    await this.unlock();
  }

  applyTheme(t){ document.documentElement.dataset.theme=t; localStorage.setItem('theme',t); }
  toggleTheme(after){ this.applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'); if(after) after(); }

  /** Sperrbildschirm anzeigen und nach Erfolg die Startseite öffnen */
  async unlock(){
    this.closeView(); this.root.innerHTML='';
    const meta=await this.db.getMeta();
    let r=await this.restoreSession(meta); // F5: Sitzung fortsetzen, solange sie nicht abgelaufen ist
    if(!r){
      r=await new LockScreen(this.root,this.db).show(meta);
      if(r.reset) return this.unlock();
      await this.startSession(r.key);
    }
    await this.manager.load(r.key,r.meta);
    const migrated=await LegacyMigration.run(this.manager).catch(e=>{ console.warn('Migration',e); return null; });
    this.idle.start();
    this.showStart();
    if(migrated){ const {toast}=await import('./util.js'); toast('Bisherige Daten wurden verschlüsselt in das Konto „Mein Depot“ übernommen.'); }
  }

  /** Sitzung merken: der (nicht auslesbare) Schlüssel liegt im Browser-Speicher, das Tab-Flag bindet sie an dieses Tab */
  async startSession(key){
    try{ sessionStorage.setItem('tt-tab','1'); await this.db.setSession({key,lastActive:Date.now()}); }catch(e){ console.warn('Sitzung',e); }
  }
  touchSession(){ if(this.manager.key) this.db.setSession({key:this.manager.key,lastActive:Date.now()}).catch(()=>{}); }

  /** Liefert {key,meta}, wenn in diesem Tab noch eine gültige, nicht abgelaufene Sitzung besteht */
  async restoreSession(meta){
    try{
      if(!meta||!sessionStorage.getItem('tt-tab')) return null;
      const s=await this.db.getSession();
      if(s&&s.key&&Date.now()-s.lastActive<App.IDLE_MINUTES*60000&&await Crypto.matches(s.key,meta)) return {key:s.key,meta};
    }catch(e){ console.warn('Sitzung',e); }
    await this.db.clearSession().catch(()=>{}); sessionStorage.removeItem('tt-tab');
    return null;
  }

  lock(){ sessionStorage.removeItem('tt-tab'); this.db.clearSession().catch(()=>{}); this.idle.stop(); this.closeView(); this.manager.lock(); this.unlock(); }

  closeView(){ if(this.view){ this.view.destroy(); this.view=null; } }

  showStart(){
    this.closeView();
    new StartPage(this.root,{manager:this.manager,prices:this.prices,open:id=>this.openAccount(this.manager.get(id)),
      openAll:()=>this.openAll(),lock:()=>this.lock(),toggleTheme:()=>{ this.toggleTheme(); this.showStart(); }}).render();
  }

  context(readonly){
    return {prices:this.prices,readonly,importer:this.importer,save:a=>this.manager.save(a),onBack:()=>this.showStart(),onLock:()=>this.lock(),
      toggleTheme:cb=>this.toggleTheme(cb),setBusy:b=>{ this.idle.busy=b; }};
  }
  openAccount(a){ this.closeView(); this.root.innerHTML=''; this.view=new AccountView(this.root,a,this.context(false)); }

  /** Gesamtansicht: alle Konten zusammengeführt (Kopien mit eindeutigen Schlüsseln, nur Ansicht) */
  openAll(){
    const list=this.manager.list(), px={}, tx=[];
    let cashAdj=0, cash=0, reliable=false;
    for(const a of list){
      const sorted=[...a.tx].sort((x,y)=>x.ts-y.ts); new Analytics(sorted);
      const s=accountSummary(sorted,this.prices,a.cfg); if(s.cashReliable){ cash+=s.cash; reliable=true; } cashAdj+=a.cfg.cashAdj||0; Object.assign(px,a.cfg.taxCfg.px||{}); a.tx.forEach(t=>tx.push({...t,key:a.id+'|'+t.key})); }
    const all={id:'all',name:'Alle Konten',tx,log:[],cfg:{cashAdj,cashOverride:{cash,reliable},taxCfg:{allowance:0,used:0,church:0,tf:{},px}}};
    this.closeView(); this.root.innerHTML=''; this.view=new AccountView(this.root,all,this.context(true));
  }
}

new App().init();
