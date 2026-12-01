import React from "react";
import { Signal } from "../types";
import { formatPrice } from "../utils/formatters";
import {
  TrendingUp,
  TrendingDown,
  Target,
  Shield,
  Copy,
  Zap,
  CheckCircle2,
  Clock,
  Sparkles,
  ArrowRight,
} from "lucide-react";

interface SignalCardProps {
  signal: Signal;
  onAnalyzeTicker?: (ticker: string) => void;
  onCopySignal?: (signal: Signal) => void;
  onExecuteAngelOne?: (signal: Signal) => void;
}

export const SignalCard: React.FC<SignalCardProps> = ({
  signal,
  onAnalyzeTicker,
  onCopySignal,
  onExecuteAngelOne,
}) => {
  const isBuy = signal.type === "BUY";

  return (
    <div className="bg-[#0e131f] border border-gray-800 hover:border-gray-700 rounded-2xl p-4 shadow-xl transition-all hover:scale-[1.01] flex flex-col justify-between relative group">
      {/* Accent Glow border */}
      <div
        className={`absolute -inset-0.5 rounded-2xl blur opacity-15 group-hover:opacity-30 transition-all ${
          isBuy ? "bg-emerald-500" : "bg-rose-500"
        }`}
      ></div>

      <div className="relative z-10">
        {/* Card Header: Ticker, Type, Confidence */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm text-gray-950 shadow-md ${
                isBuy ? "bg-emerald-400" : "bg-rose-400"
              }`}
            >
              {isBuy ? <TrendingUp className="w-5 h-5 stroke-[2.5]" /> : <TrendingDown className="w-5 h-5 stroke-[2.5]" />}
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-base font-black text-white">{signal.ticker}</span>
                <span className="bg-gray-800 text-gray-300 text-[10px] font-bold px-2 py-0.5 rounded font-mono">
                  {signal.timeframe}
                </span>
              </div>
              <span className="text-[11px] text-gray-400 font-medium">{signal.assetClass} Market</span>
            </div>
          </div>

          {/* AI Win Probability Badge */}
          <div className="text-right">
            <div className="flex items-center gap-1 bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 px-2.5 py-1 rounded-lg text-xs font-bold font-mono">
              <Sparkles className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />
              {signal.confidence}% Confidence
            </div>
            <div className="text-[10px] text-gray-400 mt-1 font-mono">Win Rate: {signal.winRate}</div>
          </div>
        </div>

        {/* Signal Execution Parameters Grid */}
        <div className="grid grid-cols-3 gap-2 bg-[#090c14] border border-gray-800/80 p-2.5 rounded-xl my-3 font-mono text-xs">
          <div>
            <span className="text-gray-400 text-[10px] block uppercase font-sans">Entry Price</span>
            <strong className="text-white text-sm">{formatPrice(signal.entry, signal.ticker, signal.assetClass)}</strong>
          </div>
          <div>
            <span className="text-rose-400 text-[10px] block uppercase font-sans">Stop Loss</span>
            <strong className="text-rose-400 text-sm">{formatPrice(signal.stopLoss, signal.ticker, signal.assetClass)}</strong>
          </div>
          <div>
            <span className="text-emerald-400 text-[10px] block uppercase font-sans">Target 1 (TP)</span>
            <strong className="text-emerald-400 text-sm">{formatPrice(signal.target1, signal.ticker, signal.assetClass)}</strong>
          </div>
        </div>

        {/* Targets Summary Bar */}
        <div className="flex items-center justify-between text-[11px] font-mono bg-gray-900/60 border border-gray-800/60 p-2 rounded-lg mb-3 text-gray-300">
          <span>Target 2: <strong className="text-emerald-400">{formatPrice(signal.target2, signal.ticker, signal.assetClass)}</strong></span>
          <span>Target 3: <strong className="text-emerald-300">{formatPrice(signal.target3, signal.ticker, signal.assetClass)}</strong></span>
        </div>

        {/* AI Setup Reasoning */}
        <p className="text-xs text-gray-300 leading-relaxed mb-4 line-clamp-2 bg-gray-900/50 p-2 rounded-lg border border-gray-800/50">
          <strong className="text-emerald-400 font-semibold">AI Rationale: </strong>
          {signal.reasoning}
        </p>
      </div>

      {/* Card Action Footer */}
      <div className="relative z-10 flex items-center justify-between pt-2 border-t border-gray-800/80 gap-2">
        <span className="text-[11px] text-gray-400 font-mono flex items-center gap-1">
          <Clock className="w-3 h-3 text-gray-500" />
          {signal.timestamp}
        </span>

        <div className="flex items-center gap-2">
          {onCopySignal && (
            <button
              onClick={() => onCopySignal(signal)}
              className="p-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-xs transition-all cursor-pointer"
              title="Copy Signal Details"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}

          {onAnalyzeTicker && (
            <button
              onClick={() => onAnalyzeTicker(signal.ticker)}
              className="flex items-center gap-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer"
            >
              <span>Audit</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {onExecuteAngelOne && (
            <button
              onClick={() => onExecuteAngelOne(signal)}
              className={`flex items-center gap-1 font-black px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer shadow-md ${
                signal.assetClass === "Crypto"
                  ? "bg-amber-400 hover:bg-amber-300 text-gray-950 shadow-amber-400/20"
                  : "bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-gray-950 shadow-emerald-500/20"
              }`}
            >
              <Zap className="w-3.5 h-3.5 fill-current" />
              <span>
                {signal.assetClass === "Crypto" ? "Execute (Binance)" : "Execute (Angel One)"}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

