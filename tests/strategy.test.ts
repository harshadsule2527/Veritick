import { describe, expect, it } from "vitest";
import { atr, ema, rsi, sma, type Candle } from "../src/server/indicators";
import { backtest, findSignals, signalStatus, STRATEGY } from "../src/server/strategy";
import { totp } from "../src/server/totp";
import { checkLevels } from "../src/server/routes/ai";

const candle = (i: number, c: number, spread = 0.5): Candle => ({ t: i * 3_600_000, o: c, h: c + spread, l: c - spread, c, v: 100 });

/** Falls for 80 bars (−2/+1 zigzag), then rises (+2/−1 zigzag): RSI ≈ 67 once the uptrend settles. */
function trendReversal(): Candle[] {
  const out: Candle[] = [];
  let p = 300;
  for (let i = 0; i < 80; i++) out.push(candle(out.length, (p += i % 2 ? 1 : -2)));
  for (let i = 0; i < 120; i++) out.push(candle(out.length, (p += i % 2 ? -1 : 2)));
  return out;
}

describe("indicators", () => {
  it("computes SMA and EMA", () => {
    const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(sma(v, 3).slice(2, 5)).toEqual([2, 3, 4]);
    const e = ema(v, 3); // seeded at 2, alpha 0.5
    expect(e[1]).toBeNull();
    expect(e[2]).toBe(2);
    expect(e[9]).toBeCloseTo(9, 6);
  });

  it("computes Wilder RSI", () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(up, 14)[29]).toBe(100);
    let p = 100;
    const zig = Array.from({ length: 200 }, (_, i) => (p += i % 2 ? -1 : 2)); // avg gain 1, avg loss 0.5
    // Wilder smoothing settles into a swing around 66.7: ~65 after a down bar, ~68 after an up bar.
    expect(rsi(zig, 14)[199]!).toBeGreaterThan(64);
    expect(rsi(zig, 14)[198]!).toBeLessThan(69);
    expect(rsi(zig, 14)[198]!).toBeGreaterThan(rsi(zig, 14)[199]!);
  });

  it("computes ATR from true ranges", () => {
    const cs = Array.from({ length: 30 }, (_, i) => candle(i, 100, 1)); // range 2, no gaps
    expect(atr(cs, 14)[29]).toBeCloseTo(2, 6);
  });
});

describe("TradeVisor Trend v1", () => {
  it("finds a BUY on the EMA20/EMA50 cross with RSI in range, with 1.5 ATR stop and R targets", () => {
    const cs = trendReversal();
    const signals = findSignals(cs);
    const buy = signals.find((s) => s.type === "BUY");
    expect(buy).toBeDefined();
    expect(buy!.index).toBeGreaterThan(80);
    expect(buy!.rsi).toBeGreaterThanOrEqual(STRATEGY.longRsi[0]);
    expect(buy!.rsi).toBeLessThanOrEqual(STRATEGY.longRsi[1]);
    const risk = buy!.entry - buy!.stop;
    expect(risk).toBeCloseTo(STRATEGY.stopAtr * buy!.atr, 6);
    expect(buy!.targets[1] - buy!.entry).toBeCloseTo(2 * risk, 6);
    expect(signalStatus(cs, buy!)).toMatch(/TARGET|ACTIVE/);
  });

  it("produces a self-consistent backtest without leverage", () => {
    const cs = trendReversal();
    const r = backtest(cs, { capital: 10_000, riskPct: 1, feeBps: 5, barsPerYear: 8760 });
    expect(r.totalTrades).toBeGreaterThan(0);
    const sum = r.trades.reduce((a, t) => a + t.pnl, 0);
    expect(sum).toBeCloseTo(r.netProfit, 6);
    expect(r.maxDrawdownPercent).toBeGreaterThanOrEqual(0);
    expect(r.equityCurve[r.equityCurve.length - 1].equity).toBeCloseTo(10_000 + r.netProfit, 1);
    for (const t of r.trades) expect(t.entryTime).toBeLessThanOrEqual(t.exitTime);

    const noFees = backtest(cs, { capital: 10_000, riskPct: 1, feeBps: 0, barsPerYear: 8760 });
    expect(noFees.netProfit).toBeGreaterThan(r.netProfit);
    expect(noFees.feesPaid).toBe(0);
  });

  it("assumes the stop when one candle touches both stop and target", () => {
    const cs = trendReversal();
    const buy = findSignals(cs).find((s) => s.type === "BUY")!;
    const i = buy.index + 1;
    const riskUnit = STRATEGY.stopAtr * buy.atr;
    // Replace the bars after the signal with one huge candle that spans stop and target, then flat bars.
    const tail = Array.from({ length: 5 }, (_, k) => candle(i + k, cs[i].o));
    tail[0] = { ...tail[0], h: cs[i].o + 10 * riskUnit, l: cs[i].o - 10 * riskUnit };
    const r = backtest([...cs.slice(0, i), ...tail], { capital: 10_000, riskPct: 1, feeBps: 0, barsPerYear: 8760 });
    const last = r.trades[r.trades.length - 1];
    expect(last.exitReason).toBe("stop");
    expect(last.pnl).toBeLessThan(0);
    expect(last.pnl).toBeCloseTo(-100, 0); // 1% of 10,000
  });
});

describe("TOTP (RFC 6238 test vectors)", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // ASCII "12345678901234567890"
  it("matches the published SHA-1 codes", () => {
    expect(totp(secret, 59_000)).toBe("287082");
    expect(totp(secret, 1_111_111_109_000)).toBe("081804");
    expect(totp(secret, 1_234_567_890_000)).toBe("005924");
  });
  it("rejects a secret that is not base32", () => {
    expect(() => totp("not base32!")).toThrow(/base32/);
  });
});

describe("AI level checks", () => {
  it("accepts sane BUY levels", () => {
    expect(checkLevels({ signal: "BUY", stopLoss: 95, target1: 105, target2: 110, target3: 115 }, 100)).toEqual([]);
  });
  it("flags levels on the wrong side or far from the live price", () => {
    const w = checkLevels({ signal: "BUY", stopLoss: 105, target1: 99, target2: 200, target3: 0 }, 100);
    expect(w.join(" ")).toMatch(/target2.*30%/);
    expect(w.join(" ")).toMatch(/target3 is missing/);
    expect(w.join(" ")).toMatch(/For a BUY/);
  });
});
