import { z } from "zod";
import { config } from "./config";
import { formatOnGrid, isOnGrid, snap } from "./decimal";
import { HttpError, log } from "./http";
import { BinanceLiveEngine, type BinanceCredentials, type BinanceSymbolRules } from "./liveBrokerEngine";
import { paperBinance, type OrderRecord } from "./paper";
import { recentOrders, saveOrder } from "./store";
import { assertDailyLoss, assertLeverage, assertOrderNotional } from "./risk";
import {
  assertExpectedMode,
  assertKillSwitchOff,
  binanceCredsFor,
  binanceNetworkFor,
  brokerConfig,
  istStartOfDay,
  type TradingMode,
} from "./tradingState";

export const binanceSymbol = z
  .string()
  .transform((s) => s.replace("/", "").replace(/\s+/g, "").toUpperCase().replace(/\.P$/, ""))
  .pipe(z.string().regex(/^[A-Z0-9]{5,20}$/, "is not a valid Binance symbol"));

const optionalPrice = z.preprocess((v) => (v === "" || v === 0 || v === "0" ? undefined : v), z.coerce.number().positive().optional());

export const binanceOrderSchema = z.object({
  symbol: binanceSymbol,
  side: z.enum(["BUY", "SELL"]),
  type: z.enum(["MARKET", "LIMIT"]).default("MARKET"),
  quantity: z.coerce.number().positive(),
  price: optionalPrice,
  leverage: z.coerce.number().int().min(1).max(125).default(1),
  stopLoss: optionalPrice,
  takeProfit: optionalPrice,
});
export type BinanceOrderInput = z.infer<typeof binanceOrderSchema>;

export interface OrderContext {
  expectedMode?: TradingMode;
  /** The UI's explicit "yes, real money" confirmation. Required for LIVE UI orders. */
  confirmLive?: boolean;
  source: "ui" | "webhook";
}

// Orders placed through TradeVisor, per mode (in memory until the Phase 3 database).
const orderLog: Record<TradingMode, OrderRecord[]> = { SIMULATION: [], TESTNET: [], LIVE: [] };

function record(mode: TradingMode, order: OrderRecord) {
  orderLog[mode].unshift(order);
  orderLog[mode] = orderLog[mode].slice(0, 200);
  saveOrder(
    {
      broker: "binance",
      mode,
      source: order.source,
      orderId: order.orderId,
      symbol: order.symbol,
      side: order.side,
      type: order.type,
      qty: order.executedQty || order.origQty,
      price: order.avgPrice || order.price,
      status: order.status,
    },
    order
  );
}

const ordersFor = (mode: TradingMode) => recentOrders<OrderRecord>("binance", mode) ?? orderLog[mode];

async function wrap<T>(status: number, prefix: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(status, `${prefix}: ${(err as Error).message}`);
  }
}

const nearest = (value: number, step: string) => {
  const lo = snap(value, step, "floor");
  const hi = snap(value, step, "ceil");
  return lo === hi ? formatOnGrid(lo, step) : `${formatOnGrid(lo, step)} or ${formatOnGrid(hi, step)}`;
};

// ---------- Validation ----------

interface PreparedOrder {
  quantity: string;
  price?: string;
  stopLoss?: string;
  takeProfit?: string;
}

