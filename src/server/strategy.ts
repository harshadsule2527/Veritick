import { atr, ema, rsi, type Candle } from "./indicators";

/**
 * "TradeVisor Trend v1": the single rule-based strategy behind the scanner, the backtester and the
 * exported PineScript, so all three agree.
 *
 *  BUY  when EMA(20) crosses above EMA(50) on a closed bar and RSI(14) is between 50 and 70.
 *  SELL when EMA(20) crosses below EMA(50) on a closed bar and RSI(14) is between 30 and 50.
 *  Stop = 1.5 × ATR(14) from entry. Targets at 1R, 2R and 3R; the backtest exits at 2R,
 *  at the stop, or on an opposite signal.
 */
export const STRATEGY = {
  name: "TradeVisor Trend v1",
  fast: 20,
  slow: 50,
  rsiPeriod: 14,
  atrPeriod: 14,
  stopAtr: 1.5,
  exitR: 2,
  longRsi: [50, 70] as const,
  shortRsi: [30, 50] as const,
};

export interface StrategySignal {
  index: number;
  time: number;
  type: "BUY" | "SELL";
  entry: number;
  stop: number;
  targets: [number, number, number];
  atr: number;
  rsi: number;
}

export function findSignals(candles: Candle[]): StrategySignal[] {
  const closes = candles.map((c) => c.c);
  const fast = ema(closes, STRATEGY.fast);
  const slow = ema(closes, STRATEGY.slow);
  const r = rsi(closes, STRATEGY.rsiPeriod);
  const a = atr(candles, STRATEGY.atrPeriod);
  const out: StrategySignal[] = [];
  for (let i = 1; i < candles.length; i++) {
    const [f0, s0, f1, s1, ri, ai] = [fast[i - 1], slow[i - 1], fast[i], slow[i], r[i], a[i]];
    if (f0 === null || s0 === null || f1 === null || s1 === null || ri === null || ai === null || ai <= 0) continue;
    const crossUp = f0 <= s0 && f1 > s1;
    const crossDown = f0 >= s0 && f1 < s1;
    let type: "BUY" | "SELL" | null = null;
    if (crossUp && ri >= STRATEGY.longRsi[0] && ri <= STRATEGY.longRsi[1]) type = "BUY";
    if (crossDown && ri >= STRATEGY.shortRsi[0] && ri <= STRATEGY.shortRsi[1]) type = "SELL";
    if (!type) continue;
    const entry = candles[i].c;
    const risk = STRATEGY.stopAtr * ai;
    const dir = type === "BUY" ? 1 : -1;
    out.push({
      index: i,
      time: candles[i].t,
      type,
      entry,
      stop: entry - dir * risk,
      targets: [entry + dir * risk, entry + dir * 2 * risk, entry + dir * 3 * risk],
      atr: ai,
      rsi: ri,
    });
  }
  return out;
}

/** What happened after a signal: which levels the following bars touched (stop checked first). */
export function signalStatus(candles: Candle[], s: StrategySignal): "ACTIVE" | "TARGET 1 HIT" | "TARGET 2 HIT" | "TARGET 3 HIT" | "STOP LOSS" {
  let best = 0;
  for (let j = s.index + 1; j < candles.length; j++) {
    const c = candles[j];
    const hitStop = s.type === "BUY" ? c.l <= s.stop : c.h >= s.stop;
    if (hitStop && best === 0) return "STOP LOSS";
    for (let k = 2; k >= 0; k--) {
      const hit = s.type === "BUY" ? c.h >= s.targets[k] : c.l <= s.targets[k];
      if (hit) best = Math.max(best, k + 1);
    }
    if (best === 3) break;
  }
  return best === 3 ? "TARGET 3 HIT" : best === 2 ? "TARGET 2 HIT" : best === 1 ? "TARGET 1 HIT" : "ACTIVE";
}

// ---------- Backtest ----------

export interface BacktestOptions {
  capital: number;
  /** % of equity risked per trade (distance to the stop). */
  riskPct: number;
  /** Fee per side in basis points (5 = 0.05%). */
  feeBps: number;
  /** Bars per year, used to annualise the Sharpe ratio. */
  barsPerYear: number;
}

export interface BacktestTrade {
  tradeNumber: number;
  type: "BUY" | "SELL";
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  pnl: number;
  pnlPercent: number;
  outcome: "WIN" | "LOSS";
  exitReason: "target" | "stop" | "signal" | "end";
}

export interface BacktestResult {
  strategy: string;
  bars: number;
  from: number;
  to: number;
  totalTrades: number;
  winRate: number;
  profitFactor: number | null;
  netProfit: number;
  netProfitPercent: number;
  buyHoldPercent: number;
  maxDrawdownPercent: number;
  sharpeRatio: number | null;
  feesPaid: number;
  equityCurve: { t: number; equity: number }[];
  trades: BacktestTrade[];
}

