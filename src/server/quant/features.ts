import { adx, atr, bollinger, donchian, ema, macd, rsi, type Candle } from "../indicators";

/**
 * Point-in-time feature engineering. Row t uses only candles 0..t, so a feature never sees the bar
 * it predicts. Values are scaled by the instrument's own recent volatility (ATR, return stdev) so
 * the same model form works for BTC, a penny stock and an index. Standardisation (mean/stdev) is
 * NOT done here: it is fitted on each training window inside walk-forward validation.
 */

export interface FeatureDef {
  key: string;
  label: string;
  group: FeatureGroup;
}

export type FeatureGroup = "Trend" | "Momentum" | "Mean reversion" | "Volatility" | "Volume" | "Breakout" | "Relative strength";

export const FEATURES: FeatureDef[] = [
  { key: "r1", label: "Last-bar return (vol-scaled)", group: "Momentum" },
  { key: "r5", label: "5-bar return (vol-scaled)", group: "Momentum" },
  { key: "r20", label: "20-bar return (vol-scaled)", group: "Momentum" },
  { key: "r60", label: "60-bar return (vol-scaled)", group: "Momentum" },
  { key: "macdH", label: "MACD histogram / ATR", group: "Momentum" },
  { key: "d20", label: "Distance from EMA20 (ATRs)", group: "Trend" },
  { key: "d50", label: "Distance from EMA50 (ATRs)", group: "Trend" },
  { key: "d200", label: "Distance from EMA200 (ATRs)", group: "Trend" },
  { key: "spread", label: "EMA20 − EMA50 (ATRs)", group: "Trend" },
  { key: "slope", label: "EMA20 slope over 5 bars (ATRs)", group: "Trend" },
  { key: "adx", label: "ADX(14) trend strength", group: "Trend" },
  { key: "di", label: "+DI − −DI", group: "Trend" },
  { key: "er", label: "Efficiency ratio (20)", group: "Trend" },
  { key: "rsi", label: "RSI(14), centred", group: "Mean reversion" },
  { key: "pctB", label: "Bollinger %B, centred", group: "Mean reversion" },
  { key: "bw", label: "Bollinger width vs 100-bar norm", group: "Volatility" },
  { key: "atrRel", label: "ATR% vs 100-bar norm", group: "Volatility" },
  { key: "vol", label: "Volume vs 20-bar average", group: "Volume" },
  { key: "donch", label: "Position in 20-bar range", group: "Breakout" },
  { key: "rs20", label: "20-bar return vs benchmark", group: "Relative strength" },
];

export interface FeatureMatrix {
  /** rows[t] is null until every indicator is warmed up. */
  rows: (number[] | null)[];
  /** Raw indicator values per bar, for evidence text. */
  raw: {
    ema20: (number | null)[];
    ema50: (number | null)[];
    ema200: (number | null)[];
    rsi: (number | null)[];
    atr: (number | null)[];
    adx: (number | null)[];
    plusDi: (number | null)[];
    minusDi: (number | null)[];
    macdHist: (number | null)[];
    pctB: (number | null)[];
    donchHi: (number | null)[];
    donchLo: (number | null)[];
    atrPct: (number | null)[];
    sigma: (number | null)[];
  };
}

const WARMUP = 210;

function rollingStd(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  for (let i = period; i < values.length; i++) {
    let m = 0;
    for (let j = i - period + 1; j <= i; j++) m += values[j];
    m /= period;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (values[j] - m) ** 2;
    out[i] = Math.sqrt(v / (period - 1));
  }
  return out;
}

const clip = (v: number, lim = 6) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);

/**
 * @param benchmark closes of a benchmark keyed by candle open time (BTC for crypto, NIFTY 50 for
 *   Indian equities); missing times give a neutral 0.
 */
