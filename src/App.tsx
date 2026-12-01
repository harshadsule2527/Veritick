import React, { useState, useEffect } from "react";
import { Header } from "./components/Header";
import { CandlestickChart } from "./components/CandlestickChart";
import { SignalList } from "./components/SignalList";
import { MultiAgentAnalyzer } from "./components/MultiAgentAnalyzer";
import { StrategyBacktester } from "./components/StrategyBacktester";
import { PineScriptExporter } from "./components/PineScriptExporter";
import { RiskCalculator } from "./components/RiskCalculator";
import { EconomicCalendar } from "./components/EconomicCalendar";
import { AngelOneConnector } from "./components/AngelOneConnector";
import { AIChatDrawer } from "./components/AIChatDrawer";
import { Signal, Timeframe } from "./types";
import { INITIAL_SIGNALS } from "./data/mockData";
import { Activity, ShieldCheck, Zap, Sparkles, Check } from "lucide-react";

export default function App() {
  const [activeTab, setActiveTab] = useState<string>("terminal");
  const [selectedTicker, setSelectedTicker] = useState<string>("NIFTY 50");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [signals, setSignals] = useState<Signal[]>(INITIAL_SIGNALS);
  const [isAIChatOpen, setIsAIChatOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Angel One Pre-filled execution signal state
  const [selectedAngelSignal, setSelectedAngelSignal] = useState<Signal | null>(null);

  // Fetch signals from Express backend on load
  useEffect(() => {
    fetch("/api/signals")
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.signals) {
          setSignals(data.signals);
        }
      })
      .catch((err) => console.log("Signals fetch fallback to local:", err));
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleCopySignal = (sig: Signal) => {
    const text = `TradeVisor AI Signal: ${sig.type} ${sig.ticker} at $${sig.entry} | SL: $${sig.stopLoss} | TP1: $${sig.target1} (Win Rate: ${sig.winRate})`;
    navigator.clipboard.writeText(text);
    showToast(`Copied ${sig.ticker} signal details to clipboard!`);
  };

  const handleAnalyzeTicker = (ticker: string) => {
    setSelectedTicker(ticker);
    setActiveTab("ai-analysis");
  };

  const handleApplySignalToChart = (ticker: string) => {
    setSelectedTicker(ticker);
    setActiveTab("terminal");
    showToast(`Loaded ${ticker} on Interactive Chart Terminal`);
  };

  const handleExecuteAngelOne = (sig: Signal) => {
    setSelectedAngelSignal(sig);
    setActiveTab("angelone");
    const brokerName = sig.assetClass === "Crypto" ? "Binance" : "Angel One";
    showToast(`Loaded ${sig.ticker} signal into ${brokerName} Execution Pad!`);
  };

  return (
    <div className="min-h-screen bg-[#07090e] text-gray-100 font-sans selection:bg-emerald-500 selection:text-black flex flex-col">
      {/* App Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedTicker={selectedTicker}
        setSelectedTicker={setSelectedTicker}
        onOpenAIChat={() => setIsAIChatOpen(true)}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* VIEW 1: TRADING TERMINAL */}
        {activeTab === "terminal" && (
          <div className="space-y-6">
            {/* Main Interactive Candlestick Chart */}
            <CandlestickChart
              ticker={selectedTicker}
              timeframe={timeframe}
              setTimeframe={setTimeframe}
              onAnalyzeTicker={handleAnalyzeTicker}
            />

            {/* Live Signals Stream Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-5 h-5 text-emerald-400" />
                  <h2 className="text-lg font-black text-white">Live AI BUY/SELL Signals Stream</h2>
                </div>
                <span className="text-xs font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-500/30 px-3 py-1 rounded-full flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                  REALTIME SCANNER
                </span>
              </div>

              <SignalList
                signals={signals}
                onAnalyzeTicker={handleAnalyzeTicker}
                onCopySignal={handleCopySignal}
                onExecuteAngelOne={handleExecuteAngelOne}
              />
            </div>
          </div>
        )}

        {/* VIEW: ANGEL ONE BROKER CONNECTOR HUB */}
        {activeTab === "angelone" && (
          <AngelOneConnector
            initialSymbol={selectedAngelSignal?.ticker || "NIFTY 24850 CALL"}
            initialType={selectedAngelSignal?.type || "BUY"}
            initialEntry={selectedAngelSignal?.entry || 142.50}
            initialStopLoss={selectedAngelSignal?.stopLoss || 110.00}
            initialTarget={selectedAngelSignal?.target1 || 190.00}
            onShowToast={showToast}
          />
        )}

        {/* VIEW 2: MULTI-AGENT AI AUDIT */}
        {activeTab === "ai-analysis" && (
          <MultiAgentAnalyzer
            initialTicker={selectedTicker}
            onApplySignalToChart={handleApplySignalToChart}
            onExecuteAngelOne={handleExecuteAngelOne}
          />
        )}

        {/* VIEW 3: STRATEGY BACKTESTER */}
        {activeTab === "backtester" && <StrategyBacktester />}

        {/* VIEW 4: PINESCRIPT EXPORTER */}
        {activeTab === "pinescript" && <PineScriptExporter />}

        {/* VIEW 5: RISK CALCULATOR */}
        {activeTab === "calculator" && <RiskCalculator />}

        {/* VIEW 6: MACRO NEWS */}
        {activeTab === "news" && <EconomicCalendar />}
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-800/80 bg-[#090c14] py-6 text-xs text-gray-400 font-mono mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-bold text-white">TradeVisor AI</span>
            <span>— Free Edition Replica</span>
          </div>

          <div className="text-gray-400 text-center md:text-right text-[11px]">
            Powered by Gemini 3.6 Flash & TradingView PineScript Engine.
          </div>
        </div>
      </footer>

      {/* Slide-over AI Chat Drawer */}
      <AIChatDrawer
        isOpen={isAIChatOpen}
        onClose={() => setIsAIChatOpen(false)}
        currentTicker={selectedTicker}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-500 text-gray-950 font-bold px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2 font-mono text-xs animate-bounce">
          <Check className="w-4 h-4 stroke-[3]" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