/** Checks the order against Binance's own rules so it is rejected here with a clear message, not by Binance. */
export function prepareAgainstRules(input: BinanceOrderInput, rules: BinanceSymbolRules, refPrice: number): PreparedOrder {
  if (rules.status !== "TRADING") throw new HttpError(422, `${input.symbol} is not trading on Binance right now (${rules.status}).`);

  const step = input.type === "MARKET" ? rules.marketStepSize : rules.stepSize;
  if (!isOnGrid(input.quantity, step)) {
    throw new HttpError(422, `Quantity ${input.quantity} must be a multiple of ${step} for ${input.symbol} (nearest: ${nearest(input.quantity, step)}).`);
  }
  if (input.quantity < rules.minQty) throw new HttpError(422, `Minimum quantity for ${input.symbol} is ${rules.minQty}.`);
  const maxQty = input.type === "MARKET" ? rules.marketMaxQty : rules.maxQty;
  if (input.quantity > maxQty) throw new HttpError(422, `Maximum ${input.type} quantity for ${input.symbol} is ${maxQty}.`);

  const checkPrice = (label: string, value: number | undefined) => {
    if (value === undefined) return undefined;
    if (!isOnGrid(value, rules.tickSize)) {
      throw new HttpError(422, `${label} ${value} must be a multiple of ${rules.tickSize} (nearest: ${nearest(value, rules.tickSize)}).`);
    }
    return formatOnGrid(value, rules.tickSize);
  };

  const notional = refPrice * input.quantity;
  if (notional < rules.minNotional) {
    throw new HttpError(422, `Binance's minimum order value for ${input.symbol} is ${rules.minNotional} USDT; this order is about ${notional.toFixed(2)} USDT.`);
  }

  return {
    quantity: formatOnGrid(input.quantity, step),
    price: input.type === "LIMIT" ? checkPrice("Limit price", input.price) : undefined,
    stopLoss: checkPrice("Stop-loss", input.stopLoss),
    takeProfit: checkPrice("Take-profit", input.takeProfit),
  };
}

/** A long's stop sits below the entry and its target above; a short is the mirror image. */
export function assertProtectionSides(side: "BUY" | "SELL", refPrice: number, stopLoss?: number, takeProfit?: number) {
  const ref = refPrice.toLocaleString("en-US", { maximumFractionDigits: 8 });
  if (side === "BUY") {
    if (stopLoss !== undefined && stopLoss >= refPrice) throw new HttpError(400, `For a BUY, the stop-loss must be below the current price (${ref}).`);
    if (takeProfit !== undefined && takeProfit <= refPrice) throw new HttpError(400, `For a BUY, the take-profit must be above the current price (${ref}).`);
  } else {
    if (stopLoss !== undefined && stopLoss <= refPrice) throw new HttpError(400, `For a SELL, the stop-loss must be above the current price (${ref}).`);
    if (takeProfit !== undefined && takeProfit >= refPrice) throw new HttpError(400, `For a SELL, the take-profit must be below the current price (${ref}).`);
  }
}

// ---------- Data ----------

async function dailyPnl(mode: TradingMode): Promise<number> {
  if (mode === "SIMULATION") return paperBinance.dailyPnl();
  const creds = binanceCredsFor(mode);
  return wrap(503, "Could not check today's loss, so the order was blocked", async () => {
    const [income, account] = await Promise.all([
      BinanceLiveEngine.getIncomeSince(creds, istStartOfDay()),
      BinanceLiveEngine.getAccount(creds),
    ]);
    return income + account.totalUnrealizedPnl;
  });
}

async function refreshPaperMarks() {
  const symbols = [...new Set(paperBinance.positions.map((p) => p.symbol))];
  await Promise.all(
    symbols.map(async (s) => {
      try {
        paperBinance.updateMark(s, await BinanceLiveEngine.getMarkPrice("MAINNET", s));
      } catch {
        // Keep the last known mark; the overview still shows the paper book.
      }
    })
  );
}

export async function getBinanceOverview() {
  const mode: TradingMode = assertExpectedMode(undefined);
  const base = {
    mode,
    network: binanceNetworkFor(mode),
    configured: { mainnet: brokerConfig.binanceMainnet, testnet: brokerConfig.binanceTestnet },
    requireStopLoss: config.REQUIRE_STOP_LOSS && mode !== "SIMULATION",
    orders: ordersFor(mode),
  };
  if (mode === "SIMULATION") {
    await refreshPaperMarks();
    return { ...base, source: "paper" as const, account: paperBinance.account(), positions: paperBinance.positions };
  }
  const creds = binanceCredsFor(mode);
  const [account, positions] = await wrap(502, "Binance account sync failed", () =>
    Promise.all([BinanceLiveEngine.getAccount(creds), BinanceLiveEngine.getPositions(creds)])
  );
  return { ...base, source: "broker" as const, account, positions };
}

