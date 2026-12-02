import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Octagon, RefreshCw } from "lucide-react";
import { api, errorMessage, type OrderResult, type TradingMode } from "../lib/api";
import { useTradingState } from "../lib/tradingState";
import { fixed, num, priceDigits, shortTime, signed, toneOf } from "../lib/format";
import { ActivityLog } from "./ActivityLog";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  KeyValues,
  Notice,
  PageHeader,
  Panel,
  Segmented,
  Select,
  Stat,
  StatStrip,
  StatusDot,
  TableWrap,
  Tabs,
  Tooltip,
  useConfirm,
} from "./ui";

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

const MODE_LABEL: Record<TradingMode, string> = {
  SIMULATION: "Paper trading",
  TESTNET: "Binance testnet",
  LIVE: "Live, real money",
};
const MODE_SHORT: Record<TradingMode, string> = { SIMULATION: "paper", TESTNET: "testnet", LIVE: "live" };

const BINANCE_PAIRS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"];
const LEVERAGES = [1, 2, 3, 5, 10, 20];

/** A number input where 0 means "not set" and shows as empty. */
const optionalNumber = (v: number) => (v ? v : "");
const parseNum = (s: string) => (s === "" ? 0 : Number(s));

const SideToggle: React.FC<{ value: "BUY" | "SELL"; onChange: (v: "BUY" | "SELL") => void }> = ({ value, onChange }) => (
  <div role="radiogroup" aria-label="Side" className="grid grid-cols-2 gap-1 rounded-md bg-hover p-1">
    {(["BUY", "SELL"] as const).map((s) => {
      const active = value === s;
      return (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={active}
          onClick={() => onChange(s)}
          className={`h-9 rounded-[5px] text-sm font-semibold transition-colors duration-100 ${
            active ? (s === "BUY" ? "bg-up text-white" : "bg-down text-white") : "text-ink-2 hover:text-ink"
          }`}
        >
          {s === "BUY" ? "Buy / long" : "Sell / short"}
        </button>
      );
    })}
  </div>
);