export function backtest(candles: Candle[], opts: BacktestOptions): BacktestResult {
  const signals = findSignals(candles);
  const byIndex = new Map(signals.map((s) => [s.index, s]));
  const fee = opts.feeBps / 10_000;

  let cash = opts.capital;
  let feesPaid = 0;
  let pos: { type: "BUY" | "SELL"; qty: number; entry: number; stop: number; target: number; entryTime: number; equityAtEntry: number } | null = null;
  let pendingEntry: StrategySignal | null = null;
  let pendingExit = false;
  const trades: BacktestTrade[] = [];
  const equity: number[] = [];

  const close = (price: number, time: number, reason: BacktestTrade["exitReason"]) => {
    if (!pos) return;
    const dir = pos.type === "BUY" ? 1 : -1;
    const exitFee = price * pos.qty * fee;
    feesPaid += exitFee;
    const gross = dir * (price - pos.entry) * pos.qty;
    cash += gross - exitFee;
    const entryFee = pos.entry * pos.qty * fee;
    const pnl = gross - exitFee - entryFee;
    trades.push({
      tradeNumber: trades.length + 1,
      type: pos.type,
      entryTime: pos.entryTime,
      entryPrice: pos.entry,
      exitTime: time,
      exitPrice: price,
      pnl,
      pnlPercent: (pnl / pos.equityAtEntry) * 100,
      outcome: pnl > 0 ? "WIN" : "LOSS",
      exitReason: reason,
    });
    pos = null;
  };

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];

    // Orders decided on the previous bar's close execute at this bar's open.
    if (pendingExit && pos) close(c.o, c.t, "signal");
    pendingExit = false;
    if (pendingEntry && !pos && cash > 0) {
      const s = pendingEntry;
      const entry = c.o;
      const riskPerUnit = STRATEGY.stopAtr * s.atr;
      const dir = s.type === "BUY" ? 1 : -1;
      const qty = Math.min((cash * opts.riskPct) / 100 / riskPerUnit, cash / entry); // no leverage
      if (qty > 0) {
        const entryFee = entry * qty * fee;
        feesPaid += entryFee;
        cash -= entryFee;
        pos = {
          type: s.type,
          qty,
          entry,
          stop: entry - dir * riskPerUnit,
          target: entry + dir * STRATEGY.exitR * riskPerUnit,
          entryTime: c.t,
          equityAtEntry: cash + entryFee,
        };
      }
    }
    pendingEntry = null;

    // Stop and target inside this bar. If both are touched, assume the stop (conservative).
    if (pos) {
      const p = pos;
      const isLong = p.type === "BUY";
      const hitStop = isLong ? c.l <= p.stop : c.h >= p.stop;
      const hitTarget = isLong ? c.h >= p.target : c.l <= p.target;
      if (hitStop) close(isLong ? Math.min(c.o, p.stop) : Math.max(c.o, p.stop), c.t, "stop");
      else if (hitTarget) close(isLong ? Math.max(c.o, p.target) : Math.min(c.o, p.target), c.t, "target");
    }

    // Signals on this bar's close act on the next bar's open.
    const s = byIndex.get(i);
    if (s) {
      if (pos && pos.type !== s.type) {
        pendingExit = true;
        pendingEntry = s;
      } else if (!pos) {
        pendingEntry = s;
      }
    }

    const open = pos as typeof pos;
    const mtm = open ? (open.type === "BUY" ? 1 : -1) * (c.c - open.entry) * open.qty : 0;
    equity.push(cash + mtm);
  }
  if (pos && candles.length) close(candles[candles.length - 1].c, candles[candles.length - 1].t, "end");
  if (equity.length) equity[equity.length - 1] = cash;

  const wins = trades.filter((t) => t.pnl > 0);
  const grossWin = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = -trades.filter((t) => t.pnl <= 0).reduce((a, t) => a + t.pnl, 0);

  let peak = opts.capital;
  let maxDd = 0;
  for (const e of equity) {
    peak = Math.max(peak, e);
    maxDd = Math.max(maxDd, (peak - e) / peak);
  }

  const rets = equity.map((e, i) => (i === 0 ? e / opts.capital - 1 : e / equity[i - 1] - 1));
  const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length || 1));

  const step = Math.max(1, Math.ceil(equity.length / 200));
  const curve = equity
    .map((e, i) => ({ t: candles[i].t, equity: Math.round(e * 100) / 100 }))
    .filter((_, i) => i % step === 0 || i === equity.length - 1);

  const first = candles[0]?.c ?? 0;
  const last = candles[candles.length - 1]?.c ?? 0;
  const net = cash - opts.capital;
  return {
    strategy: STRATEGY.name,
    bars: candles.length,
    from: candles[0]?.t ?? 0,
    to: candles[candles.length - 1]?.t ?? 0,
    totalTrades: trades.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    netProfit: net,
    netProfitPercent: (net / opts.capital) * 100,
    buyHoldPercent: first ? ((last - first) / first) * 100 : 0,
    maxDrawdownPercent: maxDd * 100,
    sharpeRatio: sd > 0 && trades.length > 1 ? (mean / sd) * Math.sqrt(opts.barsPerYear) : null,
    feesPaid,
    equityCurve: curve,
    trades,
  };
}
