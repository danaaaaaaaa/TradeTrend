/**
 * IndexedDB-Speicher des Tresors. Es liegen ausschließlich verschlüsselte Datensätze ({id, iv, ct}) vor,
 * dazu die Tresor-Metadaten (Salt, Iterationen, Prüfwert, Fehlversuche).
 */
export class VaultDb {
  static NAME='tradetrend-vault';
  constructor(){ this.db=null; }

  open(){
    return new Promise((res,rej)=>{
      const r=indexedDB.open(VaultDb.NAME,1);
      r.onupgradeneeded=()=>{ r.result.createObjectStore('meta'); r.result.createObjectStore('accounts',{keyPath:'id'}); };
      r.onsuccess=()=>{ this.db=r.result; res(); };
      r.onerror=()=>rej(r.error);
    });
  }

  /** Führt fn(stores) in einer Transaktion aus und wartet auf deren Abschluss */
  _tx(names,mode,fn){
    return new Promise((res,rej)=>{
      const t=this.db.transaction(names,mode); let out;
      const stores=Object.fromEntries(names.map(n=>[n,t.objectStore(n)]));
      out=fn(stores);
      t.oncomplete=()=>res(out&&'result' in out?out.result:out);
      t.onerror=()=>rej(t.error); t.onabort=()=>rej(t.error);
    });
  }

  getMeta(){ return this._tx(['meta'],'readonly',s=>s.meta.get('vault')); }
  setMeta(meta){ return this._tx(['meta'],'readwrite',s=>{ s.meta.put(meta,'vault'); }); }
  /** Sitzung (nicht auslesbarer Schlüssel + letzte Aktivität): übersteht F5, wird bei Sperre/Zeitablauf gelöscht */
  getSession(){ return this._tx(['meta'],'readonly',s=>s.meta.get('session')); }
  setSession(sess){ return this._tx(['meta'],'readwrite',s=>{ s.meta.put(sess,'session'); }); }
  clearSession(){ return this._tx(['meta'],'readwrite',s=>{ s.meta.delete('session'); }); }
  getAccountRecords(){ return this._tx(['accounts'],'readonly',s=>s.accounts.getAll()); }
  putAccountRecord(rec){ return this._tx(['accounts'],'readwrite',s=>{ s.accounts.put(rec); }); }
  deleteAccountRecord(id){ return this._tx(['accounts'],'readwrite',s=>{ s.accounts.delete(id); }); }

  /** Meta und alle Konten atomar ersetzen (Passwortwechsel, Backup-Import) */
  replaceAll(meta,records){
    return this._tx(['meta','accounts'],'readwrite',s=>{
      s.meta.put(meta,'vault'); s.meta.delete('session'); s.accounts.clear(); records.forEach(r=>s.accounts.put(r));
    });
  }
  /** Alles löschen (Tresor zurücksetzen) */
  wipe(){ return this._tx(['meta','accounts'],'readwrite',s=>{ s.meta.clear(); s.accounts.clear(); }); }
}
