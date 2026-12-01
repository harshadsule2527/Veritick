import React, { useState } from "react";
import { Signal } from "../types";
import { SignalCard } from "./SignalCard";
import { Filter, Search, Zap, Check, ShieldAlert } from "lucide-react";

interface SignalListProps {
  signals: Signal[];
  onAnalyzeTicker?: (ticker: string) => void;
  onCopySignal?: (signal: Signal) => void;
  onExecuteAngelOne?: (signal: Signal) => void;
}

export const SignalList: React.FC<SignalListProps> = ({
  signals,
  onAnalyzeTicker,
  onCopySignal,
  onExecuteAngelOne,
}) => {
  const [selectedAsset, setSelectedAsset] = useState<string>("ALL");
  const [selectedType, setSelectedType] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const filteredSignals = signals.filter((sig) => {
    let matchesAsset = true;
    if (selectedAsset !== "ALL") {
      if (selectedAsset === "NSE") {
        matchesAsset = sig.assetClass === "NSE Equity" || sig.assetClass === "NSE F&O";
      } else if (selectedAsset === "INDIAN_CRYPTO") {
        matchesAsset = sig.assetClass === "Indian Crypto" || sig.ticker.includes("INR");
      } else if (selectedAsset === "GLOBAL") {
        matchesAsset = sig.assetClass === "Global Crypto" || sig.assetClass === "Global Stocks" || sig.assetClass === "Commodities" || sig.assetClass === "Forex";
      } else {
        matchesAsset = sig.assetClass.toLowerCase().includes(selectedAsset.toLowerCase());
      }
    }

    const matchesType = selectedType === "ALL" || sig.type === selectedType;
    const matchesSearch =
      sig.ticker.toLowerCase().includes(searchQuery.toLowerCase()) ||
      sig.reasoning.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesAsset && matchesType && matchesSearch;
  });

  return (
    <div className="space-y-4">
      {/* Search and Filters Bar */}
      <div className="bg-[#0e121b] border border-gray-800 p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-3">
        {/* Market Category Selector */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[
            { id: "ALL", label: "All Signals" },
            { id: "NSE", label: "🇮🇳 NSE Stocks & F&O" },
            { id: "INDIAN_CRYPTO", label: "🪙 Indian Crypto (INR)" },
            { id: "GLOBAL", label: "🌐 Global Markets" },
          ].map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedAsset(cat.id)}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                selectedAsset === cat.id
                  ? "bg-emerald-500 text-gray-950 shadow-md shadow-emerald-500/20"
                  : "bg-gray-900 border border-gray-800 text-gray-300 hover:text-white"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Action Type & Search Input */}
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
            <input
              type="text"
              placeholder="Search ticker e.g. NIFTY, RELIANCE, BTC/INR..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-gray-900 border border-gray-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl p-1 flex items-center text-xs">
            <button
              onClick={() => setSelectedType("ALL")}
              className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                selectedType === "ALL" ? "bg-gray-800 text-white font-bold" : "text-gray-400"
              }`}
            >
              All
            </button>
            <button
              onClick={() => setSelectedType("BUY")}
              className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                selectedType === "BUY" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-400"
              }`}
            >
              BUY
            </button>
            <button
              onClick={() => setSelectedType("SELL")}
              className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                selectedType === "SELL" ? "bg-rose-500 text-white font-bold" : "text-gray-400"
              }`}
            >
              SELL
            </button>
          </div>
        </div>
      </div>

      {/* Signal Cards Grid */}
      {filteredSignals.length === 0 ? (
        <div className="bg-[#0e121b] border border-gray-800 rounded-2xl p-8 text-center text-gray-400 font-mono text-xs">
          No live signals found matching criteria. Try adjusting filters or search query.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSignals.map((signal) => (
            <SignalCard
              key={signal.id}
              signal={signal}
              onAnalyzeTicker={onAnalyzeTicker}
              onCopySignal={onCopySignal}
              onExecuteAngelOne={onExecuteAngelOne}
            />
          ))}
        </div>
      )}
    </div>
  );
};

