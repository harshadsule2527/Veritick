import crypto from "crypto";
import { config } from "./config";
import { HttpError } from "./http";
import { istStartOfDay } from "./tradingState";

/**
 * Paper-trading books. They start empty with the PAPER_BALANCE_* settings and reset on restart.
 * Nothing here ever talks to a broker.
 */

const id = (prefix: string) => `${prefix}-${crypto.randomBytes(4).toString("hex")}`;
const nowIso = () => new Date().toISOString();

// ---------- Binance futures paper book ----------

export interface PaperBinancePosition {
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
  stopLoss?: number;
  takeProfit?: number;
}

export interface OrderRecord {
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
  source: "ui" | "webhook" | "close";
  mode: string;
}

class PaperBinanceBook {
  wallet = config.PAPER_BALANCE_USDT;
  positions: PaperBinancePosition[] = [];
  realizedToday = 0;
  private dayStart = istStartOfDay();

  private rollDay() {
    const start = istStartOfDay();
    if (start !== this.dayStart) {
      this.dayStart = start;
      this.realizedToday = 0;
    }
  }

  private recompute(p: PaperBinancePosition) {
    const dir = p.side === "LONG" ? 1 : -1;
    p.pnl = dir * (p.markPrice - p.entryPrice) * p.size;
    p.pnlPercent = p.margin > 0 ? (p.pnl / p.margin) * 100 : 0;
  }

  updateMark(symbol: string, price: number) {
    for (const p of this.positions) {
      if (p.symbol === symbol) {
        p.markPrice = price;
        this.recompute(p);
      }
    }
  }

  get unrealized() {
    return this.positions.reduce((s, p) => s + p.pnl, 0);
  }

  get usedMargin() {
    return this.positions.reduce((s, p) => s + p.margin, 0);
  }

  account() {
    this.rollDay();
    const unrealized = this.unrealized;
    return {
      totalWalletBalance: this.wallet,
      availableBalance: Math.max(0, this.wallet + unrealized - this.usedMargin),
      totalUnrealizedPnl: unrealized,
      marginBalance: this.wallet + unrealized,
      maintMargin: this.usedMargin * 0.05,
      marginRatio: this.wallet + unrealized > 0 ? ((this.usedMargin * 0.05) / (this.wallet + unrealized)) * 100 : 0,
      currency: "USDT",
    };
  }

  dailyPnl() {
    this.rollDay();
    return this.realizedToday + this.unrealized;
  }

  open(o: { symbol: string; side: "BUY" | "SELL"; qty: number; price: number; leverage: number; stopLoss?: number; takeProfit?: number }) {
    const side = o.side === "BUY" ? "LONG" : "SHORT";
    const margin = (o.price * o.qty) / o.leverage;
    if (margin > this.account().availableBalance) {
      throw new HttpError(422, `Insufficient paper balance: needs ${margin.toFixed(2)} USDT margin.`);
    }
    const existing = this.positions.find((p) => p.symbol === o.symbol && p.side === side);
    if (existing) {
      const size = existing.size + o.qty;
      existing.entryPrice = (existing.entryPrice * existing.size + o.price * o.qty) / size;
      existing.size = size;
      existing.margin += margin;
      existing.leverage = o.leverage;
      existing.markPrice = o.price;
      if (o.stopLoss) existing.stopLoss = o.stopLoss;
      if (o.takeProfit) existing.takeProfit = o.takeProfit;
      this.recompute(existing);
    } else {
      const pos: PaperBinancePosition = {
        id: id("paper-bin"),
        symbol: o.symbol,
        pair: `${o.symbol.replace("USDT", "")} / USDT`,
        side,
        size: o.qty,
        entryPrice: o.price,
        markPrice: o.price,
        liqPrice: side === "LONG" ? o.price * (1 - 0.9 / o.leverage) : o.price * (1 + 0.9 / o.leverage),
        leverage: o.leverage,
        marginType: "CROSS",
        margin,
        pnl: 0,
        pnlPercent: 0,
        stopLoss: o.stopLoss || undefined,
        takeProfit: o.takeProfit || undefined,
      };
      this.positions.unshift(pos);
    }
    return id("PAPER");
  }

