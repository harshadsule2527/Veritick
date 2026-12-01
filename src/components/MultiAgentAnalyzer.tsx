import React, { useState } from "react";
import { AIAnalysisResult } from "../types";
import { WATCHLIST } from "../data/watchlist";
import { api, errorMessage } from "../lib/api";
import type { OrderPrefill } from "../App";
import {
  Bot,
  Zap,
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  BarChart,
  Brain,
  Scale,
  Sparkles,
  CheckCircle,
  Clock,
  ArrowRight,
  Layers,
} from "lucide-react";

interface MultiAgentAnalyzerProps {
  initialTicker?: string;
  onApplySignalToChart?: (ticker: string) => void;
  onOpenOrderPad?: (prefill: OrderPrefill) => void;
}

interface MarketInfo {
  label: string;
  symbol: string;
  source: "angel" | "binance";
  tradable: boolean;
  price: number;
  currency: "INR" | "USDT";
  asOf: string;
}

export const MultiAgentAnalyzer: React.FC<MultiAgentAnalyzerProps> = ({
  initialTicker = "BTCUSDT",
  onApplySignalToChart,
  onOpenOrderPad,
}) => {
  const [ticker, setTicker] = useState(initialTicker);
  const [timeframe, setTimeframe] = useState("1h");
  const [market, setMarket] = useState<MarketInfo | null>(null);
  const [levelWarnings, setLevelWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const runMultiAgentAudit = async (targetTicker = ticker) => {
    setLoading(true);
    setProgressStep(1);
    setAnalysis(null);
    setAnalysisError(null);
    setLevelWarnings([]);

    try {
      const data = await api<{ data: AIAnalysisResult; market: MarketInfo; warnings: string[] }>("/api/ai-analysis", {
        body: { ticker: targetTicker, timeframe },
      });
      setAnalysis(data.data);
      setMarket(data.market);
      setLevelWarnings(data.warnings ?? []);
    } catch (err) {
      setAnalysisError(errorMessage(err));
    } finally {
      setLoading(false);
      setProgressStep(0);
    }
  };

  const money = (v: number) => {
    const d = Math.abs(v) >= 100 ? 2 : Math.abs(v) >= 1 ? 3 : 5;
    return `${market?.currency === "INR" ? "₹" : ""}${Number(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}${market?.currency === "USDT" ? " USDT" : ""}`;
  };

  const getSignalBadgeColor = (sig?: string) => {
    switch (sig) {
      case "STRONG BUY":
        return "bg-emerald-500 text-gray-950 font-black border-emerald-400";
      case "BUY":
        return "bg-emerald-600/30 text-emerald-400 border-emerald-500/50";
      case "NEUTRAL":
        return "bg-amber-500/30 text-amber-300 border-amber-500/50";
      case "SELL":
        return "bg-rose-600/30 text-rose-400 border-rose-500/50";
      case "STRONG SELL":
        return "bg-rose-600 text-white font-black border-rose-400";
      default:
        return "bg-emerald-500 text-gray-950 font-black";
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#0b0e17] via-[#0f1524] to-[#0b0e17] border border-gray-800 p-6 rounded-2xl shadow-2xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-gradient-to-l from-emerald-500/10 to-transparent pointer-events-none"></div>
        <div className="max-w-3xl">
          <div className="flex items-center gap-2 mb-2">
            <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-amber-300 fill-amber-300" />
              GEMINI ANALYSIS ON LIVE MARKET DATA
            </span>
          </div>
          <h2 className="text-2xl font-black text-white tracking-tight">
            AI trade analysis
          </h2>
          <p className="text-xs text-gray-300 mt-1 leading-relaxed">
            The server loads live candles and indicators (EMA, RSI, ATR, MACD, Bollinger) for the symbol and asks Gemini for a structured
            plan based only on that data. The current price shown is always the real one; levels that look wrong are flagged.
          </p>
        </div>

        {/* Input Bar */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px]">
            <input
              type="text"
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              placeholder="Symbol, e.g. BTCUSDT, RELIANCE, NIFTY"
              className="w-full bg-gray-900 border border-gray-700 rounded-xl px-4 py-2.5 text-sm font-mono text-white font-bold placeholder-gray-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="bg-gray-900 border border-gray-700 text-white rounded-xl px-3 py-2.5 text-xs font-mono font-semibold focus:outline-none focus:border-emerald-500"
          >
            <option value="5m">5m Timeframe</option>
            <option value="15m">15m Timeframe</option>
            <option value="1h">1h Timeframe</option>
            <option value="4h">4h Timeframe</option>
            <option value="1D">Daily (1D)</option>
          </select>

          <button
            onClick={() => runMultiAgentAudit()}
            disabled={loading}
            className="bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:opacity-95 text-gray-950 font-black px-6 py-2.5 rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-50"
          >
            <Zap className="w-4 h-4 fill-gray-950" />
            {loading ? "Analysing…" : "Run AI analysis"}
          </button>
        </div>

        {/* Quick Chip Pickers */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-gray-400 font-mono">Watchlist:</span>
          {WATCHLIST.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTicker(t.id);
                runMultiAgentAudit(t.id);
              }}
              className="bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer border border-gray-700/50"
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl text-xs font-mono text-emerald-300 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
          Loading live data for {ticker} and asking Gemini…
        </div>
      )}

      {/* Analysis Result Output Dashboard */}
      {analysisError && !loading && (
        <div role="alert" className="bg-rose-500/10 border border-rose-500/40 text-rose-300 text-xs rounded-2xl p-4">
          <strong className="font-bold">AI analysis failed.</strong> {analysisError}
        </div>
      )}

      {analysis && !loading && market && (
        <div className="bg-blue-500/10 border border-blue-500/30 text-blue-200 text-xs rounded-2xl p-3">
          Based on live {market.source === "angel" ? "Angel One" : "Binance"} data for {market.label} at{" "}
          {new Date(market.asOf).toLocaleTimeString()} (price {money(market.price)}). AI output is analysis, not a guarantee; check the chart
          before trading.
        </div>
      )}
      {analysis && !loading && levelWarnings.length > 0 && (
        <div role="alert" className="bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs rounded-2xl p-3 space-y-1">
          <strong>These levels look wrong — do not use them as-is:</strong>
          <ul className="list-disc list-inside">
            {levelWarnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {analysis && !loading && (
        <div className="space-y-6">
          {/* Executive Summary Card */}
          <div className="bg-[#0e131f] border border-gray-800 p-6 rounded-2xl shadow-2xl relative overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-800/80 pb-5">
              <div>
                <div className="flex items-center gap-3">
                  <h3 className="text-2xl font-black text-white font-mono">{analysis.ticker}</h3>
                  <span className="text-xs font-mono text-gray-400 bg-gray-800 px-2.5 py-1 rounded-lg">
                    {analysis.timeframe} Chart
                  </span>
                  <span
                    className={`px-3 py-1 rounded-lg border text-xs tracking-wide uppercase font-mono ${getSignalBadgeColor(
                      analysis.signal
                    )}`}
                  >
                    {analysis.signal}
                  </span>
                </div>
                <p className="text-xs text-gray-300 mt-2 max-w-2xl leading-relaxed">{analysis.summary}</p>
              </div>

              <div className="bg-[#090d16] border border-gray-800 p-4 rounded-xl text-center min-w-[180px]">
                <span className="text-[11px] text-gray-400 font-mono block uppercase">Model confidence</span>
                <strong className="text-3xl font-black text-emerald-400 font-mono">{analysis.confidenceScore}%</strong>
                <span className="text-[10px] text-gray-400 block mt-0.5">Subjective, not a win probability</span>
              </div>
            </div>

            {/* Key Execution Levels Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5 font-mono text-xs">
              <div className="bg-gray-900/60 border border-gray-800/80 p-3 rounded-xl">
                <span className="text-gray-400 text-[10px] block uppercase font-sans">Current Price</span>
                <strong className="text-white text-base">{money(analysis.currentPrice)}</strong>
              </div>
              <div className="bg-gray-900/60 border border-gray-800/80 p-3 rounded-xl">
                <span className="text-gray-400 text-[10px] block uppercase font-sans">Entry Zone</span>
                <strong className="text-blue-400 text-sm">{analysis.entryZone}</strong>
              </div>
              <div className="bg-rose-950/20 border border-rose-500/30 p-3 rounded-xl">
                <span className="text-rose-400 text-[10px] block uppercase font-sans">Stop Loss</span>
                <strong className="text-rose-400 text-base">{money(analysis.stopLoss)}</strong>
              </div>
              <div className="bg-emerald-950/20 border border-emerald-500/30 p-3 rounded-xl">
                <span className="text-emerald-400 text-[10px] block uppercase font-sans">Target 1 (TP1)</span>
                <strong className="text-emerald-400 text-base">{money(analysis.target1)}</strong>
              </div>
              <div className="bg-emerald-950/20 border border-emerald-500/30 p-3 rounded-xl">
                <span className="text-emerald-400 text-[10px] block uppercase font-sans">Target 2 (TP2)</span>
                <strong className="text-emerald-300 text-base">{money(analysis.target2)}</strong>
              </div>
              <div className="bg-emerald-950/20 border border-emerald-500/30 p-3 rounded-xl">
                <span className="text-emerald-400 text-[10px] block uppercase font-sans">Risk / Reward</span>
                <strong className="text-emerald-400 text-base">{analysis.riskRewardRatio}</strong>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
              {onApplySignalToChart && (
                <button
                  onClick={() => onApplySignalToChart(analysis.ticker)}
                  className="bg-gray-800 hover:bg-gray-700 text-gray-200 font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer border border-gray-700"
                >
                  <span>Load on Chart Terminal</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {onOpenOrderPad && market?.tradable && analysis.signal !== "NEUTRAL" && levelWarnings.length === 0 && (
                <button
                  onClick={() =>
                    onOpenOrderPad({
                      symbol: market.symbol,
                      type: analysis.signal.includes("BUY") ? "BUY" : "SELL",
                      entry: analysis.currentPrice,
                      stopLoss: analysis.stopLoss,
                      target: analysis.target2,
                    })
                  }
                  className={`font-black px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer text-gray-950 ${
                    market.source === "binance" ? "bg-amber-400 hover:bg-amber-300" : "bg-emerald-500 hover:bg-emerald-400"
                  }`}
                >
                  <Zap className="w-4 h-4" />
                  <span>Open in {market.source === "binance" ? "Binance" : "Angel One"} order pad</span>
                </button>
              )}
            </div>
          </div>

          {/* Detailed Cards for 4 AI Agents */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Technical Agent Card */}
            <div className="bg-[#0e121b] border border-gray-800 p-5 rounded-2xl shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-3 pb-3 border-b border-gray-800">
                  <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <BarChart className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Technical Agent</h4>
                    <p className="text-[11px] text-gray-400">Structure, Option Chain, EMA Ribbon & Order Blocks</p>
                  </div>
                </div>

                <div className="space-y-2 text-xs font-mono mb-3">
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Primary Trend:</span>
                    <strong className="text-emerald-400">{analysis.technicalAgent?.trend}</strong>
                  </div>
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Key Support:</span>
                    <strong className="text-white">{analysis.technicalAgent?.keySupport}</strong>
                  </div>
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Key Resistance:</span>
                    <strong className="text-white">{analysis.technicalAgent?.keyResistance}</strong>
                  </div>
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">RSI Signal:</span>
                    <strong className="text-amber-300">{analysis.technicalAgent?.rsiReading}</strong>
                  </div>
                </div>

                <p className="text-xs text-gray-300 leading-relaxed bg-gray-900/60 p-3 rounded-xl border border-gray-800">
                  {analysis.technicalAgent?.commentary}
                </p>
              </div>
            </div>

            {/* Fundamental Agent Card */}
            <div className="bg-[#0e121b] border border-gray-800 p-5 rounded-2xl shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-3 pb-3 border-b border-gray-800">
                  <div className="p-2 rounded-lg bg-blue-500/20 text-blue-400 border border-blue-500/30">
                    <Bot className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Fundamental Agent</h4>
                    <p className="text-[11px] text-gray-400">FII/DII Net Flows, GIFT Nifty & RBI Rates</p>
                  </div>
                </div>

                <div className="space-y-2 text-xs font-mono mb-3">
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Macro Rating:</span>
                    <strong className="text-blue-400">{analysis.fundamentalAgent?.macroRating}</strong>
                  </div>
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Key Catalyst:</span>
                    <strong className="text-white">{analysis.fundamentalAgent?.catalyst}</strong>
                  </div>
                </div>

                <p className="text-xs text-gray-300 leading-relaxed bg-gray-900/60 p-3 rounded-xl border border-gray-800">
                  {analysis.fundamentalAgent?.commentary}
                </p>
              </div>
            </div>

            {/* Sentiment Agent Card */}
            <div className="bg-[#0e121b] border border-gray-800 p-5 rounded-2xl shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-3 pb-3 border-b border-gray-800">
                  <div className="p-2 rounded-lg bg-purple-500/20 text-purple-400 border border-purple-500/30">
                    <Brain className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Sentiment Agent</h4>
                    <p className="text-[11px] text-gray-400">NSE Option Put/Call Ratio & Domestic Flows</p>
                  </div>
                </div>

                <div className="space-y-2 text-xs font-mono mb-3">
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Overall Bias:</span>
                    <strong className="text-purple-300">{analysis.sentimentAgent?.overallBias}</strong>
                  </div>
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Fear & Greed Index:</span>
                    <strong className="text-emerald-400">{analysis.sentimentAgent?.fearGreedIndex ?? "n/a"}{analysis.sentimentAgent?.fearGreedIndex != null ? " / 100" : ""}</strong>
                  </div>
                </div>

                <p className="text-xs text-gray-300 leading-relaxed bg-gray-900/60 p-3 rounded-xl border border-gray-800">
                  {analysis.sentimentAgent?.commentary}
                </p>
              </div>
            </div>

            {/* Risk Agent Card */}
            <div className="bg-[#0e121b] border border-gray-800 p-5 rounded-2xl shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-3 pb-3 border-b border-gray-800">
                  <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
                    <Scale className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Risk Agent</h4>
                    <p className="text-[11px] text-gray-400">India VIX, Position Sizing (₹) & Stop Parameters</p>
                  </div>
                </div>

                <div className="space-y-2 text-xs font-mono mb-3">
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Volatility Level:</span>
                    <strong className="text-amber-400">{analysis.riskAgent?.volatilityLevel}</strong>
                  </div>
                  <div className="flex justify-between border-b border-gray-800/50 pb-1">
                    <span className="text-gray-400">Rec. Account Risk:</span>
                    <strong className="text-emerald-400">{analysis.recommendedRisk}</strong>
                  </div>
                </div>

                <p className="text-xs text-gray-300 leading-relaxed bg-gray-900/60 p-3 rounded-xl border border-gray-800">
                  {analysis.riskAgent?.commentary}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

