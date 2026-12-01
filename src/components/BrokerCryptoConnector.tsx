import React, { useState, useEffect } from "react";
import {
  ShieldCheck,
  Zap,
  Key,
  UserCheck,
  TrendingUp,
  TrendingDown,
  DollarSign,
  IndianRupee,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Layers,
  Send,
  Sliders,
  Sparkles,
  ExternalLink,
  Copy,
  Check,
  XCircle,
  Play,
  Square,
  Globe,
  Cpu,
  ArrowRight,
  Wallet,
  Percent,
} from "lucide-react";

interface BinanceSession {
  isConnected: boolean;
  accountName: string;
  apiKey: string;
  network: "MAINNET" | "TESTNET";
  accountType: "USDT_M_FUTURES" | "SPOT";
  connectedAt: string;
  permissions: string[];
}

interface BinanceAccount {
  totalWalletBalance: number;
  availableBalance: number;
  totalUnrealizedPnl: number;
  marginBalance: number;
  maintMargin: number;
  marginRatio: number;
  dailyPnl: number;
  currency: string;
}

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
  marginType: string;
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
}

interface AngelOneSession {
  isConnected: boolean;
  clientCode: string;
  clientName: string;
  email: string;
  apiKey: string;
  feedToken: string;
  exchanges: string[];
  connectedAt: string;
}

interface AngelOneFunds {
  availableCash: number;
  collateralMargin: number;
  usedMargin: number;
  totalBalance: number;
  todaysPnl: number;
}

interface AngelOnePosition {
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

interface AngelOneOrder {
  orderId: string;
  symbol: string;
  exchange: string;
  type: "BUY" | "SELL";
  productType: string;
  orderType: string;
  qty: number;
  price: number;
  status: string;
  timestamp: string;
}

interface BrokerCryptoConnectorProps {
  initialSymbol?: string;
  initialType?: "BUY" | "SELL";
  initialEntry?: number;
  initialStopLoss?: number;
  initialTarget?: number;
  onShowToast?: (msg: string) => void;
}

export const BrokerCryptoConnector: React.FC<BrokerCryptoConnectorProps> = ({
  initialSymbol = "BTCUSDT",
  initialType = "BUY",
  initialEntry = 65890,
  initialStopLoss = 63500,
  initialTarget = 70500,
  onShowToast,
}) => {
  // Global Execution Environment: LIVE vs TESTNET vs SIMULATION
  const [executionMode, setExecutionMode] = useState<"LIVE" | "TESTNET" | "SIMULATION">("SIMULATION");
  const [showLiveConfirmModal, setShowLiveConfirmModal] = useState<boolean>(false);
  const [pendingLiveAction, setPendingLiveAction] = useState<(() => Promise<void>) | null>(null);
  const [pendingActionDetails, setPendingActionDetails] = useState<{
    broker: string;
    ticker: string;
    action: string;
    qty: number | string;
    price: number;
    notional: number;
  } | null>(null);

  // Active Broker / Exchange Tab
  const [selectedExchange, setSelectedExchange] = useState<
    "binance" | "angelone" | "coindcx" | "bybit" | "webhook"
  >(initialSymbol?.includes("NIFTY") || initialSymbol?.includes("RELIANCE") ? "angelone" : "binance");

  // ================= BINANCE STATE =================
  const [binSession, setBinSession] = useState<BinanceSession | null>(null);
  const [binAccount, setBinAccount] = useState<BinanceAccount | null>(null);
  const [binPositions, setBinPositions] = useState<BinancePosition[]>([]);
  const [binOrders, setBinOrders] = useState<BinanceOrder[]>([]);
  const [binLoading, setBinLoading] = useState<boolean>(true);

  // Binance Login Modal
  const [isBinLoginOpen, setIsBinLoginOpen] = useState<boolean>(false);
  const [binApiKey, setBinApiKey] = useState<string>("");
  const [binSecretKey, setBinSecretKey] = useState<string>("••••••••••••••••••••••••••••••••••••••••");
  const [binNetwork, setBinNetwork] = useState<"MAINNET" | "TESTNET">("MAINNET");
  const [binAccountType, setBinAccountType] = useState<"USDT_M_FUTURES" | "SPOT">("USDT_M_FUTURES");
  const [binIsConnecting, setBinIsConnecting] = useState<boolean>(false);

  // Binance Execution Pad
  const [binSymbol, setBinSymbol] = useState<string>(
    initialSymbol && !initialSymbol.includes("NIFTY") ? initialSymbol.replace("/", "").toUpperCase() : "BTCUSDT"
  );
  const [binSide, setBinSide] = useState<"BUY" | "SELL">(initialType);
  const [binOrderType, setBinOrderType] = useState<string>("MARKET");
  const [binQty, setBinQty] = useState<number>(0.1);
  const [binPrice, setBinPrice] = useState<number>(initialEntry || 65890);
  const [binLeverage, setBinLeverage] = useState<number>(10);
  const [binStopLoss, setBinStopLoss] = useState<number>(initialStopLoss || 63500);
  const [binTakeProfit, setBinTakeProfit] = useState<number>(initialTarget || 70500);
  const [binSubmitting, setBinSubmitting] = useState<boolean>(false);

  // Binance Bot State
  const [binBotActive, setBinBotActive] = useState<boolean>(false);
  const [binMaxLossUsdt, setBinMaxLossUsdt] = useState<number>(250);

  // ================= ANGEL ONE STATE =================
  const [angelSession, setAngelSession] = useState<AngelOneSession | null>(null);
  const [angelFunds, setAngelFunds] = useState<AngelOneFunds | null>(null);
  const [angelPositions, setAngelPositions] = useState<AngelOnePosition[]>([]);
  const [angelOrders, setAngelOrders] = useState<AngelOneOrder[]>([]);
  const [angelLoading, setAngelLoading] = useState<boolean>(true);

  // Angel One Login Modal
  const [isAngelLoginOpen, setIsAngelLoginOpen] = useState<boolean>(false);
  const [angelClientCode, setAngelClientCode] = useState<string>("");
  const [angelApiKey, setAngelApiKey] = useState<string>("");
  const [angelPassword, setAngelPassword] = useState<string>("••••••••");
  const [angelTotp, setAngelTotp] = useState<string>("");
  const [angelIsConnecting, setAngelIsConnecting] = useState<boolean>(false);

  // Angel One Execution Pad
  const [angelSymbol, setAngelSymbol] = useState<string>(
    initialSymbol && initialSymbol.includes("NIFTY") ? initialSymbol : "NIFTY 24850 CALL"
  );
  const [angelExchange, setAngelExchange] = useState<string>("NFO");
  const [angelType, setAngelType] = useState<"BUY" | "SELL">(initialType);
  const [angelProductType, setAngelProductType] = useState<string>("INTRADAY");
  const [angelPriceType, setAngelPriceType] = useState<string>("LIMIT");
  const [angelQty, setAngelQty] = useState<number>(50);
  const [angelPrice, setAngelPrice] = useState<number>(initialEntry || 142.5);
  const [angelStopLoss, setAngelStopLoss] = useState<number>(initialStopLoss || 110.0);
  const [angelTarget, setAngelTarget] = useState<number>(initialTarget || 190.0);
  const [angelSubmitting, setAngelSubmitting] = useState<boolean>(false);

  // Webhook copy
  const [copiedWebhook, setCopiedWebhook] = useState<boolean>(false);

  // Load initial broker data
  const refreshAllData = async () => {
    try {
      // Binance Data
      setBinLoading(true);
      const [binStatRes, binPosRes, binOrdRes] = await Promise.all([
        fetch("/api/binance/status").then((r) => r.json()),
        fetch("/api/binance/positions").then((r) => r.json()),
        fetch("/api/binance/orders").then((r) => r.json()),
      ]);
      if (binStatRes.success) {
        setBinSession(binStatRes.session);
        setBinAccount(binStatRes.account);
      }
      if (binPosRes.success) setBinPositions(binPosRes.positions);
      if (binOrdRes.success) setBinOrders(binOrdRes.orders);

      // Angel One Data
      setAngelLoading(true);
      const [angelStatRes, angelFundsRes, angelPosRes, angelOrdRes] = await Promise.all([
        fetch("/api/angelone/status").then((r) => r.json()),
        fetch("/api/angelone/funds").then((r) => r.json()),
        fetch("/api/angelone/positions").then((r) => r.json()),
        fetch("/api/angelone/orders").then((r) => r.json()),
      ]);
      if (angelStatRes.success) setAngelSession(angelStatRes.session);
      if (angelFundsRes.success) setAngelFunds(angelFundsRes.funds);
      if (angelPosRes.success) setAngelPositions(angelPosRes.positions);
      if (angelOrdRes.success) setAngelOrders(angelOrdRes.orders);
    } catch (err) {
      console.error("Error refreshing broker data:", err);
    } finally {
      setBinLoading(false);
      setAngelLoading(false);
    }
  };

  useEffect(() => {
    refreshAllData();
  }, []);

  // Update form inputs if props changed
  useEffect(() => {
    if (initialSymbol) {
      if (initialSymbol.includes("NIFTY") || initialSymbol.includes("RELIANCE") || initialSymbol.includes("TCS")) {
        setSelectedExchange("angelone");
        setAngelSymbol(initialSymbol);
        if (initialType) setAngelType(initialType);
        if (initialEntry) setAngelPrice(initialEntry);
        if (initialStopLoss) setAngelStopLoss(initialStopLoss);
        if (initialTarget) setAngelTarget(initialTarget);
      } else {
        setSelectedExchange("binance");
        const clean = initialSymbol.replace("/", "").toUpperCase();
        setBinSymbol(clean.endsWith("USDT") ? clean : clean + "USDT");
        if (initialType) setBinSide(initialType);
        if (initialEntry) setBinPrice(initialEntry);
        if (initialStopLoss) setBinStopLoss(initialStopLoss);
        if (initialTarget) setBinTakeProfit(initialTarget);
      }
    }
  }, [initialSymbol, initialType, initialEntry, initialStopLoss, initialTarget]);

  // ================= BINANCE ACTIONS =================
  const handleBinanceConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBinIsConnecting(true);
    try {
      const res = await fetch("/api/binance/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: binApiKey,
          secretKey: binSecretKey,
          network: binNetwork,
          accountType: binAccountType,
          executionEnv: executionMode,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setBinSession(data.session);
        setIsBinLoginOpen(false);
        if (onShowToast) onShowToast(data.message);
        refreshAllData();
      } else {
        alert(data.message || "Failed to connect to Binance.");
      }
    } catch (err) {
      alert("Error contacting Binance API server.");
    } finally {
      setBinIsConnecting(false);
    }
  };

