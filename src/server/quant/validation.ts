import type { Candle } from "../indicators";
import { FEATURES, type FeatureMatrix } from "./features";
import { calibrate, explain, fitLogistic, fitPlatt, IDENTITY_CALIBRATOR, type Calibrator, type LogisticModel } from "./model";
import { binomialZ, forecastMetrics, type ForecastMetrics } from "./metrics";
import { trendRegimeAt, volPercentileAt, volRegimeOf } from "./regime";

/**
 * Expanding-window walk-forward validation with purging and an embargo.
 *
 *   |------ train ------|purge+embargo|-- test fold k --|
 *
 * Labels look H bars ahead, so a training row near the test window would share future bars with
 * test rows. Every training row t must satisfy t + H + embargo < first test bar. Standardisation
 * and the model are refitted per fold on the training rows only, and the Platt calibrator applied
 * to fold k is fitted only on predictions from folds before k. The reported metrics are therefore
 * computed from predictions that never saw their own outcomes.
 */

export interface OosPoint {
  t: number;
  time: number;
  p: number; // probability of an up move (calibrated when calibration helped)
  pPlatt: number;
  y: number;
  fwd: number; // forward log return over the horizon
  trend: string;
  vol: string;
}

export interface ExpertRecord {
  key: string;
  name: string;
  description: string;
  active: number; // OOS bars where the rule had an opinion
  hitRate: number | null;
  meanReturnPct: number | null; // mean forward return in the rule's direction
  z: number; // binomial z-score of the hit rate against 50%
  current: -1 | 0 | 1;
  currentNote: string;
}

export interface WalkForwardResult {
  folds: { trainEnd: number; testStart: number; testEnd: number; trainRows: number; testRows: number }[];
  oos: OosPoint[];
  metrics: ForecastMetrics;
  byTrend: Record<string, ForecastMetrics>;
  byVol: Record<string, ForecastMetrics>;
  experts: ExpertRecord[];
  finalModel: LogisticModel;
  calibrator: Calibrator;
  calibration: "platt" | "none";
  trainRows: number;
  featureImportance: { key: string; label: string; group: string; coef: number }[];
}

export const CALL_MARGIN = 0.04;

type Rule = { key: string; name: string; description: string; vote: (f: FeatureMatrix, c: Candle[], t: number) => -1 | 0 | 1; note: (f: FeatureMatrix, c: Candle[], t: number) => string };

const fx = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "n/a" : v.toFixed(d));

/** Independent, classic rules. They are evaluated on the same out-of-sample bars as the model. */
export const RULES: Rule[] = [
  {
    key: "trend",
    name: "Trend following",
    description: "Long when EMA20 > EMA50 with ADX ≥ 18, short when below; silent otherwise.",
    vote: (f, _c, t) => {
      const a = f.raw.adx[t] ?? 0;
      const e20 = f.raw.ema20[t];
      const e50 = f.raw.ema50[t];
      if (e20 === null || e50 === null || a < 18) return 0;
      return e20 > e50 ? 1 : -1;
    },
    note: (f, _c, t) => `EMA20 ${fx(f.raw.ema20[t])} vs EMA50 ${fx(f.raw.ema50[t])}, ADX ${fx(f.raw.adx[t], 0)}`,
  },
  {
    key: "momentum",
    name: "Time-series momentum",
    description: "Follows the sign of the volatility-scaled 20-bar return when it exceeds 0.5σ.",
    vote: (f, _c, t) => {
      const r = f.rows[t]?.[2] ?? 0;
      return r > 0.5 ? 1 : r < -0.5 ? -1 : 0;
    },
    note: (f, _c, t) => `20-bar return ${fx(f.rows[t]?.[2])}σ`,
  },
  {
    key: "meanrev",
    name: "Mean reversion",
    description: "Fades stretched prices: long when RSI < 30 or below the lower Bollinger band, short when RSI > 70 or above the upper band.",
    vote: (f, _c, t) => {
      const r = f.raw.rsi[t] ?? 50;
      const b = f.raw.pctB[t] ?? 0.5;
      if (r > 70 || b > 1) return -1;
      if (r < 30 || b < 0) return 1;
      return 0;
    },
    note: (f, _c, t) => `RSI ${fx(f.raw.rsi[t], 1)}, Bollinger %B ${fx(f.raw.pctB[t])}`,
  },
  {
    key: "breakout",
    name: "Range breakout",
    description: "Long on a close above the prior 20-bar high, short on a close below the 20-bar low.",
    vote: (f, c, t) => {
      const hi = f.raw.donchHi[t];
      const lo = f.raw.donchLo[t];
      if (hi === null || lo === null) return 0;
      return c[t].c > hi ? 1 : c[t].c < lo ? -1 : 0;
    },
    note: (f, c, t) => `Close ${fx(c[t].c)} vs 20-bar range ${fx(f.raw.donchLo[t])} – ${fx(f.raw.donchHi[t])}`,
  },
];

