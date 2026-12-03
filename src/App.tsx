import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { SignalScanner } from "./components/SignalScanner";
import { AIChatDrawer } from "./components/AIChatDrawer";
import { LoginScreen } from "./components/LoginScreen";
import { AppShell, ALL_PAGES } from "./components/layout/AppShell";
import { BRAND, BrandMark } from "./components/layout/Brand";
import { SearchDialog } from "./components/intel/SearchDialog";
import { ConfirmProvider, Spinner, ToastProvider, useToast } from "./components/ui";
import { api, UNAUTHORIZED_EVENT } from "./lib/api";
import { TradingStateProvider } from "./lib/tradingState";
import { navigate, useRoute, type PageId } from "./lib/nav";
import { WATCHLIST, watchItem } from "./data/watchlist";
import { Overview } from "./pages/Overview";
import { Markets } from "./pages/Markets";
import { Analysis, timeframesForId } from "./pages/Analysis";
import { Scanner } from "./pages/Scanner";
// Heavier, less-visited pages load on demand (the backtester's charting library, the broker console).
const StrategyBacktester = lazy(() => import("./components/StrategyBacktester").then((m) => ({ default: m.StrategyBacktester })));
const PineScriptExporter = lazy(() => import("./components/PineScriptExporter").then((m) => ({ default: m.PineScriptExporter })));
const RiskCalculator = lazy(() => import("./components/RiskCalculator").then((m) => ({ default: m.RiskCalculator })));
const AngelOneConnector = lazy(() => import("./components/AngelOneConnector").then((m) => ({ default: m.AngelOneConnector })));
const Lab = lazy(() => import("./pages/Lab").then((m) => ({ default: m.Lab })));
const Performance = lazy(() => import("./pages/Performance").then((m) => ({ default: m.Performance })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));

const PageFallback = () => (
  <div className="flex items-center gap-2 py-16 text-sm text-ink-3">
    <Spinner /> Loading…
  </div>
);
import type { Signal, Timeframe } from "./types";

/** What gets pre-filled into a broker order pad from a signal or an analysis. */
export interface OrderPrefill {
  symbol: string; // broker symbol: BTCUSDT or RELIANCE-EQ
  type: "BUY" | "SELL";
  entry?: number;
  stopLoss?: number;
  target?: number;
}

/** Built-in watchlist ids (used by the live strategy's scanner and backtester) to registry ids. */
export const watchToRegistry = (watchId: string) => {
  const w = watchItem(watchId);
  if (!w) return watchId;
  if (w.source === "binance") return `BINANCE:${w.symbol}`;
  if (w.assetClass === "NSE Index") return `INDEX:${w.symbol}`;
  return `NSE:${w.symbol.replace(/-EQ$/, "")}`;
};
const registryToWatch = (id: string) => WATCHLIST.find((w) => watchToRegistry(w.id) === id)?.id;

const REGISTRY_ID = /^(BINANCE|NSE|BSE|INDEX):[A-Z0-9 &._-]{1,40}$/;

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

const stored = (k: string, fallback: string) => {
  try {
    return localStorage.getItem(k) ?? fallback;
  } catch {
    return fallback;
  }
};

