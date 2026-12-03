import fs from "fs";
import os from "os";
import path from "path";
import { beforeAll, describe, expect, it } from "vitest";
import { execute, initStore, query } from "../src/server/store";
import { backfillChain, canonical, GENESIS, insertChained, linkHash, sha256, verifyChain } from "../src/server/quant/chain";
import { binomialUpperP, callStats, chainExport, MIN_INDEPENDENT, nonOverlapping, trackRecord, wilson } from "../src/server/quant/trackRecord";
import { scoreSnapshot, spearmanIc } from "../src/server/quant/rankLedger";
import { renderTrackRecord } from "../src/server/routes/publicRecord";

const H = 3_600_000;

function insertPrediction(id: string, barTime: number, decision = "LONG", source = "shadow") {
  return insertChained(
    "prediction",
    `INSERT OR IGNORE INTO predictions (created_at, source, instrument_id, exchange, asset_class, timeframe, horizon_bars, bar_time, due_time, model_version, data_version, provider, price, probability, decision, stop, target, gates, features)
     VALUES (?, ?, ?, 'BINANCE', 'crypto', '1h', 8, ?, ?, 'test-model', 'd1', 'test', 100, 0.6, ?, NULL, NULL, '[]', NULL)`,
    [new Date(barTime).toISOString(), source, id, barTime, barTime + 9 * H, decision]
  );
}

function insertOutcome(predictionId: number, ret: number) {
  return insertChained(
    "outcome",
    `INSERT OR IGNORE INTO prediction_outcomes (prediction_id, evaluated_at, exit_time, exit_price, forward_return, up) VALUES (?, ?, ?, ?, ?, ?)`,
    [predictionId, new Date().toISOString(), Date.now(), 100 * Math.exp(ret), ret, ret > 0 ? 1 : 0]
  );
}

describe("statistics", () => {
  it("Wilson interval and exact binomial tail match known values", () => {
    const ci = wilson(60, 100)!;
    expect(ci[0]).toBeCloseTo(0.502, 3);
    expect(ci[1]).toBeCloseTo(0.6906, 3);
    expect(binomialUpperP(60, 100)!).toBeCloseTo(0.02844, 4);
    expect(binomialUpperP(0, 10)).toBeCloseTo(1, 10);
    expect(binomialUpperP(10, 10)).toBeCloseTo(1 / 1024, 10);
  });

  it("counts a call only after the previous counted call's outcome on the same instrument", () => {
    const rows = [0, 1, 2, 9, 10, 18].map((h) => ({ instrument_id: "A", timeframe: "1h", bar_time: h * H, due_time: h * H + 9 * H }));
    rows.push({ instrument_id: "B", timeframe: "1h", bar_time: 1 * H, due_time: 10 * H });
    const kept = nonOverlapping(rows);
    expect(kept.filter((r) => r.instrument_id === "A").map((r) => r.bar_time / H)).toEqual([0, 9, 18]);
    expect(kept.filter((r) => r.instrument_id === "B")).toHaveLength(1);
  });

  it("refuses a verdict before 30 independent calls", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: i, created_at: "", instrument_id: `X${i}`, asset_class: "crypto", timeframe: "1h", horizon_bars: 8, bar_time: i, due_time: i + 1,
      model_version: "m", provider: "p", price: 1, probability: 0.6, decision: "LONG", exit_time: 2, exit_price: 1.01, forward_return: 0.01, up: 1,
    }));
    const s = callStats(rows);
    expect(s.independent).toBe(12);
    expect(s.hitRate).toBe(1);
    expect(s.verdict.level).toBe("early");
    expect(s.verdict.detail).toContain(`${MIN_INDEPENDENT}`);
  });

  it("scores a ranking snapshot against the equal-weight universe", () => {
    const members = [
      { id: "a", score: 0.9, bucket: 1, price: 1 },
      { id: "b", score: 0.6, bucket: 2, price: 1 },
      { id: "c", score: 0.4, bucket: 2, price: 1 },
      { id: "d", score: 0.1, bucket: 3, price: 1 },
    ];
    const s = scoreSnapshot(members, new Map([["a", 0.1], ["b", 0.02], ["c", 0], ["d", -0.04]]));
    expect(s.resolved).toBe(4);
    expect(s.ic).toBeCloseTo(1);
    expect(s.topExcess).toBeCloseTo(0.1 - 0.02);
    expect(s.bottomExcess).toBeCloseTo(-0.04 - 0.02);
    expect(s.longShort).toBeCloseTo(0.14);
    expect(spearmanIc([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1);
  });
});

