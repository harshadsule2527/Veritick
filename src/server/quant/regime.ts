import type { Candle } from "../indicators";
import type { FeatureMatrix } from "./features";

/**
 * Market regime, from trailing data only.
 *  - Trend: EMA alignment + ADX + efficiency ratio (deterministic, explainable thresholds).
 *  - Volatility: today's ATR% as a percentile of its own trailing year.
 *  - A two-state Gaussian hidden Markov model on returns gives P(turbulent state). It is fitted on
 *    the history up to now and read with the forward filter (never the smoother), so the current
 *    probability does not use any bar after the one it describes. It describes "now" and is not
 *    used as a model feature, because refitting it inside each walk-forward fold is not worth the cost.
 */

export type TrendRegime = "Strong uptrend" | "Uptrend" | "Range" | "Downtrend" | "Strong downtrend";
export type VolRegime = "Calm" | "Normal" | "Elevated" | "Extreme";

export interface RegimeReading {
  trend: TrendRegime;
  volatility: VolRegime;
  volPercentile: number; // 0–100
  adx: number;
  efficiency: number;
  turbulentProbability: number | null; // HMM, 0–1
  label: string;
  notes: string[];
}

export function trendRegimeAt(f: FeatureMatrix, closes: number[], t: number): TrendRegime {
  const e20 = f.raw.ema20[t];
  const e50 = f.raw.ema50[t];
  const e200 = f.raw.ema200[t];
  const a = f.raw.adx[t] ?? 0;
  const c = closes[t];
  if (e20 === null || e50 === null || e200 === null) return "Range";
  const up = c > e50 && e20 > e50;
  const down = c < e50 && e20 < e50;
  if (up && a >= 25 && c > e200) return "Strong uptrend";
  if (down && a >= 25 && c < e200) return "Strong downtrend";
  if (up && a >= 18) return "Uptrend";
  if (down && a >= 18) return "Downtrend";
  return "Range";
}

export function volPercentileAt(f: FeatureMatrix, t: number, lookback = 250): number {
  const cur = f.raw.atrPct[t];
  if (cur === null) return 50;
  let below = 0;
  let total = 0;
  for (let j = Math.max(0, t - lookback); j < t; j++) {
    const v = f.raw.atrPct[j];
    if (v === null) continue;
    total++;
    if (v < cur) below++;
  }
  return total ? (below / total) * 100 : 50;
}

export const volRegimeOf = (pct: number): VolRegime => (pct >= 95 ? "Extreme" : pct >= 75 ? "Elevated" : pct <= 20 ? "Calm" : "Normal");

