import type { Timeframe } from "../data/watchlist";
import { atr, bollinger, ema, macd, rsi } from "./indicators";
import { getCandles, resolveMarketSymbol, type MarketSymbol } from "./marketData";
import { findSignals, STRATEGY } from "./strategy";

/** A compact, factual snapshot of live market data that the AI must base its answer on. */
export interface MarketContext {
  sym: MarketSymbol;
  timeframe: Timeframe;
  price: number;
  asOf: string;
  currency: "INR" | "USDT";
  text: string;
}

const fmt = (v: number | null | undefined, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : v.toFixed(d));

export async function buildMarketContext(ticker: string, timeframe: Timeframe): Promise<MarketContext> {
  const sym = await resolveMarketSymbol(ticker);
  const { closed, forming } = await getCandles(sym, timeframe, 200);
  const all = forming ? [...closed, forming] : closed;
  const last = all[all.length - 1];
  const closes = all.map((c) => c.c);
  const i = all.length - 1;
  const e20 = ema(closes, 20)[i];
  const e50 = ema(closes, 50)[i];
  const e200 = ema(closes, 200)[i];
  const r = rsi(closes, 14)[i];
  const a = atr(all, 14)[i];
  const m = macd(closes);
  const bb = bollinger(closes, 20, 2);
  const recent = all.slice(-50);
  const swingHigh = Math.max(...recent.map((c) => c.h));
  const swingLow = Math.min(...recent.map((c) => c.l));
  const sig = findSignals(closed).pop();
  const d = Math.max(2, Math.min(8, -Math.floor(Math.log10(Math.max(last.c, 1e-9))) + 4));
  const currency = sym.source === "angel" ? "INR" : "USDT";

  const lines = all
    .slice(-30)
    .map((c) => `${new Date(c.t).toISOString().slice(0, 16)},${fmt(c.o, d)},${fmt(c.h, d)},${fmt(c.l, d)},${fmt(c.c, d)},${Math.round(c.v)}`);

  const text = [
    `MARKET DATA (live, ${sym.source === "angel" ? "Angel One" : "Binance futures mainnet"}) for ${sym.label} [${sym.exchange}], timeframe ${timeframe}, prices in ${currency}.`,
    `As of ${new Date().toISOString()}. Last price: ${fmt(last.c, d)}${forming ? " (current candle still forming)" : ""}.`,
    `EMA20 ${fmt(e20, d)} | EMA50 ${fmt(e50, d)} | EMA200 ${fmt(e200, d)} | RSI14 ${fmt(r, 1)} | ATR14 ${fmt(a, d)}`,
    `MACD ${fmt(m.line[i], d)} signal ${fmt(m.signal[i], d)} hist ${fmt(m.hist[i], d)} | Bollinger(20,2) ${fmt(bb.lower[i], d)} – ${fmt(bb.upper[i], d)}`,
    `50-bar range: high ${fmt(swingHigh, d)}, low ${fmt(swingLow, d)}.`,
    sig
      ? `Latest ${STRATEGY.name} signal: ${sig.type} at ${fmt(sig.entry, d)} (${closed.length - 1 - sig.index} bars ago), stop ${fmt(sig.stop, d)}.`
      : `No ${STRATEGY.name} signal in the loaded history.`,
    `Last 30 candles (UTC time,open,high,low,close,volume):`,
    ...lines,
  ].join("\n");

  return { sym, timeframe, price: last.c, asOf: new Date().toISOString(), currency, text };
}
