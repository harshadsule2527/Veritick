import { z } from "zod";
import { config } from "./config";
import { formatOnGrid, isOnGrid, snap } from "./decimal";
import { HttpError, log } from "./http";
import { findByToken, findInstrument, searchInstruments, type Instrument } from "./instruments";
import { AngelOneLiveEngine, type AngelOneCredentials, type AngelProductType } from "./liveBrokerEngine";
import { paperAngel, type AngelOrderRecord } from "./paper";
import { recentOrders, saveOrder } from "./store";
import { assertDailyLoss, assertOrderNotional } from "./risk";
import type { OrderContext } from "./binanceService";
import { totp } from "./totp";
import {
  angelCreds,
  assertExpectedMode,
  assertKillSwitchOff,
  brokerConfig,
  getAngelSession,
  istStartOfDay,
  setAngelSession,
  type TradingMode,
} from "./tradingState";

const optionalPrice = z.preprocess((v) => (v === "" || v === 0 || v === "0" ? undefined : v), z.coerce.number().positive().optional());

export const angelOrderSchema = z.object({
  symbol: z.string().trim().min(1).max(60).transform((s) => s.toUpperCase()),
  symbolToken: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{1,10}$/, "must be numeric").optional()),
  exchange: z.enum(["NSE", "BSE", "NFO", "BFO", "MCX", "CDS"]).default("NSE"),
  side: z.enum(["BUY", "SELL"]),
  productType: z.enum(["INTRADAY", "DELIVERY", "CARRYFORWARD"]).default("INTRADAY"),
  orderType: z.enum(["MARKET", "LIMIT"]).default("MARKET"),
  qty: z.coerce.number().int().positive(),
  price: optionalPrice,
  stopLoss: optionalPrice,
  takeProfit: optionalPrice,
});
export type AngelOrderInput = z.infer<typeof angelOrderSchema>;

/** Polling for the entry fill before the stop-loss is placed (mutable for tests). */
export const angelTiming = { pollMs: 700, timeoutMs: 8000 };

const PENDING_STATUSES = ["open", "trigger pending", "open pending", "validation pending", "modify pending", "after market order req received"];

/** Angel One has no sandbox: only LIVE mode talks to the broker. */
const isLive = (mode: TradingMode) => mode === "LIVE";

// Orders placed through TradeVisor in LIVE mode (the broker order book is also shown).
let liveOrderLog: AngelOrderRecord[] = [];