  close(positionId: string, price: number) {
    const pos = this.positions.find((p) => p.id === positionId);
    if (!pos) throw new HttpError(404, "Paper position not found.");
    pos.markPrice = price;
    this.recompute(pos);
    this.rollDay();
    this.wallet += pos.pnl;
    this.realizedToday += pos.pnl;
    this.positions = this.positions.filter((p) => p.id !== positionId);
    return pos;
  }
}

// ---------- Angel One paper book ----------

export interface PaperAngelPosition {
  id: string;
  symbol: string;
  symbolToken: string;
  tradingSymbol: string;
  exchange: string;
  type: "BUY" | "SELL";
  productType: string;
  qty: number;
  buyPrice: number;
  ltp: number;
  pnl: number;
  pnlPercent: number;
  margin: number;
}

export interface AngelOrderRecord {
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
  source?: "ui" | "webhook" | "close";
}

class PaperAngelBook {
  cash = config.PAPER_BALANCE_INR;
  positions: PaperAngelPosition[] = [];
  orders: AngelOrderRecord[] = [];
  realizedToday = 0;
  private dayStart = istStartOfDay();

  private rollDay() {
    const start = istStartOfDay();
    if (start !== this.dayStart) {
      this.dayStart = start;
      this.realizedToday = 0;
    }
  }

  get usedMargin() {
    return this.positions.reduce((s, p) => s + p.margin, 0);
  }

  funds() {
    this.rollDay();
    return {
      availableCash: this.cash - this.usedMargin,
      collateralMargin: 0,
      usedMargin: this.usedMargin,
      totalBalance: this.cash,
      todaysPnl: this.realizedToday,
    };
  }

  dailyPnl() {
    this.rollDay();
    return this.realizedToday;
  }

  open(o: { symbol: string; exchange: string; side: "BUY" | "SELL"; productType: string; orderType: string; qty: number; price: number; source: "ui" | "webhook" }) {
    const margin = (o.price * o.qty) / (o.productType === "INTRADAY" ? 5 : 1);
    if (margin > this.funds().availableCash) {
      throw new HttpError(422, `Insufficient paper funds: needs ₹${margin.toLocaleString("en-IN", { maximumFractionDigits: 2 })} margin.`);
    }
    const existing = this.positions.find((p) => p.symbol === o.symbol && p.productType === o.productType && p.type === o.side);
    if (existing) {
      const qty = existing.qty + o.qty;
      existing.buyPrice = (existing.buyPrice * existing.qty + o.price * o.qty) / qty;
      existing.qty = qty;
      existing.margin += margin;
      existing.ltp = o.price;
    } else {
      this.positions.unshift({
        id: id("paper-angel"),
        symbol: o.symbol,
        symbolToken: "",
        tradingSymbol: o.symbol,
        exchange: o.exchange,
        type: o.side,
        productType: o.productType,
        qty: o.qty,
        buyPrice: o.price,
        ltp: o.price,
        pnl: 0,
        pnlPercent: 0,
        margin,
      });
    }
    const order: AngelOrderRecord = {
      orderId: id("PAPER"),
      symbol: o.symbol,
      exchange: o.exchange,
      type: o.side,
      productType: o.productType,
      orderType: o.orderType,
      qty: o.qty,
      price: o.price,
      status: "COMPLETE (PAPER)",
      timestamp: nowIso(),
      source: o.source,
    };
    this.orders.unshift(order);
    this.orders = this.orders.slice(0, 200);
    return order;
  }

  /** No live NSE prices yet (Phase 2), so paper positions square off at their entry price. */
  squareOffAll() {
    this.rollDay();
    const closed = this.positions.length;
    for (const p of this.positions) {
      this.orders.unshift({
        orderId: id("PAPER"),
        symbol: p.symbol,
        exchange: p.exchange,
        type: p.type === "BUY" ? "SELL" : "BUY",
        productType: p.productType,
        orderType: "MARKET",
        qty: p.qty,
        price: p.ltp,
        status: "COMPLETE (PAPER)",
        timestamp: nowIso(),
        source: "close",
      });
      this.realizedToday += p.pnl;
      this.cash += p.pnl;
    }
    this.positions = [];
    return closed;
  }
}

export const paperBinance = new PaperBinanceBook();
export const paperAngel = new PaperAngelBook();
