import { beforeEach, describe, expect, it, vi } from "vitest";
import { closeBinancePosition, placeBinanceOrder, type BinanceOrderInput } from "../src/server/binanceService";
import { HttpError } from "../src/server/http";
import { setKillSwitch, setMode } from "../src/server/tradingState";

// ---------- Fake Binance ----------

interface Call {
  method: string;
  host: string;
  path: string;
  params: Record<string, string>;
}

let calls: Call[];
let positions: any[];
let hedgeMode: boolean;
let algoFails: string | null;
let closeFails: string | null;
let incomeToday: number;
let markPrice: string;
let omitAvgPrice: boolean;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

function fakeBinance(input: string | URL | Request, init?: RequestInit) {
  const url = new URL(String(input));
  const method = init?.method ?? "GET";
  const params = Object.fromEntries(url.searchParams);
  calls.push({ method, host: url.host, path: url.pathname, params });

  switch (`${method} ${url.pathname}`) {
    case "GET /fapi/v1/time":
      return json({ serverTime: Date.now() });
    case "GET /fapi/v1/exchangeInfo":
      return json({
        symbols: [
          {
            symbol: "BTCUSDT",
            status: "TRADING",
            filters: [
              { filterType: "PRICE_FILTER", tickSize: "0.10" },
              { filterType: "LOT_SIZE", stepSize: "0.001", minQty: "0.001", maxQty: "1000" },
              { filterType: "MARKET_LOT_SIZE", stepSize: "0.001", minQty: "0.001", maxQty: "120" },
              { filterType: "MIN_NOTIONAL", notional: "50" },
            ],
          },
        ],
      });
    case "GET /fapi/v1/premiumIndex":
      return json({ markPrice });
    case "GET /fapi/v2/account":
      return json({ totalWalletBalance: "1000", availableBalance: "1000", totalUnrealizedProfit: "0", totalMarginBalance: "1000" });
    case "GET /fapi/v1/income":
      return json(incomeToday ? [{ incomeType: "REALIZED_PNL", income: String(incomeToday) }] : []);
    case "GET /fapi/v1/positionSide/dual":
      return json({ dualSidePosition: hedgeMode });
    case "GET /fapi/v2/positionRisk":
      return json(positions);
    case "POST /fapi/v1/leverage":
      return json({ leverage: Number(params.leverage) });
    case "POST /fapi/v1/order": {
      if (params.reduceOnly === "true" && closeFails) return json({ code: -2019, msg: closeFails }, 400);
      const qty = params.quantity;
      if (params.reduceOnly !== "true") {
        positions = [
          { symbol: params.symbol, positionAmt: params.side === "BUY" ? qty : `-${qty}`, entryPrice: "60000", markPrice: "60000",
            unRealizedProfit: "0", leverage: "2", notional: "120", positionSide: "BOTH", marginType: "cross" },
        ];
      } else {
        positions = [];
      }
      return json({ orderId: 42, symbol: params.symbol, side: params.side, type: params.type, origQty: qty, executedQty: qty, avgPrice: omitAvgPrice ? "0" : "60000", status: "FILLED" });
    }
    case "GET /fapi/v1/order":
      return json({ orderId: Number(params.orderId), symbol: params.symbol, executedQty: "0.002", avgPrice: "60012.5", status: "FILLED" });
    case "POST /fapi/v1/algoOrder":
      if (algoFails && params.type === "STOP_MARKET") return json({ code: -2021, msg: algoFails }, 400);
      return json({ algoId: 7, algoStatus: "NEW" });
    case "DELETE /fapi/v1/algoOpenOrders":
      return json({ code: 200, msg: "done" });
    default:
      return json({ msg: `unexpected ${method} ${url.pathname}` }, 500);
  }
}

const order = (over: Partial<BinanceOrderInput> = {}): BinanceOrderInput => ({
  symbol: "BTCUSDT",
  side: "BUY",
  type: "MARKET",
  quantity: 0.002,
  leverage: 2,
  stopLoss: 59000,
  takeProfit: 62000,
  ...over,
});

const ctx = { expectedMode: "LIVE" as const, confirmLive: true, source: "ui" as const };
const sent = (path: string, method = "POST") => calls.filter((c) => c.path === path && c.method === method);

async function expectHttpError(p: Promise<unknown>, status: number, text?: RegExp) {
  const err = await p.then(
    () => null,
    (e) => e
  );
  expect(err).toBeInstanceOf(HttpError);
  expect((err as HttpError).status).toBe(status);
  if (text) expect((err as HttpError).message).toMatch(text);
}

beforeEach(() => {
  calls = [];
  positions = [];
  hedgeMode = false;
  algoFails = null;
  closeFails = null;
  incomeToday = 0;
  markPrice = "60000";
  omitAvgPrice = false;
  vi.stubGlobal("fetch", vi.fn(fakeBinance));
  setKillSwitch(false);
  setMode("LIVE");
});

