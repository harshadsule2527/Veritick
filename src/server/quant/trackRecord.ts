import { query } from "../store";
import { calibrationBins, type CalibrationBin } from "./metrics";
import { canonical, chainEntries, verifyChain, type ChainEntry, type ChainVerification } from "./chain";
import type { SnapshotMember } from "./rankLedger";

/**
 * The track record: what the live, append-only ledger says about the models, with the statistics
 * stated honestly. Only predictions whose outcome is known are counted or shown; pending ones are
 * visible only as hash commitments in the chain, so open calls never leak and nobody can say the
 * record was written after the fact.
 *
 * Significance uses non-overlapping calls only: consecutive hourly calls on one instrument share
 * most of their outcome window, and counting them separately would overstate the evidence.
 */

const COST_PCT: Record<string, (tf: string) => number> = {
  crypto: () => 0.14,
  index: () => 0.06,
  equity: (tf) => (tf === "1D" ? 0.3 : 0.12),
};
export const callCostPct = (assetClass: string, tf: string) => (COST_PCT[assetClass] ?? COST_PCT.equity)(tf);

export const MIN_INDEPENDENT = 30;

export interface Verdict {
  level: "early" | "none" | "evidence" | "worse";
  title: string;
  detail: string;
}

export interface CallStats {
  calls: number; // resolved directional calls
  independent: number; // non-overlapping subset used for significance
  hits: number; // among independent
  hitRate: number | null;
  ci95: [number, number] | null; // Wilson interval
  pValue: number | null; // one-sided exact binomial vs 50%
  meanGrossPct: number | null; // all resolved calls
  meanNetPct: number | null;
  verdict: Verdict;
}

export interface RankStats {
  snapshots: number;
  meanIc: number | null;
  icT: number | null;
  icPositive: number | null;
  meanTopNetPct: number | null; // top bucket vs universe, after costs on top-bucket turnover
  meanLongShortPct: number | null; // before costs
  verdict: Verdict;
}

interface Row {
  id: number;
  created_at: string;
  instrument_id: string;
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
  exit_time: number | null;
  exit_price: number | null;
  forward_return: number | null;
  up: number | null;
}

interface SnapRow {
  id: number;
  created_at: string;
  universe: string;
  timeframe: string;
  horizon_bars: number;
  bar_time: number;
  model_version: string;
  status: string;
  cost_pct: number;
  members: string;
  evaluated_at: string | null;
  resolved_members: number | null;
  ic: number | null;
  top_excess: number | null;
  bottom_excess: number | null;
  long_short: number | null;
}

// ---------- statistics ----------

export function wilson(hits: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null;
  const p = hits / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [(c - h) / d, (c + h) / d];
}

/** P(X ≥ hits) for X ~ Binomial(n, 0.5), computed exactly in log space. */
export function binomialUpperP(hits: number, n: number): number | null {
  if (!n) return null;
  const ln2n = n * Math.LN2;
  // log C(n, k) built incrementally from k = 0.
  let logC = 0;
  const terms: number[] = [];
  for (let k = 0; k <= n; k++) {
    if (k > 0) logC += Math.log((n - k + 1) / k);
    if (k >= hits) terms.push(logC - ln2n);
  }
  const m = Math.max(...terms);
  return Math.min(1, Math.exp(m) * terms.reduce((a, t) => a + Math.exp(t - m), 0));
}

/** Keeps, per instrument and timeframe, only calls made after the previous kept call's outcome. */
export function nonOverlapping<T extends { instrument_id: string; timeframe: string; bar_time: number; due_time: number }>(rows: T[]): T[] {
  const sorted = [...rows].sort((a, b) => a.bar_time - b.bar_time);
  const next = new Map<string, number>();
  const out: T[] = [];
  for (const r of sorted) {
    const k = `${r.instrument_id}|${r.timeframe}`;
    if (r.bar_time >= (next.get(k) ?? -Infinity)) {
      out.push(r);
      next.set(k, r.due_time);
    }
  }
  return out;
}