/** Two-state Gaussian HMM via Baum-Welch; returns the filtered probability of the high-variance state at the last bar. */
export function hmmTurbulence(returns: number[], iterations = 30): number | null {
  const x = returns.filter((r) => Number.isFinite(r));
  const n = x.length;
  if (n < 200) return null;
  const mean = x.reduce((a, b) => a + b, 0) / n;
  const variance = x.reduce((a, r) => a + (r - mean) ** 2, 0) / n;
  if (!(variance > 0)) return null;
  let mu = [mean, mean];
  let v = [variance * 0.5, variance * 2.5];
  let A = [
    [0.97, 0.03],
    [0.06, 0.94],
  ];
  let pi = [0.6, 0.4];
  const dens = (r: number, k: number) => Math.exp(-((r - mu[k]) ** 2) / (2 * v[k])) / Math.sqrt(2 * Math.PI * v[k]) + 1e-300;

  let alpha: number[][] = [];
  for (let it = 0; it < iterations; it++) {
    // Scaled forward pass
    alpha = new Array(n);
    const cs = new Array(n);
    for (let t = 0; t < n; t++) {
      const a0 = t === 0 ? pi[0] * dens(x[0], 0) : (alpha[t - 1][0] * A[0][0] + alpha[t - 1][1] * A[1][0]) * dens(x[t], 0);
      const a1 = t === 0 ? pi[1] * dens(x[0], 1) : (alpha[t - 1][0] * A[0][1] + alpha[t - 1][1] * A[1][1]) * dens(x[t], 1);
      const s = a0 + a1;
      cs[t] = s;
      alpha[t] = [a0 / s, a1 / s];
    }
    // Scaled backward pass
    const beta: number[][] = new Array(n);
    beta[n - 1] = [1, 1];
    for (let t = n - 2; t >= 0; t--) {
      const b0 = A[0][0] * dens(x[t + 1], 0) * beta[t + 1][0] + A[0][1] * dens(x[t + 1], 1) * beta[t + 1][1];
      const b1 = A[1][0] * dens(x[t + 1], 0) * beta[t + 1][0] + A[1][1] * dens(x[t + 1], 1) * beta[t + 1][1];
      beta[t] = [b0 / cs[t + 1], b1 / cs[t + 1]];
    }
    const gamma = alpha.map((a, t) => {
      const g0 = a[0] * beta[t][0];
      const g1 = a[1] * beta[t][1];
      const s = g0 + g1;
      return [g0 / s, g1 / s];
    });
    const xi = [
      [0, 0],
      [0, 0],
    ];
    for (let t = 0; t < n - 1; t++) {
      let s = 0;
      const m: number[][] = [
        [0, 0],
        [0, 0],
      ];
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          m[i][j] = alpha[t][i] * A[i][j] * dens(x[t + 1], j) * beta[t + 1][j];
          s += m[i][j];
        }
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) xi[i][j] += m[i][j] / s;
    }
    const gSum = [0, 0];
    const gSumNoLast = [0, 0];
    gamma.forEach((g, t) => {
      gSum[0] += g[0];
      gSum[1] += g[1];
      if (t < n - 1) {
        gSumNoLast[0] += g[0];
        gSumNoLast[1] += g[1];
      }
    });
    pi = gamma[0];
    A = [0, 1].map((i) => [xi[i][0] / gSumNoLast[i], xi[i][1] / gSumNoLast[i]]);
    mu = [0, 1].map((k) => gamma.reduce((a, g, t) => a + g[k] * x[t], 0) / gSum[k]);
    v = [0, 1].map((k) => Math.max(gamma.reduce((a, g, t) => a + g[k] * (x[t] - mu[k]) ** 2, 0) / gSum[k], variance * 1e-3));
  }
  const hi = v[1] >= v[0] ? 1 : 0;
  return alpha[n - 1][hi];
}

export function readRegime(candles: Candle[], f: FeatureMatrix, t = candles.length - 1): RegimeReading {
  const closes = candles.map((c) => c.c);
  const trend = trendRegimeAt(f, closes, t);
  const pct = volPercentileAt(f, t);
  const vol = volRegimeOf(pct);
  const rets = closes.slice(Math.max(1, t - 999), t + 1).map((c, i, a) => (i ? Math.log(c / a[i - 1]) : NaN)).slice(1);
  const turb = hmmTurbulence(rets);
  const adxV = f.raw.adx[t] ?? 0;
  let er = 0;
  if (t >= 20) {
    let path = 0;
    for (let j = t - 19; j <= t; j++) path += Math.abs(closes[j] - closes[j - 1]);
    er = path > 0 ? Math.abs(closes[t] - closes[t - 20]) / path : 0;
  }
  const notes: string[] = [];
  notes.push(`ADX ${adxV.toFixed(0)} (${adxV >= 25 ? "trending" : adxV >= 18 ? "weak trend" : "no clear trend"}), efficiency ratio ${er.toFixed(2)}.`);
  notes.push(`Volatility is at the ${pct.toFixed(0)}th percentile of the trailing ${Math.min(250, t)} bars.`);
  if (turb !== null) notes.push(`Hidden-Markov turbulence probability ${(turb * 100).toFixed(0)}% (two-state model on returns, forward-filtered).`);
  return { trend, volatility: vol, volPercentile: pct, adx: adxV, efficiency: er, turbulentProbability: turb, label: `${trend}, ${vol.toLowerCase()} volatility`, notes };
}
