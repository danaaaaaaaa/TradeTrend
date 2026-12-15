// Holt aktuelle Kurse für alle ISINs aus data/isins.txt und schreibt data/prices.json.
// Läuft per GitHub Action (Node 20+, eingebautes fetch). Quelle: Yahoo Finance (inoffizielle API).
import { readFile, writeFile } from 'node:fs/promises';

const ISIN_FILE = 'data/isins.txt';
const OUT_FILE = 'data/prices.json';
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

/** Letzter Kurs eines Tickers: {price, currency, time, name} */
async function quote(symbol) {
  const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`);
  const m = j?.chart?.result?.[0]?.meta;
  if (!m || typeof m.regularMarketPrice !== 'number') throw new Error('kein Kurs');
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

/** Sucht zur ISIN passende Ticker und liefert den besten Kurs in EUR */
async function priceForIsin(isin) {
  const s = await getJson(`https://query2.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=10&newsCount=0`);
  const cands = (s.quotes || []).filter(x => x.symbol && ['EQUITY', 'ETF', 'MUTUALFUND'].includes(x.quoteType));
  if (!cands.length) throw new Error('kein Ticker gefunden');
  const rank = x => { const i = EUR_SUFFIX.findIndex(e => x.symbol.endsWith(e)); return i < 0 ? 99 : i; };
  cands.sort((a, b) => rank(a) - rank(b));
  let lastErr;
  for (const c of cands.slice(0, 5)) {
    try {
      const q = await toEur(await quote(c.symbol));
      return { price: +q.price.toFixed(4), currency: 'EUR', symbol: c.symbol, name: q.name, asOf: new Date((q.time || Date.now() / 1000) * 1000).toISOString(), converted: !!q.converted };
    } catch (e) { lastErr = e; await sleep(300); }
  }
  throw lastErr || new Error('kein Kurs');
}

async function main() {
  const isins = await readIsins();
  const old = JSON.parse(await readFile(OUT_FILE, 'utf8').catch(() => '{}'));
  const prices = {}, errors = {};
  for (const isin of isins) {
    try { prices[isin] = await priceForIsin(isin); }
    catch (e) {
      errors[isin] = e.message;
      if (old.prices?.[isin]) prices[isin] = old.prices[isin]; // letzten bekannten Kurs behalten
    }
    await sleep(400);
  }
  const out = { updated: new Date().toISOString(), prices, errors };
  await writeFile(OUT_FILE, JSON.stringify(out, null, 2) + '\n');
  console.log(`${Object.keys(prices).length}/${isins.length} Kurse, ${Object.keys(errors).length} Fehler`);
  if (isins.length && !Object.keys(prices).length) process.exitCode = 1;
}

main();