function Console({ onSignedOut }: { onSignedOut: () => void }) {
  const toast = useToast();
  const route = useRoute();
  const page: PageId = route.page;
  const [instrument, setInstrumentState] = useState<string>(() => {
    const i = route.params.get("i")?.toUpperCase();
    return i && REGISTRY_ID.test(i) ? i : stored("vt:instrument", "BINANCE:BTCUSDT");
  });
  const [timeframe, setTimeframeState] = useState<Timeframe>(() => (route.params.get("tf") as Timeframe | null) ?? (stored("vt:timeframe", "1h") as Timeframe));
  const [isAIChatOpen, setIsAIChatOpen] = useState(false);
  const [prefill, setPrefill] = useState<OrderPrefill | null>(null);
  const [search, setSearch] = useState<{ open: boolean; onPick: (id: string) => void }>({ open: false, onPick: () => undefined });
  const prevPage = useRef(page);

  // The analysis URL (#/analysis?i=NSE:RELIANCE&tf=1D) is the source of truth when present.
  useEffect(() => {
    const i = route.params.get("i")?.toUpperCase();
    const tf = route.params.get("tf") as Timeframe | null;
    if (i && REGISTRY_ID.test(i) && i !== instrument) setInstrumentState(i);
    if (tf && ["1m", "5m", "15m", "1h", "4h", "1D"].includes(tf) && tf !== timeframe) setTimeframeState(tf);
  }, [route]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try {
      localStorage.setItem("vt:instrument", instrument);
      localStorage.setItem("vt:timeframe", timeframe);
    } catch {
      /* private mode */
    }
  }, [instrument, timeframe]);

  useEffect(() => {
    if (prevPage.current !== page) window.scrollTo({ top: 0 });
    prevPage.current = page;
    const title = ALL_PAGES.find((p) => p.id === page)?.label ?? "Overview";
    document.title = `${page === "analysis" ? instrument.replace(/^\w+:/, "") : title} · ${BRAND.name}`;
  }, [page, instrument]);

  const go = useCallback((p: PageId) => navigate(p, p === "analysis" ? { i: instrument, tf: timeframe } : undefined), [instrument, timeframe]);

  const selectInstrument = useCallback(
    (id: string) => {
      setInstrumentState(id);
      navigate("analysis", { i: id, tf: timeframesForId(id).includes(timeframe) ? timeframe : "1h" });
    },
    [timeframe]
  );

  const setTimeframe = (tf: Timeframe) => {
    setTimeframeState(tf);
    if (page === "analysis") navigate("analysis", { i: instrument, tf }, { replace: true });
  };

  const openSearch = useCallback((onPick?: (id: string) => void) => setSearch({ open: true, onPick: onPick ?? selectInstrument }), [selectInstrument]);

  const handleLogout = async () => {
    try {
      await api("/api/auth/logout", { body: {} });
    } finally {
      onSignedOut();
    }
  };

  const openOrderPad = (p: OrderPrefill) => {
    setPrefill(p);
    navigate("trade");
    toast(`Loaded ${p.symbol} into the order ticket. Review it before sending.`);
  };

  const handleCopySignal = (sig: Signal) => {
    const text = `${sig.ticker} ${sig.timeframe} ${sig.type} @ ${sig.entry} | stop ${sig.stopLoss} | targets ${sig.target1} / ${sig.target2} / ${sig.target3} (${BRAND.name} Trend v1)`;
    navigator.clipboard.writeText(text);
    toast(`Copied ${sig.ticker} signal`);
  };

  const handleExecuteSignal = (sig: Signal) => {
    const w = watchItem(sig.watchId);
    openOrderPad({ symbol: w?.symbol ?? sig.ticker, type: sig.type, entry: sig.entry, stopLoss: sig.stopLoss, target: sig.target2 });
  };

  const selectedWatchId = registryToWatch(instrument) ?? "BTCUSDT";

  return (
    <AppShell
      page={page}
      onNavigate={go}
      selectedId={instrument}
      onSelectInstrument={selectInstrument}
      onOpenSearch={() => openSearch()}
      onOpenAIChat={() => setIsAIChatOpen(true)}
      onLogout={handleLogout}
    >
      <Suspense fallback={<PageFallback />}>
      {page === "overview" && <Overview />}
      {page === "markets" && <Markets params={route.params} />}
      {page === "analysis" && <Analysis instrumentId={instrument} timeframe={timeframe} onTimeframe={setTimeframe} onOpenSearch={() => openSearch()} onOpenOrderPad={openOrderPad} />}
      {page === "scanner" && (
        <Scanner
          params={route.params}
          strategySignals={
            <SignalScanner
              selectedTicker={selectedWatchId}
              onSelectTicker={(w) => selectInstrument(watchToRegistry(w))}
              onAnalyzeTicker={(w) => selectInstrument(watchToRegistry(w))}
              onCopySignal={handleCopySignal}
              onExecuteAngelOne={handleExecuteSignal}
            />
          }
        />
      )}
      {page === "lab" && <Lab params={route.params} instrumentId={instrument} onOpenSearch={openSearch} liveBacktest={<StrategyBacktester initialSymbol={selectedWatchId} />} />}
      {page === "performance" && <Performance />}
      {page === "trade" && (
        <AngelOneConnector
          initialSymbol={prefill?.symbol}
          initialType={prefill?.type}
          initialEntry={prefill?.entry}
          initialStopLoss={prefill?.stopLoss}
          initialTarget={prefill?.target}
          onShowToast={(m) => toast(m)}
        />
      )}
      {page === "pine" && <PineScriptExporter />}
      {page === "position-size" && <RiskCalculator />}
      {page === "settings" && <Settings onOpenSearch={openSearch} />}
      </Suspense>

      <SearchDialog open={search.open} onClose={() => setSearch((s) => ({ ...s, open: false }))} onPick={search.onPick} />
      <AIChatDrawer isOpen={isAIChatOpen} onClose={() => setIsAIChatOpen(false)} currentTicker={instrument} context={{ timeframe, page }} />
    </AppShell>
  );
}
