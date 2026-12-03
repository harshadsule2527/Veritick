import { createHash } from "crypto";
import type { Timeframe } from "../../data/watchlist";
import type { Candle } from "../indicators";
import { barsPerYear, getCandles, resolveMarketSymbol } from "../marketData";
import { log } from "../http";
import { allRegistryInstruments } from "../registry";
import { delistedPerpetuals } from "../registry/crypto";
import { BinanceLiveEngine } from "../liveBrokerEngine";
import { buildFeatures, FEATURES, forwardReturns, HORIZON, type FeatureGroup } from "./features";
import { explain, fitLogistic } from "./model";
import { auc } from "./metrics";
import { horizonLabel, roundTripCostPct } from "./engine";
import { mapLimit, universeIds, UNIVERSES, type Universe } from "./scanner";
import { ridgeFor } from "./validation";
import { recordRankSnapshot } from "./rankLedger";

/**
 * Cross-sectional ranking: one pooled model per universe and timeframe that answers "which of these
 * instruments is more likely to beat the others over the next H bars?" instead of "will this one go
 * up?". Removing the common market move from the label is the point: a single instrument's direction
 * is close to a coin flip, while relative performance has a long research record (momentum, trend,
 * low volatility) and the model gets N instruments' worth of samples per bar instead of one.
 *
 *   features  each instrument's point-in-time feature row, rank-transformed across the instruments
 *             present on the same bar (so a value means "top of the universe", not a raw level)
 *   label     1 if the instrument's forward H-bar log return beats the universe median on that bar
 *   model     the same L2 logistic regression as the single-instrument engine, fitted on the stacked
 *             panel of (bar, instrument) rows
 *   validation expanding walk-forward over bars with a purge + embargo of H bars, so no training
 *             label overlaps a test label
 *
 * Every figure the page shows about skill (rank IC, quantile spreads, the long-short and long-only
 * portfolios after costs) comes from out-of-sample folds. When skill is not established the ranking
 * is still shown, labelled as descriptive, never as a signal.
 */

// rs20 (return vs benchmark) is a constant 0 without a benchmark and is redundant cross-sectionally
// with the 20-bar return rank, so the ranker uses every other feature.
const RANK_FEATURE_IDX = FEATURES.map((_, j) => j).filter((j) => FEATURES[j].key !== "rs20");
export const RANK_FEATURES = RANK_FEATURE_IDX.map((j) => FEATURES[j]);

export const RANK_MODEL_VERSION = `xs-logit-1.0+${createHash("sha1").update(RANK_FEATURES.map((f) => f.key).join(",")).digest("hex").slice(0, 6)}`;

export const RANK_UNIVERSES = (Object.keys(UNIVERSES) as Universe[]).filter((u) => u !== "watchlist");
export const RANK_TIMEFRAMES: Timeframe[] = ["1h", "4h", "1D"];

const TF_MS: Record<string, number> = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1D": 86_400_000 };

/** Minimum instruments on a bar for it to be used (ranks over 3 names mean little). */
export const MIN_NAMES = 8;
/** Training rows above this are thinned by taking every k-th bar, to keep each fit under a second. */
const MAX_TRAIN_ROWS = 24_000;

export interface PanelSeries {
  id: string;
  candles: Candle[];
  /** The contract was delisted: its last candle is its final price, used to close open labels. */
  delisted?: boolean;
}

/** Choose the universe on each bar from what was known then, instead of using today's membership. */
export interface PointInTime {
  size: number; // instruments kept per bar
  lookback: number; // bars of trailing turnover (volume × close) used to pick them
}

export interface RankGate {
  key: string;
  title: string;
  passed: boolean;
  detail: string;
}

export interface RankRow {
  id: string;
  rank: number; // 1 = most likely to outperform
  bucket: number; // 1 = top quantile
  score: number; // model probability of beating the universe median over the horizon
  drivers: { group: FeatureGroup; contribution: number }[]; // largest |contribution| first
  last: number;
  change20: number | null; // % over 20 bars
  barTime: number;
}

export interface PortfolioStats {
  periods: number;
  meanPct: number; // mean net return per rebalance, %
  annualPct: number | null;
  sharpe: number | null;
  hitRate: number;
  maxDrawdownPct: number;
  avgTurnover: number; // share of the leg(s) replaced per rebalance
  equity: { t: number; equity: number }[];
}

