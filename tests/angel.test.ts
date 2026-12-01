import { beforeEach, describe, expect, it, vi } from "vitest";
import { angelTiming, placeAngelOrder, searchAngelInstruments, squareOffAllAngel, type AngelOrderInput } from "../src/server/angelService";
import { HttpError } from "../src/server/http";
import { parseRows, setInstruments } from "../src/server/instruments";
import { setAngelSession, setKillSwitch, setMode } from "../src/server/tradingState";

// Rows in the exact shape of Angel One's OpenAPIScripMaster.json (tick_size in paise, strike x100).
const ROWS = [
  { token: "2885", symbol: "RELIANCE-EQ", name: "RELIANCE", expiry: "", strike: "-1.000000", lotsize: "1", instrumenttype: "", exch_seg: "NSE", tick_size: "10.000000" },
  { token: "35262", symbol: "NIFTY29JUN2730000CE", name: "NIFTY", expiry: "29JUN2027", strike: "3000000.000000", lotsize: "65", instrumenttype: "OPTIDX", exch_seg: "NFO", tick_size: "5.000000" },
  { token: "11111", symbol: "NIFTY30JAN2522000CE", name: "NIFTY", expiry: "30JAN2025", strike: "2200000.000000", lotsize: "75", instrumenttype: "OPTIDX", exch_seg: "NFO", tick_size: "5.000000" },
  { token: "99926000", symbol: "Nifty 50", name: "NIFTY", expiry: "", strike: "0.000000", lotsize: "1", instrumenttype: "AMXIDX", exch_seg: "NSE", tick_size: "0.000000" },
];

// ---------- Fake Angel One ----------

let placed: any[];
let cancelled: any[];
let statusSequence: string[];
let rejectReason: string;
let slFails: boolean;
let exitFails: boolean;
let orderBook: any[];
let livePositions: any[];

const ok = (data: unknown) => new Response(JSON.stringify({ status: true, message: "SUCCESS", data }));
const fail = (message: string) => new Response(JSON.stringify({ status: false, message, errorcode: "AB1000", data: null }));

function fakeAngel(input: string | URL | Request, init?: RequestInit) {
  const url = new URL(String(input));
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  const p = url.pathname;
  if (p.endsWith("/getLtpData")) return ok({ ltp: "1400" });
  if (p.endsWith("/getRMS")) return ok({ net: "500000", availablecash: "500000", m2mrealized: "0", m2munrealized: "0" });
  if (p.endsWith("/placeOrder")) {
    placed.push(body);
    if (body.variety === "STOPLOSS" && slFails) return fail("Trigger price invalid");
    if (body.variety === "NORMAL" && placed.length > 1 && exitFails) return fail("RMS blocked");
    return ok({ orderid: String(placed.length), uniqueorderid: `u${placed.length}` });
  }
  if (p.includes("/order/v1/details/")) {
    const status = statusSequence.length > 1 ? statusSequence.shift()! : statusSequence[0];
    return ok({ orderstatus: status, filledshares: status === "complete" ? "1" : "0", averageprice: "1400", text: rejectReason });
  }
  if (p.endsWith("/getOrderBook")) return ok(orderBook);
  if (p.endsWith("/getPosition")) return ok(livePositions);
  if (p.endsWith("/cancelOrder")) {
    cancelled.push(body);
    return ok({ orderid: body.orderid });
  }
  return new Response(JSON.stringify({ message: `unexpected ${p}` }), { status: 500 });
}

const order = (over: Partial<AngelOrderInput> = {}): AngelOrderInput => ({
  symbol: "RELIANCE-EQ",
  exchange: "NSE",
  side: "BUY",
  productType: "INTRADAY",
  orderType: "MARKET",
  qty: 1,
  stopLoss: 1380,
  ...over,
});

const ctx = { expectedMode: "LIVE" as const, confirmLive: true, source: "ui" as const };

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
  placed = [];
  cancelled = [];
  statusSequence = ["open", "complete"];
  rejectReason = "";
  slFails = false;
  exitFails = false;
  orderBook = [];
  livePositions = [];
  angelTiming.pollMs = 1;
  angelTiming.timeoutMs = 50;
  vi.stubGlobal("fetch", vi.fn(fakeAngel));
  setInstruments(parseRows(ROWS));
  setKillSwitch(false);
  setMode("LIVE");
  setAngelSession({ jwtToken: "jwt", refreshToken: "r", feedToken: "f", clientCode: "T12345", clientName: "Test", connectedAt: new Date().toISOString() });
});

describe("Angel One instrument list", () => {
  it("parses paise tick sizes and x100 strikes", () => {
    const [rel, opt] = parseRows(ROWS);
    expect(rel.tickSize).toBe(0.1);
    expect(opt.tickSize).toBe(0.05);
    expect(opt.strike).toBe(30000);
    expect(opt.lotSize).toBe(65);
  });

  it("searches tradable, unexpired contracts only", async () => {
    const { results } = await searchAngelInstruments("NIFTY");
    expect(results.map((r) => r.symbol)).toEqual(["NIFTY29JUN2730000CE"]); // index and expired option excluded
  });

  it("matches multi-word queries against contract symbols", async () => {
    const { results } = await searchAngelInstruments("nifty 30000 ce");
    expect(results.map((r) => r.symbol)).toEqual(["NIFTY29JUN2730000CE"]);
  });
});

