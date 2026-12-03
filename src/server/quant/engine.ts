import { createHash } from "crypto";
import type { Timeframe } from "../../data/watchlist";
import type { Candle } from "../indicators";
import { getCandles, registryIdOf, resolveMarketSymbol, type MarketSymbol } from "../marketData";
import { getInstrument } from "../registry";
import { buildFeatures, FEATURES, forwardReturns, HORIZON, type FeatureGroup } from "./features";
import { calibrate, explain } from "./model";
import { readRegime, type RegimeReading } from "./regime";
import { CALL_MARGIN, walkForward, type ExpertRecord, type WalkForwardResult } from "./validation";
import type { ForecastMetrics } from "./metrics";

/**
 * The prediction engine. One call: load candles → point-in-time features → walk-forward validate
 * → fit the production model → calibrate → explain → apply abstention gates → decision.
 * Every number in the report is computed here; the LLM only ever narrates this report.
 */

export const MODEL_VERSION = `ql-logit-1.0+${createHash("sha1").update(FEATURES.map((f) => f.key).join(",")).digest("hex").slice(0, 6)}`;

export type Decision = "LONG" | "SHORT" | "NO_CALL";

export interface Evidence {
  group: FeatureGroup;
  contribution: number; // in log-odds; positive pushes toward "up"
  detail: string;
}

export interface Gate {
  key: string;
  passed: boolean;
  title: string;
  detail: string;
  /** "block" gates force NO_CALL; "warn" gates are shown but do not block. */
  severity: "block" | "warn";
}

export interface PredictionReport {
  instrument: { id: string; label: string; symbol: string; exchange: string; assetClass: string; currency: "INR" | "USDT"; tradable: boolean; brokerSymbol: string };
  timeframe: Timeframe;
  horizonBars: number;
  horizonLabel: string;
  modelVersion: string;
  dataVersion: string;
  provider: string;
  asOf: string;
  barTime: number; // open time of the last closed bar the prediction is made at
  price: number;
  probabilityUp: number | null;
  decision: Decision;
  direction: "UP" | "DOWN" | null;
  confidenceBand: "Weak" | "Moderate" | "Strong" | null;
  supporting: Evidence[];
  contradicting: Evidence[];
  agreement: number | null; // share of absolute evidence that agrees with the call
  gates: Gate[];
  whyNot: string[];
  risk: {
    stop: number | null;
    target: number | null;
    atr: number | null;
    atrPercent: number | null;
    invalidation: string;
    roundTripCostPct: number;
    expectedEdgePct: number | null;
  };
  regime: RegimeReading;
  validation: {
    available: boolean;
    reason?: string;
    metrics?: ForecastMetrics;
    folds?: WalkForwardResult["folds"];
    byTrend?: Record<string, ForecastMetrics>;
    byVol?: Record<string, ForecastMetrics>;
    similar?: { count: number; hitRate: number | null; meanReturnPct: number | null; bucket: string };
    trainRows?: number;
    featureImportance?: WalkForwardResult["featureImportance"];
    calibration?: WalkForwardResult["calibration"];
  };
  experts: ExpertRecord[];
  context: string[];
  features: Record<string, number> | null;
}

const HORIZON_UNIT: Record<string, [number, string]> = { "1m": [1, "minute"], "5m": [5, "minute"], "15m": [15, "minute"], "1h": [1, "hour"], "4h": [4, "hour"], "1D": [1, "trading day"] };

export function horizonLabel(tf: string, bars: number) {
  const [k, unit] = HORIZON_UNIT[tf];
  const total = k * bars;
  return `${total} ${unit}${total === 1 ? "" : "s"} (${bars} bars)`;
}

/** Round-trip cost assumption (fees + slippage), in %. Equity daily includes delivery STT and stamp duty. */
export function roundTripCostPct(sym: MarketSymbol, tf: Timeframe) {
  if (sym.source === "binance") return 0.14; // 0.05% taker each side + ~2 bps slippage each side
  if (/Index/.test(sym.assetClass)) return 0.06; // traded via index futures
  return tf === "1D" ? 0.3 : 0.12;
}