function recordAngel(mode: TradingMode, order: AngelOrderRecord) {
  saveOrder(
    {
      broker: "angelone",
      mode,
      source: order.source ?? "ui",
      orderId: order.orderId,
      symbol: order.symbol,
      side: order.type,
      type: order.orderType,
      qty: order.qty,
      price: order.price,
      status: order.status,
    },
    order
  );
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// ---------- Session ----------

const autoLogin = {
  pausedForDay: 0, // set when you disconnect manually, so the server does not sign straight back in
  lastAttempt: 0,
  lastError: "",
  inFlight: null as Promise<unknown> | null,
};

export function angelSessionInfo() {
  const s = getAngelSession();
  const auto = { autoLogin: brokerConfig.angelAutoLogin, autoLoginError: autoLogin.lastError || undefined };
  return s
    ? { connected: true, clientCode: s.clientCode, clientName: s.clientName, connectedAt: s.connectedAt, ...auto }
    : { connected: false, ...auto };
}

/**
 * Returns today's session, signing in automatically when ANGEL_PIN and ANGEL_TOTP_SECRET are set.
 * Failed attempts are retried at most every 2 minutes so a bad secret cannot lock the account.
 */
export async function ensureAngelSession() {
  const existing = getAngelSession();
  if (existing || !brokerConfig.angelAutoLogin) return existing;
  if (autoLogin.pausedForDay === istStartOfDay()) return null;
  if (!autoLogin.inFlight) {
    if (Date.now() - autoLogin.lastAttempt < 120_000) return null;
    autoLogin.lastAttempt = Date.now();
    autoLogin.inFlight = angelLogin()
      .then(() => {
        autoLogin.lastError = "";
        log("angel.auto_login", { ok: true });
      })
      .catch((err) => {
        autoLogin.lastError = (err as Error).message;
        log("angel.auto_login", { ok: false, error: autoLogin.lastError });
      })
      .finally(() => {
        autoLogin.inFlight = null;
      });
  }
  await autoLogin.inFlight;
  return getAngelSession();
}

export async function angelLogin(totpCode?: string, pin?: string) {
  if (!brokerConfig.angel) throw new HttpError(400, "Angel One is not configured. Set ANGEL_CLIENT_CODE and ANGEL_API_KEY on the server.");
  const usePin = config.ANGEL_PIN || pin;
  if (!usePin) throw new HttpError(400, "Angel One PIN is required (or set ANGEL_PIN on the server).");
  const code = totpCode || (config.ANGEL_TOTP_SECRET ? totp(config.ANGEL_TOTP_SECRET) : "");
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, "Enter the 6-digit TOTP from your authenticator app.");
  const clientCode = config.ANGEL_CLIENT_CODE!.toUpperCase();
  autoLogin.pausedForDay = 0;
  const tokens = await wrap(502, "Angel One login failed", () =>
    AngelOneLiveEngine.login({ clientCode, apiKey: config.ANGEL_API_KEY!, pin: usePin, totp: code })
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
  autoLogin.pausedForDay = istStartOfDay();
  setAngelSession(null);
  return { message: "Angel One session cleared." };
}

// ---------- Instruments ----------

const publicInstrument = (i: Instrument) => ({
  symbol: i.symbol,
  token: i.token,
  exchange: i.exchange,
  name: i.name,
  instrumentType: i.instrumentType,
  expiry: i.expiry,
  strike: i.strike,
  lotSize: i.lotSize,
  tickSize: i.tickSize,
});

export async function searchAngelInstruments(q: string, exchange?: string) {
  const results = await wrap(503, "Instrument search unavailable", () => searchInstruments(q, exchange));
  return { results: results.map(publicInstrument) };
}

/** Finds the contract and checks it can be traded with this quantity and these prices. */
async function resolveInstrument(input: AngelOrderInput, required: boolean): Promise<Instrument | null> {
  let inst: Instrument | undefined;
  try {
    inst = input.symbolToken ? await findByToken(input.exchange, input.symbolToken) : await findInstrument(input.exchange, input.symbol);
  } catch (err) {
    if (required) throw new HttpError(503, `${(err as Error).message}. Live orders are blocked until it loads.`);
    return null; // paper trading can continue without the list
  }
  if (!inst) {
    throw new HttpError(404, `No ${input.exchange} instrument "${input.symbolToken ?? input.symbol}". Use the symbol search to pick a contract.`);
  }
  if (input.symbolToken && inst.symbol !== input.symbol) {
    throw new HttpError(400, `Token ${input.symbolToken} is ${inst.symbol}, not ${input.symbol}.`);
  }
  if (inst.instrumentType === "AMXIDX") throw new HttpError(400, `${inst.symbol} is an index and cannot be traded. Pick a future or option.`);
  if (inst.expiryTs !== null && inst.expiryTs < Date.now()) throw new HttpError(400, `${inst.symbol} expired on ${inst.expiry}.`);
  if (input.qty % inst.lotSize !== 0) {
    throw new HttpError(422, `Quantity must be a multiple of the lot size ${inst.lotSize} for ${inst.symbol} (e.g. ${inst.lotSize} = 1 lot).`);
  }
  if (inst.tickSize > 0) {
    for (const [label, value] of [
      ["Price", input.orderType === "LIMIT" ? input.price : undefined],
      ["Stop-loss", input.stopLoss],
    ] as const) {
      if (value !== undefined && !isOnGrid(value, inst.tickSize)) {
        const lo = snap(value, inst.tickSize, "floor");
        const hi = snap(value, inst.tickSize, "ceil");
        throw new HttpError(422, `${label} ${value} must be a multiple of the tick size ₹${inst.tickSize} (nearest: ${lo} or ${hi}).`);
      }
    }
  }
  return inst;
}

function assertStopSide(side: "BUY" | "SELL", refPrice: number, stopLoss?: number) {
  if (stopLoss === undefined) return;
  if (side === "BUY" && stopLoss >= refPrice) throw new HttpError(400, `For a BUY, the stop-loss must be below ${inr(refPrice)}.`);
  if (side === "SELL" && stopLoss <= refPrice) throw new HttpError(400, `For a SELL, the stop-loss must be above ${inr(refPrice)}.`);
}

// ---------- Overview ----------

export async function getAngelOverview() {
  const mode = assertExpectedMode(undefined);
  const base = {
    mode,
    configured: brokerConfig.angel,
    pinConfigured: brokerConfig.angelPin,
    requireStopLoss: config.REQUIRE_STOP_LOSS && isLive(mode),
    session: angelSessionInfo(),
  };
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
  if (!(await ensureAngelSession())) {
    const orders = recentOrders<AngelOrderRecord>("angelone", "LIVE") ?? liveOrderLog;
    return { ...base, source: "broker" as const, needsLogin: true, funds: null, positions: [], orders };
  }
  const creds = angelCreds();
  const [funds, positions, orders] = await wrap(502, "Angel One sync failed", () =>
    Promise.all([AngelOneLiveEngine.getRMSFunds(creds), AngelOneLiveEngine.getPositions(creds), AngelOneLiveEngine.getOrderBook(creds)])
  );
  return { ...base, source: "broker" as const, funds, positions, orders };
}

// ---------- Orders ----------

export async function placeAngelOrder(input: AngelOrderInput, ctx: OrderContext) {
  const mode = assertExpectedMode(ctx.expectedMode);
  if (isLive(mode) && ctx.source === "ui" && !ctx.confirmLive) throw new HttpError(400, "Live orders need explicit confirmation.");
  assertKillSwitchOff();
  if (input.takeProfit) {
    throw new HttpError(400, "Angel One take-profit is not supported: without OCO orders, a leftover exit order could open a new position. Use a stop-loss only.");
  }
  if (input.orderType === "LIMIT" && !input.price) throw new HttpError(400, "LIMIT orders need a price.");
  if (isLive(mode) && config.REQUIRE_STOP_LOSS && !input.stopLoss) {
    throw new HttpError(400, "A stop-loss is required for live Angel One orders (REQUIRE_STOP_LOSS=true).");
  }

  const inst = await resolveInstrument(input, isLive(mode));

  if (!isLive(mode)) {
    if (!input.price) throw new HttpError(400, "Paper orders need a price, because there is no live NSE price feed yet.");
    assertStopSide(input.side, input.price, input.stopLoss);
    assertOrderNotional("INR", input.price * input.qty);
    assertDailyLoss("INR", paperAngel.dailyPnl());
    const order = paperAngel.open({ ...input, symbol: inst?.symbol ?? input.symbol, price: input.price, source: ctx.source });
    recordAngel(mode, order);
    log("order.angel.paper", { mode, source: ctx.source, orderId: order.orderId, symbol: order.symbol, qty: input.qty });
    const warnings = [
      ...(inst ? [] : ["Instrument list unavailable, so lot size and tick size were not checked."]),
      ...(input.stopLoss ? ["Paper stop-loss is recorded but not triggered automatically."] : []),
    ];
    return { message: `Paper order filled: ${input.side} ${input.qty} ${order.symbol} @ ${inr(input.price)} (ID ${order.orderId})`, order, warnings, mode };
  }

  const instrument = inst!;
  await ensureAngelSession();
  const creds = angelCreds();
  const refPrice =
    input.orderType === "LIMIT"
      ? input.price!
      : await wrap(503, "Could not get a market price, so the order was blocked", () =>
          AngelOneLiveEngine.getLtp(creds, instrument.exchange, instrument.symbol, instrument.token)
        );
  assertStopSide(input.side, refPrice, input.stopLoss);
  const notional = refPrice * input.qty;
  assertOrderNotional("INR", notional);
  const funds = await wrap(503, "Could not check today's loss, so the order was blocked", () => AngelOneLiveEngine.getRMSFunds(creds));
  assertDailyLoss("INR", funds.todaysPnl);

  const tick = instrument.tickSize || 0.05;
  log("order.angel.submit", { mode, source: ctx.source, ...input, token: instrument.token, refPrice, notional });
  const res = await wrap(502, "Angel One rejected the order", () =>
    AngelOneLiveEngine.placeOrder(creds, {
      tradingSymbol: instrument.symbol,
      symbolToken: instrument.token,
      exchange: instrument.exchange,
      side: input.side,
      productType: input.productType,
      orderType: input.orderType,
      qty: input.qty,
      price: input.orderType === "LIMIT" ? formatOnGrid(input.price!, tick) : undefined,
    })
  );
  const order: AngelOrderRecord = {
    orderId: res.orderId,
    symbol: instrument.symbol,
    exchange: instrument.exchange,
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
  recordAngel(mode, order);
  log("order.angel.result", { mode, orderId: res.orderId, status: res.status });

  const warnings: string[] = [];
  let protection = "";
  if (input.stopLoss) {
    const outcome = await waitForFill(creds, res.uniqueOrderId);
    if (outcome.kind === "rejected") {
      order.status = outcome.status.toUpperCase();
      throw new HttpError(502, `Angel One ${outcome.status} the order${outcome.reason ? `: ${outcome.reason}` : ""}.`);
    }
    if (outcome.kind === "filled") {
      order.status = "COMPLETE";
      const filledQty = outcome.filledQty || input.qty;
      protection = await placeAngelStop(creds, instrument, input, filledQty, tick);
    } else {
      warnings.push(
        `The entry was not confirmed as filled within ${angelTiming.timeoutMs / 1000}s (${outcome.status || "status unknown"}), so the stop-loss was NOT placed. Place it in Angel One once it fills.`
      );
    }
  }

  return {
    message: `LIVE order ${order.status === "COMPLETE" ? "filled" : "placed"} with Angel One (ID ${res.orderId})${protection ? ` with ${protection}` : ""}.`,
    order,
    warnings,
    mode,
  };
}

type FillOutcome =
  | { kind: "filled"; filledQty: number }
  | { kind: "rejected"; status: string; reason: string }
  | { kind: "pending"; status: string };

async function waitForFill(creds: AngelOneCredentials, uniqueOrderId: string): Promise<FillOutcome> {
  if (!uniqueOrderId) return { kind: "pending", status: "no order reference returned" };
  const deadline = Date.now() + angelTiming.timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const d = await AngelOneLiveEngine.getOrderDetails(creds, uniqueOrderId);
      last = d.status;
      if (d.status === "complete") return { kind: "filled", filledQty: d.filledQty };
      if (d.status === "rejected" || d.status === "cancelled") return { kind: "rejected", status: d.status, reason: d.reason };
    } catch {
      // Transient; keep polling until the deadline.
    }
    await sleep(angelTiming.pollMs);
  }
  return { kind: "pending", status: last };
}

