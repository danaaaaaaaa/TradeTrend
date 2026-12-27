/** Kursdaten aus data/prices.json und data/history.json */
export class PriceService {
  constructor(){ this.data={updated:null,prices:{},errors:{}}; this.hist={updated:null,series:{}}; }
  async load(){
    // z. B. lokal geöffnet: Dateien nicht verfügbar -> es bleibt bei leeren Daten
    this.data=await this._fetch('data/prices.json')||this.data;
    this.hist=await this._fetch('data/history.json')||this.hist;
  }
  async _fetch(url){
    try{ const r=await fetch(url+'?t='+Date.now(),{cache:'no-store'}); return r.ok?await r.json():null; }
    catch(e){ return null; }
  }
  get(key){ return (this.data.prices||{})[key]||null; }
  /** Wochenverlauf einer Position: {d:[Tage seit 1970], c:[Kurse in EUR]} */
  series(key){ return (this.hist.series||{})[key]||null; }
}
