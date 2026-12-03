import { getCandles, nseSession, resolveMarketSymbol } from "../marketData";
import { allRegistryInstruments, refreshRegistry } from "../registry";
import { quoteFor, refreshBreadthUniverse } from "../registry/india";
import { INDEX_YAHOO } from "../providers/yahoo";
import { buildFeatures } from "./features";
import { readRegime, type RegimeReading } from "./regime";

/**
 * Market regime dashboard: trend and volatility of the benchmarks, breadth, sector rotation and a
 * rule-based risk-on / risk-off reading. The rules are listed in the response so the label is
 * never a black box.
 */

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

async function benchmarkRegime(id: string, tf: "1D" | "4h" = "1D"): Promise<{ regime: RegimeReading; last: number; change: number } | null> {
  try {
    const sym = await resolveMarketSymbol(id);
    const { closed, forming } = await getCandles(sym, tf, 600);
    if (closed.length < 230) return null;
    const f = buildFeatures(closed);
    const last = forming?.c ?? closed[closed.length - 1].c;
    const prev = forming ? closed[closed.length - 1].c : closed[closed.length - 2].c;
    return { regime: readRegime(closed, f), last, change: ((last - prev) / prev) * 100 };
  } catch {
    return null;
  }
}

function riskReading(trend: string | undefined, breadthAbove50: number | null, vol: string | undefined) {
  const parts: { factor: string; score: number; detail: string }[] = [];
  if (trend) {
    const s = /uptrend/i.test(trend) ? 1 : /downtrend/i.test(trend) ? -1 : 0;
    parts.push({ factor: "Benchmark trend", score: s, detail: trend });
  }
  if (breadthAbove50 !== null) {
    const s = breadthAbove50 >= 60 ? 1 : breadthAbove50 <= 40 ? -1 : 0;
    parts.push({ factor: "Breadth", score: s, detail: `${breadthAbove50.toFixed(0)}% above their 50-day average` });
  }
  if (vol) {
    const s = vol === "Extreme" || vol === "Elevated" ? -1 : vol === "Calm" ? 1 : 0;
    parts.push({ factor: "Volatility", score: s, detail: `${vol} versus the past year` });
  }
  const total = parts.reduce((a, p) => a + p.score, 0);
  return { label: total >= 2 ? "Risk-on" : total <= -2 ? "Risk-off" : "Mixed", score: total, parts };
}

let cache: { at: number; body: unknown } | null = null;

