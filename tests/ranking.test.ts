import { describe, expect, it } from "vitest";
import type { Candle } from "../src/server/indicators";
import { pointInTimeMembers, rankPanel, rankTransform, spearman, type PanelSeries } from "../src/server/quant/ranking";
import { parseDelisted } from "../src/server/registry/crypto";

const DAY = 86_400_000;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

/** Approximately normal noise from a seeded LCG. */
const gauss = (r: () => number) => (r() + r() + r() + r() + r() + r() - 3) / Math.sqrt(0.5);

/**
 * A panel of daily series. With `persistence` > 0 each series carries a slowly drifting latent
 * trend, so past relative performance predicts future relative performance (cross-sectional
 * momentum). With 0 every series is an independent random walk and nothing is predictable.
 */
function panel(names: number, bars: number, persistence: number, seed = 11): PanelSeries[] {
  const r = rng(seed);
  return Array.from({ length: names }, (_, k) => {
    let p = 100;
    let mu = 0;
    const out: Candle[] = [];
    for (let i = 0; i < bars; i++) {
      mu = persistence * mu + (persistence ? 0.00025 * gauss(r) : 0);
      const ret = mu + 0.012 * gauss(r);
      const o = p;
      p *= Math.exp(ret);
      out.push({ t: i * DAY, o, h: Math.max(o, p) * (1 + 0.003 * r()), l: Math.min(o, p) * (1 - 0.003 * r()), c: p, v: 1000 + 500 * r() });
    }
    return { id: `TEST:N${k}`, candles: out };
  });
}

describe("ranking helpers", () => {
  it("rank-transforms to [-0.5, 0.5] with shared ranks for ties", () => {
    expect(rankTransform([3, 1, 2])).toEqual([0.5, -0.5, 0]);
    const tied = rankTransform([1, 1, 5, 7]);
    [-1 / 3, -1 / 3, 1 / 6, 0.5].forEach((v, i) => expect(tied[i]).toBeCloseTo(v, 12));
    expect(rankTransform([42])).toEqual([0]);
  });

  it("spearman is 1 for any increasing relationship and −1 for decreasing", () => {
    expect(spearman([1, 2, 3, 4], [1, 4, 9, 16])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [9, 7, 2, 1])).toBeCloseTo(-1);
  });
});

describe("cross-sectional ranker", () => {
  it("finds real cross-sectional momentum out of sample", () => {
    const res = rankPanel(panel(24, 1100, 0.995), "1D", { costPct: 0.1, bpy: 365 });
    expect(res.validation).not.toBeNull();
    const v = res.validation!;
    expect(v.meanIc).toBeGreaterThan(0.03);
    expect(v.icT).toBeGreaterThan(2);
    // Top bucket should beat the bottom bucket.
    expect(v.buckets[0].meanExcessPct).toBeGreaterThan(v.buckets[v.buckets.length - 1].meanExcessPct);
    expect(res.rows).toHaveLength(24);
    expect(res.rows[0].rank).toBe(1);
    expect(res.rows[0].score).toBeGreaterThanOrEqual(res.rows[23].score);
  });

  it("does not claim an edge on independent random walks", () => {
    const res = rankPanel(panel(24, 1100, 0, 5), "1D", { costPct: 0.1, bpy: 365 });
    expect(res.validation).not.toBeNull();
    expect(Math.abs(res.validation!.meanIc)).toBeLessThan(0.03);
    expect(res.status).not.toBe("EDGE");
    expect(res.gates.find((g) => g.key === "ic")!.passed).toBe(false);
  });

  it("refuses to validate a universe that is too small", () => {
    const res = rankPanel(panel(6, 900, 0.995), "1D", { costPct: 0.1, bpy: 365 });
    expect(res.status).toBe("INSUFFICIENT");
    expect(res.validation).toBeNull();
    expect(res.gates.find((g) => g.key === "names")!.passed).toBe(false);
  });

  it("scores the latest bar every instrument has closed", () => {
    const a = panel(12, 900, 0.995, 3);
    // One instrument is a bar behind; the ranking still uses the latest bar most instruments share.
    a[0] = { ...a[0], candles: a[0].candles.slice(0, -1) };
    const res = rankPanel(a, "1D", { costPct: 0.1, bpy: 365 });
    expect(res.scoringTime).toBe(899 * DAY);
    expect(res.rows).toHaveLength(11);
    expect(res.rows.every((r) => r.barTime === 899 * DAY)).toBe(true);
  });
});

