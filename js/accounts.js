import { Crypto } from './crypto.js';
import { uid } from './util.js';

/**
 * Konten im entschlüsselten Zustand (nur im Arbeitsspeicher). Jedes Konto wird einzeln verschlüsselt gespeichert.
 * account = {id,name,createdAt,tx:[Transaktion],log:[Import-Protokoll],cfg:{taxCfg,cashAdj}}
 */
export class AccountManager {
  constructor(db){ this.db=db; this.key=null; this.meta=null; this.accounts=new Map(); this._queue=Promise.resolve(); }

  static emptyConfig(){ return {taxCfg:{allowance:1000,used:0,church:0,tf:{},px:{}},cashAdj:0,catMap:{}}; }

  get unlocked(){ return !!this.key; }

  /** Nach dem Entsperren: alle Konten laden und entschlüsseln */
  async load(key,meta){
    this.key=key; this.meta=meta; this.accounts.clear();
    for(const rec of await this.db.getAccountRecords()){
      try{ this.accounts.set(rec.id,await Crypto.decrypt(key,rec,rec.id)); }
      catch(e){ console.warn('Konto nicht lesbar',rec.id); }
    }
  }

  /** Sperren: Schlüssel und Klartext aus dem Speicher entfernen */
  lock(){ this.key=null; this.meta=null; this.accounts.clear(); }

  list(){ return [...this.accounts.values()].sort((a,b)=>a.createdAt-b.createdAt); }
  get(id){ return this.accounts.get(id); }

  async create(name){
    const a={id:uid(),name:(name||'Konto').trim().slice(0,60)||'Konto',createdAt:Date.now(),tx:[],log:[],cfg:AccountManager.emptyConfig()};
    this.accounts.set(a.id,a); await this.save(a); return a;
  }
  async rename(id,name){ const a=this.get(id); a.name=name.trim().slice(0,60)||a.name; await this.save(a); }
  async remove(id){ this.accounts.delete(id); await this.db.deleteAccountRecord(id); }

  /** Verschlüsselt und speichert ein Konto; Schreibvorgänge laufen nacheinander (keine Überschneidung) */
  save(account){
    this._queue=this._queue.then(async()=>{
      if(!this.key) return; // inzwischen gesperrt
      const rec=await Crypto.encrypt(this.key,account,account.id);
      await this.db.putAccountRecord({id:account.id,...rec});
    });
    return this._queue;
  }

  /** Tresor neu verschlüsseln (neues Passwort -> neuer Salt und Schlüssel); atomar */
  async changePassword(newPassword){
    await this._queue;
    const {key,meta}=await Crypto.createVault(newPassword);
    const records=[];
    for(const a of this.accounts.values()) records.push({id:a.id,...await Crypto.encrypt(key,a,a.id)});
    await this.db.replaceAll(meta,records);
    this.key=key; this.meta=meta;
  }

  /** Verschlüsseltes Backup: enthält nur Chiffretext, Salt und Prüfwert – das Passwort bleibt notwendig */
  async exportBackup(){
    await this._queue;
    const recs=await this.db.getAccountRecords(), m=this.meta;
    return JSON.stringify({format:'tradetrend-backup',version:1,
      meta:{salt:Crypto.b64(m.salt),iterations:m.iterations,verifier:{iv:Crypto.b64(m.verifier.iv),ct:Crypto.b64(m.verifier.ct)}},
      accounts:recs.map(r=>({id:r.id,iv:Crypto.b64(r.iv),ct:Crypto.b64(r.ct)}))});
  }

  /** Backup einlesen (mit dem Passwort des Backups); Konten werden als neue Konten hinzugefügt */
  async importBackup(text,password){
    let b; try{ b=JSON.parse(text); }catch(e){ throw new Error('Keine gültige Backup-Datei'); }
    const ok=b&&b.format==='tradetrend-backup'&&b.version===1&&b.meta&&typeof b.meta.salt==='string'&&
      Number.isInteger(b.meta.iterations)&&b.meta.iterations>=100000&&b.meta.iterations<=5000000&&
      b.meta.verifier&&Array.isArray(b.accounts)&&b.accounts.every(a=>a&&typeof a.id==='string'&&typeof a.iv==='string'&&typeof a.ct==='string');
    if(!ok) throw new Error('Backup-Datei hat ein unbekanntes Format');
    const meta={salt:Crypto.unb64(b.meta.salt),iterations:b.meta.iterations,
      verifier:{iv:Crypto.unb64(b.meta.verifier.iv),ct:Crypto.unb64(b.meta.verifier.ct)}};
    const key=await Crypto.unlock(password,meta);
    if(!key) throw new Error('Falsches Passwort für dieses Backup');
    let n=0;
    for(const r of b.accounts){
      const a=await Crypto.decrypt(key,{iv:Crypto.unb64(r.iv),ct:Crypto.unb64(r.ct)},r.id);
      if(!a||!Array.isArray(a.tx)||!Array.isArray(a.log)||typeof a.name!=='string') throw new Error('Konto im Backup ist beschädigt');
      a.id=this.accounts.has(a.id)?uid():a.id; a.cfg=Object.assign(AccountManager.emptyConfig(),a.cfg||{});
      this.accounts.set(a.id,a); await this.save(a); n++;
    }
    return n;
  }
}
