import type { RegistryInstrument } from "../../data/registry";
import { TIMEFRAMES } from "../../data/watchlist";
import { log } from "../http";

/**
 * The crypto universe, discovered from Binance USD-M futures (every TRADING USDT perpetual, so new
 * listings appear without code changes), enriched with 24h tickers, funding rates and, when
 * CoinGecko answers, market capitalisation. Binance data is public and needs no keys.
 */

const FAPI = "https://fapi.binance.com";
const COINGECKO = "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250";

interface Contract {
  symbol: string;
  base: string; // 1000PEPE
  asset: string; // PEPE
  multiplier: number;
  tags: string[];
  onboardDate: number;
}

interface CgRow {
  name: string;
  marketCap: number;
  rank: number;
}

/** A USDT perpetual Binance has delisted (status SETTLING). Its candle history stays downloadable. */
export interface DelistedContract {
  symbol: string;
  base: string;
  onboardDate: number;
  delistedAt: number; // Binance deliveryDate: when trading stopped
}

const state = {
  contracts: new Map<string, Contract>(),
  delisted: [] as DelistedContract[],
  contractsAt: 0,
  tickers: new Map<string, { last: number; changePercent: number; quoteVolume: number; volume: number; high: number; low: number; at: number }>(),
  tickersAt: 0,
  funding: new Map<string, number>(),
  coingecko: new Map<string, CgRow>(),
  coingeckoAt: 0,
  errors: {} as Record<string, string>,
};

