import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Key,
  Layers,
  LogOut,
  Octagon,
  RefreshCw,
  Send,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserCheck,
  XCircle,
  Zap,
} from "lucide-react";
import { api, errorMessage, type OrderResult, type TradingMode, type TradingState } from "../lib/api";
import { ActivityLog } from "./ActivityLog";

// ---------- API shapes ----------

interface BinancePosition {
  id: string;
  symbol: string;
  pair: string;
  side: "LONG" | "SHORT";
  size: number;
  entryPrice: number;
  markPrice: number;
  liqPrice: number;
  leverage: number;
  margin: number;
  pnl: number;
  pnlPercent: number;
}

interface BinanceOrder {
  orderId: string;
  symbol: string;
  side: "BUY" | "SELL";
  type: string;
  origQty: number;
  executedQty: number;
  price: number;
  avgPrice: number;
  status: string;
  time: string;
  source?: string;
}

interface BinanceOverview {
  mode: TradingMode;
  network: "MAINNET" | "TESTNET";
  source: "paper" | "broker";
  configured: { mainnet: boolean; testnet: boolean };
  account: {
    totalWalletBalance: number;
    availableBalance: number;
    totalUnrealizedPnl: number;
    marginBalance: number;
    marginRatio: number;
  };
  positions: BinancePosition[];
  orders: BinanceOrder[];
}

interface AngelPosition {
  id: string;
  symbol: string;
  tradingSymbol: string;
  exchange: string;
  type: "BUY" | "SELL";
  productType: string;
  qty: number;
  buyPrice: number;
  ltp: number;
  pnl: number;
  pnlPercent: number;
}

interface AngelOrder {
  orderId: string;
  symbol: string;
  exchange: string;
  type: string;
  productType: string;
  orderType: string;
  qty: number;
  price: number;
  status: string;
  timestamp: string;
}

interface AngelOverview {
  mode: TradingMode;
  configured: boolean;
  pinConfigured: boolean;
  session: { connected: boolean; clientCode?: string; clientName?: string; connectedAt?: string; autoLogin?: boolean; autoLoginError?: string };
  source: "paper" | "broker";
  note?: string;
  needsLogin?: boolean;
  funds: { availableCash: number; collateralMargin: number; usedMargin: number; totalBalance: number; todaysPnl: number } | null;
  positions: AngelPosition[];
  orders: AngelOrder[];
}

interface SymbolInfo {
  rules: { tickSize: string; stepSize: string; marketStepSize: string; minQty: number; minNotional: number; status: string };
  markPrice: number;
}

interface InstrumentHit {
  symbol: string;
  token: string;
  exchange: string;
  name: string;
  instrumentType: string;
  expiry: string;
  strike: number | null;
  lotSize: number;
  tickSize: number;
}

interface PendingLiveOrder {
  broker: string;
  ticker: string;
  action: string;
  qty: string;
  price: string;
  notional: string;
  run: () => Promise<void>;
}

interface BrokerCryptoConnectorProps {
  initialSymbol?: string;
  initialType?: "BUY" | "SELL";
  initialEntry?: number;
  initialStopLoss?: number;
  initialTarget?: number;
  onShowToast?: (msg: string) => void;
}

// ---------- Helpers ----------

const MODE_META: Record<TradingMode, { label: string; badge: string; active: string }> = {
  SIMULATION: {
    label: "PAPER TRADING",
    badge: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40",
    active: "bg-emerald-500 text-gray-950 shadow-md shadow-emerald-500/20",
  },
  TESTNET: {
    label: "BINANCE TESTNET",
    badge: "bg-amber-400/20 text-amber-300 border-amber-400/40",
    active: "bg-amber-400 text-gray-950 shadow-md shadow-amber-400/20",
  },
  LIVE: {
    label: "LIVE — REAL MONEY",
    badge: "bg-red-500/20 text-red-400 border-red-500/40 animate-pulse",
    active: "bg-red-500 text-white shadow-md shadow-red-500/30 ring-2 ring-red-400/50",
  },
};

const num = (n: number | undefined, digits = 2) =>
  (n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: digits });
const signed = (n: number, prefix = "") => `${n >= 0 ? "+" : "−"}${prefix}${num(Math.abs(n))}`;
const pnlClass = (n: number) => (n >= 0 ? "text-emerald-400" : "text-rose-400");
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};

const card = "bg-[#0e121b] border border-gray-800 rounded-2xl shadow-xl";
const input =
  "w-full bg-gray-900 border border-gray-700 rounded-xl px-3.5 py-2.5 text-white font-bold focus:outline-none focus:border-emerald-500 disabled:opacity-50";

const Stat: React.FC<{ label: string; value: React.ReactNode; hint?: string; tone?: string }> = ({ label, value, hint, tone = "text-white" }) => (
  <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
    <span className="text-gray-400 text-[11px] block">{label}</span>
    <strong className={`text-lg font-black font-mono ${tone}`}>{value}</strong>
    {hint && <span className="text-[10px] text-gray-500 block mt-0.5 font-mono">{hint}</span>}
  </div>
);

const Toggle: React.FC<{ options: { value: string; label: string; tone: string }[]; value: string; onChange: (v: string) => void }> = ({
  options,
  value,
  onChange,
}) => (
  <div className="grid grid-cols-2 gap-3 text-sm font-mono">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        onClick={() => onChange(o.value)}
        className={`py-3 rounded-xl font-black transition-all cursor-pointer flex items-center justify-center gap-2 ${
          value === o.value ? o.tone : "bg-gray-900 text-gray-400 hover:text-white"
        }`}
      >
        {o.value === "BUY" ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
        {o.label}
      </button>
    ))}
  </div>
);

const SIDE_OPTIONS = [
  { value: "BUY", label: "BUY / LONG", tone: "bg-emerald-500 text-gray-950 shadow-lg shadow-emerald-500/25" },
  { value: "SELL", label: "SELL / SHORT", tone: "bg-rose-500 text-white shadow-lg shadow-rose-500/25" },
];

// ---------- Component ----------