export interface RankValidation {
  folds: number;
  testBars: number;
  trainRows: number;
  meanNames: number;
  meanIc: number;
  icStd: number;
  icT: number; // overlap-adjusted t-statistic of the mean IC
  icHitRate: number; // share of test bars with IC > 0
  auc: number | null;
  buckets: { bucket: number; label: string; meanExcessPct: number; count: number }[];
  monotonicity: number; // Spearman of bucket order vs bucket mean excess return (1 = perfectly ordered)
  costPct: number; // round-trip cost assumed per replaced position
  longShort: PortfolioStats;
  longOnly: PortfolioStats; // top bucket minus the equal-weight universe
  importance: { key: string; label: string; group: FeatureGroup; coef: number }[];
  /** Mean IC over consecutive slices of the test period: skill that comes and goes is visible here. */
  icByPeriod: { from: number; to: number; meanIc: number; bars: number }[];
  recentIc: { meanIc: number; t: number; bars: number };
}

export interface PanelResult {
  status: "EDGE" | "NO_EDGE" | "INSUFFICIENT";
  membership: {
    pool: number; // series supplied
    poolDelisted: number;
    pointInTime: PointInTime | null;
    everRanked: number; // distinct instruments that were in the universe on at least one bar
    delistedEverRanked: number;
  };
  gates: RankGate[];
  rows: RankRow[];
  scoringTime: number | null;
  validation: RankValidation | null;
}

// ---------- small statistics helpers ----------

/** Average ranks scaled to [-0.5, 0.5]; ties share their mean rank. */
export function rankTransform(values: number[]): number[] {
  const m = values.length;
  if (m === 1) return [0];
  const idx = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(m);
  let i = 0;
  while (i < m) {
    let j = i;
    while (j + 1 < m && idx[j + 1][0] === idx[i][0]) j++;
    const r = (i + j) / 2;
    for (let k = i; k <= j; k++) out[idx[k][1]] = r / (m - 1) - 0.5;
    i = j + 1;
  }
  return out;
}

const pearson = (a: number[], b: number[]) => {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
};

/** Spearman rank correlation. */
export const spearman = (a: number[], b: number[]) => pearson(rankTransform(a), rankTransform(b));

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const std = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, v) => a + (v - m) ** 2, 0) / (xs.length - 1));
};

// ---------- the panel ----------

interface Cell {
  inst: number;
  t: number; // candle index within its series
  raw: number[];
  x: number[]; // cross-sectionally ranked features
  fwd: number | null;
  excess: number | null;
}

interface Bar {
  key: number;
  time: number;
  cells: Cell[];
}

/** Features warm up over about 210 bars; a series is not eligible for the universe before that. */
const ELIGIBLE_AFTER = 210;

/**
 * Point-in-time membership: on each bar, the `size` eligible series with the highest trailing
 * turnover over the previous `lookback` bars (inclusive of the bar itself, which has closed).
 */
export function pointInTimeMembers(series: PanelSeries[], tf: Timeframe, pit: PointInTime): Map<number, Set<number>> {
  const ms = TF_MS[tf];
  const byKey = new Map<number, { inst: number; tv: number }[]>();
  series.forEach((s, inst) => {
    let sum = 0;
    const c = s.candles;
    for (let t = 0; t < c.length; t++) {
      sum += c[t].v * c[t].c;
      if (t >= pit.lookback) sum -= c[t - pit.lookback].v * c[t - pit.lookback].c;
      if (t < Math.max(ELIGIBLE_AFTER, pit.lookback)) continue;
      const key = Math.floor(c[t].t / ms);
      let list = byKey.get(key);
      if (!list) byKey.set(key, (list = []));
      list.push({ inst, tv: sum });
    }
  });
  const out = new Map<number, Set<number>>();
  for (const [key, list] of byKey) out.set(key, new Set(list.sort((a, b) => b.tv - a.tv).slice(0, pit.size).map((x) => x.inst)));
  return out;
}

