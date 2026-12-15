// Holt aktuelle Kurse und Wochen-Kursverläufe für alle ISINs aus data/isins.txt.
// Schreibt data/prices.json (aktueller Kurs) und data/history.json (Verlauf, Wochenschlusskurse in EUR).
// Läuft per GitHub Action (Node 20+, eingebautes fetch). Quelle: Yahoo Finance (inoffizielle API).
import { readFile, writeFile } from 'node:fs/promises';

const ISIN_FILE = 'data/isins.txt';
const PRICES_FILE = 'data/prices.json';
const HISTORY_FILE = 'data/history.json';
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; TradeTrend price fetcher)' };
// Börsen-Suffixe, die in EUR notieren – diese Listings werden bevorzugt
const EUR_SUFFIX = ['.DE', '.F', '.MU', '.SG', '.BE', '.DU', '.HM', '.HA', '.PA', '.AS', '.MI', '.VI', '.MC', '.BR', '.HE', '.LS', '.IR'];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Liest die ISIN-Liste (eine pro Zeile, # = Kommentar) */
async function readIsins() {
  const txt = await readFile(ISIN_FILE, 'utf8').catch(() => '');
  return [...new Set(txt.split(/\r?\n/).map(l => l.split('#')[0].trim().toUpperCase()).filter(Boolean))];
}

/** Rohdaten eines Charts: {meta, ts[], close[]} */
async function chart(symbol, range, interval) {
  const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`);
  const r = j?.chart?.result?.[0];
  if (!r?.meta) throw new Error('keine Daten');
  return { meta: r.meta, ts: r.timestamp || [], close: r.indicators?.quote?.[0]?.close || [] };
}

/** Letzter Kurs eines Tickers: {price, currency, time, name} */
async function quote(symbol) {
  const { meta: m } = await chart(symbol, '5d', '1d');
  if (typeof m.regularMarketPrice !== 'number') throw new Error('kein Kurs');
  let { regularMarketPrice: price, currency } = m;
  if (currency === 'GBp') { price /= 100; currency = 'GBP'; } // Pence -> Pfund
  return { price, currency, time: m.regularMarketTime, name: m.shortName || m.longName || symbol };
}

/** Umrechnung in EUR, falls das Listing nicht in EUR notiert */
async function toEur(q) {
  if (q.currency === 'EUR') return q;
  const fx = await quote(`${q.currency}EUR=X`);
  return { ...q, price: q.price * fx.price, currency: 'EUR', converted: true };
}

/** Wochenverlauf in EUR: {d:[Tage seit 1970], c:[Schlusskurse]} */
async function history(symbol) {
  const h = await chart(symbol, '10y', '1wk');
  const pence = h.meta.currency === 'GBp';
  const ccy = pence ? 'GBP' : h.meta.currency;
  const factor = pence ? 0.01 : 1;
  let fx = null; // Wechselkursreihe, falls nicht EUR
  if (ccy !== 'EUR') {
    const f = await chart(`${ccy}EUR=X`, '10y', '1wk');
    fx = f.ts.map((t, i) => [t, f.close[i]]).filter(p => p[1] != null);
    if (!fx.length) throw new Error('kein Wechselkurs');
  }
  const d = [], c = [];
  let j = 0;
  h.ts.forEach((t, i) => {
    if (h.close[i] == null) return;
    let rate = 1;
    if (fx) { while (j + 1 < fx.length && fx[j + 1][0] <= t) j++; rate = fx[j][1]; } // letzter Kurs vor dem Datum
    d.push(Math.floor(t / 86400));
    c.push(+(h.close[i] * factor * rate).toFixed(4));
  });
  if (!d.length) throw new Error('kein Verlauf');
  return { d, c };
}

/** Sucht zur ISIN passende Ticker und liefert aktuellen Kurs in EUR plus Verlauf */
async function dataForIsin(isin) {
  const s = await getJson(`https://query2.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=10&newsCount=0`);
  const cands = (s.quotes || []).filter(x => x.symbol && ['EQUITY', 'ETF', 'MUTUALFUND'].includes(x.quoteType));
  if (!cands.length) throw new Error('kein Ticker gefunden');
  const rank = x => { const i = EUR_SUFFIX.findIndex(e => x.symbol.endsWith(e)); return i < 0 ? 99 : i; };
  cands.sort((a, b) => rank(a) - rank(b));
  let lastErr;
  for (const c of cands.slice(0, 5)) {
    try {
      const q = await toEur(await quote(c.symbol));
      const price = { price: +q.price.toFixed(4), currency: 'EUR', symbol: c.symbol, name: q.name, asOf: new Date((q.time || Date.now() / 1000) * 1000).toISOString(), converted: !!q.converted };
      let hist = null, histError = null;
      try { hist = { symbol: c.symbol, ...(await history(c.symbol)) }; } catch (e) { histError = e.message; }
      return { price, hist, histError };
    } catch (e) { lastErr = e; await sleep(300); }
  }
  throw lastErr || new Error('kein Kurs');
}

async function main() {
  const isins = await readIsins();
  const oldP = JSON.parse(await readFile(PRICES_FILE, 'utf8').catch(() => '{}'));
  const oldH = JSON.parse(await readFile(HISTORY_FILE, 'utf8').catch(() => '{}'));
  const prices = {}, errors = {}, series = {};
  for (const isin of isins) {
    try {
      const r = await dataForIsin(isin);
      prices[isin] = r.price;
      if (r.hist) series[isin] = r.hist;
      if (r.histError) errors[isin] = 'Verlauf: ' + r.histError;
    } catch (e) { errors[isin] = e.message; }
    // bei Fehlern letzte bekannte Daten behalten
    if (!prices[isin] && oldP.prices?.[isin]) prices[isin] = oldP.prices[isin];
    if (!series[isin] && oldH.series?.[isin]) series[isin] = oldH.series[isin];
    await sleep(400);
  }
  const now = new Date().toISOString();
  await writeFile(PRICES_FILE, JSON.stringify({ updated: now, prices, errors }, null, 2) + '\n');
  await writeFile(HISTORY_FILE, JSON.stringify({ updated: now, series }) + '\n');
  console.log(`${Object.keys(prices).length}/${isins.length} Kurse, ${Object.keys(series).length} Verläufe, ${Object.keys(errors).length} Fehler`);
  if (isins.length && !Object.keys(prices).length) process.exitCode = 1;
}

main();
