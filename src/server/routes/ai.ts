import { GoogleGenAI } from "@google/genai";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { TIMEFRAMES } from "../../data/watchlist";
import { config } from "../config";
import { withModelFallback } from "../aiModels";
import { asyncHandler, HttpError, log } from "../http";
import { buildMarketContext, type MarketContext } from "../marketContext";

const ai = config.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: config.GEMINI_API_KEY }) : null;

function requireAi() {
  if (!ai) throw new HttpError(503, "AI is not configured on the server (GEMINI_API_KEY).");
  return ai;
}

const MODELS = [config.GEMINI_MODEL, ...config.GEMINI_FALLBACK_MODELS.split(",").map((m) => m.trim()).filter(Boolean)].filter(
  (m, i, all) => all.indexOf(m) === i
);

/** One Gemini call, trying each configured model in turn. Returns the text and the model that answered. */
async function generate(opts: { contents: string; systemInstruction?: string; json?: boolean; temperature: number }) {
  const client = requireAi();
  const { result, model, attempts } = await withModelFallback(
    MODELS,
    async (m, abortSignal) => {
      const response = await client.models.generateContent({
        model: m,
        contents: opts.contents,
        config: {
          temperature: opts.temperature,
          abortSignal,
          ...(opts.systemInstruction ? { systemInstruction: opts.systemInstruction } : {}),
          ...(opts.json ? { responseMimeType: "application/json" } : {}),
        },
      });
      const text = response.text?.trim();
      if (!text) throw new Error("empty response");
      return text;
    },
    config.GEMINI_TIMEOUT_MS
  );
  if (attempts.length) log("ai.model_fallback", { used: model, failed: attempts });
  return { text: result, model };
}

const aiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many AI requests. Wait a minute and try again." },
});

const ticker = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9 ./&_:-]+$/, "contains unsupported characters");

const analysisSchema = z.object({
  ticker: ticker.default("NIFTY"),
  timeframe: z.enum(TIMEFRAMES).default("1h"),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  currentTicker: ticker.default("NIFTY"),
});

const RULES = `Rules:
- Base every price level ONLY on the MARKET DATA block. Do not invent prices, news, earnings, fund flows, option-chain data or sentiment readings you were not given.
- If something is not in the data (fundamentals, news, positioning), say it is not available instead of guessing.
- This is analysis for the account owner, not a guarantee. Never promise outcomes or win rates.`;

function analysisPrompt(ctx: MarketContext) {
  return `You are TradeVisor AI, a disciplined trading analyst. Analyse ${ctx.sym.label} on the ${ctx.timeframe} timeframe.

${ctx.text}

${RULES}

Return ONLY a JSON object with this shape:
{
  "ticker": "${ctx.sym.label}",
  "timeframe": "${ctx.timeframe}",
  "signal": "STRONG BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG SELL",
  "confidenceScore": number (0-100, your subjective confidence),
  "currentPrice": ${ctx.price},
  "entryZone": string,
  "stopLoss": number,
  "target1": number,
  "target2": number,
  "target3": number,
  "riskRewardRatio": string (e.g. "1:2.0", computed from entry, stopLoss and target2),
  "recommendedRisk": string (e.g. "0.5% of account"),
  "summary": string,
  "technicalAgent": { "trend": string, "keySupport": string, "keyResistance": string, "rsiReading": string, "macdSignal": string, "commentary": string },
  "fundamentalAgent": { "catalyst": string, "macroRating": string, "commentary": string },
  "sentimentAgent": { "overallBias": string, "fearGreedIndex": null, "commentary": string },
  "riskAgent": { "volatilityLevel": "Low" | "Medium" | "High" | "Extreme", "recommendedStopPipsPercent": string, "commentary": string }
}
For NEUTRAL, still give the levels you would act on. Levels must be on the correct side of the price for the signal direction.`;
}

/** Flags levels that are on the wrong side of the price or implausibly far from it. */
export function checkLevels(data: any, price: number): string[] {
  const warnings: string[] = [];
  const bullish = /BUY/.test(String(data.signal));
  const bearish = /SELL/.test(String(data.signal));
  for (const k of ["stopLoss", "target1", "target2", "target3"]) {
    const v = Number(data[k]);
    if (!Number.isFinite(v) || v <= 0) {
      warnings.push(`${k} is missing or invalid.`);
      continue;
    }
    if (Math.abs(v - price) / price > 0.3) warnings.push(`${k} (${v}) is more than 30% away from the live price (${price}).`);
  }
  const sl = Number(data.stopLoss);
  const t1 = Number(data.target1);
  if (bullish && (sl >= price || t1 <= price)) warnings.push("For a BUY, the stop should be below and targets above the live price.");
  if (bearish && (sl <= price || t1 >= price)) warnings.push("For a SELL, the stop should be above and targets below the live price.");
  return warnings;
}

export const aiRouter = Router();
aiRouter.use(aiLimiter);

aiRouter.post(
  "/ai-analysis",
  asyncHandler(async (req, res) => {
    const { ticker, timeframe } = analysisSchema.parse(req.body);
    requireAi();

    let ctx: MarketContext;
    try {
      ctx = await buildMarketContext(ticker, timeframe);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 502;
      throw new HttpError(status, `AI analysis needs live market data, which is unavailable: ${(err as Error).message}`);
    }

    let text: string;
    let model: string;
    try {
      ({ text, model } = await generate({ contents: analysisPrompt(ctx), json: true, temperature: 0.2 }));
    } catch (err) {
      throw new HttpError(502, `AI analysis failed: ${(err as Error).message}`);
    }
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      throw new HttpError(502, "AI analysis returned malformed JSON.");
    }
    data.ticker = ctx.sym.label;
    data.timeframe = ctx.timeframe;
    data.currentPrice = ctx.price; // always the real price, never the model's
    res.json({
      success: true,
      data,
      grounded: true,
      market: { label: ctx.sym.label, symbol: ctx.sym.symbol, source: ctx.sym.source, tradable: ctx.sym.tradable, price: ctx.price, currency: ctx.currency, asOf: ctx.asOf },
      warnings: checkLevels(data, ctx.price),
      model,
    });
  })
);

aiRouter.post(
  "/ai-chat",
  asyncHandler(async (req, res) => {
    const { message, currentTicker } = chatSchema.parse(req.body);
    requireAi();

    let marketBlock: string;
    let grounded = false;
    try {
      const ctx = await buildMarketContext(currentTicker, "1h");
      marketBlock = ctx.text;
      grounded = true;
    } catch (err) {
      marketBlock = `No live market data is available for ${currentTicker} right now (${(err as Error).message}). Do not state current prices or levels for it.`;
    }

    try {
      const { text, model } = await generate({
        contents: message,
        temperature: 0.3,
        systemInstruction: `You are TradeVisor AI Assistant, a trading advisor for the account owner, covering Indian markets (NSE/BSE, F&O) via Angel One and crypto futures via Binance. Help with technical analysis, position sizing, stop-loss placement, risk management and TradingView PineScript. The user is looking at ${currentTicker}. Be concise and specific.

${marketBlock}

${RULES}`,
      });
      res.json({ success: true, reply: text, grounded, model });
    } catch (err) {
      throw new HttpError(502, `AI chat failed: ${(err as Error).message}`);
    }
  })
);
