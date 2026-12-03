import type { Candle } from "../indicators";

/**
 * Yahoo Finance public chart endpoints: NSE (.NS), BSE (.BO) and index (^NSEI) candles and quotes.
 * Unofficial and delayed, but needs no broker session, so it backs Indian market discovery,
 * scanning and research. Orders never use it: trading prices come from the broker.
 */

const BASE = "https://query1.finance.yahoo.com";
const UA = "Mozilla/5.0 (compatible; market-research-console/1.0)";
export const YAHOO_PROVIDER = "Yahoo Finance (delayed, unofficial)";

/** Yahoo ticker for an Indian listing. Index ids map to Yahoo's caret symbols. */
export const INDEX_YAHOO: Record<string, string> = {
  "NIFTY 50": "^NSEI",
  "NIFTY BANK": "^NSEBANK",
  "NIFTY NEXT 50": "^NSMIDCP",
  "NIFTY 100": "^CNX100",
  "NIFTY 200": "^CNX200",
  "NIFTY 500": "^CRSLDX",
  "NIFTY IT": "^CNXIT",
  "NIFTY AUTO": "^CNXAUTO",
  "NIFTY PHARMA": "^CNXPHARMA",
  "NIFTY FMCG": "^CNXFMCG",
  "NIFTY METAL": "^CNXMETAL",
  "NIFTY REALTY": "^CNXREALTY",
  "NIFTY ENERGY": "^CNXENERGY",
  "NIFTY PSU BANK": "^CNXPSUBANK",
  "NIFTY FIN SERVICE": "NIFTY_FIN_SERVICE.NS",
  "INDIA VIX": "^INDIAVIX",
  SENSEX: "^BSESN",
};

export function yahooTicker(exchange: string, symbol: string): string {
  if (INDEX_YAHOO[symbol]) return INDEX_YAHOO[symbol];
  const base = symbol.replace(/-EQ$/, "");
  return `${encodeURIComponent(base)}.${exchange === "BSE" ? "BO" : "NS"}`;
}

