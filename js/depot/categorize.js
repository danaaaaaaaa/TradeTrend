/**
 * Zuordnung von Kontobuchungen zu Zahlungsempfängern/-absendern und Kategorien.
 * 1. payeeOf(): vereinheitlichter Name ("REWE Richrath SM G" und "REWE Hilden" -> "REWE")
 * 2. categoryOf(): Kategorie – eigene Zuordnung des Nutzers (cfg.catMap) hat Vorrang vor den Regeln unten
 */
export class Categorizer {
  static OTHER='Sonstiges';
  static INTERNAL='Umbuchung/Sparen';
  /** [Muster, Anzeigename, Kategorie] – erster Treffer gewinnt */
  static BRANDS=[
    [/ALDI/i,'Aldi','Lebensmittel'],[/REWE/i,'REWE','Lebensmittel'],[/LIDL/i,'Lidl','Lebensmittel'],[/EDEKA/i,'Edeka','Lebensmittel'],
    [/KAUFLAND/i,'Kaufland','Lebensmittel'],[/PENNY/i,'Penny','Lebensmittel'],[/NETTO/i,'Netto','Lebensmittel'],[/TGTG|TOO GOOD/i,'Too Good To Go','Lebensmittel'],
    [/\bDM\b|DROGERIE/i,'dm','Drogerie'],[/ROSSMANN/i,'Rossmann','Drogerie'],[/APOTHEKE/i,'Apotheke','Gesundheit'],
    [/BAUHAUS|OBI\b|HORNBACH|TOOM|JYSK|IKEA|HELLWEG|KODI/i,null,'Haus & Garten'],
    [/THALIA|BUCHHANDLUNG/i,'Thalia','Freizeit'],[/SPOTIFY/i,'Spotify','Abos & Medien'],[/NETFLIX/i,'Netflix','Abos & Medien'],[/DISNEY|PRIME VIDEO|DAZN|YOUTUBE|APPLE\.COM|GOOGLE/i,null,'Abos & Medien'],
    [/NETCOLOGNE|TELEKOM|VODAFONE|\bO2\b|1&1/i,null,'Internet & Telefon'],
    [/OCTOPUS/i,'Octopus Energy','Energie'],[/STADTWERKE|STROM|ENERGY|ENERGIE|\bEWE\b|\bRWE\b|VATTENFALL|EON\b/i,null,'Energie'],
    [/\bJET\b|ARAL|SHELL|ESSO|TOTAL|TANKSTELLE|TANKEN/i,null,'Tanken'],
    [/AMAZON/i,'Amazon','Online-Shopping'],[/PAYPAL/i,'PayPal','Online-Shopping'],[/EBAY|ZALANDO|OTTO/i,null,'Online-Shopping'],
    [/WASCH|REINIGUNG/i,null,'Haushalt'],[/MIETE|VERMIETER|WOHNUNG/i,null,'Wohnen'],
    [/VERSICHERUNG|ALLIANZ|HUK|AXA/i,null,'Versicherung'],[/GEHALT|LOHN|ARBEITGEBER/i,null,'Einkommen'],
    [/RESTAURANT|CAFE|BAECKER|BÄCKER|MCDONALD|PIZZA|IMBISS/i,null,'Gastronomie'],
    [/DB VERTRIEB|BAHN|TICKET|BVG|KVB/i,null,'Mobilität']
  ];
  /** Eigene Konten / Sparfächer (Gegenkonto gehört zum Nutzer) */
  static INTERNAL_RE=/C24 SMARTKONTO|HAUPTKONTO|EINKOMMENSVERTEILER|SPARFACH|TAGESGELD|EIGENES KONTO|UMBUCHUNG/i;
  static CATEGORIES=['Lebensmittel','Drogerie','Gesundheit','Haus & Garten','Wohnen','Energie','Internet & Telefon','Abos & Medien','Online-Shopping','Tanken','Mobilität','Gastronomie','Freizeit','Haushalt','Versicherung','Einkommen','Umbuchung/Sparen','Sonstiges'];

  /** Name des Zahlungsempfängers/-absenders (vereinheitlicht) */
  static payeeOf(t){
    const raw=(t.counterparty||t.name||'').replace(/\s+/g,' ').trim();
    if(!raw) return 'Unbekannt';
    // Empfänger auf dem Auszug nicht lesbar/geschwärzt: nur die Buchungsart ist bekannt
    if(/^(online-)?kartenzahlun|überweisung|lastschrift|sparen$/i.test(raw)) return `Unbekannt (${raw})`;
    if(Categorizer.INTERNAL_RE.test(raw)) return raw.replace(/\s*\d{1,2}\.\d{1,2}\.\d{2,4}.*$/,'').trim();
    for(const [re,name] of Categorizer.BRANDS) if(name&&re.test(raw)) return name;
    // allgemein: Ziffern, Filialzusätze und Füllwörter entfernen, die ersten zwei Wörter nehmen
    const w=raw.replace(/\b(sagt danke|sm g|gmbh|ag|e\.?k\.?|\bDE\d+)\b/gi,'').replace(/[\d*#]+/g,' ').split(/\s+/).filter(x=>x.length>1).slice(0,2).join(' ');
    return (w||raw).slice(0,40);
  }

  /** Kategorie: Nutzerzuordnung > Markenregeln (Name, dann Verwendungszweck) > Umbuchung > Sonstiges */
  static categoryOf(t,catMap={}){
    const payee=Categorizer.payeeOf(t);
    if(catMap[payee]) return catMap[payee];
    const name=t.counterparty||t.name||'', purpose=t.description||'';
    if(/^Sparen/i.test(purpose)) return Categorizer.INTERNAL;         // Sparfach-Buchung, Name des Fachs ist frei wählbar
    const internal=Categorizer.INTERNAL_RE.test(name);
    if(!internal) for(const [re,,cat] of Categorizer.BRANDS) if(re.test(name)) return cat;
    for(const [re,,cat] of Categorizer.BRANDS) if(re.test(purpose)) return cat; // z. B. Überweisung "Tanken Jet Tankstelle"
    if(internal) return Categorizer.INTERNAL;
    return Categorizer.OTHER;
  }
}
