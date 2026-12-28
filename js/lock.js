import { Crypto } from './crypto.js';
import { $, toast } from './util.js';

/**
 * Passwort-Bildschirm: Ersteinrichtung (Passwort festlegen) oder Entsperren.
 * Falsche Eingaben werden gebremst (steigende Wartezeit, auch nach Neuladen der Seite).
 */
export class LockScreen {
  static MIN_LENGTH = 10;
  constructor(root,db){ this.root=root; this.db=db; }

  /** Zeigt Einrichtung oder Login; liefert {key, meta} sobald erfolgreich */
  async show(meta){
    return new Promise(resolve=>{
      this.root.innerHTML=meta?LockScreen.LOGIN:LockScreen.SETUP;
      const q=s=>this.root.querySelector(s), msg=q('.msg'), form=q('form');
      const busy=on=>{ form.querySelector('button.primary').disabled=on; };
      const pw=q('[name=pw]'); pw.focus();

      if(!meta){
        form.onsubmit=async e=>{
          e.preventDefault(); msg.textContent='';
          const p=pw.value, p2=q('[name=pw2]').value;
          if(p.length<LockScreen.MIN_LENGTH) return msg.textContent=`Das Passwort braucht mindestens ${LockScreen.MIN_LENGTH} Zeichen.`;
          if(p!==p2) return msg.textContent='Die beiden Passwörter stimmen nicht überein.';
          busy(true); msg.textContent='Schlüssel wird berechnet …';
          const v=await Crypto.createVault(p); await this.db.setMeta(v.meta); resolve(v);
        };
        return;
      }
      const tick=()=>{
        const wait=Math.ceil((meta.lockedUntil-Date.now())/1000);
        if(wait>0){ msg.textContent=`Zu viele Fehlversuche. Bitte ${wait} s warten.`; busy(true); setTimeout(tick,500); }
        else if(msg.textContent.startsWith('Zu viele')){ msg.textContent=''; busy(false); }
      };
      tick();
      form.onsubmit=async e=>{
        e.preventDefault(); if(Date.now()<meta.lockedUntil) return;
        busy(true); msg.textContent='Wird geprüft …';
        const key=await Crypto.unlock(pw.value,meta); pw.value='';
        if(key){ meta.fails=0; meta.lockedUntil=0; await this.db.setMeta(meta); resolve({key,meta}); return; }
        meta.fails=(meta.fails||0)+1;
        meta.lockedUntil=meta.fails>=3?Date.now()+Math.min(60,2**(meta.fails-2))*1000:0; // 3. Fehler: 2 s, dann 4, 8 … max. 60 s
        await this.db.setMeta(meta);
        msg.textContent='Falsches Passwort.'; busy(false); tick(); pw.focus();
      };
      q('.reset').onclick=async()=>{
        if(!confirm('ACHTUNG: Das löscht ALLE gespeicherten Konten unwiderruflich. Ohne Passwort sind die Daten nicht wiederherstellbar. Fortfahren?')) return;
        await this.db.wipe(); toast('Tresor zurückgesetzt'); resolve({reset:true});
      };
    });
  }

  static LOGIN=`<div class="lock card"><div class="brand lockbrand">Depot-Auswertung</div><h2>Entsperren</h2>
    <p class="muted">Bitte Passwort eingeben, um deine Konten zu entsperren.</p>
    <form autocomplete="off"><label>Passwort<br><input type="password" name="pw" autocomplete="current-password" required></label>
    <p class="msg neg"></p><button class="primary" type="submit">Entsperren</button></form>
    <p class="small muted">Passwort vergessen? Es gibt keine Wiederherstellung. <button class="link reset" type="button">Alle Daten löschen und neu starten</button></p></div>`;
  static SETUP=`<div class="lock card"><div class="brand lockbrand">Depot-Auswertung</div><h2>Passwort festlegen</h2>
    <p class="muted">Alle Konten werden mit diesem Passwort verschlüsselt (AES-256) im Browser gespeichert. Das Passwort wird nirgends gespeichert und kann <b>nicht wiederhergestellt</b> werden – bitte sicher aufbewahren.</p>
    <form autocomplete="off"><label>Neues Passwort (mind. ${10} Zeichen)<br><input type="password" name="pw" autocomplete="new-password" required></label><br>
    <label>Wiederholen<br><input type="password" name="pw2" autocomplete="new-password" required></label>
    <p class="msg neg"></p><button class="primary" type="submit">Passwort festlegen</button></form></div>`;
}

/** Automatische Sperre nach Inaktivität (nicht während eines laufenden Imports) */
export class IdleLock {
  constructor(minutes,onIdle,onActivity){ this.ms=minutes*60000; this.onIdle=onIdle; this.onActivity=onActivity; this.lastPing=0; this.busy=false; this.timer=null; this.active=false;
    ['pointerdown','keydown','scroll'].forEach(ev=>addEventListener(ev,()=>this.reset(),{passive:true})); }
  start(){ this.active=true; this.reset(); }
  stop(){ this.active=false; clearTimeout(this.timer); }
  reset(){ if(!this.active) return; clearTimeout(this.timer);
    const now=Date.now(); if(this.onActivity&&now-this.lastPing>15000){ this.lastPing=now; this.onActivity(); } /* höchstens alle 15 s melden */
    this.timer=setTimeout(()=>{ if(this.busy) this.reset(); else this.onIdle(); },this.ms); }
}
