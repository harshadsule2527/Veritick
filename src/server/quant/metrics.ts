/**
 * Probabilistic and classification metrics for direction forecasts. Every number shown in the app
 * about model quality comes from these functions applied to out-of-sample predictions.
 */

export interface CalibrationBin {
  lo: number;
  hi: number;
  count: number;
  meanPredicted: number;
  observed: number;
}

export interface ForecastMetrics {
  n: number;
  baseRate: number; // share of outcomes that were "up"
  accuracy: number; // at the 0.5 threshold
  /** Share of predictions that cleared the call threshold, and accuracy on those. */
  coverage: number;
  callAccuracy: number | null;
  calls: number;
  precision: number | null; // of "up" calls
  recall: number | null;
  f1: number | null;
  brier: number;
  brierReference: number; // always forecasting the training base rate
  brierSkill: number; // 1 − brier / reference; > 0 means better than the base rate
  logLoss: number;
  auc: number | null;
  calibration: CalibrationBin[];
}

const clampP = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));

export function auc(probs: number[], y: number[]): number | null {
  const pos = y.filter((v) => v === 1).length;
  const neg = y.length - pos;
  if (!pos || !neg) return null;
  const idx = probs.map((p, i) => [p, y[i]] as const).sort((a, b) => a[0] - b[0]);
  // Rank-sum with average ranks for ties.
  let rankSum = 0;
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (idx[k][1] === 1) rankSum += avg;
    i = j + 1;
  }
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

export function calibrationBins(probs: number[], y: number[], bins = 10): CalibrationBin[] {
  const out: CalibrationBin[] = [];
  for (let b = 0; b < bins; b++) {
    const lo = b / bins;
    const hi = (b + 1) / bins;
    let count = 0;
    let sp = 0;
    let sy = 0;
    probs.forEach((p, i) => {
      if (p >= lo && (p < hi || (b === bins - 1 && p <= hi))) {
        count++;
        sp += p;
        sy += y[i];
      }
    });
    if (count) out.push({ lo, hi, count, meanPredicted: sp / count, observed: sy / count });
  }
  return out;
}

/**
 * @param referenceRates per-sample base rate known at prediction time (the training-window share of
 *   up moves), so the Brier reference itself has no hindsight.
 */
export function forecastMetrics(probs: number[], y: number[], referenceRates: number[], callMargin: number): ForecastMetrics {
  const n = probs.length;
  if (!n) {
    return { n: 0, baseRate: 0, accuracy: 0, coverage: 0, callAccuracy: null, calls: 0, precision: null, recall: null, f1: null, brier: 0, brierReference: 0, brierSkill: 0, logLoss: 0, auc: null, calibration: [] };
  }
  let correct = 0;
  let brier = 0;
  let ref = 0;
  let ll = 0;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let calls = 0;
  let callCorrect = 0;
  for (let i = 0; i < n; i++) {
    const p = probs[i];
    const yi = y[i];
    const pred = p >= 0.5 ? 1 : 0;
    if (pred === yi) correct++;
    if (pred === 1 && yi === 1) tp++;
    if (pred === 1 && yi === 0) fp++;
    if (pred === 0 && yi === 1) fn++;
    if (Math.abs(p - 0.5) >= callMargin) {
      calls++;
      if (pred === yi) callCorrect++;
    }
    brier += (p - yi) ** 2;
    ref += (referenceRates[i] - yi) ** 2;
    ll += -(yi * Math.log(clampP(p)) + (1 - yi) * Math.log(1 - clampP(p)));
  }
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  return {
    n,
    baseRate: y.reduce((a, b) => a + b, 0) / n,
    accuracy: correct / n,
    coverage: calls / n,
    callAccuracy: calls ? callCorrect / calls : null,
    calls,
    precision,
    recall,
    f1: precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : null,
    brier: brier / n,
    brierReference: ref / n,
    brierSkill: ref > 0 ? 1 - brier / ref : 0,
    logLoss: ll / n,
    auc: auc(probs, y),
    calibration: calibrationBins(probs, y),
  };
}

/** One-sided binomial z-score of `hits` out of `n` against a hit rate of `p0`. */
export function binomialZ(hits: number, n: number, p0: number) {
  if (!n) return 0;
  return (hits - n * p0) / Math.sqrt(n * p0 * (1 - p0));
}

// ---------- Strategy / trade metrics ----------

export interface ReturnStats {
  sharpe: number | null;
  sortino: number | null;
  maxDrawdownPercent: number;
}

/** Sharpe and Sortino from per-bar equity values, annualised with barsPerYear. */
export function equityStats(equity: number[], start: number, barsPerYear: number): ReturnStats {
  const rets = equity.map((e, i) => (i === 0 ? e / start - 1 : e / equity[i - 1] - 1));
  const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length || 1));
  const downside = Math.sqrt(rets.reduce((a, r) => a + Math.min(0, r) ** 2, 0) / (rets.length || 1));
  let peak = start;
  let maxDd = 0;
  for (const e of equity) {
    peak = Math.max(peak, e);
    maxDd = Math.max(maxDd, (peak - e) / peak);
  }
  return {
    sharpe: sd > 0 ? (mean / sd) * Math.sqrt(barsPerYear) : null,
    sortino: downside > 0 ? (mean / downside) * Math.sqrt(barsPerYear) : null,
    maxDrawdownPercent: maxDd * 100,
  };
}
