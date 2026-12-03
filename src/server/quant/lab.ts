import { z } from "zod";
import { atr, donchian, ema, rsi, sma, type Candle } from "../indicators";
import { buildFeatures, forwardReturns, HORIZON } from "./features";
import { equityStats } from "./metrics";
import { trendRegimeAt } from "./regime";
import { walkForward } from "./validation";

/**
 * Strategy research lab: several strategy templates run through one execution simulator.
 *
 * Execution model (deliberately conservative):
 *  - Signals use the bar's close; orders fill at the NEXT bar's open, worsened by slippage.
 *  - If the next open gaps through the stop or target, the fill is at the open, not the level.
 *  - When one bar touches both the stop and the target, the stop is assumed.
 *  - Costs per side: broker fee and slippage in bps, plus Indian statutory charges for NSE/BSE.
 *  - No leverage unless maxLeverage > 1; position size = risk% of equity / stop distance.
 *  - The "model" template only trades on walk-forward OUT-OF-SAMPLE probabilities.
 */

export const strategySpec = z.discriminatedUnion("template", [
  z.object({
    template: z.literal("trend"),
    fast: z.coerce.number().int().min(2).max(200).default(20),
    slow: z.coerce.number().int().min(3).max(400).default(50),
    rsiFilter: z.boolean().default(true),
  }),
  z.object({
    template: z.literal("breakout"),
    lookback: z.coerce.number().int().min(5).max(250).default(20),
    volumeConfirm: z.boolean().default(false),
  }),
  z.object({
    template: z.literal("meanrev"),
    rsiPeriod: z.coerce.number().int().min(2).max(50).default(2),
    lower: z.coerce.number().min(1).max(49).default(10),
    upper: z.coerce.number().min(51).max(99).default(90),
    trendFilter: z.boolean().default(true),
  }),
  z.object({
    template: z.literal("model"),
    threshold: z.coerce.number().min(0.5).max(0.8).default(0.55),
  }),
]);
export type StrategySpec = z.infer<typeof strategySpec>;

export const labOptions = z.object({
  capital: z.coerce.number().positive().max(1e10).default(100_000),
  riskPct: z.coerce.number().positive().max(10).default(1),
  stopAtr: z.coerce.number().positive().max(10).default(1.5),
  targetR: z.coerce.number().positive().max(20).default(2),
  maxHoldBars: z.coerce.number().int().min(0).max(1000).default(0), // 0 = no time stop
  direction: z.enum(["both", "long", "short"]).default("both"),
  feeBps: z.coerce.number().min(0).max(100).optional(),
  slippageBps: z.coerce.number().min(0).max(200).optional(),
  maxLeverage: z.coerce.number().min(1).max(20).default(1),
});
export type LabOptions = z.infer<typeof labOptions>;

export type CostProfile = "crypto" | "india_intraday" | "india_delivery" | "index";

/**
 * Indian charges per side as a % of traded value, approximate and for orientation only; verify
 * against your broker's contract note. Brokerage is modelled as the lower of ₹20 and 0.03%/0.1%.
 */
export function statutoryPct(profile: CostProfile, side: "buy" | "sell"): number {
  if (profile === "crypto" || profile === "index") return 0;
  const exchange = 0.00297; // NSE transaction charge
  const sebi = 0.0001;
  const gst = 0.18 * (exchange + sebi);
  if (profile === "india_intraday") return exchange + sebi + gst + (side === "sell" ? 0.025 : 0.003);
  return exchange + sebi + gst + 0.1 + (side === "buy" ? 0.015 : 0); // delivery: STT both sides, stamp on buy
}

export function defaultCosts(profile: CostProfile) {
  switch (profile) {
    case "crypto":
      return { feeBps: 5, slippageBps: 2 };
    case "index":
      return { feeBps: 1, slippageBps: 1 };
    case "india_intraday":
      return { feeBps: 3, slippageBps: 3 };
    default:
      return { feeBps: 3, slippageBps: 5 };
  }
}

interface RawSignal {
  index: number;
  side: 1 | -1;
}

