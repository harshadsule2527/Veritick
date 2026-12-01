import React, { useState } from "react";
import { TRADEVISOR_PINESCRIPT_V5 } from "../data/pineScriptCode";
import { Code, Copy, Check, Download, ExternalLink, Sparkles, BookOpen } from "lucide-react";

export const PineScriptExporter: React.FC = () => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(TRADEVISOR_PINESCRIPT_V5);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([TRADEVISOR_PINESCRIPT_V5], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "TradeVisor_AI_v4.2.pine";
    a.click();
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="bg-[#0e131f] border border-gray-800 p-6 rounded-2xl shadow-2xl relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-300 fill-amber-300" />
                100% FREE TRADINGVIEW INDICATOR ACCESS
              </span>
            </div>
            <h2 className="text-2xl font-black text-white tracking-tight">
              TradeVisor AI PineScript v5 Indicator Exporter
            </h2>
            <p className="text-xs text-gray-300 mt-1 leading-relaxed max-w-2xl">
              Copy or download this PineScript v5 indicator code directly into your TradingView workspace (works on free TradingView accounts). Plugs BUY/SELL markers, TP/SL targets, and AI Trend Ribbons onto any chart!
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-black px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 stroke-[3]" /> : <Copy className="w-4 h-4" />}
              {copied ? "Copied to Clipboard!" : "Copy PineScript Code"}
            </button>

            <button
              onClick={handleDownload}
              className="bg-gray-800 hover:bg-gray-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer border border-gray-700"
            >
              <Download className="w-4 h-4" />
              Download .pine File
            </button>
          </div>
        </div>
      </div>

      {/* Step-by-Step TradingView Setup Guide */}
      <div className="bg-[#0b0e14] border border-gray-800 p-5 rounded-2xl grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 font-bold flex items-center justify-center shrink-0">
            1
          </span>
          <div>
            <h4 className="font-bold text-white">Open TradingView</h4>
            <p className="text-gray-400 mt-0.5 text-[11px]">
              Navigate to any TradingView chart (e.g. NIFTY50, RELIANCE, or BTCINR) on web or app.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 font-bold flex items-center justify-center shrink-0">
            2
          </span>
          <div>
            <h4 className="font-bold text-white">Open Pine Editor Tab</h4>
            <p className="text-gray-400 mt-0.5 text-[11px]">
              Click on <strong>"Pine Editor"</strong> at the bottom of your TradingView screen.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 font-bold flex items-center justify-center shrink-0">
            3
          </span>
          <div>
            <h4 className="font-bold text-white">Paste Code & "Add to Chart"</h4>
            <p className="text-gray-400 mt-0.5 text-[11px]">
              Paste the code below, replace default text, and click <strong>"Add to Chart"</strong>.
            </p>
          </div>
        </div>
      </div>

      {/* Code Viewer Container */}
      <div className="bg-[#07090e] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="bg-[#0f131e] px-4 py-2.5 border-b border-gray-800 flex items-center justify-between text-xs font-mono text-gray-400">
          <span className="flex items-center gap-2 font-bold text-gray-200">
            <Code className="w-4 h-4 text-emerald-400" />
            TradeVisor_AI_v4.2.pine (PineScript v5)
          </span>
          <span className="text-[11px] text-emerald-400 font-semibold bg-emerald-950/60 border border-emerald-500/40 px-2 py-0.5 rounded">
            Verified TradingView Ready
          </span>
        </div>

        <pre className="p-5 overflow-x-auto text-xs font-mono text-emerald-300/90 leading-relaxed max-h-[480px] selection:bg-emerald-500 selection:text-black">
          {TRADEVISOR_PINESCRIPT_V5}
        </pre>
      </div>
    </div>
  );
};
