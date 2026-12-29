/**
 * Ordnet Wertpapiere einem Index zu, damit ETFs verschiedener Anbieter auf denselben Index zusammengefasst werden
 * (z. B. "Core MSCI World USD (Acc)" und "Xtrackers MSCI World UCITS ETF 1C" -> "MSCI World").
 * Die Erkennung läuft über den Namen; eigene Zuordnungen (cfg.indexMap) haben Vorrang.
 */
export class IndexMapper {
  /** Bekannte Indizes: [Muster, Anzeigename]; die erste passende Zeile gewinnt (spezifischere zuerst) */
  static KNOWN = [
    [/msci\s*world.*(2x|leverag|gehebelt)/i,'MSCI World (gehebelt)'],
    [/msci\s*world\s*(small\s*cap|momentum|quality|value|min(imum)?\s*vol\w*|esg|sri|screened)/i,null], // Variante: eigener Index, Name aus dem Treffer
    [/msci\s*world/i,'MSCI World'],
    [/msci\s*(acwi|all\s*country)/i,'MSCI ACWI'],
    [/msci\s*(emerging\s*markets|em)\s*imi/i,'MSCI Emerging Markets IMI'],
    [/msci\s*(emerging\s*markets|em)\b/i,'MSCI Emerging Markets'],
    [/msci\s*europe/i,'MSCI Europe'],
    [/msci\s*japan/i,'MSCI Japan'],
    [/stoxx\s*europe\s*600/i,'STOXX Europe 600'],
    [/euro\s*stoxx\s*50/i,'Euro STOXX 50'],
    [/s&p\s*500|sp\s*500/i,'S&P 500'],
    [/nasdaq[\s-]*100/i,'Nasdaq 100'],
    [/ftse\s*all[\s-]*world/i,'FTSE All-World'],
    [/\bdax\b/i,'DAX'],
  ];
  static NOISE = /\b(core|xtrackers|amundi|ishares|vanguard|lyxor|spdr|invesco|ucits|etf|acc|dist|1c|1d|2c|2d|usd|eur|swap|physical|index|fund)\b|[()]/gi;

  /** Index (bzw. Gruppe) einer Position: eigene Zuordnung > Erkennung am Namen > Einzelaktie/Sonstiges */
  static indexOf(key,name,assetClass,map={}){
    if(map[key]) return map[key];
    const n=name||key;
    for(const [re,label] of IndexMapper.KNOWN){
      const m=re.exec(n); if(!m) continue;
      return label||('MSCI World '+m[1].replace(/\b\w/g,c=>c.toUpperCase()).replace(/\s+/g,' '));
    }
    if(/FUND|ETF/i.test(assetClass||'')){ const c=n.replace(IndexMapper.NOISE,' ').replace(/\s+/g,' ').trim(); return c||n; }
    return /STOCK|EQUIT/i.test(assetClass||'')||!assetClass?'Einzelaktien':IndexMapper.classLabel(assetClass);
  }

  /** Lesbare Bezeichnung einer Anlageklasse */
  static classLabel(ac){
    const m={FUND:'Fonds/ETFs',ETF:'Fonds/ETFs',STOCK:'Aktien',EQUITY:'Aktien',CRYPTO:'Krypto',BOND:'Anleihen',DERIVATIVE:'Derivate',CASH:'Cash'};
    return m[(ac||'').toUpperCase()]||ac||'Sonstige';
  }
}
