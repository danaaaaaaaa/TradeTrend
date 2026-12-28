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
  /** Regeln auf den Verwendungszweck (nur wenn Name und Marken nichts ergeben) */
  static INTEREST_RE=/habenzins|sollzins|dispozins|überziehungszins|ueberziehungszins|zinsertrag|zinsgutschrift|guthabenzins|\bzinsen?\b|kontoabschluss.*zins/i;
  static PURPOSE_RULES=[
    [/umbuchung|übertrag|uebertrag|eigenes konto|tagesgeld|sparplan|dauerauftrag an/i,'Umbuchung/Sparen'],
    [/miete|kaltmiete|warmmiete|nebenkosten/i,'Wohnen'],[/gehalt|lohn|bezüge|bezuege|vergütung/i,'Einkommen'],
    [/versicherung|police|beitrag/i,'Versicherung'],[/steuer|finanzamt|solidarität/i,'Steuern'],
    [/kredit|darlehen|tilgung|ratenzahlung/i,'Kredit & Darlehen'],[/kita|schule|studiengeb|semesterbeitrag|kindergarten/i,'Bildung & Kinder'],
    [/strom|gas|wasser|abschlag/i,'Energie'],[/rundfunk|rundfunkbeitrag/i,'Abos & Medien']
  ];
  /** Eigene Konten / Sparfächer (Gegenkonto gehört zum Nutzer) */
  static INTERNAL_RE=/C24 SMARTKONTO|HAUPTKONTO|EINKOMMENSVERTEILER|SPARFACH|TAGESGELD|EIGENES KONTO|UMBUCHUNG/i;
  static CATEGORIES=['Lebensmittel','Drogerie','Gesundheit','Haus & Garten','Wohnen','Energie','Internet & Telefon','Abos & Medien','Online-Shopping','Tanken','Mobilität','Gastronomie','Freizeit','Haushalt','Versicherung','Steuern','Kredit & Darlehen','Bildung & Kinder','Einkommen','Zinsen','Umbuchung/Sparen','Sonstiges'];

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

  /**
   * Kategorie in dieser Reihenfolge: Nutzerzuordnung je Empfänger > Nutzerzuordnung je Verwendungszweck-Begriff >
   * Regeln (Marken, eigene Konten, Verwendungszweck) > automatisch gelernte Begriffe > Sonstiges.
   * extra = {purposeMap:{begriff:kategorie}, learned:Map(begriff->kategorie)}
   */
  static categoryOf(t,catMap={},extra={}){
    if(catMap[Categorizer.payeeOf(t)]) return catMap[Categorizer.payeeOf(t)];
    const toks=Categorizer.tokens(t);
    const pm=extra.purposeMap||{};
    for(const w of toks) if(pm[w]) return pm[w];
    const base=Categorizer.baseCategory(t);
    if(base!==Categorizer.OTHER) return base;
    const lm=extra.learned;
    if(lm) for(const w of toks){ const c=lm.get(w); if(c&&c!==Categorizer.OTHER) return c; }
    return Categorizer.OTHER;
  }

  /** Regelbasierte Kategorie ohne Nutzereingaben */
  static baseCategory(t){
    const name=t.counterparty||t.name||'', purpose=t.description||'';
    if(/^Sparen/i.test(purpose)) return Categorizer.INTERNAL;         // Sparfach-Buchung, Name des Fachs ist frei wählbar
    if(Categorizer.INTEREST_RE.test(name+' '+purpose)) return 'Zinsen';
    const internal=Categorizer.INTERNAL_RE.test(name);
    if(!internal) for(const [re,,cat] of Categorizer.BRANDS) if(re.test(name)) return cat;
    for(const [re,,cat] of Categorizer.BRANDS) if(re.test(purpose)) return cat; // z. B. Überweisung "Tanken Jet Tankstelle"
    if(internal) return Categorizer.INTERNAL;
    for(const [re,cat] of Categorizer.PURPOSE_RULES) if(re.test(purpose)) return cat;
    return Categorizer.OTHER;
  }

  static STOP=new Set('und der die das den dem des ein eine einer eines ihre ihrer ihren ihr von vom für fuer mit zum zur bei nach auf aus über ueber dank danke vielen betrag datum nummer kunde kundennummer referenz mandat gläubiger glaeubiger iban bic ref sepa zahlung buchung gmbh kartenzahlung lastschrift überweisung ueberweisung echtzeitüberweisung rechnung'.split(' '));
  /** Begriffe aus dem Verwendungszweck (ohne Buchungsart, ohne Bestandteile des Empfängernamens) */
  static tokens(t){
    const d=t.description||'', purpose=d.includes(' · ')?d.split(' · ').slice(1).join(' '):d;
    const name=(t.counterparty||t.name||'').toLowerCase();
    const out=new Set();
    for(const w of (purpose.toLowerCase().match(/[a-zäöüß]{4,}/g)||[])) if(!Categorizer.STOP.has(w)&&!name.includes(w)) out.add(w);
    return [...out];
  }
}

/**
 * Automatische Auswertung der Verwendungszwecke: Begriffe, die in mehreren Buchungen vorkommen (z. B. "Umbuchung"),
 * werden gezählt; haben die bereits eingeordneten Buchungen mit dem Begriff überwiegend eine Kategorie,
 * wird diese auch auf die übrigen Buchungen mit dem Begriff angewendet.
 */
export class PurposeAnalyzer {
  static MIN_COUNT=3;
  static learn(bankTx,catMap={},purposeMap={}){
    const stat=new Map();
    for(const t of bankTx){
      const base=Categorizer.categoryOf(t,catMap,{});                 // Einordnung ohne Lernen
      for(const w of Categorizer.tokens(t)){
        const e=stat.get(w)||stat.set(w,{term:w,count:0,sum:0,cats:new Map()}).get(w);
        e.count++; e.sum+=t.amount; e.cats.set(base,(e.cats.get(base)||0)+1);
      }
    }
    const terms=[], map=new Map();
    for(const e of stat.values()){
      if(e.count<PurposeAnalyzer.MIN_COUNT||(bankTx.length>=20&&e.count>bankTx.length*0.6)) continue;
      const known=[...e.cats].filter(([c])=>c!==Categorizer.OTHER), kn=known.reduce((s,[,n])=>s+n,0);
      const top=known.sort((a,b)=>b[1]-a[1])[0];
      const auto=top&&top[1]>=2&&top[1]/kn>=0.7?top[0]:Categorizer.OTHER;
      if(auto!==Categorizer.OTHER) map.set(e.term,auto);
      terms.push({term:e.term,count:e.count,sum:e.sum,auto,category:purposeMap[e.term]||auto,user:!!purposeMap[e.term]});
    }
    terms.sort((a,b)=>b.count-a.count);
    return {terms:terms.slice(0,40),map};
  }
}