function buildPanel(series: PanelSeries[], tf: Timeframe, H: number, pit?: PointInTime): Bar[] {
  const ms = TF_MS[tf];
  const byKey = new Map<number, Bar>();
  const members = pit ? pointInTimeMembers(series, tf, pit) : null;
  series.forEach((s, inst) => {
    const f = buildFeatures(s.candles);
    const fwd = forwardReturns(s.candles, H);
    // A delisted contract's open label is closed at its final price rather than dropped, so the
    // crash into a delisting counts against whatever ranked it.
    if (s.delisted) {
      const last = s.candles.length - 1;
      for (let t = Math.max(0, last - H + 1); t < last; t++) fwd[t] = Math.log(s.candles[last].c / s.candles[t].c);
    }
    for (let t = 0; t < s.candles.length; t++) {
      const row = f.rows[t];
      if (!row) continue;
      if (members && !members.get(Math.floor(s.candles[t].t / ms))?.has(inst)) continue;
      // Bucket by bar so instruments whose bars open at slightly different times (e.g. 09:15 vs
      // 09:00 IST hourly) line up; the first instrument's open time names the bar.
      const key = Math.floor(s.candles[t].t / ms);
      let bar = byKey.get(key);
      if (!bar) byKey.set(key, (bar = { key, time: s.candles[t].t, cells: [] }));
      bar.cells.push({ inst, t, raw: RANK_FEATURE_IDX.map((j) => row[j]), x: [], fwd: fwd[t], excess: null });
    }
  });
  const bars = [...byKey.values()].filter((b) => b.cells.length >= MIN_NAMES).sort((a, b) => a.key - b.key);
  for (const bar of bars) {
    const d = RANK_FEATURE_IDX.length;
    const ranked: number[][] = [];
    for (let j = 0; j < d; j++) ranked.push(rankTransform(bar.cells.map((c) => c.raw[j])));
    bar.cells.forEach((c, i) => (c.x = ranked.map((col) => col[i])));
    const known = bar.cells.filter((c) => c.fwd !== null);
    // A bar is labelled only when (almost) every name's future is known, so the median is fair.
    if (known.length >= MIN_NAMES && known.length >= bar.cells.length * 0.8) {
      const med = median(known.map((c) => c.fwd as number));
      for (const c of known) c.excess = (c.fwd as number) - med;
    }
  }
  return bars;
}

const labelled = (b: Bar) => b.cells.some((c) => c.excess !== null);
const trainCells = (b: Bar) => b.cells.filter((c) => c.excess !== null && c.excess !== 0);

function fitOn(bars: Bar[]) {
  const total = bars.reduce((a, b) => a + b.cells.length, 0);
  const stride = Math.max(1, Math.ceil(total / MAX_TRAIN_ROWS));
  const X: number[][] = [];
  const y: number[] = [];
  for (let i = bars.length - 1; i >= 0; i -= stride) {
    for (const c of trainCells(bars[i])) {
      X.push(c.x);
      y.push((c.excess as number) > 0 ? 1 : 0);
    }
  }
  return { model: fitLogistic(X, y, ridgeFor(X.length)), rows: X.length };
}

const groupDrivers = (contribs: number[]) => {
  const by = new Map<FeatureGroup, number>();
  RANK_FEATURES.forEach((f, j) => by.set(f.group, (by.get(f.group) ?? 0) + contribs[j]));
  return [...by].map(([group, contribution]) => ({ group, contribution })).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
};

const bucketCount = (m: number) => (m >= 10 ? 5 : 3);
const bucketOf = (rankIdx: number, m: number, q: number) => Math.min(q, Math.floor((rankIdx * q) / m) + 1);
const BUCKET_LABEL = (b: number, q: number) => (b === 1 ? "Top" : b === q ? "Bottom" : `${b}`);

function portfolio(periods: { t: number; gross: number; turnover: number }[], costPct: number, ppy: number, holdMs: number): PortfolioStats {
  const net = periods.map((p) => p.gross - p.turnover * (costPct / 100));
  let eq = 1;
  let peak = 1;
  let maxDd = 0;
  const equity: { t: number; equity: number }[] = periods.length ? [{ t: periods[0].t, equity: 1 }] : [];
  net.forEach((r, i) => {
    eq *= 1 + r;
    peak = Math.max(peak, eq);
    maxDd = Math.max(maxDd, (peak - eq) / peak);
    // The point is plotted at the end of the holding period, i.e. the next rebalance.
    equity.push({ t: periods[i + 1]?.t ?? periods[i].t + holdMs, equity: eq });
  });
  const sd = std(net);
  return {
    periods: net.length,
    meanPct: mean(net) * 100,
    annualPct: net.length >= 4 && eq > 0 ? (Math.pow(eq, ppy / net.length) - 1) * 100 : null,
    sharpe: sd > 0 ? (mean(net) / sd) * Math.sqrt(ppy) : null,
    hitRate: net.length ? net.filter((r) => r > 0).length / net.length : 0,
    maxDrawdownPct: maxDd * 100,
    avgTurnover: mean(periods.map((p) => p.turnover)),
    equity,
  };
}

/**
 * The pure core: candles in, validated ranking out. No network, so it is unit-tested directly.
 * @param costPct round-trip cost per replaced position, in %
 * @param bpy bars per year, for annualising
 */
