export type { Timeframe } from "./data/watchlist";
import type { MarketSource, Timeframe } from "./data/watchlist";

export type SignalType = "BUY" | "SELL";

/** A rule-based scanner signal (TradeVisor Trend v1) computed from real candles. */
export interface Signal {
  id: string;
  ticker: string; // display label
  watchId: string;
  source: MarketSource;
  assetClass: string;
  tradable: boolean;
  type: SignalType;
  entry: number;
  stopLoss: number;
  target1: number;
  target2: number;
  target3: number;
  timeframe: Timeframe;
  timestamp: string; // ISO time of the signal candle
  barsAgo: number;
  status: "ACTIVE" | "TARGET 1 HIT" | "TARGET 2 HIT" | "TARGET 3 HIT" | "STOP LOSS";
  reasoning: string;
  /** The same strategy backtested on the candles the scanner loaded. */
  stats: { bars: number; trades: number; winRate: number; profitFactor: number | null; netProfitPercent: number };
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
    fearGreedIndex: number | null;
    commentary: string;
  };
  riskAgent: {
    volatilityLevel: "Low" | "Medium" | "High" | "Extreme";
    recommendedStopPipsPercent: string;
    commentary: string;
  };
}

export interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  text: string;
  timestamp: string;
}
