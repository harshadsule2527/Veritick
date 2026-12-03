import { createHash } from "crypto";
import { execute, getState, lastInsertId, query, setState, transaction } from "../store";

/**
 * A hash chain over every ledger row (predictions, their outcomes, ranking snapshots and theirs).
 *
 *   payload_hash = sha256(canonical JSON of the row as stored)
 *   hash         = sha256(prev_hash + "|" + kind + "|" + ref_id + "|" + payload_hash)
 *
 * The first entry's prev_hash is 64 zeros. Rows and their chain entries are written in one
 * transaction. Database triggers already refuse UPDATE and DELETE; the chain adds evidence that
 * survives someone editing the file directly: changing, inserting or removing any row breaks every
 * hash after it, so a head hash published at time T pins the whole record up to T.
 *
 * Canonical JSON: the row's columns sorted by name, serialised with JSON.stringify (no spaces).
 */

export type ChainKind = "prediction" | "outcome" | "rank" | "rank_outcome";

const TABLES: Record<ChainKind, { table: string; key: string; time: string }> = {
  prediction: { table: "predictions", key: "id", time: "created_at" },
  outcome: { table: "prediction_outcomes", key: "prediction_id", time: "evaluated_at" },
  rank: { table: "rank_snapshots", key: "id", time: "created_at" },
  rank_outcome: { table: "rank_outcomes", key: "snapshot_id", time: "evaluated_at" },
};

export const GENESIS = "0".repeat(64);
export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export function canonical(row: Record<string, unknown>): string {
  return JSON.stringify(Object.fromEntries(Object.keys(row).sort().map((k) => [k, row[k]])));
}

export const linkHash = (prev: string, kind: string, ref: number, payloadHash: string) => sha256(`${prev}|${kind}|${ref}|${payloadHash}`);

export interface ChainEntry {
  seq: number;
  kind: ChainKind;
  ref_id: number;
  created_at: string;
  payload_hash: string;
  prev_hash: string;
  hash: string;
}

export function chainHead(): ChainEntry | null {
  return query<ChainEntry>("SELECT * FROM ledger_chain ORDER BY seq DESC LIMIT 1")[0] ?? null;
}

function appendChain(kind: ChainKind, ref: number) {
  const t = TABLES[kind];
  const row = query<Record<string, unknown>>(`SELECT * FROM ${t.table} WHERE ${t.key} = ?`, [ref])[0];
  if (!row) throw new Error(`ledger row ${kind} ${ref} not found`);
  const payload = sha256(canonical(row));
  const prev = chainHead()?.hash ?? GENESIS;
  execute("INSERT INTO ledger_chain (kind, ref_id, created_at, payload_hash, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?)", [
    kind,
    ref,
    new Date().toISOString(),
    payload,
    prev,
    linkHash(prev, kind, ref, payload),
  ]);
}

/**
 * Inserts one ledger row and its chain entry atomically. Returns the row's key, or 0 when the
 * insert was ignored (e.g. INSERT OR IGNORE hit the unique index).
 */
export function insertChained(kind: ChainKind, sql: string, params: (string | number | null)[]): number {
  return transaction(() => {
    if (!execute(sql, params)) return 0;
    const ref = lastInsertId();
    appendChain(kind, ref);
    return ref;
  });
}

const BACKFILL_KEY = "ledger_chain_backfill";

/**
 * One-time: chains rows written before the chain existed, oldest first. Recorded in the store so the
 * track record can say how many rows were chained after the fact (they are only as trustworthy as
 * the database was until then). Rows found unchained later are reported by verifyChain, never
 * silently chained.
 */
export function backfillChain(): { at: string; rows: number } {
  const done = getState<{ at: string; rows: number }>(BACKFILL_KEY);
  if (done) return done;
  const pending: { kind: ChainKind; ref: number; time: string }[] = [];
  for (const [kind, t] of Object.entries(TABLES) as [ChainKind, (typeof TABLES)[ChainKind]][]) {
    for (const r of query<{ ref: number; time: string }>(
      `SELECT x.${t.key} AS ref, x.${t.time} AS time FROM ${t.table} x LEFT JOIN ledger_chain c ON c.kind = ? AND c.ref_id = x.${t.key} WHERE c.seq IS NULL`,
      [kind]
    ))
      pending.push({ kind, ref: r.ref, time: r.time });
  }
  // Predictions before their outcomes: order by time, then by kind so a same-instant outcome follows.
  const order: Record<ChainKind, number> = { prediction: 0, rank: 1, outcome: 2, rank_outcome: 3 };
  pending.sort((a, b) => a.time.localeCompare(b.time) || order[a.kind] - order[b.kind] || a.ref - b.ref);
  transaction(() => pending.forEach((p) => appendChain(p.kind, p.ref)));
  const state = { at: new Date().toISOString(), rows: pending.length };
  setState(BACKFILL_KEY, state);
  return state;
}

export const backfillState = () => getState<{ at: string; rows: number }>(BACKFILL_KEY) ?? null;

export interface ChainVerification {
  ok: boolean;
  entries: number;
  head: { seq: number; hash: string; at: string } | null;
  problems: string[];
  unchained: number;
  backfilled: { at: string; rows: number } | null;
  checkedAt: string;
}

/** Recomputes every payload and link hash from the stored rows. */
export function verifyChain(): ChainVerification {
  const entries = query<ChainEntry>("SELECT * FROM ledger_chain ORDER BY seq");
  const rows = new Map<string, Record<string, unknown>>();
  let unchained = 0;
  for (const [kind, t] of Object.entries(TABLES) as [ChainKind, (typeof TABLES)[ChainKind]][]) {
    for (const r of query<Record<string, unknown>>(`SELECT * FROM ${t.table}`)) rows.set(`${kind}:${r[t.key]}`, r);
  }
  const problems: string[] = [];
  let prev = GENESIS;
  const seen = new Set<string>();
  for (const e of entries) {
    const key = `${e.kind}:${e.ref_id}`;
    seen.add(key);
    if (e.prev_hash !== prev) problems.push(`Entry ${e.seq}: previous-hash link is broken.`);
    if (linkHash(e.prev_hash, e.kind, e.ref_id, e.payload_hash) !== e.hash) problems.push(`Entry ${e.seq}: its hash does not match its contents.`);
    const row = rows.get(key);
    if (!row) problems.push(`Entry ${e.seq}: the ${e.kind} row ${e.ref_id} it commits to is missing.`);
    else if (sha256(canonical(row)) !== e.payload_hash) problems.push(`Entry ${e.seq}: the ${e.kind} row ${e.ref_id} was changed after it was recorded.`);
    prev = e.hash;
  }
  for (const key of rows.keys()) if (!seen.has(key)) unchained++;
  if (unchained) problems.push(`${unchained} ledger row(s) have no chain entry (inserted outside the app).`);
  const last = entries[entries.length - 1];
  return {
    ok: problems.length === 0,
    entries: entries.length,
    head: last ? { seq: last.seq, hash: last.hash, at: last.created_at } : null,
    problems: problems.slice(0, 20),
    unchained,
    backfilled: backfillState(),
    checkedAt: new Date().toISOString(),
  };
}

export function chainEntries(): ChainEntry[] {
  return query<ChainEntry>("SELECT * FROM ledger_chain ORDER BY seq");
}