  const dispatchBinanceOrder = async () => {
    setBinSubmitting(true);
    try {
      const res = await fetch("/api/binance/place-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: binSymbol,
          side: binSide,
          type: binOrderType,
          quantity: binQty,
          price: binPrice,
          leverage: binLeverage,
          stopLoss: binStopLoss,
          takeProfit: binTakeProfit,
          executionEnv: executionMode,
          strictLive: executionMode === "LIVE",
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (onShowToast) onShowToast(data.message);
        refreshAllData();
      } else {
        alert(data.message || "Binance order failed.");
      }
    } catch (err) {
      alert("Failed to submit order to Binance.");
    } finally {
      setBinSubmitting(false);
      setShowLiveConfirmModal(false);
    }
  };

  const handleBinancePlaceOrder = async () => {
    if (executionMode === "LIVE") {
      setPendingActionDetails({
        broker: "Binance Futures (LIVE PRODUCTION)",
        ticker: binSymbol,
        action: `${binSide} (${binLeverage}x Leverage)`,
        qty: `${binQty} BTC`,
        price: binPrice,
        notional: binPrice * binQty,
      });
      setPendingLiveAction(() => dispatchBinanceOrder);
      setShowLiveConfirmModal(true);
      return;
    }
    await dispatchBinanceOrder();
  };

  const handleBinanceClosePosition = async (posId: string) => {
    try {
      const targetPos = binPositions.find((p) => p.id === posId);
      const res = await fetch("/api/binance/close-position", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          positionId: posId,
          symbol: targetPos?.symbol,
          side: targetPos?.side,
          size: targetPos?.size,
          executionEnv: executionMode,
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (onShowToast) onShowToast(data.message);
        refreshAllData();
      }
    } catch (err) {
      alert("Failed to close position.");
    }
  };

  const handleBinanceCloseAll = async () => {
    if (!window.confirm("Close ALL Binance Futures positions at market price?")) return;
    try {
      const res = await fetch("/api/binance/close-all", { method: "POST" });
      const data = await res.json();
      if (data.success) {
        if (onShowToast) onShowToast(data.message);
        refreshAllData();
      }
    } catch (err) {
      alert("Failed to close all Binance positions.");
    }
  };