const correct = (r: Row) => (r.decision === "LONG" ? r.up === 1 : r.up === 0);
const signedPct = (r: Row) => (r.decision === "LONG" ? 1 : -1) * (Math.exp(r.forward_return as number) - 1) * 100;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function callStats(resolvedCalls: Row[]): CallStats {
  const ind = nonOverlapping(resolvedCalls);
  const hits = ind.filter(correct).length;
  const n = ind.length;
  // Returns use the same independent subset as the hit rate, so the verdict's two tests agree.
  const gross = ind.map(signedPct);
  const net = ind.map((r, i) => gross[i] - callCostPct(r.asset_class, r.timeframe));
  const ci = wilson(hits, n);
  const p = binomialUpperP(hits, n);
  const meanNet = mean(net);
  let verdict: Verdict;
  if (n < MIN_INDEPENDENT) {
    verdict = { level: "early", title: "Too early to judge", detail: `${n} of the ${MIN_INDEPENDENT} independent scored calls needed before any conclusion.` };
  } else if (p !== null && p < 0.05 && (meanNet ?? 0) > 0) {
    verdict = { level: "evidence", title: "Evidence of skill", detail: `Hit rate ${((hits / n) * 100).toFixed(1)}% on ${n} independent calls (p = ${p.toFixed(3)}), positive after costs.` };
  } else if (ci && ci[1] < 0.5) {
    verdict = { level: "worse", title: "Worse than chance", detail: `Hit rate ${((hits / n) * 100).toFixed(1)}%; the 95% interval lies below 50%.` };
  } else {
    verdict = { level: "none", title: "No evidence of skill", detail: `Hit rate ${((hits / n) * 100).toFixed(1)}% on ${n} independent calls (p = ${(p ?? 1).toFixed(3)})${(meanNet ?? 0) <= 0 ? ", not positive after costs" : ""}.` };
  }
  return { calls: resolvedCalls.length, independent: n, hits, hitRate: n ? hits / n : null, ci95: ci, pValue: p, meanGrossPct: mean(gross), meanNetPct: meanNet, verdict };
}

export function rankStats(resolved: SnapRow[]): RankStats {
  // Turnover cost: share of the top bucket replaced since the previous snapshot of that universe.
  const byUni = new Map<string, SnapRow[]>();
  for (const s of resolved) (byUni.get(`${s.universe}|${s.timeframe}`) ?? byUni.set(`${s.universe}|${s.timeframe}`, []).get(`${s.universe}|${s.timeframe}`)!).push(s);
  const nets: number[] = [];
  for (const list of byUni.values()) {
    list.sort((a, b) => a.bar_time - b.bar_time);
    let prev: Set<string> | null = null;
    for (const s of list) {
      const top = new Set((JSON.parse(s.members) as SnapshotMember[]).filter((m) => m.bucket === 1).map((m) => m.id));
      const turnover = prev ? [...top].filter((x) => !prev!.has(x)).length / Math.max(1, top.size) : 1;
      // Snapshots overlap (one per bar, H-bar horizon); a position held for H bars is rebalanced
      // once per H snapshots, so the cost is spread across them.
      nets.push((s.top_excess as number) * 100 - (turnover * s.cost_pct) / Math.max(1, s.horizon_bars));
      prev = top;
    }
  }
  const ics = resolved.map((s) => s.ic).filter((v): v is number => v !== null);
  const n = ics.length;
  const m = mean(ics);
  const sd = n > 1 ? Math.sqrt(ics.reduce((a, v) => a + (v - (m as number)) ** 2, 0) / (n - 1)) : 0;
  const H = resolved[0]?.horizon_bars ?? 5;
  const t = n > 1 && sd > 0 ? ((m as number) / sd) * Math.sqrt(n / H) : null;
  const topNet = mean(nets);
  let verdict: Verdict;
  if (n < MIN_INDEPENDENT) verdict = { level: "early", title: "Too early to judge", detail: `${n} of the ${MIN_INDEPENDENT} scored daily snapshots needed before any conclusion.` };
  else if ((t ?? 0) >= 2 && (topNet ?? 0) > 0) verdict = { level: "evidence", title: "Evidence of skill", detail: `Mean rank IC ${(m as number).toFixed(3)} (t ${(t as number).toFixed(2)}), top bucket positive after costs.` };
  else if ((t ?? 0) <= -2) verdict = { level: "worse", title: "Worse than chance", detail: `Mean rank IC ${(m as number).toFixed(3)} (t ${(t as number).toFixed(2)}).` };
  else verdict = { level: "none", title: "No evidence of skill", detail: `Mean rank IC ${(m ?? 0).toFixed(3)} (t ${(t ?? 0).toFixed(2)})${(topNet ?? 0) <= 0 ? ", top bucket not positive after costs" : ""}.` };
  return {
    snapshots: resolved.length,
    meanIc: m,
    icT: t,
    icPositive: n ? ics.filter((v) => v > 0).length / n : null,
    meanTopNetPct: topNet,
    meanLongShortPct: mean(resolved.map((s) => (s.long_short as number) * 100)),
    verdict,
  };
}

