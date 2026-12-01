import { z } from "zod";
import { HttpError, log } from "./http";
import { BinanceLiveEngine } from "./liveBrokerEngine";
import { paperBinance, type OrderRecord } from "./paper";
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
  .transform((s) => s.replace("/", "").replace(/\s+/g, "").toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9]{5,20}$/, "is not a valid Binance symbol"));

export const binanceOrderSchema = z.object({
  symbol: binanceSymbol,
  side: z.enum(["BUY", "SELL"]),
  type: z.enum(["MARKET", "LIMIT"]).default("MARKET"),
  quantity: z.coerce.number().positive(),
  price: z.coerce.number().nonnegative().optional(),
  leverage: z.coerce.number().int().min(1).max(125).default(1),
  stopLoss: z.coerce.number().nonnegative().optional(),
  takeProfit: z.coerce.number().nonnegative().optional(),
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
}

async function wrap<T>(status: number, prefix: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(status, `${prefix}: ${(err as Error).message}`);
  }
}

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
    orders: orderLog[mode],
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

export async function placeBinanceOrder(input: BinanceOrderInput, ctx: OrderContext) {
  const mode = assertExpectedMode(ctx.expectedMode);
  if (mode === "LIVE" && ctx.source === "ui" && !ctx.confirmLive) {
    throw new HttpError(400, "Live orders need explicit confirmation.");
  }
  assertKillSwitchOff();
  assertLeverage(input.leverage);
  if (input.type === "LIMIT" && !input.price) throw new HttpError(400, "LIMIT orders need a price.");

  const refPrice =
    input.type === "LIMIT"
      ? input.price!
      : await wrap(503, "Could not get a market price, so the order was blocked", () =>
          BinanceLiveEngine.getMarkPrice(binanceNetworkFor(mode), input.symbol)
        );
  const notional = refPrice * input.quantity;
  assertOrderNotional("USDT", notional);
  assertDailyLoss("USDT", await dailyPnl(mode));

  const warnings: string[] = [];
  if (input.stopLoss || input.takeProfit) {
    warnings.push(
      mode === "SIMULATION"
        ? "Paper stop-loss/take-profit are recorded but not triggered automatically."
        : "Stop-loss/take-profit were NOT placed on Binance (coming in Phase 2). Set them on Binance yourself."
    );
  }

  let order: OrderRecord;
  if (mode === "SIMULATION") {
    const orderId = paperBinance.open({
      symbol: input.symbol,
      side: input.side,
      qty: input.quantity,
      price: refPrice,
      leverage: input.leverage,
      stopLoss: input.stopLoss,
      takeProfit: input.takeProfit,
    });
    order = {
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
      source: ctx.source,
      mode,
    };
    if (input.type === "LIMIT") warnings.push("Paper LIMIT orders fill immediately at the limit price.");
  } else {
    const creds = binanceCredsFor(mode);
    log("order.binance.submit", { mode, source: ctx.source, ...input, refPrice, notional });
    const res = await wrap(502, "Binance rejected the order", () =>
      BinanceLiveEngine.placeOrder(creds, {
        symbol: input.symbol,
        side: input.side,
        type: input.type,
        quantity: input.quantity,
        price: input.price,
        leverage: input.leverage,
      })
    );
    order = { ...res, time: new Date().toISOString(), source: ctx.source, mode };
  }

  record(mode, order);
  log("order.binance.result", { mode, source: ctx.source, orderId: order.orderId, status: order.status });
  const label = mode === "SIMULATION" ? "Paper order" : mode === "TESTNET" ? "Testnet order" : "LIVE order";
  return {
    message: `${label} ${order.status}: ${input.side} ${input.quantity} ${input.symbol} (ID ${order.orderId})`,
    order,
    warnings,
    mode,
  };
}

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
  log("order.binance.close_submit", { mode, symbol: pos.symbol, side: pos.side, size: pos.size });
  const res = await wrap(502, `Binance close for ${pos.symbol} failed`, () =>
    BinanceLiveEngine.closePosition(creds, pos.symbol, pos.side, pos.size)
  );
  record(mode, { ...res, time: new Date().toISOString(), source: "close", mode });
  return `${pos.symbol} ${pos.side} close order ${res.status} (ID ${res.orderId})`;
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
