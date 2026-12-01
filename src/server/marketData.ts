import { WATCHLIST, timeframesFor, type MarketSource, type Timeframe, type WatchItem } from "../data/watchlist";
import { ensureAngelSession } from "./angelService";
import { HttpError } from "./http";
import { findInstrument } from "./instruments";
import { type Candle } from "./indicators";
import { AngelOneLiveEngine, BinanceLiveEngine } from "./liveBrokerEngine";
import { angelCreds } from "./tradingState";

/**
 * Real market data. Binance data is public; Angel One (NSE/BSE) data needs today's Angel One session.
 * Binance charts always use mainnet prices, also in TESTNET mode.
 */

export interface MarketSymbol {
  id: string;
  label: string;
  source: MarketSource;
  exchange: string;
  symbol: string;
  token?: string;
  assetClass: string;
  tradable: boolean;
}

export const INTERVAL_MS: Record<Timeframe, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1D": 86_400_000,
};
const BINANCE_INTERVAL: Record<Timeframe, string> = { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d" };
const ANGEL_INTERVAL: Partial<Record<Timeframe, string>> = { "1m": "ONE_MINUTE", "5m": "FIVE_MINUTE", "15m": "FIFTEEN_MINUTE", "1h": "ONE_HOUR", "1D": "ONE_DAY" };
const ANGEL_MAX_DAYS: Partial<Record<Timeframe, number>> = { "1m": 30, "5m": 100, "15m": 200, "1h": 400, "1D": 2000 };
const NSE_BARS_PER_DAY: Partial<Record<Timeframe, number>> = { "1m": 375, "5m": 75, "15m": 25, "1h": 7, "1D": 1 };

export function barsPerYear(source: MarketSource, tf: Timeframe) {
  if (source === "binance") return (365 * 86_400_000) / INTERVAL_MS[tf];
  return 250 * (NSE_BARS_PER_DAY[tf] ?? 1);
}

export const ANGEL_LOGIN_REQUIRED = "Connect Angel One (Broker Hub) to load NSE/BSE market data.";

// ---------- Symbol resolution ----------

const fromWatch = (w: WatchItem): MarketSymbol => ({ ...w });

/** Accepts a watchlist id/label, a Binance symbol (BTCUSDT, BTC/USDT) or an Angel One symbol (RELIANCE, RELIANCE-EQ, RELIANCE.NS). */
export async function resolveMarketSymbol(input: string): Promise<MarketSymbol> {
  const raw = input.trim().toUpperCase();
  const w = WATCHLIST.find((x) => x.id === raw || x.label === raw || x.symbol === raw);
  let sym: MarketSymbol | null = w ? fromWatch(w) : null;

  if (!sym) {
    const compact = raw.replace(/[\s/]/g, "");
    if (/^[A-Z0-9]{2,15}USDT$/.test(compact)) {
      sym = { id: compact, label: `${compact.replace(/USDT$/, "")}/USDT`, source: "binance", exchange: "BINANCE", symbol: compact, assetClass: "Crypto", tradable: true };
    } else {
      const base = raw.replace(/\.NS$/, "");
      for (const [exchange, symbol] of [
        ["NSE", base],
        ["NSE", `${base}-EQ`],
        ["NFO", base],
        ["BSE", base],
      ]) {
        const inst = await findInstrument(exchange, symbol).catch(() => undefined);
        if (inst) {
          sym = {
            id: `${inst.exchange}:${inst.symbol}`,
            label: inst.symbol,
            source: "angel",
            exchange: inst.exchange,
            symbol: inst.symbol,
            token: inst.token,
            assetClass: inst.instrumentType === "AMXIDX" ? "Index" : inst.exchange === "NFO" || inst.exchange === "BFO" ? "F&O" : "Equity",
            tradable: inst.instrumentType !== "AMXIDX",
          };
          break;
        }
      }
    }
  }
  if (!sym) throw new HttpError(404, `Unknown symbol "${input}". Use a watchlist symbol, a Binance pair like BTCUSDT, or an NSE symbol like RELIANCE.`);
  if (sym.source === "angel" && !sym.token) {
    const inst = await findInstrument(sym.exchange, sym.symbol).catch((err) => {
      throw new HttpError(503, (err as Error).message);
    });
    if (!inst) throw new HttpError(404, `${sym.symbol} was not found in Angel One's instrument list.`);
    sym.token = inst.token;
  }
  return sym;
}

// ---------- Candles ----------

const candleCache = new Map<string, { at: number; candles: Candle[] }>();

function istString(ms: number) {
  const d = new Date(ms + 5.5 * 3600_000);
  return d.toISOString().slice(0, 16).replace("T", " ");
}

/** Returns closed candles plus the still-forming last candle (if any) separately. */
export async function getCandles(sym: MarketSymbol, tf: Timeframe, limit: number): Promise<{ closed: Candle[]; forming: Candle | null }> {
  if (!timeframesFor(sym.source).includes(tf)) throw new HttpError(400, `${tf} candles are not available for ${sym.label}.`);
  const key = `${sym.source}:${sym.exchange}:${sym.symbol}:${tf}:${limit}`;
  const ttl = tf === "1m" ? 5_000 : 20_000;
  const hit = candleCache.get(key);
  let candles: Candle[];
  if (hit && Date.now() - hit.at < ttl) {
    candles = hit.candles;
  } else {
    if (sym.source === "binance") {
      candles = await BinanceLiveEngine.getKlines("MAINNET", sym.symbol, BINANCE_INTERVAL[tf], Math.min(limit + 1, 1500)).catch((err) => {
        throw new HttpError(502, (err as Error).message);
      });
    } else {
      if (!(await ensureAngelSession())) throw new HttpError(409, ANGEL_LOGIN_REQUIRED);
      const days = Math.min(ANGEL_MAX_DAYS[tf]!, Math.ceil((limit / NSE_BARS_PER_DAY[tf]!) * 1.6) + 5);
      const now = Date.now();
      candles = await AngelOneLiveEngine.getCandles(angelCreds(), {
        exchange: sym.exchange,
        token: sym.token!,
        interval: ANGEL_INTERVAL[tf]!,
        from: istString(now - days * 86_400_000),
        to: istString(now),
      }).catch((err) => {
        throw new HttpError(502, `Angel One candles failed: ${(err as Error).message}`);
      });
    }
    candleCache.set(key, { at: Date.now(), candles });
  }
  const now = Date.now();
  const last = candles[candles.length - 1];
  // NSE daily candles are stamped at 00:00 IST but close at 15:30; treat today's as forming.
  const forming = last && last.t + INTERVAL_MS[tf] > now ? last : null;
  const closed = (forming ? candles.slice(0, -1) : candles).slice(-limit);
  return { closed, forming };
}

// ---------- Quotes ----------

export interface Quote {
  last: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
}

let quoteCache: { at: number; quotes: Record<string, Quote>; unavailable: Record<string, string> } | null = null;

export async function getWatchlistQuotes() {
  if (quoteCache && Date.now() - quoteCache.at < 10_000) return quoteCache;
  const quotes: Record<string, Quote> = {};
  const unavailable: Record<string, string> = {};

  await Promise.all(
    WATCHLIST.filter((w) => w.source === "binance").map(async (w) => {
      try {
        quotes[w.id] = await BinanceLiveEngine.get24h("MAINNET", w.symbol);
      } catch (err) {
        unavailable[w.id] = (err as Error).message;
      }
    })
  );

  const angelItems = WATCHLIST.filter((w) => w.source === "angel");
  const session = await ensureAngelSession().catch(() => null);
  if (!session) {
    for (const w of angelItems) unavailable[w.id] = ANGEL_LOGIN_REQUIRED;
  } else {
    try {
      const resolved = await Promise.all(angelItems.map((w) => resolveMarketSymbol(w.id)));
      const byExchange: Record<string, string[]> = {};
      for (const r of resolved) (byExchange[r.exchange] ??= []).push(r.token!);
      const rows = await AngelOneLiveEngine.getQuotes(angelCreds(), byExchange);
      for (const r of resolved) {
        const q = rows.find((x) => x.exchange === r.exchange && x.token === r.token);
        if (q) quotes[r.id] = q;
        else unavailable[r.id] = "No quote returned";
      }
    } catch (err) {
      for (const w of angelItems) unavailable[w.id] = (err as Error).message;
    }
  }
  quoteCache = { at: Date.now(), quotes, unavailable };
  return quoteCache;
}

/** NSE regular session, Monday to Friday 09:15–15:30 IST. Exchange holidays are not checked. */
export function nseSession(now = Date.now()) {
  const ist = new Date(now + 5.5 * 3600_000);
  const day = ist.getUTCDay();
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const open = day >= 1 && day <= 5 && minutes >= 9 * 60 + 15 && minutes < 15 * 60 + 30;
  return { open, note: "Regular hours 09:15–15:30 IST, Mon–Fri. Exchange holidays are not checked." };
}
