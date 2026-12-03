import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { TIMEFRAMES, type Timeframe } from "../../data/watchlist";
import { asyncHandler, HttpError } from "../http";
import { barsPerYear, getCandles, resolveMarketSymbol } from "../marketData";
import { getInstrument, getWatchlists, queryRegistry, saveWatchlists, invalidateRegistry, instrumentsByIds } from "../registry";
import { MODEL_VERSION, predict } from "../quant/engine";
import { labOptions, runLab, strategySpec, type CostProfile } from "../quant/lab";
import { ledgerReport, recordPrediction, resolveDuePredictions } from "../quant/ledger";
import { marketOverview } from "../quant/overview";
import { scan, UNIVERSES, type Universe } from "../quant/scanner";
import { RANK_TIMEFRAMES, RANK_UNIVERSES, rankUniverse } from "../quant/ranking";
import { runShadowCycle, shadowStatus } from "../quant/shadow";
import { resolveDueRankings } from "../quant/rankLedger";
import { callsCsv, chainExport, trackRecord } from "../quant/trackRecord";
import { config } from "../config";

export const intelRouter = Router();

const timeframe = z.enum(TIMEFRAMES);

// Model fitting and scans are CPU-heavy; keep a single owner from accidentally hammering them.
const heavyLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many analysis requests. Wait a minute." } });

// ---------- Registry ----------

intelRouter.get(
  "/registry",
  asyncHandler(async (req, res) => {
    const q = z
      .object({
        assetClass: z.enum(["crypto", "equity", "index"]).optional(),
        venue: z.enum(["BINANCE", "NSE", "BSE"]).optional(),
        q: z.string().trim().max(60).optional(),
        tag: z.string().trim().max(60).optional(),
        sector: z.string().trim().max(80).optional(),
        minTurnover: z.coerce.number().min(0).optional(),
        sort: z.enum(["turnover", "change", "marketCap", "volatility", "name", "change20d"]).optional(),
        dir: z.enum(["asc", "desc"]).optional(),
        offset: z.coerce.number().int().min(0).max(100_000).optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      })
      .parse(req.query);
    res.json({ success: true, ...(await queryRegistry(q)) });
  })
);

intelRouter.get(
  "/registry/instrument",
  asyncHandler(async (req, res) => {
    const { id } = z.object({ id: z.string().min(3).max(60) }).parse(req.query);
    const inst = await getInstrument(id.toUpperCase());
    if (!inst) throw new HttpError(404, `No instrument ${id}.`);
    res.json({ success: true, instrument: inst });
  })
);

intelRouter.get(
  "/search",
  asyncHandler(async (req, res) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(60) }).parse(req.query);
    const page = await queryRegistry({ q, limit: 15 });
    res.json({ success: true, items: page.items });
  })
);

intelRouter.get(
  "/registry/instruments",
  asyncHandler(async (req, res) => {
    const { ids } = z.object({ ids: z.string().max(4000) }).parse(req.query);
    const list = [...new Set(ids.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 200);
    res.json({ success: true, items: await instrumentsByIds(list) });
  })
);

intelRouter.post("/registry/refresh", (_req, res) => {
  invalidateRegistry();
  res.json({ success: true });
});

// ---------- Watchlists ----------

const watchlistsSchema = z
  .array(
    z.object({
      id: z.string().regex(/^[a-z0-9-]{1,40}$/),
      name: z.string().trim().min(1).max(40),
      items: z.array(z.string().regex(/^(BINANCE|NSE|BSE|INDEX):[A-Z0-9 &._-]{1,40}$/)).max(200),
    })
  )
  .min(1)
  .max(20);

intelRouter.get("/watchlists", (_req, res) => {
  res.json({ success: true, watchlists: getWatchlists() });
});

intelRouter.put("/watchlists", (req, res) => {
  const lists = watchlistsSchema.parse(req.body?.watchlists);
  saveWatchlists(lists);
  res.json({ success: true, watchlists: lists });
});

// ---------- Predictions ----------

intelRouter.get(
  "/predict",
  heavyLimiter,
  asyncHandler(async (req, res) => {
    const { symbol, tf } = z.object({ symbol: z.string().min(1).max(60), tf: timeframe.default("1h") }).parse(req.query);
    const report = await predict(symbol, tf);
    // Every prediction the owner looks at is also written to the audit trail (once per bar).
    recordPrediction(report, "user");
    res.json({ success: true, report });
  })
);

intelRouter.get(
  "/performance",
  asyncHandler(async (req, res) => {
    const f = z
      .object({ instrumentId: z.string().max(60).optional(), timeframe: timeframe.optional(), source: z.enum(["user", "shadow"]).optional(), limit: z.coerce.number().int().min(1).max(500).optional() })
      .parse(req.query);
    res.json({ success: true, modelVersion: MODEL_VERSION, ...ledgerReport(f), shadow: shadowStatus() });
  })
);

intelRouter.post(
  "/performance/shadow-run",
  asyncHandler(async (_req, res) => {
    const run = await runShadowCycle();
    res.json({ success: true, run, shadow: shadowStatus() });
  })
);

intelRouter.post(
  "/performance/resolve",
  asyncHandler(async (_req, res) => {
    const resolved = await resolveDuePredictions(200);
    const rankings = await resolveDueRankings(5);
    res.json({ success: true, resolved: resolved + rankings, predictions: resolved, rankings });
  })
);

// ---------- Track record ----------

intelRouter.get("/track-record", (_req, res) => {
  res.json({ success: true, ...trackRecord(), publicEnabled: config.PUBLIC_TRACK_RECORD });
});

intelRouter.get("/track-record/chain.json", (_req, res) => {
  res.setHeader("Content-Disposition", 'attachment; filename="veritick-ledger-chain.json"');
  res.json(chainExport());
});

intelRouter.get("/track-record/calls.csv", (_req, res) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="veritick-scored-calls.csv"');
  res.send(callsCsv());
});