export const BrokerCryptoConnector: React.FC<BrokerCryptoConnectorProps> = ({
  initialSymbol = "BTCUSDT",
  initialType = "BUY",
  initialEntry = 0,
  initialStopLoss = 0,
  initialTarget = 0,
  onShowToast,
}) => {
  const isCryptoSymbol = (s?: string) => Boolean(s && (s.includes("/") || s.toUpperCase().endsWith("USDT")));

  const [trading, setTrading] = useState<TradingState | null>(null);
  const [binance, setBinance] = useState<BinanceOverview | null>(null);
  const [angel, setAngel] = useState<AngelOverview | null>(null);
  const [loadErrors, setLoadErrors] = useState<{ trading?: string; binance?: string; angel?: string }>({});
  const [banner, setBanner] = useState<{ kind: "error" | "warning"; text: string } | null>(null);
  const [selectedExchange, setSelectedExchange] = useState<"binance" | "angelone" | "webhook">(
    isCryptoSymbol(initialSymbol) ? "binance" : "angelone"
  );
  const [pendingLive, setPendingLive] = useState<PendingLiveOrder | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // which action is in flight

  // Binance order pad
  const [binSymbol, setBinSymbol] = useState("BTCUSDT");
  const [binSide, setBinSide] = useState<"BUY" | "SELL">(initialType);
  const [binOrderType, setBinOrderType] = useState<"MARKET" | "LIMIT">("MARKET");
  const [binQty, setBinQty] = useState(0.001);
  const [binPrice, setBinPrice] = useState(0);
  const [binLeverage, setBinLeverage] = useState(1);
  const [binStopLoss, setBinStopLoss] = useState(0);
  const [binTakeProfit, setBinTakeProfit] = useState(0);

  // Angel One order pad
  const [angelSymbol, setAngelSymbol] = useState("");
  const [angelInstrument, setAngelInstrument] = useState<InstrumentHit | null>(null);
  const [angelHits, setAngelHits] = useState<InstrumentHit[]>([]);
  const [angelSearchError, setAngelSearchError] = useState<string | null>(null);
  const [angelStopLoss, setAngelStopLoss] = useState(0);
  const [angelExchange, setAngelExchange] = useState("NSE");
  const [angelSide, setAngelSide] = useState<"BUY" | "SELL">(initialType);
  const [angelProductType, setAngelProductType] = useState("INTRADAY");
  const [angelOrderType, setAngelOrderType] = useState<"MARKET" | "LIMIT">("LIMIT");
  const [angelQty, setAngelQty] = useState(1);
  const [angelPrice, setAngelPrice] = useState(0);

  // Angel One login
  const [angelLoginOpen, setAngelLoginOpen] = useState(false);
  const [angelTotp, setAngelTotp] = useState("");
  const [angelPin, setAngelPin] = useState("");

  const [copied, setCopied] = useState<string | null>(null);
  const [binInfo, setBinInfo] = useState<SymbolInfo | null>(null);

  // Binance rules and mark price for the selected pair, so the pad shows valid steps before submitting.
  useEffect(() => {
    if (!/^[A-Z0-9]{5,20}$/.test(binSymbol)) {
      setBinInfo(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      api<SymbolInfo>(`/api/binance/symbol/${binSymbol}`)
        .then((d) => !cancelled && setBinInfo(d))
        .catch(() => !cancelled && setBinInfo(null));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [binSymbol, trading?.mode]);

  // Angel One instrument search as you type.
  useEffect(() => {
    const q = angelSymbol.trim();
    if (q.length < 2 || angelInstrument?.symbol === q) {
      setAngelHits([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      api<{ results: InstrumentHit[] }>(`/api/angelone/instruments?q=${encodeURIComponent(q)}&exchange=${angelExchange}`)
        .then((d) => {
          if (cancelled) return;
          setAngelHits(d.results);
          setAngelSearchError(null);
        })
        .catch((err) => !cancelled && setAngelSearchError(errorMessage(err)));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [angelSymbol, angelExchange, angelInstrument]);

  const pickInstrument = (hit: InstrumentHit) => {
    setAngelInstrument(hit);
    setAngelSymbol(hit.symbol);
    setAngelExchange(hit.exchange);
    setAngelHits([]);
    if (angelQty % hit.lotSize !== 0) setAngelQty(hit.lotSize);
  };
  const bannerRef = useRef<HTMLDivElement>(null);

  // Errors and warnings must be seen: bring the banner into view when it appears.
  useEffect(() => {
    if (banner) bannerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [banner]);

  const mode = trading?.mode ?? "SIMULATION";
  const isLive = mode === "LIVE";

  const refreshAll = useCallback(async () => {
    const [t, b, a] = await Promise.allSettled([
      api<TradingState>("/api/trading/state"),
      api<BinanceOverview>("/api/binance/overview"),
      api<AngelOverview>("/api/angelone/overview"),
    ]);
    if (t.status === "fulfilled") setTrading(t.value);
    if (b.status === "fulfilled") setBinance(b.value);
    if (a.status === "fulfilled") setAngel(a.value);
    setLoadErrors({
      trading: t.status === "rejected" ? errorMessage(t.reason) : undefined,
      binance: b.status === "rejected" ? errorMessage(b.reason) : undefined,
      angel: a.status === "rejected" ? errorMessage(a.reason) : undefined,
    });
  }, []);

  useEffect(() => {
    refreshAll();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refreshAll();
    }, 15_000);
    return () => clearInterval(timer);
  }, [refreshAll]);

  // Pre-fill the order pads when a signal is sent here from another tab.
  useEffect(() => {
    if (!initialSymbol) return;
    if (isCryptoSymbol(initialSymbol)) {
      setSelectedExchange("binance");
      const base = initialSymbol.toUpperCase().split("/")[0].replace(/USDT$/, "");
      setBinSymbol(`${base}USDT`);
      setBinSide(initialType);
      setBinPrice(initialEntry || 0);
      setBinStopLoss(initialStopLoss || 0);
      setBinTakeProfit(initialTarget || 0);
    } else {
      setSelectedExchange("angelone");
      const sym = initialSymbol.toUpperCase().replace(/\.NS$/, "-EQ");
      setAngelSymbol(sym);
      setAngelInstrument(null);
      setAngelExchange(sym.endsWith("-EQ") ? "NSE" : "NFO");
      setAngelStopLoss(initialStopLoss || 0);
      setAngelSide(initialType);
      setAngelPrice(initialEntry || 0);
    }
  }, [initialSymbol, initialType, initialEntry, initialStopLoss, initialTarget]);

  const fail = (err: unknown) => setBanner({ kind: "error", text: errorMessage(err) });
  const succeed = (res: { message: string; warnings?: string[] }) => {
    onShowToast?.(res.message);
    setBanner(res.warnings?.length ? { kind: "warning", text: res.warnings.join(" ") } : null);
  };

  const run = async (key: string, fn: () => Promise<{ message: string; warnings?: string[] } | void>) => {
    setBusy(key);
    try {
      const res = await fn();
      if (res) succeed(res);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
      refreshAll();
    }
  };

  // ---------- Global controls ----------

  const changeMode = (next: TradingMode) => {
    if (next === mode) return;
    if (next === "LIVE" && !window.confirm("Switch to LIVE mode?\n\nOrders will use REAL MONEY on Binance mainnet and Angel One.")) return;
    run("mode", async () => {
      const state = await api<TradingState>("/api/trading/mode", { body: { mode: next } });
      setTrading(state);
      return { message: `Mode switched to ${MODE_META[next].label}` };
    });
  };

  const toggleKillSwitch = () => {
    const activate = !trading?.killSwitch.active;
    run("kill", async () => {
      const state = await api<TradingState>("/api/trading/kill-switch", {
        body: { active: activate, reason: activate ? "Activated from dashboard" : undefined },
      });
      setTrading(state);
      return { message: activate ? "Kill switch ON — new orders blocked" : "Kill switch OFF — trading re-enabled" };
    });
  };

  // ---------- Binance ----------

  const submitBinance = (confirmLive: boolean) =>
    run("bin-order", async () => {
      setPendingLive(null);
      return api<OrderResult>("/api/binance/place-order", {
        body: {
          symbol: binSymbol,
          side: binSide,
          type: binOrderType,
          quantity: binQty,
          price: binOrderType === "LIMIT" ? binPrice : undefined,
          leverage: binLeverage,
          stopLoss: binStopLoss || undefined,
          takeProfit: binTakeProfit || undefined,
          expectedMode: mode,
          confirmLive,
        },
      });
    });

  const handleBinanceOrder = () => {
    if (!isLive) return submitBinance(false);
    setPendingLive({
      broker: "Binance USDT-M Futures — MAINNET",
      ticker: binSymbol,
      action: `${binSide} · ${binLeverage}x${binStopLoss ? ` · SL ${binStopLoss}` : ""}${binTakeProfit ? ` · TP ${binTakeProfit}` : ""}`,
      qty: String(binQty),
      price: binOrderType === "LIMIT" ? `${num(binPrice, 8)} USDT` : "Market",
      notional: binOrderType === "LIMIT" ? `≈ ${num(binPrice * binQty)} USDT` : "Market price at execution",
      run: () => submitBinance(true),
    });
  };

  const closeBinancePosition = (pos: BinancePosition) => {
    if (isLive && !window.confirm(`Close ${pos.side} ${pos.size} ${pos.symbol} at market on Binance MAINNET?`)) return;
    run(`close-${pos.id}`, () => api("/api/binance/close-position", { body: { positionId: pos.id, expectedMode: mode } }));
  };

  const closeAllBinance = () => {
    if (!window.confirm(`Close ALL Binance positions at market${isLive ? " on MAINNET (real money)" : ""}?`)) return;
    run("bin-close-all", () => api("/api/binance/close-all", { body: { expectedMode: mode } }));
  };

  // ---------- Angel One ----------

  const handleAngelLogin = (e: React.FormEvent) => {
    e.preventDefault();
    run("angel-login", async () => {
      const res = await api<{ message: string }>("/api/angelone/login", {
        body: { totp: angelTotp || undefined, pin: angel?.pinConfigured ? undefined : angelPin },
      });
      setAngelLoginOpen(false);
      setAngelTotp("");
      setAngelPin("");
      return res;
    });
  };

  const submitAngel = (confirmLive: boolean) =>
    run("angel-order", async () => {
      setPendingLive(null);
      return api<OrderResult>("/api/angelone/place-order", {
        body: {
          symbol: angelSymbol,
          symbolToken: angelInstrument?.symbol === angelSymbol ? angelInstrument.token : undefined,
          stopLoss: angelStopLoss || undefined,
          exchange: angelExchange,
          side: angelSide,
          productType: angelProductType,
          orderType: angelOrderType,
          qty: angelQty,
          price: angelPrice || undefined,
          expectedMode: mode,
          confirmLive,
        },
      });
    });

  const handleAngelOrder = () => {
    if (!isLive) return submitAngel(false);
    setPendingLive({
      broker: "Angel One SmartAPI — LIVE",
      ticker: `${angelSymbol} (${angelExchange})`,
      action: `${angelSide} · ${angelProductType}${angelStopLoss ? ` · stop ₹${num(angelStopLoss)}` : ""}`,
      qty: String(angelQty),
      price: angelOrderType === "LIMIT" ? `₹${num(angelPrice)}` : "Market",
      notional: angelOrderType === "LIMIT" ? `≈ ₹${num(angelPrice * angelQty)}` : "Market price at execution",
      run: () => submitAngel(true),
    });
  };

  const squareOffAngel = () => {
    if (!window.confirm(`Square off ALL Angel One positions at market${isLive ? " (LIVE, real money)" : ""}?`)) return;
    run("angel-squareoff", () => api("/api/angelone/squareoff-all", { body: { expectedMode: mode } }));
  };

  const copy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  // ---------- Render ----------

  const limits = trading?.limits;
  const killOn = Boolean(trading?.killSwitch.active);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Mode, kill switch and limits */}
      <div className={`${card} p-4 space-y-4`}>
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-black text-white">Broker Hub</h2>
              <span className={`border text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider ${MODE_META[mode].badge}`}>
                {MODE_META[mode].label}
              </span>
              {killOn && (
                <span className="border text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase bg-rose-600 text-white border-rose-400">
                  KILL SWITCH ON
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              The trading mode is set on the server and applies to every order, including webhooks.
            </p>
          </div>

          <div className="flex items-center gap-1 bg-gray-950 border border-gray-800 p-1.5 rounded-xl" role="group" aria-label="Trading mode">
            {(["SIMULATION", "TESTNET", "LIVE"] as TradingMode[]).map((m) => {
              const disabledReason =
                m === "LIVE" && !trading?.liveTradingEnabled
                  ? "Live trading is disabled on the server (LIVE_TRADING_ENABLED=false)"
                  : m === "TESTNET" && !trading?.brokers.binance.testnetConfigured
                  ? "Binance testnet keys are not configured on the server"
                  : undefined;
              return (
                <button
                  key={m}
                  onClick={() => changeMode(m)}
                  disabled={Boolean(disabledReason) || busy === "mode" || !trading}
                  title={disabledReason}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                    mode === m ? MODE_META[m].active : "text-gray-400 hover:text-white"
                  }`}
                >
                  {m === "SIMULATION" ? "Paper" : m === "TESTNET" ? "Testnet" : "LIVE (real money)"}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-t border-gray-800 pt-4">
          <div className="flex flex-wrap gap-2 text-[11px] font-mono text-gray-300">
            {limits && (
              <>
                <span className="bg-gray-900 border border-gray-800 px-2.5 py-1 rounded-lg">
                  Max order: {num(limits.maxOrderNotional.USDT)} USDT · ₹{num(limits.maxOrderNotional.INR)}
                </span>
                <span className="bg-gray-900 border border-gray-800 px-2.5 py-1 rounded-lg">
                  Daily loss stop: {num(limits.maxDailyLoss.USDT)} USDT · ₹{num(limits.maxDailyLoss.INR)}
                </span>
                <span className="bg-gray-900 border border-gray-800 px-2.5 py-1 rounded-lg">Max leverage: {limits.maxLeverage}x</span>
                {trading?.alertsConfigured ? (
                  <button
                    onClick={() => run("alert-test", () => api("/api/alerts/test", { body: {} }))}
                    disabled={busy === "alert-test"}
                    className="bg-gray-900 border border-gray-700 hover:border-gray-500 px-2.5 py-1 rounded-lg text-gray-300 cursor-pointer"
                  >
                    Send test alert
                  </button>
                ) : (
                  <span className="bg-gray-900 border border-gray-800 px-2.5 py-1 rounded-lg text-gray-500" title="Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID on the server">
                    Telegram alerts off
                  </span>
                )}
              </>
            )}
          </div>
          <button
            onClick={toggleKillSwitch}
            disabled={busy === "kill" || !trading}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer border transition-all ${
              killOn
                ? "bg-rose-600 text-white border-rose-400 hover:bg-rose-500"
                : "bg-gray-900 text-rose-300 border-rose-500/40 hover:bg-rose-500/20"
            }`}
          >
            <Octagon className="w-4 h-4" />
            {killOn ? "Kill switch ON — click to resume trading" : "Kill switch: block all new orders"}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-gray-900 border border-gray-800 p-1 rounded-xl">
          {[
            { id: "binance", label: "Binance Futures", tone: "bg-amber-400 text-gray-950" },
            { id: "angelone", label: "Angel One (India)", tone: "bg-emerald-500 text-gray-950" },
            { id: "webhook", label: "Webhooks", tone: "bg-cyan-500 text-gray-950" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedExchange(t.id as typeof selectedExchange)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                selectedExchange === t.id ? t.tone : "text-gray-300 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
          <button
            onClick={() => refreshAll()}
            className="ml-auto p-2 text-gray-400 hover:text-white rounded-lg cursor-pointer flex items-center gap-1 text-xs"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          ref={bannerRef}
          role="alert"
          className={`flex items-start gap-3 rounded-2xl p-4 text-xs border ${
            banner.kind === "error" ? "bg-rose-500/10 border-rose-500/40 text-rose-200" : "bg-amber-500/10 border-amber-500/40 text-amber-200"
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{banner.text}</span>
          <button onClick={() => setBanner(null)} aria-label="Dismiss" className="cursor-pointer opacity-70 hover:opacity-100">
            <XCircle className="w-4 h-4" />
          </button>
        </div>
      )}
      {loadErrors.trading && <p className="text-xs text-rose-400">Could not load trading state: {loadErrors.trading}</p>}

      {/* ================= BINANCE ================= */}
      {selectedExchange === "binance" && (
        <div className="space-y-6">
          <div className={`${card} p-6 flex flex-col md:flex-row md:items-center justify-between gap-4`}>
            <div>
              <h3 className="text-2xl font-black text-white">
                Binance <span className="text-amber-400">USDT-M Futures</span>
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                {binance?.source === "paper"
                  ? "Paper book: fills use real Binance mark prices; no order reaches Binance."
                  : binance?.network === "TESTNET"
                  ? "Connected to the Binance futures TESTNET with testnet keys."
                  : "Connected to Binance MAINNET. Orders use real money."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-mono">
              <span className={`px-2.5 py-1 rounded-lg border ${trading?.brokers.binance.mainnetConfigured ? "text-emerald-300 border-emerald-500/40" : "text-gray-500 border-gray-700"}`}>
                Mainnet keys {trading?.brokers.binance.mainnetConfigured ? "configured" : "not set"}
              </span>
              <span className={`px-2.5 py-1 rounded-lg border ${trading?.brokers.binance.testnetConfigured ? "text-emerald-300 border-emerald-500/40" : "text-gray-500 border-gray-700"}`}>
                Testnet keys {trading?.brokers.binance.testnetConfigured ? "configured" : "not set"}
              </span>
            </div>
          </div>

          {loadErrors.binance ? (
            <div className="bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs rounded-2xl p-4">
              Could not load Binance data: {loadErrors.binance}
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Stat label="Wallet balance" value={`${num(binance?.account.totalWalletBalance)} USDT`} />
              <Stat label="Available margin" value={`${num(binance?.account.availableBalance)} USDT`} tone="text-emerald-400" />
              <Stat
                label="Unrealized PnL"
                value={`${signed(binance?.account.totalUnrealizedPnl ?? 0)} USDT`}
                tone={pnlClass(binance?.account.totalUnrealizedPnl ?? 0)}
              />
              <Stat label="Margin ratio" value={`${num(binance?.account.marginRatio)}%`} tone="text-blue-400" />
            </div>
          )}

          {/* Order pad */}
          <div className={`${card} p-6 space-y-5`}>
            <div className="flex items-center gap-2 border-b border-gray-800 pb-3">
              <Zap className="w-5 h-5 text-amber-400" />
              <h3 className="text-lg font-black text-white">New Binance order</h3>
            </div>

            <div>
              <label className="text-gray-400 text-xs block mb-1.5">Pair</label>
              <div className="flex flex-wrap items-center gap-2">
                {["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"].map((pair) => (
                  <button
                    key={pair}
                    onClick={() => setBinSymbol(pair)}
                    className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold cursor-pointer border ${
                      binSymbol === pair ? "bg-amber-400 text-gray-950 border-amber-300" : "bg-gray-900 text-gray-300 border-gray-800 hover:bg-gray-800"
                    }`}
                  >
                    {pair.replace("USDT", "/USDT")}
                  </button>
                ))}
                <input
                  aria-label="Custom pair"
                  value={binSymbol}
                  onChange={(e) => setBinSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                  className="w-32 bg-gray-900 border border-gray-700 rounded-xl px-3 py-1.5 text-white text-xs font-mono font-bold focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {binInfo && (
              <p className="text-[11px] font-mono text-gray-400 -mt-2">
                Mark {num(binInfo.markPrice, (binInfo.rules.tickSize.split(".")[1] ?? "").replace(/0+$/, "").length)} USDT · qty step {binOrderType === "MARKET" ? binInfo.rules.marketStepSize : binInfo.rules.stepSize} · tick{" "}
                {binInfo.rules.tickSize} · min order {binInfo.rules.minNotional} USDT
                {binQty > 0 && ` · this order ≈ ${num(binQty * (binOrderType === "LIMIT" && binPrice ? binPrice : binInfo.markPrice))} USDT`}
              </p>
            )}

            <Toggle options={SIDE_OPTIONS} value={binSide} onChange={(v) => setBinSide(v as "BUY" | "SELL")} />

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-gray-400 text-xs">Leverage</label>
                <span className="text-amber-400 font-bold font-mono text-xs">{binLeverage}x</span>
              </div>
              <div className="grid grid-cols-6 gap-2 font-mono text-xs">
                {[1, 2, 3, 5, 10, 20].map((lev) => {
                  const overLimit = Boolean(limits && lev > limits.maxLeverage);
                  return (
                    <button
                      key={lev}
                      onClick={() => setBinLeverage(lev)}
                      disabled={overLimit}
                      title={overLimit ? `Above your MAX_LEVERAGE (${limits?.maxLeverage}x)` : undefined}
                      className={`py-2 rounded-xl font-bold cursor-pointer border disabled:opacity-30 disabled:cursor-not-allowed ${
                        binLeverage === lev ? "bg-amber-400 text-gray-950 border-amber-300" : "bg-gray-900 text-gray-300 border-gray-800 hover:bg-gray-800"
                      }`}
                    >
                      {lev}x
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
              <div>
                <label className="text-gray-400 block mb-1">Quantity ({binSymbol.replace("USDT", "")})</label>
                <input type="number" min={0} step="any" aria-label="Binance quantity" value={binQty} onChange={(e) => setBinQty(Number(e.target.value))} className={input} />
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Order type</label>
                <select aria-label="Binance order type" value={binOrderType} onChange={(e) => setBinOrderType(e.target.value as "MARKET" | "LIMIT")} className={input}>
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                </select>
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Limit price (USDT)</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  aria-label="Binance limit price"
                  value={binPrice}
                  disabled={binOrderType !== "LIMIT"}
                  onChange={(e) => setBinPrice(Number(e.target.value))}
                  className={input}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs font-mono">
              <div>
                <label className="text-rose-400 block mb-1">Stop loss (USDT)</label>
                <input type="number" min={0} step="any" aria-label="Binance stop loss" value={binStopLoss} onChange={(e) => setBinStopLoss(Number(e.target.value))} className={input} />
              </div>
              <div>
                <label className="text-emerald-400 block mb-1">Take profit (USDT)</label>
                <input type="number" min={0} step="any" aria-label="Binance take profit" value={binTakeProfit} onChange={(e) => setBinTakeProfit(Number(e.target.value))} className={input} />
              </div>
              <p className="col-span-2 text-[11px] text-amber-300/90 font-sans">
                In Testnet/Live mode both are placed on Binance as close-position orders right after a MARKET entry fills
                {trading?.requireStopLoss ? "; a stop-loss is required" : ""}. If Binance rejects the stop-loss, the position is closed
                immediately.
              </p>
            </div>

            <button
              onClick={handleBinanceOrder}
              disabled={busy === "bin-order" || killOn || !trading}
              className={`w-full py-4 rounded-xl text-sm font-black cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                binSide === "BUY" ? "bg-emerald-500 hover:bg-emerald-400 text-gray-950" : "bg-rose-500 hover:bg-rose-400 text-white"
              }`}
            >
              {busy === "bin-order" ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
              {killOn
                ? "Kill switch is ON"
                : `${binSide} ${binQty} ${binSymbol} — ${isLive ? "LIVE" : mode === "TESTNET" ? "TESTNET" : "PAPER"}`}
            </button>
          </div>

          {/* Positions */}
          <div className={`${card} p-6 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between border-b border-gray-800 pb-3 gap-2">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <Layers className="w-5 h-5 text-amber-400" />
                Open positions {binance?.source === "paper" && <span className="text-xs text-gray-400 font-normal">(paper)</span>}
              </h3>
              <button
                onClick={closeAllBinance}
                disabled={busy === "bin-close-all" || !binance?.positions.length}
                className="bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-40"
              >
                <XCircle className="w-3.5 h-3.5" /> Close all
              </button>
            </div>
            {!binance?.positions.length ? (
              <p className="text-center py-8 text-gray-500 font-mono text-xs">No open positions.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs text-gray-300">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px]">
                      <th className="py-2.5 px-3">Contract</th>
                      <th className="py-2.5 px-3">Side</th>
                      <th className="py-2.5 px-3">Size</th>
                      <th className="py-2.5 px-3">Entry</th>
                      <th className="py-2.5 px-3">Mark</th>
                      <th className="py-2.5 px-3">Liq.</th>
                      <th className="py-2.5 px-3">Margin</th>
                      <th className="py-2.5 px-3">Unrealized PnL</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {binance.positions.map((pos) => (
                      <tr key={pos.id}>
                        <td className="py-3 px-3 font-bold text-white">
                          {pos.pair} <span className="bg-gray-800 text-amber-300 text-[10px] px-1.5 py-0.5 rounded">{pos.leverage}x</span>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${pos.side === "LONG" ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"}`}>
                            {pos.side}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-bold text-white">{pos.size}</td>
                        <td className="py-3 px-3">{num(pos.entryPrice, 6)}</td>
                        <td className="py-3 px-3 font-bold text-white">{num(pos.markPrice, 6)}</td>
                        <td className="py-3 px-3 text-rose-400">{pos.liqPrice ? num(pos.liqPrice, 6) : "—"}</td>
                        <td className="py-3 px-3">{num(pos.margin)} USDT</td>
                        <td className={`py-3 px-3 font-bold ${pnlClass(pos.pnl)}`}>
                          {signed(pos.pnl)} ({signed(pos.pnlPercent)}%)
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            onClick={() => closeBinancePosition(pos)}
                            disabled={busy === `close-${pos.id}`}
                            className="px-2.5 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 rounded text-[11px] font-bold cursor-pointer disabled:opacity-40"
                          >
                            Market close
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Orders */}
          <div className={`${card} p-6 space-y-4`}>
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-amber-400" /> Orders placed through TradeVisor
              </h3>
              <span className="text-[11px] font-mono text-gray-500">This mode, since the server started</span>
            </div>
            {!binance?.orders.length ? (
              <p className="text-center py-6 text-gray-500 font-mono text-xs">No orders yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs text-gray-300">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px]">
                      <th className="py-2.5 px-3">Order ID</th>
                      <th className="py-2.5 px-3">Symbol</th>
                      <th className="py-2.5 px-3">Side</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Qty</th>
                      <th className="py-2.5 px-3">Avg price</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Source</th>
                      <th className="py-2.5 px-3">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {binance.orders.map((o) => (
                      <tr key={o.orderId}>
                        <td className="py-2.5 px-3 text-gray-400">{o.orderId}</td>
                        <td className="py-2.5 px-3 font-bold text-white">{o.symbol}</td>
                        <td className={`py-2.5 px-3 font-bold ${o.side === "BUY" ? "text-emerald-400" : "text-rose-400"}`}>{o.side}</td>
                        <td className="py-2.5 px-3 text-gray-400">{o.type}</td>
                        <td className="py-2.5 px-3">{o.executedQty || o.origQty}</td>
                        <td className="py-2.5 px-3">{num(o.avgPrice || o.price, 6)}</td>
                        <td className="py-2.5 px-3">{o.status}</td>
                        <td className="py-2.5 px-3 text-gray-400">{o.source}</td>
                        <td className="py-2.5 px-3 text-gray-400">{fmtTime(o.time)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= ANGEL ONE ================= */}
      {selectedExchange === "angelone" && (
        <div className="space-y-6">
          <div className={`${card} p-6 flex flex-col md:flex-row md:items-center justify-between gap-4`}>
            <div>
              <h3 className="text-2xl font-black text-white">
                Angel One <span className="text-emerald-400">SmartAPI</span>
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                {angel?.source === "paper"
                  ? angel.note || "Paper book: no order reaches Angel One. Paper fills use the price you enter."
                  : "LIVE: orders go to your Angel One account."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="bg-gray-900 border border-gray-800 px-3.5 py-2 rounded-xl text-xs font-mono">
                <span className="text-gray-400 block text-[10px] uppercase">Session</span>
                <span className={`font-bold flex items-center gap-1.5 ${angel?.session.connected ? "text-emerald-400" : "text-gray-500"}`}>
                  <UserCheck className="w-3.5 h-3.5" />
                  {angel?.session.connected ? `${angel.session.clientName} (${angel.session.clientCode})` : "Not connected"}
                </span>
              </div>
              {angel?.session.connected ? (
                <button
                  onClick={() => run("angel-logout", () => api("/api/angelone/logout", { body: {} }))}
                  className="bg-gray-900 hover:bg-gray-800 border border-gray-700 text-gray-300 font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" /> Disconnect
                </button>
              ) : (
                <button
                  onClick={() => setAngelLoginOpen(true)}
                  disabled={!angel?.configured}
                  title={angel?.configured ? undefined : "Set ANGEL_CLIENT_CODE and ANGEL_API_KEY on the server"}
                  className="bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Key className="w-4 h-4" /> {angel?.session.autoLogin ? "Connect" : "Connect with TOTP"}
                </button>
              )}
            </div>
          </div>

          {loadErrors.angel ? (
            <div className="bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs rounded-2xl p-4">
              Could not load Angel One data: {loadErrors.angel}
            </div>
          ) : angel?.needsLogin ? (
            <div className="bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs rounded-2xl p-4">
              LIVE mode: connect Angel One with today's TOTP to see funds and positions and to trade.
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Stat label="Available cash" value={`₹${num(angel?.funds?.availableCash)}`} />
              <Stat label="Used margin" value={`₹${num(angel?.funds?.usedMargin)}`} tone="text-amber-400" />
              <Stat label="Net balance" value={`₹${num(angel?.funds?.totalBalance)}`} tone="text-blue-400" />
              <Stat label="Today's P&L" value={signed(angel?.funds?.todaysPnl ?? 0, "₹")} tone={pnlClass(angel?.funds?.todaysPnl ?? 0)} />
            </div>
          )}

          {/* Order pad */}
          <div className={`${card} p-6 space-y-5`}>
            <div className="flex items-center gap-2 border-b border-gray-800 pb-3">
              <Zap className="w-5 h-5 text-emerald-400" />
              <h3 className="text-lg font-black text-white">New Angel One order</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
              <div>
                <label className="text-gray-400 block mb-1">Exchange</label>
                <select
                  aria-label="Angel One exchange"
                  value={angelExchange}
                  onChange={(e) => {
                    setAngelExchange(e.target.value);
                    setAngelInstrument(null);
                  }}
                  className={input}
                >
                  <option value="NSE">NSE (equity)</option>
                  <option value="BSE">BSE (equity)</option>
                  <option value="NFO">NFO (NSE F&amp;O)</option>
                  <option value="BFO">BFO (BSE F&amp;O)</option>
                  <option value="MCX">MCX (commodities)</option>
                </select>
              </div>
              <div className="sm:col-span-2 relative">
                <label className="text-gray-400 block mb-1">Instrument</label>
                <input
                  aria-label="Angel One trading symbol"
                  value={angelSymbol}
                  onChange={(e) => {
                    setAngelSymbol(e.target.value.toUpperCase());
                    setAngelInstrument(null);
                  }}
                  placeholder="Search, e.g. RELIANCE or NIFTY 26000 CE"
                  autoComplete="off"
                  className={input}
                />
                {angelHits.length > 0 && (
                  <ul aria-label="Matching instruments" className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto bg-gray-950 border border-gray-700 rounded-xl shadow-2xl">
                    {angelHits.map((h) => (
                      <li key={`${h.exchange}-${h.token}`}>
                        <button
                          type="button"
                          onClick={() => pickInstrument(h)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-800 flex justify-between gap-3 cursor-pointer"
                        >
                          <span className="text-white font-bold">{h.symbol}</span>
                          <span className="text-gray-400">
                            {h.exchange} · lot {h.lotSize}
                            {h.expiry ? ` · ${h.expiry}` : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[11px] mt-1 text-gray-500 font-sans">
                  {angelInstrument
                    ? `Token ${angelInstrument.token} · lot size ${angelInstrument.lotSize} · tick ₹${angelInstrument.tickSize}${angelInstrument.expiry ? ` · expires ${angelInstrument.expiry}` : ""}`
                    : angelSearchError
                    ? angelSearchError
                    : "Pick a contract from the list so the token, lot size and tick size are known."}
                </p>
              </div>
            </div>

            <Toggle options={SIDE_OPTIONS} value={angelSide} onChange={(v) => setAngelSide(v as "BUY" | "SELL")} />

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs font-mono">
              <div>
                <label className="text-gray-400 block mb-1">Product</label>
                <select aria-label="Angel One product type" value={angelProductType} onChange={(e) => setAngelProductType(e.target.value)} className={input}>
                  <option value="INTRADAY">INTRADAY (MIS)</option>
                  <option value="DELIVERY">DELIVERY (CNC)</option>
                  <option value="CARRYFORWARD">CARRYFORWARD (NRML)</option>
                </select>
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Order type</label>
                <select aria-label="Angel One order type" value={angelOrderType} onChange={(e) => setAngelOrderType(e.target.value as "MARKET" | "LIMIT")} className={input}>
                  <option value="LIMIT">LIMIT</option>
                  <option value="MARKET">MARKET</option>
                </select>
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Quantity (shares / units)</label>
                <input type="number" min={1} step={1} aria-label="Angel One quantity" value={angelQty} onChange={(e) => setAngelQty(Number(e.target.value))} className={input} />
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Price (₹)</label>
                <input type="number" min={0} step={angelInstrument?.tickSize || 0.05} aria-label="Angel One price" value={angelPrice} onChange={(e) => setAngelPrice(Number(e.target.value))} className={input} />
              </div>
              <div>
                <label className="text-rose-400 block mb-1">Stop-loss trigger (₹)</label>
                <input type="number" min={0} step={angelInstrument?.tickSize || 0.05} aria-label="Angel One stop loss" value={angelStopLoss} onChange={(e) => setAngelStopLoss(Number(e.target.value))} className={input} />
              </div>
            </div>
            <p className="text-[11px] text-gray-400">
              Paper orders fill at the price you enter. Quantity is in units: for F&amp;O, lots × lot size. In LIVE mode the stop-loss is placed
              as a STOPLOSS_LIMIT order once the entry is confirmed filled{trading?.requireStopLoss ? " and is required" : ""}. Take-profit
              is not offered for Angel One, because without OCO orders a leftover exit could open a new position.
            </p>

            <button
              onClick={handleAngelOrder}
              disabled={busy === "angel-order" || killOn || !trading || !angelSymbol}
              className={`w-full py-3.5 rounded-xl text-sm font-black cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                angelSide === "BUY" ? "bg-emerald-500 hover:bg-emerald-400 text-gray-950" : "bg-rose-500 hover:bg-rose-400 text-white"
              }`}
            >
              {busy === "angel-order" ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
              {killOn ? "Kill switch is ON" : `${angelSide} ${angelQty} ${angelSymbol || "—"} — ${isLive ? "LIVE" : "PAPER"}`}
            </button>
          </div>

          {/* Positions */}
          <div className={`${card} p-6 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between border-b border-gray-800 pb-3 gap-2">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <Layers className="w-5 h-5 text-emerald-400" />
                Open positions {angel?.source === "paper" && <span className="text-xs text-gray-400 font-normal">(paper)</span>}
              </h3>
              <button
                onClick={squareOffAngel}
                disabled={busy === "angel-squareoff" || !angel?.positions.length}
                className="bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-40"
              >
                <XCircle className="w-3.5 h-3.5" /> Square off all
              </button>
            </div>
            {!angel?.positions.length ? (
              <p className="text-center py-8 text-gray-500 font-mono text-xs">No open positions.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs text-gray-300">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px]">
                      <th className="py-2.5 px-3">Symbol</th>
                      <th className="py-2.5 px-3">Exchange</th>
                      <th className="py-2.5 px-3">Side</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3">Qty</th>
                      <th className="py-2.5 px-3">Avg price</th>
                      <th className="py-2.5 px-3">LTP</th>
                      <th className="py-2.5 px-3">P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {angel.positions.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 px-3 font-bold text-white">{p.tradingSymbol}</td>
                        <td className="py-3 px-3">{p.exchange}</td>
                        <td className={`py-3 px-3 font-bold ${p.type === "BUY" ? "text-emerald-400" : "text-rose-400"}`}>{p.type}</td>
                        <td className="py-3 px-3 text-gray-400">{p.productType}</td>
                        <td className="py-3 px-3 font-bold text-white">{p.qty}</td>
                        <td className="py-3 px-3">₹{num(p.buyPrice)}</td>
                        <td className="py-3 px-3 font-bold text-white">₹{num(p.ltp)}</td>
                        <td className={`py-3 px-3 font-bold ${pnlClass(p.pnl)}`}>
                          {signed(p.pnl, "₹")} ({signed(p.pnlPercent)}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Orders */}
          <div className={`${card} p-6 space-y-4`}>
            <h3 className="text-lg font-black text-white flex items-center gap-2 border-b border-gray-800 pb-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              {angel?.source === "broker" && !angel.needsLogin ? "Angel One order book (today)" : "Orders"}
            </h3>
            {!angel?.orders.length ? (
              <p className="text-center py-6 text-gray-500 font-mono text-xs">No orders yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs text-gray-300">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px]">
                      <th className="py-2.5 px-3">Order ID</th>
                      <th className="py-2.5 px-3">Symbol</th>
                      <th className="py-2.5 px-3">Side</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Qty</th>
                      <th className="py-2.5 px-3">Price</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {angel.orders.map((o) => (
                      <tr key={o.orderId}>
                        <td className="py-2.5 px-3 text-gray-400">{o.orderId}</td>
                        <td className="py-2.5 px-3 font-bold text-white">{o.symbol}</td>
                        <td className={`py-2.5 px-3 font-bold ${o.type === "BUY" ? "text-emerald-400" : "text-rose-400"}`}>{o.type}</td>
                        <td className="py-2.5 px-3 text-gray-400">{o.productType}</td>
                        <td className="py-2.5 px-3 text-gray-400">{o.orderType}</td>
                        <td className="py-2.5 px-3">{o.qty}</td>
                        <td className="py-2.5 px-3">₹{num(o.price)}</td>
                        <td className="py-2.5 px-3">{o.status}</td>
                        <td className="py-2.5 px-3 text-gray-400">{fmtTime(o.timestamp)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= WEBHOOKS ================= */}
      {selectedExchange === "webhook" && (
        <div className={`${card} p-6 space-y-5`}>
          <div className="flex items-center gap-3 border-b border-gray-800 pb-4">
            <div className="p-3 bg-cyan-500/20 text-cyan-400 rounded-xl">
              <Send className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">TradingView webhooks</h3>
              <p className="text-xs text-gray-400">
                Alerts place orders in the server's current mode, with the same risk limits and kill switch as this page.
              </p>
            </div>
            <span
              className={`ml-auto text-[10px] font-black px-2.5 py-1 rounded-full border ${
                trading?.webhookTradingEnabled ? "text-emerald-300 border-emerald-500/40 bg-emerald-500/10" : "text-gray-400 border-gray-700"
              }`}
            >
              {trading?.webhookTradingEnabled ? "ENABLED" : "DISABLED"}
            </span>
          </div>

          {!trading?.webhookTradingEnabled && (
            <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/40 rounded-xl p-3">
              Webhooks are off. To turn them on, set WEBHOOK_TRADING_ENABLED=true and a long random WEBHOOK_SECRET on the server, then restart.
            </p>
          )}

          {[
            {
              key: "binance",
              title: "Binance futures",
              url: `${window.location.origin}/api/webhooks/binance`,
              payload: { secret: "<your WEBHOOK_SECRET>", ticker: "{{ticker}}", action: "{{strategy.order.action}}", quantity: 0.001, leverage: 1, stopLoss: 0, takeProfit: 0 },
            },
            {
              key: "angel",
              title: "Angel One",
              url: `${window.location.origin}/api/webhooks/angelone`,
              payload: {
                secret: "<your WEBHOOK_SECRET>",
                ticker: "RELIANCE-EQ",
                exchange: "NSE",
                action: "{{strategy.order.action}}",
                qty: 1,
                stopLoss: 0,
                productType: "INTRADAY",
                orderType: "MARKET",
              },
            },
          ].map((w) => {
            const json = JSON.stringify(w.payload, null, 2);
            return (
              <div key={w.key} className="space-y-2">
                <h4 className="text-sm font-bold text-white">{w.title}</h4>
                <div className="bg-gray-950 border border-gray-800 p-3 rounded-xl text-xs font-mono text-cyan-300 select-all">{w.url}</div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-400 text-xs">Alert message JSON</span>
                  <button onClick={() => copy(w.key, json)} className="text-xs text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer">
                    {copied === w.key ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied === w.key ? "Copied" : "Copy JSON"}
                  </button>
                </div>
                <pre className="bg-gray-950 border border-gray-800 p-4 rounded-xl text-xs font-mono text-gray-300 overflow-x-auto">{json}</pre>
              </div>
            );
          })}
        </div>
      )}

      <ActivityLog />

      {/* ================= ANGEL ONE LOGIN ================= */}
      {angelLoginOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleAngelLogin} className="bg-[#0e121b] border border-gray-800 max-w-sm w-full rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" /> Connect Angel One
              </h3>
              <button type="button" onClick={() => setAngelLoginOpen(false)} aria-label="Close" className="text-gray-400 hover:text-white cursor-pointer">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-gray-400">
              {angel?.session.autoLogin
                ? "Auto-login is configured on the server: leave the code empty to sign in with the stored TOTP secret."
                : "Client code and API key come from the server. Enter today's authenticator code."}
            </p>
            {angel?.session.autoLoginError && (
              <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">Last auto-login failed: {angel.session.autoLoginError}</p>
            )}
            {!angel?.pinConfigured && (
              <div className="text-xs">
                <label className="text-gray-400 block mb-1">Angel One PIN</label>
                <input
                  type="password"
                  autoComplete="off"
                  required
                  value={angelPin}
                  onChange={(e) => setAngelPin(e.target.value)}
                  className={input}
                />
              </div>
            )}
            <div className="text-xs">
              <label className="text-gray-400 block mb-1">TOTP (6 digits){angel?.session.autoLogin ? " — optional" : ""}</label>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                required={!angel?.session.autoLogin}
                pattern="\d{6}"
                maxLength={6}
                value={angelTotp}
                onChange={(e) => setAngelTotp(e.target.value.replace(/\D/g, ""))}
                className={`${input} tracking-[0.4em] text-center`}
              />
            </div>
            <button
              type="submit"
              disabled={busy === "angel-login"}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {busy === "angel-login" && <RefreshCw className="w-4 h-4 animate-spin" />}
              Connect
            </button>
          </form>
        </div>
      )}

      {/* ================= LIVE ORDER CONFIRMATION ================= */}
      {pendingLive && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0e121b] border-2 border-red-500/60 max-w-lg w-full rounded-2xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-start gap-3 border-b border-gray-800 pb-4">
              <div className="p-3 bg-red-500/20 text-red-400 rounded-xl">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">Confirm LIVE order</h3>
                <p className="text-xs text-red-400 font-semibold mt-0.5">This sends a real order to your broker account.</p>
              </div>
            </div>
            <dl className="bg-gray-950 border border-gray-800 rounded-xl p-4 space-y-2 text-xs font-mono">
              {[
                ["Broker", pendingLive.broker],
                ["Symbol", pendingLive.ticker],
                ["Side", pendingLive.action],
                ["Quantity", pendingLive.qty],
                ["Price", pendingLive.price],
                ["Order value", pendingLive.notional],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-b border-gray-900 pb-1.5 last:border-0">
                  <dt className="text-gray-400">{k}</dt>
                  <dd className="text-white font-bold text-right">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-[11px] text-gray-400">
              The server checks your per-order and daily-loss limits before sending. Any stop-loss is placed right after the entry fills;
              if the broker rejects it, the position is exited at market.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPendingLive(null)}
                className="py-2.5 bg-gray-900 hover:bg-gray-800 text-gray-300 font-bold rounded-xl text-xs border border-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => pendingLive.run()}
                className="py-2.5 bg-red-600 hover:bg-red-500 text-white font-black rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Zap className="w-4 h-4" /> Confirm LIVE order
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