describe("Binance live orders", () => {
  it("places the entry, then a closePosition stop-loss and take-profit on the algo endpoint", async () => {
    const res = await placeBinanceOrder(order(), ctx);

    const entry = sent("/fapi/v1/order")[0];
    expect(entry.params).toMatchObject({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: "0.002" });
    expect(entry.host).toBe("fapi.binance.com");

    const algo = sent("/fapi/v1/algoOrder");
    expect(algo).toHaveLength(2);
    expect(algo[0].params).toMatchObject({ algoType: "CONDITIONAL", type: "STOP_MARKET", side: "SELL", triggerPrice: "59000.0", closePosition: "true", workingType: "MARK_PRICE" });
    expect(algo[0].params.quantity).toBeUndefined();
    expect(algo[1].params).toMatchObject({ type: "TAKE_PROFIT_MARKET", side: "SELL", triggerPrice: "62000.0" });
    expect(res.message).toMatch(/stop-loss @ 59000.0 and take-profit @ 62000.0/);
  });

  it("rejects a quantity that is off Binance's step size before sending anything", async () => {
    await expectHttpError(placeBinanceOrder(order({ quantity: 0.0015 }), ctx), 422, /multiple of 0.001.*0.001 or 0.002/);
    expect(sent("/fapi/v1/order")).toHaveLength(0);
  });

  it("rejects prices that are off the tick size", async () => {
    await expectHttpError(placeBinanceOrder(order({ stopLoss: 59000.05 }), ctx), 422, /Stop-loss 59000.05 must be a multiple of 0.10/);
  });

  it("enforces Binance's minimum quantity and order value", async () => {
    await expectHttpError(placeBinanceOrder(order({ quantity: 0.0001 }), ctx), 422);
    markPrice = "40000"; // 0.001 BTC = 40 USDT, below the 50 USDT minimum
    await expectHttpError(placeBinanceOrder(order({ quantity: 0.001 }), ctx), 422, /minimum order value/);
  });

  it("requires a stop-loss for real-broker orders", async () => {
    await expectHttpError(placeBinanceOrder(order({ stopLoss: undefined }), ctx), 400, /stop-loss is required/);
    expect(sent("/fapi/v1/order")).toHaveLength(0);
  });

  it("rejects a stop-loss on the wrong side of the price", async () => {
    await expectHttpError(placeBinanceOrder(order({ stopLoss: 61000 }), ctx), 400, /below the current price/);
    await expectHttpError(placeBinanceOrder(order({ side: "SELL", stopLoss: 59000, takeProfit: 58000 }), ctx), 400, /above the current price/);
  });

  it("closes the position at market if Binance rejects the stop-loss", async () => {
    algoFails = "Order would immediately trigger.";
    await expectHttpError(placeBinanceOrder(order(), ctx), 502, /closed at market so it is not left unprotected/);
    const orders = sent("/fapi/v1/order");
    expect(orders).toHaveLength(2);
    expect(orders[1].params).toMatchObject({ side: "SELL", type: "MARKET", reduceOnly: "true", quantity: "0.002" });
  });

  it("raises an urgent error if both the stop-loss and the emergency close fail", async () => {
    algoFails = "rejected";
    closeFails = "exchange busy";
    await expectHttpError(placeBinanceOrder(order(), ctx), 502, /URGENT.*Close BTCUSDT on Binance manually now/);
  });

  it("refuses accounts in Hedge Mode", async () => {
    hedgeMode = true;
    await expectHttpError(placeBinanceOrder(order(), ctx), 400, /Hedge Mode/);
    expect(sent("/fapi/v1/order")).toHaveLength(0);
  });

  it("blocks new orders once the daily loss limit is hit", async () => {
    incomeToday = -150;
    await expectHttpError(placeBinanceOrder(order(), ctx), 423, /Daily loss limit/);
  });

  it("blocks new orders with the kill switch but still allows closing", async () => {
    await placeBinanceOrder(order(), ctx);
    setKillSwitch(true, "test");
    await expectHttpError(placeBinanceOrder(order(), ctx), 423, /Kill switch/);

    const res = await closeBinancePosition("bin-live-BTCUSDT-BOTH", "LIVE");
    expect(res.message).toMatch(/BTCUSDT LONG close order FILLED/);
    expect(sent("/fapi/v1/algoOpenOrders", "DELETE").length).toBeGreaterThanOrEqual(2); // on entry and on close
  });

  it("sends TESTNET orders to the testnet host only", async () => {
    setMode("TESTNET");
    await placeBinanceOrder(order(), { ...ctx, expectedMode: "TESTNET" });
    const hosts = new Set(calls.map((c) => c.host));
    expect(hosts).toEqual(new Set(["testnet.binancefuture.com"]));
  });

  it("looks up the fill price when the order response reports avgPrice 0", async () => {
    omitAvgPrice = true;
    const res = await placeBinanceOrder(order(), ctx);
    expect(res.order.avgPrice).toBe(60012.5);
    expect(sent("/fapi/v1/order", "GET")[0].params.orderId).toBe("42");
  });

  it("rejects an order whose expected mode differs from the server's", async () => {
    await expectHttpError(placeBinanceOrder(order(), { ...ctx, expectedMode: "SIMULATION" }), 409);
  });
});
