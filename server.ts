import express from "express";
import helmet from "helmet";
import path from "path";
import { config } from "./src/server/config";
import { authRouter, requireAuth, requireClientHeader, restoreRevokedSessions } from "./src/server/auth";
import { errorHandler, HttpError, log } from "./src/server/http";
import { ensureAngelSession } from "./src/server/angelService";
import { ensureInstruments } from "./src/server/instruments";
import { aiRouter } from "./src/server/routes/ai";
import { brokersRouter } from "./src/server/routes/brokers";
import { marketRouter } from "./src/server/routes/market";
import { tradingRouter } from "./src/server/routes/trading";
import { webhooksRouter } from "./src/server/routes/webhooks";
import { intelRouter } from "./src/server/routes/intel";
import { publicRouter } from "./src/server/routes/publicRecord";
import { backfillChain } from "./src/server/quant/chain";
import { refreshRegistry } from "./src/server/registry";
import { startShadowScheduler } from "./src/server/quant/shadow";
import { flush, initStore, storeReady } from "./src/server/store";
import { restoreTradingState } from "./src/server/tradingState";

const app = express();
app.disable("x-powered-by");
if (config.TRUST_PROXY) app.set("trust proxy", 1);

app.use(
  helmet({
    // Vite's dev server injects inline scripts, so the strict CSP is production-only.
    contentSecurityPolicy: config.isProduction
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:"],
            fontSrc: ["'self'", "data:"],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            // Only force HTTPS sub-requests when the site is served over HTTPS.
            upgradeInsecureRequests: config.cookieSecure ? [] : null,
          },
        }
      : false,
    hsts: config.cookieSecure,
  })
);
app.use(express.json({ limit: "100kb" }));

// Request log: every state-changing API call and every failed request (polling GETs stay quiet).
app.use("/api", (req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    if (req.method !== "GET" || res.statusCode >= 400) {
      console.log(JSON.stringify({ ts: new Date().toISOString(), event: "http", method: req.method, path: req.originalUrl.split("?")[0], status: res.statusCode, ms: Date.now() - start, ip: req.ip }));
    }
  });
  next();
});

// Unauthenticated: health check and webhooks (which use their own secret).
const startedAt = Date.now();
app.get("/healthz", (_req, res) => {
  const ok = storeReady();
  res.status(ok ? 200 : 503).json({ ok, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
});
app.use("/api/webhooks", webhooksRouter);
// Optional read-only track record (scored predictions only); off unless PUBLIC_TRACK_RECORD=true.
if (config.PUBLIC_TRACK_RECORD) app.use(publicRouter);

// Everything else under /api needs the owner session and the anti-CSRF header.
app.use("/api", requireClientHeader);
app.use("/api/auth", authRouter);
app.use("/api", requireAuth);
app.use("/api", tradingRouter);
app.use("/api", brokersRouter);
app.use("/api", marketRouter);
app.use("/api", intelRouter);
app.use("/api", aiRouter);
app.use("/api", (_req, _res, next) => next(new HttpError(404, "Not found.")));
app.use("/api", errorHandler);

async function startServer() {
  // State first: the kill switch and sessions must be restored before any request is served.
  const dbFile = await initStore(config.DATA_DIR);
  const restored = restoreTradingState();
  // One-time: put ledger rows written before the hash chain existed onto the chain.
  const backfill = backfillChain();
  if (backfill.rows) log("ledger.chain_backfilled", backfill);
  restoreRevokedSessions();

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, { index: false, maxAge: "1h" }));
    app.get("*", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
  }
  app.use(errorHandler);

  const server = app.listen(config.PORT, config.HOST, () => {
    log("server.started", {
      url: `http://${config.HOST}:${config.PORT}`,
      env: config.NODE_ENV,
      liveTradingEnabled: config.LIVE_TRADING_ENABLED,
      webhookTradingEnabled: config.WEBHOOK_TRADING_ENABLED,
      killSwitch: restored.killSwitch,
      angelSessionRestored: restored.angelSession,
      db: dbFile,
    });
    // Warm the Angel One instrument list in the background (~40 MB, cached on disk per day).
    ensureInstruments().catch((err) => log("instruments.load_failed", { error: (err as Error).message }));
    // With ANGEL_TOTP_SECRET set, sign in to Angel One now and again whenever the trading day rolls over.
    const keepAngelSession = () => ensureAngelSession().catch(() => undefined);
    keepAngelSession();
    setInterval(keepAngelSession, 5 * 60_000).unref();
    // Market registry (Binance contracts, NSE masters) and the live shadow-prediction schedule.
    refreshRegistry().catch((err) => log("registry.load_failed", { error: (err as Error).message }));
    if (process.env.SHADOW_PREDICTIONS !== "false") startShadowScheduler();
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    console.error(err.code === "EADDRINUSE" ? `[startup] Port ${config.PORT} is already in use. Is another Veritick server running?` : `[startup] ${err.message}`);
    process.exit(1);
  });

  // Graceful shutdown (docker stop sends SIGTERM): stop accepting requests, let in-flight orders finish.
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log("server.stopping", { signal });
    server.close(() => {
      flush();
      process.exit(0);
    });
    setTimeout(() => {
      flush();
      process.exit(0);
    }, 15_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

process.on("unhandledRejection", (reason) => {
  log("server.error", { kind: "unhandledRejection", error: reason instanceof Error ? reason.message : String(reason) });
});
process.on("uncaughtException", (err) => {
  log("server.error", { kind: "uncaughtException", error: err.message });
  // State may be inconsistent: exit and let the process manager restart cleanly.
  setTimeout(() => process.exit(1), 1000).unref();
});

startServer().catch((err) => {
  console.error("[startup] failed:", err);
  process.exit(1);
});
