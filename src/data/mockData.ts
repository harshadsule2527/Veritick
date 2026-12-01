import { Signal, CandlestickData, BacktestSummary, EconomicEvent } from "../types";

export interface TickerInfo {
  symbol: string;
  name: string;
  assetClass: "Indian Crypto" | "NSE Equity" | "NSE F&O" | "Global Crypto" | "Global Stocks" | "Commodities";
  price: number;
  change: number;
  changePercent: number;
  volume24h: string;
  high24h: number;
  low24h: number;
  exchange?: string;
}

export const POPULAR_TICKERS: TickerInfo[] = [
  // Indian Stock Exchanges (NSE / BSE) & Indices
  { symbol: "NIFTY 50", name: "NSE Nifty 50 Index", assetClass: "NSE F&O", price: 24850.00, change: 210.50, changePercent: 0.85, volume24h: "₹45,200 Cr", high24h: 24920, low24h: 24680, exchange: "NSE" },
  { symbol: "BANKNIFTY", name: "NSE Nifty Bank Index", assetClass: "NSE F&O", price: 52400.00, change: 580.00, changePercent: 1.12, volume24h: "₹38,100 Cr", high24h: 52650, low24h: 51900, exchange: "NSE" },
  { symbol: "RELIANCE.NS", name: "Reliance Industries Ltd", assetClass: "NSE Equity", price: 3020.50, change: 43.20, changePercent: 1.45, volume24h: "₹4,850 Cr", high24h: 3045, low24h: 2985, exchange: "NSE" },
  { symbol: "TCS.NS", name: "Tata Consultancy Services", assetClass: "NSE Equity", price: 4250.00, change: 31.80, changePercent: 0.75, volume24h: "₹2,120 Cr", high24h: 4280, low24h: 4210, exchange: "NSE" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank Ltd", assetClass: "NSE Equity", price: 1680.00, change: 19.90, changePercent: 1.20, volume24h: "₹3,900 Cr", high24h: 1695, low24h: 1660, exchange: "NSE" },
  { symbol: "INFY.NS", name: "Infosys Ltd", assetClass: "NSE Equity", price: 1850.00, change: -5.50, changePercent: -0.30, volume24h: "₹1,850 Cr", high24h: 1870, low24h: 1840, exchange: "NSE" },
  { symbol: "TATAMOTORS.NS", name: "Tata Motors Ltd", assetClass: "NSE Equity", price: 1020.00, change: 21.00, changePercent: 2.10, volume24h: "₹1,420 Cr", high24h: 1035, low24h: 1002, exchange: "NSE" },
  { symbol: "ZOMATO.NS", name: "Zomato Ltd", assetClass: "NSE Equity", price: 260.50, change: 8.55, changePercent: 3.40, volume24h: "₹980 Cr", high24h: 265, low24h: 252, exchange: "NSE" },

  // Indian Crypto Exchanges (INR Pairs on CoinDCX / WazirX / Giottus)
  { symbol: "BTC/INR", name: "Bitcoin in Indian Rupee", assetClass: "Indian Crypto", price: 8150000, change: 295000, changePercent: 3.75, volume24h: "₹1,420 Cr", high24h: 8260000, low24h: 7890000, exchange: "CoinDCX/WazirX" },
  { symbol: "ETH/INR", name: "Ethereum in Indian Rupee", assetClass: "Indian Crypto", price: 290000, change: 5980, changePercent: 2.10, volume24h: "₹640 Cr", high24h: 295000, low24h: 282000, exchange: "CoinDCX/WazirX" },
  { symbol: "SOL/INR", name: "Solana in Indian Rupee", assetClass: "Indian Crypto", price: 16000, change: 820, changePercent: 5.40, volume24h: "₹210 Cr", high24h: 16300, low24h: 15100, exchange: "CoinDCX/WazirX" },
  { symbol: "USDT/INR", name: "Tether USD in Indian Rupee", assetClass: "Indian Crypto", price: 88.50, change: 0.13, changePercent: 0.15, volume24h: "₹3,200 Cr", high24h: 88.90, low24h: 88.20, exchange: "P2P/CoinDCX" },

  // Global Benchmarks
  { symbol: "BTC/USD", name: "Bitcoin / US Dollar", assetClass: "Global Crypto", price: 96450, change: 3520, changePercent: 3.79, volume24h: "$42.8B", high24h: 97800, low24h: 92800, exchange: "Global" },
  { symbol: "NVDA", name: "NVIDIA Corp", assetClass: "Global Stocks", price: 138.50, change: 3.20, changePercent: 2.36, volume24h: "$18.4B", high24h: 140.20, low24h: 135.10, exchange: "NASDAQ" },
  { symbol: "XAU/USD", name: "Gold / US Dollar", assetClass: "Commodities", price: 2742.10, change: 23.40, changePercent: 0.86, volume24h: "$31.5B", high24h: 2755, low24h: 2715, exchange: "COMEX" },
];

export const INITIAL_SIGNALS: Signal[] = [
  {
    id: "sig-in-1",
    ticker: "NIFTY 50",
    assetClass: "Stocks",
    type: "BUY",
    confidence: 96,
    entry: 24850,
    stopLoss: 24720,
    target1: 25050,
    target2: 25250,
    target3: 25500,
    timeframe: "1h",
    winRate: "93.2%",
    timestamp: "Just now",
    status: "ACTIVE",
    reasoning: "NSE Nifty option chain analysis indicates aggressive Put writing at 24,800 strike. GIFT Nifty gap-up confirmation with FII net buying expansion.",
  },
  {
    id: "sig-in-2",
    ticker: "RELIANCE.NS",
    assetClass: "Stocks",
    type: "BUY",
    confidence: 94,
    entry: 3020.5,
    stopLoss: 2970.0,
    target1: 3090.0,
    target2: 3160.0,
    target3: 3250.0,
    timeframe: "4h",
    winRate: "91.8%",
    timestamp: "10m ago",
    status: "ACTIVE",
    reasoning: "NSE Reliance breakout above 50 EMA cluster with heavy institutional accumulation. Smart Money liquidity grab at ₹2,985 completed.",
  },
  {
    id: "sig-in-3",
    ticker: "BTC/INR",
    assetClass: "Crypto",
    type: "BUY",
    confidence: 92,
    entry: 8150000,
    stopLoss: 7980000,
    target1: 8350000,
    target2: 8600000,
    target3: 8900000,
    timeframe: "1h",
    winRate: "89.5%",
    timestamp: "18m ago",
    status: "ACTIVE",
    reasoning: "CoinDCX / WazirX orderbook depth shows massive buy walls at ₹80.5L. RSI bullish divergence on 1h INR pair with low slippage.",
  },
  {
    id: "sig-in-4",
    ticker: "BANKNIFTY",
    assetClass: "Stocks",
    type: "BUY",
    confidence: 91,
    entry: 52400,
    stopLoss: 52100,
    target1: 52900,
    target2: 53400,
    target3: 54100,
    timeframe: "15m",
    winRate: "88.6%",
    timestamp: "25m ago",
    status: "ACTIVE",
    reasoning: "Nifty Bank 52,000 CE call buildup. Smart Money demand block retest on 15m chart with high-volume bullish engulfing candle.",
  },
  {
    id: "sig-in-5",
    ticker: "TCS.NS",
    assetClass: "Stocks",
    type: "BUY",
    confidence: 89,
    entry: 4250.0,
    stopLoss: 4180.0,
    target1: 4350.0,
    target2: 4450.0,
    target3: 4580.0,
    timeframe: "1D",
    winRate: "87.4%",
    timestamp: "40m ago",
    status: "ACTIVE",
    reasoning: "Nifty IT index reversal. TCS holding 200 DMA support with AI Trend Ribbon flipping green.",
  },
  {
    id: "sig-in-6",
    ticker: "ETH/INR",
    assetClass: "Crypto",
    type: "BUY",
    confidence: 87,
    entry: 290000,
    stopLoss: 282000,
    target1: 302000,
    target2: 315000,
    target3: 330000,
    timeframe: "1h",
    winRate: "85.2%",
    timestamp: "1h ago",
    status: "ACTIVE",
    reasoning: "ETH/INR volume expansion on Indian crypto exchanges. Reclaim of 50 EMA on 1h chart.",
  },
];

// Generate realistic candlestick chart data for any ticker
export function generateCandlestickData(symbol: string, count: number = 60): CandlestickData[] {
  const basePriceMap: Record<string, number> = {
    "NIFTY 50": 24850,
    "BANKNIFTY": 52400,
    "RELIANCE.NS": 3020.5,
    "TCS.NS": 4250,
    "HDFCBANK.NS": 1680,
    "INFY.NS": 1850,
    "TATAMOTORS.NS": 1020,
    "ZOMATO.NS": 260.5,
    "BTC/INR": 8150000,
    "ETH/INR": 290000,
    "SOL/INR": 16000,
    "USDT/INR": 88.5,
    "BTC/USD": 96450,
    "NVDA": 138.5,
    "ETH/USD": 3420,
    "XAU/USD": 2742,
  };

  const basePrice = basePriceMap[symbol] || 1000;
  const isCrypto = symbol.includes("Crypto") || symbol.includes("INR") || symbol.includes("BTC") || symbol.includes("ETH") || symbol.includes("SOL");
  const volatility = isCrypto ? 0.012 : 0.006;

  let currentClose = basePrice * 0.94;
  const candles: CandlestickData[] = [];
  const now = Date.now();
  const intervalMs = 60 * 60 * 1000;

  for (let i = count; i >= 0; i--) {
    const timeStr = new Date(now - i * intervalMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const changePercent = (Math.random() - 0.46) * volatility;
    const open = currentClose;
    const close = open * (1 + changePercent);
    const high = Math.max(open, close) * (1 + Math.random() * volatility * 0.5);
    const low = Math.min(open, close) * (1 - Math.random() * volatility * 0.5);
    const volume = Math.floor(Math.random() * 500000 + 100000);

    const sma20 = close * (1 + (Math.sin(i / 5) * 0.005));
    const ema50 = close * (1 + (Math.cos(i / 8) * 0.008));
    const upperBand = close * 1.015;
    const lowerBand = close * 0.985;
    const rsi = Math.min(90, Math.max(10, 50 + Math.sin(i / 3) * 25));
    const macd = Math.sin(i / 4) * 2;
    const macdSignal = Math.sin((i - 1) / 4) * 2;

    let signal: "BUY" | "SELL" | undefined = undefined;
    let signalPrice: number | undefined = undefined;

    if (i === 12) {
      signal = "BUY";
      signalPrice = low * 0.998;
    } else if (i === 34) {
      signal = "SELL";
      signalPrice = high * 1.002;
    }

    candles.push({
      time: timeStr,
      open,
      high,
      low,
      close,
      volume,
      signal,
      signalPrice,
      sma20,
      ema50,
      upperBand,
      lowerBand,
      rsi,
      macd,
      macdSignal,
    });

    currentClose = close;
  }

  return candles;
}

export const BACKTEST_PRESETS: Record<string, BacktestSummary> = {
  "TradeVisor AI v4.2 Algo": {
    strategyName: "TradeVisor AI v4.2 Core Engine (NSE & Indian Crypto)",
    timeframe: "1h",
    totalTrades: 384,
    winRate: 86.4,
    profitFactor: 2.95,
    netProfit: 245000,
    netProfitPercent: 195.0,
    maxDrawdownPercent: 5.8,
    sharpeRatio: 3.12,
    equityCurve: [
      { date: "Jan 1", equity: 100000 },
      { date: "Jan 15", equity: 114000 },
      { date: "Feb 1", equity: 132000 },
      { date: "Feb 15", equity: 148000 },
      { date: "Mar 1", equity: 165000 },
      { date: "Mar 15", equity: 189000 },
      { date: "Apr 1", equity: 215000 },
      { date: "Apr 15", equity: 242000 },
      { date: "May 1", equity: 275000 },
      { date: "May 15", equity: 295000 },
    ],
    trades: [
      { tradeNumber: 1, ticker: "NIFTY 50", type: "BUY", entryDate: "2026-05-10", entryPrice: 24200, exitPrice: 24750, pnl: 27500, pnlPercent: 2.27, outcome: "WIN" },
      { tradeNumber: 2, ticker: "RELIANCE.NS", type: "BUY", entryDate: "2026-05-12", entryPrice: 2880, exitPrice: 3010, pnl: 13000, pnlPercent: 4.51, outcome: "WIN" },
      { tradeNumber: 3, ticker: "BTC/INR", type: "BUY", entryDate: "2026-05-15", entryPrice: 7600000, exitPrice: 8050000, pnl: 45000, pnlPercent: 5.92, outcome: "WIN" },
      { tradeNumber: 4, ticker: "BANKNIFTY", type: "BUY", entryDate: "2026-05-18", entryPrice: 51200, exitPrice: 52100, pnl: 18000, pnlPercent: 1.75, outcome: "WIN" },
      { tradeNumber: 5, ticker: "TCS.NS", type: "BUY", entryDate: "2026-05-20", entryPrice: 4120, exitPrice: 4240, pnl: 12000, pnlPercent: 2.91, outcome: "WIN" },
    ],
  },
  "Smart Money Concepts (SMC) Pro": {
    strategyName: "Smart Money Order Block & Liquidity Grab (NSE/BSE)",
    timeframe: "4h",
    totalTrades: 215,
    winRate: 83.5,
    profitFactor: 3.25,
    netProfit: 310000,
    netProfitPercent: 220.0,
    maxDrawdownPercent: 6.4,
    sharpeRatio: 3.28,
    equityCurve: [
      { date: "Jan 1", equity: 100000 },
      { date: "Jan 15", equity: 120000 },
      { date: "Feb 1", equity: 142000 },
      { date: "Feb 15", equity: 168000 },
      { date: "Mar 1", equity: 195000 },
      { date: "Mar 15", equity: 228000 },
      { date: "Apr 1", equity: 265000 },
      { date: "Apr 15", equity: 298000 },
      { date: "May 1", equity: 320000 },
    ],
    trades: [
      { tradeNumber: 1, ticker: "NIFTY 50", type: "BUY", entryDate: "2026-05-01", entryPrice: 23800, exitPrice: 24600, pnl: 40000, pnlPercent: 3.36, outcome: "WIN" },
      { tradeNumber: 2, ticker: "HDFCBANK.NS", type: "BUY", entryDate: "2026-05-04", entryPrice: 1580, exitPrice: 1660, pnl: 16000, pnlPercent: 5.06, outcome: "WIN" },
      { tradeNumber: 3, ticker: "ETH/INR", type: "BUY", entryDate: "2026-05-08", entryPrice: 270000, exitPrice: 288000, pnl: 36000, pnlPercent: 6.66, outcome: "WIN" },
    ],
  },
};

export const ECONOMIC_CALENDAR: EconomicEvent[] = [
  { id: "e-in-1", time: "10:00 IST", country: "IND 🇮🇳", event: "RBI Monetary Policy Committee Rate Decision", impact: "HIGH", actual: "6.50%", forecast: "6.50%", previous: "6.50%" },
  { id: "e-in-2", time: "17:30 IST", country: "IND 🇮🇳", event: "India CPI Inflation YoY (Retail)", impact: "HIGH", actual: "4.82%", forecast: "4.90%", previous: "5.10%" },
  { id: "e-in-3", time: "17:30 IST", country: "IND 🇮🇳", event: "India IIP Industrial Production YoY", impact: "MEDIUM", actual: "5.7%", forecast: "5.2%", previous: "4.9%" },
  { id: "e1", time: "14:30 EST", country: "USA 🇺🇸", event: "US Core CPI Inflation (MoM)", impact: "HIGH", actual: "0.2%", forecast: "0.3%", previous: "0.3%" },
  { id: "e2", time: "16:00 EST", country: "USA 🇺🇸", event: "FOMC Member Speech & Rate Outlook", impact: "HIGH", actual: "Dovish", forecast: "Neutral", previous: "Hawkish" },
  { id: "e-in-4", time: "09:00 IST", country: "IND 🇮🇳", event: "GIFT Nifty Open & FII/DII Net Cash Activity", impact: "HIGH", actual: "+₹2,450 Cr", forecast: "+₹1,200 Cr", previous: "-₹850 Cr" },
];

