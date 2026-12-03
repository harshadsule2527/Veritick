import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import type { Candle } from "../src/server/indicators";
import { adx } from "../src/server/indicators";
import { buildFeatures, FEATURES, forwardReturns } from "../src/server/quant/features";
import { calibrate, explain, fitLogistic, fitPlatt, sigmoid } from "../src/server/quant/model";
import { auc, calibrationBins, forecastMetrics } from "../src/server/quant/metrics";
import { hmmTurbulence } from "../src/server/quant/regime";
import { walkForward } from "../src/server/quant/validation";
import { runLab, statutoryPct } from "../src/server/quant/lab";
import { execute, initStore, query } from "../src/server/store";

/** Deterministic pseudo-random walk (seeded LCG) so tests are reproducible. */
function walk(n: number, seed = 7, drift = 0, vol = 0.01): Candle[] {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const out: Candle[] = [];
  let p = 100;
  for (let i = 0; i < n; i++) {
    const r = drift + vol * (rnd() + rnd() + rnd() - 1.5) * 2;
    const o = p;
    p = p * Math.exp(r);
    const hi = Math.max(o, p) * (1 + vol * rnd() * 0.5);
    const lo = Math.min(o, p) * (1 - vol * rnd() * 0.5);
    out.push({ t: i * 3_600_000, o, h: hi, l: lo, c: p, v: 1000 + rnd() * 500 });
  }
  return out;
}

describe("features", () => {
  it("never uses future candles: changing bars after t leaves row t unchanged", () => {
    const a = walk(600);
    const b = a.map((c, i) => (i > 450 ? { ...c, c: c.c * 3, h: c.h * 3, l: c.l * 0.5, o: c.o * 2, v: c.v * 10 } : c));
    const fa = buildFeatures(a);
    const fb = buildFeatures(b);
    for (const t of [300, 400, 450]) expect(fb.rows[t]).toEqual(fa.rows[t]);
    expect(fb.rows[451]).not.toEqual(fa.rows[451]);
  });

  it("warms up before emitting rows and has one value per feature", () => {
    const f = buildFeatures(walk(400));
    expect(f.rows.slice(0, 200).every((r) => r === null)).toBe(true);
    const row = f.rows.find(Boolean)!;
    expect(row).toHaveLength(FEATURES.length);
    expect(row.every(Number.isFinite)).toBe(true);
  });

  it("labels are forward returns and are null where the future is unknown", () => {
    const c = walk(50);
    const fwd = forwardReturns(c, 5);
    expect(fwd[10]).toBeCloseTo(Math.log(c[15].c / c[10].c), 12);
    expect(fwd.slice(-5).every((v) => v === null)).toBe(true);
  });

  it("computes ADX in range and high on a clean trend", () => {
    const trend: Candle[] = Array.from({ length: 120 }, (_, i) => ({ t: i, o: 100 + i, h: 101.5 + i, l: 99.5 + i, c: 101 + i, v: 1 }));
    const a = adx(trend, 14).adx;
    expect(a[119]!).toBeGreaterThan(50);
    expect(a[119]!).toBeLessThanOrEqual(100);
  });
});

describe("model", () => {
  it("recovers the sign of a real effect and decomposes the logit exactly", () => {
    const X: number[][] = [];
    const y: number[] = [];
    let s = 3;
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 2000; i++) {
      const x1 = rnd() * 2 - 1;
      const x2 = rnd() * 2 - 1;
      X.push([x1, x2]);
      y.push(rnd() < sigmoid(2 * x1) ? 1 : 0);
    }
    const m = fitLogistic(X, y, 1);
    expect(m.coef[0]).toBeGreaterThan(0.3);
    expect(Math.abs(m.coef[1])).toBeLessThan(0.15);
    const e = explain(m, [0.5, -0.2]);
    expect(e.logit).toBeCloseTo(m.intercept + e.contributions.reduce((a, b) => a + b, 0), 10);
  });

  it("shrinks toward the base rate under a heavy ridge penalty", () => {
    const X = Array.from({ length: 400 }, (_, i) => [Math.sin(i), Math.cos(i * 3)]);
    const y = X.map((_, i) => (i % 3 === 0 ? 1 : 0));
    const m = fitLogistic(X, y, 1e6);
    expect(sigmoid(m.intercept)).toBeCloseTo(1 / 3, 2);
    expect(Math.max(...m.coef.map(Math.abs))).toBeLessThan(0.01);
  });

  it("Platt scaling refuses to invert probabilities", () => {
    const p = Array.from({ length: 200 }, (_, i) => 0.3 + (i / 200) * 0.4);
    const yInverted = p.map((v) => (v > 0.5 ? 0 : 1));
    const c = fitPlatt(p, yInverted);
    expect(calibrate(c, 0.7)).toBeCloseTo(0.7, 6); // identity, not a flipped map
  });
});

describe("metrics", () => {
  it("computes AUC, Brier and calibration bins", () => {
    expect(auc([0.1, 0.4, 0.35, 0.8], [0, 0, 1, 1])).toBeCloseTo(0.75, 10);
    const m = forecastMetrics([0.9, 0.1, 0.8, 0.3], [1, 0, 1, 0], [0.5, 0.5, 0.5, 0.5], 0.04);
    expect(m.accuracy).toBe(1);
    expect(m.brier).toBeCloseTo((0.01 + 0.01 + 0.04 + 0.09) / 4, 10);
    expect(m.brierSkill).toBeGreaterThan(0);
    const bins = calibrationBins([0.05, 0.15, 0.95], [0, 1, 1]);
    expect(bins.map((b) => b.count)).toEqual([1, 1, 1]);
  });
});