const fmt = (v: number, d = 2) => (Math.abs(v) >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: d }) : v.toFixed(Math.abs(v) < 1 ? 5 : d));

function groupEvidence(contribs: number[], row: number[], f: ReturnType<typeof buildFeatures>, candles: Candle[], t: number): Evidence[] {
  const byGroup = new Map<FeatureGroup, number>();
  FEATURES.forEach((d, j) => byGroup.set(d.group, (byGroup.get(d.group) ?? 0) + contribs[j]));
  const c = candles[t].c;
  const detail: Record<FeatureGroup, string> = {
    Trend: `Price ${c > (f.raw.ema50[t] ?? c) ? "above" : "below"} EMA50 (${fmt(f.raw.ema50[t] ?? 0)}) and ${c > (f.raw.ema200[t] ?? c) ? "above" : "below"} EMA200 (${fmt(f.raw.ema200[t] ?? 0)}); ADX ${(f.raw.adx[t] ?? 0).toFixed(0)}.`,
    Momentum: `20-bar return ${row[2].toFixed(2)}σ, 5-bar ${row[1].toFixed(2)}σ; MACD histogram ${row[4] >= 0 ? "positive" : "negative"}.`,
    "Mean reversion": `RSI ${(f.raw.rsi[t] ?? 50).toFixed(1)}, Bollinger %B ${(f.raw.pctB[t] ?? 0.5).toFixed(2)}.`,
    Volatility: `ATR is ${row[16] >= 0 ? "above" : "below"} its 100-bar norm (log ratio ${row[16].toFixed(2)}); band width ratio ${row[15].toFixed(2)}.`,
    Volume: `Volume ${row[17] >= 0 ? "above" : "below"} its 20-bar average (log ratio ${row[17].toFixed(2)}).`,
    Breakout: `Close at ${((row[18] + 0.5) * 100).toFixed(0)}% of the prior 20-bar range.`,
    "Relative strength": `20-bar return vs benchmark ${row[19] >= 0 ? "+" : ""}${row[19].toFixed(2)}σ.`,
  };
  return [...byGroup].map(([group, contribution]) => ({ group, contribution, detail: detail[group] }));
}

const cache = new Map<string, { at: number; report: PredictionReport }>();

async function benchmarkFor(sym: MarketSymbol, tf: Timeframe): Promise<Map<number, number> | undefined> {
  let bench: string | null = null;
  if (sym.source === "binance" && sym.symbol !== "BTCUSDT") bench = "BINANCE:BTCUSDT";
  else if (sym.source === "angel" && !/Index/.test(sym.assetClass)) bench = "INDEX:NIFTY 50";
  if (!bench) return undefined;
  try {
    const b = await resolveMarketSymbol(bench);
    const { closed } = await getCandles(b, tf, 1500);
    return new Map(closed.map((c) => [c.t, c.c]));
  } catch {
    return undefined;
  }
}

