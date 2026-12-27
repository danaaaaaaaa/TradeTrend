/**
 * Übernahme der bisherigen, UNVERSCHLÜSSELTEN Daten (IndexedDB "depot-auswertung" + localStorage) in ein neues Konto.
 * Danach werden die Altdaten gelöscht, damit keine Klartext-Kopie im Browser bleibt.
 */
export class LegacyMigration {
  static DB='depot-auswertung';

  static async exists(){
    if(!indexedDB.databases) return false; // ältere Browser: keine Migration
    return (await indexedDB.databases()).some(d=>d.name===LegacyMigration.DB);
  }

  static _readAll(){
    return new Promise((res,rej)=>{
      const r=indexedDB.open(LegacyMigration.DB);
      r.onerror=()=>rej(r.error);
      r.onsuccess=()=>{
        const db=r.result;
        if(!db.objectStoreNames.contains('tx')){ db.close(); return res([]); }
        const q=db.transaction('tx','readonly').objectStore('tx').getAll();
        q.onsuccess=()=>{ db.close(); res(q.result); }; q.onerror=()=>{ db.close(); rej(q.error); };
      };
    });
  }

  /** Liest Altdaten, legt per create() ein Konto an und löscht die Altdaten. Liefert das Konto oder null */
  static async run(manager){
    if(!await LegacyMigration.exists()) return null;
    const tx=(await LegacyMigration._readAll()).filter(t=>t&&typeof t.key==='string'&&Number.isFinite(t.ts));
    const json=k=>{ try{ return JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ return null; } };
    let acc=null;
    if(tx.length){
      acc=await manager.create('Mein Depot');
      const tc=json('taxCfg'); if(tc&&typeof tc==='object') Object.assign(acc.cfg.taxCfg,tc);
      acc.cfg.cashAdj=parseFloat(localStorage.getItem('cashAdj'))||0;
      const logId=crypto.randomUUID();
      tx.forEach(t=>{ t.src=logId; });
      acc.tx=tx;
      acc.log=[{id:logId,when:new Date().toLocaleString('de-DE'),name:'Übernommene Altdaten',kind:'csv',type:'Migration',added:tx.length,skipped:0,warnings:[]}];
      await manager.save(acc);
    }
    // erst nach erfolgreichem Speichern löschen
    await new Promise(r=>{ const d=indexedDB.deleteDatabase(LegacyMigration.DB); d.onsuccess=d.onerror=d.onblocked=()=>r(); });
    ['taxCfg','cashAdj','importLog'].forEach(k=>localStorage.removeItem(k));
    return acc;
  }
}
