/**
 * Instruments shown in the header, chart and scanner. Shared by the browser and the server.
 * Angel One rows use the exact trading symbol from Angel One's instrument list; Binance rows use
 * the USDT-M futures symbol. Indices have live data but cannot be traded directly.
 */

export type MarketSource = "angel" | "binance";

export interface WatchItem {
  id: string;
  label: string;
  source: MarketSource;
  exchange: string;
  symbol: string;
  assetClass: "NSE Index" | "NSE Equity" | "Crypto";
  tradable: boolean;
}

export const WATCHLIST: WatchItem[] = [
  { id: "NIFTY", label: "NIFTY 50", source: "angel", exchange: "NSE", symbol: "NIFTY 50", assetClass: "NSE Index", tradable: false },
  { id: "BANKNIFTY", label: "BANK NIFTY", source: "angel", exchange: "NSE", symbol: "NIFTY BANK", assetClass: "NSE Index", tradable: false },
  { id: "RELIANCE", label: "RELIANCE", source: "angel", exchange: "NSE", symbol: "RELIANCE-EQ", assetClass: "NSE Equity", tradable: true },
  { id: "TCS", label: "TCS", source: "angel", exchange: "NSE", symbol: "TCS-EQ", assetClass: "NSE Equity", tradable: true },
  { id: "HDFCBANK", label: "HDFC BANK", source: "angel", exchange: "NSE", symbol: "HDFCBANK-EQ", assetClass: "NSE Equity", tradable: true },
  { id: "INFY", label: "INFOSYS", source: "angel", exchange: "NSE", symbol: "INFY-EQ", assetClass: "NSE Equity", tradable: true },
  { id: "ICICIBANK", label: "ICICI BANK", source: "angel", exchange: "NSE", symbol: "ICICIBANK-EQ", assetClass: "NSE Equity", tradable: true },
  { id: "SBIN", label: "SBI", source: "angel", exchange: "NSE", symbol: "SBIN-EQ", assetClass: "NSE Equity", tradable: true },
  { id: "BTCUSDT", label: "BTC/USDT", source: "binance", exchange: "BINANCE", symbol: "BTCUSDT", assetClass: "Crypto", tradable: true },
  { id: "ETHUSDT", label: "ETH/USDT", source: "binance", exchange: "BINANCE", symbol: "ETHUSDT", assetClass: "Crypto", tradable: true },
  { id: "SOLUSDT", label: "SOL/USDT", source: "binance", exchange: "BINANCE", symbol: "SOLUSDT", assetClass: "Crypto", tradable: true },
  { id: "BNBUSDT", label: "BNB/USDT", source: "binance", exchange: "BINANCE", symbol: "BNBUSDT", assetClass: "Crypto", tradable: true },
  { id: "XRPUSDT", label: "XRP/USDT", source: "binance", exchange: "BINANCE", symbol: "XRPUSDT", assetClass: "Crypto", tradable: true },
];

export const TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1D"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

/** Angel One's historical API has no 4-hour candles. */
export function timeframesFor(source: MarketSource): Timeframe[] {
  return source === "angel" ? ["1m", "5m", "15m", "1h", "1D"] : [...TIMEFRAMES];
}

export const watchItem = (id: string) => WATCHLIST.find((w) => w.id === id);
