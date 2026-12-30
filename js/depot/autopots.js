import { Categorizer } from './categorize.js';

/**
 * Automatische Töpfe für feste Zahlungen.
 * 1) Schlagwort-Regeln: Erkennt anhand von Empfänger und Verwendungszweck (z. B. "Miete") den passenden Topf.
 * 2) Kredite: Steht im Verwendungszweck "Zinsen: xxx Tilgung: yyy", entstehen je Kredit drei Töpfe
 *    (Gesamtzahlung, Zins, Tilgung); die Anteile werden je Monat aus dem Verwendungszweck gelesen.
 * Manuelle Zuordnungen (cfg.recPots) haben immer Vorrang; "__none" schaltet die Automatik für eine Zahlung ab.
 */
export class AutoPots {
  static NONE='__none';
  /** Reihenfolge ist wichtig: die erste passende Regel gewinnt. dir: nur für diese Richtung */
  static RULES=[
    ['Miete',/\b(kalt|warm|wohnungs|garagen|stellplatz)?miete\b|mietzahlung|\bmiete\b/,'out'],
    ['Nebenkosten & Hausgeld',/nebenkosten|hausgeld|betriebskosten|hausverwaltung|grundsteuer|müllabfuhr|abfall|abwasser|schornstein/,'out'],
    ['Strom, Gas & Wasser',/stadtwerke|strom|\bgas\b|vattenfall|\be\.?on\b|enbw|\brwe\b|eprimo|naturstrom|lichtblick|tibber|octopus|fernwärme|wasserversorg|energie/,'out'],
    ['Internet & Telefon',/telekom|vodafone|\bo2\b|telefonica|1&1|1und1|congstar|pyur|unitymedia|mobilfunk|internet|simyo|freenet|mobilcom|fritz/,'out'],
    ['Versicherungen',/versicherung|allianz|\baxa\b|\bhuk\b|devk|\bergo\b|generali|debeka|signal iduna|\bhdi\b|\br\+v\b|zurich|gothaer|vhv|cosmos|haftpflicht|hausrat|rechtsschutz|krankenkasse|\baok\b|barmer|\bdak\b|\bikk\b|techniker/,'out'],
    ['Abos & Streaming',/netflix|spotify|disney|prime video|amazon prime|dazn|\bsky\b|youtube|apple\.com|apple music|icloud|deezer|audible|google one|microsoft 365|adobe|dropbox|openai|chatgpt|paramount|crunchyroll|playstation|xbox|nintendo/,'out'],
    ['Fitness & Sport',/fitness|mcfit|john reed|clever fit|urban sports|sportverein|\bgym\b/,'out'],
    ['Rundfunkbeitrag',/rundfunk|beitragsservice|\bard\b.*zdf/,'out'],
    ['Sparen & Vorsorge',/sparplan|bausparen|bausparvertrag|bausparkasse|vorsorge|riester|rürup|altersvorsorge|vermögenswirksam/,'out'],
    ['Kinder & Betreuung',/\bkita\b|kindergarten|\bhort\b|schulgeld|musikschule|nachhilfe/,'out'],
    ['Gehalt & Rente',/gehalt|lohn\b|bezüge|vergütung|\brente\b|pension|deutsche rentenversicherung/,'in'],
  ];
  static NUM='(-?\\d{1,3}(?:\\.\\d{3})*,\\d{1,2}|-?\\d+,\\d{1,2}|-?\\d+\\.\\d{1,2})';
  static ZINS=new RegExp('zins(?:en|anteil)?\\s*[:=]?\\s*(?:eur\\s*)?'+AutoPots.NUM,'i');
  static TILG=new RegExp('tilg(?:ung|ungsanteil)?\\s*[:=]?\\s*(?:eur\\s*)?'+AutoPots.NUM,'i');

  static num(s){ return Math.abs(parseFloat(String(s).replace(/\./g,(m,o,str)=>str.includes(',')?'':m).replace(',','.'))); }
  static text(t){ return `${t.description||''} ${t.name||''}`; }
  /** Zins- und Tilgungsanteil einer Buchung (null, wenn nicht im Verwendungszweck) */
  static split(t){
    const s=AutoPots.text(t), z=AutoPots.ZINS.exec(s), g=AutoPots.TILG.exec(s);
    return z&&g?{zins:AutoPots.num(z[1]),tilg:AutoPots.num(g[1])}:null;
  }

  /** Liefert {names: Map(potKey->Topfname), loans: Map(potKey->Kredit-Info)} für alle Serien */
  static assign(series,keyFn){
    const names=new Map(), loans=new Map();
    for(const r of series){
      const txs=r.txs||[], key=keyFn(r);
      // Kredit: Zins und Tilgung stehen in der Mehrzahl der Buchungen im Verwendungszweck
      if(r.dir==='out'&&txs.length){
        const parts=txs.map(t=>AutoPots.split(t)).filter(Boolean);
        if(parts.length>=Math.ceil(txs.length/2)&&parts.length>=1){
          const m={}; // je Monat Gesamt/Zins/Tilgung
          for(const t of txs){ const p=AutoPots.split(t), e=m[t.month]||(m[t.month]={total:0,zins:0,tilg:0});
            e.total+=Math.abs(t.amount); if(p){ e.zins+=p.zins; e.tilg+=p.tilg; } }
          loans.set(key,{r,months:m}); continue;
        }
      }
      const text=(r.payee+' '+txs.slice(-6).map(AutoPots.text).join(' ')).toLowerCase();
      // Kredit ohne Aufteilung im Text: nur Gesamtzahlung wäre redundant – daher normale Regeln
      const rule=AutoPots.RULES.find(([,re,dir])=>dir===r.dir&&re.test(text));
      if(rule) names.set(key,rule[0]);
    }
    return {names,loans};
  }

  /** Töpfe der Kredite als Pseudo-Zahlungen (passen zur Struktur der Serien) */
  static loanItems(auto){
    const out=[], many=auto.loans.size>1;
    for(const [key,{r,months}] of auto.loans){
      const pre=many?`Kredit ${r.payee}`:'Kredit', ks=Object.keys(months).sort(), last=months[ks[ks.length-1]];
      for(const [id,label] of [['total','Gesamtzahlung'],['zins','Zins'],['tilg','Tilgung']]){
        const perMonth={}; for(const k of ks) perMonth[k]=months[k][id];
        out.push({pot:`${pre}: ${label}`,key,item:{payee:r.payee,dir:'out',perMonth,first:r.first,last:r.last,status:r.status,monthly:r.status==='aktiv'?last[id]:0}});
      }
    }
    return out;
  }
}
