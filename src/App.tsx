import React, { useEffect, useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { Header } from "./components/Header";
import { CandlestickChart } from "./components/CandlestickChart";
import { SignalScanner } from "./components/SignalScanner";
import { MultiAgentAnalyzer } from "./components/MultiAgentAnalyzer";
import { StrategyBacktester } from "./components/StrategyBacktester";
import { PineScriptExporter } from "./components/PineScriptExporter";
import { RiskCalculator } from "./components/RiskCalculator";
import { AngelOneConnector } from "./components/AngelOneConnector";
import { AIChatDrawer } from "./components/AIChatDrawer";
import { LoginScreen } from "./components/LoginScreen";
import { api, UNAUTHORIZED_EVENT } from "./lib/api";
import { watchItem } from "./data/watchlist";
import type { Signal, Timeframe } from "./types";

/** What gets pre-filled into a broker order pad from a signal or an AI analysis. */
export interface OrderPrefill {
  symbol: string; // broker symbol: BTCUSDT or RELIANCE-EQ
  type: "BUY" | "SELL";
  entry?: number;
  stopLoss?: number;
  target?: number;
}

export default function App() {
  const [auth, setAuth] = useState<"checking" | "in" | "out">("checking");
  const [activeTab, setActiveTab] = useState<string>("terminal");
  const [selectedTicker, setSelectedTicker] = useState<string>("BTCUSDT");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [isAIChatOpen, setIsAIChatOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<OrderPrefill | null>(null);

  // Check the owner session on load, and drop back to the login screen whenever the API says 401.
  useEffect(() => {
    api<{ authenticated: boolean }>("/api/auth/me")
      .then((d) => setAuth(d.authenticated ? "in" : "out"))
      .catch(() => setAuth("out"));
    const onUnauthorized = () => setAuth("out");
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const handleLogout = async () => {
    try {
      await api("/api/auth/logout", { body: {} });
    } finally {
      setAuth("out");
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleCopySignal = (sig: Signal) => {
    const text = `${sig.ticker} ${sig.timeframe} ${sig.type} @ ${sig.entry} | stop ${sig.stopLoss} | targets ${sig.target1} / ${sig.target2} / ${sig.target3} (TradeVisor Trend v1)`;
    navigator.clipboard.writeText(text);
    showToast(`Copied ${sig.ticker} signal`);
  };

  const handleAnalyzeTicker = (ticker: string) => {
    setSelectedTicker(ticker);
    setActiveTab("ai-analysis");
  };

  const handleApplySignalToChart = (ticker: string) => {
    setSelectedTicker(ticker);
    setActiveTab("terminal");
  };

  const openOrderPad = (p: OrderPrefill) => {
    setPrefill(p);
    setActiveTab("angelone");
    showToast(`Loaded ${p.symbol} into the order pad — review before sending`);
  };

  const handleExecuteSignal = (sig: Signal) => {
    const w = watchItem(sig.watchId);
    openOrderPad({ symbol: w?.symbol ?? sig.ticker, type: sig.type, entry: sig.entry, stopLoss: sig.stopLoss, target: sig.target2 });
  };

  if (auth === "checking") {
    return (
      <div className="min-h-screen bg-[#07090e] flex items-center justify-center text-gray-400">
        <RefreshCw className="w-5 h-5 animate-spin" />
      </div>
    );
  }
  if (auth === "out") return <LoginScreen onSuccess={() => setAuth("in")} />;

  return (
    <div className="min-h-screen bg-[#07090e] text-gray-100 font-sans selection:bg-emerald-500 selection:text-black flex flex-col">
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedTicker={selectedTicker}
        setSelectedTicker={setSelectedTicker}
        onOpenAIChat={() => setIsAIChatOpen(true)}
        onLogout={handleLogout}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {activeTab === "terminal" && (
          <div className="space-y-6">
            <CandlestickChart ticker={selectedTicker} timeframe={timeframe} setTimeframe={setTimeframe} onAnalyzeTicker={handleAnalyzeTicker} />
            <SignalScanner onAnalyzeTicker={handleAnalyzeTicker} onCopySignal={handleCopySignal} onExecuteAngelOne={handleExecuteSignal} />
          </div>
        )}

        {activeTab === "angelone" && (
          <AngelOneConnector
            initialSymbol={prefill?.symbol}
            initialType={prefill?.type}
            initialEntry={prefill?.entry}
            initialStopLoss={prefill?.stopLoss}
            initialTarget={prefill?.target}
            onShowToast={showToast}
          />
        )}

        {activeTab === "ai-analysis" && (
          <MultiAgentAnalyzer initialTicker={selectedTicker} onApplySignalToChart={handleApplySignalToChart} onOpenOrderPad={openOrderPad} />
        )}

        {activeTab === "backtester" && <StrategyBacktester initialSymbol={selectedTicker} />}
        {activeTab === "pinescript" && <PineScriptExporter />}
        {activeTab === "calculator" && <RiskCalculator />}
      </main>

      <footer className="border-t border-gray-800/80 bg-[#090c14] py-6 text-xs text-gray-400 font-mono mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-bold text-white">TradeVisor AI</span>
            <span>— private trading console</span>
          </div>
          <div className="text-center md:text-right text-[11px]">
            Market data: Binance (public) and Angel One (needs a session). Signals are rule-based; AI output is analysis, not a guarantee.
          </div>
        </div>
      </footer>

      <AIChatDrawer isOpen={isAIChatOpen} onClose={() => setIsAIChatOpen(false)} currentTicker={selectedTicker} />

      {toastMessage && (
        <div role="status" className="fixed bottom-6 right-6 z-50 bg-emerald-500 text-gray-950 font-bold px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2 font-mono text-xs">
          <Check className="w-4 h-4" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
