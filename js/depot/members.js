/**
 * Mehrfachzuordnung zu Kategorien (zusätzlich zur automatischen/Empfänger-Kategorie):
 * cfg.catMembers[Kategorie] = {tx:[Buchungsschlüssel], payees:[Empfänger/Absender], terms:[Begriff im Text]}.
 * Eine Buchung gehört zu einer Kategorie, wenn sie dort einzeln, über ihren Empfänger/Absender oder über einen Begriff
 * (Verwendungszweck/Name) zugeordnet ist – und kann so mehreren Kategorien gleichzeitig angehören (z. B. "Renovierung" und "Haushalt").
 * Die Diagramme "Ausgaben nach Kategorie" zählen weiter nur die Hauptkategorie, damit nichts doppelt in der Summe steht.
 */
export class CategoryMembers {
  /** Durchsuchbarer Text einer Buchung (klein geschrieben) */
  static text(t){ return `${t.description||''} ${t.name||''} ${t.counterparty||''}`.toLowerCase(); }

  /** Schneller Zugriff je Kategorie: Mengen statt Listen */
  static index(cfg){
    const idx=new Map();
    for(const [c,m] of Object.entries(cfg.catMembers||{})) idx.set(c,{tx:new Set(m.tx||[]),payees:new Set(m.payees||[]),terms:(m.terms||[]).map(x=>x.toLowerCase())});
    return idx;
  }
  /** Ist t (mit Empfänger/Absender payee) manuell Mitglied der Kategorie? Liefert die Art der Zuordnung oder null */
  static how(idx,cat,t,payee){
    const m=idx.get(cat); if(!m) return null;
    if(m.tx.has(t.key)) return 'Einzelbuchung';
    if(m.payees.has(payee)) return 'Empfänger/Absender';
    if(m.terms.length){ const x=CategoryMembers.text(t); if(m.terms.some(w=>x.includes(w))) return 'Begriff'; }
    return null;
  }
  /** Alle Kategorien, denen t zusätzlich zugeordnet ist */
  static extraCats(idx,t,payee){ return [...idx.keys()].filter(c=>CategoryMembers.how(idx,c,t,payee)); }

  /** Eintrag einer Kategorie (wird angelegt) */
  static entry(cfg,cat){ const all=(cfg.catMembers||={}); return all[cat]||={tx:[],payees:[],terms:[]}; }
  static add(list,v){ if(!list.includes(v)) list.push(v); }

  /**
   * Suchausdruck: Begriffe mit Komma/Semikolon (ODER); mehrere Wörter in einem Begriff müssen alle vorkommen (UND);
   * "-begriff" schließt aus. Liefert eine Prüffunktion für den Text einer Buchung.
   */
  static matcher(q){
    const parts=String(q||'').toLowerCase().split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
    const inc=parts.filter(p=>!p.startsWith('-')).map(p=>p.split(/\s+/)), exc=parts.filter(p=>p.startsWith('-')).map(p=>p.slice(1).trim()).filter(Boolean);
    return t=>{
      const x=CategoryMembers.text(t);
      if(exc.some(w=>x.includes(w))) return false;
      return !inc.length||inc.some(ws=>ws.every(w=>x.includes(w)));
    };
  }

  /** Suchvorschläge für typische Projekte (z. B. Renovierung, Einrichtung) */
  static SUGGESTIONS=[
    ['Baumärkte & Baustoffe','obi, bauhaus, hornbach, toom, hagebau, globus baumarkt, bauzentrum, baustoff, baumarkt, raab karcher, sonepar'],
    ['Farbe, Boden, Fliesen','farbe, lack, tapete, fliesen, parkett, laminat, vinyl, estrich, putz, dämm, daemm'],
    ['Möbel & Einrichtung','ikea, höffner, hoeffner, roller, xxxlutz, poco, möbel, moebel, küche, matratze, sofa, schrank, lampe, leuchte, mömax, segmüller'],
    ['Handwerker & Montage','handwerk, maler, elektro, sanitär, sanitaer, installat, schreiner, tischler, trockenbau, dachdecker, fensterbau, montage'],
    ['Elektro & Geräte','mediamarkt, media markt, saturn, expert, conrad, elektro, waschmaschine, kühlschrank, spülmaschine, backofen'],
    ['Garten & Außen','gartencenter, dehner, pflanzen, rasen, zaun, terrasse, pflaster'],
  ];

  /** Häufige Begriffe im Verwendungszweck der ausgewählten Buchungen (Vorschläge für "ähnliche Buchungen") */
  static commonTerms(sel,tokensFn,all){
    const count=new Map();
    for(const t of sel) for(const w of tokensFn(t)) count.set(w,(count.get(w)||0)+1);
    // nur Begriffe, die auch in weiteren Buchungen vorkommen, sind als Regel interessant
    return [...count].map(([w,n])=>[w,n,all.filter(t=>CategoryMembers.text(t).includes(w)).length]).filter(x=>x[2]>0).sort((a,b)=>b[1]-a[1]||b[2]-a[2]).slice(0,8).map(x=>x[0]);
  }
}
