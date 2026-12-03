import { Router } from "express";
import { z } from "zod";
import { TIMEFRAMES, WATCHLIST, type Timeframe } from "../../data/watchlist";
import { asyncHandler, HttpError } from "../http";
import { bollinger, ema, macd, rsi } from "../indicators";
import { barsPerYear, getCandles, getWatchlistQuotes, nseSession, resolveMarketSymbol, type MarketSymbol } from "../marketData";
import { backtest, findSignals, signalStatus, STRATEGY } from "../strategy";

export const marketRouter = Router();

const timeframe = z.enum(TIMEFRAMES);
const round = (v: number | null) => (v === null ? null : Math.round(v * 1e6) / 1e6);
const feeBpsFor = (source: string) => (source === "binance" ? 5 : 3);

marketRouter.get(
  "/market/watchlist",
  asyncHandler(async (_req, res) => {
    const { quotes, unavailable, at } = await getWatchlistQuotes();
    res.json({ success: true, items: WATCHLIST, quotes, unavailable, nse: nseSession(), asOf: new Date(at).toISOString() });
  })
);

marketRouter.get(
  "/market/candles",
  asyncHandler(async (req, res) => {
    const { symbol, tf, limit } = z
      .object({ symbol: z.string().min(1).max(40), tf: timeframe.default("1h"), limit: z.coerce.number().int().min(60).max(500).default(120) })
      .parse(req.query);
    const sym = await resolveMarketSymbol(symbol);
    // Load extra history so indicators are warmed up for the visible range.
    const { closed, forming, provider } = await getCandles(sym, tf, limit + 60);
    const all = forming ? [...closed, forming] : closed;
    const closes = all.map((c) => c.c);
    const e20 = ema(closes, 20);
    const e50 = ema(closes, 50);
    const bb = bollinger(closes, 20, 2);
    const r = rsi(closes, 14);
    const m = macd(closes);
    const start = Math.max(0, all.length - limit);
    const cut = <T,>(arr: T[]) => arr.slice(start);
    const signals = findSignals(closed)
      .filter((s) => s.index >= start)
      .map((s) => ({ t: s.time, type: s.type, entry: s.entry, stop: s.stop, targets: s.targets }));

    res.json({
      success: true,
      symbol: publicSymbol(sym),
      timeframe: tf,
      candles: cut(all),
      formingLast: Boolean(forming),
      provider,
      indicators: {
        ema20: cut(e20).map(round),
        ema50: cut(e50).map(round),
        bbUpper: cut(bb.upper).map(round),
        bbLower: cut(bb.lower).map(round),
        rsi: cut(r).map(round),
        macd: cut(m.line).map(round),
        macdSignal: cut(m.signal).map(round),
        macdHist: cut(m.hist).map(round),
      },
      signals,
      strategy: STRATEGY.name,
      asOf: new Date().toISOString(),
    });
  })
);

const publicSymbol = (s: MarketSymbol) => ({ id: s.id, label: s.label, source: s.source, exchange: s.exchange, symbol: s.symbol, assetClass: s.assetClass, tradable: s.tradable });

// ---------- Scanner ----------

let scanCache: { key: string; at: number; body: unknown } | null = null;

marketRouter.get(
  "/signals",
  asyncHandler(async (req, res) => {
    const { tf } = z.object({ tf: timeframe.default("1h") }).parse(req.query);
    if (scanCache && scanCache.key === tf && Date.now() - scanCache.at < 60_000) return res.json(scanCache.body);

    const signals: unknown[] = [];
    const unavailable: { label: string; reason: string }[] = [];
    // Angel One's historical API allows ~3 requests/second, so scan one symbol at a time.
    for (const w of WATCHLIST) {
      if (tf === "4h" && w.source === "angel") continue;
      try {
        const sym = await resolveMarketSymbol(w.id);
        const { closed } = await getCandles(sym, tf, 500);
        const found = findSignals(closed);
        const latest = found[found.length - 1];
        const barsAgo = latest ? closed.length - 1 - latest.index : Infinity;
        if (!latest || barsAgo > 5) continue;
        const stats = backtest(closed, { capital: 100_000, riskPct: 1, feeBps: feeBpsFor(sym.source), barsPerYear: barsPerYear(sym.source, tf) });
        signals.push({
          id: `${w.id}-${tf}-${latest.time}`,
          ticker: w.label,
          watchId: w.id,
          source: w.source,
          assetClass: w.assetClass,
          tradable: w.tradable,
          type: latest.type,
          entry: latest.entry,
          stopLoss: latest.stop,
          target1: latest.targets[0],
          target2: latest.targets[1],
          target3: latest.targets[2],
          timeframe: tf,
          timestamp: new Date(latest.time).toISOString(),
          barsAgo,
          status: signalStatus(closed, latest),
          reasoning: `EMA20 crossed ${latest.type === "BUY" ? "above" : "below"} EMA50 with RSI ${latest.rsi.toFixed(1)}. Stop ${STRATEGY.stopAtr}× ATR (${latest.atr.toPrecision(4)}), targets at 1R/2R/3R.`,
          stats: {
            bars: stats.bars,
            trades: stats.totalTrades,
            winRate: stats.winRate,
            profitFactor: stats.profitFactor,
            netProfitPercent: stats.netProfitPercent,
          },
        });
      } catch (err) {
        unavailable.push({ label: w.label, reason: (err as Error).message });
      }
    }
    const body = {
      success: true,
      timeframe: tf,
      strategy: `${STRATEGY.name}: EMA${STRATEGY.fast}/EMA${STRATEGY.slow} crossover with RSI filter, ${STRATEGY.stopAtr}× ATR stop.`,
      signals,
      unavailable,
      generatedAt: new Date().toISOString(),
    };
    scanCache = { key: tf, at: Date.now(), body };
    res.json(body);
  })
);

// ---------- Backtest ----------

marketRouter.post(
  "/backtest",
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        symbol: z.string().min(1).max(40),
        timeframe: timeframe.default("1h"),
        capital: z.coerce.number().positive().max(1e10).default(100_000),
        riskPct: z.coerce.number().positive().max(10).default(1),
        feeBps: z.coerce.number().min(0).max(100).optional(),
        bars: z.coerce.number().int().min(100).max(1500).default(1000),
      })
      .parse(req.body);
    const sym = await resolveMarketSymbol(input.symbol);
    const { closed } = await getCandles(sym, input.timeframe as Timeframe, input.bars);
    if (closed.length < 100) throw new HttpError(422, `Only ${closed.length} candles available for ${sym.label}; need at least 100.`);
    const result = backtest(closed, {
      capital: input.capital,
      riskPct: input.riskPct,
      feeBps: input.feeBps ?? feeBpsFor(sym.source),
      barsPerYear: barsPerYear(sym.source, input.timeframe as Timeframe),
    });
    res.json({
      success: true,
      symbol: publicSymbol(sym),
      timeframe: input.timeframe,
      settings: { capital: input.capital, riskPct: input.riskPct, feeBps: input.feeBps ?? feeBpsFor(sym.source) },
      rules: `${STRATEGY.name}: BUY when EMA${STRATEGY.fast} crosses above EMA${STRATEGY.slow} with RSI ${STRATEGY.longRsi.join("–")}; SELL on the opposite cross with RSI ${STRATEGY.shortRsi.join("–")}. Entry at the next open, stop ${STRATEGY.stopAtr}× ATR, exit at ${STRATEGY.exitR}R, at the stop, or on an opposite signal. No leverage.`,
      result,
    });
  })
);
