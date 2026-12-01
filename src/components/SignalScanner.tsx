import React, { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, RefreshCw } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import type { Signal, Timeframe } from "../types";
import { SignalCard } from "./SignalCard";

interface ScanResponse {
  timeframe: Timeframe;
  strategy: string;
  signals: Signal[];
  unavailable: { label: string; reason: string }[];
  generatedAt: string;
}

interface SignalScannerProps {
  onAnalyzeTicker?: (ticker: string) => void;
  onCopySignal?: (signal: Signal) => void;
  onExecuteAngelOne?: (signal: Signal) => void;
}

const SCAN_TIMEFRAMES: Timeframe[] = ["15m", "1h", "4h", "1D"];

export const SignalScanner: React.FC<SignalScannerProps> = ({ onAnalyzeTicker, onCopySignal, onExecuteAngelOne }) => {
  const [tf, setTf] = useState<Timeframe>("1h");
  const [data, setData] = useState<ScanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "BUY" | "SELL">("ALL");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<ScanResponse>(`/api/signals?tf=${tf}`));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [tf]);

  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 120_000);
    return () => clearInterval(timer);
  }, [load]);

  const shown = (data?.signals ?? []).filter((s) => filter === "ALL" || s.type === filter);
  const unavailable = data?.unavailable ?? [];
  const angelBlocked = unavailable.filter((u) => /Angel One/.test(u.reason));
  const otherFailures = unavailable.filter((u) => !/Angel One/.test(u.reason));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 pb-3">
        <div className="flex items-center gap-2">
          <Activity className="w-5 h-5 text-emerald-400" />
          <h2 className="text-lg font-black text-white">Signal scanner</h2>
          {loading && <RefreshCw className="w-4 h-4 text-gray-500 animate-spin" />}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-1 flex items-center font-mono">
            {SCAN_TIMEFRAMES.map((t) => (
              <button
                key={t}
                onClick={() => setTf(t)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer ${tf === t ? "bg-blue-600 text-white font-bold" : "text-gray-400"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-1 flex items-center">
            {(["ALL", "BUY", "SELL"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                  filter === f ? (f === "BUY" ? "bg-emerald-500 text-gray-950 font-bold" : f === "SELL" ? "bg-rose-500 text-white font-bold" : "bg-gray-800 text-white font-bold") : "text-gray-400"
                }`}
              >
                {f === "ALL" ? "All" : f}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="text-[11px] text-gray-400">
        {data?.strategy ?? "Rule-based strategy"} Signals from the last 5 closed candles on the watchlist. These are mechanical rules, not
        predictions; check the chart before trading.
        {data && ` Scanned ${new Date(data.generatedAt).toLocaleTimeString()}.`}
      </p>

      {error && (
        <div role="alert" className="flex items-start gap-2 text-xs text-rose-200 bg-rose-500/10 border border-rose-500/40 rounded-xl p-3">
          <AlertTriangle className="w-4 h-4 shrink-0" /> Scanner failed: {error}
        </div>
      )}
      {angelBlocked.length > 0 && (
        <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
          {angelBlocked.length} NSE symbols were skipped: connect Angel One in the Broker Hub to scan them.
        </p>
      )}
      {otherFailures.length > 0 && (
        <p className="text-xs text-gray-400">Not scanned: {otherFailures.map((u) => `${u.label} (${u.reason})`).join("; ")}</p>
      )}

      {data && shown.length === 0 ? (
        <div className="bg-[#0e121b] border border-gray-800 rounded-2xl p-8 text-center text-gray-400 font-mono text-xs">
          No {filter === "ALL" ? "" : `${filter} `}signals on the {tf} timeframe in the last 5 candles.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {shown.map((s) => (
            <SignalCard key={s.id} signal={s} onAnalyzeTicker={onAnalyzeTicker} onCopySignal={onCopySignal} onExecuteAngelOne={onExecuteAngelOne} />
          ))}
        </div>
      )}
    </div>
  );
};