/** Places a STOPLOSS_LIMIT exit. If that fails, exits the filled quantity at market. */
async function placeAngelStop(creds: AngelOneCredentials, inst: Instrument, input: AngelOrderInput, qty: number, tick: number) {
  const exitSide = input.side === "BUY" ? "SELL" : "BUY";
  const trigger = input.stopLoss!;
  const buffer = config.ANGEL_SL_LIMIT_BUFFER_PCT / 100;
  // The limit sits beyond the trigger so the exit still fills in a fast move.
  const limit = exitSide === "SELL" ? snap(trigger * (1 - buffer), tick, "floor") : snap(trigger * (1 + buffer), tick, "ceil");
  try {
    const sl = await AngelOneLiveEngine.placeOrder(creds, {
      tradingSymbol: inst.symbol,
      symbolToken: inst.token,
      exchange: inst.exchange,
      side: exitSide,
      productType: input.productType as AngelProductType,
      orderType: "STOPLOSS_LIMIT",
      qty,
      triggerPrice: formatOnGrid(trigger, tick),
      price: formatOnGrid(Math.max(limit, tick), tick),
    });
    log("order.angel.protection", { symbol: inst.symbol, orderId: sl.orderId, trigger, limit });
    return `stop-loss trigger ${inr(trigger)} (limit ${inr(limit)}, order ${sl.orderId})`;
  } catch (err) {
    const reason = (err as Error).message;
    log("order.angel.protection_failed", { symbol: inst.symbol, reason });
    try {
      await AngelOneLiveEngine.placeOrder(creds, {
        tradingSymbol: inst.symbol,
        symbolToken: inst.token,
        exchange: inst.exchange,
        side: exitSide,
        productType: input.productType as AngelProductType,
        orderType: "MARKET",
        qty,
      });
      log("order.angel.flattened", { symbol: inst.symbol, qty });
      throw new HttpError(502, `The entry filled but Angel One rejected the stop-loss (${reason}). An exit order was placed at market so the position is not left unprotected.`);
    } catch (exitErr) {
      if (exitErr instanceof HttpError) throw exitErr;
      log("order.angel.flatten_failed", { symbol: inst.symbol, error: (exitErr as Error).message });
      throw new HttpError(
        502,
        `URGENT: the entry filled, Angel One rejected the stop-loss (${reason}), AND the exit order failed (${(exitErr as Error).message}). Exit ${inst.symbol} in Angel One manually now.`
      );
    }
  }
}