async function getJson(url: string, timeoutMs = 20_000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

/** "1000PEPE" → { asset: "PEPE", multiplier: 1000 }; "1MBABYDOGE" → { asset: "BABYDOGE", multiplier: 1e6 }. */
export function splitMultiplier(base: string): { asset: string; multiplier: number } {
  const m = /^(1000000|100000|10000|1000|1M)([A-Z0-9]+)$/.exec(base);
  if (!m) return { asset: base, multiplier: 1 };
  return { asset: m[2], multiplier: m[1] === "1M" ? 1_000_000 : Number(m[1]) };
}

export function parseExchangeInfo(data: any): Map<string, Contract> {
  const out = new Map<string, Contract>();
  for (const s of data?.symbols ?? []) {
    if (s.status !== "TRADING" || s.contractType !== "PERPETUAL" || s.quoteAsset !== "USDT") continue;
    if ((s.underlyingType && s.underlyingType !== "COIN") || (s.underlyingSubType ?? []).includes("TradFi")) continue;
    const { asset, multiplier } = splitMultiplier(String(s.baseAsset));
    out.set(s.symbol, {
      symbol: s.symbol,
      base: s.baseAsset,
      asset,
      multiplier,
      tags: (s.underlyingSubType ?? []).filter((t: string) => t !== "Crypto"),
      onboardDate: Number(s.onboardDate) || 0,
    });
  }
  return out;
}

/**
 * Delisted USDT-margined crypto perpetuals. The cross-sectional ranker uses them so its history
 * includes the coins that died, not only today's survivors.
 */
export function parseDelisted(data: any): DelistedContract[] {
  const out: DelistedContract[] = [];
  for (const s of data?.symbols ?? []) {
    if (s.status !== "SETTLING" || s.contractType !== "PERPETUAL" || s.quoteAsset !== "USDT") continue;
    if ((s.underlyingType && s.underlyingType !== "COIN") || (s.underlyingSubType ?? []).includes("TradFi")) continue;
    const delistedAt = Number(s.deliveryDate);
    // Live perpetuals carry a far-future placeholder delivery date; a real delisting date is in the past.
    if (!Number.isFinite(delistedAt) || delistedAt > Date.now()) continue;
    out.push({ symbol: s.symbol, base: s.baseAsset, onboardDate: Number(s.onboardDate) || 0, delistedAt });
  }
  return out;
}

export async function delistedPerpetuals(): Promise<DelistedContract[]> {
  await refreshContracts();
  return state.delisted;
}

async function refreshContracts() {
  if (Date.now() - state.contractsAt < 60 * 60_000 && state.contracts.size) return;
  try {
    const info = await getJson(`${FAPI}/fapi/v1/exchangeInfo`);
    const map = parseExchangeInfo(info);
    if (map.size < 20) throw new Error("exchangeInfo looks incomplete");
    state.contracts = map;
    state.delisted = parseDelisted(info);
    state.contractsAt = Date.now();
    delete state.errors.contracts;
  } catch (err) {
    state.errors.contracts = (err as Error).message;
    if (!state.contracts.size) throw err;
  }
}

async function refreshTickers() {
  if (Date.now() - state.tickersAt < 30_000 && state.tickers.size) return;
  try {
    const [tickers, premium] = await Promise.all([getJson(`${FAPI}/fapi/v1/ticker/24hr`), getJson(`${FAPI}/fapi/v1/premiumIndex`)]);
    const map: typeof state.tickers = new Map();
    for (const t of tickers as any[]) {
      map.set(t.symbol, {
        last: Number(t.lastPrice),
        changePercent: Number(t.priceChangePercent),
        quoteVolume: Number(t.quoteVolume),
        volume: Number(t.volume),
        high: Number(t.highPrice),
        low: Number(t.lowPrice),
        at: Number(t.closeTime),
      });
    }
    state.tickers = map;
    state.funding = new Map((premium as any[]).map((p) => [p.symbol, Number(p.lastFundingRate)]));
    state.tickersAt = Date.now();
    delete state.errors.tickers;
  } catch (err) {
    state.errors.tickers = (err as Error).message;
    if (!state.tickers.size) throw err;
  }
}

/** CoinGecko's free API is rate-limited; it is optional enrichment, refreshed at most every 15 minutes. */
async function refreshCoingecko() {
  if (Date.now() - state.coingeckoAt < 15 * 60_000) return;
  state.coingeckoAt = Date.now(); // also throttles retries after a failure
  try {
    const rows = [...(await getJson(`${COINGECKO}&page=1`)), ...(await getJson(`${COINGECKO}&page=2`).catch(() => []))] as any[];
    const map = new Map<string, CgRow>();
    // Tickers are not unique on CoinGecko; keep the largest coin for each symbol.
    for (const r of rows) {
      const sym = String(r.symbol).toUpperCase();
      if (!map.has(sym) && r.market_cap) map.set(sym, { name: r.name, marketCap: r.market_cap, rank: r.market_cap_rank });
    }
    if (map.size) state.coingecko = map;
    delete state.errors.coingecko;
  } catch (err) {
    state.errors.coingecko = (err as Error).message;
    log("registry.coingecko_failed", { error: (err as Error).message });
  }
}

export async function refreshCrypto() {
  await refreshContracts();
  await refreshTickers();
  refreshCoingecko().catch(() => undefined); // never blocks the response
}

/** Changes whenever the contract list is reloaded (used to invalidate registry snapshots). */
export const cryptoVersion = () => state.contractsAt;

export function cryptoInstruments(): RegistryInstrument[] {
  const out: RegistryInstrument[] = [];
  for (const c of state.contracts.values()) {
    const t = state.tickers.get(c.symbol);
    const cg = state.coingecko.get(c.asset);
    out.push({
      id: `BINANCE:${c.symbol}`,
      symbol: c.symbol,
      name: cg?.name ?? c.asset,
      assetClass: "crypto",
      venue: "BINANCE",
      currency: "USDT",
      base: c.asset,
      multiplier: c.multiplier,
      tags: c.tags,
      brokerSymbol: c.symbol,
      tradable: true,
      dataProvider: "Binance USD-M futures (public)",
      timeframes: [...TIMEFRAMES],
      metrics: {
        last: t?.last,
        changePercent: t?.changePercent,
        turnover: t?.quoteVolume,
        volume: t?.volume,
        high24h: t?.high,
        low24h: t?.low,
        fundingRate: state.funding.get(c.symbol),
        marketCap: cg?.marketCap,
        marketCapRank: cg?.rank,
        asOf: t?.at,
      },
    });
  }
  return out;
}

export function cryptoSources() {
  const iso = (ms: number) => (ms ? new Date(ms).toISOString() : null);
  return [
    {
      name: "Binance futures contracts",
      status: state.errors.contracts ? (state.contracts.size ? "stale" : "unavailable") : "ok",
      detail: state.errors.contracts ?? `${state.contracts.size} USDT perpetuals`,
      asOf: iso(state.contractsAt),
    },
    {
      name: "Binance 24h tickers and funding",
      status: state.errors.tickers ? (state.tickers.size ? "stale" : "unavailable") : "ok",
      detail: state.errors.tickers ?? "Refreshed every 30 s",
      asOf: iso(state.tickersAt),
    },
    {
      name: "CoinGecko market caps",
      status: state.errors.coingecko ? (state.coingecko.size ? "stale" : "unavailable") : state.coingecko.size ? "ok" : "unavailable",
      detail: state.errors.coingecko ?? `${state.coingecko.size} coins (matched by ticker; ambiguous tickers use the largest coin)`,
      asOf: state.coingecko.size ? iso(state.coingeckoAt) : null,
    },
  ] as const;
}
