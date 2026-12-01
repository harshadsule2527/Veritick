import { Router } from "express";
import { z } from "zod";
import { angelLogin, angelLogout, angelOrderSchema, getAngelOverview, placeAngelOrder, searchAngelInstruments, squareOffAllAngel } from "../angelService";
import { binanceOrderSchema, binanceSymbol, closeAllBinance, closeBinancePosition, getBinanceOverview, getBinanceSymbolInfo, placeBinanceOrder } from "../binanceService";
import { asyncHandler } from "../http";

const modeField = z.enum(["SIMULATION", "TESTNET", "LIVE"]).optional();
const orderMeta = z.object({ expectedMode: modeField, confirmLive: z.boolean().optional() });
const closeMeta = z.object({ expectedMode: modeField });

export const brokersRouter = Router();

// ---------- Binance ----------

brokersRouter.get(
  "/binance/overview",
  asyncHandler(async (_req, res) => {
    res.json({ success: true, ...(await getBinanceOverview()) });
  })
);

brokersRouter.get(
  "/binance/symbol/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = binanceSymbol.parse(req.params.symbol);
    res.json({ success: true, ...(await getBinanceSymbolInfo(symbol)) });
  })
);

brokersRouter.post(
  "/binance/place-order",
  asyncHandler(async (req, res) => {
    const input = binanceOrderSchema.parse(req.body);
    const meta = orderMeta.parse(req.body);
    res.json({ success: true, ...(await placeBinanceOrder(input, { ...meta, source: "ui" })) });
  })
);

brokersRouter.post(
  "/binance/close-position",
  asyncHandler(async (req, res) => {
    const { positionId, expectedMode } = closeMeta.extend({ positionId: z.string().min(1).max(100) }).parse(req.body);
    res.json({ success: true, ...(await closeBinancePosition(positionId, expectedMode)) });
  })
);

brokersRouter.post(
  "/binance/close-all",
  asyncHandler(async (req, res) => {
    const { expectedMode } = closeMeta.parse(req.body ?? {});
    res.json({ success: true, ...(await closeAllBinance(expectedMode)) });
  })
);

// ---------- Angel One ----------

brokersRouter.get(
  "/angelone/overview",
  asyncHandler(async (_req, res) => {
    res.json({ success: true, ...(await getAngelOverview()) });
  })
);

brokersRouter.get(
  "/angelone/instruments",
  asyncHandler(async (req, res) => {
    const { q, exchange } = z
      .object({ q: z.string().trim().min(2).max(40), exchange: z.enum(["NSE", "BSE", "NFO", "BFO", "MCX", "CDS"]).optional() })
      .parse(req.query);
    res.json({ success: true, ...(await searchAngelInstruments(q, exchange)) });
  })
);

brokersRouter.post(
  "/angelone/login",
  asyncHandler(async (req, res) => {
    const { totp, pin } = z
      .object({ totp: z.string().regex(/^\d{6}$/, "must be the 6-digit code").optional(), pin: z.string().min(4).max(12).optional() })
      .parse(req.body);
    res.json({ success: true, ...(await angelLogin(totp, pin)) });
  })
);

brokersRouter.post("/angelone/logout", (_req, res) => {
  res.json({ success: true, ...angelLogout() });
});

brokersRouter.post(
  "/angelone/place-order",
  asyncHandler(async (req, res) => {
    const input = angelOrderSchema.parse(req.body);
    const meta = orderMeta.parse(req.body);
    res.json({ success: true, ...(await placeAngelOrder(input, { ...meta, source: "ui" })) });
  })
);

brokersRouter.post(
  "/angelone/squareoff-all",
  asyncHandler(async (req, res) => {
    const { expectedMode } = closeMeta.parse(req.body ?? {});
    res.json({ success: true, ...(await squareOffAllAngel(expectedMode)) });
  })
);