function signalsFor(candles: Candle[], spec: StrategySpec, tfHorizon: number): { signals: RawSignal[]; note: string } {
  const c = candles.map((x) => x.c);
  const out: RawSignal[] = [];
  if (spec.template === "trend") {
    const f = ema(c, spec.fast);
    const s = ema(c, Math.max(spec.slow, spec.fast + 1));
    const r = rsi(c, 14);
    for (let i = 1; i < c.length; i++) {
      if (f[i - 1] === null || s[i - 1] === null || f[i] === null || s[i] === null) continue;
      const up = (f[i - 1] as number) <= (s[i - 1] as number) && (f[i] as number) > (s[i] as number);
      const down = (f[i - 1] as number) >= (s[i - 1] as number) && (f[i] as number) < (s[i] as number);
      const ri = r[i] ?? 50;
      if (up && (!spec.rsiFilter || (ri >= 50 && ri <= 70))) out.push({ index: i, side: 1 });
      if (down && (!spec.rsiFilter || (ri >= 30 && ri <= 50))) out.push({ index: i, side: -1 });
    }
    return { signals: out, note: `EMA${spec.fast}/EMA${spec.slow} cross${spec.rsiFilter ? " with RSI filter" : ""}.` };
  }
  if (spec.template === "breakout") {
    const d = donchian(candles, spec.lookback);
    const v = sma(candles.map((x) => x.v), 20);
    for (let i = 1; i < c.length; i++) {
      const hi = d.upper[i];
      const lo = d.lower[i];
      if (hi === null || lo === null) continue;
      const volOk = !spec.volumeConfirm || (v[i - 1] !== null && candles[i].v > 1.5 * (v[i - 1] as number));
      if (c[i] > hi && c[i - 1] <= (d.upper[i - 1] ?? Infinity) && volOk) out.push({ index: i, side: 1 });
      if (c[i] < lo && c[i - 1] >= (d.lower[i - 1] ?? -Infinity) && volOk) out.push({ index: i, side: -1 });
    }
    return { signals: out, note: `Close beyond the prior ${spec.lookback}-bar range${spec.volumeConfirm ? " on 1.5× average volume" : ""}.` };
  }
  if (spec.template === "meanrev") {
    const r = rsi(c, spec.rsiPeriod);
    const e200 = ema(c, 200);
    for (let i = 1; i < c.length; i++) {
      const ri = r[i];
      if (ri === null) continue;
      const trendUp = e200[i] === null ? null : c[i] > (e200[i] as number);
      if (ri < spec.lower && (!spec.trendFilter || trendUp === true)) out.push({ index: i, side: 1 });
      if (ri > spec.upper && (!spec.trendFilter || trendUp === false)) out.push({ index: i, side: -1 });
    }
    return { signals: out, note: `RSI(${spec.rsiPeriod}) below ${spec.lower} / above ${spec.upper}${spec.trendFilter ? ", only with the EMA200 trend" : ""}.` };
  }
  // model: out-of-sample probabilities only
  const f = buildFeatures(candles);
  const wf = walkForward(candles, f, forwardReturns(candles, tfHorizon), tfHorizon);
  if (!wf) return { signals: [], note: "Not enough history for walk-forward predictions." };
  for (const o of wf.oos) {
    if (o.p >= spec.threshold) out.push({ index: o.t, side: 1 });
    else if (o.p <= 1 - spec.threshold) out.push({ index: o.t, side: -1 });
  }
  return {
    signals: out,
    note: `Walk-forward model probability ≥ ${(spec.threshold * 100).toFixed(0)}% (long) or ≤ ${((1 - spec.threshold) * 100).toFixed(0)}% (short), out-of-sample bars only (from ${new Date(wf.oos[0].time).toISOString().slice(0, 10)}).`,
  };
}

export interface LabTrade {
  n: number;
  side: "LONG" | "SHORT";
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  qty: number;
  pnl: number;
  r: number; // result in multiples of initial risk
  costs: number;
  bars: number;
  exitReason: "target" | "stop" | "signal" | "time" | "end";
  regime: string;
}