describe("point-in-time universe", () => {
  /** Flat price, volume chosen per bar, so turnover ranks are fully controlled. */
  const flat = (id: string, bars: number, vol: (i: number) => number, start = 0): PanelSeries => ({
    id,
    candles: Array.from({ length: bars }, (_, i) => ({ t: (start + i) * DAY, o: 10, h: 10.1, l: 9.9, c: 10, v: vol(i) })),
  });

  it("picks the highest trailing turnover on each bar, using only bars up to that one", () => {
    // A is big early and fades; B is small early and grows; C stays in the middle.
    const s = [flat("A", 400, (i) => (i < 250 ? 1000 : 10)), flat("B", 400, (i) => (i < 250 ? 10 : 1000)), flat("C", 400, () => 100)];
    const m = pointInTimeMembers(s, "1D", { size: 2, lookback: 30 });
    expect([...m.get(240)!].sort()).toEqual([0, 2]); // A and C
    expect([...m.get(300)!].sort()).toEqual([1, 2]); // B and C, once B's 30-bar turnover overtakes
    // Turnover is volume × price (10). On bar 251, B has 2 big bars in its window: 2·10 000 + 28·100 = 22 800,
    // below C's 30 000. On bar 252 it has 3: 32 700, above C. A (still ≥ 24 big bars) leads both days.
    expect([...m.get(251)!].sort()).toEqual([0, 2]);
    expect([...m.get(252)!].sort()).toEqual([0, 1]);
    // Nothing is eligible before the feature warm-up.
    expect(m.has(100)).toBe(false);
  });

  it("ranks only the point-in-time members and counts delisted contracts that were in the universe", () => {
    const base = panel(30, 900, 0.995, 8);
    // Give each series a different, slowly changing volume level so membership rotates.
    const pool: PanelSeries[] = base.map((s, k) => ({
      ...s,
      candles: s.candles.map((c, i) => ({ ...c, v: 1000 * (1 + 0.8 * Math.sin(i / 90 + k)) })),
    }));
    // Two contracts die half-way through: they stop trading at bar 600 after a crash.
    for (const k of [3, 7]) {
      pool[k] = {
        ...pool[k],
        delisted: true,
        candles: pool[k].candles.slice(0, 600).map((c, i) => (i > 590 ? { ...c, c: c.c * 0.3, l: c.l * 0.3, o: c.o * 0.3 } : c)),
      };
    }
    const res = rankPanel(pool, "1D", { costPct: 0.1, bpy: 365, pointInTime: { size: 12, lookback: 30 } });
    expect(res.rows.length).toBeLessThanOrEqual(12);
    expect(res.rows.length).toBeGreaterThanOrEqual(8);
    expect(res.membership.pool).toBe(30);
    expect(res.membership.poolDelisted).toBe(2);
    expect(res.membership.everRanked).toBeGreaterThan(12);
    expect(res.rows.some((r) => r.id === pool[3].id || r.id === pool[7].id)).toBe(false);
    expect(res.validation).not.toBeNull();
  });

  it("reads delisted perpetuals from exchangeInfo and ignores live ones", () => {
    const past = Date.now() - 100 * DAY;
    const info = {
      symbols: [
        { symbol: "OMGUSDT", status: "SETTLING", contractType: "PERPETUAL", quoteAsset: "USDT", baseAsset: "OMG", underlyingType: "COIN", deliveryDate: past, onboardDate: past - 900 * DAY },
        { symbol: "BTCUSDT", status: "TRADING", contractType: "PERPETUAL", quoteAsset: "USDT", baseAsset: "BTC", underlyingType: "COIN", deliveryDate: 4133404800000 },
        { symbol: "OLDUSDC", status: "SETTLING", contractType: "PERPETUAL", quoteAsset: "USDC", baseAsset: "OLD", deliveryDate: past },
        { symbol: "XAUUSDT", status: "SETTLING", contractType: "TRADIFI_PERPETUAL", quoteAsset: "USDT", baseAsset: "XAU", deliveryDate: past },
      ],
    };
    const d = parseDelisted(info);
    expect(d.map((x) => x.symbol)).toEqual(["OMGUSDT"]);
    expect(d[0].delistedAt).toBe(past);
  });
});
