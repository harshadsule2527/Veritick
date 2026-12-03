import { GoogleGenAI } from "@google/genai";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { TIMEFRAMES } from "../../data/watchlist";
import { config } from "../config";
import { withModelFallback } from "../aiModels";
import { asyncHandler, HttpError, log } from "../http";
import { buildMarketContext } from "../marketContext";
import { predict, type PredictionReport } from "../quant/engine";

/**
 * The LLM explains; it never predicts. Research notes and chat answers are written from the
 * deterministic engine's report and live market data. Numbers in a note that do not appear in the
 * report are flagged, and a restated decision that differs from the engine's is overruled.
 */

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

const ticker = z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9 ./&_:-]+$/, "contains unsupported characters");

const researchSchema = z.object({
  ticker: ticker.default("BINANCE:BTCUSDT"),
  timeframe: z.enum(TIMEFRAMES).default("1h"),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  currentTicker: ticker.default("BINANCE:BTCUSDT"),
  context: z
    .object({
      timeframe: z.enum(TIMEFRAMES).optional(),
      page: z.string().max(40).optional(),
      // A compact summary of a backtest the owner ran in the app (numbers computed by the server).
      backtest: z.string().max(1500).optional(),
    })
    .optional(),
});

const RULES = `Rules:
- Base every price level ONLY on the MARKET DATA and QUANT REPORT blocks. Do not invent prices, news, earnings, fund flows, option-chain data or sentiment readings you were not given.
- If something is not in the data (fundamentals, news, positioning), say it is not available instead of guessing.
- This is analysis for the account owner, not a guarantee. Never promise outcomes or win rates.`;

const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "n/a" : `${(v * 100).toFixed(d)}%`);

/** Compact, factual text of a prediction report for the LLM. The LLM never produces the numbers. */
export function reportForPrompt(r: PredictionReport) {
  const m = r.validation.metrics;
  return [
    `QUANT REPORT (computed by the app's deterministic engine; model ${r.modelVersion}, data ${r.provider})`,
    `Instrument ${r.instrument.label} [${r.instrument.exchange}], timeframe ${r.timeframe}, horizon ${r.horizonLabel}. Last close ${r.price}.`,
    `Decision: ${r.decision}${r.confidenceBand ? ` (${r.confidenceBand})` : ""}. Probability of an up move: ${pct(r.probabilityUp)}.`,
    `Regime: ${r.regime.label}. ${r.regime.notes.join(" ")}`,
    `Supporting evidence: ${r.supporting.map((e) => `${e.group} (${e.contribution.toFixed(3)} log-odds): ${e.detail}`).join(" | ") || "none"}`,
    `Contradicting evidence: ${r.contradicting.map((e) => `${e.group} (${e.contribution.toFixed(3)}): ${e.detail}`).join(" | ") || "none"}`,
    `Gates: ${r.gates.map((g) => `${g.passed ? "PASS" : g.severity === "block" ? "BLOCK" : "WARN"} ${g.title}: ${g.detail}`).join(" | ")}`,
    m
      ? `Walk-forward out-of-sample: n=${m.n}, accuracy ${pct(m.accuracy)}, base rate ${pct(m.baseRate)}, Brier skill ${pct(m.brierSkill, 2)}, AUC ${m.auc?.toFixed(3) ?? "n/a"}.`
      : "No walk-forward validation available.",
    r.validation.similar ? `Similar past predictions (${r.validation.similar.bucket}): ${r.validation.similar.count}, hit rate ${pct(r.validation.similar.hitRate)}.` : "",
    `Rule experts: ${r.experts.map((e) => `${e.name} now ${e.current > 0 ? "long" : e.current < 0 ? "short" : "neutral"} (OOS hit rate ${pct(e.hitRate)}, ${e.active} bars)`).join("; ")}`,
    `Risk: stop ${r.risk.stop ?? "n/a"}, target ${r.risk.target ?? "n/a"}, ATR ${r.risk.atrPercent?.toFixed(2) ?? "n/a"}%, round-trip cost ${r.risk.roundTripCostPct}%. ${r.risk.invalidation}`,
    `Context: ${r.context.join(" ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const NOTE_RULES = `You are the research writer for a quantitative market console. You explain a report produced by a deterministic, validated engine.
- You do NOT make predictions. Restate the engine's decision exactly; never upgrade NO_CALL to a trade or flip a direction.
- Use only numbers that appear in the report. Do not invent prices, news, fundamentals, flows or sentiment.
- If the engine abstained, explain plainly why (the BLOCK gates) and what would need to change.
- Be concise, specific and sober. Not financial advice.`;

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

/** Numbers (3+ characters) in the note that do not occur in the report text. */
export function unsupportedNumbers(note: unknown, reportText: string): string[] {
  // Digit-grouping commas ("58,469.69", "1,23,456") must not split one number into two.
  const ungroup = (s: string) => s.replace(/(\d),(?=\d)/g, "$1");
  const report = ungroup(reportText);
  const nums = ungroup(JSON.stringify(note)).match(/\d+(?:\.\d+)?/g) ?? [];
  return [...new Set(nums.filter((n) => n.length >= 3 && !report.includes(n)))];
}

export const aiRouter = Router();
aiRouter.use(aiLimiter);

aiRouter.post(
  "/ai-research",
  asyncHandler(async (req, res) => {
    const { ticker, timeframe } = researchSchema.parse(req.body);
    requireAi();
    let report: PredictionReport;
    try {
      report = await predict(ticker, timeframe);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 502;
      throw new HttpError(status, `The research note needs the quant report, which is unavailable: ${(err as Error).message}`);
    }
    const reportText = reportForPrompt(report);
    let text: string;
    let model: string;
    try {
      ({ text, model } = await generate({
        systemInstruction: NOTE_RULES,
        contents: `${reportText}

Return ONLY JSON:
{
  "decisionEcho": "${report.decision}",
  "headline": string (max 12 words),
  "summary": string (2-4 sentences),
  "bullCase": string[] (1-3 items, from the report's evidence),
  "bearCase": string[] (1-3 items, from the report's evidence),
  "watch": string[] (1-3 concrete conditions from the report that would change the view),
  "riskNotes": string
}`,
        json: true,
        temperature: 0.2,
      }));
    } catch (err) {
      throw new HttpError(502, `AI research note failed: ${(err as Error).message}`);
    }
    let note: any;
    try {
      note = JSON.parse(text);
    } catch {
      throw new HttpError(502, "AI research note returned malformed JSON.");
    }
    const warnings: string[] = [];
    if (note.decisionEcho !== report.decision) {
      warnings.push(`The AI restated the decision as "${note.decisionEcho}"; the engine's decision is ${report.decision}, and that stands.`);
      note.decisionEcho = report.decision;
    }
    const extra = unsupportedNumbers(note, reportText);
    if (extra.length) warnings.push(`The note contains numbers not found in the quant report (${extra.slice(0, 5).join(", ")}). Treat them with suspicion.`);
    res.json({ success: true, report, note, warnings, model });
  })
);

