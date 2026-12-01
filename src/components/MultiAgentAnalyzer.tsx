import React, { useState } from "react";
import { AIAnalysisResult } from "../types";
import { POPULAR_TICKERS } from "../data/mockData";
import { formatPrice } from "../utils/formatters";
import { api, errorMessage } from "../lib/api";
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
  onExecuteAngelOne?: (signal: any) => void;
}

export const MultiAgentAnalyzer: React.FC<MultiAgentAnalyzerProps> = ({
  initialTicker = "NIFTY 50",
  onApplySignalToChart,
  onExecuteAngelOne,
}) => {
  const [ticker, setTicker] = useState(initialTicker);
  const [assetType, setAssetType] = useState("NSE F&O");
  const [timeframe, setTimeframe] = useState("1h");
  const [loading, setLoading] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const runMultiAgentAudit = async (targetTicker = ticker) => {
    setLoading(true);
    setProgressStep(1);
    setAnalysis(null);
    setAnalysisError(null);

    // Step simulation for visual polish
    const timer1 = setTimeout(() => setProgressStep(2), 600);
    const timer2 = setTimeout(() => setProgressStep(3), 1200);
    const timer3 = setTimeout(() => setProgressStep(4), 1800);

    try {
      const data = await api<{ data: AIAnalysisResult }>("/api/ai-analysis", {
        body: { ticker: targetTicker, assetType, timeframe },
      });
      setAnalysis(data.data);
    } catch (err) {
      setAnalysisError(errorMessage(err));
    } finally {
      clearTimeout(timer1);
      clearTimeout(timer2);
      clearTimeout(timer3);
      setLoading(false);
      setProgressStep(0);
    }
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
              GEMINI MULTI-AGENT SCANNER (INDIAN & GLOBAL MARKETS)
            </span>
          </div>
          <h2 className="text-2xl font-black text-white tracking-tight">
            Institutional Multi-Agent Trade Audit
          </h2>
          <p className="text-xs text-gray-300 mt-1 leading-relaxed">
            TradeVisor AI deploys four parallel AI agents (Technical, Fundamental, Sentiment, and Risk) to synthesize NSE/BSE option chain open interest, Indian equity order blocks, CoinDCX/WazirX order book depth, and position risk parameters.
          </p>
        </div>

        {/* Input Bar */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px]">
            <input
              type="text"
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              placeholder="Enter Ticker (e.g. NIFTY 50, RELIANCE.NS, BTC/INR)"
              className="w-full bg-gray-900 border border-gray-700 rounded-xl px-4 py-2.5 text-sm font-mono text-white font-bold placeholder-gray-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <select
            value={assetType}
            onChange={(e) => setAssetType(e.target.value)}
            className="bg-gray-900 border border-gray-700 text-white rounded-xl px-3 py-2.5 text-xs font-semibold focus:outline-none focus:border-emerald-500"
          >
            <option value="NSE F&O">NSE Index & F&O</option>
            <option value="NSE Equity">NSE Equity Stocks</option>
            <option value="Indian Crypto">Indian Crypto (INR)</option>
            <option value="Global Crypto">Global Crypto</option>
            <option value="Global Stocks">Global Stocks</option>
          </select>

          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="bg-gray-900 border border-gray-700 text-white rounded-xl px-3 py-2.5 text-xs font-mono font-semibold focus:outline-none focus:border-emerald-500"
          >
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
            {loading ? "Agents Scanning..." : "Run Multi-Agent Audit"}
          </button>
        </div>

        {/* Quick Chip Pickers */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-gray-400 font-mono">Popular Indian Tickers:</span>
          {POPULAR_TICKERS.slice(0, 7).map((t) => (
            <button
              key={t.symbol}
              onClick={() => {
                setTicker(t.symbol);
                setAssetType(t.assetClass);
                runMultiAgentAudit(t.symbol);
              }}
              className="bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer border border-gray-700/50"
            >
              {t.symbol}
            </button>
          ))}
        </div>
      </div>

      {/* Progress Scanner Animation state */}
      {loading && (
        <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl space-y-4">
          <div className="flex items-center justify-between text-xs font-mono text-gray-300">
            <span className="flex items-center gap-2 font-bold text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
              DEPLOYING MULTI-AGENT ENGINE FOR {ticker}...
            </span>
            <span>{progressStep * 25}% Complete</span>
          </div>

          <div className="w-full bg-gray-900 rounded-full h-2 overflow-hidden border border-gray-800">
            <div
              className="bg-gradient-to-r from-emerald-500 via-teal-400 to-blue-500 h-full transition-all duration-500"
              style={{ width: `${progressStep * 25}%` }}
            ></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 ${
                progressStep >= 1 ? "bg-emerald-950/40 border-emerald-500/50 text-emerald-300 font-bold" : "bg-gray-900/50 border-gray-800 text-gray-500"
              }`}
            >
              <BarChart className="w-4 h-4" />
              1. Technical Agent
            </div>
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 ${
                progressStep >= 2 ? "bg-blue-950/40 border-blue-500/50 text-blue-300 font-bold" : "bg-gray-900/50 border-gray-800 text-gray-500"
              }`}
            >
              <Bot className="w-4 h-4" />
              2. Fundamental Agent
            </div>
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 ${
                progressStep >= 3 ? "bg-purple-950/40 border-purple-500/50 text-purple-300 font-bold" : "bg-gray-900/50 border-gray-800 text-gray-500"
              }`}
            >
              <Brain className="w-4 h-4" />
              3. Sentiment Agent
            </div>
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 ${
                progressStep >= 4 ? "bg-amber-950/40 border-amber-500/50 text-amber-300 font-bold" : "bg-gray-900/50 border-gray-800 text-gray-500"
              }`}
            >
              <Scale className="w-4 h-4" />
              4. Risk Agent
            </div>
          </div>
        </div>
      )}

      {/* Analysis Result Output Dashboard */}
      {analysisError && !loading && (
        <div role="alert" className="bg-rose-500/10 border border-rose-500/40 text-rose-300 text-xs rounded-2xl p-4">
          <strong className="font-bold">AI analysis failed.</strong> {analysisError}
        </div>
      )}

      {analysis && !loading && (
        <div className="bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs rounded-2xl p-3">
          ⚠ This analysis is generated by an AI model that is not given live market prices yet. Treat every price level as
          unverified — never trade it without checking the live chart.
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
                <span className="text-[11px] text-gray-400 font-mono block uppercase">Win Probability</span>
                <strong className="text-3xl font-black text-emerald-400 font-mono">{analysis.winProbability}</strong>
                <span className="text-[10px] text-gray-400 block mt-0.5">Confidence Score: {analysis.confidenceScore}%</span>
              </div>
            </div>

            {/* Key Execution Levels Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5 font-mono text-xs">
              <div className="bg-gray-900/60 border border-gray-800/80 p-3 rounded-xl">
                <span className="text-gray-400 text-[10px] block uppercase font-sans">Current Price</span>
                <strong className="text-white text-base">{formatPrice(analysis.currentPrice, analysis.ticker)}</strong>
              </div>
              <div className="bg-gray-900/60 border border-gray-800/80 p-3 rounded-xl">
                <span className="text-gray-400 text-[10px] block uppercase font-sans">Entry Zone</span>
                <strong className="text-blue-400 text-sm">{analysis.entryZone}</strong>
              </div>
              <div className="bg-rose-950/20 border border-rose-500/30 p-3 rounded-xl">
                <span className="text-rose-400 text-[10px] block uppercase font-sans">Stop Loss</span>
                <strong className="text-rose-400 text-base">{formatPrice(analysis.stopLoss, analysis.ticker)}</strong>
              </div>
              <div className="bg-emerald-950/20 border border-emerald-500/30 p-3 rounded-xl">
                <span className="text-emerald-400 text-[10px] block uppercase font-sans">Target 1 (TP1)</span>
                <strong className="text-emerald-400 text-base">{formatPrice(analysis.target1, analysis.ticker)}</strong>
              </div>
              <div className="bg-emerald-950/20 border border-emerald-500/30 p-3 rounded-xl">
                <span className="text-emerald-400 text-[10px] block uppercase font-sans">Target 2 (TP2)</span>
                <strong className="text-emerald-300 text-base">{formatPrice(analysis.target2, analysis.ticker)}</strong>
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

              {onExecuteAngelOne && (
                <button
                  onClick={() =>
                    onExecuteAngelOne({
                      ticker: analysis.ticker,
                      type: analysis.signal.includes("BUY") ? "BUY" : "SELL",
                      entry: analysis.currentPrice,
                      stopLoss: analysis.stopLoss,
                      target1: analysis.target1,
                    })
                  }
                  className={`font-black px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-lg transition-all cursor-pointer ${
                    analysis.ticker.includes("BTC") ||
                    analysis.ticker.includes("ETH") ||
                    analysis.ticker.includes("SOL") ||
                    analysis.ticker.includes("XRP") ||
                    analysis.ticker.includes("DOGE")
                      ? "bg-amber-400 hover:bg-amber-300 text-gray-950 shadow-amber-400/25"
                      : "bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-gray-950 shadow-emerald-500/25"
                  }`}
                >
                  <Zap className="w-4 h-4 fill-current" />
                  <span>
                    {analysis.ticker.includes("BTC") ||
                    analysis.ticker.includes("ETH") ||
                    analysis.ticker.includes("SOL") ||
                    analysis.ticker.includes("XRP") ||
                    analysis.ticker.includes("DOGE")
                      ? "Execute Signal on Binance API"
                      : "Execute Signal on Angel One SmartAPI"}
                  </span>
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
                    <strong className="text-emerald-400">{analysis.sentimentAgent?.fearGreedIndex} / 100</strong>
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

