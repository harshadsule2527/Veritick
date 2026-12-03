import fs from "fs/promises";
import path from "path";
import { INDIA_INDEX_LISTS, type RegistryInstrument } from "../../data/registry";
import { config } from "../config";
import { log } from "../http";
import { allInstruments, ensureInstruments } from "../instruments";
import { INDEX_YAHOO, YAHOO_PROVIDER, yahooSpark, yahooTicker, type YahooQuote } from "../providers/yahoo";

/**
 * Indian equities and indices.
 *  - NSE equity master (EQUITY_L.csv): every listed company with its name and ISIN.
 *  - NSE index constituent files: index membership and industry (sector) for ~750 companies.
 *  - Angel One instrument list: broker tokens for NSE and BSE listings.
 * A company listed on both exchanges gets one companyId (its ISIN) and two listings that point at
 * each other. BSE listings are linked to NSE ones when Angel One uses the same trading symbol;
 * the link method is shown in the instrument detail so it is never presented as certain.
 * Quotes come from Yahoo (delayed) for whatever is on screen plus the NIFTY 500, which backs breadth.
 */

const NSE_EQUITY_URL = "https://archives.nseindia.com/content/equities/EQUITY_L.csv";
const NIFTY_LIST_URL = "https://niftyindices.com/IndexConstituent/";
const INTRADAY_TF = ["1m", "5m", "15m", "1h", "1D"];

interface Company {
  symbol: string;
  name: string;
  isin: string;
  series: string;
  sector?: string;
  tags: Set<string>;
}

const state = {
  companies: new Map<string, Company>(), // NSE symbol → company
  loadedDay: "",
  loading: null as Promise<void> | null,
  error: "",
  quotes: new Map<string, { q: YahooQuote; at: number }>(), // Yahoo ticker → quote
  quotesError: "",
  breadthAt: 0,
  breadthLoading: null as Promise<void> | null,
  quotesVersion: 0,
};

/** Minimal CSV parser for the NSE files (quoted fields may contain commas). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        cells.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    cells.push(cur.trim());
    rows.push(cells);
  }
  return rows;
}

async function cachedText(url: string, file: string): Promise<string> {
  const dir = path.resolve(config.INSTRUMENT_CACHE_DIR, "india");
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const target = path.join(dir, `${day}-${file}`);
  try {
    return await fs.readFile(target, "utf8");
  } catch {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (market-research-console)" }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    const text = await res.text();
    if (!/,/.test(text.slice(0, 200))) throw new Error(`${file}: not a CSV`);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(target, text);
    for (const f of await fs.readdir(dir)) if (f.endsWith(file) && f !== path.basename(target)) await fs.rm(path.join(dir, f), { force: true });
    return text;
  }
}

/** Builds the company table from the equity master plus index constituent files. */
export function buildCompanies(equityCsv: string, indexFiles: { tag: string; csv: string }[]): Map<string, Company> {
  const map = new Map<string, Company>();
  const rows = parseCsv(equityCsv);
  const head = rows[0]?.map((h) => h.toUpperCase()) ?? [];
  const iSym = head.indexOf("SYMBOL");
  const iName = head.indexOf("NAME OF COMPANY");
  const iSeries = head.indexOf("SERIES");
  const iIsin = head.indexOf("ISIN NUMBER");
  for (const r of rows.slice(1)) {
    const symbol = r[iSym]?.toUpperCase();
    if (!symbol) continue;
    map.set(symbol, { symbol, name: r[iName] ?? symbol, isin: r[iIsin] ?? "", series: r[iSeries] ?? "", tags: new Set() });
  }
  for (const { tag, csv } of indexFiles) {
    const ir = parseCsv(csv);
    const h = ir[0]?.map((x) => x.toUpperCase()) ?? [];
    const cSym = h.indexOf("SYMBOL");
    const cInd = h.indexOf("INDUSTRY");
    const cName = h.indexOf("COMPANY NAME");
    const cIsin = h.indexOf("ISIN CODE");
    for (const r of ir.slice(1)) {
      const symbol = r[cSym]?.toUpperCase();
      if (!symbol) continue;
      let co = map.get(symbol);
      if (!co) {
        co = { symbol, name: r[cName] ?? symbol, isin: r[cIsin] ?? "", series: "EQ", tags: new Set() };
        map.set(symbol, co);
      }
      co.tags.add(tag);
      if (r[cInd]) co.sector = r[cInd];
    }
  }
  return map;
}