// ---------- the report ----------

export interface PublicCallRecord {
  id: number;
  createdAt: string;
  instrument: string;
  timeframe: string;
  horizonBars: number;
  barTime: number;
  model: string;
  provider: string;
  probability: number | null;
  decision: string;
  entry: number;
  exitTime: number;
  exit: number;
  returnPct: number;
  correct: boolean | null;
  chainSeq: number | null;
}

export interface TrackRecord {
  generatedAt: string;
  firstPrediction: string | null;
  lastPrediction: string | null;
  counts: { predictions: number; resolved: number; pending: number; calls: number; resolvedCalls: number; noCalls: number; snapshots: number; resolvedSnapshots: number };
  calls: CallStats;
  byModel: Record<string, CallStats>;
  byAssetClass: Record<string, CallStats>;
  byTimeframe: Record<string, CallStats>;
  callCurve: { t: number; equity: number }[]; // 100 + cumulative net % of independent calls (equal stake)
  probability: { n: number; brier: number | null; brierCoin: number; skillVsCoin: number | null; calibration: CalibrationBin[] };
  monthly: { month: string; predictions: number; calls: number; scoredCalls: number; independent: number; hitRate: number | null; netPct: number | null }[];
  rankings: { overall: RankStats; byUniverse: Record<string, RankStats>; curves: { label: string; points: { t: number; equity: number }[] }[] };
  recentCalls: PublicCallRecord[];
  recentSnapshots: { id: number; universe: string; timeframe: string; barTime: number; model: string; status: string; ic: number | null; topExcessPct: number; longShortPct: number; members: number; chainSeq: number | null }[];
  chain: ChainVerification;
  method: string[];
}

function toRecord(r: Row, seqOf: Map<string, number>): PublicCallRecord {
  return {
    id: r.id,
    createdAt: r.created_at,
    instrument: r.instrument_id,
    timeframe: r.timeframe,
    horizonBars: r.horizon_bars,
    barTime: r.bar_time,
    model: r.model_version,
    provider: r.provider,
    probability: r.probability,
    decision: r.decision,
    entry: r.price,
    exitTime: r.exit_time as number,
    exit: r.exit_price as number,
    returnPct: (Math.exp(r.forward_return as number) - 1) * 100,
    correct: correct(r),
    chainSeq: seqOf.get(`prediction:${r.id}`) ?? null,
  };
}

function loadRows() {
  const rows = query<Row>(
    `SELECT p.id, p.created_at, p.instrument_id, p.asset_class, p.timeframe, p.horizon_bars, p.bar_time, p.due_time, p.model_version, p.provider, p.price, p.probability, p.decision,
            o.exit_time, o.exit_price, o.forward_return, o.up
     FROM predictions p LEFT JOIN prediction_outcomes o ON o.prediction_id = p.id ORDER BY p.id`
  );
  const snaps = query<SnapRow>(
    `SELECT s.*, o.evaluated_at, o.resolved_members, o.ic, o.top_excess, o.bottom_excess, o.long_short
     FROM rank_snapshots s LEFT JOIN rank_outcomes o ON o.snapshot_id = s.id ORDER BY s.id`
  );
  return { rows, snaps };
}

const group = <T,>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of xs) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))!).push(x);
  return m;
};

