import React, { useEffect, useState } from "react";
import { Activity, BarChart2, Bot, Calculator, Code, LogOut, Sparkles, Wallet, Zap } from "lucide-react";
import { api } from "../lib/api";
import { WATCHLIST, type WatchItem } from "../data/watchlist";

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  selectedTicker: string;
  setSelectedTicker: (ticker: string) => void;
  onOpenAIChat: () => void;
  onLogout: () => void;
}

interface Quote {
  last: number;
  change: number;
  changePercent: number;
}

interface WatchlistResponse {
  items: WatchItem[];
  quotes: Record<string, Quote>;
  unavailable: Record<string, string>;
  nse: { open: boolean; note: string };
  asOf: string;
}

const TABS = [
  { id: "terminal", label: "Terminal", icon: Activity },
  { id: "angelone", label: "Broker Hub", icon: Wallet },
  { id: "ai-analysis", label: "AI Analysis", icon: Bot },
  { id: "backtester", label: "Backtester", icon: BarChart2 },
  { id: "pinescript", label: "PineScript", icon: Code },
  { id: "calculator", label: "Position Size", icon: Calculator },
];

const fmt = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 3 : 5 });

export const Header: React.FC<HeaderProps> = ({ activeTab, setActiveTab, selectedTicker, setSelectedTicker, onOpenAIChat, onLogout }) => {
  const [market, setMarket] = useState<WatchlistResponse | null>(null);
  const [group, setGroup] = useState<"ALL" | "INDIA" | "CRYPTO">("ALL");

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api<WatchlistResponse>("/api/market/watchlist")
        .then((d) => !cancelled && setMarket(d))
        .catch(() => undefined);
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const items = WATCHLIST.filter((w) => group === "ALL" || (group === "INDIA" ? w.source === "angel" : w.source === "binance"));
  const angelMissing = market && WATCHLIST.some((w) => w.source === "angel" && market.unavailable[w.id]);

  return (
    <header className="bg-[#0b0e14] border-b border-gray-800 text-white sticky top-0 z-40 shadow-xl">
      {/* Market status */}
      <div className="bg-[#090c13] border-b border-gray-800/80 px-4 py-1 flex flex-wrap items-center justify-between text-[11px] font-mono text-gray-400 gap-2">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5" title={market?.nse.note}>
            <span className={`w-2 h-2 rounded-full ${market?.nse.open ? "bg-emerald-400" : "bg-gray-500"}`}></span>
            NSE: <strong className="text-white">{market ? (market.nse.open ? "OPEN" : "CLOSED") : "…"}</strong>
            <span className="hidden sm:inline text-gray-500">(09:15–15:30 IST)</span>
          </span>
          <span className="text-gray-700">|</span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-400"></span>
            Crypto futures: <strong className="text-white">24/7</strong>
          </span>
        </div>
        <span className="text-gray-500">
          {angelMissing ? "NSE quotes need an Angel One session · " : ""}
          {market ? `Quotes ${new Date(market.asOf).toLocaleTimeString()}` : "Loading quotes…"}
        </span>
      </div>

      {/* Live watchlist */}
      <div className="bg-[#0f131d] border-b border-gray-800 px-4 py-1.5 flex items-center gap-3 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 shrink-0 text-[11px]">
          {(["ALL", "INDIA", "CRYPTO"] as const).map((g) => (
            <button
              key={g}
              onClick={() => setGroup(g)}
              className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${group === g ? "bg-emerald-500 text-gray-950" : "bg-gray-800/70 text-gray-300 hover:text-white"}`}
            >
              {g === "ALL" ? "All" : g === "INDIA" ? "🇮🇳 NSE" : "Crypto"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {items.map((w) => {
            const q = market?.quotes[w.id];
            const selected = w.id === selectedTicker;
            return (
              <button
                key={w.id}
                onClick={() => setSelectedTicker(w.id)}
                title={market?.unavailable[w.id]}
                className={`flex items-center gap-2 px-2.5 py-1 rounded-lg cursor-pointer shrink-0 border ${
                  selected ? "bg-blue-600/30 border-blue-500/70" : "bg-gray-900/60 hover:bg-gray-800/80 border-gray-800"
                }`}
              >
                <span className="font-mono text-xs font-bold text-white">{w.label}</span>
                {q ? (
                  <>
                    <span className="font-mono text-xs text-gray-200">
                      {w.source === "angel" ? "₹" : ""}
                      {fmt(q.last)}
                    </span>
                    <span className={`font-mono text-[11px] font-bold ${q.changePercent >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {q.changePercent >= 0 ? "+" : ""}
                      {q.changePercent.toFixed(2)}%
                    </span>
                  </>
                ) : (
                  <span className="font-mono text-[11px] text-gray-600">—</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Brand + navigation */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 via-teal-600 to-indigo-700 flex items-center justify-center border border-emerald-400/30">
            <Zap className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight">
              TradeVisor <span className="text-emerald-400">AI</span>
            </h1>
            <p className="text-[11px] text-gray-400">NSE/BSE via Angel One · Crypto futures via Binance</p>
          </div>
        </div>

        <nav className="hidden lg:flex items-center gap-1 bg-gray-900/80 border border-gray-800 p-1 rounded-xl" aria-label="Main">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              aria-current={activeTab === t.id ? "page" : undefined}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                activeTab === t.id ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 hover:text-white hover:bg-gray-800/60"
              }`}
            >
              <t.icon className="w-4 h-4" />
              {t.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenAIChat}
            className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">Ask AI</span>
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

      {/* Mobile navigation */}
      <nav className="flex lg:hidden overflow-x-auto border-t border-gray-800/60 px-2 py-2 gap-1.5 bg-[#0e121a] no-scrollbar" aria-label="Main">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
              activeTab === t.id ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-300 bg-gray-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </header>
  );
};