/** Public trading rules for a symbol, so the UI can show step and tick sizes. */
export async function getBinanceSymbolInfo(symbol: string) {
  const mode = assertExpectedMode(undefined);
  const network = binanceNetworkFor(mode);
  const [rules, markPrice] = await wrap(502, "Could not load Binance symbol info", () =>
    Promise.all([BinanceLiveEngine.getSymbolRules(network, symbol), BinanceLiveEngine.getMarkPrice(network, symbol)])
  );
  return { rules, markPrice };
}

// ---------- Orders ----------

export async function placeBinanceOrder(input: BinanceOrderInput, ctx: OrderContext) {
  const mode = assertExpectedMode(ctx.expectedMode);
  if (mode === "LIVE" && ctx.source === "ui" && !ctx.confirmLive) {
    throw new HttpError(400, "Live orders need explicit confirmation.");
  }
  assertKillSwitchOff();
  assertLeverage(input.leverage);
  if (input.type === "LIMIT" && !input.price) throw new HttpError(400, "LIMIT orders need a price.");

  const realBroker = mode !== "SIMULATION";
  if (realBroker && config.REQUIRE_STOP_LOSS && !input.stopLoss) {
    throw new HttpError(400, "A stop-loss is required for orders sent to Binance (REQUIRE_STOP_LOSS=true).");
  }
  if (realBroker && input.type === "LIMIT" && (input.stopLoss || input.takeProfit)) {
    throw new HttpError(400, "Stop-loss/take-profit currently need a MARKET entry, because they can only be attached once the position exists.");
  }

  const network = binanceNetworkFor(mode);
  const [rules, markPrice] = await wrap(503, "Could not load Binance market data, so the order was blocked", () =>
    Promise.all([BinanceLiveEngine.getSymbolRules(network, input.symbol), BinanceLiveEngine.getMarkPrice(network, input.symbol)])
  );
  const refPrice = input.type === "LIMIT" ? input.price! : markPrice;
  const prepared = prepareAgainstRules(input, rules, refPrice);
  assertProtectionSides(input.side, markPrice, input.stopLoss, input.takeProfit);
  const notional = refPrice * input.quantity;
  assertOrderNotional("USDT", notional);
  assertDailyLoss("USDT", await dailyPnl(mode));

  const label = mode === "SIMULATION" ? "Paper order" : mode === "TESTNET" ? "Testnet order" : "LIVE order";
  if (mode === "SIMULATION") return placePaper(input, refPrice, label);

  const creds = binanceCredsFor(mode);
  return placeOnBinance(input, prepared, rules, creds, mode, ctx, { refPrice, notional, label });
}

function placePaper(input: BinanceOrderInput, refPrice: number, label: string) {
  const mode: TradingMode = "SIMULATION";
  const opposite = paperBinance.positions.find((p) => p.symbol === input.symbol && p.side !== (input.side === "BUY" ? "LONG" : "SHORT"));
  if (opposite) {
    throw new HttpError(409, `You have an open ${opposite.side} on ${input.symbol}. Close it first; opposite orders are not netted.`);
  }
  const warnings: string[] = [];
  const orderId = paperBinance.open({
    symbol: input.symbol,
    side: input.side,
    qty: input.quantity,
    price: refPrice,
    leverage: input.leverage,
    stopLoss: input.stopLoss,
    takeProfit: input.takeProfit,
  });
  if (input.stopLoss || input.takeProfit) warnings.push("Paper stop-loss/take-profit are recorded but not triggered automatically.");
  if (input.type === "LIMIT") warnings.push("Paper LIMIT orders fill immediately at the limit price.");
  const order: OrderRecord = {
    orderId,
    symbol: input.symbol,
    side: input.side,
    type: input.type,
    origQty: input.quantity,
    executedQty: input.quantity,
    price: refPrice,
    avgPrice: refPrice,
    status: "FILLED (PAPER)",
    time: new Date().toISOString(),
    source: "ui",
    mode,
  };
  record(mode, order);
  return { message: `${label} ${order.status}: ${input.side} ${input.quantity} ${input.symbol} (ID ${orderId})`, order, warnings, mode };
}

