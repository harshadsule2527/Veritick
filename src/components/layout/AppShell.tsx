import React, { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  Calculator,
  ChartCandlestick,
  FileCode,
  FlaskConical,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  ScanSearch,
  Sun,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import { useTradingState } from "../../lib/tradingState";
import { WATCHLIST, type WatchItem } from "../../data/watchlist";
import { fixed, MINUS, priceDigits, clock } from "../../lib/format";
import { Button, ErrorBoundary, IconButton, Segmented, StatusDot } from "../ui";
import { Wordmark } from "./Brand";

export type PageId = "terminal" | "angelone" | "ai-analysis" | "backtester" | "pinescript" | "calculator";

export const NAV: { group: string; items: { id: PageId; slug: string; label: string; icon: React.ElementType }[] }[] = [
  {
    group: "Trading",
    items: [
      { id: "terminal", slug: "terminal", label: "Terminal", icon: ChartCandlestick },
      { id: "angelone", slug: "trade", label: "Trade", icon: ArrowRightLeft },
      { id: "ai-analysis", slug: "analysis", label: "AI analysis", icon: ScanSearch },
    ],
  },
  {
    group: "Tools",
    items: [
      { id: "backtester", slug: "backtest", label: "Backtest", icon: FlaskConical },
      { id: "pinescript", slug: "pine", label: "Pine script", icon: FileCode },
      { id: "calculator", slug: "position-size", label: "Position size", icon: Calculator },
    ],
  },
];
export const ALL_PAGES = NAV.flatMap((g) => g.items);

interface Quote {
  last: number;
  change: number;
  changePercent: number;
}
interface WatchlistResponse {
  items: WatchItem[];
  quotes: Record<string, Quote>;
  unavailable: Record<string, string>;
  nse: { open: boolean; note: string };
  asOf: string;
}

const MODE_LABEL = { SIMULATION: "Paper trading", TESTNET: "Binance testnet", LIVE: "Live, real money" } as const;

function useWatchlist() {
  const [market, setMarket] = useState<WatchlistResponse | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api<WatchlistResponse>("/api/market/watchlist")
        .then((d) => !cancelled && setMarket(d))
        .catch(() => undefined);
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return market;
}

interface AppShellProps {
  page: PageId;
  onNavigate: (p: PageId) => void;
  selectedTicker: string;
  onSelectTicker: (t: string) => void;
  onOpenAIChat: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ page, onNavigate, selectedTicker, onSelectTicker, onOpenAIChat, onLogout, children }) => {
  const market = useWatchlist();
  const { trading } = useTradingState();
  const [menuOpen, setMenuOpen] = useState(false);

  const go = (p: PageId) => {
    onNavigate(p);
    setMenuOpen(false);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className="min-h-dvh lg:pl-60">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-ink-inverse">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-line bg-surface lg:flex">
        <Sidebar page={page} onNavigate={go} market={market} onLogout={onLogout} />
      </aside>

      {/* Mobile sidebar */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="tv-fade-in absolute inset-0 bg-[rgb(10_12_15/0.4)]" onClick={() => setMenuOpen(false)} aria-hidden />
          <aside className="tv-slide-in relative flex h-full w-72 max-w-[85vw] border-r border-line bg-surface shadow-pop" aria-label="Navigation">
            <Sidebar page={page} onNavigate={go} market={market} onLogout={onLogout} onClose={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      <div className="sticky top-0 z-20">
        <EnvironmentBand onReview={() => go("angelone")} />
        <header className="border-b border-line bg-surface/95 backdrop-blur-[6px] supports-[backdrop-filter]:bg-surface/85">
          <div className="flex h-12 items-center gap-2 px-3 lg:hidden">
            <IconButton label="Open navigation" onClick={() => setMenuOpen(true)}>
              <Menu className="size-5" />
            </IconButton>
            <Wordmark />
            <div className="ml-auto flex items-center gap-1">
              {trading && trading.mode !== "SIMULATION" && (
                <span className={`mr-1 text-xs font-medium ${trading.mode === "LIVE" ? "text-live" : "text-warn"}`}>{trading.mode === "LIVE" ? "Live" : "Testnet"}</span>
              )}
              <IconButton label="Ask AI" onClick={onOpenAIChat}>
                <MessageSquare className="size-[18px]" />
              </IconButton>
            </div>
          </div>
          <Watchlist market={market} selected={selectedTicker} onSelect={onSelectTicker} onOpenAIChat={onOpenAIChat} />
        </header>
      </div>

      <main id="main" className="mx-auto w-full max-w-[1360px] px-4 pb-16 pt-6 sm:px-6 lg:px-8">
        <ErrorBoundary resetKey={page}>{children}</ErrorBoundary>
        <p className="mt-12 border-t border-line pt-4 text-xs text-ink-3">
          Market data from Binance (public) and Angel One (needs a session). Signals are rule-based and AI output is analysis, not a guarantee.
        </p>
      </main>
    </div>
  );
};

// ---------- Sidebar ----------

const Sidebar: React.FC<{
  page: PageId;
  onNavigate: (p: PageId) => void;
  market: WatchlistResponse | null;
  onLogout: () => void;
  onClose?: () => void;
}> = ({ page, onNavigate, market, onLogout, onClose }) => {
  const { trading } = useTradingState();
  const { theme, toggle } = useTheme();
  const mode = trading?.mode;

  return (
    <div className="flex min-h-0 w-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <Wordmark />
        {onClose && (
          <IconButton label="Close navigation" onClick={onClose}>
            <X className="size-5" />
          </IconButton>
        )}
      </div>

      <nav className="tv-scroll flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
        {NAV.map((g) => (
          <div key={g.group} className="mt-4 first:mt-2">
            <p className="px-2 pb-1.5 text-xs text-ink-3">{g.group}</p>
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const active = item.id === page;
                return (
                  <li key={item.id}>
                    <a
                      href={`#/${item.slug}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(item.id);
                      }}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex h-9 items-center gap-2.5 rounded-md px-2 text-sm font-medium transition-colors duration-100 ${
                        active ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover/70 hover:text-ink"
                      }`}
                    >
                      {active && <span className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r bg-ink" aria-hidden />}
                      <item.icon className={`size-[18px] shrink-0 ${active ? "text-ink" : "text-ink-3 group-hover:text-ink-2"}`} strokeWidth={1.75} />
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-3 border-t border-line px-4 py-4 text-xs">
        <button
          type="button"
          onClick={() => onNavigate("angelone")}
          className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover"
          title="Trading mode (change it on the Trade page)"
        >
          <StatusDot on={Boolean(mode)} tone={mode === "LIVE" ? "live" : mode === "TESTNET" ? "warn" : "up"} />
          <span className={`font-medium ${mode === "LIVE" ? "text-live" : "text-ink"}`}>{mode ? MODE_LABEL[mode] : "Loading mode…"}</span>
          {trading?.killSwitch.active && <span className="ml-auto font-medium text-down">Kill switch</span>}
        </button>
        <dl className="space-y-1.5 text-ink-3">
          <div className="flex items-center justify-between gap-2" title={market?.nse.note}>
            <dt className="flex items-center gap-2">
              <StatusDot on={Boolean(market?.nse.open)} />
              NSE
            </dt>
            <dd className="num text-ink-2">{market ? (market.nse.open ? "Open" : "Closed") : "…"}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-2">
              <StatusDot on />
              Crypto futures
            </dt>
            <dd className="text-ink-2">24/7</dd>
          </div>
        </dl>
        <div className="flex items-center gap-1 pt-1">
          <Button variant="ghost" size="sm" onClick={toggle} icon={theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />} className="-ml-2.5">
            {theme === "dark" ? "Light" : "Dark"}
          </Button>
          <Button variant="ghost" size="sm" onClick={onLogout} icon={<LogOut className="size-3.5" />} className="ml-auto -mr-2.5">
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
};

// ---------- Environment band ----------

/** Always-visible notice when orders would not be paper: LIVE, testnet, or the kill switch. */
const EnvironmentBand: React.FC<{ onReview: () => void }> = ({ onReview }) => {
  const { trading } = useTradingState();
  if (!trading) return null;
  const kill = trading.killSwitch.active;
  if (!kill && trading.mode === "SIMULATION") return null;

  const tone = kill || trading.mode === "LIVE" ? "bg-live text-white" : "bg-warn text-[#1a1203]";
  const text = kill
    ? "Kill switch is on. New orders are blocked until you turn it off."
    : trading.mode === "LIVE"
    ? "Live trading. Orders go to Binance mainnet and Angel One with real money."
    : "Binance testnet. Crypto orders use test funds; Angel One stays on paper.";

  return (
    <div className={`flex h-8 items-center justify-center gap-3 px-4 text-xs font-medium ${tone}`} role="status">
      <span className="truncate">{text}</span>
      <button type="button" onClick={onReview} className="shrink-0 underline underline-offset-2 hover:no-underline">
        {kill ? "Review" : "Change mode"}
      </button>
    </div>
  );
};

// ---------- Watchlist strip ----------

const Watchlist: React.FC<{
  market: WatchlistResponse | null;
  selected: string;
  onSelect: (id: string) => void;
  onOpenAIChat: () => void;
}> = ({ market, selected, onSelect, onOpenAIChat }) => {
  const [group, setGroup] = useState<"ALL" | "INDIA" | "CRYPTO">("ALL");
  const items = WATCHLIST.filter((w) => group === "ALL" || (group === "INDIA" ? w.source === "angel" : w.source === "binance"));
  const angelMissing = market && WATCHLIST.some((w) => w.source === "angel" && market.unavailable[w.id]);

  return (
    <div className="flex h-12 items-center gap-3 border-t border-line px-3 sm:px-4 lg:border-t-0 lg:px-6">
      <Segmented
        size="sm"
        label="Watchlist group"
        value={group}
        onChange={setGroup}
        options={[
          { value: "ALL", label: "All" },
          { value: "INDIA", label: "NSE" },
          { value: "CRYPTO", label: "Crypto" },
        ]}
        className="shrink-0"
      />
      <div className="relative min-w-0 flex-1">
        <ul className="no-scrollbar flex items-center gap-0.5 overflow-x-auto" aria-label="Watchlist">
          {items.map((w) => {
            const q = market?.quotes[w.id];
            const active = w.id === selected;
            return (
              <li key={w.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelect(w.id)}
                  aria-pressed={active}
                  title={market?.unavailable[w.id]}
                  className={`flex h-8 items-baseline gap-2 rounded-md px-2.5 text-xs transition-colors duration-100 ${
                    active ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover/70"
                  }`}
                >
                  <span className={`font-medium ${active ? "text-ink" : "text-ink-2"}`}>{w.label}</span>
                  {q ? (
                    <>
                      <span className="num text-ink">
                        {w.source === "angel" ? "₹" : ""}
                        {fixed(q.last, priceDigits(q.last))}
                      </span>
                      <span className={`num font-medium ${q.changePercent >= 0 ? "text-up" : "text-down"}`}>
                        {q.changePercent >= 0 ? "+" : MINUS}
                        {Math.abs(q.changePercent).toFixed(2)}%
                      </span>
                    </>
                  ) : (
                    <span className="text-ink-3">{market ? "No quote" : "…"}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-surface to-transparent" aria-hidden />
      </div>
      <span className="hidden shrink-0 text-xs text-ink-3 xl:inline" title={angelMissing ? "NSE quotes need an Angel One session" : undefined}>
        {angelMissing ? "NSE needs Angel One · " : ""}
        {market ? `Updated ${clock(market.asOf, true)}` : "Loading quotes…"}
      </span>
      {/* Wrapped: Button's own inline-flex would override a `hidden` class. Phones use the top-bar icon instead. */}
      <span className="hidden shrink-0 lg:block">
        <Button variant="secondary" size="sm" onClick={onOpenAIChat} icon={<MessageSquare className="size-3.5" />}>
          Ask AI
        </Button>
      </span>
    </div>
  );
};