/** Cancels pending orders (including stop-losses), then exits every position. Allowed even with the kill switch on. */
export async function squareOffAllAngel(expectedMode?: TradingMode) {
  const mode = assertExpectedMode(expectedMode);
  if (!isLive(mode)) {
    const count = paperAngel.squareOffAll();
    return { message: count ? `Squared off ${count} paper positions.` : "No open paper positions." };
  }
  await ensureAngelSession();
  const creds = angelCreds();

  // Pending stop-losses would otherwise fire after the exit and open a new position.
  const book = await wrap(502, "Could not load the Angel One order book", () => AngelOneLiveEngine.getOrderBook(creds));
  const pending = book.filter((o) => PENDING_STATUSES.includes(o.status.toLowerCase()));
  const cancels = await Promise.allSettled(pending.map((o) => AngelOneLiveEngine.cancelOrder(creds, o.variety, o.orderId)));
  const cancelFailures = cancels.flatMap((r, i) => (r.status === "rejected" ? [`cancel ${pending[i].orderId}: ${(r.reason as Error).message}`] : []));

  const positions = await wrap(502, "Could not load Angel One positions", () => AngelOneLiveEngine.getPositions(creds));
  const results = await Promise.allSettled(
    positions.map((p) => {
      log("order.angel.squareoff_submit", { symbol: p.symbol, qty: p.qty, side: p.type });
      return AngelOneLiveEngine.placeOrder(creds, {
        tradingSymbol: p.symbol,
        symbolToken: p.symbolToken,
        exchange: p.exchange,
        side: p.type === "BUY" ? "SELL" : "BUY",
        productType: p.productType as AngelProductType,
        orderType: "MARKET",
        qty: p.qty,
      });
    })
  );
  const failures = [
    ...cancelFailures,
    ...results.flatMap((r, i) => (r.status === "rejected" ? [`${positions[i].symbol}: ${(r.reason as Error).message}`] : [])),
  ];
  if (failures.length) {
    throw new HttpError(502, `Square-off incomplete. ${failures.length} problem(s): ${failures.join(" | ")}`);
  }
  return {
    message: `Cancelled ${pending.length} pending order(s) and placed exit orders for ${positions.length} position(s). Confirm fills in the order book.`,
  };
}