export function rankPanel(series: PanelSeries[], tf: Timeframe, opts: { costPct: number; bpy: number; folds?: number; pointInTime?: PointInTime }): PanelResult {
  const H = HORIZON[tf];
  const gates: RankGate[] = [];
  gates.push({
    key: "names",
    title: "Enough instruments",
    passed: series.length >= 10,
    detail: opts.pointInTime
      ? `Pool of ${series.length} contracts (${series.filter((s) => s.delisted).length} delisted); the ${opts.pointInTime.size} with the highest trailing turnover are ranked on each bar (needs 10).`
      : `${series.length} instruments with usable history (needs 10).`,
  });
  const bars = buildPanel(series, tf, H, opts.pointInTime);
  const lab = bars.filter(labelled);
  const ever = new Set(bars.flatMap((b) => b.cells.map((c) => c.inst)));

  // ---- Current ranking: the latest bar that most instruments have closed. ----
  const recentMax = Math.max(0, ...bars.slice(-20).map((b) => b.cells.length));
  let scoringBar: Bar | undefined;
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].cells.length >= Math.max(MIN_NAMES, recentMax * 0.7)) {
      scoringBar = bars[i];
      break;
    }
  }

  // Production model: every labelled bar. Used for the current ranking and the coefficient table.
  const finalFit = lab.length >= 60 ? fitOn(lab) : null;
  const holdMs = H * TF_MS[tf];

  // ---- Walk-forward over bars ----
  const folds = opts.folds ?? 5;
  const n = lab.length;
  const minTrain = Math.max(120, Math.floor(n * 0.4));
  let validation: RankValidation | null = null;
  if (series.length >= 10 && n >= minTrain + 60) {
    const testSize = Math.floor((n - minTrain) / folds);
    const oos: { bar: Bar; scores: Map<number, number> }[] = [];
    let trainRows = 0;
    let foldsRun = 0;
    for (let k = 0; k < folds; k++) {
      const s = minTrain + k * testSize;
      const e = k === folds - 1 ? n : s + testSize;
      // Purge + embargo: a training bar's label ends H bars after it; keep a further H-bar gap.
      const train = lab.slice(0, Math.max(0, s - 2 * H));
      if (train.length < 60) continue;
      const { model, rows } = fitOn(train);
      trainRows = Math.max(trainRows, rows);
      foldsRun++;
      for (let i = s; i < e; i++) {
        const bar = lab[i];
        const scores = new Map<number, number>();
        for (const c of bar.cells) scores.set(c.inst, explain(model, c.x).probability);
        oos.push({ bar, scores });
      }
    }

    if (oos.length >= 30) {
      const ics: { t: number; ic: number }[] = [];
      const probs: number[] = [];
      const ys: number[] = [];
      const q = bucketCount(Math.round(mean(oos.map((o) => o.bar.cells.length))));
      const bucketSums = Array.from({ length: q }, () => ({ sum: 0, count: 0 }));
      for (const o of oos) {
        const cells = trainCells(o.bar);
        if (cells.length < MIN_NAMES) continue;
        const sc = cells.map((c) => o.scores.get(c.inst) as number);
        ics.push({ t: o.bar.time, ic: spearman(sc, cells.map((c) => c.excess as number)) });
        cells.forEach((c, i) => {
          probs.push(sc[i]);
          ys.push((c.excess as number) > 0 ? 1 : 0);
        });
        // Bucket returns are simple returns minus the universe's equal-weight mean on that bar, so
        // the buckets average to zero and fat right tails cannot make every bucket look positive.
        const uni = mean(cells.map((c) => Math.expm1(c.fwd as number)));
        const order = cells.map((c, i) => [sc[i], c] as const).sort((a, b) => b[0] - a[0]);
        order.forEach(([, c], r) => {
          const b = bucketOf(r, order.length, q) - 1;
          bucketSums[b].sum += Math.expm1(c.fwd as number) - uni;
          bucketSums[b].count++;
        });
      }

      // Non-overlapping rebalances every H bars.
      const ls: { t: number; gross: number; turnover: number }[] = [];
      const lo: { t: number; gross: number; turnover: number }[] = [];
      let prevTop = new Set<number>();
      let prevBot = new Set<number>();
      for (let i = 0; i < oos.length; i += H) {
        const o = oos[i];
        const cells = o.bar.cells.filter((c) => c.fwd !== null);
        if (cells.length < MIN_NAMES) continue;
        const order = cells.map((c) => [o.scores.get(c.inst) as number, c] as const).sort((a, b) => b[0] - a[0]);
        const k = Math.max(1, Math.floor(order.length / q));
        const top = order.slice(0, k).map(([, c]) => c);
        const bot = order.slice(-k).map(([, c]) => c);
        const ret = (cs: Cell[]) => mean(cs.map((c) => Math.expm1(c.fwd as number)));
        const all = ret(cells);
        const topIds = new Set(top.map((c) => c.inst));
        const botIds = new Set(bot.map((c) => c.inst));
        const churn = (now: Set<number>, before: Set<number>) => (before.size ? [...now].filter((x) => !before.has(x)).length / now.size : 1);
        const tTop = churn(topIds, prevTop);
        const tBot = churn(botIds, prevBot);
        ls.push({ t: o.bar.time, gross: ret(top) - ret(bot), turnover: tTop + tBot });
        lo.push({ t: o.bar.time, gross: ret(top) - all, turnover: tTop });
        prevTop = topIds;
        prevBot = botIds;
      }

      const icVals = ics.map((x) => x.ic);
      const icMean = mean(icVals);
      const icSd = std(icVals);
      // Consecutive bars share H−1 bars of their label windows; count ~n/H independent observations.
      const effN = Math.max(1, icVals.length / H);
      const buckets = bucketSums.map((b, i) => ({ bucket: i + 1, label: BUCKET_LABEL(i + 1, q), meanExcessPct: b.count ? (b.sum / b.count) * 100 : 0, count: b.count }));
      const ppy = opts.bpy / H;
      const slices = Math.min(6, Math.max(1, Math.floor(ics.length / 40)));
      const icByPeriod = Array.from({ length: slices }, (_, k) => {
        const part = ics.slice(Math.floor((k * ics.length) / slices), Math.floor(((k + 1) * ics.length) / slices));
        return { from: part[0].t, to: part[part.length - 1].t, meanIc: mean(part.map((x) => x.ic)), bars: part.length };
      });
      validation = {
        folds: foldsRun,
        testBars: ics.length,
        trainRows,
        meanNames: mean(oos.map((o) => o.bar.cells.length)),
        meanIc: icMean,
        icStd: icSd,
        icT: icSd > 0 ? (icMean / icSd) * Math.sqrt(effN) : 0,
        icHitRate: icVals.length ? icVals.filter((v) => v > 0).length / icVals.length : 0,
        auc: auc(probs, ys),
        buckets,
        monotonicity: buckets.length > 2 ? -spearman(buckets.map((b) => b.bucket), buckets.map((b) => b.meanExcessPct)) : 0,
        costPct: opts.costPct,
        longShort: portfolio(ls, opts.costPct, ppy, holdMs),
        longOnly: portfolio(lo, opts.costPct, ppy, holdMs),
        importance: RANK_FEATURES.map((f, j) => ({ key: f.key, label: f.label, group: f.group, coef: finalFit ? finalFit.model.coef[j] : 0 })).sort((a, b) => Math.abs(b.coef) - Math.abs(a.coef)),
        icByPeriod,
        recentIc: (() => {
          const tail = icVals.slice(-Math.floor(icVals.length / 3));
          const m = mean(tail);
          const sd = std(tail);
          return { meanIc: m, t: sd > 0 ? (m / sd) * Math.sqrt(Math.max(1, tail.length / H)) : 0, bars: tail.length };
        })(),
      };
    }
  }

  gates.push({
    key: "validation",
    title: "Walk-forward validation ran",
    passed: Boolean(validation),
    detail: validation
      ? `${validation.folds} purged folds, ${validation.testBars} out-of-sample bars, about ${validation.meanNames.toFixed(0)} instruments per bar.`
      : `Too few aligned bars (${n} labelled, needs ${minTrain + 60}).`,
  });
  // Values are rounded DOWN to the precision shown and the thresholds are applied to those shown
  // values, so a gate never reads "1.00 (needs ≥ 1.00)" and fails, and borderline cases fail.
  const fl = (x: number, d: number) => Math.floor(x * 10 ** d) / 10 ** d;
  const ic = validation ? { m: fl(validation.meanIc, 3), t: fl(validation.icT, 2) } : null;
  const icOk = Boolean(ic && ic.m >= 0.01 && ic.t >= 2);
  gates.push({
    key: "ic",
    title: "Ranking beats chance out of sample",
    passed: icOk,
    detail: ic ? `Mean rank IC ${ic.m.toFixed(3)} (needs ≥ 0.010), t-stat ${ic.t.toFixed(2)} after the overlap adjustment (needs ≥ 2.00).` : "No out-of-sample evidence yet.",
  });
  // Skill must still be there in the most recent third of the test period, not only in its past.
  const rc = validation ? { m: fl(validation.recentIc.meanIc, 3), t: fl(validation.recentIc.t, 2), bars: validation.recentIc.bars } : null;
  const recentOk = Boolean(rc && rc.m > 0 && rc.t >= 1);
  gates.push({
    key: "recent",
    title: "Still working recently",
    passed: recentOk,
    detail: rc ? `Last ${rc.bars} test bars: mean rank IC ${rc.m.toFixed(3)} (needs > 0), t-stat ${rc.t.toFixed(2)} (needs ≥ 1.00).` : "No out-of-sample evidence yet.",
  });
  const net = validation ? { lo: fl(validation.longOnly.meanPct, 2), ls: fl(validation.longShort.meanPct, 2) } : null;
  const netOk = Boolean(net && net.lo > 0 && net.ls > 0);
  const sg = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}%`;
  gates.push({
    key: "net",
    title: "Profitable after costs",
    passed: netOk,
    detail: net && validation ? `Per rebalance after ${validation.costPct}% round-trip costs: top bucket vs universe ${sg(net.lo)}, long-short ${sg(net.ls)} (both need > 0).` : "No out-of-sample evidence yet.",
  });

  // ---- Score the current bar with a model fitted on every labelled bar ----
  let rows: RankRow[] = [];
  if (scoringBar && finalFit) {
    const { model } = finalFit;
    const m = scoringBar.cells.length;
    const q = bucketCount(m);
    rows = scoringBar.cells
      .map((c) => {
        const ex = explain(model, c.x);
        const cs = series[c.inst].candles;
        return {
          id: series[c.inst].id,
          rank: 0,
          bucket: 0,
          score: ex.probability,
          drivers: groupDrivers(ex.contributions),
          last: cs[c.t].c,
          change20: c.t >= 20 ? ((cs[c.t].c - cs[c.t - 20].c) / cs[c.t - 20].c) * 100 : null,
          barTime: cs[c.t].t,
        };
      })
      .sort((a, b) => b.score - a.score)
      .map((r, i) => ({ ...r, rank: i + 1, bucket: bucketOf(i, m, q) }));
  }

  const status: PanelResult["status"] = !validation ? "INSUFFICIENT" : icOk && recentOk && netOk ? "EDGE" : "NO_EDGE";
  const membership = {
    pool: series.length,
    poolDelisted: series.filter((s) => s.delisted).length,
    pointInTime: opts.pointInTime ?? null,
    everRanked: ever.size,
    delistedEverRanked: [...ever].filter((i) => series[i].delisted).length,
  };
  return { status, gates, rows, scoringTime: scoringBar?.time ?? null, validation, membership };
}

// ---------- universe wrapper (network) ----------

export interface RankingReport extends PanelResult {
  success: true;
  pending?: false;
  /** True while a newer ranking is being built in the background; this one is the previous result. */
  refreshing?: boolean;
  universe: Universe;
  universeLabel: string;
  timeframe: Timeframe;
  horizonBars: number;
  horizonLabel: string;
  modelVersion: string;
  provider: string;
  generatedAt: string;
  instruments: Record<string, { symbol: string; name: string; venue: string; currency: string; delisted?: boolean }>;
  unavailable: { id: string; reason: string }[];
  notes: string[];
}

export interface RankingPending {
  success: true;
  pending: true;
  universe: Universe;
  timeframe: Timeframe;
  progress: { phase: string; done: number; total: number };
}

// Crypto pool: today's most traded contracts plus every contract delisted inside the window. On
// each bar the universe is re-chosen from this pool by trailing turnover, so the history contains
// coins that were large then, including the ones that later died, not only today's survivors.
const POOL_TRADING: Record<string, number> = { "1D": 250, "4h": 120, "1h": 100 };
const POOL_LOOKBACK: Record<string, number> = { "1D": 30, "4h": 42, "1h": 168 };
// 1000 candles cost 5 request weight on Binance; 1500 would cost 10.
const POOL_BARS = 1000;
const POOL_TTL: Record<string, number> = { "1D": 6 * 60 * 60_000, "4h": 60 * 60_000, "1h": 20 * 60_000 };
const BINANCE_INTERVAL: Record<string, string> = { "1h": "1h", "4h": "4h", "1D": "1d" };
// At most one kline request every 300 ms: ≤ 1,000 weight a minute, well under Binance's 2,400, so
// order placement by the live engine on the same IP is never starved.
const REQUEST_SPACING_MS = 300;

const poolCache = new Map<string, { at: number; candles: Candle[] }>();
let nextSlot = 0;

async function throttledKlines(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + REQUEST_SPACING_MS;
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
  const raw = await BinanceLiveEngine.getKlines("MAINNET", symbol, BINANCE_INTERVAL[tf], POOL_BARS);
  const ms = TF_MS[tf];
  return raw.filter((c: Candle) => c.t + ms <= Date.now());
}

async function poolCandles(symbol: string, tf: Timeframe, delisted: boolean): Promise<Candle[]> {
  const key = `${symbol}:${tf}`;
  const hit = poolCache.get(key);
  const ttl = delisted ? 24 * 60 * 60_000 : POOL_TTL[tf];
  if (hit && Date.now() - hit.at < ttl) return hit.candles;
  const candles = await throttledKlines(symbol, tf);
  poolCache.set(key, { at: Date.now(), candles });
  return candles;
}

interface Job {
  promise: Promise<RankingReport>;
  progress: RankingPending["progress"];
}

const cache = new Map<string, { at: number; body: RankingReport }>();
const jobs = new Map<string, Job>();

const sleep = (ms: number) => new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ms));

/**
 * Returns the ranking if it is cached or finishes within `waitMs`; otherwise a progress object the
 * client polls (the first crypto build downloads a few hundred contracts and takes a minute or two).
 */
export async function rankUniverse(u: Universe, tf: Timeframe, waitMs = 8_000, source: "user" | "shadow" = "user"): Promise<RankingReport | RankingPending> {
  const key = `${u}:${tf}`;
  const hit = cache.get(key);
  const ttl = tf === "1D" ? 30 * 60_000 : 10 * 60_000;
  if (hit && Date.now() - hit.at < ttl) return hit.body;
  let job = jobs.get(key);
  if (!job) {
    const progress = { phase: "Starting", done: 0, total: 0 };
    const promise = build(u, tf, progress);
    job = { promise, progress };
    jobs.set(key, job);
    promise.then(
      (body) => {
        cache.set(key, { at: Date.now(), body });
        jobs.delete(key);
        // Every ranking the app produces goes into the track record, once per bar.
        try {
          recordRankSnapshot(body, source);
        } catch (err) {
          log("rank_ledger.record_failed", { universe: u, timeframe: tf, error: (err as Error).message });
        }
      },
      () => jobs.delete(key)
    );
  }
  const winner = await Promise.race([job.promise, sleep(waitMs)]);
  if (winner !== "timeout") return winner;
  if (hit) return { ...hit.body, refreshing: true };
  return { success: true, pending: true, universe: u, timeframe: tf, progress: { ...job.progress } };
}

async function build(u: Universe, tf: Timeframe, progress: Job["progress"]): Promise<RankingReport> {
  const crypto = u.startsWith("crypto");
  const reg = new Map((await allRegistryInstruments()).map((i) => [i.id, i]));
  const unavailable: { id: string; reason: string }[] = [];
  const providers = new Set<string>();
  const instruments: RankingReport["instruments"] = {};
  let cost = 0.14;
  let bpy = 365;
  let series: PanelSeries[];
  let pit: PointInTime | undefined;

  if (crypto) {
    progress.phase = "Listing live and delisted contracts";
    const size = u === "crypto-top60" ? 60 : 30;
    pit = { size, lookback: POOL_LOOKBACK[tf] };
    const windowStart = Date.now() - POOL_BARS * TF_MS[tf];
    const minLife = (ELIGIBLE_AFTER + pit.lookback) * TF_MS[tf];
    const live = [...reg.values()]
      .filter((i) => i.assetClass === "crypto")
      .sort((a, b) => (b.metrics.turnover ?? 0) - (a.metrics.turnover ?? 0))
      .slice(0, POOL_TRADING[tf])
      .map((i) => ({ id: i.id, symbol: i.id.replace(/^BINANCE:/, ""), delisted: false }));
    const dead = (await delistedPerpetuals())
      .filter((d) => d.delistedAt > windowStart + minLife && d.delistedAt - d.onboardDate > minLife)
      .map((d) => ({ id: `BINANCE:${d.symbol}`, symbol: d.symbol, delisted: true }));
    const pool = [...live, ...dead];
    progress.phase = "Downloading candle history";
    progress.total = pool.length;
    const loaded = await mapLimit(pool, 3, async (p): Promise<PanelSeries | null> => {
      try {
        const candles = await poolCandles(p.symbol, tf, p.delisted);
        if (candles.length < ELIGIBLE_AFTER + 40) throw new Error(`only ${candles.length} candles`);
        return { id: p.id, candles, delisted: p.delisted };
      } catch (err) {
        // Short histories (new listings) are expected in a pool this wide; only real failures are reported.
        if (!/only \d+ candles/.test((err as Error).message)) unavailable.push({ id: p.id, reason: (err as Error).message });
        return null;
      } finally {
        progress.done++;
      }
    });
    series = loaded.filter((s): s is PanelSeries => Boolean(s));
    providers.add("Binance USD-M futures (public, mainnet)");
    bpy = barsPerYear("binance", tf);
    for (const s of series) {
      const i = reg.get(s.id);
      const sym = s.id.replace(/^BINANCE:/, "");
      instruments[s.id] = { symbol: i?.symbol ?? sym, name: i?.name ?? `${sym.replace(/USDT$/, "")} (delisted)`, venue: "BINANCE", currency: "USDT", ...(s.delisted ? { delisted: true } : {}) };
    }
  } else {
    const ids = await universeIds(u);
    progress.phase = "Downloading candle history";
    progress.total = ids.length;
    const loaded = await mapLimit(ids, 4, async (id): Promise<PanelSeries | null> => {
      try {
        const sym = await resolveMarketSymbol(id);
        const { closed, provider } = await getCandles(sym, tf, 1500);
        if (closed.length < 400) throw new Error(`only ${closed.length} candles`);
        providers.add(provider);
        cost = roundTripCostPct(sym, tf);
        bpy = barsPerYear(sym.source, tf);
        return { id, candles: closed };
      } catch (err) {
        unavailable.push({ id, reason: (err as Error).message });
        return null;
      } finally {
        progress.done++;
      }
    });
    series = loaded.filter((s): s is PanelSeries => Boolean(s));
    for (const s of series) {
      const i = reg.get(s.id);
      instruments[s.id] = { symbol: i?.symbol ?? s.id.replace(/^\w+:/, ""), name: i?.name ?? s.id, venue: i?.venue ?? "", currency: "INR" };
    }
  }

  progress.phase = "Fitting walk-forward folds";
  const result = rankPanel(series, tf, { costPct: cost, bpy, pointInTime: pit });
  // Only instruments that appear in the response need names.
  const used = new Set(result.rows.map((r) => r.id));
  for (const id of Object.keys(instruments)) if (!used.has(id)) delete instruments[id];

  const m = result.membership;
  const notes = crypto && pit
    ? [
        `Point-in-time universe: on every bar the ${pit.size} contracts with the highest turnover over the previous ${pit.lookback} bars are ranked, chosen from a pool of ${m.pool} (today's ${POOL_TRADING[tf]} most traded plus ${m.poolDelisted} contracts Binance has delisted). ${m.everRanked} different contracts were in the universe at some point, ${m.delistedEverRanked} of them since delisted.`,
        `Remaining bias: live contracts outside today's top ${POOL_TRADING[tf]} are not in the pool, so coins that were large earlier, faded and still trade are missing. A delisted contract's last traded price is used as its exit; settlement differences are not modelled.`,
        "The long-short figures assume both legs are traded as USDT perpetuals; funding payments are not modelled.",
        `Costs: ${cost}% round trip on every position replaced at a rebalance, including names entering or leaving the universe. Rebalances happen every ${HORIZON[tf]} bars at the close the score is computed on, which is optimistic by one bar of slippage.`,
        "A probability here is the chance of beating this universe's median over the horizon, not the chance of a price rise.",
      ]
    : [
        `Survivorship bias: the universe is today's ${UNIVERSES[u]} membership applied to the whole history. Stocks that left the index are missing, which flatters every historical figure. NSE does not publish historical index membership in a form this app can read yet.`,
        "Shorting NSE cash equities overnight is not possible; the short leg needs stock futures, which exist only for F&O names. For a cash account the top-bucket-versus-universe figure is the realistic one.",
        `Costs: ${cost}% round trip on every position replaced at a rebalance. Rebalances happen every ${HORIZON[tf]} bars at the close the score is computed on, which is optimistic by one bar of slippage.`,
        "A probability here is the chance of beating this universe's median over the horizon, not the chance of a price rise.",
      ];
  return {
    success: true,
    universe: u,
    universeLabel: crypto && pit ? `Crypto: top ${pit.size} by trailing turnover, point in time` : UNIVERSES[u],
    timeframe: tf,
    horizonBars: HORIZON[tf],
    horizonLabel: horizonLabel(tf, HORIZON[tf]),
    modelVersion: RANK_MODEL_VERSION,
    provider: [...providers].join(", ") || "n/a",
    generatedAt: new Date().toISOString(),
    instruments,
    unavailable,
    notes,
    ...result,
  };
}