async function getJson(url: string, timeoutMs = 15_000): Promise<any> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Yahoo returned a non-JSON response (HTTP ${res.status})`);
  }
  if (!res.ok) {
    const desc = data?.chart?.error?.description ?? data?.spark?.error?.description ?? data?.finance?.error?.description;
    throw new Error(`Yahoo HTTP ${res.status}${desc ? `: ${desc}` : ""}`);
  }
  return data;
}

const YAHOO_INTERVAL: Record<string, { interval: string; maxRange: string; ms: number }> = {
  "1m": { interval: "1m", maxRange: "7d", ms: 60_000 },
  "5m": { interval: "5m", maxRange: "60d", ms: 300_000 },
  "15m": { interval: "15m", maxRange: "60d", ms: 900_000 },
  "1h": { interval: "60m", maxRange: "730d", ms: 3_600_000 },
  "1D": { interval: "1d", maxRange: "10y", ms: 86_400_000 },
};

export const yahooTimeframes = Object.keys(YAHOO_INTERVAL);

/** Picks the shortest Yahoo range that covers `bars` candles of this timeframe on a 6h15m session. */
function rangeFor(tf: string, bars: number): string {
  if (tf === "1D") return bars <= 240 ? "1y" : bars <= 480 ? "2y" : bars <= 1200 ? "5y" : "10y";
  if (tf === "1m") return bars <= 375 ? "2d" : "7d";
  const perDay = tf === "5m" ? 75 : tf === "15m" ? 25 : 7;
  const days = Math.ceil((bars / perDay) * 1.5) + 4;
  const maxDays = tf === "1h" ? 730 : 60;
  return `${Math.min(days, maxDays)}d`;
}

export function parseChart(result: any, intervalMs = 0): Candle[] {
  const ts: number[] = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0] ?? {};
  const meta = result?.meta ?? {};
  const out: Candle[] = [];
  const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  for (let i = 0; i < ts.length; i++) {
    let o = q.open?.[i];
    let h = q.high?.[i];
    let l = q.low?.[i];
    let c = q.close?.[i];
    let v = Number(q.volume?.[i]) || 0;
    // Yahoo often leaves the latest bar's close (and sometimes high/low) null while the session's
    // values sit in `meta`. Fill the last bar from meta, but only when the last trade time falls
    // inside that bar, so a stale meta never invents a candle.
    const lastTrade = isNum(meta.regularMarketTime) ? meta.regularMarketTime * 1000 : null;
    if (i === ts.length - 1 && !isNum(c) && intervalMs > 0 && lastTrade !== null && isNum(meta.regularMarketPrice) && lastTrade >= ts[i] * 1000 && lastTrade < ts[i] * 1000 + intervalMs) {
      c = meta.regularMarketPrice;
      if (!isNum(o)) o = c;
      const daily = intervalMs >= 86_400_000;
      h = Math.max(o, c, isNum(h) ? h : -Infinity, daily && isNum(meta.regularMarketDayHigh) ? meta.regularMarketDayHigh : -Infinity);
      l = Math.min(o, c, isNum(l) ? l : Infinity, daily && isNum(meta.regularMarketDayLow) ? meta.regularMarketDayLow : Infinity);
      if (daily && isNum(meta.regularMarketVolume)) v = meta.regularMarketVolume;
    }
    if (![o, h, l, c].every(isNum)) continue; // Yahoo pads gaps with nulls
    out.push({ t: ts[i] * 1000, o, h, l, c, v });
  }
  return out;
}

/** Candles, oldest first. Daily and intraday OHLC are split-adjusted by Yahoo (not dividend-adjusted). */
export async function yahooCandles(ticker: string, tf: string, bars: number): Promise<Candle[]> {
  const spec = YAHOO_INTERVAL[tf];
  if (!spec) throw new Error(`${tf} candles are not available from Yahoo.`);
  const data = await getJson(`${BASE}/v8/finance/chart/${ticker}?interval=${spec.interval}&range=${rangeFor(tf, bars)}&includePrePost=false`);
  const result = data?.chart?.result?.[0];
  if (!result) throw new Error(data?.chart?.error?.description ?? "No data returned");
  return parseChart(result, spec.ms);
}

export interface YahooQuote {
  ticker: string;
  last: number;
  changePercent: number;
  change: number;
  prevClose: number;
  volume: number;
  high52: number | null;
  low52: number | null;
  marketTime: number; // epoch ms of the last trade Yahoo saw
  name?: string;
  closes: number[]; // daily closes for the requested range, oldest first
  times: number[];
}

/** Quotes plus daily closes for up to 20 tickers per request (Yahoo's spark limit). */
export async function yahooSpark(tickers: string[], range = "3mo"): Promise<YahooQuote[]> {
  const batches: string[][] = [];
  for (let i = 0; i < tickers.length; i += 20) batches.push(tickers.slice(i, i + 20));
  const out: YahooQuote[] = [];
  let failures = 0;
  let lastError = "";
  // Three requests at a time; a failed batch is skipped rather than failing the whole refresh.
  for (let i = 0; i < batches.length; i += 3) {
    await Promise.all(
      batches.slice(i, i + 3).map(async (batch) => {
        try {
          const data = await getJson(`${BASE}/v7/finance/spark?symbols=${batch.join(",")}&range=${range}&interval=1d`, 20_000);
          for (const r of data?.spark?.result ?? []) {
            const q = parseSpark(r);
            if (q) out.push(q);
          }
        } catch (err) {
          failures++;
          lastError = (err as Error).message;
        }
      })
    );
  }
  if (failures && failures === batches.length) throw new Error(lastError || "Yahoo quotes unavailable");
  return out;
}

function parseSpark(r: any): YahooQuote | null {
  const resp = r?.response?.[0];
  const meta = resp?.meta;
  if (!meta || typeof meta.regularMarketPrice !== "number") return null;
  const closesRaw: (number | null)[] = resp?.indicators?.quote?.[0]?.close ?? [];
  const tsRaw: number[] = resp?.timestamp ?? [];
  const closes: number[] = [];
  const times: number[] = [];
  closesRaw.forEach((c, k) => {
    if (typeof c === "number" && Number.isFinite(c)) {
      closes.push(c);
      times.push(tsRaw[k] * 1000);
    }
  });
  const prev = Number(meta.chartPreviousClose ?? meta.previousClose) || closes[closes.length - 2] || meta.regularMarketPrice;
  const last = meta.regularMarketPrice;
  return {
    ticker: r.symbol,
    last,
    change: typeof meta.fulldayChange === "number" ? meta.fulldayChange : last - prev,
    changePercent: typeof meta.regularMarketChangePercent === "number" ? meta.regularMarketChangePercent : ((last - prev) / prev) * 100,
    prevClose: prev,
    volume: Number(meta.regularMarketVolume) || 0,
    high52: Number(meta.fiftyTwoWeekHigh) || null,
    low52: Number(meta.fiftyTwoWeekLow) || null,
    marketTime: Number(meta.regularMarketTime) * 1000 || 0,
    name: meta.longName ?? meta.shortName,
    closes,
    times,
  };
}