export function walkForward(candles: Candle[], f: FeatureMatrix, fwd: (number | null)[], horizon: number, folds = 5, lambda?: number): WalkForwardResult | null {
  const closes = candles.map((c) => c.c);
  const samples: number[] = [];
  for (let t = 0; t < candles.length; t++) if (f.rows[t] && fwd[t] !== null && fwd[t] !== 0) samples.push(t);
  const n = samples.length;
  const minTrain = Math.max(250, Math.floor(n * 0.4));
  if (n < minTrain + 100) return null;

  const embargo = horizon;
  const testSize = Math.floor((n - minTrain) / folds);
  const oos: OosPoint[] = [];
  const rawOos: { p: number; y: number }[] = [];
  const refRates: number[] = [];
  const foldInfo: WalkForwardResult["folds"] = [];

  for (let k = 0; k < folds; k++) {
    const s = minTrain + k * testSize;
    const e = k === folds - 1 ? n : s + testSize;
    const testStartT = samples[s];
    const trainIdx = samples.filter((t) => t + horizon + embargo < testStartT);
    if (trainIdx.length < 150) continue;
    const X = trainIdx.map((t) => f.rows[t] as number[]);
    const y: number[] = trainIdx.map((t) => ((fwd[t] as number) > 0 ? 1 : 0));
    const model = fitLogistic(X, y, lambda ?? ridgeFor(X.length));
    // Nested Platt candidate: fitted only on earlier folds' raw predictions.
    const cal = rawOos.length >= 50 ? fitPlatt(rawOos.map((r) => r.p), rawOos.map((r) => r.y)) : IDENTITY_CALIBRATOR;
    const base = y.reduce((a, b) => a + b, 0) / y.length;
    const foldRaw: { p: number; y: number }[] = [];
    for (let i = s; i < e; i++) {
      const t = samples[i];
      const raw = explain(model, f.rows[t] as number[]).probability;
      const yi = (fwd[t] as number) > 0 ? 1 : 0;
      foldRaw.push({ p: raw, y: yi });
      oos.push({
        t,
        time: candles[t].t,
        p: raw,
        pPlatt: calibrate(cal, raw),
        y: yi,
        fwd: fwd[t] as number,
        trend: trendRegimeAt(f, closes, t),
        vol: volRegimeOf(volPercentileAt(f, t)),
      });
      refRates.push(base);
    }
    rawOos.push(...foldRaw);
    foldInfo.push({ trainEnd: candles[trainIdx[trainIdx.length - 1]].t, testStart: candles[testStartT].t, testEnd: candles[samples[e - 1]].t, trainRows: trainIdx.length, testRows: e - s });
  }
  if (oos.length < 100) return null;

  // Calibration choice. Strong ridge shrinkage already keeps probabilities near the base rate, and in
  // testing Platt scaling usually made out-of-sample Brier worse (base rates drift between folds).
  // Platt is used only if its nested out-of-sample Brier is at least 1% better than the raw one.
  const brierOf = (key: "p" | "pPlatt") => oos.reduce((a, o) => a + (o[key] - o.y) ** 2, 0) / oos.length;
  const usePlatt = brierOf("pPlatt") < brierOf("p") * 0.99;
  if (usePlatt) for (const o of oos) o.p = o.pPlatt;

  const metrics = forecastMetrics(oos.map((o) => o.p), oos.map((o) => o.y), refRates, CALL_MARGIN);
  const group = (key: "trend" | "vol") => {
    const out: Record<string, ForecastMetrics> = {};
    const keys = [...new Set(oos.map((o) => o[key]))];
    for (const g of keys) {
      const idx = oos.map((o, i) => (o[key] === g ? i : -1)).filter((i) => i >= 0);
      if (idx.length >= 20) out[g] = forecastMetrics(idx.map((i) => oos[i].p), idx.map((i) => oos[i].y), idx.map((i) => refRates[i]), CALL_MARGIN);
    }
    return out;
  };

  const lastT = candles.length - 1;
  const experts: ExpertRecord[] = RULES.map((r) => {
    let active = 0;
    let hits = 0;
    let retSum = 0;
    for (const o of oos) {
      const v = r.vote(f, candles, o.t);
      if (!v) continue;
      active++;
      if ((v > 0 && o.fwd > 0) || (v < 0 && o.fwd < 0)) hits++;
      retSum += v * o.fwd;
    }
    const liveT = f.rows[lastT] ? lastT : lastT - 1;
    return {
      key: r.key,
      name: r.name,
      description: r.description,
      active,
      hitRate: active ? hits / active : null,
      meanReturnPct: active ? ((Math.exp(retSum / active) - 1) * 100) : null,
      z: binomialZ(hits, active, 0.5),
      current: r.vote(f, candles, liveT),
      currentNote: r.note(f, candles, liveT),
    };
  });

  // Production model: every labelled row; calibrator: every out-of-sample prediction.
  const finalModel = fitLogistic(samples.map((t) => f.rows[t] as number[]), samples.map((t) => ((fwd[t] as number) > 0 ? 1 : 0)), lambda ?? ridgeFor(samples.length));
  const calibrator = usePlatt ? fitPlatt(rawOos.map((r) => r.p), rawOos.map((r) => r.y)) : IDENTITY_CALIBRATOR;

  return {
    folds: foldInfo,
    oos,
    metrics,
    byTrend: group("trend"),
    byVol: group("vol"),
    experts,
    finalModel,
    calibrator,
    calibration: usePlatt ? "platt" : "none",
    trainRows: n,
    featureImportance: FEATURES.map((d, j) => ({ key: d.key, label: d.label, group: d.group, coef: finalModel.coef[j] })).sort((a, b) => Math.abs(b.coef) - Math.abs(a.coef)),
  };
}

/** Ridge penalty grows with the sample count so coefficients stay shrunk toward the base rate. */
export const ridgeFor = (n: number) => Math.max(200, n);
