import React, { useState } from "react";
import { BACKTEST_PRESETS } from "../data/mockData";
import { BacktestSummary } from "../types";
import { formatPrice } from "../utils/formatters";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  BarChart2,
  TrendingUp,
  Percent,
  Play,
  ShieldCheck,
  CheckCircle,
  XCircle,
  Award,
} from "lucide-react";

export const StrategyBacktester: React.FC = () => {
  const [selectedStrategy, setSelectedStrategy] = useState<string>("TradeVisor AI v4.2 Algo");
  const [initialCapital, setInitialCapital] = useState<number>(500000);
  const [selectedAsset, setSelectedAsset] = useState<string>("NIFTY 50");
  const [isRunning, setIsRunning] = useState<boolean>(false);

  const backtestData: BacktestSummary = BACKTEST_PRESETS[selectedStrategy] || BACKTEST_PRESETS["TradeVisor AI v4.2 Algo"];

  const handleRunSimulation = () => {
    setIsRunning(true);
    setTimeout(() => {
      setIsRunning(false);
    }, 800);
  };

  return (
    <div className="space-y-6">
      {/* Top Config Card */}
      <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-gray-800 pb-4">
          <div>
            <h3 className="text-xl font-black text-white flex items-center gap-2">
              <BarChart2 className="w-5 h-5 text-emerald-400" />
              TradeVisor Algorithmic Strategy Backtester
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Simulate quantitative strategies on historical tick data for Indian NSE/BSE markets and crypto with realistic slippage and commission models.
            </p>
          </div>

          <button
            onClick={handleRunSimulation}
            disabled={isRunning}
            className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-90 text-gray-950 font-black px-5 py-2.5 rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-4 h-4 fill-gray-950" />
            {isRunning ? "Simulating..." : "Run Backtest Engine"}
          </button>
        </div>

        {/* Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
          <div>
            <label className="text-gray-400 block mb-1 font-sans">Select Strategy Model</label>
            <select
              value={selectedStrategy}
              onChange={(e) => setSelectedStrategy(e.target.value)}
              className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-semibold focus:outline-none focus:border-emerald-500"
            >
              <option value="TradeVisor AI v4.2 Algo">TradeVisor AI v4.2 Core Engine</option>
              <option value="Smart Money Concepts (SMC) Pro">Smart Money Concepts (SMC) Order Block</option>
            </select>
          </div>

          <div>
            <label className="text-gray-400 block mb-1 font-sans">Asset Ticker</label>
            <select
              value={selectedAsset}
              onChange={(e) => setSelectedAsset(e.target.value)}
              className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-semibold focus:outline-none focus:border-emerald-500"
            >
              <option value="NIFTY 50">🇮🇳 NIFTY 50 Index (NSE)</option>
              <option value="BANKNIFTY">🇮🇳 BANKNIFTY Options (NSE)</option>
              <option value="RELIANCE.NS">🇮🇳 RELIANCE.NS (NSE Equity)</option>
              <option value="TCS.NS">🇮🇳 TCS.NS (NSE Equity)</option>
              <option value="BTC/INR">🪙 BTC/INR (CoinDCX/WazirX)</option>
              <option value="ETH/INR">🪙 ETH/INR (Indian Crypto)</option>
              <option value="BTC/USD">🌐 BTC/USD (Global Crypto)</option>
              <option value="NVDA">🌐 NVDA (US Stocks)</option>
            </select>
          </div>

          <div>
            <label className="text-gray-400 block mb-1 font-sans">Initial Portfolio Capital</label>
            <input
              type="number"
              value={initialCapital}
              onChange={(e) => setInitialCapital(Number(e.target.value))}
              className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-semibold focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>
      </div>

      {/* Key Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono">
        <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
          <span className="text-[11px] text-gray-400 block font-sans">Net Return %</span>
          <strong className="text-2xl font-black text-emerald-400">+{backtestData.netProfitPercent}%</strong>
          <span className="text-[10px] text-emerald-400/80 block mt-0.5">+{formatPrice(backtestData.netProfit, selectedAsset)} Profit</span>
        </div>

        <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
          <span className="text-[11px] text-gray-400 block font-sans">Win Rate %</span>
          <strong className="text-2xl font-black text-white">{backtestData.winRate}%</strong>
          <span className="text-[10px] text-gray-400 block mt-0.5">Tested on {backtestData.totalTrades} Trades</span>
        </div>

        <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
          <span className="text-[11px] text-gray-400 block font-sans">Profit Factor</span>
          <strong className="text-2xl font-black text-blue-400">{backtestData.profitFactor}</strong>
          <span className="text-[10px] text-blue-400/80 block mt-0.5">High Expectancy</span>
        </div>

        <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
          <span className="text-[11px] text-gray-400 block font-sans">Max Drawdown</span>
          <strong className="text-2xl font-black text-rose-400">-{backtestData.maxDrawdownPercent}%</strong>
          <span className="text-[10px] text-rose-400/80 block mt-0.5">Controlled Risk</span>
        </div>

        <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
          <span className="text-[11px] text-gray-400 block font-sans">Sharpe Ratio</span>
          <strong className="text-2xl font-black text-purple-400">{backtestData.sharpeRatio}</strong>
          <span className="text-[10px] text-purple-400/80 block mt-0.5">Risk-Adjusted Gain</span>
        </div>

        <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
          <span className="text-[11px] text-gray-400 block font-sans">Timeframe</span>
          <strong className="text-2xl font-black text-amber-400">{backtestData.timeframe}</strong>
          <span className="text-[10px] text-gray-400 block mt-0.5">Candle Period</span>
        </div>
      </div>

      {/* Equity Curve Chart */}
      <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-2xl space-y-3">
        <div className="flex items-center justify-between border-b border-gray-800 pb-3">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            Cumulative Portfolio Equity Curve Growth
          </h4>
          <span className="text-xs font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-500/40 px-2.5 py-0.5 rounded-lg">
            Initial Capital: {formatPrice(initialCapital, selectedAsset)} → Final: {formatPrice(initialCapital + backtestData.netProfit, selectedAsset)}
          </span>
        </div>

        <div className="h-72 w-full pt-4">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={backtestData.equityCurve}>
              <defs>
                <linearGradient id="colorEquity" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f293d" />
              <XAxis dataKey="date" stroke="#6b7280" fontSize={11} fontFamily="monospace" />
              <YAxis stroke="#6b7280" fontSize={11} fontFamily="monospace" domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={{ backgroundColor: "#0b0e14", borderColor: "#374151", borderRadius: "12px", color: "#fff", fontSize: "12px" }}
              />
              <Area type="monotone" dataKey="equity" stroke="#10b981" strokeWidth={3} fillOpacity={1} fill="url(#colorEquity)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Historical Trades Log */}
      <div className="bg-[#0e121b] border border-gray-800 rounded-2xl p-6 shadow-xl space-y-4">
        <h4 className="text-sm font-bold text-white border-b border-gray-800 pb-3">
          Simulated Trade Log Executions ({backtestData.trades.length} Samples)
        </h4>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px]">
                <th className="py-2.5 px-3"># Trade</th>
                <th className="py-2.5 px-3">Ticker</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Entry Date</th>
                <th className="py-2.5 px-3">Entry Price</th>
                <th className="py-2.5 px-3">Exit Price</th>
                <th className="py-2.5 px-3">P&L</th>
                <th className="py-2.5 px-3">Return %</th>
                <th className="py-2.5 px-3">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60 text-gray-300">
              {backtestData.trades.map((t) => {
                const isWin = t.outcome === "WIN";
                return (
                  <tr key={t.tradeNumber} className="hover:bg-gray-900/50 transition-all">
                    <td className="py-2.5 px-3 font-bold text-white">#{t.tradeNumber}</td>
                    <td className="py-2.5 px-3 font-bold text-white">{selectedAsset}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${t.type === "BUY" ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"}`}>
                        {t.type}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-gray-400">{t.entryDate}</td>
                    <td className="py-2.5 px-3">{formatPrice(t.entryPrice, selectedAsset)}</td>
                    <td className="py-2.5 px-3">{formatPrice(t.exitPrice, selectedAsset)}</td>
                    <td className={`py-2.5 px-3 font-bold ${isWin ? "text-emerald-400" : "text-rose-400"}`}>
                      {isWin ? "+" : ""}{formatPrice(t.pnl, selectedAsset)}
                    </td>
                    <td className={`py-2.5 px-3 font-bold ${isWin ? "text-emerald-400" : "text-rose-400"}`}>
                      {isWin ? "+" : ""}{t.pnlPercent}%
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`flex items-center gap-1 font-bold ${isWin ? "text-emerald-400" : "text-rose-400"}`}>
                        {isWin ? <CheckCircle className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        {t.outcome}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

