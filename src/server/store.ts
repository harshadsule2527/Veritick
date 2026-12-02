import crypto from "crypto";
import fs from "fs";
import { createRequire } from "module";
import path from "path";
import initSqlJs, { type Database, type SqlValue } from "sql.js";

/**
 * Durable state in a single SQLite file (sql.js, so no native build step). The database lives in
 * memory and is written to disk atomically (temp file + fsync + rename) after every change, which
 * is cheap at the size of a single-user trading log.
 *
 * Until init() runs (e.g. in unit tests) every call is a no-op and callers fall back to memory.
 */

let db: Database | null = null;
let filePath = "";

const MIGRATIONS = [
  `CREATE TABLE orders (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts TEXT NOT NULL,
     broker TEXT NOT NULL,
     mode TEXT NOT NULL,
     source TEXT NOT NULL,
     order_id TEXT NOT NULL,
     symbol TEXT NOT NULL,
     side TEXT NOT NULL,
     type TEXT,
     qty REAL,
     price REAL,
     status TEXT,
     data TEXT NOT NULL
   );
   CREATE INDEX orders_broker_mode ON orders (broker, mode, id DESC);
   CREATE TABLE audit (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts TEXT NOT NULL,
     event TEXT NOT NULL,
     data TEXT NOT NULL
   );
   CREATE INDEX audit_ts ON audit (ts);
   CREATE TABLE kv (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     updated TEXT NOT NULL
   );`,
];

const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"; // exists but owned by another user
  }
};

/**
 * One server per data folder: each process keeps the database in memory and rewrites the file,
 * so two processes on the same folder would silently overwrite each other's orders.
 */
function acquireLock(dir: string) {
  const lockPath = path.join(dir, "tradevisor.lock");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockPath, String(process.pid), { flag: "wx" });
      process.on("exit", () => {
        try {
          if (fs.readFileSync(lockPath, "utf8") === String(process.pid)) fs.rmSync(lockPath);
        } catch {
          // already gone
        }
      });
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const owner = Number(fs.readFileSync(lockPath, "utf8"));
      if (owner === process.pid) return; // re-opened by this process
      if (owner && pidAlive(owner)) {
        throw new Error(`Another TradeVisor server (pid ${owner}) is already using ${dir}. Stop it first, or set a different DATA_DIR.`);
      }
      fs.rmSync(lockPath, { force: true }); // stale lock from a crashed process
    }
  }
}

export async function initStore(dataDir: string) {
  fs.mkdirSync(dataDir, { recursive: true });
  acquireLock(path.resolve(dataDir));
  filePath = path.join(path.resolve(dataDir), "tradevisor.sqlite");
  const require = createRequire(path.join(process.cwd(), "package.json"));
  const SQL = await initSqlJs({ locateFile: (f: string) => require.resolve(`sql.js/dist/${f}`) });
  db = fs.existsSync(filePath) ? new SQL.Database(fs.readFileSync(filePath)) : new SQL.Database();
  db.run("PRAGMA foreign_keys = ON");

  const version = Number(db.exec("PRAGMA user_version")[0]?.values[0][0] ?? 0);
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.run("BEGIN");
    db.run(MIGRATIONS[v]);
    db.run(`PRAGMA user_version = ${v + 1}`);
    db.run("COMMIT");
  }
  // Keep the audit trail for a year; orders are kept forever.
  db.run("DELETE FROM audit WHERE ts < ?", [new Date(Date.now() - 365 * 86_400_000).toISOString()]);
  flush();
  return filePath;
}

export const storeReady = () => db !== null;

/** Atomically writes the in-memory database to disk. */
export function flush() {
  if (!db) return;
  const tmp = `${filePath}.tmp`;
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeSync(fd, db.export());
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filePath);
}

function run(sql: string, params: SqlValue[] = []) {
  if (!db) return;
  db.run(sql, params);
  flush();
}

function all<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
  if (!db) return [];
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject() as T);
    return rows;
  } finally {
    stmt.free();
  }
}

// ---------- Orders ----------

export interface StoredOrder {
  broker: "binance" | "angelone";
  mode: string;
  source: string;
  orderId: string;
  symbol: string;
  side: string;
  type?: string;
  qty?: number;
  price?: number;
  status?: string;
}

export function saveOrder(o: StoredOrder, full: unknown) {
  run(
    `INSERT INTO orders (ts, broker, mode, source, order_id, symbol, side, type, qty, price, status, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [new Date().toISOString(), o.broker, o.mode, o.source, o.orderId, o.symbol, o.side, o.type ?? null, o.qty ?? null, o.price ?? null, o.status ?? null, JSON.stringify(full)]
  );
}

/** Most recent orders for a broker and mode, as the objects originally saved. */
export function recentOrders<T>(broker: string, mode: string, limit = 200): T[] | null {
  if (!db) return null;
  return all<{ data: string }>("SELECT data FROM orders WHERE broker = ? AND mode = ? ORDER BY id DESC LIMIT ?", [broker, mode, limit]).map((r) => JSON.parse(r.data));
}

// ---------- Audit ----------

export function saveAudit(event: string, data: Record<string, unknown>) {
  run("INSERT INTO audit (ts, event, data) VALUES (?, ?, ?)", [new Date().toISOString(), event, JSON.stringify(data)]);
}

export function recentAudit(limit = 200) {
  return all<{ ts: string; event: string; data: string }>("SELECT ts, event, data FROM audit ORDER BY id DESC LIMIT ?", [limit]).map((r) => ({
    ts: r.ts,
    event: r.event,
    data: JSON.parse(r.data),
  }));
}

// ---------- Key-value state ----------

export function setState(key: string, value: unknown) {
  run("INSERT INTO kv (key, value, updated) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated = excluded.updated", [
    key,
    JSON.stringify(value),
    new Date().toISOString(),
  ]);
}

export function getState<T>(key: string): T | undefined {
  const row = all<{ value: string }>("SELECT value FROM kv WHERE key = ?", [key])[0];
  return row ? (JSON.parse(row.value) as T) : undefined;
}

export function deleteState(key: string) {
  run("DELETE FROM kv WHERE key = ?", [key]);
}

// ---------- Secrets at rest ----------

/** AES-256-GCM with a key derived from SESSION_SECRET, for broker session tokens stored on disk. */
export function seal(plaintext: string, secret: string): string {
  const key = Buffer.from(crypto.hkdfSync("sha256", secret, "tradevisor", "store-seal-v1", 32));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function unseal(sealed: string, secret: string): string | null {
  try {
    const [iv, tag, enc] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const key = Buffer.from(crypto.hkdfSync("sha256", secret, "tradevisor", "store-seal-v1", 32));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  } catch {
    return null; // wrong secret or tampered data
  }
}
