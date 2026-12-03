import type { RegistryInstrument, RegistryPage, RegistryQuery } from "../../data/registry";
import { WATCHLIST } from "../../data/watchlist";
import { getState, setState } from "../store";
import { yahooTicker, INDEX_YAHOO } from "../providers/yahoo";
import { cryptoInstruments, cryptoSources, cryptoVersion, refreshCrypto } from "./crypto";
import { ensureIndiaQuotes, indiaInstruments, indiaSources, indiaVersion, refreshIndia } from "./india";

/**
 * One registry over every market. Instruments are rebuilt from the provider caches at most every
 * few seconds, so a listing that appears at Binance or NSE shows up without code changes.
 */

let snapshot: { at: number; version: string; items: RegistryInstrument[]; byId: Map<string, RegistryInstrument> } | null = null;

export async function refreshRegistry(scope: "crypto" | "india" | "all" = "all") {
  const jobs: Promise<unknown>[] = [];
  if (scope !== "india") jobs.push(refreshCrypto().catch(() => undefined));
  if (scope !== "crypto") jobs.push(refreshIndia().catch(() => undefined));
  await Promise.all(jobs);
}

function rebuild(force = false) {
  const version = `${cryptoVersion()}|${indiaVersion()}`;
  if (!force && snapshot && snapshot.version === version && Date.now() - snapshot.at < 5_000) return snapshot;
  const items = [...cryptoInstruments(), ...indiaInstruments()];
  snapshot = { at: Date.now(), version, items, byId: new Map(items.map((i) => [i.id, i])) };
  return snapshot;
}

export function invalidateRegistry() {
  snapshot = null;
}

export const yahooFor = (i: Pick<RegistryInstrument, "assetClass" | "venue" | "symbol">) =>
  i.assetClass === "index" ? INDEX_YAHOO[i.symbol] : yahooTicker(i.venue, i.symbol);

/** Scores a search hit: exact symbol, symbol prefix, name word prefix, substring. Lower is better. */
export function searchScore(i: RegistryInstrument, q: string): number | null {
  const sym = i.symbol.toUpperCase();
  const base = (i.base ?? "").toUpperCase();
  const name = i.name.toUpperCase();
  if (sym === q || base === q || `${base}USDT` === q) return 0;
  if (sym.startsWith(q) || base.startsWith(q)) return 1;
  if (name.split(/[\s.&-]+/).some((w) => w.startsWith(q))) return 2;
  if (name.includes(q) || sym.includes(q)) return 3;
  if (i.isin && i.isin.toUpperCase() === q) return 0;
  return null;
}

const venueOrder = { NSE: 0, BINANCE: 1, BSE: 2 } as const;