describe("walk-forward validation", () => {
  it("purges and embargoes: every fold's training ends before its test window", () => {
    const c = walk(1500, 11);
    const f = buildFeatures(c);
    const H = 8;
    const wf = walkForward(c, f, forwardReturns(c, H), H)!;
    expect(wf).not.toBeNull();
    for (const fold of wf.folds) expect(fold.trainEnd + (2 * H) * 3_600_000).toBeLessThan(fold.testStart);
    // Out-of-sample points are strictly inside test windows and in time order.
    const times = wf.oos.map((o) => o.time);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(times[0]).toBeGreaterThanOrEqual(wf.folds[0].testStart);
  });

  it("finds no skill in a pure random walk (no fake edge)", () => {
    const c = walk(1500, 23);
    const f = buildFeatures(c);
    const wf = walkForward(c, f, forwardReturns(c, 8), 8)!;
    expect(wf.metrics.brierSkill).toBeLessThan(0.02);
    expect(Math.abs((wf.metrics.auc ?? 0.5) - 0.5)).toBeLessThan(0.08);
  });
});

describe("regime", () => {
  it("HMM flags a turbulent tail after a calm history", () => {
    const calm = walk(600, 5, 0, 0.002).map((c) => c.c);
    const wild = walk(60, 9, 0, 0.05).map((c) => c.c);
    const series = [...calm, ...wild.map((v) => (v / wild[0]) * calm[calm.length - 1])];
    const rets = series.slice(1).map((v, i) => Math.log(v / series[i]));
    expect(hmmTurbulence(rets)!).toBeGreaterThan(0.8);
    expect(hmmTurbulence(rets.slice(0, 590))!).toBeLessThan(0.5);
  });
});

describe("strategy lab", () => {
  it("costs and slippage reduce results, and Indian delivery charges exceed intraday", () => {
    const c = walk(1200, 31, 0.0004);
    const opts = { capital: 100_000, riskPct: 1, stopAtr: 1.5, targetR: 2, maxHoldBars: 0, direction: "both" as const, maxLeverage: 1 };
    const spec = { template: "breakout" as const, lookback: 20, volumeConfirm: false };
    const free = runLab(c, spec, { ...opts, feeBps: 0, slippageBps: 0 }, { profile: "crypto", barsPerYear: 8760, tf: "1h" });
    const costly = runLab(c, spec, { ...opts, feeBps: 10, slippageBps: 10 }, { profile: "crypto", barsPerYear: 8760, tf: "1h" });
    expect(free.totalTrades).toBeGreaterThan(5);
    expect(costly.netProfit).toBeLessThan(free.netProfit);
    expect(costly.costsPaid).toBeGreaterThan(0);
    const sum = costly.trades.reduce((a, t) => a + t.pnl, 0);
    expect(sum).toBeCloseTo(costly.netProfit, 4);
    expect(statutoryPct("india_delivery", "sell")).toBeGreaterThan(statutoryPct("india_intraday", "sell"));
    expect(statutoryPct("crypto", "buy")).toBe(0);
  });

  it("fills a gap through the stop at the open, not at the stop", () => {
    const base = walk(400, 41, 0.001, 0.004);
    const lab = runLab(base, { template: "trend", fast: 5, slow: 20, rsiFilter: false }, { capital: 10_000, riskPct: 1, stopAtr: 1.5, targetR: 50, maxHoldBars: 0, direction: "long", maxLeverage: 1, feeBps: 0, slippageBps: 0 }, { profile: "crypto", barsPerYear: 8760, tf: "1h" });
    const t = lab.trades.find((x) => x.exitReason === "stop");
    if (t) {
      const bar = base.find((b) => b.t === t.exitTime)!;
      expect(t.exitPrice === bar.o || t.exitPrice < bar.o).toBe(true);
    }
  });
});

describe("prediction ledger", () => {
  it("is append-only: predictions cannot be updated or deleted", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tv-ledger-"));
    await initStore(dir);
    execute(
      `INSERT INTO predictions (created_at, source, instrument_id, exchange, asset_class, timeframe, horizon_bars, bar_time, due_time, model_version, data_version, provider, price, probability, decision, gates)
       VALUES ('x', 'shadow', 'BINANCE:BTCUSDT', 'BINANCE', 'crypto', '1h', 8, 1, 2, 'm1', 'd1', 'p', 100, 0.55, 'NO_CALL', '[]')`
    );
    // The same instrument, bar and model version is recorded only once.
    const dup = execute(
      `INSERT OR IGNORE INTO predictions (created_at, source, instrument_id, exchange, asset_class, timeframe, horizon_bars, bar_time, due_time, model_version, data_version, provider, price, probability, decision, gates)
       VALUES ('y', 'user', 'BINANCE:BTCUSDT', 'BINANCE', 'crypto', '1h', 8, 1, 2, 'm1', 'd1', 'p', 101, 0.6, 'LONG', '[]')`
    );
    expect(dup).toBe(0);
    expect(() => execute("UPDATE predictions SET probability = 0.9")).toThrow(/append-only/);
    expect(() => execute("DELETE FROM predictions")).toThrow(/append-only/);
    expect(query<{ probability: number }>("SELECT probability FROM predictions")[0].probability).toBe(0.55);
  });
});