describe("hash-chained ledger", () => {
  beforeAll(async () => {
    await initStore(fs.mkdtempSync(path.join(os.tmpdir(), "tv-chain-")));
  });

  it("chains rows written before the chain existed, once", () => {
    // Simulate legacy rows inserted without a chain entry.
    execute(
      `INSERT INTO predictions (created_at, source, instrument_id, exchange, asset_class, timeframe, horizon_bars, bar_time, due_time, model_version, data_version, provider, price, probability, decision, stop, target, gates, features)
       VALUES ('2026-01-01T00:00:00.000Z', 'shadow', 'BINANCE:OLDUSDT', 'BINANCE', 'crypto', '1h', 8, 1, 2, 'old', 'd', 'p', 1, 0.5, 'NO_CALL', NULL, NULL, '[]', NULL)`
    );
    const first = backfillChain();
    expect(first.rows).toBe(1);
    expect(backfillChain()).toEqual(first);
    const v = verifyChain();
    expect(v.ok).toBe(true);
    expect(v.entries).toBe(1);
    expect(query<{ prev_hash: string }>("SELECT prev_hash FROM ledger_chain WHERE seq = 1")[0].prev_hash).toBe(GENESIS);
  });

  it("links every new row to the previous hash and verifies", () => {
    const base = Date.UTC(2026, 10, 1);
    const ids = [insertPrediction("BINANCE:AUSDT", base), insertPrediction("BINANCE:BUSDT", base), insertPrediction("BINANCE:CUSDT", base, "SHORT")];
    expect(ids.every((x) => x > 0)).toBe(true);
    expect(insertPrediction("BINANCE:AUSDT", base)).toBe(0); // duplicate bar: ignored, no chain entry
    insertOutcome(ids[0], 0.02);
    insertOutcome(ids[2], 0.01);
    const v = verifyChain();
    expect(v.ok).toBe(true);
    expect(v.entries).toBe(6);
    const [e5, e6] = query<{ prev_hash: string; hash: string; kind: string; ref_id: number; payload_hash: string }>("SELECT * FROM ledger_chain WHERE seq IN (5, 6) ORDER BY seq");
    expect(e6.prev_hash).toBe(e5.hash);
    expect(e6.hash).toBe(linkHash(e6.prev_hash, e6.kind, e6.ref_id, e6.payload_hash));
    const row = query<Record<string, unknown>>("SELECT * FROM prediction_outcomes WHERE prediction_id = ?", [ids[2]])[0];
    expect(e6.payload_hash).toBe(sha256(canonical(row)));
  });

  it("builds the track record from scored rows only and reveals only their payloads", () => {
    const tr = trackRecord();
    expect(tr.counts.predictions).toBe(4);
    expect(tr.counts.resolvedCalls).toBe(2);
    expect(tr.recentCalls.map((r) => r.correct).sort()).toEqual([false, true]); // LONG +2% right, SHORT +1% wrong
    expect(tr.chain.ok).toBe(true);
    const ex = chainExport();
    expect(ex.entries).toHaveLength(6);
    // Prediction 3 (BUSDT) is pending: committed in the chain, payload withheld.
    const pendingId = query<{ id: number }>("SELECT id FROM predictions WHERE instrument_id = 'BINANCE:BUSDT'")[0].id;
    expect(ex.payloads[`prediction:${pendingId}`]).toBeUndefined();
    expect(Object.keys(ex.payloads).filter((k) => k.startsWith("prediction:"))).toHaveLength(2);
    expect(Object.keys(ex.payloads).filter((k) => k.startsWith("outcome:"))).toHaveLength(2);
  });

  it("escapes instrument names on the public page", () => {
    const id = insertPrediction("<script>alert(1)</script>", Date.UTC(2026, 10, 2));
    insertOutcome(id, 0.03);
    const html = renderTrackRecord(trackRecord());
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/<script/i);
  });

  it("detects a row edited or deleted behind the app's back, and rows inserted outside it", () => {
    // Someone with file access removes the triggers and rewrites history.
    execute("DROP TRIGGER predictions_no_update");
    execute("UPDATE predictions SET price = 1 WHERE instrument_id = 'BINANCE:AUSDT'");
    let v = verifyChain();
    expect(v.ok).toBe(false);
    expect(v.problems.join(" ")).toMatch(/changed after it was recorded/);

    execute("DROP TRIGGER outcomes_no_delete");
    execute("DELETE FROM prediction_outcomes WHERE forward_return = 0.01");
    v = verifyChain();
    expect(v.problems.join(" ")).toMatch(/is missing/);

    execute(
      `INSERT INTO predictions (created_at, source, instrument_id, exchange, asset_class, timeframe, horizon_bars, bar_time, due_time, model_version, data_version, provider, price, probability, decision, stop, target, gates, features)
       VALUES ('2026-11-03T00:00:00.000Z', 'shadow', 'BINANCE:FAKEUSDT', 'BINANCE', 'crypto', '1h', 8, 5, 6, 'm', 'd', 'p', 1, 0.9, 'LONG', NULL, NULL, '[]', NULL)`
    );
    v = verifyChain();
    expect(v.unchained).toBe(1);
    expect(v.problems.join(" ")).toMatch(/no chain entry/);
  });
});