aiRouter.post(
  "/ai-chat",
  asyncHandler(async (req, res) => {
    const { message, currentTicker, context } = chatSchema.parse(req.body);
    requireAi();
    const tf = context?.timeframe ?? "1h";

    let marketBlock: string;
    let grounded = false;
    try {
      const ctx = await buildMarketContext(currentTicker, tf);
      marketBlock = ctx.text;
      grounded = true;
      try {
        marketBlock += `\n\n${reportForPrompt(await predict(currentTicker, tf))}`;
      } catch {
        marketBlock += "\n\nNo quant prediction is available for this instrument and timeframe.";
      }
    } catch (err) {
      marketBlock = `No live market data is available for ${currentTicker} right now (${(err as Error).message}). Do not state current prices or levels for it.`;
    }
    if (context?.backtest) marketBlock += `\n\nBACKTEST THE OWNER RAN IN THE APP (server-computed):\n${context.backtest}`;
    if (context?.page) marketBlock += `\n\nThe owner is on the "${context.page}" page.`;

    try {
      const { text, model } = await generate({
        contents: message,
        temperature: 0.3,
        systemInstruction: `You are the research assistant inside Veritick, a private market-intelligence console for its owner, covering Indian markets (NSE/BSE, F&O) via Angel One and crypto futures via Binance. Help with technical analysis, interpreting the app's quant reports and backtests, position sizing, risk management and TradingView PineScript. The owner is looking at ${currentTicker} on the ${tf} timeframe. Be concise and specific. When the quant report says NO_CALL, do not offer your own directional call; explain the engine's reasons instead.

${marketBlock}

${RULES}`,
      });
      res.json({ success: true, reply: text, grounded, model });
    } catch (err) {
      throw new HttpError(502, `AI chat failed: ${(err as Error).message}`);
    }
  })
);