async function placeOnBinance(
  input: BinanceOrderInput,
  prepared: PreparedOrder,
  rules: BinanceSymbolRules,
  creds: BinanceCredentials,
  mode: TradingMode,
  ctx: OrderContext,
  meta: { refPrice: number; notional: number; label: string }
) {
  const [hedge, positions] = await wrap(502, "Could not check your Binance account", () =>
    Promise.all([BinanceLiveEngine.isHedgeMode(creds), BinanceLiveEngine.getPositions(creds)])
  );
  if (hedge) {
    throw new HttpError(400, "Your Binance futures account is in Hedge Mode. TradeVisor supports One-way Mode only; switch it in Binance's futures preferences.");
  }
  const orderSide = input.side === "BUY" ? "LONG" : "SHORT";
  const opposite = positions.find((p) => p.symbol === input.symbol && p.side !== orderSide);
  if (opposite) {
    throw new HttpError(409, `You have an open ${opposite.side} on ${input.symbol}. Close it first; opposite orders are not netted.`);
  }

  log("order.binance.submit", { mode, source: ctx.source, ...input, refPrice: meta.refPrice, notional: meta.notional });
  const res = await wrap(502, "Binance rejected the order", () =>
    BinanceLiveEngine.placeOrder(creds, {
      symbol: input.symbol,
      side: input.side,
      type: input.type,
      quantity: prepared.quantity,
      price: prepared.price,
      leverage: input.leverage,
    })
  );
  const order: OrderRecord = { ...res, time: new Date().toISOString(), source: ctx.source, mode };
  record(mode, order);
  log("order.binance.result", { mode, source: ctx.source, orderId: order.orderId, status: order.status, executedQty: order.executedQty });

  const warnings: string[] = [];
  const protections: string[] = [];
  if (prepared.stopLoss || prepared.takeProfit) {
    if (order.executedQty <= 0) {
      warnings.push(`The entry is ${order.status} and not filled yet, so no stop-loss/take-profit was placed. Set them on Binance yourself.`);
    } else {
      const exitSide = input.side === "BUY" ? "SELL" : "BUY";
      // closePosition orders cover the whole position, so replace any older ones on this symbol.
      try {
        await BinanceLiveEngine.cancelProtectiveOrders(creds, input.symbol);
      } catch (err) {
        warnings.push(`Could not cancel older stop/target orders on ${input.symbol}: ${(err as Error).message}`);
      }

      if (prepared.stopLoss) {
        try {
          await BinanceLiveEngine.placeProtectiveOrder(creds, { symbol: input.symbol, side: exitSide, type: "STOP_MARKET", triggerPrice: prepared.stopLoss });
          protections.push(`stop-loss @ ${prepared.stopLoss}`);
        } catch (err) {
          throw await flattenUnprotected(creds, mode, input.symbol, rules, (err as Error).message);
        }
      }
      if (prepared.takeProfit) {
        try {
          await BinanceLiveEngine.placeProtectiveOrder(creds, { symbol: input.symbol, side: exitSide, type: "TAKE_PROFIT_MARKET", triggerPrice: prepared.takeProfit });
          protections.push(`take-profit @ ${prepared.takeProfit}`);
        } catch (err) {
          warnings.push(`Take-profit was rejected by Binance (${(err as Error).message}). ${prepared.stopLoss ? "The stop-loss is in place." : ""}`);
        }
      }
      log("order.binance.protection", { mode, symbol: input.symbol, protections });
    }
  }

  return {
    message: `${meta.label} ${order.status}: ${input.side} ${prepared.quantity} ${input.symbol} (ID ${order.orderId})${
      protections.length ? ` with ${protections.join(" and ")}` : ""
    }`,
    order,
    warnings,
    mode,
  };
}

/** The entry filled but its stop-loss was rejected: never leave a real position without one. */
async function flattenUnprotected(creds: BinanceCredentials, mode: TradingMode, symbol: string, rules: BinanceSymbolRules, reason: string) {
  log("order.binance.protection_failed", { mode, symbol, reason });
  try {
    const pos = (await BinanceLiveEngine.getPositions(creds)).find((p) => p.symbol === symbol);
    if (pos) {
      const res = await BinanceLiveEngine.closePosition(creds, symbol, pos.side, formatOnGrid(pos.size, rules.marketStepSize));
      record(mode, { ...res, time: new Date().toISOString(), source: "close", mode });
      try {
        await BinanceLiveEngine.cancelProtectiveOrders(creds, symbol);
      } catch {
        // Nothing left to protect; a stray take-profit cannot open a position (closePosition).
      }
    }
    log("order.binance.flattened", { mode, symbol });
    return new HttpError(502, `The entry filled but Binance rejected the stop-loss (${reason}). The position was closed at market so it is not left unprotected.`);
  } catch (err) {
    log("order.binance.flatten_failed", { mode, symbol, error: (err as Error).message });
    return new HttpError(
      502,
      `URGENT: the entry filled, Binance rejected the stop-loss (${reason}), AND closing the position failed (${(err as Error).message}). Close ${symbol} on Binance manually now.`
    );
  }
}

