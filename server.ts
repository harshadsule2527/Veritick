import express from "express";
import helmet from "helmet";
import path from "path";
import { config } from "./src/server/config";
import { authRouter, requireAuth, requireClientHeader } from "./src/server/auth";
import { errorHandler, HttpError, log } from "./src/server/http";
import { ensureAngelSession } from "./src/server/angelService";
import { ensureInstruments } from "./src/server/instruments";
import { aiRouter } from "./src/server/routes/ai";
import { brokersRouter } from "./src/server/routes/brokers";
import { marketRouter } from "./src/server/routes/market";
import { tradingRouter } from "./src/server/routes/trading";
import { webhooksRouter } from "./src/server/routes/webhooks";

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

// Unauthenticated: health check and webhooks (which use their own secret).
app.get("/healthz", (_req, res) => res.json({ ok: true }));
app.use("/api/webhooks", webhooksRouter);

// Everything else under /api needs the owner session and the anti-CSRF header.
app.use("/api", requireClientHeader);
app.use("/api/auth", authRouter);
app.use("/api", requireAuth);
app.use("/api", tradingRouter);
app.use("/api", brokersRouter);
app.use("/api", marketRouter);
app.use("/api", aiRouter);
app.use("/api", (_req, _res, next) => next(new HttpError(404, "Not found.")));
app.use("/api", errorHandler);

async function startServer() {
  if (!config.isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, { index: false }));
    app.get("*", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
  }
  app.use(errorHandler);

  app.listen(config.PORT, config.HOST, () => {
    log("server.started", {
      url: `http://${config.HOST}:${config.PORT}`,
      env: config.NODE_ENV,
      liveTradingEnabled: config.LIVE_TRADING_ENABLED,
      webhookTradingEnabled: config.WEBHOOK_TRADING_ENABLED,
    });
    // Warm the Angel One instrument list in the background (~40 MB, cached on disk per day).
    ensureInstruments().catch((err) => log("instruments.load_failed", { error: (err as Error).message }));
    // With ANGEL_TOTP_SECRET set, sign in to Angel One now and again whenever the trading day rolls over.
    const keepAngelSession = () => ensureAngelSession().catch(() => undefined);
    keepAngelSession();
    setInterval(keepAngelSession, 5 * 60_000).unref();
  });
}

startServer();