// ---------- Overview and scanner ----------

intelRouter.get(
  "/overview",
  asyncHandler(async (_req, res) => {
    res.json(await marketOverview());
  })
);

intelRouter.get(
  "/scan",
  heavyLimiter,
  asyncHandler(async (req, res) => {
    const { universe, tf, model } = z
      .object({
        universe: z.enum(Object.keys(UNIVERSES) as [Universe, ...Universe[]]).default("crypto-top30"),
        tf: timeframe.default("1D"),
        model: z.enum(["0", "1"]).default("0"),
      })
      .parse(req.query);
    res.json(await scan(universe, tf, model === "1"));
  })
);

intelRouter.get("/scan/universes", (_req, res) => {
  res.json({ success: true, universes: Object.entries(UNIVERSES).map(([id, label]) => ({ id, label })) });
});

// ---------- Cross-sectional ranking ----------

intelRouter.get(
  "/rank",
  heavyLimiter,
  asyncHandler(async (req, res) => {
    const { universe, tf } = z
      .object({
        universe: z.enum(RANK_UNIVERSES as [Universe, ...Universe[]]).default("crypto-top30"),
        tf: z.enum(RANK_TIMEFRAMES as [Timeframe, ...Timeframe[]]).default("1D"),
      })
      .parse(req.query);
    if (!universe.startsWith("crypto") && tf === "4h") throw new HttpError(400, "4h candles are not available for Indian markets; use 1h or 1D.");
    res.json(await rankUniverse(universe, tf));
  })
);

intelRouter.get("/rank/universes", (_req, res) => {
  res.json({ success: true, universes: RANK_UNIVERSES.map((id) => ({ id, label: UNIVERSES[id] })), timeframes: RANK_TIMEFRAMES });
});

// ---------- Strategy lab ----------

intelRouter.post(
  "/lab",
  heavyLimiter,
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        symbol: z.string().min(1).max(60),
        timeframe: timeframe.default("1h"),
        bars: z.coerce.number().int().min(300).max(1500).default(1500),
        variants: z.array(z.object({ label: z.string().trim().max(40).optional(), spec: strategySpec })).min(1).max(6),
        options: labOptions.prefault({}),
        costProfile: z.enum(["auto", "crypto", "india_intraday", "india_delivery", "index"]).default("auto"),
      })
      .parse(req.body);
    const sym = await resolveMarketSymbol(input.symbol);
    const tf = input.timeframe as Timeframe;
    const { closed, provider } = await getCandles(sym, tf, input.bars);
    if (closed.length < 300) throw new HttpError(422, `Only ${closed.length} candles for ${sym.label}; the lab needs at least 300.`);
    const profile: CostProfile =
      input.costProfile !== "auto"
        ? input.costProfile
        : sym.source === "binance"
          ? "crypto"
          : /Index/.test(sym.assetClass)
            ? "index"
            : tf === "1D"
              ? "india_delivery"
              : "india_intraday";
    const results = input.variants.map((v, i) =>
      runLab(closed, v.spec, input.options, { profile, barsPerYear: barsPerYear(sym.source, tf), tf, label: v.label || `Variant ${String.fromCharCode(65 + i)}` })
    );
    res.json({ success: true, symbol: { id: sym.registryId ?? sym.id, label: sym.label, exchange: sym.exchange }, timeframe: tf, provider, costProfile: profile, results });
  })
);