/** Warns when a stop-loss sits on the wrong side of the reference price. Display only: the server has the final say. */
function stopError(side: "BUY" | "SELL", stop: number, ref: number, required: boolean): string | undefined {
  if (!stop) return required ? "Required in this mode." : undefined;
  if (!ref) return undefined;
  if (side === "BUY" && stop >= ref) return `For a buy, the stop must be below ${num(ref, 6)}.`;
  if (side === "SELL" && stop <= ref) return `For a sell, the stop must be above ${num(ref, 6)}.`;
  return undefined;
}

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
  const confirm = useConfirm();
  const { trading, error: tradingError, refresh: refreshTrading, setTrading } = useTradingState();

  const [binance, setBinance] = useState<BinanceOverview | null>(null);
  const [angel, setAngel] = useState<AngelOverview | null>(null);
  const [loadErrors, setLoadErrors] = useState<{ binance?: string; angel?: string }>({});
  const [banner, setBanner] = useState<{ kind: "error" | "warning"; text: string } | null>(null);
  const [selectedExchange, setSelectedExchange] = useState<"binance" | "angelone" | "webhook">(isCryptoSymbol(initialSymbol) ? "binance" : "angelone");
  const [pendingLive, setPendingLive] = useState<PendingLiveOrder | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // which action is in flight
  const [refreshing, setRefreshing] = useState(false);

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
  const [hitIndex, setHitIndex] = useState(-1);

  // Angel One login
  const [angelLoginOpen, setAngelLoginOpen] = useState(false);
  const [angelTotp, setAngelTotp] = useState("");
  const [angelPin, setAngelPin] = useState("");

  const [copied, setCopied] = useState<string | null>(null);
  const [binInfo, setBinInfo] = useState<SymbolInfo | null>(null);
  const [binLookupFailed, setBinLookupFailed] = useState(false);

  // Binance rules and mark price for the selected pair, so the pad shows valid steps before submitting.
  useEffect(() => {
    if (!/^[A-Z0-9]{5,20}$/.test(binSymbol)) {
      setBinInfo(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      api<SymbolInfo>(`/api/binance/symbol/${binSymbol}`)
        .then((d) => {
          if (cancelled) return;
          setBinInfo(d);
          setBinLookupFailed(false);
        })
        .catch(() => {
          if (cancelled) return;
          setBinInfo(null);
          setBinLookupFailed(true);
        });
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
          setHitIndex(-1);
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
    setRefreshing(true);
    const [, b, a] = await Promise.allSettled([refreshTrading(), api<BinanceOverview>("/api/binance/overview"), api<AngelOverview>("/api/angelone/overview")]);
    if (b.status === "fulfilled") setBinance(b.value);
    if (a.status === "fulfilled") setAngel(a.value);
    setLoadErrors({
      binance: b.status === "rejected" ? errorMessage(b.reason) : undefined,
      angel: a.status === "rejected" ? errorMessage(a.reason) : undefined,
    });
    setRefreshing(false);
  }, [refreshTrading]);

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

  const changeMode = async (next: TradingMode) => {
    if (next === mode) return;
    if (
      next === "LIVE" &&
      !(await confirm({
        title: "Switch to live trading?",
        body: "Orders will use real money on Binance mainnet and Angel One, including orders from webhooks.",
        confirmLabel: "Switch to live",
        tone: "danger",
      }))
    )
      return;
    run("mode", async () => {
      const state = await api<NonNullable<typeof trading>>("/api/trading/mode", { body: { mode: next } });
      setTrading(state);
      return { message: `Mode switched to ${MODE_LABEL[next].toLowerCase()}` };
    });
  };

  // No confirmation: this is the emergency brake and must take one click.
  const toggleKillSwitch = () => {
    const activate = !trading?.killSwitch.active;
    run("kill", async () => {
      const state = await api<NonNullable<typeof trading>>("/api/trading/kill-switch", {
        body: { active: activate, reason: activate ? "Activated from dashboard" : undefined },
      });
      setTrading(state);
      return { message: activate ? "Kill switch on. New orders are blocked." : "Kill switch off. Trading re-enabled." };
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

  const handleBinanceOrder = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isLive) return submitBinance(false);
    setPendingLive({
      broker: "Binance USDT-M futures, mainnet",
      ticker: binSymbol,
      action: `${binSide} · ${binLeverage}x${binStopLoss ? ` · SL ${binStopLoss}` : ""}${binTakeProfit ? ` · TP ${binTakeProfit}` : ""}`,
      qty: String(binQty),
      price: binOrderType === "LIMIT" ? `${num(binPrice, 8)} USDT` : "Market",
      notional: binOrderType === "LIMIT" ? `≈ ${num(binPrice * binQty)} USDT` : "Market price at execution",
      run: () => submitBinance(true),
    });
  };

  const closeBinancePosition = async (pos: BinancePosition) => {
    if (
      isLive &&
      !(await confirm({
        title: `Close ${pos.pair}?`,
        body: `Closes ${pos.side.toLowerCase()} ${pos.size} ${pos.symbol} at market on Binance mainnet.`,
        confirmLabel: "Close at market",
        tone: "danger",
      }))
    )
      return;
    run(`close-${pos.id}`, () => api("/api/binance/close-position", { body: { positionId: pos.id, expectedMode: mode } }));
  };

  const closeAllBinance = async () => {
    if (
      !(await confirm({
        title: "Close all Binance positions?",
        body: `Every open position is closed at market${isLive ? " on mainnet, with real money" : ""}.`,
        confirmLabel: "Close all at market",
        tone: "danger",
      }))
    )
      return;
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

  const handleAngelOrder = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isLive) return submitAngel(false);
    setPendingLive({
      broker: "Angel One SmartAPI, live",
      ticker: `${angelSymbol} (${angelExchange})`,
      action: `${angelSide} · ${angelProductType}${angelStopLoss ? ` · stop ₹${num(angelStopLoss)}` : ""}`,
      qty: String(angelQty),
      price: angelOrderType === "LIMIT" ? `₹${num(angelPrice)}` : "Market",
      notional: angelOrderType === "LIMIT" ? `≈ ₹${num(angelPrice * angelQty)}` : "Market price at execution",
      run: () => submitAngel(true),
    });
  };

  const squareOffAngel = async () => {
    if (
      !(await confirm({
        title: "Square off all Angel One positions?",
        body: `Every open position is exited at market${isLive ? ", live with real money" : ""}.`,
        confirmLabel: "Square off all",
        tone: "danger",
      }))
    )
      return;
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
  const brokerNeedsStop = Boolean(trading?.requireStopLoss) && mode !== "SIMULATION";
  const binRef = binOrderType === "LIMIT" && binPrice ? binPrice : binInfo?.markPrice ?? 0;
  const binStopErr = stopError(binSide, binStopLoss, binRef, brokerNeedsStop);
  const binTpErr =
    binTakeProfit && binRef && ((binSide === "BUY" && binTakeProfit <= binRef) || (binSide === "SELL" && binTakeProfit >= binRef))
      ? `For a ${binSide === "BUY" ? "buy" : "sell"}, take profit must be ${binSide === "BUY" ? "above" : "below"} ${num(binRef, 6)}.`
      : undefined;
  const angelStopErr = stopError(angelSide, angelStopLoss, angelOrderType === "LIMIT" ? angelPrice : 0, Boolean(trading?.requireStopLoss) && isLive);
  const angelLotErr = angelInstrument && angelQty % angelInstrument.lotSize !== 0 ? `Must be a multiple of the lot size (${angelInstrument.lotSize}).` : undefined;
  const binDigits = binInfo ? (binInfo.rules.tickSize.split(".")[1] ?? "").replace(/0+$/, "").length : 2;
  const binNotional = binQty > 0 && binInfo ? binQty * (binOrderType === "LIMIT" && binPrice ? binPrice : binInfo.markPrice) : 0;

  const modeOptions = (["SIMULATION", "TESTNET", "LIVE"] as TradingMode[]).map((m) => {
    const disabledReason =
      m === "LIVE" && !trading?.liveTradingEnabled
        ? "Live trading is disabled on the server (LIVE_TRADING_ENABLED=false)"
        : m === "TESTNET" && !trading?.brokers.binance.testnetConfigured
        ? "Binance testnet keys are not configured on the server"
        : undefined;
    return {
      value: m,
      label: m === "SIMULATION" ? "Paper" : m === "TESTNET" ? "Testnet" : "Live",
      disabled: Boolean(disabledReason) || busy === "mode" || !trading,
      title: disabledReason,
    };
  });

  const orderButtonLabel = (side: "BUY" | "SELL", qty: number, symbol: string) =>
    killOn ? "Kill switch is on" : `${side === "BUY" ? "Buy" : "Sell"} ${qty} ${symbol || "…"} · ${MODE_SHORT[mode]}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trade"
        meta={
          trading && (
            <Badge tone={mode === "LIVE" ? "live" : mode === "TESTNET" ? "warn" : "neutral"} dot>
              {MODE_LABEL[mode]}
            </Badge>
          )
        }
        description="The trading mode is set on the server and applies to every order, including webhooks."
        actions={
          <>
            <Segmented
              label="Trading mode"
              value={mode}
              onChange={changeMode}
              options={modeOptions}
              activeClassName={(m) => (m === "LIVE" ? "bg-live text-white" : m === "TESTNET" ? "bg-warn text-[#1a1203]" : undefined)}
            />
            <Button
              variant={killOn ? "danger" : "danger-soft"}
              onClick={toggleKillSwitch}
              loading={busy === "kill"}
              disabled={!trading}
              icon={<Octagon className="size-4" />}
            >
              {killOn ? "Turn off kill switch" : "Kill switch"}
            </Button>
          </>
        }
      />

      {/* Risk limits */}
      {limits && (
        <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm">
          {(
            [
              ["Max order", `${num(limits.maxOrderNotional.USDT)} USDT / ₹${num(limits.maxOrderNotional.INR)}`],
              ["Daily loss stop", `${num(limits.maxDailyLoss.USDT)} USDT / ₹${num(limits.maxDailyLoss.INR)}`],
              ["Max leverage", `${limits.maxLeverage}x`],
              ["Stop-loss", trading?.requireStopLoss ? "Required on broker orders" : "Optional"],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-2">
              <dt className="text-ink-3">{k}</dt>
              <dd className="num font-medium text-ink">{v}</dd>
            </div>
          ))}
          <div className="ml-auto flex items-center gap-2">
            {trading?.alertsConfigured ? (
              <Button size="sm" variant="ghost" loading={busy === "alert-test"} onClick={() => run("alert-test", () => api("/api/alerts/test", { body: {} }))}>
                Send test alert
              </Button>
            ) : (
              <span className="text-xs text-ink-3" title="Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID on the server">
                Telegram alerts off
              </span>
            )}
          </div>
        </dl>
      )}

      {banner && (
        <Notice ref={bannerRef} tone={banner.kind} title={banner.kind === "error" ? "The broker or server refused that" : "Done, with warnings"} onDismiss={() => setBanner(null)}>
          {banner.text}
        </Notice>
      )}
      {tradingError && <Notice tone="error">Couldn’t load the trading state: {tradingError}</Notice>}

      <Tabs
        label="Broker"
        value={selectedExchange}
        onChange={setSelectedExchange}
        tabs={[
          { value: "binance", label: "Binance futures", badge: binance?.positions.length ? <Badge>{binance.positions.length}</Badge> : undefined },
          { value: "angelone", label: "Angel One", badge: angel?.positions.length ? <Badge>{angel.positions.length}</Badge> : undefined },
          { value: "webhook", label: "Webhooks" },
        ]}
        trailing={
          <IconButton size="sm" label="Refresh balances and positions" onClick={() => refreshAll()} disabled={refreshing}>
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
          </IconButton>
        }
      />

      {/* ================= BINANCE ================= */}
      {selectedExchange === "binance" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-2">
              {!binance
                ? "Loading Binance account…"
                : binance.source === "paper"
                ? "Paper book: fills use real Binance mark prices. No order reaches Binance."
                : binance.network === "TESTNET"
                ? "Connected to the Binance futures testnet with testnet keys."
                : "Connected to Binance mainnet. Orders use real money."}
            </p>
            <div className="flex items-center gap-4 text-xs text-ink-3">
              <span className="flex items-center gap-1.5">
                <StatusDot on={Boolean(trading?.brokers.binance.mainnetConfigured)} /> Mainnet keys {trading?.brokers.binance.mainnetConfigured ? "set" : "not set"}
              </span>
              <span className="flex items-center gap-1.5">
                <StatusDot on={Boolean(trading?.brokers.binance.testnetConfigured)} /> Testnet keys {trading?.brokers.binance.testnetConfigured ? "set" : "not set"}
              </span>
            </div>
          </div>

          {loadErrors.binance ? (
            <Notice tone="error" title="Couldn’t load Binance data">
              {loadErrors.binance}
            </Notice>
          ) : (
            <StatStrip>
              <Stat loading={!binance} label="Wallet balance" value={`${num(binance?.account.totalWalletBalance)} USDT`} />
              <Stat loading={!binance} label="Available margin" value={`${num(binance?.account.availableBalance)} USDT`} />
              <Stat
                loading={!binance}
                label="Unrealized P&L"
                value={`${signed(binance?.account.totalUnrealizedPnl ?? 0)} USDT`}
                tone={toneOf(binance?.account.totalUnrealizedPnl ?? 0)}
              />
              <Stat loading={!binance} label="Margin ratio" value={`${num(binance?.account.marginRatio)}%`} />
            </StatStrip>
          )}

          <div className="grid items-start gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
            {/* Order ticket */}
            <Panel as="form" onSubmit={handleBinanceOrder} title="Order ticket" description="USDT-M perpetual futures" className="xl:sticky xl:top-32">
              <div className="grid gap-4 md:max-xl:grid-cols-2 md:max-xl:gap-x-8">
              <div className="space-y-4">
                <SideToggle value={binSide} onChange={setBinSide} />

                <Field
                  label="Pair"
                  aside={binInfo ? `Mark ${num(binInfo.markPrice, binDigits)}` : undefined}
                  hint={
                    binInfo
                      ? `Qty step ${binOrderType === "MARKET" ? binInfo.rules.marketStepSize : binInfo.rules.stepSize} · tick ${binInfo.rules.tickSize} · min order ${binInfo.rules.minNotional} USDT`
                      : /^[A-Z0-9]{5,20}$/.test(binSymbol)
                      ? binLookupFailed
                        ? "Binance doesn’t list this pair, or couldn’t be reached."
                        : "Looking up the pair…"
                      : "Enter a USDT-M symbol, e.g. BTCUSDT."
                  }
                >
                  {(p) => (
                    <>
                      <Input {...p} value={binSymbol} autoComplete="off" spellCheck={false} onChange={(e) => setBinSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
                      <div className="mt-2 flex flex-wrap gap-1">
                        {BINANCE_PAIRS.map((pair) => (
                          <button
                            key={pair}
                            type="button"
                            onClick={() => setBinSymbol(pair)}
                            aria-pressed={binSymbol === pair}
                            className={`h-6 rounded px-2 text-xs font-medium transition-colors ${
                              binSymbol === pair ? "bg-ink text-ink-inverse" : "bg-hover text-ink-2 hover:text-ink"
                            }`}
                          >
                            {pair.replace("USDT", "")}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </Field>

                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <p className="mb-1.5 text-xs font-medium text-ink-2">Leverage</p>
                    <Segmented
                      label="Leverage"
                      className="flex w-full [&>button]:flex-1"
                      value={String(binLeverage)}
                      onChange={(v) => setBinLeverage(Number(v))}
                      options={LEVERAGES.map((lev) => {
                        const overLimit = Boolean(limits && lev > limits.maxLeverage);
                        return { value: String(lev), label: `${lev}x`, disabled: overLimit, title: overLimit ? `Above your MAX_LEVERAGE (${limits?.maxLeverage}x)` : undefined };
                      })}
                    />
                  </div>
                  <div className="col-span-2">
                    <p className="mb-1.5 text-xs font-medium text-ink-2">Order type</p>
                    <Segmented
                      label="Order type"
                      className="flex w-full [&>button]:flex-1"
                      value={binOrderType}
                      onChange={setBinOrderType}
                      options={[
                        { value: "MARKET", label: "Market" },
                        { value: "LIMIT", label: "Limit" },
                      ]}
                    />
                  </div>
                </div>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Quantity" className={binOrderType === "LIMIT" ? "" : "col-span-2"}>
                    {(p) => <Input {...p} type="number" min={0} step="any" value={binQty} onChange={(e) => setBinQty(Number(e.target.value))} suffix={binSymbol.replace("USDT", "")} />}
                  </Field>
                  {binOrderType === "LIMIT" && (
                    <Field label="Limit price">
                      {(p) => <Input {...p} type="number" min={0} step="any" placeholder="0" value={optionalNumber(binPrice)} onChange={(e) => setBinPrice(parseNum(e.target.value))} suffix="USDT" />}
                    </Field>
                  )}
                  <Field label="Stop loss" error={binStopErr}>
                    {(p) => <Input {...p} type="number" min={0} step="any" placeholder="None" value={optionalNumber(binStopLoss)} onChange={(e) => setBinStopLoss(parseNum(e.target.value))} />}
                  </Field>
                  <Field label="Take profit" error={binTpErr}>
                    {(p) => <Input {...p} type="number" min={0} step="any" placeholder="None" value={optionalNumber(binTakeProfit)} onChange={(e) => setBinTakeProfit(parseNum(e.target.value))} />}
                  </Field>
                </div>

                <p className="text-xs leading-relaxed text-ink-3">
                  In testnet and live mode, both are placed on Binance as close-position orders right after a market entry fills
                  {trading?.requireStopLoss ? "; a stop-loss is required" : ""}. If Binance rejects the stop-loss, the position is closed immediately.
                </p>

                <div className="space-y-2 border-t border-line pt-4">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-ink-3">Order value</span>
                    <span className="num font-medium text-ink">{binNotional ? `≈ ${num(binNotional)} USDT` : "—"}</span>
                  </div>
                  <Button type="submit" size="lg" block variant={binSide === "BUY" ? "buy" : "sell"} loading={busy === "bin-order"} disabled={killOn || !trading}>
                    {orderButtonLabel(binSide, binQty, binSymbol)}
                  </Button>
                  {isLive && !killOn && <p className="text-center text-xs text-live">You’ll confirm before anything is sent.</p>}
                </div>
              </div>
              </div>
            </Panel>

            <div className="min-w-0 space-y-5">
              <Panel
                flush
                title={`Open positions${binance?.source === "paper" ? " (paper)" : ""}`}
                actions={
                  <Button size="sm" variant="danger-soft" onClick={closeAllBinance} loading={busy === "bin-close-all"} disabled={!binance?.positions.length}>
                    Close all
                  </Button>
                }
              >
                {!binance?.positions.length ? (
                  <EmptyState compact title="No open positions">
                    Positions you open from the ticket appear here with live P&amp;L.
                  </EmptyState>
                ) : (
                  <TableWrap>
                    <table className="tv-table">
                      <thead>
                        <tr>
                          <th>Contract</th>
                          <th>Side</th>
                          <th className="is-num">Size</th>
                          <th className="is-num">Entry</th>
                          <th className="is-num">Mark</th>
                          <th className="is-num">Liq. price</th>
                          <th className="is-num">Margin</th>
                          <th className="is-num">Unrealized P&amp;L</th>
                          <th className="is-sticky text-right">
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {binance.positions.map((pos) => (
                          <tr key={pos.id}>
                            <td>
                              <span className="font-medium text-ink">{pos.pair}</span> <span className="ml-1 text-xs text-ink-3">{pos.leverage}x</span>
                            </td>
                            <td>
                              <Badge tone={pos.side === "LONG" ? "up" : "down"}>{pos.side === "LONG" ? "Long" : "Short"}</Badge>
                            </td>
                            <td className="is-num text-ink">{pos.size}</td>
                            <td className="is-num">{fixed(pos.entryPrice, priceDigits(pos.entryPrice))}</td>
                            <td className="is-num text-ink">{fixed(pos.markPrice, priceDigits(pos.markPrice))}</td>
                            <td className="is-num">{pos.liqPrice ? fixed(pos.liqPrice, priceDigits(pos.liqPrice)) : "—"}</td>
                            <td className="is-num">{num(pos.margin)} USDT</td>
                            <td className={`is-num font-medium ${toneOf(pos.pnl)}`}>
                              {signed(pos.pnl)} <span className="text-xs">({signed(pos.pnlPercent)}%)</span>
                            </td>
                            <td className="is-sticky text-right">
                              <Button size="sm" variant="danger-soft" onClick={() => closeBinancePosition(pos)} loading={busy === `close-${pos.id}`}>
                                Close
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </Panel>

              <Panel flush title="Orders placed through TradeVisor" description="In this mode, since the server started">
                {!binance?.orders.length ? (
                  <EmptyState compact title="No orders yet" />
                ) : (
                  <TableWrap maxHeight="420px">
                    <table className="tv-table">
                      <thead className="sticky top-0 z-[1]">
                        <tr>
                          <th>Time</th>
                          <th>Symbol</th>
                          <th>Side</th>
                          <th>Type</th>
                          <th className="is-num">Qty</th>
                          <th className="is-num">Avg price</th>
                          <th>Status</th>
                          <th>Source</th>
                          <th>Order ID</th>
                        </tr>
                      </thead>
                      <tbody>
                        {binance.orders.map((o) => (
                          <tr key={o.orderId}>
                            <td>{shortTime(o.time)}</td>
                            <td className="font-medium text-ink">{o.symbol}</td>
                            <td className={o.side === "BUY" ? "text-up" : "text-down"}>{o.side === "BUY" ? "Buy" : "Sell"}</td>
                            <td>{o.type}</td>
                            <td className="is-num">{o.executedQty || o.origQty}</td>
                            <td className="is-num">{fixed(o.avgPrice || o.price, priceDigits(o.avgPrice || o.price))}</td>
                            <td>{o.status}</td>
                            <td className="text-ink-3">{o.source}</td>
                            <td className="font-mono text-xs text-ink-3">{o.orderId}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </Panel>
            </div>
          </div>
        </div>
      )}

      {/* ================= ANGEL ONE ================= */}
      {selectedExchange === "angelone" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-[70ch] text-sm text-ink-2">
              {!angel
                ? "Loading Angel One account…"
                : angel.source === "paper"
                ? angel.note || "Paper book: no order reaches Angel One. Paper fills use the price you enter."
                : "Live: orders go to your Angel One account."}
            </p>
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-2 text-sm">
                <StatusDot on={Boolean(angel?.session.connected)} />
                <span className={angel?.session.connected ? "text-ink" : "text-ink-3"}>
                  {angel?.session.connected ? `${angel.session.clientName} (${angel.session.clientCode})` : "Not connected"}
                </span>
              </span>
              {angel?.session.connected ? (
                <Button size="sm" loading={busy === "angel-logout"} onClick={() => run("angel-logout", () => api("/api/angelone/logout", { body: {} }))}>
                  Disconnect
                </Button>
              ) : (
                <Tooltip align="end" side="bottom" content={angel && !angel.configured ? "Set ANGEL_CLIENT_CODE and ANGEL_API_KEY on the server" : undefined}>
                  <Button size="sm" variant="primary" onClick={() => setAngelLoginOpen(true)} disabled={!angel?.configured}>
                    {angel?.session.autoLogin ? "Connect" : "Connect with TOTP"}
                  </Button>
                </Tooltip>
              )}
            </div>
          </div>

          {loadErrors.angel ? (
            <Notice tone="error" title="Couldn’t load Angel One data">
              {loadErrors.angel}
            </Notice>
          ) : angel?.needsLogin ? (
            <Notice tone="warning" title="Connect Angel One to trade" action={<Button size="sm" onClick={() => setAngelLoginOpen(true)}>Connect</Button>}>
              Live mode needs today’s session to show funds and positions and to place orders.
            </Notice>
          ) : (
            <StatStrip>
              <Stat loading={!angel} label="Available cash" value={`₹${num(angel?.funds?.availableCash)}`} />
              <Stat loading={!angel} label="Used margin" value={`₹${num(angel?.funds?.usedMargin)}`} />
              <Stat loading={!angel} label="Net balance" value={`₹${num(angel?.funds?.totalBalance)}`} />
              <Stat loading={!angel} label="Today’s P&L" value={signed(angel?.funds?.todaysPnl ?? 0, "₹")} tone={toneOf(angel?.funds?.todaysPnl ?? 0)} />
            </StatStrip>
          )}

          <div className="grid items-start gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
            <Panel as="form" onSubmit={handleAngelOrder} title="Order ticket" description="NSE, BSE, F&O and MCX" className="xl:sticky xl:top-32">
              <div className="grid gap-4 md:max-xl:grid-cols-2 md:max-xl:gap-x-8">
              <div className="space-y-4">
                <SideToggle value={angelSide} onChange={setAngelSide} />

                <Field label="Exchange">
                  {(p) => (
                    <Select
                      {...p}
                      value={angelExchange}
                      onChange={(e) => {
                        setAngelExchange(e.target.value);
                        setAngelInstrument(null);
                      }}
                    >
                      <option value="NSE">NSE equity</option>
                      <option value="BSE">BSE equity</option>
                      <option value="NFO">NFO (NSE F&amp;O)</option>
                      <option value="BFO">BFO (BSE F&amp;O)</option>
                      <option value="MCX">MCX commodities</option>
                    </Select>
                  )}
                </Field>

                <Field
                  label="Instrument"
                  error={angelSearchError ?? undefined}
                  hint={
                    angelInstrument
                      ? `Token ${angelInstrument.token} · lot ${angelInstrument.lotSize} · tick ₹${angelInstrument.tickSize}${angelInstrument.expiry ? ` · expires ${angelInstrument.expiry}` : ""}`
                      : "Pick a contract from the list so the token, lot size and tick size are known."
                  }
                >
                  {(p) => (
                    <div className="relative">
                      <Input
                        {...p}
                        role="combobox"
                        aria-expanded={angelHits.length > 0}
                        aria-controls="angel-hits"
                        aria-activedescendant={hitIndex >= 0 ? `angel-hit-${hitIndex}` : undefined}
                        value={angelSymbol}
                        onChange={(e) => {
                          setAngelSymbol(e.target.value.toUpperCase());
                          setAngelInstrument(null);
                        }}
                        onKeyDown={(e) => {
                          if (!angelHits.length) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setHitIndex((i) => Math.min(angelHits.length - 1, i + 1));
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setHitIndex((i) => Math.max(0, i - 1));
                          } else if (e.key === "Enter" && hitIndex >= 0) {
                            e.preventDefault();
                            pickInstrument(angelHits[hitIndex]);
                          } else if (e.key === "Escape") {
                            setAngelHits([]);
                          }
                        }}
                        placeholder="Search, e.g. RELIANCE or NIFTY 26000 CE"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      {angelHits.length > 0 && (
                        <ul id="angel-hits" role="listbox" aria-label="Matching instruments" className="tv-scroll tv-pop-in absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-line bg-raised py-1 shadow-pop">
                          {angelHits.map((h, i) => (
                            <li key={`${h.exchange}-${h.token}`} id={`angel-hit-${i}`} role="option" aria-selected={i === hitIndex}>
                              <button
                                type="button"
                                onClick={() => pickInstrument(h)}
                                onMouseEnter={() => setHitIndex(i)}
                                className={`flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm ${i === hitIndex ? "bg-hover" : ""}`}
                              >
                                <span className="font-medium text-ink">{h.symbol}</span>
                                <span className="num shrink-0 text-xs text-ink-3">
                                  {h.exchange} · lot {h.lotSize}
                                  {h.expiry ? ` · ${h.expiry}` : ""}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </Field>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Product">
                    {(p) => (
                      <Select {...p} value={angelProductType} onChange={(e) => setAngelProductType(e.target.value)}>
                        <option value="INTRADAY">Intraday (MIS)</option>
                        <option value="DELIVERY">Delivery (CNC)</option>
                        <option value="CARRYFORWARD">Carry forward (NRML)</option>
                      </Select>
                    )}
                  </Field>
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-ink-2">Order type</p>
                    <Segmented
                      label="Order type"
                      className="flex w-full [&>button]:flex-1"
                      value={angelOrderType}
                      onChange={setAngelOrderType}
                      options={[
                        { value: "LIMIT", label: "Limit" },
                        { value: "MARKET", label: "Market" },
                      ]}
                    />
                  </div>
                  <Field label="Quantity" hint={angelInstrument ? undefined : "Units; for F&O, lots × lot size"} error={angelLotErr}>
                    {(p) => <Input {...p} type="number" min={1} step={1} value={angelQty} onChange={(e) => setAngelQty(Number(e.target.value))} />}
                  </Field>
                  <Field label="Price">
                    {(p) => (
                      <Input {...p} type="number" min={0} step={angelInstrument?.tickSize || 0.05} placeholder="0" value={optionalNumber(angelPrice)} onChange={(e) => setAngelPrice(parseNum(e.target.value))} suffix="₹" />
                    )}
                  </Field>
                  <Field label="Stop-loss trigger" error={angelStopErr} className="col-span-2">
                    {(p) => (
                      <Input
                        {...p}
                        type="number"
                        min={0}
                        step={angelInstrument?.tickSize || 0.05}
                        placeholder="None"
                        value={optionalNumber(angelStopLoss)}
                        onChange={(e) => setAngelStopLoss(parseNum(e.target.value))}
                        suffix="₹"
                      />
                    )}
                  </Field>
                </div>

                <p className="text-xs leading-relaxed text-ink-3">
                  Paper orders fill at the price you enter. In live mode the stop-loss is placed as a STOPLOSS_LIMIT order once the entry is confirmed filled
                  {trading?.requireStopLoss ? " and is required" : ""}. Take-profit isn’t offered for Angel One: without OCO orders a leftover exit could open a new position.
                </p>

                <div className="space-y-2 border-t border-line pt-4">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-ink-3">Order value</span>
                    <span className="num font-medium text-ink">{angelOrderType === "LIMIT" && angelPrice ? `≈ ₹${num(angelPrice * angelQty)}` : "Market price"}</span>
                  </div>
                  <Button type="submit" size="lg" block variant={angelSide === "BUY" ? "buy" : "sell"} loading={busy === "angel-order"} disabled={killOn || !trading || !angelSymbol}>
                    {orderButtonLabel(angelSide, angelQty, angelSymbol)}
                  </Button>
                  {isLive && !killOn && <p className="text-center text-xs text-live">You’ll confirm before anything is sent.</p>}
                </div>
              </div>
              </div>
            </Panel>

            <div className="min-w-0 space-y-5">
              <Panel
                flush
                title={`Open positions${angel?.source === "paper" ? " (paper)" : ""}`}
                actions={
                  <Button size="sm" variant="danger-soft" onClick={squareOffAngel} loading={busy === "angel-squareoff"} disabled={!angel?.positions.length}>
                    Square off all
                  </Button>
                }
              >
                {!angel?.positions.length ? (
                  <EmptyState compact title="No open positions">
                    Positions you open from the ticket appear here with live P&amp;L.
                  </EmptyState>
                ) : (
                  <TableWrap>
                    <table className="tv-table">
                      <thead>
                        <tr>
                          <th>Symbol</th>
                          <th>Exchange</th>
                          <th>Side</th>
                          <th>Product</th>
                          <th className="is-num">Qty</th>
                          <th className="is-num">Avg price</th>
                          <th className="is-num">LTP</th>
                          <th className="is-num">P&amp;L</th>
                        </tr>
                      </thead>
                      <tbody>
                        {angel.positions.map((p) => (
                          <tr key={p.id}>
                            <td className="font-medium text-ink">{p.tradingSymbol}</td>
                            <td>{p.exchange}</td>
                            <td>
                              <Badge tone={p.type === "BUY" ? "up" : "down"}>{p.type === "BUY" ? "Buy" : "Sell"}</Badge>
                            </td>
                            <td>{p.productType}</td>
                            <td className="is-num text-ink">{p.qty}</td>
                            <td className="is-num">₹{num(p.buyPrice)}</td>
                            <td className="is-num text-ink">₹{num(p.ltp)}</td>
                            <td className={`is-num font-medium ${toneOf(p.pnl)}`}>
                              {signed(p.pnl, "₹")} <span className="text-xs">({signed(p.pnlPercent)}%)</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </Panel>

              <Panel flush title={angel?.source === "broker" && !angel.needsLogin ? "Angel One order book (today)" : "Orders"}>
                {!angel?.orders.length ? (
                  <EmptyState compact title="No orders yet" />
                ) : (
                  <TableWrap maxHeight="420px">
                    <table className="tv-table">
                      <thead className="sticky top-0 z-[1]">
                        <tr>
                          <th>Time</th>
                          <th>Symbol</th>
                          <th>Side</th>
                          <th>Product</th>
                          <th>Type</th>
                          <th className="is-num">Qty</th>
                          <th className="is-num">Price</th>
                          <th>Status</th>
                          <th>Order ID</th>
                        </tr>
                      </thead>
                      <tbody>
                        {angel.orders.map((o) => (
                          <tr key={o.orderId}>
                            <td>{shortTime(o.timestamp)}</td>
                            <td className="font-medium text-ink">{o.symbol}</td>
                            <td className={o.type === "BUY" ? "text-up" : "text-down"}>{o.type === "BUY" ? "Buy" : o.type === "SELL" ? "Sell" : o.type}</td>
                            <td>{o.productType}</td>
                            <td>{o.orderType}</td>
                            <td className="is-num">{o.qty}</td>
                            <td className="is-num">₹{num(o.price)}</td>
                            <td>{o.status}</td>
                            <td className="font-mono text-xs text-ink-3">{o.orderId}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </Panel>
            </div>
          </div>
        </div>
      )}

      {/* ================= WEBHOOKS ================= */}
      {selectedExchange === "webhook" && (
        <Panel
          title="TradingView webhooks"
          description="Alerts place orders in the server’s current mode, with the same risk limits and kill switch as this page."
          actions={
            <Badge tone={trading?.webhookTradingEnabled ? "up" : "neutral"} dot>
              {trading?.webhookTradingEnabled ? "Enabled" : "Disabled"}
            </Badge>
          }
        >
          <div className="space-y-6">
            {!trading?.webhookTradingEnabled && (
              <Notice tone="warning" title="Webhooks are off">
                Set WEBHOOK_TRADING_ENABLED=true and a long random WEBHOOK_SECRET on the server, then restart.
              </Notice>
            )}

            <div className="grid gap-6 lg:grid-cols-2">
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
                  <div key={w.key} className="min-w-0 space-y-3">
                    <h3 className="text-sm font-semibold text-ink">{w.title}</h3>
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-ink-2">Webhook URL</p>
                      <div className="flex items-center gap-1 rounded-md border border-line bg-sunken pl-3">
                        <code className="min-w-0 flex-1 truncate py-2 font-mono text-xs text-ink">{w.url}</code>
                        <IconButton size="sm" label={copied === `${w.key}-url` ? "Copied" : "Copy URL"} onClick={() => copy(`${w.key}-url`, w.url)}>
                          {copied === `${w.key}-url` ? <Check className="size-3.5 text-up" /> : <Copy className="size-3.5" />}
                        </IconButton>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <p className="text-xs font-medium text-ink-2">Alert message</p>
                        <Button size="sm" variant="ghost" onClick={() => copy(w.key, json)} icon={copied === w.key ? <Check className="size-3.5 text-up" /> : <Copy className="size-3.5" />}>
                          {copied === w.key ? "Copied" : "Copy JSON"}
                        </Button>
                      </div>
                      <pre className="tv-scroll overflow-x-auto rounded-md border border-line bg-sunken p-3 font-mono text-xs leading-relaxed text-ink-2">{json}</pre>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>
      )}

      <ActivityLog />

      {/* ================= ANGEL ONE LOGIN ================= */}
      <Dialog
        open={angelLoginOpen}
        onClose={() => setAngelLoginOpen(false)}
        title="Connect Angel One"
        description={
          angel?.session.autoLogin
            ? "Auto-login is set up on the server. Leave the code empty to sign in with the stored TOTP secret."
            : "Client code and API key come from the server. Enter today’s authenticator code."
        }
      >
        <form onSubmit={handleAngelLogin} className="space-y-4">
          {angel?.session.autoLoginError && <Notice tone="error">Last auto-login failed: {angel.session.autoLoginError}</Notice>}
          {!angel?.pinConfigured && (
            <Field label="Angel One PIN">
              {(p) => <Input {...p} type="password" autoComplete="off" required value={angelPin} onChange={(e) => setAngelPin(e.target.value)} data-autofocus />}
            </Field>
          )}
          <Field label={`Authenticator code${angel?.session.autoLogin ? " (optional)" : ""}`} hint="6 digits from your authenticator app">
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                autoComplete="one-time-code"
                required={!angel?.session.autoLogin}
                pattern="\d{6}"
                maxLength={6}
                value={angelTotp}
                onChange={(e) => setAngelTotp(e.target.value.replace(/\D/g, ""))}
                className="h-11 text-center text-lg tracking-[0.5em]"
                data-autofocus={angel?.pinConfigured ? true : undefined}
              />
            )}
          </Field>
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button onClick={() => setAngelLoginOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy === "angel-login"}>
              Connect
            </Button>
          </div>
        </form>
      </Dialog>

      {/* ================= LIVE ORDER CONFIRMATION ================= */}
      <Dialog
        open={Boolean(pendingLive)}
        onClose={() => setPendingLive(null)}
        tone="danger"
        title="Confirm live order"
        description={<span className="font-medium text-live">This sends a real order to your broker account.</span>}
        footer={
          <>
            <Button onClick={() => setPendingLive(null)} data-autofocus>
              Cancel
            </Button>
            <Button variant="danger" disabled={busy !== null} loading={busy === "bin-order" || busy === "angel-order"} onClick={() => pendingLive?.run()}>
              Send live order
            </Button>
          </>
        }
      >
        {pendingLive && (
          <div className="space-y-4">
            <div className="rounded-lg border border-line bg-sunken px-4 py-3">
              <KeyValues
                items={[
                  ["Broker", pendingLive.broker],
                  ["Symbol", pendingLive.ticker],
                  ["Side", pendingLive.action],
                  ["Quantity", pendingLive.qty],
                  ["Price", pendingLive.price],
                  ["Order value", pendingLive.notional],
                ]}
              />
            </div>
            <p className="text-xs leading-relaxed text-ink-3">
              The server checks your per-order and daily-loss limits before sending. Any stop-loss is placed right after the entry fills; if the broker rejects it, the
              position is exited at market.
            </p>
          </div>
        )}
      </Dialog>
    </div>
  );
};