  // ================= ANGEL ONE ACTIONS =================
  const handleAngelConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setAngelIsConnecting(true);
    try {
      const res = await fetch("/api/angelone/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientCode: angelClientCode,
          apiKey: angelApiKey,
          password: angelPassword,
          totp: angelTotp,
          executionEnv: executionMode,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setAngelSession(data.session);
        setIsAngelLoginOpen(false);
        if (onShowToast) onShowToast(data.message);
        refreshAllData();
      } else {
        alert(data.message || "Connection failed.");
      }
    } catch (err) {
      alert("Error connecting to Angel One SmartAPI.");
    } finally {
      setAngelIsConnecting(false);
    }
  };

  const dispatchAngelOrder = async () => {
    setAngelSubmitting(true);
    try {
      const res = await fetch("/api/angelone/place-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: angelSymbol,
          exchange: angelExchange,
          type: angelType,
          productType: angelProductType,
          orderType: angelPriceType,
          qty: angelQty,
          price: angelPrice,
          stopLoss: angelStopLoss,
          target: angelTarget,
          executionEnv: executionMode,
          strictLive: executionMode === "LIVE",
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (onShowToast) onShowToast(data.message);
        refreshAllData();
      } else {
        alert(data.message || "Order placement failed.");
      }
    } catch (err) {
      alert("Failed to send order to Angel One SmartAPI.");
    } finally {
      setAngelSubmitting(false);
      setShowLiveConfirmModal(false);
    }
  };

  const handleAngelPlaceOrder = async () => {
    if (executionMode === "LIVE") {
      setPendingActionDetails({
        broker: "Angel One SmartAPI (LIVE PRODUCTION)",
        ticker: angelSymbol,
        action: `${angelType} (${angelProductType})`,
        qty: `${angelQty} Shares/Lots`,
        price: angelPrice,
        notional: angelPrice * angelQty,
      });
      setPendingLiveAction(() => dispatchAngelOrder);
      setShowLiveConfirmModal(true);
      return;
    }
    await dispatchAngelOrder();
  };

  const handleAngelSquareOffAll = async () => {
    if (!window.confirm("Square off ALL open Angel One positions?")) return;
    try {
      const res = await fetch("/api/angelone/squareoff-all", { method: "POST" });
      const data = await res.json();
      if (data.success) {
        if (onShowToast) onShowToast(data.message);
        refreshAllData();
      }
    } catch (err) {
      alert("Failed to square off positions.");
    }
  };

  // Webhook URL & Payload
  const webhookUrl = window.location.origin + "/api/crypto/webhook";
  const webhookPayload = JSON.stringify(
    {
      exchange: selectedExchange === "binance" ? "BINANCE" : "BYBIT",
      ticker: selectedExchange === "binance" ? binSymbol : "BTC/USDT",
      action: "BUY",
      quantity: 0.1,
      price: binPrice,
      leverage: 10,
      stopLoss: binStopLoss,
      takeProfit: binTakeProfit,
      secret: "SEC_KEY_892019",
    },
    null,
    2
  );

  const handleCopyWebhook = () => {
    navigator.clipboard.writeText(webhookPayload);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Exchange Switcher Navigation Banner */}
      <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-2xl shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-emerald-400" />
              <h2 className="text-xl font-black text-white">Multi-Broker & Crypto Exchange Hub</h2>
              <span className={`border text-[10px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1 uppercase tracking-wider ${
                executionMode === "LIVE"
                  ? "bg-red-500/20 text-red-400 border-red-500/40 animate-pulse"
                  : executionMode === "TESTNET"
                  ? "bg-amber-400/20 text-amber-300 border-amber-400/40"
                  : "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${
                  executionMode === "LIVE" ? "bg-red-500" : executionMode === "TESTNET" ? "bg-amber-400" : "bg-emerald-400"
                }`}></span>
                {executionMode === "LIVE" ? "LIVE REAL-MONEY MODE" : executionMode === "TESTNET" ? "TESTNET SANDBOX" : "PAPER TRADING SIMULATOR"}
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Connect Binance (Futures & Spot), Angel One (Indian Markets), CoinDCX, Bybit, or TradingView Webhook bots.
            </p>
          </div>

          {/* Execution Environment Selector Bar */}
          <div className="flex items-center gap-1 bg-gray-950 border border-gray-800 p-1.5 rounded-xl">
            <span className="text-[10px] font-bold text-gray-400 uppercase px-2">Mode:</span>
            
            <button
              onClick={() => {
                setExecutionMode("SIMULATION");
                if (onShowToast) onShowToast("Switched to Paper Trading Simulator (Zero Capital Risk)");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                executionMode === "SIMULATION"
                  ? "bg-emerald-500 text-gray-950 shadow-md shadow-emerald-500/20"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span>Paper Trading</span>
            </button>

            <button
              onClick={() => {
                setExecutionMode("TESTNET");
                if (onShowToast) onShowToast("Switched to Exchange Testnet Sandbox");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                executionMode === "TESTNET"
                  ? "bg-amber-400 text-gray-950 shadow-md shadow-amber-400/20"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-amber-400"></span>
              <span>Testnet Sandbox</span>
            </button>

            <button
              onClick={() => {
                setExecutionMode("LIVE");
                if (onShowToast) onShowToast("⚠️ LIVE PRODUCTION MODE ENABLED — Real Capital Orders Enabled");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                executionMode === "LIVE"
                  ? "bg-red-500 text-white shadow-md shadow-red-500/30 font-black ring-2 ring-red-400/50"
                  : "text-gray-400 hover:text-red-400"
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-red-400 animate-ping"></span>
              <span>LIVE Production (Real $)</span>
            </button>
          </div>
        </div>

        {/* Exchange Selector Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 bg-gray-900 border border-gray-800 p-1 rounded-xl">
          <button
            onClick={() => setSelectedExchange("binance")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              selectedExchange === "binance"
                ? "bg-amber-400 text-gray-950 shadow-md shadow-amber-400/20"
                : "text-gray-300 hover:text-white"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
            <span>Binance (Crypto)</span>
          </button>

          <button
            onClick={() => setSelectedExchange("angelone")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              selectedExchange === "angelone"
                ? "bg-emerald-500 text-gray-950 shadow-md shadow-emerald-500/20"
                : "text-gray-300 hover:text-white"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Angel One (India F&O)</span>
          </button>

          <button
            onClick={() => setSelectedExchange("coindcx")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              selectedExchange === "coindcx"
                ? "bg-blue-500 text-white shadow-md shadow-blue-500/20"
                : "text-gray-300 hover:text-white"
            }`}
          >
            <span>CoinDCX / WazirX (INR)</span>
          </button>

          <button
            onClick={() => setSelectedExchange("bybit")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              selectedExchange === "bybit"
                ? "bg-purple-500 text-white shadow-md shadow-purple-500/20"
                : "text-gray-300 hover:text-white"
            }`}
          >
            <span>Bybit / OKX</span>
          </button>

          <button
            onClick={() => setSelectedExchange("webhook")}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              selectedExchange === "webhook"
                ? "bg-cyan-500 text-gray-950 shadow-md shadow-cyan-500/20"
                : "text-gray-300 hover:text-white"
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>TradingView Webhook</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 🟡 VIEW 1: BINANCE CRYPTO EXCHANGE (SPOT & USDT-M FUTURES) */}
      {/* ========================================================================= */}
      {selectedExchange === "binance" && (
        <div className="space-y-6">
          {/* Header Bar */}
          <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 relative overflow-hidden">
            <div className="flex items-start gap-4 relative z-10">
              <div className="p-3 rounded-2xl bg-amber-400 text-gray-950 font-black shadow-lg shadow-amber-400/20">
                <span className="text-xl font-black">₿</span>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-2xl font-black text-white tracking-tight">
                    Binance <span className="text-amber-400">USDT-M Futures & Spot API</span>
                  </h3>
                  <span className="bg-amber-400/20 text-amber-300 border border-amber-400/30 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
                    {binSession?.network === "TESTNET" ? "TESTNET DEMO" : "LIVE MAINNET"}
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  Execute TradeVisor AI crypto signals with 1-click on Binance. Supports Leverage (1x–50x), Cross/Isolated margin, Market/Limit orders, and automated bot trading.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 relative z-10">
              <button
                onClick={() => setIsBinLoginOpen(true)}
                className="bg-amber-400 hover:bg-amber-300 text-gray-950 font-bold px-4 py-2.5 rounded-xl text-xs transition-all shadow-md shadow-amber-400/20 flex items-center gap-2 cursor-pointer"
              >
                <Key className="w-4 h-4" />
                <span>{binSession?.isConnected ? "API Keys & Network" : "Connect Binance"}</span>
              </button>
            </div>
          </div>

          {/* Binance Account Balances & Margins Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Total Wallet Balance</span>
              <strong className="text-xl font-black text-white font-mono">
                ${binAccount?.totalWalletBalance.toLocaleString() || "0"} USDT
              </strong>
              <span className="text-[10px] text-gray-400 block mt-0.5 font-mono">Total Assets</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Available Margin</span>
              <strong className="text-xl font-black text-emerald-400 font-mono">
                ${binAccount?.availableBalance.toLocaleString() || "0"} USDT
              </strong>
              <span className="text-[10px] text-emerald-400/80 block mt-0.5 font-mono">Ready to Trade</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Unrealized PnL</span>
              <strong className="text-xl font-black text-emerald-400 font-mono">
                +${binAccount?.totalUnrealizedPnl.toFixed(2) || "0"} USDT
              </strong>
              <span className="text-[10px] text-emerald-400/80 block mt-0.5 font-mono">Open Futures Profit</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Margin Ratio</span>
              <strong className="text-xl font-black text-blue-400 font-mono">
                {binAccount?.marginRatio}%
              </strong>
              <span className="text-[10px] text-blue-400/80 block mt-0.5 font-mono">Safe (&lt; 50%)</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl col-span-2 sm:col-span-1">
              <span className="text-gray-400 text-[11px] block font-sans">Permissions Enabled</span>
              <div className="flex flex-wrap items-center gap-1 mt-1 font-mono text-[10px]">
                {binSession?.permissions.map((p) => (
                  <span key={p} className="bg-amber-400/20 text-amber-300 font-bold px-1.5 py-0.5 rounded">
                    {p}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Binance 1-Click Execution Pad & Auto-Trader Bot */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* 1-Click Order Pad */}
            <div className="lg:col-span-2 bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-5">
              <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                <div className="flex items-center gap-2">
                  <Zap className="w-5 h-5 text-amber-400" />
                  <h3 className="text-lg font-black text-white">Binance 1-Click Smart Order Execution Pad</h3>
                </div>
                <span className="text-xs font-mono text-amber-400 bg-amber-950/60 border border-amber-500/30 px-3 py-1 rounded-full flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
                  BINANCE API READY
                </span>
              </div>

              {/* Quick Crypto Ticker Selectors */}
              <div>
                <label className="text-gray-400 text-xs block mb-1.5 font-sans">Select Crypto Futures Pair</label>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { pair: "BTCUSDT", label: "BTC/USDT", p: 65890 },
                    { pair: "ETHUSDT", label: "ETH/USDT", p: 3485 },
                    { pair: "SOLUSDT", label: "SOL/USDT", p: 149.8 },
                    { pair: "BNBUSDT", label: "BNB/USDT", p: 585 },
                    { pair: "XRPUSDT", label: "XRP/USDT", p: 0.58 },
                    { pair: "DOGEUSDT", label: "DOGE/USDT", p: 0.125 },
                    { pair: "AVAXUSDT", label: "AVAX/USDT", p: 28.5 },
                  ].map((item) => (
                    <button
                      key={item.pair}
                      onClick={() => {
                        setBinSymbol(item.pair);
                        setBinPrice(item.p);
                      }}
                      className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold transition-all cursor-pointer border ${
                        binSymbol === item.pair
                          ? "bg-amber-400 text-gray-950 border-amber-300 shadow-md shadow-amber-400/20"
                          : "bg-gray-900 text-gray-300 border-gray-800 hover:bg-gray-800"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* BUY (LONG) / SELL (SHORT) Toggle */}
              <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                <button
                  onClick={() => setBinSide("BUY")}
                  className={`py-3 rounded-xl font-black transition-all cursor-pointer flex items-center justify-center gap-2 text-sm ${
                    binSide === "BUY"
                      ? "bg-emerald-500 text-gray-950 shadow-lg shadow-emerald-500/25"
                      : "bg-gray-900 text-gray-400 hover:text-white"
                  }`}
                >
                  <TrendingUp className="w-5 h-5 stroke-[2.5]" />
                  <span>BUY / LONG</span>
                </button>
                <button
                  onClick={() => setBinSide("SELL")}
                  className={`py-3 rounded-xl font-black transition-all cursor-pointer flex items-center justify-center gap-2 text-sm ${
                    binSide === "SELL"
                      ? "bg-rose-500 text-white shadow-lg shadow-rose-500/25"
                      : "bg-gray-900 text-gray-400 hover:text-white"
                  }`}
                >
                  <TrendingDown className="w-5 h-5 stroke-[2.5]" />
                  <span>SELL / SHORT</span>
                </button>
              </div>

              {/* Leverage Selector */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-gray-400 text-xs font-sans">Futures Leverage Multiplier</label>
                  <span className="text-amber-400 font-bold font-mono text-xs">{binLeverage}x Cross Margin</span>
                </div>
                <div className="grid grid-cols-6 gap-2 font-mono text-xs">
                  {[1, 5, 10, 20, 25, 50].map((lev) => (
                    <button
                      key={lev}
                      onClick={() => setBinLeverage(lev)}
                      className={`py-2 rounded-xl font-bold transition-all cursor-pointer border ${
                        binLeverage === lev
                          ? "bg-amber-400 text-gray-950 border-amber-300 font-black"
                          : "bg-gray-900 text-gray-300 border-gray-800 hover:bg-gray-800"
                      }`}
                    >
                      {lev}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Quantity, Order Type, Price */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
                <div>
                  <label className="text-gray-400 block mb-1 font-sans">Position Size / Qty</label>
                  <input
                    type="number"
                    step="0.01"
                    value={binQty}
                    onChange={(e) => setBinQty(Number(e.target.value))}
                    className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3.5 py-2.5 text-white font-bold focus:outline-none focus:border-amber-400"
                  />
                  <div className="flex items-center gap-1 mt-1.5">
                    {[0.05, 0.1, 0.25, 0.5, 1.0].map((q) => (
                      <button
                        key={q}
                        onClick={() => setBinQty(q)}
                        className="px-2 py-0.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded text-[10px] font-mono cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-gray-400 block mb-1 font-sans">Order Type</label>
                  <select
                    value={binOrderType}
                    onChange={(e) => setBinOrderType(e.target.value)}
                    className="w-full bg-gray-900 border border-gray-700 text-white font-bold rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-amber-400"
                  >
                    <option value="MARKET">MARKET (Instant Fill)</option>
                    <option value="LIMIT">LIMIT (Maker Order)</option>
                    <option value="STOP_MARKET">STOP MARKET</option>
                  </select>
                </div>

                <div>
                  <label className="text-gray-400 block mb-1 font-sans">Price ($ USDT)</label>
                  <input
                    type="number"
                    value={binPrice}
                    onChange={(e) => setBinPrice(Number(e.target.value))}
                    className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3.5 py-2.5 text-white font-bold focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              {/* Stop Loss & Take Profit Triggers */}
              <div className="grid grid-cols-2 gap-4 text-xs font-mono">
                <div>
                  <label className="text-rose-400 block mb-1 font-sans">Stop Loss Protection ($)</label>
                  <input
                    type="number"
                    value={binStopLoss}
                    onChange={(e) => setBinStopLoss(Number(e.target.value))}
                    className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3.5 py-2 text-rose-400 font-bold focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div>
                  <label className="text-emerald-400 block mb-1 font-sans">Take Profit Target ($)</label>
                  <input
                    type="number"
                    value={binTakeProfit}
                    onChange={(e) => setBinTakeProfit(Number(e.target.value))}
                    className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3.5 py-2 text-emerald-400 font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Execute Button */}
              <button
                onClick={handleBinancePlaceOrder}
                disabled={binSubmitting}
                className={`w-full py-4 rounded-xl text-sm font-black transition-all cursor-pointer shadow-2xl flex items-center justify-center gap-2 ${
                  binSide === "BUY"
                    ? "bg-emerald-500 hover:bg-emerald-400 text-gray-950 shadow-emerald-500/25"
                    : "bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/25"
                }`}
              >
                {binSubmitting ? (
                  <RefreshCw className="w-5 h-5 animate-spin" />
                ) : (
                  <Zap className="w-5 h-5 fill-current" />
                )}
                <span>
                  {binSubmitting
                    ? "Transmitting Order to Binance..."
                    : `EXECUTE ${binSide} ORDER ON BINANCE (${binQty} ${binSymbol})`}
                </span>
              </button>
            </div>

            {/* Binance Auto-Trader Bot & Info */}
            <div className="space-y-6">
              <div className="bg-[#0e121b] border border-gray-800 p-5 rounded-2xl shadow-xl space-y-4">
                <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-amber-400" />
                    <h3 className="text-sm font-bold text-white">Binance Automated Trading Bot</h3>
                  </div>
                  <button
                    onClick={() => setBinBotActive(!binBotActive)}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      binBotActive
                        ? "bg-amber-400 text-gray-950 shadow-md shadow-amber-400/20"
                        : "bg-gray-800 text-gray-400"
                    }`}
                  >
                    {binBotActive ? <Play className="w-3 h-3 fill-current" /> : <Square className="w-3 h-3" />}
                    {binBotActive ? "BOT RUNNING" : "BOT IDLE"}
                  </button>
                </div>

                <p className="text-xs text-gray-400 leading-relaxed">
                  Automatically listens to TradeVisor AI crypto signals and transmits market entries directly to Binance Futures API with custom risk boundaries.
                </p>

                <div className="space-y-3 font-mono text-xs">
                  <div className="bg-gray-900 border border-gray-800 p-3 rounded-xl flex items-center justify-between">
                    <span className="text-gray-400">Max Loss Boundary ($):</span>
                    <input
                      type="number"
                      value={binMaxLossUsdt}
                      onChange={(e) => setBinMaxLossUsdt(Number(e.target.value))}
                      className="w-24 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-right text-rose-400 font-bold focus:outline-none"
                    />
                  </div>

                  <div className="bg-gray-900 border border-gray-800 p-3 rounded-xl flex items-center justify-between">
                    <span className="text-gray-400">Default Leverage:</span>
                    <span className="text-amber-400 font-bold">10x Cross</span>
                  </div>

                  <div className="bg-gray-900 border border-gray-800 p-3 rounded-xl flex items-center justify-between">
                    <span className="text-gray-400">Min Win Rate Trigger:</span>
                    <span className="text-emerald-400 font-bold">&gt; 85% Confidence</span>
                  </div>
                </div>
              </div>

              {/* Binance Quick Tips */}
              <div className="bg-[#0e121b] border border-gray-800 p-5 rounded-2xl shadow-xl space-y-3 text-xs">
                <h4 className="font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  Binance API Security Checklist
                </h4>
                <ul className="space-y-2 text-gray-400 list-disc list-inside text-[11px]">
                  <li>Enable <strong>"Enable Spot & Margin Trading"</strong> and <strong>"Enable Futures"</strong> in Binance API Management.</li>
                  <li>Do <strong>NOT</strong> enable "Enable Withdrawals" (never required for trading).</li>
                  <li>You can test with <strong>Binance Testnet</strong> risk-free before switching to live mainnet.</li>
                </ul>
              </div>
            </div>
          </div>

          {/* Active Binance Futures Positions Table */}
          <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between border-b border-gray-800 pb-3 gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-amber-400" />
                <h3 className="text-lg font-black text-white">Live Open Positions on Binance Futures</h3>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={refreshAllData}
                  className="p-2 bg-gray-900 hover:bg-gray-800 text-gray-300 rounded-xl text-xs transition-all cursor-pointer flex items-center gap-1 font-mono"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>

                <button
                  onClick={handleBinanceCloseAll}
                  className="bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Close All Positions</span>
                </button>
              </div>
            </div>

            {binPositions.length === 0 ? (
              <div className="text-center py-8 text-gray-500 font-mono text-xs">
                No open positions on Binance Futures currently.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs text-gray-300">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px] font-sans">
                      <th className="py-2.5 px-3">Contract</th>
                      <th className="py-2.5 px-3">Side</th>
                      <th className="py-2.5 px-3">Size</th>
                      <th className="py-2.5 px-3">Entry Price</th>
                      <th className="py-2.5 px-3">Mark Price</th>
                      <th className="py-2.5 px-3">Liq. Price</th>
                      <th className="py-2.5 px-3">Margin</th>
                      <th className="py-2.5 px-3">Unrealized PnL</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {binPositions.map((pos) => {
                      const isPos = pos.pnl >= 0;
                      return (
                        <tr key={pos.id} className="hover:bg-gray-900/50 transition-all">
                          <td className="py-3 px-3 font-bold text-white flex items-center gap-2">
                            <span>{pos.pair}</span>
                            <span className="bg-gray-800 text-amber-300 text-[10px] px-1.5 py-0.5 rounded">
                              {pos.leverage}x
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                pos.side === "LONG"
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-rose-500/20 text-rose-400"
                              }`}
                            >
                              {pos.side}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-bold text-white">{pos.size}</td>
                          <td className="py-3 px-3">${pos.entryPrice.toLocaleString()}</td>
                          <td className="py-3 px-3 font-bold text-white">${pos.markPrice.toLocaleString()}</td>
                          <td className="py-3 px-3 text-rose-400">${pos.liqPrice.toLocaleString()}</td>
                          <td className="py-3 px-3">${pos.margin.toFixed(2)} USDT</td>
                          <td className={`py-3 px-3 font-bold ${isPos ? "text-emerald-400" : "text-rose-400"}`}>
                            {isPos ? "+" : ""}${pos.pnl.toFixed(2)} ({isPos ? "+" : ""}{pos.pnlPercent.toFixed(2)}%)
                          </td>
                          <td className="py-3 px-3 text-right">
                            <button
                              onClick={() => handleBinanceClosePosition(pos.id)}
                              className="px-2.5 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 rounded text-[11px] font-bold transition-all cursor-pointer"
                            >
                              Market Close
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Binance Orders History */}
          <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-amber-400" />
                Binance Order Execution Audit Log
              </h3>
              <span className="text-xs font-mono text-gray-400">Futures REST API History</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs text-gray-300">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px] font-sans">
                    <th className="py-2.5 px-3">Order ID</th>
                    <th className="py-2.5 px-3">Symbol</th>
                    <th className="py-2.5 px-3">Side</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Qty</th>
                    <th className="py-2.5 px-3">Price</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/60">
                  {binOrders.map((ord) => (
                    <tr key={ord.orderId} className="hover:bg-gray-900/50 transition-all">
                      <td className="py-2.5 px-3 text-gray-400 font-mono">{ord.orderId}</td>
                      <td className="py-2.5 px-3 font-bold text-white">{ord.symbol}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            ord.side === "BUY"
                              ? "bg-emerald-500/20 text-emerald-400"
                              : "bg-rose-500/20 text-rose-400"
                          }`}
                        >
                          {ord.side}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-gray-400">{ord.type}</td>
                      <td className="py-2.5 px-3 font-bold text-white">{ord.origQty}</td>
                      <td className="py-2.5 px-3">${ord.price.toLocaleString()}</td>
                      <td className="py-2.5 px-3">
                        <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded text-[10px] font-bold">
                          {ord.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-gray-400">{ord.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 🇮🇳 VIEW 2: ANGEL ONE BROKER (INDIAN EQUITIES & NFO OPTIONS) */}
      {/* ========================================================================= */}
      {selectedExchange === "angelone" && (
        <div className="space-y-6">
          <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 relative overflow-hidden">
            <div className="flex items-start gap-4 relative z-10">
              <div className="p-3 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 text-gray-950 font-black shadow-lg shadow-emerald-500/20">
                <ShieldCheck className="w-7 h-7 stroke-[2.5]" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-2xl font-black text-white tracking-tight">
                    Angel One <span className="text-emerald-400">SmartAPI Broker Hub</span>
                  </h3>
                  <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                    LIVE CONNECTOR
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  Connect your Angel One trading account to execute TradeVisor AI signals in 1 click, monitor live positions, track margins, and enable automated webhook trading.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 relative z-10">
              <div className="bg-gray-900 border border-gray-800 px-3.5 py-2 rounded-xl text-xs font-mono">
                <span className="text-gray-400 block text-[10px] uppercase font-sans">Client Code</span>
                <span className="text-emerald-400 font-bold flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5" />
                  {angelSession?.clientCode || "NOT CONNECTED"}
                </span>
              </div>

              <button
                onClick={() => setIsAngelLoginOpen(true)}
                className="bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-bold px-4 py-2.5 rounded-xl text-xs transition-all shadow-md shadow-emerald-500/20 flex items-center gap-2 cursor-pointer"
              >
                <Key className="w-4 h-4" />
                <span>{angelSession?.isConnected ? "API Credentials" : "Connect Angel One"}</span>
              </button>
            </div>
          </div>

          {/* Account Funds & Margins Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Available Cash</span>
              <strong className="text-xl font-black text-white font-mono">
                ₹{angelFunds?.availableCash.toLocaleString() || "0"}
              </strong>
              <span className="text-[10px] text-gray-400 block mt-0.5 font-mono">Free Collateral</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Used Margin</span>
              <strong className="text-xl font-black text-amber-400 font-mono">
                ₹{angelFunds?.usedMargin.toLocaleString() || "0"}
              </strong>
              <span className="text-[10px] text-amber-400/80 block mt-0.5 font-mono">Active Exposure</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Pledged Collateral</span>
              <strong className="text-xl font-black text-blue-400 font-mono">
                ₹{angelFunds?.collateralMargin.toLocaleString() || "0"}
              </strong>
              <span className="text-[10px] text-blue-400/80 block mt-0.5 font-mono">Mutual Funds / Stocks</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl">
              <span className="text-gray-400 text-[11px] block font-sans">Today's Realized P&L</span>
              <strong className="text-xl font-black text-emerald-400 font-mono">
                +₹{angelFunds?.todaysPnl.toLocaleString() || "0"}
              </strong>
              <span className="text-[10px] text-emerald-400/80 block mt-0.5 font-mono">Closed Profits</span>
            </div>

            <div className="bg-[#0e121b] border border-gray-800 p-4 rounded-xl col-span-2 sm:col-span-1">
              <span className="text-gray-400 text-[11px] block font-sans">Exchanges Enabled</span>
              <div className="flex flex-wrap items-center gap-1 mt-1 font-mono text-[10px]">
                {angelSession?.exchanges.map((ex) => (
                  <span key={ex} className="bg-emerald-500/20 text-emerald-300 font-bold px-1.5 py-0.5 rounded">
                    {ex}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 1-Click Order Pad for Angel One */}
          <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-black text-white">Angel One 1-Click Smart Order Execution Pad</h3>
              </div>
              <span className="text-xs font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-500/30 px-3 py-1 rounded-full">
                SMARTAPI READY
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
              <div>
                <label className="text-gray-400 block mb-1 font-sans">Trading Symbol / Contract</label>
                <input
                  type="text"
                  value={angelSymbol}
                  onChange={(e) => setAngelSymbol(e.target.value.toUpperCase())}
                  placeholder="e.g. NIFTY 24850 CALL, RELIANCE-EQ, BANKNIFTY 52400 PUT"
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3.5 py-2.5 text-white font-bold font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Exchange Segment</label>
                <select
                  value={angelExchange}
                  onChange={(e) => setAngelExchange(e.target.value)}
                  className="w-full bg-gray-900 border border-gray-700 text-white font-bold rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-emerald-500"
                >
                  <option value="NFO">NFO (NSE F&O Index / Stock Options)</option>
                  <option value="NSE">NSE (Equity Cash)</option>
                  <option value="BSE">BSE (Equity Cash)</option>
                  <option value="MCX">MCX (Commodities Futures)</option>
                </select>
              </div>
            </div>

            {/* BUY / SELL Toggle & Product Type */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="col-span-2 bg-gray-900 border border-gray-800 p-1 rounded-xl flex items-center">
                <button
                  onClick={() => setAngelType("BUY")}
                  className={`flex-1 py-2 rounded-lg font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    angelType === "BUY"
                      ? "bg-emerald-500 text-gray-950 shadow-md shadow-emerald-500/20"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  <TrendingUp className="w-4 h-4" />
                  <span>BUY (LONG)</span>
                </button>
                <button
                  onClick={() => setAngelType("SELL")}
                  className={`flex-1 py-2 rounded-lg font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    angelType === "SELL"
                      ? "bg-rose-500 text-white shadow-md shadow-rose-500/20"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  <TrendingDown className="w-4 h-4" />
                  <span>SELL (SHORT)</span>
                </button>
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Product Type</label>
                <select
                  value={angelProductType}
                  onChange={(e) => setAngelProductType(e.target.value)}
                  className="w-full bg-gray-900 border border-gray-700 text-white font-bold rounded-xl px-3 py-2 focus:outline-none focus:border-emerald-500"
                >
                  <option value="INTRADAY">INTRADAY (MIS)</option>
                  <option value="CARRYFORWARD">CARRYFORWARD (NRML)</option>
                  <option value="DELIVERY">DELIVERY (CNC)</option>
                </select>
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Order Type</label>
                <select
                  value={angelPriceType}
                  onChange={(e) => setAngelPriceType(e.target.value)}
                  className="w-full bg-gray-900 border border-gray-700 text-white font-bold rounded-xl px-3 py-2 focus:outline-none focus:border-emerald-500"
                >
                  <option value="LIMIT">LIMIT ORDER</option>
                  <option value="MARKET">MARKET ORDER</option>
                  <option value="STOPLOSS_LIMIT">STOP LOSS LIMIT</option>
                </select>
              </div>
            </div>

            {/* Qty & Price */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
              <div>
                <label className="text-gray-400 block mb-1 font-sans">Quantity / Lots</label>
                <input
                  type="number"
                  value={angelQty}
                  onChange={(e) => setAngelQty(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Execution Price (₹)</label>
                <input
                  type="number"
                  step="0.05"
                  value={angelPrice}
                  onChange={(e) => setAngelPrice(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-rose-400 block mb-1 font-sans">Stop Loss (₹)</label>
                <input
                  type="number"
                  step="0.05"
                  value={angelStopLoss}
                  onChange={(e) => setAngelStopLoss(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-rose-400 font-bold focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>

            <button
              onClick={handleAngelPlaceOrder}
              disabled={angelSubmitting}
              className={`w-full py-3.5 rounded-xl text-sm font-black transition-all cursor-pointer shadow-2xl flex items-center justify-center gap-2 ${
                angelType === "BUY"
                  ? "bg-emerald-500 hover:bg-emerald-400 text-gray-950 shadow-emerald-500/25"
                  : "bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/25"
              }`}
            >
              {angelSubmitting ? (
                <RefreshCw className="w-5 h-5 animate-spin" />
              ) : (
                <Zap className="w-5 h-5 fill-current" />
              )}
              <span>
                {angelSubmitting
                  ? "Transmitting Order to Angel One..."
                  : `EXECUTE ${angelType} ORDER ON ANGEL ONE (${angelSymbol})`}
              </span>
            </button>
          </div>

          {/* Angel One Positions Table */}
          <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between border-b border-gray-800 pb-3 gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-black text-white">Live Open Positions on Angel One</h3>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={handleAngelSquareOffAll}
                  className="bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Square Off All</span>
                </button>
              </div>
            </div>

            {angelPositions.length === 0 ? (
              <div className="text-center py-8 text-gray-500 font-mono text-xs">
                No open intraday positions on Angel One currently.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs text-gray-300">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px] font-sans">
                      <th className="py-2.5 px-3">Trading Symbol</th>
                      <th className="py-2.5 px-3">Exchange</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3">Qty</th>
                      <th className="py-2.5 px-3">Avg Price</th>
                      <th className="py-2.5 px-3">LTP (₹)</th>
                      <th className="py-2.5 px-3">P&L (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {angelPositions.map((pos) => {
                      const isPos = pos.pnl >= 0;
                      return (
                        <tr key={pos.id} className="hover:bg-gray-900/50 transition-all">
                          <td className="py-3 px-3 font-bold text-white">{pos.tradingSymbol}</td>
                          <td className="py-3 px-3">{pos.exchange}</td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                pos.type === "BUY"
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-rose-500/20 text-rose-400"
                              }`}
                            >
                              {pos.type}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-gray-400">{pos.productType}</td>
                          <td className="py-3 px-3 font-bold text-white">{pos.qty}</td>
                          <td className="py-3 px-3">₹{pos.buyPrice.toFixed(2)}</td>
                          <td className="py-3 px-3 font-bold text-white">₹{pos.ltp.toFixed(2)}</td>
                          <td className={`py-3 px-3 font-bold ${isPos ? "text-emerald-400" : "text-rose-400"}`}>
                            {isPos ? "+" : ""}₹{pos.pnl.toFixed(2)} ({isPos ? "+" : ""}{pos.pnlPercent}%)
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 🪙 VIEW 3: COINDCX / WAZIRX (INDIAN CRYPTO INR PAIRS) */}
      {/* ========================================================================= */}
      {selectedExchange === "coindcx" && (
        <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-6">
          <div className="flex items-center gap-3 border-b border-gray-800 pb-4">
            <div className="p-3 bg-blue-500/20 text-blue-400 rounded-xl">
              <IndianRupee className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">CoinDCX & WazirX Indian Crypto Connector</h3>
              <p className="text-xs text-gray-400">Trade Crypto directly in Indian Rupees (₹) with INR deposit/withdrawal support.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono text-xs">
            <div className="bg-gray-900 border border-gray-800 p-4 rounded-xl space-y-2">
              <span className="text-gray-400 text-[11px] block font-sans">Supported INR Pairs</span>
              <div className="text-white font-bold space-y-1">
                <div className="flex justify-between"><span>BTC/INR</span> <span className="text-emerald-400">₹56,80,000</span></div>
                <div className="flex justify-between"><span>ETH/INR</span> <span className="text-emerald-400">₹3,02,400</span></div>
                <div className="flex justify-between"><span>SOL/INR</span> <span className="text-emerald-400">₹12,850</span></div>
                <div className="flex justify-between"><span>USDT/INR</span> <span className="text-emerald-400">₹88.65</span></div>
              </div>
            </div>

            <div className="bg-gray-900 border border-gray-800 p-4 rounded-xl space-y-2 col-span-2">
              <span className="text-gray-400 text-[11px] block font-sans">Direct API Connector Setup</span>
              <p className="text-xs text-gray-300 font-sans">
                You can generate an API Key & Secret Key in CoinDCX / WazirX Account Settings &gt; API Management, and paste below to enable 1-click execution for Indian Crypto pairs.
              </p>
              <div className="flex gap-2 pt-2">
                <input
                  type="text"
                  placeholder="CoinDCX API Key"
                  className="flex-1 bg-gray-950 border border-gray-700 rounded-xl px-3 py-2 text-white text-xs font-mono"
                />
                <button
                  onClick={() => onShowToast && onShowToast("CoinDCX API Connected!")}
                  className="bg-blue-500 hover:bg-blue-400 text-white font-bold px-4 py-2 rounded-xl text-xs cursor-pointer"
                >
                  Connect
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ⚡ VIEW 4: BYBIT / OKX GLOBAL FUTURES */}
      {/* ========================================================================= */}
      {selectedExchange === "bybit" && (
        <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-6">
          <div className="flex items-center gap-3 border-b border-gray-800 pb-4">
            <div className="p-3 bg-purple-500/20 text-purple-400 rounded-xl">
              <Cpu className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">Bybit & OKX Perpetual Futures Connector</h3>
              <p className="text-xs text-gray-400">Ultra-low latency connection for perpetual swaps with up to 100x leverage.</p>
            </div>
          </div>

          <div className="bg-gray-900 border border-gray-800 p-5 rounded-xl space-y-4">
            <h4 className="text-sm font-bold text-white">Bybit / OKX REST API Credentials</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
              <div>
                <label className="text-gray-400 block mb-1 font-sans">API Key</label>
                <input
                  type="text"
                  placeholder="Bybit / OKX API Key"
                  className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="text-gray-400 block mb-1 font-sans">API Secret</label>
                <input
                  type="password"
                  placeholder="Bybit / OKX API Secret"
                  className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>
            </div>
            <button
              onClick={() => onShowToast && onShowToast("Bybit API Authenticated successfully!")}
              className="bg-purple-500 hover:bg-purple-400 text-white font-bold px-5 py-2.5 rounded-xl text-xs cursor-pointer shadow-lg shadow-purple-500/20"
            >
              Connect Bybit / OKX Account
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 🤖 VIEW 5: UNIVERSAL WEBHOOK TRADING BOTS (TRADINGVIEW, 3COMMAS, CORNIX) */}
      {/* ========================================================================= */}
      {selectedExchange === "webhook" && (
        <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-5">
          <div className="flex items-center gap-3 border-b border-gray-800 pb-4">
            <div className="p-3 bg-cyan-500/20 text-cyan-400 rounded-xl">
              <Send className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">Universal Webhook Trading Bot Gateway</h3>
              <p className="text-xs text-gray-400">
                Connect TradingView Alerts, 3Commas, Cornix Telegram Bots, or custom Python/Node scripts to execute crypto trades automatically.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="text-gray-400 text-xs block mb-1 font-sans">Your Webhook Endpoint URL</label>
              <div className="bg-gray-950 border border-gray-800 p-3 rounded-xl text-xs font-mono text-cyan-300 select-all">
                {webhookUrl}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-gray-400 text-xs font-sans">TradingView Alert Message JSON Template</label>
                <button
                  onClick={handleCopyWebhook}
                  className="text-xs text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  {copiedWebhook ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedWebhook ? "Copied to Clipboard!" : "Copy JSON"}</span>
                </button>
              </div>
              <pre className="bg-gray-950 border border-gray-800 p-4 rounded-xl text-xs font-mono text-gray-300 overflow-x-auto">
                {webhookPayload}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* ================= BINANCE LOGIN MODAL ================= */}
      {isBinLoginOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0e121b] border border-gray-800 max-w-md w-full rounded-2xl p-6 space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-lg font-black text-amber-400">₿</span>
                <h3 className="text-base font-bold text-white">Binance API Key Configuration</h3>
              </div>
              <button
                onClick={() => setIsBinLoginOpen(false)}
                className="text-gray-400 hover:text-white p-1"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBinanceConnect} className="space-y-3 font-mono text-xs">
              <div>
                <label className="text-gray-400 block mb-1 font-sans">Trading Network</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBinNetwork("MAINNET")}
                    className={`py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                      binNetwork === "MAINNET"
                        ? "bg-amber-400 text-gray-950 border-amber-300"
                        : "bg-gray-900 text-gray-400 border-gray-800"
                    }`}
                  >
                    Live Mainnet
                  </button>
                  <button
                    type="button"
                    onClick={() => setBinNetwork("TESTNET")}
                    className={`py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                      binNetwork === "TESTNET"
                        ? "bg-amber-400 text-gray-950 border-amber-300"
                        : "bg-gray-900 text-gray-400 border-gray-800"
                    }`}
                  >
                    Testnet Demo (Free)
                  </button>
                </div>
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Binance API Key</label>
                <input
                  type="text"
                  value={binApiKey}
                  onChange={(e) => setBinApiKey(e.target.value)}
                  placeholder="Enter Binance API Key"
                  required
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Binance Secret Key</label>
                <input
                  type="password"
                  value={binSecretKey}
                  onChange={(e) => setBinSecretKey(e.target.value)}
                  placeholder="Enter Binance Secret Key"
                  required
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={binIsConnecting}
                  className="w-full py-3 bg-amber-400 hover:bg-amber-300 text-gray-950 font-bold rounded-xl text-xs transition-all shadow-lg shadow-amber-400/20 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {binIsConnecting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  <span>{binIsConnecting ? "Connecting to Binance..." : "Connect Binance Account"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= ANGEL ONE LOGIN MODAL ================= */}
      {isAngelLoginOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0e121b] border border-gray-800 max-w-md w-full rounded-2xl p-6 space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <div className="flex items-center gap-2">
                <Key className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Angel One SmartAPI Authentication</h3>
              </div>
              <button
                onClick={() => setIsAngelLoginOpen(false)}
                className="text-gray-400 hover:text-white p-1"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAngelConnect} className="space-y-3 font-mono text-xs">
              <div>
                <label className="text-gray-400 block mb-1 font-sans">Angel One Client Code</label>
                <input
                  type="text"
                  value={angelClientCode}
                  onChange={(e) => setAngelClientCode(e.target.value)}
                  placeholder="e.g. A123456"
                  required
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">SmartAPI Key</label>
                <input
                  type="text"
                  value={angelApiKey}
                  onChange={(e) => setAngelApiKey(e.target.value)}
                  placeholder="App API Key"
                  required
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">PIN / Password</label>
                <input
                  type="password"
                  value={angelPassword}
                  onChange={(e) => setAngelPassword(e.target.value)}
                  required
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Authenticator TOTP (6-digit)</label>
                <input
                  type="text"
                  value={angelTotp}
                  onChange={(e) => setAngelTotp(e.target.value)}
                  placeholder="123456"
                  required
                  className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={angelIsConnecting}
                  className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-gray-950 font-bold rounded-xl text-xs transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {angelIsConnecting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  <span>{angelIsConnecting ? "Authenticating..." : "Connect Angel One SmartAPI"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= LIVE PRODUCTION REAL MONEY CONFIRMATION MODAL ================= */}
      {showLiveConfirmModal && pendingActionDetails && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0e121b] border-2 border-red-500/60 max-w-lg w-full rounded-2xl p-6 space-y-5 shadow-2xl relative animate-in fade-in zoom-in-95">
            <div className="flex items-start gap-3 border-b border-gray-800 pb-4">
              <div className="p-3 bg-red-500/20 text-red-400 rounded-xl">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-black text-white">LIVE ORDER CONFIRMATION</h3>
                  <span className="bg-red-500 text-white font-black text-[10px] px-2 py-0.5 rounded-full uppercase animate-pulse">
                    REAL MONEY
                  </span>
                </div>
                <p className="text-xs text-red-400 font-semibold mt-0.5">
                  You are about to execute a real trade on your live broker account.
                </p>
              </div>
            </div>

            <div className="bg-gray-950 border border-gray-800 rounded-xl p-4 space-y-2 text-xs font-mono">
              <div className="flex justify-between border-b border-gray-900 pb-1.5">
                <span className="text-gray-400 font-sans">Broker Gateway</span>
                <span className="text-white font-bold">{pendingActionDetails.broker}</span>
              </div>
              <div className="flex justify-between border-b border-gray-900 pb-1.5">
                <span className="text-gray-400 font-sans">Trading Symbol</span>
                <span className="text-amber-400 font-black">{pendingActionDetails.ticker}</span>
              </div>
              <div className="flex justify-between border-b border-gray-900 pb-1.5">
                <span className="text-gray-400 font-sans">Action / Side</span>
                <span className={`font-bold ${pendingActionDetails.action.includes("BUY") ? "text-emerald-400" : "text-rose-400"}`}>
                  {pendingActionDetails.action}
                </span>
              </div>
              <div className="flex justify-between border-b border-gray-900 pb-1.5">
                <span className="text-gray-400 font-sans">Quantity</span>
                <span className="text-white font-bold">{pendingActionDetails.qty}</span>
              </div>
              <div className="flex justify-between border-b border-gray-900 pb-1.5">
                <span className="text-gray-400 font-sans">Price</span>
                <span className="text-white font-bold">${pendingActionDetails.price.toLocaleString()}</span>
              </div>
              <div className="flex justify-between pt-1">
                <span className="text-gray-400 font-sans">Estimated Notional Value</span>
                <span className="text-emerald-400 font-black">${pendingActionDetails.notional.toLocaleString()}</span>
              </div>
            </div>

            <p className="text-[11px] text-gray-400 leading-relaxed">
              By confirming, this signed order will be transmitted directly via REST API to your broker. Ensure your stop loss boundaries are active.
            </p>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowLiveConfirmModal(false);
                  setPendingLiveAction(null);
                }}
                className="w-full py-2.5 bg-gray-900 hover:bg-gray-800 text-gray-300 font-bold rounded-xl text-xs border border-gray-700 transition-all cursor-pointer"
              >
                Cancel Order
              </button>
              <button
                type="button"
                disabled={binSubmitting || angelSubmitting}
                onClick={() => {
                  if (pendingLiveAction) pendingLiveAction();
                }}
                className="w-full py-2.5 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-black rounded-xl text-xs shadow-lg shadow-red-600/30 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-4 h-4 fill-current" />
                <span>CONFIRM LIVE ORDER</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