export function trackRecord(): TrackRecord {
  const { rows, snaps } = loadRows();
  const chain = verifyChain();
  const seqOf = new Map(chainEntries().map((e) => [`${e.kind}:${e.ref_id}`, e.seq]));
  const resolved = rows.filter((r) => r.up !== null);
  const calls = rows.filter((r) => r.decision !== "NO_CALL");
  const rc = resolved.filter((r) => r.decision !== "NO_CALL");
  const byKey = (key: (r: Row) => string) => Object.fromEntries([...group(rc, key)].map(([k, v]) => [k, callStats(v)]));

  // Equity curve over independent calls in outcome order, equal stake, simple sum of net returns.
  let eq = 100;
  const callCurve = nonOverlapping(rc)
    .sort((a, b) => (a.exit_time as number) - (b.exit_time as number))
    .map((r) => ({ t: r.exit_time as number, equity: (eq += signedPct(r) - callCostPct(r.asset_class, r.timeframe)) }));
  if (callCurve.length) callCurve.unshift({ t: nonOverlapping(rc).reduce((a, r) => Math.min(a, r.bar_time), Infinity), equity: 100 });

  const probRows = resolved.filter((r) => r.probability !== null);
  const brier = probRows.length ? probRows.reduce((a, r) => a + ((r.probability as number) - (r.up as number)) ** 2, 0) / probRows.length : null;

  const independentIds = new Set(nonOverlapping(rc).map((r) => r.id));
  const monthly = [...group(rows, (r) => r.created_at.slice(0, 7))]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, rs]) => {
      const sc = rs.filter((r) => r.decision !== "NO_CALL" && r.up !== null);
      const ind = sc.filter((r) => independentIds.has(r.id));
      return {
        month,
        predictions: rs.length,
        calls: rs.filter((r) => r.decision !== "NO_CALL").length,
        scoredCalls: sc.length,
        independent: ind.length,
        hitRate: ind.length ? ind.filter(correct).length / ind.length : null,
        netPct: mean(ind.map((r) => signedPct(r) - callCostPct(r.asset_class, r.timeframe))),
      };
    });

  const rs = snaps.filter((s) => s.evaluated_at !== null);
  const curves = [...group(rs, (s) => `${s.universe} ${s.timeframe}`)].map(([label, list]) => {
    list.sort((a, b) => a.bar_time - b.bar_time);
    // Non-overlapping: every H-th snapshot, as if the top bucket were held for the full horizon.
    const H = list[0].horizon_bars;
    let e = 100;
    const pts = list.filter((_, i) => i % H === 0).map((s) => ({ t: s.bar_time, equity: (e += (s.top_excess as number) * 100 - s.cost_pct) }));
    return { label, points: pts.length ? [{ t: pts[0].t - 1, equity: 100 }, ...pts] : [] };
  });

  return {
    generatedAt: new Date().toISOString(),
    firstPrediction: rows[0]?.created_at ?? null,
    lastPrediction: rows[rows.length - 1]?.created_at ?? null,
    counts: {
      predictions: rows.length,
      resolved: resolved.length,
      pending: rows.length - resolved.length,
      calls: calls.length,
      resolvedCalls: rc.length,
      noCalls: rows.length - calls.length,
      snapshots: snaps.length,
      resolvedSnapshots: rs.length,
    },
    calls: callStats(rc),
    byModel: byKey((r) => r.model_version),
    byAssetClass: byKey((r) => r.asset_class),
    byTimeframe: byKey((r) => r.timeframe),
    callCurve,
    probability: {
      n: probRows.length,
      brier,
      brierCoin: 0.25,
      skillVsCoin: brier === null ? null : 1 - brier / 0.25,
      calibration: calibrationBins(probRows.map((r) => r.probability as number), probRows.map((r) => r.up as number)),
    },
    monthly,
    rankings: {
      overall: rankStats(rs),
      byUniverse: Object.fromEntries([...group(rs, (s) => `${s.universe} ${s.timeframe}`)].map(([k, v]) => [k, rankStats(v)])),
      curves: curves.filter((c) => c.points.length > 1),
    },
    recentCalls: rc.slice(-200).reverse().map((r) => toRecord(r, seqOf)),
    recentSnapshots: rs
      .slice(-60)
      .reverse()
      .map((s) => ({
        id: s.id,
        universe: s.universe,
        timeframe: s.timeframe,
        barTime: s.bar_time,
        model: s.model_version,
        status: s.status,
        ic: s.ic,
        topExcessPct: (s.top_excess as number) * 100,
        longShortPct: (s.long_short as number) * 100,
        members: s.resolved_members as number,
        chainSeq: seqOf.get(`rank:${s.id}`) ?? null,
      })),
    chain,
    method: [
      "Every prediction and ranking is written to an append-only ledger when it is made, before its outcome exists, and scored automatically when its horizon passes. Nothing here is backtested.",
      `Directional calls are judged on non-overlapping calls only (per instrument and timeframe, a call counts only if it was made after the previous counted call's outcome), with an exact one-sided binomial test against 50% and a Wilson 95% interval. A verdict needs at least ${MIN_INDEPENDENT} independent scored calls.`,
      "Net returns are averaged over the same independent calls and subtract a round-trip cost per call: 0.14% for crypto perpetuals, 0.06% for index futures, 0.30% for Indian equity delivery and 0.12% for intraday. Funding and taxes are not included.",
      "Rankings are judged on rank IC (overlap-adjusted t-statistic) and on the top bucket against the equal-weight universe after turnover costs.",
      "No-calls are part of the record: the engine abstains whenever its own validation does not support a call, and those abstentions are counted and kept.",
      "Pending predictions are shown only as SHA-256 commitments in the hash chain until they are scored, so open calls are not disclosed and cannot be rewritten later.",
    ],
  };
}