describe("Angel One live orders", () => {
  it("fills the token from the instrument list and places a STOPLOSS_LIMIT once the entry is complete", async () => {
    const res = await placeAngelOrder(order(), ctx);
    expect(placed).toHaveLength(2);
    expect(placed[0]).toMatchObject({ variety: "NORMAL", tradingsymbol: "RELIANCE-EQ", symboltoken: "2885", transactiontype: "BUY", ordertype: "MARKET" });
    // Limit 1% beyond the trigger, rounded down to the 0.10 tick for a SELL stop.
    expect(placed[1]).toMatchObject({
      variety: "STOPLOSS",
      ordertype: "STOPLOSS_LIMIT",
      transactiontype: "SELL",
      symboltoken: "2885",
      triggerprice: "1380.0",
      price: "1366.2",
      quantity: "1",
      producttype: "INTRADAY",
    });
    expect(res.message).toMatch(/filled.*stop-loss trigger ₹1,380/);
  });

  it("rejects quantities that are not whole lots", async () => {
    await expectHttpError(
      placeAngelOrder(order({ symbol: "NIFTY29JUN2730000CE", exchange: "NFO", qty: 50, stopLoss: 100, orderType: "LIMIT", price: 150 }), ctx),
      422,
      /lot size 65/
    );
    expect(placed).toHaveLength(0);
  });

  it("rejects prices off the tick size", async () => {
    await expectHttpError(placeAngelOrder(order({ orderType: "LIMIT", price: 1400.05 }), ctx), 422, /tick size ₹0.1/);
  });

  it("refuses indices, expired contracts, unknown symbols and token mismatches", async () => {
    await expectHttpError(placeAngelOrder(order({ symbol: "NIFTY 50" }), ctx), 400, /index/);
    await expectHttpError(placeAngelOrder(order({ symbol: "NIFTY30JAN2522000CE", exchange: "NFO", qty: 75 }), ctx), 400, /expired/);
    await expectHttpError(placeAngelOrder(order({ symbol: "NOTREAL-EQ" }), ctx), 404);
    await expectHttpError(placeAngelOrder(order({ symbolToken: "35262" }), ctx), 404); // token belongs to NFO, not NSE
  });

  it("requires a stop-loss and refuses take-profit", async () => {
    await expectHttpError(placeAngelOrder(order({ stopLoss: undefined }), ctx), 400, /stop-loss is required/);
    await expectHttpError(placeAngelOrder(order({ takeProfit: 1450 }), ctx), 400, /take-profit is not supported/);
  });

  it("reports an exchange rejection and places no stop-loss", async () => {
    statusSequence = ["rejected"];
    rejectReason = "Insufficient funds";
    await expectHttpError(placeAngelOrder(order(), ctx), 502, /rejected the order: Insufficient funds/);
    expect(placed).toHaveLength(1);
  });

  it("warns instead of placing a stop-loss when the fill is not confirmed in time", async () => {
    statusSequence = ["open"];
    const res = await placeAngelOrder(order(), ctx);
    expect(placed).toHaveLength(1);
    expect(res.warnings[0]).toMatch(/stop-loss was NOT placed/);
  });

  it("exits at market if the stop-loss is rejected", async () => {
    slFails = true;
    await expectHttpError(placeAngelOrder(order(), ctx), 502, /exit order was placed at market/);
    expect(placed[2]).toMatchObject({ variety: "NORMAL", ordertype: "MARKET", transactiontype: "SELL", quantity: "1" });
  });

  it("raises an urgent error if the stop-loss and the exit both fail", async () => {
    slFails = true;
    exitFails = true;
    await expectHttpError(placeAngelOrder(order(), ctx), 502, /URGENT/);
  });

  it("square-off cancels pending orders before exiting positions", async () => {
    orderBook = [
      { orderid: "9", variety: "STOPLOSS", orderstatus: "trigger pending", tradingsymbol: "RELIANCE-EQ", quantity: "1" },
      { orderid: "8", variety: "NORMAL", orderstatus: "complete", tradingsymbol: "RELIANCE-EQ", quantity: "1" },
    ];
    livePositions = [{ tradingsymbol: "RELIANCE-EQ", symboltoken: "2885", exchange: "NSE", producttype: "INTRADAY", netqty: "1", avgnetprice: "1400" }];
    setKillSwitch(true, "test"); // square-off must still work
    const res = await squareOffAllAngel("LIVE");
    expect(cancelled).toEqual([{ variety: "STOPLOSS", orderid: "9" }]);
    expect(placed[0]).toMatchObject({ transactiontype: "SELL", ordertype: "MARKET", symboltoken: "2885", quantity: "1" });
    expect(res.message).toMatch(/Cancelled 1 pending order/);
  });
});
