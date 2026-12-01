import crypto from "crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { angelOrderSchema, placeAngelOrder } from "../angelService";
import { binanceSymbol, placeBinanceOrder } from "../binanceService";
import { config } from "../config";
import { asyncHandler, HttpError, log } from "../http";

/**
 * TradingView-style webhooks. Off unless WEBHOOK_TRADING_ENABLED=true.
 * The secret goes in the JSON body ("secret") because TradingView cannot set custom headers;
 * an X-Webhook-Secret header also works. Orders go through the same mode checks, kill switch
 * and risk limits as the UI, in whatever mode the server is currently in.
 */

function secretMatches(given: unknown): boolean {
  if (typeof given !== "string" || !config.WEBHOOK_SECRET) return false;
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(config.WEBHOOK_SECRET).digest();
  return crypto.timingSafeEqual(a, b);
}

function requireWebhookAuth(req: Request, _res: Response, next: NextFunction) {
  if (!config.WEBHOOK_TRADING_ENABLED) return next(new HttpError(403, "Webhook trading is disabled on the server."));
  if (!secretMatches(req.get("x-webhook-secret") ?? req.body?.secret)) {
    log("webhook.rejected", { path: req.path, ip: req.ip });
    return next(new HttpError(401, "Invalid webhook secret."));
  }
  next();
}

const webhookLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many webhook calls." },
});

const action = z
  .string()
  .transform((s) => s.toUpperCase())
  .pipe(z.enum(["BUY", "SELL"]));

const binanceWebhook = z.object({
  ticker: binanceSymbol,
  action,
  quantity: z.coerce.number().positive(),
  type: z.enum(["MARKET", "LIMIT"]).default("MARKET"),
  price: z.coerce.number().nonnegative().optional(),
  leverage: z.coerce.number().int().min(1).max(125).default(1),
  stopLoss: z.coerce.number().positive().optional(),
  takeProfit: z.coerce.number().positive().optional(),
});

const angelWebhook = z.object({
  ticker: z.string(),
  symbolToken: z.string().optional(),
  action,
  qty: z.coerce.number().int().positive(),
  exchange: z.string().default("NSE"),
  productType: z.string().default("INTRADAY"),
  orderType: z.string().default("MARKET"),
  price: z.coerce.number().nonnegative().optional(),
  stopLoss: z.coerce.number().positive().optional(),
});

export const webhooksRouter = Router();
webhooksRouter.use(webhookLimiter, requireWebhookAuth);

const binanceHandler = asyncHandler(async (req, res) => {
  const w = binanceWebhook.parse(req.body);
  log("webhook.binance", { ticker: w.ticker, action: w.action, quantity: w.quantity });
  const result = await placeBinanceOrder(
    { symbol: w.ticker, side: w.action, type: w.type, quantity: w.quantity, price: w.price, leverage: w.leverage, stopLoss: w.stopLoss, takeProfit: w.takeProfit },
    { source: "webhook" }
  );
  res.json({ success: true, ...result });
});

const angelHandler = asyncHandler(async (req, res) => {
  const w = angelWebhook.parse(req.body);
  log("webhook.angelone", { ticker: w.ticker, action: w.action, qty: w.qty });
  const input = angelOrderSchema.parse({
    symbol: w.ticker,
    symbolToken: w.symbolToken,
    exchange: w.exchange.toUpperCase(),
    side: w.action,
    productType: w.productType.toUpperCase(),
    orderType: w.orderType.toUpperCase(),
    qty: w.qty,
    price: w.price,
    stopLoss: w.stopLoss,
  });
  res.json({ success: true, ...(await placeAngelOrder(input, { source: "webhook" })) });
});

webhooksRouter.post("/binance", binanceHandler);
webhooksRouter.post("/angelone", angelHandler);
