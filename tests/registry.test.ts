import { describe, expect, it } from "vitest";
import { parseExchangeInfo, splitMultiplier } from "../src/server/registry/crypto";
import { buildCompanies, parseCsv } from "../src/server/registry/india";
import { searchScore } from "../src/server/registry";
import { parseChart, yahooTicker } from "../src/server/providers/yahoo";
import type { RegistryInstrument } from "../src/data/registry";

describe("crypto discovery", () => {
  it("keeps every trading USDT perpetual and drops TradFi, quarterlies and halted contracts", () => {
    const info = {
      symbols: [
        { symbol: "BTCUSDT", status: "TRADING", contractType: "PERPETUAL", quoteAsset: "USDT", baseAsset: "BTC", underlyingType: "COIN", underlyingSubType: ["PoW", "Crypto"] },
        { symbol: "1000PEPEUSDT", status: "TRADING", contractType: "PERPETUAL", quoteAsset: "USDT", baseAsset: "1000PEPE", underlyingType: "COIN", underlyingSubType: ["Meme"] },
        { symbol: "NEWCOINUSDT", status: "TRADING", contractType: "PERPETUAL", quoteAsset: "USDT", baseAsset: "NEWCOIN", underlyingType: "COIN" },
        { symbol: "TSLAUSDT", status: "TRADING", contractType: "TRADIFI_PERPETUAL", quoteAsset: "USDT", baseAsset: "TSLA", underlyingType: "EQUITY" },
        { symbol: "BTCUSDT_261225", status: "TRADING", contractType: "CURRENT_QUARTER", quoteAsset: "USDT", baseAsset: "BTC" },
        { symbol: "OLDUSDT", status: "SETTLING", contractType: "PERPETUAL", quoteAsset: "USDT", baseAsset: "OLD" },
        { symbol: "ETHUSDC", status: "TRADING", contractType: "PERPETUAL", quoteAsset: "USDC", baseAsset: "ETH" },
      ],
    };
    const m = parseExchangeInfo(info);
    expect([...m.keys()].sort()).toEqual(["1000PEPEUSDT", "BTCUSDT", "NEWCOINUSDT"]);
    expect(m.get("BTCUSDT")!.tags).toEqual(["PoW"]);
    expect(m.get("1000PEPEUSDT")!.asset).toBe("PEPE");
    expect(m.get("1000PEPEUSDT")!.multiplier).toBe(1000);
  });

  it("splits multiplier prefixes", () => {
    expect(splitMultiplier("1MBABYDOGE")).toEqual({ asset: "BABYDOGE", multiplier: 1_000_000 });
    expect(splitMultiplier("SOL")).toEqual({ asset: "SOL", multiplier: 1 });
  });
});

describe("Indian equity registry", () => {
  it("parses quoted CSV fields", () => {
    expect(parseCsv('a,"b, c",d\n1,"say ""hi""",3')).toEqual([
      ["a", "b, c", "d"],
      ["1", 'say "hi"', "3"],
    ]);
  });

  it("merges the NSE master with index membership and sectors", () => {
    const equity = "SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE\nRELIANCE,Reliance Industries Limited,EQ,29-NOV-1995,10,1,INE002A01018,10\nTINYCO,Tiny Co Ltd,BE,01-JAN-2020,10,1,INE999Z01011,10";
    const n50 = "Company Name,Industry,Symbol,Series,ISIN Code\nReliance Industries Ltd.,Oil Gas & Consumable Fuels,RELIANCE,EQ,INE002A01018";
    const n500 = "Company Name,Industry,Symbol,Series,ISIN Code\nReliance Industries Ltd.,Oil Gas & Consumable Fuels,RELIANCE,EQ,INE002A01018";
    const m = buildCompanies(equity, [
      { tag: "NIFTY 50", csv: n50 },
      { tag: "NIFTY 500", csv: n500 },
    ]);
    const r = m.get("RELIANCE")!;
    expect(r.isin).toBe("INE002A01018");
    expect(r.sector).toBe("Oil Gas & Consumable Fuels");
    expect([...r.tags]).toEqual(["NIFTY 50", "NIFTY 500"]);
    expect(m.get("TINYCO")!.series).toBe("BE");
  });

  it("maps listings to Yahoo tickers", () => {
    expect(yahooTicker("NSE", "RELIANCE-EQ")).toBe("RELIANCE.NS");
    expect(yahooTicker("BSE", "RELIANCE")).toBe("RELIANCE.BO");
    expect(yahooTicker("NSE", "M&M")).toBe("M%26M.NS");
    expect(yahooTicker("NSE", "NIFTY 50")).toBe("^NSEI");
  });

  it("drops Yahoo's null-padded candles", () => {
    const c = parseChart({ timestamp: [1, 2, 3], indicators: { quote: [{ open: [1, null, 3], high: [2, 2, 4], low: [0.5, 1, 2], close: [1.5, 1.8, 3.5], volume: [10, 0, 30] }] } });
    expect(c.map((x) => x.t)).toEqual([1000, 3000]);
  });

  it("completes today's daily bar from meta when Yahoo leaves its close null, but never from stale meta", () => {
    const day = 86_400_000;
    const t0 = 1_796_183_100; // a 09:15 IST bar open, in seconds
    const result = (metaTime: number) => ({
      meta: { regularMarketTime: metaTime, regularMarketPrice: 1349.1, regularMarketDayHigh: 1368, regularMarketDayLow: 1340, regularMarketVolume: 16_130_968 },
      timestamp: [t0 - 86_400, t0],
      indicators: { quote: [{ open: [1378, 1362.1], high: [1380, null], low: [1360, null], close: [1369.1, null], volume: [20_591_561, 16_130_968] }] },
    });
    const filled = parseChart(result(t0 + 22_000), day);
    expect(filled).toHaveLength(2);
    expect(filled[1]).toEqual({ t: t0 * 1000, o: 1362.1, h: 1368, l: 1340, c: 1349.1, v: 16_130_968 });
    // Meta from an earlier session must not complete today's bar.
    expect(parseChart(result(t0 - 40_000), day)).toHaveLength(1);
    // Without an interval (unknown bar size) nothing is filled.
    expect(parseChart(result(t0 + 22_000))).toHaveLength(1);
  });
});

describe("search", () => {
  const inst = (p: Partial<RegistryInstrument>): RegistryInstrument => ({ id: "x", symbol: "", name: "", assetClass: "equity", venue: "NSE", currency: "INR", tags: [], tradable: true, dataProvider: "", timeframes: [], metrics: {}, ...p });
  it("ranks exact symbol, then prefix, then name words", () => {
    const btc = inst({ symbol: "BTCUSDT", base: "BTC", name: "Bitcoin", assetClass: "crypto", venue: "BINANCE" });
    expect(searchScore(btc, "BTC")).toBe(0);
    expect(searchScore(btc, "BITCOIN")).toBe(2);
    const hdfc = inst({ symbol: "HDFCBANK", name: "HDFC Bank Limited" });
    expect(searchScore(hdfc, "HDFC")).toBe(1);
    expect(searchScore(hdfc, "BANK")).toBe(2);
    expect(searchScore(hdfc, "ZZZ")).toBeNull();
  });
});
