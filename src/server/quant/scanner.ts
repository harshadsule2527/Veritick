import type { Timeframe } from "../../data/watchlist";
import { getCandles, resolveMarketSymbol } from "../marketData";
import { allRegistryInstruments, getWatchlists } from "../registry";
import { buildFeatures } from "./features";
import { predict } from "./engine";
import { readRegime } from "./regime";
import { findSignals } from "../strategy";

/**
 * Market scanner over a registry universe. Every row is computed from real candles; rows that could
 * not be loaded are returned in `unavailable` with the reason instead of being dropped silently.
 */

export const UNIVERSES = {
  "crypto-top30": "Crypto: top 30 by 24h volume",
  "crypto-top60": "Crypto: top 60 by 24h volume",
  "nifty50": "NIFTY 50",
  "niftynext50": "NIFTY NEXT 50",
  "niftybank": "NIFTY BANK",
  "niftyit": "NIFTY IT",
  "watchlist": "My watchlists",
} as const;
export type Universe = keyof typeof UNIVERSES;

export interface ScanRow {
  id: string;
  symbol: string;
  name: string;
  assetClass: string;
  venue: string;
  currency: string;
  last: number;
  change1: number; // % over one bar
  change20: number; // % over 20 bars
  rsi: number | null;
  atrPct: number | null;
  adx: number | null;
  regime: string;
  volRegime: string;
  breakout: "UP" | "DOWN" | null;
  squeeze: boolean; // Bollinger width in its lowest decile of the last 120 bars
  volumeRatio: number | null;
  trendSignal: { type: "BUY" | "SELL"; barsAgo: number } | null;
  model: { probabilityUp: number | null; decision: string; skill: number | null; whyNot: string[] } | null;
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

export async function universeIds(u: Universe): Promise<string[]> {
  const all = await allRegistryInstruments();
  if (u.startsWith("crypto")) {
    const n = u === "crypto-top60" ? 60 : 30;
    return all
      .filter((i) => i.assetClass === "crypto")
      .sort((a, b) => (b.metrics.turnover ?? 0) - (a.metrics.turnover ?? 0))
      .slice(0, n)
      .map((i) => i.id);
  }
  if (u === "watchlist") return [...new Set(getWatchlists().flatMap((w) => w.items))];
  const tags: Record<string, string> = { nifty50: "NIFTY 50", niftynext50: "NIFTY NEXT 50", niftybank: "NIFTY BANK", niftyit: "NIFTY IT" };
  const tag = tags[u] ?? "NIFTY 50";
  return all.filter((i) => i.venue === "NSE" && i.assetClass === "equity" && i.tags.includes(tag)).map((i) => i.id);
}

const cache = new Map<string, { at: number; body: unknown }>();

export async function scan(u: Universe, tf: Timeframe, withModel: boolean) {
  const key = `${u}:${tf}:${withModel}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.body;
  const ids = await universeIds(u);
  const all = new Map((await allRegistryInstruments()).map((i) => [i.id, i]));
  const unavailable: { id: string; reason: string }[] = [];

  const rows = await mapLimit(ids, 4, async (id): Promise<ScanRow | null> => {
    try {
      const sym = await resolveMarketSymbol(id);
      const { closed } = await getCandles(sym, tf, withModel ? 1500 : 400);
      if (closed.length < 230) throw new Error(`only ${closed.length} candles`);
      const f = buildFeatures(closed);
      const t = closed.length - 1;
      const c = closed[t];
      const reg = readRegime(closed, f, t);
      // Squeeze: Bollinger width (feature "bw" = log ratio to its 100-bar mean) in the lowest decile of recent values.
      const bws = f.rows.slice(-120).filter(Boolean).map((r) => (r as number[])[15]);
      const cur = f.rows[t]?.[15] ?? 0;
      const squeeze = bws.length > 50 && bws.filter((v) => v < cur).length / bws.length < 0.1;
      const sig = findSignals(closed).pop();
      let model: ScanRow["model"] = null;
      if (withModel) {
        const r = await predict(id, tf);
        model = { probabilityUp: r.probabilityUp, decision: r.decision, skill: r.validation.metrics?.brierSkill ?? null, whyNot: r.whyNot };
      }
      const info = all.get(id);
      const hi = f.raw.donchHi[t];
      const lo = f.raw.donchLo[t];
      return {
        id,
        symbol: info?.symbol ?? sym.label,
        name: info?.name ?? sym.label,
        assetClass: info?.assetClass ?? "",
        venue: info?.venue ?? sym.exchange,
        currency: sym.source === "binance" ? "USDT" : "INR",
        last: c.c,
        change1: ((c.c - closed[t - 1].c) / closed[t - 1].c) * 100,
        change20: ((c.c - closed[t - 20].c) / closed[t - 20].c) * 100,
        rsi: f.raw.rsi[t],
        atrPct: f.raw.atrPct[t] === null ? null : (f.raw.atrPct[t] as number) * 100,
        adx: f.raw.adx[t],
        regime: reg.trend,
        volRegime: reg.volatility,
        breakout: hi !== null && c.c > hi ? "UP" : lo !== null && c.c < lo ? "DOWN" : null,
        squeeze,
        volumeRatio: f.rows[t] ? Math.exp((f.rows[t] as number[])[17]) : null,
        trendSignal: sig && t - sig.index <= 5 ? { type: sig.type, barsAgo: t - sig.index } : null,
        model,
      };
    } catch (err) {
      unavailable.push({ id, reason: (err as Error).message });
      return null;
    }
  });
  const body = { success: true, universe: u, universeLabel: UNIVERSES[u], timeframe: tf, rows: rows.filter(Boolean), unavailable, generatedAt: new Date().toISOString() };
  cache.set(key, { at: Date.now(), body });
  return body;
}