// ---------- Closing ----------

async function closeOne(mode: TradingMode, positionId: string) {
  if (mode === "SIMULATION") {
    const pos = paperBinance.positions.find((p) => p.id === positionId);
    if (!pos) throw new HttpError(404, "Position not found.");
    let price = pos.markPrice;
    try {
      price = await BinanceLiveEngine.getMarkPrice("MAINNET", pos.symbol);
    } catch {
      // Fall back to the last known mark for paper closes.
    }
    const closed = paperBinance.close(positionId, price);
    record(mode, {
      orderId: `PAPER-CLOSE-${Date.now()}`,
      symbol: closed.symbol,
      side: closed.side === "LONG" ? "SELL" : "BUY",
      type: "MARKET",
      origQty: closed.size,
      executedQty: closed.size,
      price,
      avgPrice: price,
      status: "FILLED (PAPER)",
      time: new Date().toISOString(),
      source: "close",
      mode,
    });
    return `${closed.symbol} ${closed.side} closed (paper PnL ${closed.pnl.toFixed(2)} USDT)`;
  }

  // Live/testnet: always use the broker's own size, never a size sent by the browser.
  const creds = binanceCredsFor(mode);
  const positions = await wrap(502, "Could not load Binance positions", () => BinanceLiveEngine.getPositions(creds));
  const pos = positions.find((p) => p.id === positionId);
  if (!pos) throw new HttpError(404, "That position is no longer open on Binance.");
  const rules = await wrap(502, "Could not load Binance trading rules", () => BinanceLiveEngine.getSymbolRules(creds.network, pos.symbol));
  log("order.binance.close_submit", { mode, symbol: pos.symbol, side: pos.side, size: pos.size });
  const res = await wrap(502, `Binance close for ${pos.symbol} failed`, () =>
    BinanceLiveEngine.closePosition(creds, pos.symbol, pos.side, formatOnGrid(pos.size, rules.marketStepSize))
  );
  record(mode, { ...res, time: new Date().toISOString(), source: "close", mode });
  let note = "";
  try {
    await BinanceLiveEngine.cancelProtectiveOrders(creds, pos.symbol);
  } catch (err) {
    note = ` (Could not cancel its stop/target orders: ${(err as Error).message}. Check Binance.)`;
  }
  return `${pos.symbol} ${pos.side} close order ${res.status} (ID ${res.orderId})${note}`;
}

/** Closing is allowed even when the kill switch or daily-loss limit is active. */
export async function closeBinancePosition(positionId: string, expectedMode?: TradingMode) {
  const mode = assertExpectedMode(expectedMode);
  return { message: await closeOne(mode, positionId) };
}

export async function closeAllBinance(expectedMode?: TradingMode) {
  const mode = assertExpectedMode(expectedMode);
  const ids =
    mode === "SIMULATION"
      ? paperBinance.positions.map((p) => p.id)
      : (await wrap(502, "Could not load Binance positions", () => BinanceLiveEngine.getPositions(binanceCredsFor(mode)))).map((p) => p.id);

  const results = await Promise.allSettled(ids.map((id) => closeOne(mode, id)));
  const failures = results.flatMap((r) => (r.status === "rejected" ? [(r.reason as Error).message] : []));
  if (failures.length) {
    throw new HttpError(502, `${failures.length} of ${ids.length} positions could NOT be closed: ${failures.join(" | ")}`);
  }
  return { message: ids.length ? `Closed all ${ids.length} Binance positions.` : "No open Binance positions." };
}
