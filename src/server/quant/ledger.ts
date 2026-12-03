import type { Timeframe } from "../../data/watchlist";
import { log } from "../http";
import { getCandles, INTERVAL_MS, resolveMarketSymbol } from "../marketData";
import { query } from "../store";
import { insertChained } from "./chain";
import type { PredictionReport } from "./engine";
import { binomialZ, calibrationBins, type CalibrationBin } from "./metrics";

/**
 * The prediction audit trail. Each prediction is written before its outcome exists (one row per
 * instrument, timeframe, bar and model version) and is never updated: the database refuses
 * UPDATE and DELETE on it. Outcomes are appended later by resolveDuePredictions().
 */

export function recordPrediction(r: PredictionReport, source: "user" | "shadow"): boolean {
  if (!r.barTime || !r.price) return false;
  const changed = insertChained(
    "prediction",
    `INSERT OR IGNORE INTO predictions
       (created_at, source, instrument_id, exchange, asset_class, timeframe, horizon_bars, bar_time, due_time, model_version, data_version, provider, price, probability, decision, stop, target, gates, features)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      new Date().toISOString(),
      source,
      r.instrument.id,
      r.instrument.exchange,
      r.instrument.assetClass,
      r.timeframe,
      r.horizonBars,
      r.barTime,
      // The outcome is the close of the bar `horizon` bars after the prediction bar.
      r.barTime + (r.horizonBars + 1) * INTERVAL_MS[r.timeframe],
      r.modelVersion,
      r.dataVersion,
      r.provider,
      r.price,
      r.probabilityUp,
      r.decision,
      r.risk.stop,
      r.risk.target,
      JSON.stringify(r.gates.filter((g) => !g.passed).map((g) => g.key)),
      r.features ? JSON.stringify(r.features) : null,
    ]
  );
  return changed > 0;
}

interface PredRow {
  id: number;
  created_at: string;
  source: string;
  instrument_id: string;
  exchange: string;
  asset_class: string;
  timeframe: string;
  horizon_bars: number;
  bar_time: number;
  due_time: number;
  model_version: string;
  provider: string;
  price: number;
  probability: number | null;
  decision: string;
  stop: number | null;
  target: number | null;
  gates: string;
  evaluated_at: string | null;
  exit_time: number | null;
  exit_price: number | null;
  forward_return: number | null;
  up: number | null;
}

/** Appends outcomes for predictions whose horizon has passed. Uses the same data source as the prediction. */
export async function resolveDuePredictions(maxPerRun = 40) {
  const due = query<PredRow>(
    `SELECT p.* FROM predictions p LEFT JOIN prediction_outcomes o ON o.prediction_id = p.id
     WHERE o.prediction_id IS NULL AND p.due_time <= ? ORDER BY p.due_time LIMIT ?`,
    [Date.now(), maxPerRun]
  );
  let resolved = 0;
  const groups = new Map<string, PredRow[]>();
  for (const r of due) (groups.get(`${r.instrument_id}|${r.timeframe}`) ?? groups.set(`${r.instrument_id}|${r.timeframe}`, []).get(`${r.instrument_id}|${r.timeframe}`)!).push(r);
  for (const [k, rows] of groups) {
    const [id, tf] = k.split("|");
    try {
      const sym = await resolveMarketSymbol(id);
      const { closed } = await getCandles(sym, tf as Timeframe, 1500);
      for (const r of rows) {
        const i = closed.findIndex((c) => c.t === r.bar_time);
        if (i < 0) continue; // bar not in the window (too old or provider gap); retried next run
        const exit = closed[i + r.horizon_bars];
        if (!exit) continue;
        const fwd = Math.log(exit.c / closed[i].c);
        insertChained("outcome", `INSERT OR IGNORE INTO prediction_outcomes (prediction_id, evaluated_at, exit_time, exit_price, forward_return, up) VALUES (?, ?, ?, ?, ?, ?)`, [
          r.id,
          new Date().toISOString(),
          exit.t,
          exit.c,
          fwd,
          fwd > 0 ? 1 : 0,
        ]);
        resolved++;
      }
    } catch (err) {
      log("ledger.resolve_failed", { instrument: id, timeframe: tf, error: (err as Error).message });
    }
  }
  return resolved;
}

export interface LedgerSummary {
  total: number;
  resolved: number;
  pending: number;
  calls: number;
  resolvedCalls: number;
  callHitRate: number | null;
  callHitZ: number | null;
  avgCallReturnPct: number | null;
  brier: number | null;
  brierReference: number | null;
  calibration: CalibrationBin[];
}

function summarize(rows: PredRow[]): LedgerSummary {
  const res = rows.filter((r) => r.up !== null && r.probability !== null);
  const calls = rows.filter((r) => r.decision !== "NO_CALL");
  const rc = calls.filter((r) => r.up !== null);
  const hits = rc.filter((r) => (r.decision === "LONG" ? r.up === 1 : r.up === 0)).length;
  const base = res.length ? res.reduce((a, r) => a + (r.up as number), 0) / res.length : 0;
  return {
    total: rows.length,
    resolved: rows.filter((r) => r.up !== null).length,
    pending: rows.filter((r) => r.up === null).length,
    calls: calls.length,
    resolvedCalls: rc.length,
    callHitRate: rc.length ? hits / rc.length : null,
    callHitZ: rc.length ? binomialZ(hits, rc.length, 0.5) : null,
    avgCallReturnPct: rc.length ? (rc.reduce((a, r) => a + (r.decision === "LONG" ? 1 : -1) * (r.forward_return as number), 0) / rc.length) * 100 : null,
    brier: res.length ? res.reduce((a, r) => a + ((r.probability as number) - (r.up as number)) ** 2, 0) / res.length : null,
    // In hindsight reference (realised base rate); shown as context, labelled as such in the UI.
    brierReference: res.length ? res.reduce((a, r) => a + (base - (r.up as number)) ** 2, 0) / res.length : null,
    calibration: calibrationBins(
      res.map((r) => r.probability as number),
      res.map((r) => r.up as number)
    ),
  };
}

export function ledgerReport(filter: { instrumentId?: string; timeframe?: string; source?: string; limit?: number } = {}) {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filter.instrumentId) where.push("p.instrument_id = ?"), params.push(filter.instrumentId);
  if (filter.timeframe) where.push("p.timeframe = ?"), params.push(filter.timeframe);
  if (filter.source) where.push("p.source = ?"), params.push(filter.source);
  const rows = query<PredRow>(
    `SELECT p.*, o.evaluated_at, o.exit_time, o.exit_price, o.forward_return, o.up
     FROM predictions p LEFT JOIN prediction_outcomes o ON o.prediction_id = p.id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY p.id DESC LIMIT 5000`,
    params
  );
  const by = (key: (r: PredRow) => string) => {
    const m = new Map<string, PredRow[]>();
    for (const r of rows) (m.get(key(r)) ?? m.set(key(r), []).get(key(r))!).push(r);
    return Object.fromEntries([...m].map(([k, v]) => [k, summarize(v)]));
  };
  return {
    overall: summarize(rows),
    byAssetClass: by((r) => r.asset_class),
    byTimeframe: by((r) => r.timeframe),
    byModel: by((r) => r.model_version),
    bySource: by((r) => r.source),
    recent: rows.slice(0, filter.limit ?? 100).map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      source: r.source,
      instrumentId: r.instrument_id,
      assetClass: r.asset_class,
      timeframe: r.timeframe,
      horizonBars: r.horizon_bars,
      barTime: r.bar_time,
      dueTime: r.due_time,
      modelVersion: r.model_version,
      provider: r.provider,
      price: r.price,
      probability: r.probability,
      decision: r.decision,
      blockedBy: JSON.parse(r.gates) as string[],
      outcome:
        r.up === null
          ? null
          : {
              exitTime: r.exit_time,
              exitPrice: r.exit_price,
              forwardReturnPct: ((Math.exp(r.forward_return as number) - 1) * 100),
              up: r.up === 1,
              correct: r.decision === "NO_CALL" ? null : r.decision === "LONG" ? r.up === 1 : r.up === 0,
            },
    })),
  };
}
