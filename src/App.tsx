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
import { LoginScreen } from "./components/LoginScreen";
import { api, UNAUTHORIZED_EVENT } from "./lib/api";
import { Signal, Timeframe } from "./types";
import { INITIAL_SIGNALS } from "./data/mockData";
import { Activity, Check, RefreshCw } from "lucide-react";

export default function App() {
  const [auth, setAuth] = useState<"checking" | "in" | "out">("checking");
  const [signalsAreDemo, setSignalsAreDemo] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<string>("terminal");
  const [selectedTicker, setSelectedTicker] = useState<string>("NIFTY 50");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [signals, setSignals] = useState<Signal[]>(INITIAL_SIGNALS);
  const [isAIChatOpen, setIsAIChatOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Angel One Pre-filled execution signal state
  const [selectedAngelSignal, setSelectedAngelSignal] = useState<Signal | null>(null);

  // Check the owner session on load, and drop back to the login screen whenever the API says 401.
  useEffect(() => {
    api<{ authenticated: boolean }>("/api/auth/me")
      .then((d) => setAuth(d.authenticated ? "in" : "out"))
      .catch(() => setAuth("out"));
    const onUnauthorized = () => setAuth("out");
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  // Fetch signals once signed in
  useEffect(() => {
    if (auth !== "in") return;
    api<{ signals: Signal[]; demo?: boolean }>("/api/signals")
      .then((data) => {
        setSignals(data.signals);
        setSignalsAreDemo(Boolean(data.demo));
      })
      .catch((err) => console.log("Signals fetch fallback to local:", err));
  }, [auth]);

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
      {/* App Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedTicker={selectedTicker}
        setSelectedTicker={setSelectedTicker}
        onOpenAIChat={() => setIsAIChatOpen(true)}
        onLogout={handleLogout}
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
                {signalsAreDemo ? (
                  <span className="text-xs font-mono text-amber-300 bg-amber-950/60 border border-amber-500/30 px-3 py-1 rounded-full">
                    DEMO SIGNALS — not generated from market data
                  </span>
                ) : (
                  <span className="text-xs font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-500/30 px-3 py-1 rounded-full">
                    LIVE SCANNER
                  </span>
                )}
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
            initialSymbol={selectedAngelSignal?.ticker}
            initialType={selectedAngelSignal?.type}
            initialEntry={selectedAngelSignal?.entry}
            initialStopLoss={selectedAngelSignal?.stopLoss}
            initialTarget={selectedAngelSignal?.target1}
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
            <span>— private trading console</span>
          </div>

          <div className="text-gray-400 text-center md:text-right text-[11px]">
            Charts, signals, backtests and calendar are demo data. Broker panels show real data only in Testnet/Live mode.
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
