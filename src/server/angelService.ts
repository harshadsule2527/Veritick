import { z } from "zod";
import { config } from "./config";
import { HttpError, log } from "./http";
import { AngelOneLiveEngine } from "./liveBrokerEngine";
import { paperAngel, type AngelOrderRecord } from "./paper";
import { assertDailyLoss, assertOrderNotional } from "./risk";
import type { OrderContext } from "./binanceService";
import {
  angelCreds,
  assertExpectedMode,
  assertKillSwitchOff,
  brokerConfig,
  getAngelSession,
  setAngelSession,
  type TradingMode,
} from "./tradingState";

export const angelOrderSchema = z.object({
  symbol: z.string().trim().min(1).max(60).transform((s) => s.toUpperCase()),
  symbolToken: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{1,10}$/, "must be numeric").optional()),
  exchange: z.enum(["NSE", "BSE", "NFO", "BFO", "MCX", "CDS"]).default("NSE"),
  side: z.enum(["BUY", "SELL"]),
  productType: z.enum(["INTRADAY", "DELIVERY", "CARRYFORWARD"]).default("INTRADAY"),
  orderType: z.enum(["MARKET", "LIMIT"]).default("MARKET"),
  qty: z.coerce.number().int().positive(),
  price: z.coerce.number().nonnegative().optional(),
});
export type AngelOrderInput = z.infer<typeof angelOrderSchema>;

/** Angel One has no sandbox: only LIVE mode talks to the broker. */
const isLive = (mode: TradingMode) => mode === "LIVE";

// Orders placed through TradeVisor in LIVE mode (the broker order book is also shown).
let liveOrderLog: AngelOrderRecord[] = [];

async function wrap<T>(status: number, prefix: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const message = (err as Error).message;
    // Expired/invalid session tokens: drop the session so the UI asks for a fresh login.
    if (/AG8001|AG8002|invalid token|token expired/i.test(message)) setAngelSession(null);
    throw new HttpError(status, `${prefix}: ${message}`);
  }
}

export function angelSessionInfo() {
  const s = getAngelSession();
  return s ? { connected: true, clientCode: s.clientCode, clientName: s.clientName, connectedAt: s.connectedAt } : { connected: false };
}

export async function angelLogin(totp: string, pin?: string) {
  if (!brokerConfig.angel) throw new HttpError(400, "Angel One is not configured. Set ANGEL_CLIENT_CODE and ANGEL_API_KEY on the server.");
  const usePin = config.ANGEL_PIN || pin;
  if (!usePin) throw new HttpError(400, "Angel One PIN is required (or set ANGEL_PIN on the server).");
  const clientCode = config.ANGEL_CLIENT_CODE!.toUpperCase();
  const tokens = await wrap(502, "Angel One login failed", () =>
    AngelOneLiveEngine.login({ clientCode, apiKey: config.ANGEL_API_KEY!, pin: usePin, totp })
  );
  let clientName = clientCode;
  try {
    clientName = (await AngelOneLiveEngine.getProfile({ clientCode, apiKey: config.ANGEL_API_KEY!, jwtToken: tokens.jwtToken })).name;
  } catch {
    // Profile is cosmetic; the session is valid without it.
  }
  setAngelSession({ ...tokens, clientCode, clientName, connectedAt: new Date().toISOString() });
  return { message: `Angel One connected for ${clientCode}.`, session: angelSessionInfo() };
}

export function angelLogout() {
  setAngelSession(null);
  return { message: "Angel One session cleared." };
}

export async function getAngelOverview() {
  const mode = assertExpectedMode(undefined);
  const base = { mode, configured: brokerConfig.angel, pinConfigured: brokerConfig.angelPin, session: angelSessionInfo() };
  if (!isLive(mode)) {
    return {
      ...base,
      source: "paper" as const,
      note: mode === "TESTNET" ? "Angel One has no testnet, so it uses paper trading in TESTNET mode." : undefined,
      funds: paperAngel.funds(),
      positions: paperAngel.positions,
      orders: paperAngel.orders,
    };
  }
  if (!getAngelSession()) {
    return { ...base, source: "broker" as const, needsLogin: true, funds: null, positions: [], orders: liveOrderLog };
  }
  const creds = angelCreds();
  const [funds, positions, orders] = await wrap(502, "Angel One sync failed", () =>
    Promise.all([AngelOneLiveEngine.getRMSFunds(creds), AngelOneLiveEngine.getPositions(creds), AngelOneLiveEngine.getOrderBook(creds)])
  );
  return { ...base, source: "broker" as const, funds, positions, orders };
}