export async function predict(symbolOrId: string, tf: Timeframe): Promise<PredictionReport> {
  const sym = await resolveMarketSymbol(symbolOrId);
  const { closed, provider } = await getCandles(sym, tf, 1500);
  const id = registryIdOf(sym);
  const last = closed[closed.length - 1];
  const key = `${id}:${tf}:${last?.t}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.report;

  const reg = await getInstrument(id).catch(() => undefined);
  const currency = sym.source === "binance" ? "USDT" : "INR";
  const H = HORIZON[tf];
  const gates: Gate[] = [];
  const context: string[] = [];
  const costPct = roundTripCostPct(sym, tf);

  const instrument = {
    id,
    label: sym.label,
    symbol: sym.symbol,
    exchange: sym.exchange,
    assetClass: reg?.assetClass ?? (sym.source === "binance" ? "crypto" : /Index/.test(sym.assetClass) ? "index" : "equity"),
    currency: currency as "INR" | "USDT",
    tradable: sym.tradable,
    brokerSymbol: reg?.brokerSymbol ?? sym.symbol,
  };

  const bench = await benchmarkFor(sym, tf);
  const f = buildFeatures(closed, bench);
  const t = closed.length - 1;
  const row = f.rows[t];
  const regime = readRegime(closed, f, t);
  const fwd = forwardReturns(closed, H);
  const wf = row ? walkForward(closed, f, fwd, H) : null;

  // ---- Gates ----
  const usable = f.rows.filter(Boolean).length;
  gates.push({
    key: "history",
    severity: "block",
    passed: Boolean(row) && usable >= 400,
    title: "Enough history",
    detail: row ? `${closed.length} closed candles, ${usable} usable after indicator warm-up (needs 400).` : `Only ${closed.length} closed candles; indicators need about 210 to warm up.`,
  });
  gates.push({
    key: "validation",
    severity: "block",
    passed: Boolean(wf),
    title: "Walk-forward validation ran",
    detail: wf ? `${wf.folds.length} folds, ${wf.metrics.n} out-of-sample predictions.` : "Too few labelled samples for five purged walk-forward folds.",
  });
  const skill = wf ? wf.metrics.brierSkill > 0.002 && (wf.metrics.auc ?? 0) > 0.52 : false;
  gates.push({
    key: "skill",
    severity: "block",
    passed: skill,
    title: "Model beats the base rate out of sample",
    detail: wf
      ? `Brier skill ${(wf.metrics.brierSkill * 100).toFixed(2)}% (needs > 0.2%), AUC ${(wf.metrics.auc ?? 0).toFixed(3)} (needs > 0.52).`
      : "No out-of-sample evidence yet.",
  });

  const staleLimit = sym.source === "binance" ? 3 : 1e9; // equities pause outside sessions
  const ageBars = last ? (Date.now() - last.t) / (({ "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1D": 86_400_000 } as const)[tf]) : Infinity;
  gates.push({
    key: "fresh",
    severity: "block",
    passed: ageBars < staleLimit + 1,
    title: "Data is current",
    detail: last ? `Last closed candle opened ${new Date(last.t).toISOString().slice(0, 16).replace("T", " ")} UTC.` : "No candles.",
  });

  // Liquidity: 24h turnover for crypto; median daily traded value for equities.
  if (instrument.assetClass !== "index") {
    let turnover: number | null = null;
    if (sym.source === "binance") turnover = reg?.metrics.turnover ?? null;
    else {
      const tv = closed.slice(-60).map((c) => c.c * c.v).sort((a, b) => a - b);
      const perBar = tv[Math.floor(tv.length / 2)] ?? 0;
      const perDay = { "1m": 375, "5m": 75, "15m": 25, "1h": 7, "4h": 2, "1D": 1 }[tf];
      turnover = perBar * perDay;
    }
    const min = sym.source === "binance" ? 5_000_000 : 50_000_000;
    gates.push({
      key: "liquidity",
      severity: "block",
      passed: turnover !== null && turnover >= min,
      title: "Liquid enough",
      detail:
        turnover === null
          ? "Turnover unknown."
          : `${sym.source === "binance" ? "24h volume" : "Median daily traded value"} ${currency === "INR" ? "₹" : ""}${(turnover / (currency === "INR" ? 1e7 : 1e6)).toFixed(1)}${currency === "INR" ? " crore" : "M USDT"} (needs ${currency === "INR" ? "₹5 crore" : "5M USDT"}).`,
    });
  }
  gates.push({
    key: "volatility",
    severity: "block",
    passed: regime.volatility !== "Extreme",
    title: "Volatility inside the model's range",
    detail: `ATR% at the ${regime.volPercentile.toFixed(0)}th percentile of the last year (blocks above the 95th).`,
  });

  // ---- Probability and explanation ----
  let probabilityUp: number | null = null;
  let supporting: Evidence[] = [];
  let contradicting: Evidence[] = [];
  let agreement: number | null = null;
  let features: Record<string, number> | null = null;
  let similar: PredictionReport["validation"]["similar"];
  let expectedEdgePct: number | null = null;

  if (wf && row) {
    const ex = explain(wf.finalModel, row);
    probabilityUp = calibrate(wf.calibrator, ex.probability);
    features = Object.fromEntries(FEATURES.map((d, j) => [d.key, Math.round(row[j] * 1e4) / 1e4]));
    const ev = groupEvidence(ex.contributions, row, f, closed, t).filter((e) => Math.abs(e.contribution) > 0.005);
    const up = probabilityUp >= 0.5;
    supporting = ev.filter((e) => (e.contribution > 0) === up).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
    contradicting = ev.filter((e) => (e.contribution > 0) !== up).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
    const tot = ev.reduce((a, e) => a + Math.abs(e.contribution), 0);
    agreement = tot ? supporting.reduce((a, e) => a + Math.abs(e.contribution), 0) / tot : null;

    // How did out-of-sample predictions with a similar probability do?
    const lo = probabilityUp - 0.03;
    const hi = probabilityUp + 0.03;
    const sim = wf.oos.filter((o) => o.p >= lo && o.p <= hi);
    const hits = sim.filter((o) => (up ? o.y === 1 : o.y === 0)).length;
    const meanRet = sim.length ? sim.reduce((a, o) => a + (up ? o.fwd : -o.fwd), 0) / sim.length : null;
    similar = {
      count: sim.length,
      hitRate: sim.length ? hits / sim.length : null,
      meanReturnPct: meanRet === null ? null : (Math.exp(meanRet) - 1) * 100,
      bucket: `${(Math.max(0, lo) * 100).toFixed(0)}–${(Math.min(1, hi) * 100).toFixed(0)}% up`,
    };
    // Expected edge per trade in the call direction, before costs: from similar predictions when there
    // are enough of them, otherwise (2p − 1) × the typical absolute move.
    if (sim.length >= 30 && meanRet !== null) expectedEdgePct = (Math.exp(meanRet) - 1) * 100;
    else {
      const absMoves = wf.oos.map((o) => Math.abs(o.fwd));
      const typical = absMoves.reduce((a, b) => a + b, 0) / absMoves.length;
      expectedEdgePct = Math.abs(2 * probabilityUp - 1) * typical * 100;
    }

    const conflicting = wf.experts.filter((e) => e.current !== 0 && e.hitRate !== null && e.hitRate > 0.5 && e.z > 1.5 && (e.current > 0) !== up);
    gates.push({
      key: "conflict",
      severity: "warn",
      passed: conflicting.length === 0 && (agreement ?? 0) >= 0.55,
      title: "Evidence broadly agrees",
      detail: conflicting.length
        ? `${conflicting.map((e) => e.name).join(", ")} ${conflicting.length > 1 ? "point" : "points"} the other way and ${conflicting.length > 1 ? "have" : "has"} a positive out-of-sample record here.`
        : `${((agreement ?? 0) * 100).toFixed(0)}% of the model's evidence agrees with the direction (warns below 55%).`,
    });
  }

  gates.push({
    key: "strength",
    severity: "block",
    passed: probabilityUp !== null && Math.abs(probabilityUp - 0.5) >= CALL_MARGIN,
    title: "Signal is strong enough",
    detail:
      probabilityUp === null
        ? "No calibrated probability."
        : `Calibrated P(up) ${(probabilityUp * 100).toFixed(1)}%; a call needs ≥ ${((0.5 + CALL_MARGIN) * 100).toFixed(0)}% or ≤ ${((0.5 - CALL_MARGIN) * 100).toFixed(0)}%.`,
  });
  gates.push({
    key: "edge",
    severity: "block",
    passed: expectedEdgePct !== null && expectedEdgePct > costPct,
    title: "Expected edge covers costs",
    detail:
      expectedEdgePct === null
        ? "Edge unknown."
        : `Expected move in the call direction ${expectedEdgePct.toFixed(2)}% vs round-trip cost ${costPct.toFixed(2)}% (fees, slippage${sym.source === "angel" && tf === "1D" ? ", STT, stamp duty" : ""}).`,
  });

  const blocked = gates.filter((g) => g.severity === "block" && !g.passed);
  const decision: Decision = blocked.length || probabilityUp === null ? "NO_CALL" : probabilityUp >= 0.5 ? "LONG" : "SHORT";
  const margin = probabilityUp === null ? 0 : Math.abs(probabilityUp - 0.5);
  const atrV = f.raw.atr[t] ?? null;
  const dir = probabilityUp === null ? 0 : probabilityUp >= 0.5 ? 1 : -1;
  const price = last?.c ?? 0;

  if (reg?.metrics.fundingRate !== undefined) {
    const fr = reg.metrics.fundingRate * 100;
    context.push(`Funding ${fr >= 0 ? "+" : ""}${fr.toFixed(4)}% per 8h${Math.abs(fr) >= 0.05 ? (fr > 0 ? ": longs are paying heavily (crowded long)" : ": shorts are paying heavily (crowded short)") : ""}. Context only; not a model input.`);
  }
  if (sym.source === "angel") context.push("NSE/BSE session 09:15–15:30 IST, Mon–Fri. A daily prediction made after the close applies from the next session's open.");
  if (provider.includes("Yahoo")) context.push("Data from Yahoo Finance is delayed and unofficial; connect Angel One for broker data.");
  context.push("News and sentiment are not model inputs: no licensed news feed is configured, and unaligned headlines would add look-ahead risk.");

  const report: PredictionReport = {
    instrument,
    timeframe: tf,
    horizonBars: H,
    horizonLabel: horizonLabel(tf, H),
    modelVersion: MODEL_VERSION,
    dataVersion: `${provider.split(" ")[0].toLowerCase()}:${closed.length}@${last?.t ?? 0}`,
    provider,
    asOf: new Date().toISOString(),
    barTime: last?.t ?? 0,
    price,
    probabilityUp,
    decision,
    direction: probabilityUp === null ? null : dir > 0 ? "UP" : "DOWN",
    confidenceBand: decision === "NO_CALL" ? null : margin >= 0.1 ? "Strong" : margin >= 0.06 ? "Moderate" : "Weak",
    supporting,
    contradicting,
    agreement,
    gates,
    whyNot: blocked.map((g) => `${g.title}: ${g.detail}`),
    risk: {
      stop: atrV && dir ? price - dir * 1.5 * atrV : null,
      target: atrV && dir ? price + dir * 2 * atrV : null,
      atr: atrV,
      atrPercent: atrV ? (atrV / price) * 100 : null,
      invalidation:
        dir > 0
          ? `A close below ${fmt(price - 1.5 * (atrV ?? 0))} (1.5 ATR) or below EMA50 (${fmt(f.raw.ema50[t] ?? 0)}) invalidates the up view.`
          : dir < 0
            ? `A close above ${fmt(price + 1.5 * (atrV ?? 0))} (1.5 ATR) or above EMA50 (${fmt(f.raw.ema50[t] ?? 0)}) invalidates the down view.`
            : "No direction, nothing to invalidate.",
      roundTripCostPct: costPct,
      expectedEdgePct,
    },
    regime,
    validation: wf
      ? { available: true, metrics: wf.metrics, folds: wf.folds, byTrend: wf.byTrend, byVol: wf.byVol, similar, trainRows: wf.trainRows, featureImportance: wf.featureImportance.slice(0, 8), calibration: wf.calibration }
      : { available: false, reason: "Not enough labelled history for walk-forward validation." },
    experts: wf?.experts ?? [],
    context,
    features,
  };
  cache.set(key, { at: Date.now(), report });
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return report;
}
