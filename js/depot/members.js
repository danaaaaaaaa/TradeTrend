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
    // Bauen, Wohnen, Haus
    ['Baumärkte, Baustoffe, Farbe, Boden','obi, bauhaus, hornbach, toom, hagebau, globus baumarkt, hellweg, bauzentrum, baustoff, baumarkt, raab karcher, sonepar, stark deutschland, bauking, holzhandel, zement, beton, mörtel, moertel, estrich, putz, gips, trockenbau, rigips, ziegel, kalksandstein, dämm, daemm, styropor, farbe, lack, lasur, tapete, grundierung, fliesen, fliese, parkett, laminat, vinyl, teppich, bodenbelag, silikon, schrauben, dübel, duebel, werkzeug, fenster, dachziegel, schüttgut, kies, splitt, container, entsorgung'],
    ['Möbel & Einrichtung','ikea, höffner, hoeffner, roller, xxxlutz, poco, möbel, moebel, küche, matratze, sofa, schrank, lampe, leuchte, mömax, segmüller, otto, wayfair, westwing, home24, maisons du monde, butlers, vorhang, gardine, teppich, lattenrost, regal, kommode, dekoration, dekor'],
    ['Handwerker & Montage','handwerk, maler, elektro, sanitär, sanitaer, installat, schreiner, tischler, trockenbau, dachdecker, fensterbau, montage, heizung, klempner, zimmerer, gerüst, geruest, fliesenleger, bodenleger, schlosser, glaser, schornstein, architekt, statik, bauleitung, gutachter, werkvertrag, rechnung nr'],
    ['Elektro & Geräte','mediamarkt, media markt, saturn, expert, conrad, cyberport, notebooksbilliger, alternate, mindfactory, apple, samsung, elektro, waschmaschine, kühlschrank, spülmaschine, backofen, trockner, staubsauger, dyson, bosch, miele, siemens, fernseher, laptop, handy, smartphone, kopfhörer, kopfhoerer, ladekabel'],
    ['Garten & Außen','gartencenter, dehner, pflanzen, rasen, zaun, terrasse, pflaster, gartenbau, bellaflora, pflanzen kölle, koelle, gärtner, gaertner, blumen, dünger, saatgut, gartenmöbel, grill, pool, mähroboter, kärcher, karcher, gardena'],
    // Abos & Digitales
    ['Streaming (Video)','netflix, disney, prime video, amazon prime, dazn, rtl+, rtl plus, paramount, apple tv, youtube premium, joyn, crunchyroll, magenta tv, waipu, zattoo, hbo'],
    ['Musik & Audio','spotify, apple music, deezer, tidal, amazon music, youtube music, audible, storytel, podimo, soundcloud'],
    ['Software, Cloud & Apps','microsoft, office 365, microsoft 365, adobe, google one, google storage, icloud, apple.com/bill, dropbox, onedrive, openai, chatgpt, anthropic, claude, github, notion, canva, nordvpn, expressvpn, proton, 1password, bitwarden, lastpass, playstation, xbox, nintendo, steam, app store, google play'],
    ['Zeitungen & Medien','faz, süddeutsche, sueddeutsche, handelsblatt, taz, new york times, economist, readly, kindle'],
    // Alltag & Versorgung
    ['Lebensmittel & Drogerie','rewe, edeka, aldi, lidl, penny, netto, kaufland, norma, alnatura, biocompany, tegut, dm, rossmann, müller, mueller, bäcker, baecker, metzger, flaschenpost, picnic, gorillas, getir, hellofresh, marley spoon'],
    ['Restaurants & Lieferdienste','restaurant, lieferando, wolt, uber eats, ubereats, deliveroo, mcdonald, burger king, kfc, subway, starbucks, café, cafe, bistro, pizzeria, imbiss, gastro, vapiano, dean david, kaffee'],
    ['Strom, Gas, Wasser, Internet','stadtwerke, vattenfall, e.on, enbw, rwe, eprimo, naturstrom, lichtblick, tibber, octopus, strom, wasser, abwasser, fernwärme, telekom, vodafone, o2, 1&1, 1und1, congstar, telefonica, pyur, unitymedia, fritz, rundfunk, beitragsservice, mobilfunk, simyo, aldi talk, freenet, mobilcom'],
    ['Versicherungen','versicherung, allianz, axa, huk, devk, ergo, generali, debeka, signal iduna, hdi, r+v, ruv, zurich, gothaer, vhv, cosmos, check24 versicherung, haftpflicht, hausrat, rechtsschutz, krankenversicherung, aok, barmer, dak, ikk, krankenkasse, berufsunfähigkeit, risikoleben, kfz-versicherung, wohngebäude'],
    ['Mobilität & Auto','tankstelle, aral, shell, esso, agip, avia, bahn, db fernverkehr, db vertrieb, flixbus, flixtrain, uber, bolt, free now, freenow, sixt, europcar, car2go, share now, bvg, mvv, hvv, rmv, kvb, deutschlandticket, adac, tüv, tuev, dekra, werkstatt, atu, reifen, parken, parkhaus, maut, kfz-steuer'],
    ['Reisen & Urlaub','booking, airbnb, expedia, hotel, hostel, ferienwohnung, lufthansa, ryanair, easyjet, eurowings, condor, tui, check24 reisen, opodo, trivago, urlaub, flug, airline, mietwagen, camping, hrs, ab-in-den-urlaub'],
    ['Gesundheit & Apotheke','apotheke, doccheck, shop apotheke, mycare, arzt, zahnarzt, praxis, physiotherapie, optiker, fielmann, apollo, krankenhaus, klinik, labor, orthopäd, heilpraktiker, augenarzt, kontaktlinsen'],
    ['Sport & Freizeit','fitnessstudio, fitness, mcfit, john reed, clever fit, urban sports, gym, sportverein, verein, decathlon, intersport, kino, cinemaxx, cineplex, theater, konzert, eventim, ticketmaster, museum, zoo, freizeitpark, schwimmbad, therme, golf'],
    ['Shopping & Kleidung','amazon, zalando, h&m, zara, c&a, primark, about you, ebay, kleinanzeigen, vinted, shein, temu, aliexpress, asos, otto, tchibo, decathlon, nike, adidas, schuhe, bekleidung, mode, douglas, lush'],
    ['Kinder & Familie','kita, kindergarten, schule, hort, schulgeld, spielzeug, smyths, toys r us, babymarkt, baby walz, kinderarzt, kindergeld, unterhalt, windeln, klassenfahrt, musikschule, nachhilfe'],
    ['Haustiere','fressnapf, zooplus, tierarzt, tierklinik, futterhaus, napfcheck, tierversicherung, hundesteuer, tierpension, tierheim, zoohandlung'],
    // Finanzen & Behörden
    ['Steuern & Behörden','finanzamt, steuer, steuerberater, elster, gemeinde, stadtkasse, kreiskasse, grundsteuer, gebühr, gebuehr, bußgeld, bussgeld, zoll, ordnungsamt, kfz-zulassung, standesamt, gericht'],
    ['Bank, Kredit & Sparen','darlehen, kredit, tilgung, zinsen, kontoführung, kontofuehrung, kontogebühr, dauerauftrag, sparplan, bausparkasse, bausparvertrag, lbs, schwäbisch hall, wüstenrot, kreditkarte, visa, mastercard, paypal, klarna, trade republic, scalable, dkb, comdirect, sparkasse, volksbank, bargeld, geldautomat, atm'],
    ['Miete & Wohnen','miete, kaltmiete, warmmiete, nebenkosten, hausgeld, hausverwaltung, wohnungsbau, vonovia, wohnungsgenossenschaft, kaution, eigentümergemeinschaft, instandhaltungsrücklage, schornsteinfeger, müllabfuhr, abfall, grundbesitzabgaben'],
    ['Einkommen & Erstattungen','gehalt, lohn, bezüge, bezuege, vergütung, verguetung, rente, pension, kindergeld, elterngeld, bafög, bafoeg, erstattung, rückzahlung, rueckzahlung, steuererstattung, dividende, zinsgutschrift, ausschüttung, ausschuettung, prämie, praemie, bonus, erstattung krankenkasse'],
    ['Spenden & Mitgliedschaften','spende, spenden, unicef, rotes kreuz, wwf, greenpeace, ärzte ohne grenzen, caritas, diakonie, mitgliedsbeitrag, mitgliedschaft, kirchensteuer, nabu, betterplace, patreon, verein'],
  ];

  /** Häufige Begriffe im Verwendungszweck der ausgewählten Buchungen (Vorschläge für "ähnliche Buchungen") */
  static commonTerms(sel,tokensFn,all){
    const count=new Map();
    for(const t of sel) for(const w of tokensFn(t)) count.set(w,(count.get(w)||0)+1);
    // nur Begriffe, die auch in weiteren Buchungen vorkommen, sind als Regel interessant
    return [...count].map(([w,n])=>[w,n,all.filter(t=>CategoryMembers.text(t).includes(w)).length]).filter(x=>x[2]>0).sort((a,b)=>b[1]-a[1]||b[2]-a[2]).slice(0,8).map(x=>x[0]);
  }
}
