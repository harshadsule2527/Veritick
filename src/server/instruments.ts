import fs from "fs/promises";
import path from "path";
import { config } from "./config";
import { log } from "./http";
import { istStartOfDay } from "./tradingState";

/**
 * Angel One instrument list (OpenAPIScripMaster.json, ~165k rows, ~40 MB), refreshed once a day
 * and cached on disk. Gives each tradable contract its token, lot size and tick size.
 */

const SCRIP_MASTER_URL = "https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json";

export interface Instrument {
  token: string;
  symbol: string; // trading symbol, e.g. RELIANCE-EQ, NIFTY29DEC2626000CE
  name: string; // underlying, e.g. RELIANCE, NIFTY
  exchange: string; // NSE, BSE, NFO, BFO, MCX, CDS, ...
  instrumentType: string; // "" for equity, OPTIDX, FUTSTK, AMXIDX (index, not tradable) ...
  expiry: string; // e.g. 29DEC2026, "" when none
  expiryTs: number | null;
  strike: number | null; // rupees
  lotSize: number;
  tickSize: number; // rupees (the file stores paise)
}

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

function parseExpiry(e: string): number | null {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(e);
  if (!m || MONTHS[m[2]] === undefined) return null;
  // Contracts expire at the end of the trading day (15:30 IST = 10:00 UTC).
  return Date.UTC(Number(m[3]), MONTHS[m[2]], Number(m[1]), 10, 0, 0);
}

export function parseRows(rows: any[]): Instrument[] {
  const out: Instrument[] = [];
  for (const r of rows) {
    if (!r?.token || !r?.symbol || !r?.exch_seg) continue;
    const strike = parseFloat(r.strike);
    out.push({
      token: String(r.token),
      symbol: String(r.symbol).toUpperCase(),
      name: String(r.name || "").toUpperCase(),
      exchange: String(r.exch_seg).toUpperCase(),
      instrumentType: String(r.instrumenttype || "").toUpperCase(),
      expiry: String(r.expiry || "").toUpperCase(),
      expiryTs: parseExpiry(String(r.expiry || "").toUpperCase()),
      strike: strike > 0 ? strike / 100 : null,
      lotSize: Math.max(1, parseInt(r.lotsize, 10) || 1),
      tickSize: (parseFloat(r.tick_size) || 0) / 100,
    });
  }
  return out;
}

let instruments: Instrument[] = [];
let bySymbol = new Map<string, Instrument>();
let byToken = new Map<string, Instrument>();
let loadedForDay = 0;
let loading: Promise<void> | null = null;

const key = (exchange: string, symbol: string) => `${exchange.toUpperCase()}:${symbol.toUpperCase()}`;

/** Replaces the in-memory list (also used by tests). */
export function setInstruments(list: Instrument[], day = istStartOfDay()) {
  instruments = list;
  bySymbol = new Map(list.map((i) => [key(i.exchange, i.symbol), i]));
  byToken = new Map(list.map((i) => [key(i.exchange, i.token), i]));
  loadedForDay = day;
}

async function loadFromDiskOrNetwork() {
  const day = istStartOfDay();
  const dayLabel = new Date(day + 5.5 * 3600_000).toISOString().slice(0, 10);
  const dir = path.resolve(config.INSTRUMENT_CACHE_DIR);
  const file = path.join(dir, `angel-scrip-master-${dayLabel}.json`);

  let raw: string | null = null;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch {
    const res = await fetch(SCRIP_MASTER_URL, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`Instrument list download failed (HTTP ${res.status})`);
    raw = await res.text();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file, raw);
    // Keep only today's file.
    for (const f of await fs.readdir(dir)) {
      if (f.startsWith("angel-scrip-master-") && f !== path.basename(file)) await fs.rm(path.join(dir, f), { force: true });
    }
  }
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length < 1000) throw new Error("Instrument list looks incomplete.");
  setInstruments(parseRows(rows), day);
  log("instruments.loaded", { count: instruments.length, day: dayLabel });
}

/** Loads today's list if needed. Throws if no list is available. */
export async function ensureInstruments(): Promise<void> {
  if (loadedForDay === istStartOfDay() && instruments.length) return;
  if (!loading) {
    loading = loadFromDiskOrNetwork().finally(() => {
      loading = null;
    });
  }
  try {
    await loading;
  } catch (err) {
    // A stale list is better than none for lookups; callers still see an error if nothing is loaded.
    if (!instruments.length) throw new Error(`Angel One instrument list unavailable: ${(err as Error).message}`);
    log("instruments.refresh_failed", { error: (err as Error).message });
  }
}

export function instrumentsStatus() {
  return { loaded: instruments.length > 0, count: instruments.length, forDay: loadedForDay ? new Date(loadedForDay).toISOString() : null };
}

export async function findInstrument(exchange: string, symbol: string): Promise<Instrument | undefined> {
  await ensureInstruments();
  return bySymbol.get(key(exchange, symbol));
}

export async function findByToken(exchange: string, token: string): Promise<Instrument | undefined> {
  await ensureInstruments();
  return byToken.get(key(exchange, token));
}

export async function searchInstruments(query: string, exchange?: string, limit = 20): Promise<Instrument[]> {
  await ensureInstruments();
  const terms = query.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const q = terms.join("");
  if (q.length < 2) return [];
  // "NIFTY 26000 CE" matches NIFTY08DEC2626000CE: every word must appear in the symbol.
  const allTerms = (s: string) => terms.length > 1 && terms.every((t) => s.includes(t));
  const now = Date.now();
  const scored: { i: Instrument; score: number }[] = [];
  for (const i of instruments) {
    if (exchange && i.exchange !== exchange.toUpperCase()) continue;
    if (i.instrumentType === "AMXIDX") continue; // indices are not tradable
    if (i.expiryTs !== null && i.expiryTs < now) continue;
    let score: number;
    if (i.symbol === q) score = 0;
    else if (i.symbol.startsWith(q)) score = 1;
    else if (i.name === q) score = 2;
    else if (i.symbol.includes(q)) score = 3;
    else if (allTerms(i.symbol)) score = 4;
    else continue;
    scored.push({ i, score });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      (a.i.expiryTs ?? 0) - (b.i.expiryTs ?? 0) ||
      a.i.symbol.length - b.i.symbol.length ||
      a.i.symbol.localeCompare(b.i.symbol)
  );
  return scored.slice(0, limit).map((s) => s.i);
}

/** The whole loaded list (empty until the first successful load). */
export function allInstruments(): readonly Instrument[] {
  return instruments;
}