export async function queryRegistry(query: RegistryQuery): Promise<RegistryPage> {
  await refreshRegistry(query.assetClass === "crypto" ? "crypto" : query.venue === "BINANCE" ? "crypto" : query.assetClass ? "india" : "all");
  let items = rebuild().items.filter(
    (i) => (!query.assetClass || i.assetClass === query.assetClass) && (!query.venue || i.venue === query.venue)
  );

  // Facets are counted before the tag/sector/search filters so the filter menus stay complete.
  const tagCounts = new Map<string, number>();
  const sectorCounts = new Map<string, number>();
  for (const i of items) {
    for (const t of i.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    if (i.sector) sectorCounts.set(i.sector, (sectorCounts.get(i.sector) ?? 0) + 1);
  }

  if (query.tag) items = items.filter((i) => i.tags.includes(query.tag!));
  if (query.sector) items = items.filter((i) => i.sector === query.sector);
  if (query.minTurnover) items = items.filter((i) => (i.metrics.turnover ?? 0) >= query.minTurnover!);

  const q = query.q?.trim().toUpperCase().replace(/[/\s]+/g, "") ?? "";
  let scores: Map<string, number> | null = null;
  if (q) {
    scores = new Map();
    items = items.filter((i) => {
      const s = searchScore(i, q) ?? searchScore(i, query.q!.trim().toUpperCase());
      if (s === null) return false;
      scores!.set(i.id, s);
      return true;
    });
  }

  const dir = query.dir === "asc" ? 1 : -1;
  const metric = (i: RegistryInstrument): number | undefined => {
    switch (query.sort ?? "turnover") {
      case "change":
        return i.metrics.changePercent;
      case "change20d":
        return i.metrics.change20d;
      case "marketCap":
        return i.metrics.marketCap;
      case "volatility":
        return i.metrics.volatility20d;
      default:
        return i.metrics.turnover;
    }
  };
  items.sort((a, b) => {
    if (scores) {
      const d = scores.get(a.id)! - scores.get(b.id)!;
      if (d) return d;
      // Equal text match: primary listings and index members first, BSE-only securities last.
      const rank = (i: RegistryInstrument) => (i.tags.includes("BSE only") ? 3 : 0) + venueOrder[i.venue] * 0.5 - Math.min(i.tags.length, 5) * 0.1;
      const r = rank(a) - rank(b);
      if (r) return r;
    }
    if (query.sort === "name") return dir * -1 * a.symbol.localeCompare(b.symbol);
    const ma = metric(a);
    const mb = metric(b);
    // Rows without the metric (no quote yet) always sort last, whatever the direction.
    if (ma === undefined && mb === undefined) return venueOrder[a.venue] - venueOrder[b.venue] || (b.metrics.turnover ?? 0) - (a.metrics.turnover ?? 0);
    if (ma === undefined) return 1;
    if (mb === undefined) return -1;
    return dir * (ma - mb);
  });

  const offset = Math.max(0, query.offset ?? 0);
  const limit = Math.min(200, Math.max(1, query.limit ?? 50));
  let page = items.slice(offset, offset + limit);

  // Indian rows on this page without a recent quote: fetch them now (Yahoo, 20 per request).
  const needQuotes = page.filter((i) => i.currency === "INR" && i.metrics.last === undefined).map(yahooFor);
  if (needQuotes.length) {
    await ensureIndiaQuotes(needQuotes);
    const fresh = rebuild(true).byId;
    page = page.map((i) => fresh.get(i.id) ?? i);
  }

  const sources = [
    ...(query.assetClass !== "equity" && query.assetClass !== "index" && query.venue !== "NSE" && query.venue !== "BSE" ? cryptoSources() : []),
    ...(query.assetClass !== "crypto" && query.venue !== "BINANCE" ? indiaSources() : []),
  ].map((s) => ({ ...s }));

  return {
    total: items.length,
    items: page,
    facets: {
      tags: [...tagCounts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count),
      sectors: [...sectorCounts].map(([sector, count]) => ({ sector, count })).sort((a, b) => a.sector.localeCompare(b.sector)),
    },
    sources,
  };
}

export async function getInstrument(id: string): Promise<RegistryInstrument | undefined> {
  const s = rebuild();
  let hit = s.byId.get(id);
  if (!hit) {
    await refreshRegistry(id.startsWith("BINANCE:") ? "crypto" : "india");
    hit = rebuild(true).byId.get(id);
  }
  if (hit && hit.currency === "INR" && hit.metrics.last === undefined) {
    await ensureIndiaQuotes([yahooFor(hit)]);
    hit = rebuild(true).byId.get(id) ?? hit;
  }
  return hit;
}

/** Every instrument currently known (for scanners); does not fetch quotes. */
export async function allRegistryInstruments() {
  await refreshRegistry();
  return rebuild().items;
}

export function registryInstrumentsSync() {
  return rebuild().items;
}

// ---------- Watchlists ----------

export interface Watchlist {
  id: string;
  name: string;
  items: string[]; // registry ids
}

const DEFAULT_WATCHLISTS: Watchlist[] = [
  {
    id: "core",
    name: "Core",
    items: WATCHLIST.map((w) =>
      w.source === "binance" ? `BINANCE:${w.symbol}` : w.assetClass === "NSE Index" ? `INDEX:${w.symbol}` : `NSE:${w.symbol.replace(/-EQ$/, "")}`
    ),
  },
];

let memoryWatchlists: Watchlist[] | null = null;

export function getWatchlists(): Watchlist[] {
  return getState<Watchlist[]>("watchlists") ?? memoryWatchlists ?? DEFAULT_WATCHLISTS;
}

export function saveWatchlists(lists: Watchlist[]) {
  memoryWatchlists = lists;
  setState("watchlists", lists);
}

/** Instruments for a list of ids (watchlists), with Indian quotes fetched in one batch. Unknown ids are skipped. */
export async function instrumentsByIds(ids: string[]): Promise<RegistryInstrument[]> {
  const wantsCrypto = ids.some((id) => id.startsWith("BINANCE:"));
  const wantsIndia = ids.some((id) => !id.startsWith("BINANCE:"));
  await refreshRegistry(wantsCrypto && wantsIndia ? "all" : wantsCrypto ? "crypto" : "india");
  let byId = rebuild().byId;
  const missing = ids.map((id) => byId.get(id)).filter((i): i is RegistryInstrument => Boolean(i && i.currency === "INR" && i.metrics.last === undefined));
  if (missing.length) {
    await ensureIndiaQuotes(missing.map(yahooFor));
    byId = rebuild(true).byId;
  }
  return ids.map((id) => byId.get(id)).filter((i): i is RegistryInstrument => Boolean(i));
}
