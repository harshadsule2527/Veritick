import { GoogleGenAI } from "@google/genai";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "../config";
import { asyncHandler, HttpError } from "../http";

const ai = config.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: config.GEMINI_API_KEY }) : null;

function requireAi() {
  if (!ai) throw new HttpError(503, "AI is not configured on the server (GEMINI_API_KEY).");
  return ai;
}

const aiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many AI requests. Wait a minute and try again." },
});

const ticker = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9 ./&_-]+$/, "contains unsupported characters");

const analysisSchema = z.object({
  ticker: ticker.default("NIFTY 50"),
  assetType: z.string().trim().max(40).regex(/^[A-Za-z0-9 &/()_-]*$/).default("NSE F&O"),
  timeframe: z.enum(["1m", "5m", "15m", "1h", "4h", "1D"]).default("1h"),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  currentTicker: ticker.default("NIFTY 50"),
});

export const aiRouter = Router();
aiRouter.use(aiLimiter);

aiRouter.post(
  "/ai-analysis",
  asyncHandler(async (req, res) => {
    const { ticker, assetType, timeframe } = analysisSchema.parse(req.body);
    const client = requireAi();

    const isINR = ticker.includes("INR") || ticker.includes(".NS") || ticker.includes("NIFTY") || ticker.includes("BANKNIFTY") || ticker.includes("SENSEX");
    const currencyUnit = isINR ? "INR (₹)" : "USD ($)";

    const prompt = `You are TradeVisor AI, an elite institutional trading analyst specialized in Indian stock exchanges (NSE/BSE, Nifty 50, Bank Nifty, F&O Options, equities) and Indian crypto markets (INR pairs on CoinDCX, WazirX, Giottus) as well as global assets.
Perform an exhaustive, multi-agent analysis for ${ticker} (${assetType}) on timeframe ${timeframe}.
All price numbers must be strictly in ${currencyUnit}.

Provide accurate price metrics, realistic level targets, and detailed reasoning for four specialized AI agents:
1. Technical Agent (NSE chart structure, option chain open interest, indicators, order blocks, trend ribbons)
2. Fundamental Agent (FII/DII cash flows, RBI rate expectations, GIFT Nifty sentiment, quarterly earnings, macro context)
3. Sentiment Agent (Retail vs Institutional positioning in Indian markets, Fear & Greed index, CoinDCX/WazirX liquidity)
4. Risk Agent (Indian market volatility, max drawdown risk, recommended stop loss %, Risk-Reward ratio)

Return ONLY a valid JSON object strictly matching this schema:
{
  "ticker": "${ticker}",
  "timeframe": "${timeframe}",
  "signal": "STRONG BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG SELL",
  "confidenceScore": number (60-98),
  "currentPrice": number,
  "entryZone": string,
  "stopLoss": number,
  "target1": number,
  "target2": number,
  "target3": number,
  "riskRewardRatio": string (e.g., "1:3.2"),
  "recommendedRisk": string (e.g., "1.5% of account balance"),
  "winProbability": string (e.g., "87.4%"),
  "summary": string,
  "technicalAgent": {
    "trend": string,
    "keySupport": string,
    "keyResistance": string,
    "rsiReading": string,
    "macdSignal": string,
    "commentary": string
  },
  "fundamentalAgent": {
    "catalyst": string,
    "macroRating": string,
    "commentary": string
  },
  "sentimentAgent": {
    "overallBias": string,
    "fearGreedIndex": number (0-100),
    "commentary": string
  },
  "riskAgent": {
    "volatilityLevel": "Low" | "Medium" | "High" | "Extreme",
    "recommendedStopPipsPercent": string,
    "commentary": string
  }
}`;

    let text: string | undefined;
    try {
      const response = await client.models.generateContent({
        model: config.GEMINI_MODEL,
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });
      text = response.text?.trim();
    } catch (err) {
      throw new HttpError(502, `AI analysis failed: ${(err as Error).message}`);
    }
    if (!text) throw new HttpError(502, "AI analysis returned an empty response.");
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new HttpError(502, "AI analysis returned malformed JSON.");
    }
    // Phase 1: the model is not given live prices, so its numbers are not grounded in market data.
    res.json({ success: true, data, grounded: false });
  })
);

aiRouter.post(
  "/ai-chat",
  asyncHandler(async (req, res) => {
    const { message, currentTicker } = chatSchema.parse(req.body);
    const client = requireAi();
    try {
      const chat = client.chats.create({
        model: config.GEMINI_MODEL,
        config: {
          systemInstruction: `You are TradeVisor AI Assistant, an expert algorithmic trading advisor specialized in the Indian Financial Markets (NSE, BSE, Nifty 50, Bank Nifty options, Indian equities like Reliance/TCS/HDFC) and Indian Crypto exchanges (CoinDCX, WazirX, INR crypto pairs) as well as global markets.
Help traders with technical analysis, option chain open interest, strike selection, stop loss placement, risk management in Rupees (₹), and TradingView PineScript setup. The user is currently inspecting ${currentTicker}. Give clear, concise, actionable advice.`,
        },
      });
      const response = await chat.sendMessage({ message });
      if (!response.text) throw new Error("empty response");
      res.json({ success: true, reply: response.text });
    } catch (err) {
      throw new HttpError(502, `AI chat failed: ${(err as Error).message}`);
    }
  })
);
