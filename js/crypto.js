/**
 * Kryptografie: Passwort -> AES-GCM-Schlüssel (PBKDF2-SHA256), Ver-/Entschlüsseln von JSON-Objekten.
 * Der Schlüssel ist "non-extractable": er kann nicht aus dem Browser ausgelesen werden.
 * Es wird nie ein Passwort oder Schlüssel gespeichert – nur Salt, Iterationszahl und ein verschlüsselter Prüfwert.
 */
export class Crypto {
  static ITERATIONS = 600000;     // OWASP-Empfehlung für PBKDF2-SHA256
  static VERIFIER_TEXT = 'tradetrend-ok';

  static randomBytes(n){ return crypto.getRandomValues(new Uint8Array(n)); }

  /** Leitet aus Passwort und Salt einen AES-256-GCM-Schlüssel ab */
  static async deriveKey(password,salt,iterations=Crypto.ITERATIONS){
    const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations},base,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }

  /** Verschlüsselt ein JSON-Objekt. aad bindet den Datensatz an seine ID (kein Vertauschen von Datensätzen) */
  static async encrypt(key,obj,aad){
    const iv=Crypto.randomBytes(12); // pro Datensatz und Speichervorgang neu
    const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(aad)},key,
      new TextEncoder().encode(JSON.stringify(obj)));
    return {iv,ct:new Uint8Array(ct)};
  }

  /** Entschlüsselt; wirft bei falschem Schlüssel oder veränderten Daten */
  static async decrypt(key,rec,aad){
    const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:rec.iv,additionalData:new TextEncoder().encode(aad)},key,rec.ct);
    return JSON.parse(new TextDecoder().decode(pt));
  }

  /** Neuer Tresor: Salt, Iterationen und Prüfwert (ein verschlüsselter Testtext) */
  static async createVault(password){
    const salt=Crypto.randomBytes(16), iterations=Crypto.ITERATIONS;
    const key=await Crypto.deriveKey(password,salt,iterations);
    const verifier=await Crypto.encrypt(key,Crypto.VERIFIER_TEXT,'verifier');
    return {key,meta:{salt,iterations,verifier,fails:0,lockedUntil:0}};
  }

  /** Prüft ein Passwort gegen die Metadaten; liefert den Schlüssel oder null */
  static async unlock(password,meta){
    const key=await Crypto.deriveKey(password,meta.salt,meta.iterations);
    try{ return (await Crypto.decrypt(key,meta.verifier,'verifier'))===Crypto.VERIFIER_TEXT?key:null; }
    catch(e){ return null; }
  }

  /** Prüft, ob ein (wiederhergestellter) Schlüssel zum Tresor passt */
  static async matches(key,meta){
    try{ return (await Crypto.decrypt(key,meta.verifier,'verifier'))===Crypto.VERIFIER_TEXT; }catch(e){ return false; }
  }

  /** Bytes <-> Base64 (für Backup-Dateien) */
  static b64(u8){ let s=''; for(let i=0;i<u8.length;i+=0x8000) s+=String.fromCharCode(...u8.subarray(i,i+0x8000)); return btoa(s); }
  static unb64(s){ return Uint8Array.from(atob(s),c=>c.charCodeAt(0)); }
}
