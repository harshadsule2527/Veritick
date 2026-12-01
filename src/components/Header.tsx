import React, { useState } from "react";
import { POPULAR_TICKERS } from "../data/mockData";
import { formatPrice } from "../utils/formatters";
import {
  TrendingUp,
  Activity,
  Zap,
  BarChart2,
  Code,
  Calculator,
  Newspaper,
  Bot,
  ShieldCheck,
  Bell,
  Sparkles,
  Globe,
  CheckCircle2,
  LogOut,
} from "lucide-react";

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  selectedTicker: string;
  setSelectedTicker: (ticker: string) => void;
  onOpenAIChat: () => void;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  selectedTicker,
  setSelectedTicker,
  onOpenAIChat,
  onLogout,
}) => {
  const [tickerCategory, setTickerCategory] = useState<"ALL_INDIAN" | "NSE_EQUITY" | "INR_CRYPTO" | "GLOBAL">("ALL_INDIAN");

  const filteredTickers = POPULAR_TICKERS.filter((t) => {
    if (tickerCategory === "NSE_EQUITY") return t.assetClass === "NSE Equity" || t.assetClass === "NSE F&O";
    if (tickerCategory === "INR_CRYPTO") return t.assetClass === "Indian Crypto";
    if (tickerCategory === "GLOBAL") return t.assetClass === "Global Crypto" || t.assetClass === "Global Stocks" || t.assetClass === "Commodities";
    return true; // ALL_INDIAN or default
  });

  return (
    <header className="bg-[#0b0e14] border-b border-gray-800 text-white sticky top-0 z-40 shadow-xl">
      {/* Indian Market & Global Scanner Status Bar */}
      <div className="bg-[#090c13] border-b border-gray-800/80 px-4 py-1 flex flex-wrap items-center justify-between text-[11px] font-mono text-gray-400 gap-2">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-800/50 px-2.5 py-0.5 rounded-full uppercase tracking-wider text-[10px]">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
            🇮🇳 INDIAN MARKETS ENGINE ACTIVE
          </div>

          <div className="hidden sm:flex items-center gap-3">
            <span className="flex items-center gap-1 text-gray-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              NSE/BSE (India): <strong className="text-white">OPEN (09:15 - 15:30 IST)</strong>
            </span>
            <span className="text-gray-600">|</span>
            <span className="flex items-center gap-1 text-gray-300">
              <span className="w-2 h-2 rounded-full bg-blue-400"></span>
              Indian Crypto (INR Pairs): <strong className="text-white">24/7 LIVE</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px]">
          <span>GIFT Nifty: <strong className="text-emerald-400 font-sans">24,920 (+0.9%)</strong></span>
          <span className="hidden md:inline">USD/INR: <strong className="text-amber-300 font-sans">₹83.85</strong></span>
          <span>AI Accuracy Rate: <strong className="text-emerald-400 font-sans">93.2%</strong></span>
        </div>
      </div>

      {/* Live Ticker Marquee Bar & Filter Pills */}
      <div className="bg-[#0f131d] border-b border-gray-800 px-4 py-1.5 overflow-x-auto flex items-center justify-between gap-4 no-scrollbar">
        {/* Category Selector Pills */}
        <div className="flex items-center gap-1 shrink-0 text-[11px] font-sans">
          <button
            onClick={() => setTickerCategory("ALL_INDIAN")}
            className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
              tickerCategory === "ALL_INDIAN"
                ? "bg-emerald-500 text-gray-950 shadow-md"
                : "bg-gray-800/70 text-gray-300 hover:text-white"
            }`}
          >
            🇮🇳 All Indian Markets
          </button>
          <button
            onClick={() => setTickerCategory("NSE_EQUITY")}
            className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
              tickerCategory === "NSE_EQUITY"
                ? "bg-emerald-500 text-gray-950 shadow-md"
                : "bg-gray-800/70 text-gray-300 hover:text-white"
            }`}
          >
            📈 NSE Stocks & F&O
          </button>
          <button
            onClick={() => setTickerCategory("INR_CRYPTO")}
            className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
              tickerCategory === "INR_CRYPTO"
                ? "bg-emerald-500 text-gray-950 shadow-md"
                : "bg-gray-800/70 text-gray-300 hover:text-white"
            }`}
          >
            🪙 Indian Crypto (INR)
          </button>
          <button
            onClick={() => setTickerCategory("GLOBAL")}
            className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
              tickerCategory === "GLOBAL"
                ? "bg-emerald-500 text-gray-950 shadow-md"
                : "bg-gray-800/70 text-gray-300 hover:text-white"
            }`}
          >
            🌐 Global Assets
          </button>
        </div>

        {/* Ticker Buttons */}
        <div className="flex items-center gap-2 shrink-0 overflow-x-auto no-scrollbar">
          {filteredTickers.map((t) => {
            const isSelected = t.symbol === selectedTicker;
            const isPos = t.change >= 0;
            return (
              <button
                key={t.symbol}
                onClick={() => setSelectedTicker(t.symbol)}
                className={`flex items-center gap-2 px-2.5 py-1 rounded-lg transition-all cursor-pointer shrink-0 ${
                  isSelected
                    ? "bg-blue-600/30 border border-blue-500/70 text-white font-bold"
                    : "bg-gray-900/60 hover:bg-gray-800/80 border border-gray-800 text-gray-300"
                }`}
              >
                <span className="font-mono text-xs font-bold text-white">{t.symbol}</span>
                <span className="font-mono text-xs text-gray-200">
                  {formatPrice(t.price, t.symbol, t.assetClass)}
                </span>
                <span
                  className={`font-mono text-[11px] font-bold ${
                    isPos ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {isPos ? "+" : ""}
                  {t.changePercent}%
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Header Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-4">
        {/* Brand Logo */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 via-teal-600 to-indigo-700 flex items-center justify-center shadow-lg shadow-emerald-500/10 border border-emerald-400/30">
            <Zap className="w-6 h-6 text-white fill-white/20" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-black tracking-tight bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent">
                TradeVisor <span className="text-emerald-400">AI</span>
              </h1>
              <span className="bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider flex items-center gap-1">
                🇮🇳 INDIA PRO EDITION
              </span>
            </div>
            <p className="text-[11px] text-gray-400 font-medium">
              NSE/BSE Equities & F&O • CoinDCX/WazirX INR Crypto • TradingView PineScript
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="hidden lg:flex items-center gap-1 bg-gray-900/80 border border-gray-800 p-1 rounded-xl">
          <button
            onClick={() => setActiveTab("terminal")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "terminal"
                ? "bg-emerald-500 text-gray-950 font-bold shadow-md shadow-emerald-500/20"
                : "text-gray-300 hover:text-white hover:bg-gray-800/60"
            }`}
          >
            <Activity className="w-4 h-4" />
            Trading Terminal
          </button>

          <button
            onClick={() => setActiveTab("angelone")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "angelone"
                ? "bg-amber-400 text-gray-950 font-bold shadow-md shadow-amber-400/20"
                : "text-gray-300 hover:text-white hover:bg-gray-800/60"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-amber-400"></span>
            <span>Binance & Angel One</span>
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
          </button>

          <button
            onClick={() => setActiveTab("ai-analysis")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "ai-analysis"
                ? "bg-emerald-500 text-gray-950 font-bold shadow-md shadow-emerald-500/20"
                : "text-gray-300 hover:text-white hover:bg-gray-800/60"
            }`}
          >
            <Bot className="w-4 h-4" />
            Multi-Agent Audit
          </button>

          <button
            onClick={() => setActiveTab("backtester")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "backtester"
                ? "bg-emerald-500 text-gray-950 font-bold shadow-md shadow-emerald-500/20"
                : "text-gray-300 hover:text-white hover:bg-gray-800/60"
            }`}
          >
            <BarChart2 className="w-4 h-4" />
            Backtester
          </button>

          <button
            onClick={() => setActiveTab("pinescript")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "pinescript"
                ? "bg-emerald-500 text-gray-950 font-bold shadow-md shadow-emerald-500/20"
                : "text-gray-300 hover:text-white hover:bg-gray-800/60"
            }`}
          >
            <Code className="w-4 h-4" />
            PineScript (TradingView)
          </button>

          <button
            onClick={() => setActiveTab("calculator")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "calculator"
                ? "bg-emerald-500 text-gray-950 font-bold shadow-md shadow-emerald-500/20"
                : "text-gray-300 hover:text-white hover:bg-gray-800/60"
            }`}
          >
            <Calculator className="w-4 h-4" />
            Risk Calculator (₹/$)
          </button>

          <button
            onClick={() => setActiveTab("news")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "news"
                ? "bg-emerald-500 text-gray-950 font-bold shadow-md shadow-emerald-500/20"
                : "text-gray-300 hover:text-white hover:bg-gray-800/60"
            }`}
          >
            <Newspaper className="w-4 h-4" />
            RBI & News
          </button>
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={onOpenAIChat}
            className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-lg shadow-blue-500/20 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300 fill-amber-300" />
            <span className="hidden sm:inline">Ask AI Advisor</span>
          </button>
          <button
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="flex items-center gap-1.5 bg-gray-900 hover:bg-gray-800 border border-gray-800 text-gray-300 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>

      {/* Mobile Subnav */}
      <div className="flex lg:hidden overflow-x-auto border-t border-gray-800/60 px-2 py-2 gap-1.5 bg-[#0e121a] no-scrollbar">
        <button
          onClick={() => setActiveTab("angelone")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
            activeTab === "angelone" ? "bg-amber-400 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
          }`}
        >
          Binance & Angel One
        </button>
        <button
          onClick={() => setActiveTab("terminal")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
            activeTab === "terminal" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
          }`}
        >
          Terminal
        </button>
        <button
          onClick={() => setActiveTab("ai-analysis")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
            activeTab === "ai-analysis" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
          }`}
        >
          AI Audit
        </button>
        <button
          onClick={() => setActiveTab("backtester")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
            activeTab === "backtester" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
          }`}
        >
          Backtester
        </button>
        <button
          onClick={() => setActiveTab("pinescript")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
            activeTab === "pinescript" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
          }`}
        >
          PineScript
        </button>
        <button
          onClick={() => setActiveTab("calculator")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
            activeTab === "calculator" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
          }`}
        >
          Calculator
        </button>
        <button
          onClick={() => setActiveTab("news")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
            activeTab === "news" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
          }`}
        >
          RBI & News
        </button>
      </div>
    </header>
  );
};