export async function marketOverview() {
  if (cache && Date.now() - cache.at < 2 * 60_000) return cache.body;
  await Promise.all([refreshRegistry(), refreshBreadthUniverse().catch(() => undefined)]);
  const all = await allRegistryInstruments();

  // ---- Crypto ----
  const crypto = all.filter((i) => i.assetClass === "crypto" && i.metrics.changePercent !== undefined);
  const liquid = crypto.filter((i) => (i.metrics.turnover ?? 0) >= 10_000_000);
  const changes = crypto.map((i) => i.metrics.changePercent as number);
  const funding = liquid.map((i) => i.metrics.fundingRate).filter((v): v is number => v !== undefined);
  const turnoverTotal = crypto.reduce((a, i) => a + (i.metrics.turnover ?? 0), 0);
  const [btc, eth, nifty, bank] = await Promise.all([
    benchmarkRegime("BINANCE:BTCUSDT"),
    benchmarkRegime("BINANCE:ETHUSDT"),
    benchmarkRegime("INDEX:NIFTY 50"),
    benchmarkRegime("INDEX:NIFTY BANK"),
  ]);
  // Crypto breadth: share of the 40 most liquid contracts above their 50-day average.
  const top = [...liquid].sort((a, b) => (b.metrics.turnover ?? 0) - (a.metrics.turnover ?? 0)).slice(0, 40);
  let above = 0;
  let measured = 0;
  await Promise.all(
    top.map(async (i) => {
      try {
        const sym = await resolveMarketSymbol(i.id);
        const { closed } = await getCandles(sym, "1D", 60);
        if (closed.length < 50) return;
        const sma = closed.slice(-50).reduce((a, c) => a + c.c, 0) / 50;
        measured++;
        if (closed[closed.length - 1].c > sma) above++;
      } catch {
        // skipped; counted in `measured`
      }
    })
  );
  const cryptoBreadth = measured >= 20 ? (above / measured) * 100 : null;
  const sortedLiquid = [...liquid].sort((a, b) => (b.metrics.changePercent ?? 0) - (a.metrics.changePercent ?? 0));
  const brief = (i: (typeof all)[number]) => ({ id: i.id, symbol: i.symbol, name: i.name, last: i.metrics.last, changePercent: i.metrics.changePercent, turnover: i.metrics.turnover });

  // ---- India ----
  const nifty500 = all.filter((i) => i.venue === "NSE" && i.assetClass === "equity" && i.tags.includes("NIFTY 500") && i.metrics.changePercent !== undefined);
  const withSma = nifty500.filter((i) => i.metrics.aboveSma50 !== undefined);
  // Breadth needs most of the index; a partial refresh would give a misleading share.
  const indiaBreadth = withSma.length >= 100 ? (withSma.filter((i) => i.metrics.aboveSma50).length / withSma.length) * 100 : null;
  const sectors = new Map<string, { n: number; d1: number; d5: number; d20: number }>();
  for (const i of nifty500) {
    if (!i.sector) continue;
    const s = sectors.get(i.sector) ?? { n: 0, d1: 0, d5: 0, d20: 0 };
    s.n++;
    s.d1 += i.metrics.changePercent ?? 0;
    s.d5 += i.metrics.change5d ?? 0;
    s.d20 += i.metrics.change20d ?? 0;
    sectors.set(i.sector, s);
  }
  const vix = quoteFor(INDEX_YAHOO["INDIA VIX"]);
  const niftyQuote = quoteFor(INDEX_YAHOO["NIFTY 50"]);
  const session = nseSession();
  // Weekday, inside hours, but no NSE trade for 30 minutes: likely an exchange holiday (or delayed feed).
  const likelyHoliday = session.open && niftyQuote ? Date.now() - niftyQuote.marketTime > 30 * 60_000 : false;
  const sortedIndia = [...nifty500].sort((a, b) => (b.metrics.changePercent ?? 0) - (a.metrics.changePercent ?? 0));

  const body = {
    success: true,
    generatedAt: new Date().toISOString(),
    crypto: {
      contracts: crypto.length,
      advancers: changes.filter((c) => c > 0).length,
      decliners: changes.filter((c) => c < 0).length,
      medianChange: median(changes),
      turnover24h: turnoverTotal,
      breadthAbove50: cryptoBreadth,
      breadthMeasured: measured,
      fundingMedian: funding.length ? median(funding) : null,
      fundingPositiveShare: funding.length ? (funding.filter((f) => f > 0).length / funding.length) * 100 : null,
      btc,
      eth,
      gainers: sortedLiquid.slice(0, 6).map(brief),
      losers: sortedLiquid.slice(-6).reverse().map(brief),
      risk: riskReading(btc?.regime.trend, cryptoBreadth, btc?.regime.volatility),
    },
    india: {
      session: { ...session, likelyHoliday },
      tracked: nifty500.length,
      advancers: nifty500.filter((i) => (i.metrics.changePercent ?? 0) > 0).length,
      decliners: nifty500.filter((i) => (i.metrics.changePercent ?? 0) < 0).length,
      breadthAbove50: indiaBreadth,
      nifty,
      bank,
      vix: vix ? { last: vix.last, changePercent: vix.changePercent } : null,
      sectors: [...sectors]
        .filter(([, s]) => s.n >= 3)
        .map(([sector, s]) => ({ sector, members: s.n, d1: s.d1 / s.n, d5: s.d5 / s.n, d20: s.d20 / s.n }))
        .sort((a, b) => b.d20 - a.d20),
      gainers: sortedIndia.slice(0, 6).map(brief),
      losers: sortedIndia.slice(-6).reverse().map(brief),
      risk: riskReading(nifty?.regime.trend, indiaBreadth, nifty?.regime.volatility),
      provider: "Yahoo Finance (delayed, unofficial) for breadth and sectors",
    },
    method: [
      "Trend: EMA20/EMA50/EMA200 alignment with ADX(14) thresholds 18 and 25, on daily candles.",
      "Volatility: today's ATR% as a percentile of the past 250 sessions (Calm ≤ 20th, Elevated ≥ 75th, Extreme ≥ 95th).",
      "Breadth: share of constituents (NIFTY 500; 40 most liquid crypto contracts) above their 50-day average.",
      "Risk reading: +1/−1 for benchmark trend, breadth (≥ 60% / ≤ 40%) and volatility; ≥ +2 risk-on, ≤ −2 risk-off.",
    ],
  };
  cache = { at: Date.now(), body };
  return body;
}
