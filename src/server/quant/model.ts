/**
 * L2-regularised logistic regression fitted by iteratively reweighted least squares, plus Platt
 * scaling for probability calibration. Chosen over gradient boosting or deep nets on purpose: with
 * a few hundred to a few thousand noisy, overlapping samples per instrument, a linear model is far
 * less prone to overfitting, trains in milliseconds inside every walk-forward fold, and its output
 * decomposes exactly into per-feature contributions (linear SHAP), so explanations cannot drift
 * from the model.
 */

export interface Scaler {
  mean: number[];
  std: number[];
}

export function fitScaler(rows: number[][]): Scaler {
  const d = rows[0].length;
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (const r of rows) for (let j = 0; j < d; j++) mean[j] += r[j];
  for (let j = 0; j < d; j++) mean[j] /= rows.length;
  for (const r of rows) for (let j = 0; j < d; j++) std[j] += (r[j] - mean[j]) ** 2;
  for (let j = 0; j < d; j++) std[j] = Math.sqrt(std[j] / Math.max(1, rows.length - 1)) || 1;
  return { mean, std };
}

export const scale = (s: Scaler, r: number[]) => r.map((v, j) => (v - s.mean[j]) / s.std[j]);

export const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
export const logit = (p: number) => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(q / (1 - q));
};

/** Solves A x = b for a symmetric positive-definite A (Cholesky). */
function solveSpd(A: number[][], b: number[]): number[] {
  const n = b.length;
  const L = A.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  }
  const y = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

export interface LogisticModel {
  intercept: number;
  coef: number[];
  scaler: Scaler;
}

/**
 * @param X raw feature rows (standardised internally with statistics from these rows only)
 * @param y labels in {0, 1}
 * @param lambda ridge penalty on the coefficients (not the intercept)
 */
export function fitLogistic(X: number[][], y: number[], lambda = 4): LogisticModel {
  const scaler = fitScaler(X);
  const Z = X.map((r) => [1, ...scale(scaler, r)]);
  const d = Z[0].length;
  let w = new Array(d).fill(0);
  const base = y.reduce((a, b) => a + b, 0) / y.length;
  w[0] = logit(Math.min(0.99, Math.max(0.01, base)));
  for (let iter = 0; iter < 25; iter++) {
    const H = Array.from({ length: d }, () => new Array(d).fill(0));
    const g = new Array(d).fill(0);
    for (let i = 0; i < Z.length; i++) {
      const zi = Z[i];
      let eta = 0;
      for (let j = 0; j < d; j++) eta += w[j] * zi[j];
      const p = sigmoid(eta);
      const wi = Math.max(p * (1 - p), 1e-6);
      const r = y[i] - p;
      for (let j = 0; j < d; j++) {
        g[j] += r * zi[j];
        const a = wi * zi[j];
        for (let k = 0; k <= j; k++) H[j][k] += a * zi[k];
      }
    }
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < j; k++) H[k][j] = H[j][k];
      if (j > 0) {
        H[j][j] += lambda;
        g[j] -= lambda * w[j];
      }
    }
    const step = solveSpd(H, g);
    let maxStep = 0;
    w = w.map((v, j) => {
      maxStep = Math.max(maxStep, Math.abs(step[j]));
      return v + step[j];
    });
    if (maxStep < 1e-6) break;
  }
  return { intercept: w[0], coef: w.slice(1), scaler };
}

/** Logit and per-feature contributions (coef × standardised value; they sum to logit − intercept). */
export function explain(model: LogisticModel, row: number[]) {
  const z = scale(model.scaler, row);
  const contributions = z.map((v, j) => model.coef[j] * v);
  const eta = model.intercept + contributions.reduce((a, b) => a + b, 0);
  return { logit: eta, probability: sigmoid(eta), contributions };
}

export const predictProba = (model: LogisticModel, row: number[]) => explain(model, row).probability;

/** Platt scaling: p_cal = sigmoid(a · logit(p) + b), fitted on out-of-sample predictions. */
export interface Calibrator {
  a: number;
  b: number;
}

export const IDENTITY_CALIBRATOR: Calibrator = { a: 1, b: 0 };

export function fitPlatt(probs: number[], y: number[]): Calibrator {
  if (probs.length < 50) return IDENTITY_CALIBRATOR;
  const m = fitLogistic(
    probs.map((p) => [logit(p)]),
    y,
    0.5
  );
  // Undo the internal standardisation to express the map on the raw logit.
  const a = m.coef[0] / m.scaler.std[0];
  const b = m.intercept - a * m.scaler.mean[0];
  // A negative slope would invert the model; refuse it and keep the raw probabilities.
  return a > 0 ? { a, b } : IDENTITY_CALIBRATOR;
}

export const calibrate = (c: Calibrator, p: number) => sigmoid(c.a * logit(p) + c.b);
