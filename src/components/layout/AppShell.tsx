import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowRightLeft,
  Calculator,
  ChartCandlestick,
  FileCode,
  FlaskConical,
  Gauge,
  LayoutList,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  ScanSearch,
  Search,
  Settings as SettingsIcon,
  Sun,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import { useTradingState } from "../../lib/tradingState";
import { fixed, MINUS, priceDigits, clock } from "../../lib/format";
import type { RegistryInstrument } from "../../lib/intel";
import { useWatchlists } from "../../lib/watchlists";
import { href, type PageId } from "../../lib/nav";
import { Button, ErrorBoundary, IconButton, StatusDot } from "../ui";
import { BRAND, Wordmark } from "./Brand";

export type { PageId };

export const NAV: { group: string; items: { id: PageId; label: string; icon: React.ElementType }[] }[] = [
  {
    group: "Research",
    items: [
      { id: "overview", label: "Overview", icon: Gauge },
      { id: "markets", label: "Markets", icon: LayoutList },
      { id: "analysis", label: "Analysis", icon: ChartCandlestick },
      { id: "scanner", label: "Scanner", icon: ScanSearch },
    ],
  },
  {
    group: "Evidence",
    items: [
      { id: "lab", label: "Strategy lab", icon: FlaskConical },
      { id: "performance", label: "Performance", icon: Activity },
    ],
  },
  {
    group: "Execution",
    items: [
      { id: "trade", label: "Trade", icon: ArrowRightLeft },
      { id: "position-size", label: "Position size", icon: Calculator },
      { id: "pine", label: "Pine script", icon: FileCode },
    ],
  },
];
export const ALL_PAGES: { id: PageId; label: string; icon: React.ElementType }[] = [...NAV.flatMap((g) => g.items), { id: "settings", label: "Settings", icon: SettingsIcon }];

interface MarketStatus {
  nse: { open: boolean; note: string };
  asOf: string;
}

const MODE_LABEL = { SIMULATION: "Paper trading", TESTNET: "Binance testnet", LIVE: "Live, real money" } as const;

/** NSE session status from the existing market endpoint, refreshed every minute. */
function useMarketStatus() {
  const [market, setMarket] = useState<MarketStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api<MarketStatus>("/api/market/watchlist")
        .then((d) => !cancelled && setMarket(d))
        .catch(() => undefined);
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return market;
}

/** Quotes for the first watchlist, from the instrument registry. */
function useStripQuotes(ids: string[] | undefined) {
  const [items, setItems] = useState<RegistryInstrument[] | null>(null);
  const [asOf, setAsOf] = useState<number | null>(null);
  const key = ids?.join(",") ?? "";
  useEffect(() => {
    if (!key) {
      setItems(ids ? [] : null);
      return;
    }
    let cancelled = false;
    const load = () =>
      api<{ items: RegistryInstrument[] }>(`/api/registry/instruments?ids=${encodeURIComponent(key)}`)
        .then((d) => {
          if (cancelled) return;
          setItems(d.items);
          setAsOf(Date.now());
        })
        .catch(() => undefined);
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 20_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { items, asOf };
}

interface AppShellProps {
  page: PageId;
  onNavigate: (p: PageId) => void;
  selectedId: string;
  onSelectInstrument: (id: string) => void;
  onOpenSearch: () => void;
  onOpenAIChat: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ page, onNavigate, selectedId, onSelectInstrument, onOpenSearch, onOpenAIChat, onLogout, children }) => {
  const market = useMarketStatus();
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

  // Ctrl/Cmd+K or "/" opens instrument search from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenSearch();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        onOpenSearch();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onOpenSearch]);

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
        <EnvironmentBand onReview={() => go("trade")} />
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
              <IconButton label="Search instruments" onClick={onOpenSearch}>
                <Search className="size-[18px]" />
              </IconButton>
              <IconButton label="Ask AI" onClick={onOpenAIChat}>
                <MessageSquare className="size-[18px]" />
              </IconButton>
            </div>
          </div>
          <Watchlist selected={selectedId} onSelect={onSelectInstrument} onOpenAIChat={onOpenAIChat} onOpenSearch={onOpenSearch} onManage={() => go("settings")} />
        </header>
      </div>

      <main id="main" className="mx-auto w-full max-w-[1360px] px-4 pb-16 pt-6 sm:px-6 lg:px-8">
        <ErrorBoundary resetKey={page}>{children}</ErrorBoundary>
        <p className="mt-12 border-t border-line pt-4 text-xs text-ink-3">
          {BRAND.name} · Market data from Binance (public), Angel One (with a session) and Yahoo Finance (delayed, unofficial). Predictions are validated statistical estimates and the AI only narrates them:
          research, not investment advice.
        </p>
      </main>
    </div>
  );
};