export interface LabResult {
  label: string;
  note: string;
  bars: number;
  from: number;
  to: number;
  trades: LabTrade[];
  totalTrades: number;
  winRate: number;
  profitFactor: number | null;
  netProfit: number;
  netProfitPercent: number;
  cagrPercent: number | null;
  buyHoldPercent: number;
  maxDrawdownPercent: number;
  sharpe: number | null;
  sortino: number | null;
  expectancyR: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  exposurePercent: number;
  costsPaid: number;
  byRegime: { regime: string; trades: number; winRate: number; netProfit: number }[];
  bySide: { side: string; trades: number; winRate: number; netProfit: number }[];
  equityCurve: { t: number; equity: number }[];
  assumptions: string[];
}

export function runLab(candles: Candle[], spec: StrategySpec, opts: LabOptions, ctx: { profile: CostProfile; barsPerYear: number; tf: string; label?: string }): LabResult {
  const H = HORIZON[ctx.tf] ?? 8;
  const { signals, note } = signalsFor(candles, spec, H);
  const bySignal = new Map(signals.map((s) => [s.index, s.side]));
  const d = defaultCosts(ctx.profile);
  const feeBps = opts.feeBps ?? d.feeBps;
  const slipBps = opts.slippageBps ?? d.slippageBps;
  const a = atr(candles, 14);
  const regimeF = buildFeatures(candles);
  const closes = candles.map((x) => x.c);

  let cash = opts.capital;
  let costsPaid = 0;
  let exposed = 0;
  type Pos = { side: 1 | -1; qty: number; entry: number; stop: number; target: number; risk: number; t: number; i: number; costs: number; regime: string };
  let pos: Pos | null = null;
  let pending: { side: 1 | -1; atr: number; regime: string } | null = null;
  let exitNext = false;
  const trades: LabTrade[] = [];
  const equity: number[] = [];

  const sideCost = (price: number, qty: number, side: "buy" | "sell") => (price * qty * (feeBps / 10_000 + statutoryPct(ctx.profile, side) / 100));
  const slip = (price: number, dir: 1 | -1) => price * (1 + (dir * slipBps) / 10_000); // dir: +1 buying, −1 selling

  const close = (rawPrice: number, i: number, reason: LabTrade["exitReason"]) => {
    if (!pos) return;
    const p = pos;
    const exitPrice = slip(rawPrice, p.side === 1 ? -1 : 1);
    const cost = sideCost(exitPrice, p.qty, p.side === 1 ? "sell" : "buy");
    costsPaid += cost;
    const gross = p.side * (exitPrice - p.entry) * p.qty;
    cash += gross - cost;
    const pnl = gross - cost - p.costs;
    trades.push({
      n: trades.length + 1,
      side: p.side === 1 ? "LONG" : "SHORT",
      entryTime: p.t,
      entryPrice: p.entry,
      exitTime: candles[i].t,
      exitPrice,
      qty: p.qty,
      pnl,
      r: p.risk > 0 ? pnl / (p.risk * p.qty) : 0,
      costs: cost + p.costs,
      bars: i - p.i,
      exitReason: reason,
      regime: p.regime,
    });
    pos = null;
  };

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (exitNext && pos) close(c.o, i, "signal");
    exitNext = false;
    if (pending && !pos && cash > 0) {
      const dir: 1 | -1 = pending.side;
      const entry = slip(c.o, dir === 1 ? 1 : -1);
      const risk: number = opts.stopAtr * pending.atr;
      const equityNow = cash;
      const qty = Math.min((equityNow * opts.riskPct) / 100 / risk, (equityNow * opts.maxLeverage) / entry);
      if (qty > 0 && risk > 0) {
        const cost = sideCost(entry, qty, dir === 1 ? "buy" : "sell");
        costsPaid += cost;
        cash -= cost;
        pos = { side: dir, qty, entry, stop: entry - dir * risk, target: entry + dir * opts.targetR * risk, risk, t: c.t, i, costs: cost, regime: pending.regime };
      }
    }
    pending = null;

    if (pos) {
      const p: Pos = pos;
      exposed++;
      const long = p.side === 1;
      // Gap through a level at the open fills at the open.
      if (long ? c.o <= p.stop : c.o >= p.stop) close(c.o, i, "stop");
      else if (long ? c.o >= p.target : c.o <= p.target) close(c.o, i, "target");
      else if (long ? c.l <= p.stop : c.h >= p.stop) close(p.stop, i, "stop");
      else if (long ? c.h >= p.target : c.l <= p.target) close(p.target, i, "target");
      else if (opts.maxHoldBars && i - p.i >= opts.maxHoldBars) close(c.c, i, "time");
    }

    const s = bySignal.get(i);
    const allowed = s && (opts.direction === "both" || (opts.direction === "long" ? s === 1 : s === -1));
    if (s && a[i]) {
      if (pos && pos.side !== s) {
        exitNext = true;
        if (allowed) pending = { side: s, atr: a[i] as number, regime: trendRegimeAt(regimeF, closes, i) };
      } else if (!pos && allowed) pending = { side: s, atr: a[i] as number, regime: trendRegimeAt(regimeF, closes, i) };
    }
    const open = pos as Pos | null;
    equity.push(cash + (open ? open.side * (c.c - open.entry) * open.qty : 0));
  }
  if (pos && candles.length) close(candles[candles.length - 1].c, candles.length - 1, "end");
  if (equity.length) equity[equity.length - 1] = cash;

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = -losses.reduce((s, t) => s + t.pnl, 0);
  const stats = equityStats(equity, opts.capital, ctx.barsPerYear);
  const years = candles.length / ctx.barsPerYear;
  const group = (key: (t: LabTrade) => string) =>
    [...new Set(trades.map(key))].map((g) => {
      const ts = trades.filter((t) => key(t) === g);
      return { g, trades: ts.length, winRate: (ts.filter((t) => t.pnl > 0).length / ts.length) * 100, netProfit: ts.reduce((s, t) => s + t.pnl, 0) };
    });
  const step = Math.max(1, Math.ceil(equity.length / 300));
  const first = candles[0]?.c ?? 0;
  const last = candles[candles.length - 1]?.c ?? 0;
  const net = cash - opts.capital;

  return {
    label: ctx.label ?? spec.template,
    note,
    bars: candles.length,
    from: candles[0]?.t ?? 0,
    to: candles[candles.length - 1]?.t ?? 0,
    trades,
    totalTrades: trades.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    netProfit: net,
    netProfitPercent: (net / opts.capital) * 100,
    cagrPercent: years > 0.25 && cash > 0 ? ((cash / opts.capital) ** (1 / years) - 1) * 100 : null,
    buyHoldPercent: first ? ((last - first) / first) * 100 : 0,
    maxDrawdownPercent: stats.maxDrawdownPercent,
    sharpe: trades.length > 1 ? stats.sharpe : null,
    sortino: trades.length > 1 ? stats.sortino : null,
    expectancyR: trades.length ? trades.reduce((s, t) => s + t.r, 0) / trades.length : null,
    avgWin: wins.length ? grossWin / wins.length : null,
    avgLoss: losses.length ? -grossLoss / losses.length : null,
    exposurePercent: candles.length ? (exposed / candles.length) * 100 : 0,
    costsPaid,
    byRegime: group((t) => t.regime).map(({ g, ...r }) => ({ regime: g, ...r })),
    bySide: group((t) => t.side).map(({ g, ...r }) => ({ side: g, ...r })),
    equityCurve: equity.map((e, i) => ({ t: candles[i].t, equity: Math.round(e * 100) / 100 })).filter((_, i) => i % step === 0 || i === equity.length - 1),
    assumptions: [
      `Fills at the next bar's open, ${slipBps} bps slippage per side; gaps through a level fill at the open.`,
      `Broker fee ${feeBps} bps per side${ctx.profile.startsWith("india") ? `, plus approximate Indian charges (${ctx.profile === "india_delivery" ? "STT 0.1% both sides, stamp 0.015% on buys" : "STT 0.025% on sells, stamp 0.003% on buys"}, exchange, SEBI, GST)` : ""}.`,
      `Risk ${opts.riskPct}% of equity per trade, stop ${opts.stopAtr}× ATR(14), target ${opts.targetR}R${opts.maxHoldBars ? `, time stop ${opts.maxHoldBars} bars` : ""}, leverage up to ${opts.maxLeverage}×.`,
      "Stop assumed first when a bar touches both levels. Survivorship: only instruments listed today can be tested.",
    ],
  };
}