export function buildFeatures(candles: Candle[], benchmark?: Map<number, number>): FeatureMatrix {
  const n = candles.length;
  const c = candles.map((x) => x.c);
  const logRet = c.map((v, i) => (i ? Math.log(v / c[i - 1]) : 0));
  const sigma = rollingStd(logRet, 20);
  const e20 = ema(c, 20);
  const e50 = ema(c, 50);
  const e200 = ema(c, 200);
  const r14 = rsi(c, 14);
  const a14 = atr(candles, 14);
  const m = macd(c);
  const bb = bollinger(c, 20, 2);
  const dx = adx(candles, 14);
  const dc = donchian(candles, 20);
  const atrPct = a14.map((a, i) => (a === null ? null : a / c[i]));
  const bwRaw = bb.upper.map((u, i) => (u === null || bb.lower[i] === null || !bb.mid[i] ? null : (u - (bb.lower[i] as number)) / (bb.mid[i] as number)));
  const pctB = bb.upper.map((u, i) => (u === null || bb.lower[i] === null || u === bb.lower[i] ? null : (c[i] - (bb.lower[i] as number)) / (u - (bb.lower[i] as number))));

  const mean = (arr: (number | null)[], i: number, p: number) => {
    let s = 0;
    let k = 0;
    for (let j = Math.max(0, i - p + 1); j <= i; j++) if (arr[j] !== null) (s += arr[j] as number), k++;
    return k ? s / k : null;
  };

  const rows: (number[] | null)[] = new Array(n).fill(null);
  for (let t = WARMUP; t < n; t++) {
    const s = sigma[t];
    const a = a14[t];
    if (!s || !a || e200[t] === null || r14[t] === null || dx.adx[t] === null || pctB[t] === null || dc.upper[t] === null) continue;
    const ret = (k: number) => Math.log(c[t] / c[t - k]) / (s * Math.sqrt(k));
    let absPath = 0;
    for (let j = t - 19; j <= t; j++) absPath += Math.abs(c[j] - c[j - 1]);
    const er = absPath > 0 ? Math.abs(c[t] - c[t - 20]) / absPath : 0;
    const bwNorm = mean(bwRaw, t, 100);
    const atrNorm = mean(atrPct, t, 100);
    let volAvg = 0;
    for (let j = t - 20; j < t; j++) volAvg += candles[j].v;
    volAvg /= 20;
    let rs = 0;
    if (benchmark) {
      const b0 = benchmark.get(candles[t - 20].t);
      const b1 = benchmark.get(candles[t].t);
      if (b0 && b1) rs = (Math.log(c[t] / c[t - 20]) - Math.log(b1 / b0)) / (s * Math.sqrt(20));
    }
    const range = (dc.upper[t] as number) - (dc.lower[t] as number);
    rows[t] = [
      clip(ret(1)),
      clip(ret(5)),
      clip(ret(20)),
      clip(ret(60)),
      clip((m.hist[t] ?? 0) / a),
      clip((c[t] - (e20[t] as number)) / a),
      clip((c[t] - (e50[t] as number)) / a),
      clip((c[t] - (e200[t] as number)) / a, 12),
      clip(((e20[t] as number) - (e50[t] as number)) / a),
      clip(((e20[t] as number) - (e20[t - 5] as number)) / a),
      (dx.adx[t] as number) / 50,
      ((dx.plusDi[t] as number) - (dx.minusDi[t] as number)) / 50,
      er,
      ((r14[t] as number) - 50) / 50,
      clip((pctB[t] as number) - 0.5, 2),
      bwNorm && bwRaw[t] ? clip(Math.log((bwRaw[t] as number) / bwNorm), 3) : 0,
      atrNorm && atrPct[t] ? clip(Math.log((atrPct[t] as number) / atrNorm), 3) : 0,
      volAvg > 0 && candles[t].v > 0 ? clip(Math.log(candles[t].v / volAvg), 4) : 0,
      range > 0 ? clip((c[t] - (dc.lower[t] as number)) / range - 0.5, 1.5) : 0,
      clip(rs),
    ];
  }
  return {
    rows,
    raw: {
      ema20: e20,
      ema50: e50,
      ema200: e200,
      rsi: r14,
      atr: a14,
      adx: dx.adx,
      plusDi: dx.plusDi,
      minusDi: dx.minusDi,
      macdHist: m.hist,
      pctB,
      donchHi: dc.upper,
      donchLo: dc.lower,
      atrPct,
      sigma,
    },
  };
}

/** Bars ahead each timeframe predicts, i.e. the label horizon. */
export const HORIZON: Record<string, number> = { "1m": 15, "5m": 12, "15m": 8, "1h": 8, "4h": 6, "1D": 5 };

/** Forward log return over h bars, or null when the future is not known yet. */
export function forwardReturns(candles: Candle[], h: number): (number | null)[] {
  return candles.map((x, t) => (t + h < candles.length ? Math.log(candles[t + h].c / x.c) : null));
}