// ---------- Sidebar ----------

const Sidebar: React.FC<{
  page: PageId;
  onNavigate: (p: PageId) => void;
  market: MarketStatus | null;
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
          <div key={g.group} className="mt-5 first:mt-2">
            <p className="tv-eyebrow px-2 pb-1.5">{g.group}</p>
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const active = item.id === page;
                return (
                  <li key={item.id}>
                    <a
                      href={href(item.id)}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(item.id);
                      }}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex h-9 items-center gap-2.5 rounded-md px-2 text-sm font-medium transition-colors duration-100 ${
                        active ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover/70 hover:text-ink"
                      }`}
                    >
                      {active && <span className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r bg-accent" aria-hidden />}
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
          onClick={() => onNavigate("trade")}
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
        <div className="flex items-center gap-0.5 pt-1">
          <IconButton size="sm" label={theme === "dark" ? "Light theme" : "Dark theme"} onClick={toggle} className="-ml-1.5">
            {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          </IconButton>
          <Button variant="ghost" size="sm" onClick={() => onNavigate("settings")} icon={<SettingsIcon className="size-3.5" />} aria-current={page === "settings" ? "page" : undefined}>
            Settings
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
  selected: string;
  onSelect: (id: string) => void;
  onOpenAIChat: () => void;
  onOpenSearch: () => void;
  onManage: () => void;
}> = ({ selected, onSelect, onOpenAIChat, onOpenSearch, onManage }) => {
  const lists = useWatchlists();
  const first = lists?.[0];
  const { items, asOf } = useStripQuotes(first?.items);

  return (
    <div className="flex h-12 items-center gap-3 border-t border-line px-3 sm:px-4 lg:border-t-0 lg:px-6">
      <span className="hidden shrink-0 lg:block">
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex h-8 w-40 items-center gap-2 whitespace-nowrap rounded-md border border-line-strong bg-surface px-2.5 text-left text-xs text-ink-3 transition-colors hover:border-ink-3 xl:w-60"
        >
          <Search className="size-3.5 shrink-0" />
          <span className="xl:hidden">Search</span>
          <span className="hidden xl:inline">Search any instrument</span>
          <kbd className="ml-auto rounded-sm border border-line px-1 text-2xs">Ctrl K</kbd>
        </button>
      </span>
      <button type="button" onClick={onManage} className="tv-eyebrow shrink-0 hover:text-ink" title="Manage watchlists">
        {first?.name ?? "Watchlist"}
      </button>
      <div className="relative min-w-0 flex-1">
        <ul className="no-scrollbar flex items-center gap-0.5 overflow-x-auto" aria-label="Watchlist">
          {first?.items.map((id) => {
            const q = items?.find((i) => i.id === id);
            const active = id === selected;
            const label = q?.symbol ?? id.replace(/^\w+:/, "");
            return (
              <li key={id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelect(id)}
                  aria-pressed={active}
                  className={`flex h-8 items-baseline gap-2 rounded-md px-2.5 text-xs transition-colors duration-100 ${active ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover/70"}`}
                >
                  <span className={`font-medium ${active ? "text-ink" : "text-ink-2"}`}>{label}</span>
                  {q?.metrics.last !== undefined ? (
                    <>
                      <span className="num text-ink">
                        {q.currency === "INR" ? "₹" : ""}
                        {fixed(q.metrics.last, priceDigits(q.metrics.last))}
                      </span>
                      {q.metrics.changePercent !== undefined && (
                        <span className={`num font-medium ${q.metrics.changePercent >= 0 ? "text-up" : "text-down"}`}>
                          {q.metrics.changePercent >= 0 ? "+" : MINUS}
                          {Math.abs(q.metrics.changePercent).toFixed(2)}%
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-ink-3">{items ? "No quote" : "…"}</span>
                  )}
                </button>
              </li>
            );
          })}
          {first && first.items.length === 0 && (
            <li className="text-xs text-ink-3">
              Empty watchlist.{" "}
              <button type="button" className="underline" onClick={onManage}>
                Add instruments
              </button>
            </li>
          )}
        </ul>
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-surface to-transparent" aria-hidden />
      </div>
      <span className="hidden shrink-0 text-xs text-ink-3 xl:inline">{asOf ? `Updated ${clock(asOf, true)}` : "Loading quotes…"}</span>
      {/* Wrapped: Button's own inline-flex would override a `hidden` class. Phones use the top-bar icon instead. */}
      <span className="hidden shrink-0 lg:block">
        <Button variant="secondary" size="sm" onClick={onOpenAIChat} icon={<MessageSquare className="size-3.5" />}>
          Ask AI
        </Button>
      </span>
    </div>
  );
};
