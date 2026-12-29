/**
 * Kontoprofil: erkennt anhand der Buchungen, ob ein Depot, ein Girokonto oder beides vorliegt,
 * und welche Auswertungsreiter dafür sinnvoll sind (leere Reiter werden gar nicht angezeigt).
 * Voraussetzung: t.kind ist gesetzt (new Analytics(tx)).
 */
export class AccountProfile {
  constructor(tx){
    const has=f=>tx.some(f);
    this.depot=has(t=>t.kind==='buy'||t.kind==='sell'||t.kind==='dividend');
    this.bank=has(t=>t.kind==='bankIn'||t.kind==='bankOut');
    // Verrechnungskonto eines Brokers (Ein-/Auszahlungen, Karte, Zinsen) ohne Kontoauszüge
    this.cash=has(t=>['deposit','withdrawal','card','interest'].includes(t.kind));
    this.income=has(t=>t.kind==='dividend'||t.kind==='interest');
    this.costs=has(t=>t.kind==='card'||t.fee||t.tax);
    this.empty=tx.length===0;
  }

  /** Art des Kontos */
  get type(){
    if(this.empty) return 'leer';
    if(this.depot&&this.bank) return 'gemischt';
    if(this.bank&&!this.depot) return 'giro';
    return 'depot';
  }
  get label(){ return {leer:'Leer',gemischt:'Depot und Girokonto',giro:'Girokonto',depot:'Depot'}[this.type]; }

  /** Sichtbarkeit der Reiter; recurring = Anzahl erkannter wiederkehrender Zahlungen */
  tabs(recurring){
    return {
      overview:this.depot||(this.cash&&!this.bank),
      depot:this.depot, income:this.income, tax:this.depot,
      bank:this.bank, cats:this.bank, recurring:recurring>0,
      spend:this.costs&&!(this.bank&&!this.depot),
      tx:!this.empty, data:true
    };
  }
}
