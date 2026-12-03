import type { Timeframe } from "../../data/watchlist";
import { log } from "../http";
import { getCandles, INTERVAL_MS, resolveMarketSymbol } from "../marketData";
import { query } from "../store";
import { insertChained } from "./chain";
import type { RankingReport } from "./ranking";
import { mapLimit } from "./scanner";

/**
 * The ranking side of the track record. Each ranking the app produces is written once per
 * universe, timeframe and bar, before its outcome exists, with every member's score, bucket and
 * price. When the horizon has passed, the realised returns are appended: rank IC, the top and
 * bottom buckets against the equal-weight universe, and the long-short spread (before costs; the
 * track record applies costs from the turnover between consecutive snapshots).
 */

export interface SnapshotMember {
  id: string;
  score: number;
  bucket: number;
  price: number;
}

export function recordRankSnapshot(r: RankingReport, source: "user" | "shadow"): number {
  if (!r.scoringTime || r.rows.length < 8) return 0;
  const members: SnapshotMember[] = r.rows.map((x) => ({ id: x.id, score: Math.round(x.score * 1e6) / 1e6, bucket: x.bucket, price: x.last }));
  return insertChained(
    "rank",
    `INSERT OR IGNORE INTO rank_snapshots (created_at, source, universe, timeframe, horizon_bars, bar_time, due_time, model_version, status, cost_pct, members)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      new Date().toISOString(),
      source,
      r.universe,
      r.timeframe,
      r.horizonBars,
      r.scoringTime,
      r.scoringTime + (r.horizonBars + 1) * INTERVAL_MS[r.timeframe],
      r.modelVersion,
      r.status,
      r.validation?.costPct ?? 0.14,
      JSON.stringify(members),
    ]
  );
}

interface SnapRow {
  id: number;
  universe: string;
  timeframe: string;
  horizon_bars: number;
  bar_time: number;
  due_time: number;
  members: string;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function ranks(v: number[]) {
  const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(v.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) out[idx[k][1]] = (i + j) / 2;
    i = j + 1;
  }
  return out;
}

export function spearmanIc(a: number[], b: number[]): number | null {
  if (a.length < 3) return null;
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Pure scoring of one snapshot from realised member returns (exported for tests). */
export function scoreSnapshot(members: SnapshotMember[], returns: Map<string, number>) {
  const got = members.filter((m) => returns.has(m.id));
  const q = Math.max(...members.map((m) => m.bucket));
  const r = (ms: SnapshotMember[]) => mean(ms.map((m) => returns.get(m.id) as number));
  const uni = r(got);
  const top = got.filter((m) => m.bucket === 1);
  const bottom = got.filter((m) => m.bucket === q);
  return {
    resolved: got.length,
    ic: spearmanIc(got.map((m) => m.score), got.map((m) => Math.log(1 + (returns.get(m.id) as number)))),
    topExcess: top.length ? r(top) - uni : 0,
    bottomExcess: bottom.length ? r(bottom) - uni : 0,
    longShort: top.length && bottom.length ? r(top) - r(bottom) : 0,
  };
}

/** Appends outcomes for ranking snapshots whose horizon has passed. */
export async function resolveDueRankings(maxSnapshots = 3) {
  const due = query<SnapRow>(
    `SELECT s.* FROM rank_snapshots s LEFT JOIN rank_outcomes o ON o.snapshot_id = s.id
     WHERE o.snapshot_id IS NULL AND s.due_time <= ? ORDER BY s.due_time LIMIT ?`,
    [Date.now(), maxSnapshots]
  );
  let resolved = 0;
  for (const s of due) {
    const tf = s.timeframe as Timeframe;
    const ms = INTERVAL_MS[tf];
    const key = Math.floor(s.bar_time / ms);
    const members = JSON.parse(s.members) as SnapshotMember[];
    const detail: { id: string; entry: number; exit: number; ret: number; note?: string }[] = [];
    await mapLimit(members, 2, async (m) => {
      try {
        const sym = await resolveMarketSymbol(m.id);
        const { closed } = await getCandles(sym, tf, 500);
        const i = closed.findIndex((c) => Math.floor(c.t / ms) === key);
        if (i < 0) return;
        let exit = closed[i + s.horizon_bars];
        let note: string | undefined;
        // A contract that stopped trading before the horizon (delisted) exits at its last price.
        const last = closed[closed.length - 1];
        if (!exit && last && Date.now() - last.t > 3 * ms + ms) {
          exit = last;
          note = "series ended before the horizon; exited at its last close";
        }
        if (!exit) return;
        detail.push({ id: m.id, entry: closed[i].c, exit: exit.c, ret: exit.c / closed[i].c - 1, ...(note ? { note } : {}) });
      } catch {
        // retried on the next run
      }
    });
    const overdue = Date.now() - s.due_time > 7 * 86_400_000;
    if (detail.length < members.length * 0.9 && !(overdue && detail.length >= 8)) continue;
    const sc = scoreSnapshot(members, new Map(detail.map((d) => [d.id, d.ret])));
    try {
      insertChained(
        "rank_outcome",
        `INSERT OR IGNORE INTO rank_outcomes (snapshot_id, evaluated_at, resolved_members, ic, top_excess, bottom_excess, long_short, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.id, new Date().toISOString(), sc.resolved, sc.ic, sc.topExcess, sc.bottomExcess, sc.longShort, JSON.stringify(detail.sort((a, b) => a.id.localeCompare(b.id)))]
      );
      resolved++;
    } catch (err) {
      log("rank_ledger.resolve_failed", { snapshot: s.id, error: (err as Error).message });
    }
  }
  return resolved;
}
