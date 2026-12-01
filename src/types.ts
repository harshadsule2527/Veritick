export type AssetClass =
  | "NSE F&O"
  | "NSE Equity"
  | "BSE Equity"
  | "Indian Crypto"
  | "Global Crypto"
  | "Global Stocks"
  | "Commodities"
  | "Crypto"
  | "Stocks"
  | "Forex";

export type SignalType = "BUY" | "SELL";

export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1D";

export interface Signal {
  id: string;
  ticker: string;
  assetClass: AssetClass;
  type: SignalType;
  confidence: number; // 0 - 100
  entry: number;
  stopLoss: number;
  target1: number;
  target2: number;
  target3: number;
  timeframe: Timeframe;
  winRate: string;
  timestamp: string;
  status: "ACTIVE" | "TARGET 1 HIT" | "TARGET 2 HIT" | "STOP LOSS";
  reasoning: string;
}

export interface CandlestickData {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  signal?: SignalType;
  signalPrice?: number;
  sma20?: number;
  ema50?: number;
  upperBand?: number;
  lowerBand?: number;
  rsi?: number;
  macd?: number;
  macdSignal?: number;
}

export interface AIAnalysisResult {
  ticker: string;
  timeframe: string;
  signal: "STRONG BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG SELL";
  confidenceScore: number;
  currentPrice: number;
  entryZone: string;
  stopLoss: number;
  target1: number;
  target2: number;
  target3: number;
  riskRewardRatio: string;
  recommendedRisk: string;
  winProbability: string;
  summary: string;
  technicalAgent: {
    trend: string;
    keySupport: string;
    keyResistance: string;
    rsiReading: string;
    macdSignal: string;
    commentary: string;
  };
  fundamentalAgent: {
    catalyst: string;
    macroRating: string;
    commentary: string;
  };
  sentimentAgent: {
    overallBias: string;
    fearGreedIndex: number;
    commentary: string;
  };
  riskAgent: {
    volatilityLevel: "Low" | "Medium" | "High" | "Extreme";
    recommendedStopPipsPercent: string;
    commentary: string;
  };
}

export interface BacktestLog {
  tradeNumber: number;
  ticker: string;
  type: SignalType;
  entryDate: string;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  pnlPercent: number;
  outcome: "WIN" | "LOSS";
}

export interface BacktestSummary {
  strategyName: string;
  timeframe: string;
  totalTrades: number;
  winRate: number;
  profitFactor: number;
  netProfit: number;
  netProfitPercent: number;
  maxDrawdownPercent: number;
  sharpeRatio: number;
  equityCurve: { date: string; equity: number }[];
  trades: BacktestLog[];
}

export interface EconomicEvent {
  id: string;
  time: string;
  country: string;
  event: string;
  impact: "HIGH" | "MEDIUM" | "LOW";
  actual: string;
  forecast: string;
  previous: string;
}

export interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  text: string;
  timestamp: string;
}
