import React from "react";
import { ArrowRight, Clock, Copy, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { Signal } from "../types";

interface SignalCardProps {
  signal: Signal;
  onAnalyzeTicker?: (ticker: string) => void;
  onCopySignal?: (signal: Signal) => void;
  onExecuteAngelOne?: (signal: Signal) => void;
}

const STATUS_TONE: Record<Signal["status"], string> = {
  ACTIVE: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  "TARGET 1 HIT": "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  "TARGET 2 HIT": "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  "TARGET 3 HIT": "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  "STOP LOSS": "bg-rose-500/15 text-rose-300 border-rose-500/30",
};

export const SignalCard: React.FC<SignalCardProps> = ({ signal, onAnalyzeTicker, onCopySignal, onExecuteAngelOne }) => {
  const isBuy = signal.type === "BUY";
  const cur = signal.source === "angel" ? "₹" : "";
  const d = signal.entry >= 100 ? 2 : signal.entry >= 1 ? 3 : 5;
  const p = (v: number) => `${cur}${v.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
  const s = signal.stats;

  return (
    <div className="bg-[#0e131f] border border-gray-800 hover:border-gray-700 rounded-2xl p-4 shadow-xl flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-gray-950 ${isBuy ? "bg-emerald-400" : "bg-rose-400"}`}>
              {isBuy ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-base font-black text-white">{signal.ticker}</span>
                <span className="bg-gray-800 text-gray-300 text-[10px] font-bold px-2 py-0.5 rounded font-mono">{signal.timeframe}</span>
              </div>
              <span className="text-[11px] text-gray-400">
                {signal.type} · {signal.assetClass}
              </span>
            </div>
          </div>
          <span className={`text-[10px] font-bold px-2 py-1 rounded-lg border ${STATUS_TONE[signal.status]}`}>{signal.status}</span>
        </div>

        <div className="grid grid-cols-3 gap-2 bg-[#090c14] border border-gray-800/80 p-2.5 rounded-xl mb-2 font-mono text-xs">
          <div>
            <span className="text-gray-400 text-[10px] block uppercase">Signal close</span>
            <strong className="text-white">{p(signal.entry)}</strong>
          </div>
          <div>
            <span className="text-rose-400 text-[10px] block uppercase">Stop</span>
            <strong className="text-rose-400">{p(signal.stopLoss)}</strong>
          </div>
          <div>
            <span className="text-emerald-400 text-[10px] block uppercase">Target 1R</span>
            <strong className="text-emerald-400">{p(signal.target1)}</strong>
          </div>
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono text-gray-300 px-1 mb-3">
          <span>
            2R <strong className="text-emerald-400">{p(signal.target2)}</strong>
          </span>
          <span>
            3R <strong className="text-emerald-300">{p(signal.target3)}</strong>
          </span>
        </div>

        <p className="text-xs text-gray-300 leading-relaxed mb-2 bg-gray-900/50 p-2 rounded-lg border border-gray-800/50">{signal.reasoning}</p>
        <p className="text-[11px] text-gray-400 font-mono mb-3" title="The same rules backtested on the candles the scanner loaded">
          Backtest on last {s.bars} bars: {s.trades} trades · {s.winRate.toFixed(0)}% wins · PF {s.profitFactor === null ? "—" : s.profitFactor.toFixed(2)} ·{" "}
          <span className={s.netProfitPercent >= 0 ? "text-emerald-400" : "text-rose-400"}>
            {s.netProfitPercent >= 0 ? "+" : ""}
            {s.netProfitPercent.toFixed(1)}%
          </span>
        </p>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-gray-800/80 gap-2">
        <span className="text-[11px] text-gray-400 font-mono flex items-center gap-1">
          <Clock className="w-3 h-3" />
          {new Date(signal.timestamp).toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
          {signal.barsAgo > 0 && ` · ${signal.barsAgo} bar${signal.barsAgo > 1 ? "s" : ""} ago`}
        </span>
        <div className="flex items-center gap-2">
          {onCopySignal && (
            <button onClick={() => onCopySignal(signal)} className="p-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg cursor-pointer" title="Copy" aria-label="Copy signal">
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}
          {onAnalyzeTicker && (
            <button
              onClick={() => onAnalyzeTicker(signal.watchId)}
              className="flex items-center gap-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            >
              AI <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {onExecuteAngelOne && signal.tradable && (
            <button
              onClick={() => onExecuteAngelOne(signal)}
              className={`flex items-center gap-1 font-black px-3 py-1.5 rounded-lg text-xs cursor-pointer text-gray-950 ${
                signal.source === "binance" ? "bg-amber-400 hover:bg-amber-300" : "bg-emerald-500 hover:bg-emerald-400"
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              {signal.source === "binance" ? "Order on Binance" : "Order on Angel One"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