async function load() {
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  if (state.loadedDay === day && state.companies.size) return;
  const equity = await cachedText(NSE_EQUITY_URL, "EQUITY_L.csv");
  const indexFiles: { tag: string; csv: string }[] = [];
  for (const l of INDIA_INDEX_LISTS) {
    try {
      indexFiles.push({ tag: l.tag, csv: await cachedText(NIFTY_LIST_URL + l.file, l.file) });
    } catch (err) {
      log("registry.index_list_failed", { index: l.tag, error: (err as Error).message });
    }
  }
  state.companies = buildCompanies(equity, indexFiles);
  state.loadedDay = day;
  state.error = "";
  log("registry.india_loaded", { companies: state.companies.size, indexLists: indexFiles.length });
}

export async function refreshIndia() {
  if (!state.loading) {
    state.loading = load()
      .catch((err) => {
        state.error = (err as Error).message;
        if (!state.companies.size) throw err;
      })
      .finally(() => {
        state.loading = null;
      });
  }
  await state.loading;
  // The Angel One list adds broker tokens and BSE listings; the registry works without it.
  await ensureInstruments().catch(() => undefined);
}

// ---------- Quotes ----------

const QUOTE_TTL = 3 * 60_000;

/** Fetches Yahoo quotes (with 3 months of daily closes) for tickers not fetched in the last 3 minutes. */
export async function ensureIndiaQuotes(tickers: string[]) {
  const stale = [...new Set(tickers)].filter((t) => {
    const hit = state.quotes.get(t);
    return !hit || Date.now() - hit.at > QUOTE_TTL;
  });
  if (!stale.length) return;
  try {
    const rows = await yahooSpark(stale, "3mo");
    const now = Date.now();
    for (const q of rows) state.quotes.set(q.ticker, { q, at: now });
    // Remember misses too, so delisted symbols are not requested on every page view.
    for (const t of stale) if (!state.quotes.has(t)) state.quotes.set(t, { q: null as unknown as YahooQuote, at: now });
    state.quotesError = "";
    state.quotesVersion++;
  } catch (err) {
    state.quotesError = (err as Error).message;
  }
}

/** Background refresh of the NIFTY 500 and the main indices (used by breadth and sector rotation). */
export async function refreshBreadthUniverse(force = false) {
  if (state.breadthLoading) return state.breadthLoading;
  if (!force && Date.now() - state.breadthAt < QUOTE_TTL) return;
  state.breadthLoading = (async () => {
    await refreshIndia();
    const tickers = [...state.companies.values()].filter((c) => c.tags.has("NIFTY 500")).map((c) => yahooTicker("NSE", c.symbol));
    await ensureIndiaQuotes([...tickers, ...Object.values(INDEX_YAHOO)]);
    state.breadthAt = Date.now();
  })().finally(() => {
    state.breadthLoading = null;
  });
  return state.breadthLoading;
}

function closeStats(q: YahooQuote) {
  const c = q.closes;
  const n = c.length;
  const back = (k: number) => (n > k ? ((c[n - 1] - c[n - 1 - k]) / c[n - 1 - k]) * 100 : undefined);
  let vol: number | undefined;
  if (n > 21) {
    const rets = c.slice(-21).map((v, i, a) => (i ? Math.log(v / a[i - 1]) : 0)).slice(1);
    const m = rets.reduce((a, b) => a + b, 0) / rets.length;
    vol = Math.sqrt(rets.reduce((a, r) => a + (r - m) ** 2, 0) / (rets.length - 1)) * Math.sqrt(250) * 100;
  }
  const sma50 = n >= 50 ? c.slice(-50).reduce((a, b) => a + b, 0) / 50 : undefined;
  return { change5d: back(5), change20d: back(20), volatility20d: vol, aboveSma50: sma50 === undefined ? undefined : c[n - 1] > sma50 };
}

export function quoteMetrics(ticker: string): RegistryInstrument["metrics"] {
  const hit = state.quotes.get(ticker);
  if (!hit?.q) return {};
  const q = hit.q;
  return {
    last: q.last,
    changePercent: q.changePercent,
    volume: q.volume,
    turnover: q.volume * q.last,
    high52: q.high52,
    low52: q.low52,
    asOf: q.marketTime,
    ...closeStats(q),
  };
}

export const quoteFor = (ticker: string) => state.quotes.get(ticker)?.q ?? null;

// ---------- Instruments ----------

const INDEX_NAMES: Record<string, string> = { SENSEX: "S&P BSE Sensex", "INDIA VIX": "India VIX (volatility)" };

/** Changes whenever the company table or the Angel One list is (re)loaded. */
export const indiaVersion = () => `${state.loadedDay}:${state.companies.size}:${allInstruments().length}:${state.quotesVersion}`;