// ---------- exports for independent verification ----------

/** Chain entries for everything, and full row payloads only for resolved records (commit-reveal). */
export function chainExport() {
  const entries = chainEntries();
  const resolvedPred = new Set(query<{ id: number }>("SELECT prediction_id AS id FROM prediction_outcomes").map((r) => r.id));
  const resolvedRank = new Set(query<{ id: number }>("SELECT snapshot_id AS id FROM rank_outcomes").map((r) => r.id));
  const reveal = (e: ChainEntry) =>
    e.kind === "prediction" || e.kind === "outcome" ? resolvedPred.has(e.ref_id) : resolvedRank.has(e.ref_id);
  const payloads: Record<string, string> = {};
  const fetchRow = (e: ChainEntry) => {
    const t = { prediction: ["predictions", "id"], outcome: ["prediction_outcomes", "prediction_id"], rank: ["rank_snapshots", "id"], rank_outcome: ["rank_outcomes", "snapshot_id"] }[e.kind];
    return query<Record<string, unknown>>(`SELECT * FROM ${t[0]} WHERE ${t[1]} = ?`, [e.ref_id])[0];
  };
  for (const e of entries) {
    if (!reveal(e)) continue;
    const row = fetchRow(e);
    if (row) payloads[`${e.kind}:${e.ref_id}`] = canonical(row);
  }
  return {
    generatedAt: new Date().toISOString(),
    algorithm: {
      payloadHash: "sha256(canonical JSON of the row: keys sorted, JSON.stringify without spaces)",
      linkHash: 'sha256(prev_hash + "|" + kind + "|" + ref_id + "|" + payload_hash)',
      genesis: "0".repeat(64),
      revealed: "Payloads are included only for scored records; pending records appear as commitments (payload_hash) only.",
    },
    entries,
    payloads,
  };
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Every scored directional call, oldest first. */
export function callsCsv() {
  const seqOf = new Map(chainEntries().map((e) => [`${e.kind}:${e.ref_id}`, e.seq]));
  const rows = loadRows().rows.filter((r) => r.up !== null && r.decision !== "NO_CALL");
  const cols: (keyof PublicCallRecord)[] = ["id", "createdAt", "instrument", "timeframe", "horizonBars", "barTime", "model", "provider", "probability", "decision", "entry", "exitTime", "exit", "returnPct", "correct", "chainSeq"];
  return [cols.join(","), ...rows.map((r) => toRecord(r, seqOf)).map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}