export async function placeAngelOrder(input: AngelOrderInput, ctx: OrderContext) {
  const mode = assertExpectedMode(ctx.expectedMode);
  if (isLive(mode) && ctx.source === "ui" && !ctx.confirmLive) throw new HttpError(400, "Live orders need explicit confirmation.");
  assertKillSwitchOff();
  if (input.orderType === "LIMIT" && !input.price) throw new HttpError(400, "LIMIT orders need a price.");

  if (!isLive(mode)) {
    if (!input.price) throw new HttpError(400, "Paper orders need a price until live NSE market data is added (Phase 2).");
    assertOrderNotional("INR", input.price * input.qty);
    assertDailyLoss("INR", paperAngel.dailyPnl());
    const order = paperAngel.open({ ...input, side: input.side, price: input.price, source: ctx.source });
    log("order.angel.paper", { mode, source: ctx.source, orderId: order.orderId, symbol: input.symbol, qty: input.qty });
    return { message: `Paper order filled: ${input.side} ${input.qty} ${input.symbol} @ ₹${input.price} (ID ${order.orderId})`, order, warnings: [], mode };
  }

  if (!input.symbolToken) {
    throw new HttpError(
      400,
      "Angel One live orders need the instrument token (symbolToken) from Angel One's instrument list. Automatic lookup arrives in Phase 2."
    );
  }
  const creds = angelCreds();
  const refPrice =
    input.orderType === "LIMIT"
      ? input.price!
      : await wrap(503, "Could not get a market price, so the order was blocked", () =>
          AngelOneLiveEngine.getLtp(creds, input.exchange, input.symbol, input.symbolToken!)
        );
  const notional = refPrice * input.qty;
  assertOrderNotional("INR", notional);
  const funds = await wrap(503, "Could not check today's loss, so the order was blocked", () => AngelOneLiveEngine.getRMSFunds(creds));
  assertDailyLoss("INR", funds.todaysPnl);

  log("order.angel.submit", { mode, source: ctx.source, ...input, refPrice, notional });
  const res = await wrap(502, "Angel One rejected the order", () =>
    AngelOneLiveEngine.placeOrder(creds, {
      tradingSymbol: input.symbol,
      symbolToken: input.symbolToken!,
      exchange: input.exchange,
      side: input.side,
      productType: input.productType,
      orderType: input.orderType,
      qty: input.qty,
      price: input.price,
    })
  );
  const order: AngelOrderRecord = {
    orderId: res.orderId,
    symbol: input.symbol,
    exchange: input.exchange,
    type: input.side,
    productType: input.productType,
    orderType: input.orderType,
    qty: input.qty,
    price: refPrice,
    status: res.status,
    timestamp: new Date().toISOString(),
    source: ctx.source,
  };
  liveOrderLog = [order, ...liveOrderLog].slice(0, 200);
  log("order.angel.result", { mode, orderId: res.orderId, status: res.status });
  return {
    message: `LIVE order placed with Angel One (ID ${res.orderId}). Check the order book for the exchange's final status.`,
    order,
    warnings: [],
    mode,
  };
}

/** Allowed even when the kill switch or daily-loss limit is active. */
export async function squareOffAllAngel(expectedMode?: TradingMode) {
  const mode = assertExpectedMode(expectedMode);
  if (!isLive(mode)) {
    const count = paperAngel.squareOffAll();
    return { message: count ? `Squared off ${count} paper positions.` : "No open paper positions." };
  }
  const creds = angelCreds();
  const positions = await wrap(502, "Could not load Angel One positions", () => AngelOneLiveEngine.getPositions(creds));
  const results = await Promise.allSettled(
    positions.map((p) => {
      log("order.angel.squareoff_submit", { symbol: p.symbol, qty: p.qty, side: p.type });
      return AngelOneLiveEngine.placeOrder(creds, {
        tradingSymbol: p.symbol,
        symbolToken: p.symbolToken,
        exchange: p.exchange,
        side: p.type === "BUY" ? "SELL" : "BUY",
        productType: p.productType as "INTRADAY" | "DELIVERY" | "CARRYFORWARD",
        orderType: "MARKET",
        qty: p.qty,
      });
    })
  );
  const failures = results.flatMap((r, i) => (r.status === "rejected" ? [`${positions[i].symbol}: ${(r.reason as Error).message}`] : []));
  if (failures.length) {
    throw new HttpError(502, `${failures.length} of ${positions.length} positions could NOT be squared off: ${failures.join(" | ")}`);
  }
  return {
    message: positions.length
      ? `Square-off orders placed for all ${positions.length} positions. Confirm fills in the order book.`
      : "No open Angel One positions.",
  };
}
