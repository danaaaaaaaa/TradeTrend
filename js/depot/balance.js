/**
 * Kontostandprüfung über alle importierten Kontoauszüge:
 * 1. je Auszug: Anfangssaldo + Buchungen = Endsaldo?
 * 2. zwischen aufeinanderfolgenden Auszügen: Endsaldo des einen = Anfangssaldo des nächsten?
 * Bei Abweichungen wird der Zeitraum genannt, in dem Buchungen oder ganze Auszüge fehlen müssen.
 */
export class BalanceCheck {
  static EPS=0.009;
  static day(iso,n){ const d=new Date(iso+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }

  /** log: Import-Protokoll des Kontos. Liefert {statements:[...], issues:[{level,text,from,to}]} */
  static analyze(log,fmt={date:s=>s,eur:v=>v.toFixed(2)}){
    const docs=log.filter(l=>l.kind==='pdf'&&l.check&&l.check.from&&l.check.to).map(l=>({name:l.name,...l.check}));
    const issues=[], byIban=new Map();
    for(const d of docs){ (byIban.get(d.iban)||byIban.set(d.iban,[]).get(d.iban)).push(d); }
    for(const [iban,list] of byIban){
      list.sort((a,b)=>a.from.localeCompare(b.from)||a.to.localeCompare(b.to));
      const konto=iban==='konto'?'Konto ohne erkennbare IBAN':'Konto '+iban;
      for(const d of list){
        d.ok=Math.abs(d.diff)<=BalanceCheck.EPS;
        if(!d.ok) issues.push({level:'error',from:d.from,to:d.to,
          text:`${d.name}: Der berechnete Kontostand weicht um ${fmt.eur(Math.abs(d.diff))} vom ausgewiesenen ab. Im Zeitraum ${fmt.date(d.from)} bis ${fmt.date(d.to)} fehlen vermutlich einzelne Buchungen (netto ${fmt.eur(-d.diff)}). Bitte im Original nachsehen und ergänzen.`});
      }
      for(let i=1;i<list.length;i++){
        const a=list[i-1], b=list[i];
        if(b.from<=a.to) continue;                                   // überlappende Auszüge (z. B. vorläufig und endgültig)
        const diff=Math.round((b.open-a.close)*100)/100;
        if(Math.abs(diff)>BalanceCheck.EPS) issues.push({level:'error',from:a.to,to:b.from,
          text:`${konto}: Der Schlusssaldo (${fmt.eur(a.close)}, Stand ${fmt.date(a.to)}) passt nicht zum Anfangssaldo des nächsten Auszugs (${fmt.eur(b.open)}, ab ${fmt.date(b.from)}); Differenz ${fmt.eur(diff)}. Zwischen dem ${fmt.date(a.to)} und dem ${fmt.date(b.from)} fehlen Buchungen oder ein ganzer Auszug.`});
        else if(BalanceCheck.day(a.to,1)<b.from) issues.push({level:'info',from:BalanceCheck.day(a.to,1),to:BalanceCheck.day(b.from,-1),
          text:`${konto}: Für ${fmt.date(BalanceCheck.day(a.to,1))} bis ${fmt.date(BalanceCheck.day(b.from,-1))} liegt kein Auszug vor. Die Salden passen zusammen, es gab dort also vermutlich keine Buchungen.`});
      }
    }
    return {statements:docs,issues};
  }
}
