import React, { useCallback, useEffect, useState } from "react";
import { CandlestickChart } from "./components/CandlestickChart";
import { SignalScanner } from "./components/SignalScanner";
import { MultiAgentAnalyzer } from "./components/MultiAgentAnalyzer";
import { StrategyBacktester } from "./components/StrategyBacktester";
import { PineScriptExporter } from "./components/PineScriptExporter";
import { RiskCalculator } from "./components/RiskCalculator";
import { AngelOneConnector } from "./components/AngelOneConnector";
import { AIChatDrawer } from "./components/AIChatDrawer";
import { LoginScreen } from "./components/LoginScreen";
import { AppShell, ALL_PAGES, type PageId } from "./components/layout/AppShell";
import { BrandMark } from "./components/layout/Brand";
import { ConfirmProvider, Spinner, ToastProvider, useToast } from "./components/ui";
import { api, UNAUTHORIZED_EVENT } from "./lib/api";
import { TradingStateProvider } from "./lib/tradingState";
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

const TITLES: Record<PageId, string> = {
  terminal: "Terminal",
  angelone: "Trade",
  "ai-analysis": "AI analysis",
  backtester: "Backtest",
  pinescript: "Pine script",
  calculator: "Position size",
};

/** The page lives in the URL hash so reloads and the back button keep your place. */
function pageFromHash(): PageId {
  const slug = window.location.hash.replace(/^#\/?/, "");
  return ALL_PAGES.find((p) => p.slug === slug)?.id ?? "terminal";
}

export default function App() {
  const [auth, setAuth] = useState<"checking" | "in" | "out">("checking");

  // Check the owner session on load, and drop back to the login screen whenever the API says 401.
  useEffect(() => {
    api<{ authenticated: boolean }>("/api/auth/me")
      .then((d) => setAuth(d.authenticated ? "in" : "out"))
      .catch(() => setAuth("out"));
    const onUnauthorized = () => setAuth("out");
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  if (auth === "checking") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-ink-3">
        <BrandMark className="size-8" />
        <Spinner label="Checking your session" />
      </div>
    );
  }
  if (auth === "out") return <LoginScreen onSuccess={() => setAuth("in")} />;

  return (
    <ToastProvider>
      <ConfirmProvider>
        <TradingStateProvider>
          <Console onSignedOut={() => setAuth("out")} />
        </TradingStateProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}

function Console({ onSignedOut }: { onSignedOut: () => void }) {
  const toast = useToast();
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [selectedTicker, setSelectedTicker] = useState<string>("BTCUSDT");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [isAIChatOpen, setIsAIChatOpen] = useState<boolean>(false);
  const [prefill, setPrefill] = useState<OrderPrefill | null>(null);

  useEffect(() => {
    const onHash = () => {
      setPage(pageFromHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.title = `${TITLES[page]} · TradeVisor`;
  }, [page]);

  const navigate = useCallback((p: PageId) => {
    const slug = ALL_PAGES.find((x) => x.id === p)?.slug ?? "terminal";
    if (window.location.hash !== `#/${slug}`) window.location.hash = `/${slug}`;
    setPage(p);
    window.scrollTo({ top: 0 });
  }, []);

  const handleLogout = async () => {
    try {
      await api("/api/auth/logout", { body: {} });
    } finally {
      onSignedOut();
    }
  };

  const handleCopySignal = (sig: Signal) => {
    const text = `${sig.ticker} ${sig.timeframe} ${sig.type} @ ${sig.entry} | stop ${sig.stopLoss} | targets ${sig.target1} / ${sig.target2} / ${sig.target3} (TradeVisor Trend v1)`;
    navigator.clipboard.writeText(text);
    toast(`Copied ${sig.ticker} signal`);
  };

  const handleAnalyzeTicker = (ticker: string) => {
    setSelectedTicker(ticker);
    navigate("ai-analysis");
  };

  const handleApplySignalToChart = (ticker: string) => {
    setSelectedTicker(ticker);
    navigate("terminal");
  };

  const openOrderPad = (p: OrderPrefill) => {
    setPrefill(p);
    navigate("angelone");
    toast(`Loaded ${p.symbol} into the order ticket. Review it before sending.`);
  };

  const handleExecuteSignal = (sig: Signal) => {
    const w = watchItem(sig.watchId);
    openOrderPad({ symbol: w?.symbol ?? sig.ticker, type: sig.type, entry: sig.entry, stopLoss: sig.stopLoss, target: sig.target2 });
  };

  return (
    <AppShell
      page={page}
      onNavigate={navigate}
      selectedTicker={selectedTicker}
      onSelectTicker={setSelectedTicker}
      onOpenAIChat={() => setIsAIChatOpen(true)}
      onLogout={handleLogout}
    >
      {page === "terminal" && (
        <div className="space-y-6">
          <CandlestickChart ticker={selectedTicker} timeframe={timeframe} setTimeframe={setTimeframe} onAnalyzeTicker={handleAnalyzeTicker} />
          <SignalScanner
            selectedTicker={selectedTicker}
            onSelectTicker={setSelectedTicker}
            onAnalyzeTicker={handleAnalyzeTicker}
            onCopySignal={handleCopySignal}
            onExecuteAngelOne={handleExecuteSignal}
          />
        </div>
      )}

      {page === "angelone" && (
        <AngelOneConnector
          initialSymbol={prefill?.symbol}
          initialType={prefill?.type}
          initialEntry={prefill?.entry}
          initialStopLoss={prefill?.stopLoss}
          initialTarget={prefill?.target}
          onShowToast={(m) => toast(m)}
        />
      )}

      {page === "ai-analysis" && (
        <MultiAgentAnalyzer initialTicker={selectedTicker} onApplySignalToChart={handleApplySignalToChart} onOpenOrderPad={openOrderPad} />
      )}

      {page === "backtester" && <StrategyBacktester initialSymbol={selectedTicker} />}
      {page === "pinescript" && <PineScriptExporter />}
      {page === "calculator" && <RiskCalculator />}

      <AIChatDrawer isOpen={isAIChatOpen} onClose={() => setIsAIChatOpen(false)} currentTicker={selectedTicker} />
    </AppShell>
  );
}