export function indiaInstruments(): RegistryInstrument[] {
  const out: RegistryInstrument[] = [];
  const angel = allInstruments();
  const angelNse = new Map<string, string>(); // NSE base symbol → token
  const angelBse = new Map<string, string>(); // BSE symbol → token
  for (const i of angel) {
    if (i.exchange === "NSE" && i.symbol.endsWith("-EQ")) angelNse.set(i.symbol.slice(0, -3), i.token);
    else if (i.exchange === "BSE" && i.instrumentType === "" && /^5\d{5}$/.test(i.token)) angelBse.set(i.symbol, i.token);
  }

  for (const c of state.companies.values()) {
    if (c.series && !["EQ", "BE", "BZ", "SM", "ST"].includes(c.series)) continue;
    const yt = yahooTicker("NSE", c.symbol);
    const companyId = c.isin || `NSE:${c.symbol}`;
    const onBse = angelBse.has(c.symbol);
    const tags = [...c.tags];
    out.push({
      id: `NSE:${c.symbol}`,
      symbol: c.symbol,
      name: c.name,
      assetClass: "equity",
      venue: "NSE",
      currency: "INR",
      companyId,
      isin: c.isin || undefined,
      sector: c.sector,
      tags,
      otherListings: onBse ? [`BSE:${c.symbol}`] : undefined,
      brokerSymbol: c.series === "EQ" ? `${c.symbol}-EQ` : undefined,
      tradable: c.series === "EQ" && angelNse.has(c.symbol),
      dataProvider: `Angel One when connected, otherwise ${YAHOO_PROVIDER}`,
      timeframes: INTRADAY_TF,
      metrics: quoteMetrics(yt),
    });
    if (onBse) {
      out.push({
        id: `BSE:${c.symbol}`,
        symbol: c.symbol,
        name: c.name,
        assetClass: "equity",
        venue: "BSE",
        currency: "INR",
        companyId,
        isin: c.isin || undefined,
        sector: c.sector,
        tags: tags.filter((t) => !t.startsWith("NIFTY")),
        otherListings: [`NSE:${c.symbol}`],
        brokerSymbol: c.symbol,
        tradable: true,
        dataProvider: `Angel One when connected, otherwise ${YAHOO_PROVIDER}`,
        timeframes: INTRADAY_TF,
        metrics: quoteMetrics(yahooTicker("BSE", c.symbol)),
      });
      angelBse.delete(c.symbol);
    }
  }
  // BSE-only companies (not on NSE): Angel One gives only the trading symbol, so the name is the symbol.
  for (const [symbol] of angelBse) {
    out.push({
      id: `BSE:${symbol}`,
      symbol,
      name: symbol,
      assetClass: "equity",
      venue: "BSE",
      currency: "INR",
      companyId: `BSE:${symbol}`,
      tags: ["BSE only"],
      brokerSymbol: symbol,
      tradable: true,
      dataProvider: `Angel One when connected, otherwise ${YAHOO_PROVIDER}`,
      timeframes: INTRADAY_TF,
      metrics: quoteMetrics(yahooTicker("BSE", symbol)),
    });
  }
  for (const symbol of Object.keys(INDEX_YAHOO)) {
    const bse = symbol === "SENSEX";
    out.push({
      id: `INDEX:${symbol}`,
      symbol,
      name: INDEX_NAMES[symbol] ?? symbol,
      assetClass: "index",
      venue: bse ? "BSE" : "NSE",
      currency: "INR",
      tags: [bse ? "BSE index" : symbol === "INDIA VIX" ? "Volatility" : "NSE index"],
      tradable: false,
      dataProvider: `Angel One when connected, otherwise ${YAHOO_PROVIDER}`,
      timeframes: INTRADAY_TF,
      metrics: quoteMetrics(INDEX_YAHOO[symbol]),
    });
  }
  return out;
}

export function indiaSources() {
  const withQuotes = [...state.quotes.values()].filter((v) => v.q).length;
  const angelCount = allInstruments().length;
  return [
    {
      name: "NSE equity master and NIFTY index lists",
      status: state.error ? (state.companies.size ? "stale" : "unavailable") : state.companies.size ? "ok" : "unavailable",
      detail: state.error || `${state.companies.size} NSE companies`,
      asOf: state.loadedDay || null,
    },
    {
      name: "Angel One instrument list (tokens, BSE listings)",
      status: angelCount ? "ok" : "unavailable",
      detail: angelCount ? `${angelCount} contracts` : "Not loaded yet; BSE listings appear once it is",
      asOf: null,
    },
    {
      name: YAHOO_PROVIDER,
      status: state.quotesError ? (withQuotes ? "stale" : "unavailable") : withQuotes ? "ok" : "unavailable",
      detail: state.quotesError || `Quotes cached for ${withQuotes} listings (refreshed every 3 min while viewed)`,
      asOf: state.breadthAt ? new Date(state.breadthAt).toISOString() : null,
    },
  ] as const;
}
