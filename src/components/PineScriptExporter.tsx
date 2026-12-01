import React, { useState } from "react";
import { PINE_FILENAME, TRADEVISOR_PINESCRIPT_V5 } from "../data/pineScriptCode";
import { Code, Copy, Check, Download } from "lucide-react";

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
    a.download = PINE_FILENAME;
    URL.revokeObjectURL(url);
    a.click();
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="bg-[#0e131f] border border-gray-800 p-6 rounded-2xl shadow-2xl relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-white tracking-tight">
              TradeVisor Trend v1 for TradingView
            </h2>
            <p className="text-xs text-gray-300 mt-1 leading-relaxed max-w-2xl">
              A Pine Script v5 strategy with the same rules as the scanner and backtester, so TradingView's Strategy Tester can
              cross-check results. Its alerts send JSON in the format of TradeVisor's webhook, including a stop-loss. Results can differ
              slightly from the backtester: TradingView seeds the EMAs differently and only arms the stop from the bar after entry.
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
              Open a chart such as BINANCE:BTCUSDT.P or NSE:RELIANCE.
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
              Paste the code, click <strong>"Add to chart"</strong>, then set the webhook secret and quantity in the settings before creating
              an alert.
            </p>
          </div>
        </div>
      </div>

      {/* Code Viewer Container */}
      <div className="bg-[#07090e] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="bg-[#0f131e] px-4 py-2.5 border-b border-gray-800 flex items-center justify-between text-xs font-mono text-gray-400">
          <span className="flex items-center gap-2 font-bold text-gray-200">
            <Code className="w-4 h-4 text-emerald-400" />
            {PINE_FILENAME} (Pine Script v5)
          </span>
        </div>

        <pre className="p-5 overflow-x-auto text-xs font-mono text-emerald-300/90 leading-relaxed max-h-[480px] selection:bg-emerald-500 selection:text-black">
          {TRADEVISOR_PINESCRIPT_V5}
        </pre>
      </div>
    </div>
  );
};
