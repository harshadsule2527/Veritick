import { Router } from "express";
import { z } from "zod";
import { alertsConfigured, sendTestAlert } from "../alerts";
import { angelSessionInfo } from "../angelService";
import { config } from "../config";
import { instrumentsStatus } from "../instruments";
import { riskLimits } from "../risk";
import { recentAudit } from "../store";
import { HttpError } from "../http";
import { brokerConfig, getKillSwitch, getMode, setKillSwitch, setMode } from "../tradingState";

export const tradingRouter = Router();

function tradingState() {
  return {
    mode: getMode(),
    liveTradingEnabled: config.LIVE_TRADING_ENABLED,
    webhookTradingEnabled: config.WEBHOOK_TRADING_ENABLED,
    killSwitch: getKillSwitch(),
    limits: riskLimits,
    brokers: {
      binance: { mainnetConfigured: brokerConfig.binanceMainnet, testnetConfigured: brokerConfig.binanceTestnet },
      angelone: { configured: brokerConfig.angel, pinConfigured: brokerConfig.angelPin, autoLogin: brokerConfig.angelAutoLogin, session: angelSessionInfo() },
    },
    aiConfigured: Boolean(config.GEMINI_API_KEY),
    requireStopLoss: config.REQUIRE_STOP_LOSS,
    instruments: instrumentsStatus(),
    alertsConfigured: alertsConfigured(),
  };
}

tradingRouter.get("/trading/state", (_req, res) => {
  res.json({ success: true, ...tradingState() });
});

tradingRouter.post("/trading/mode", (req, res) => {
  const { mode } = z.object({ mode: z.enum(["SIMULATION", "TESTNET", "LIVE"]) }).parse(req.body);
  setMode(mode);
  res.json({ success: true, ...tradingState() });
});

tradingRouter.post("/trading/kill-switch", (req, res) => {
  const { active, reason } = z.object({ active: z.boolean(), reason: z.string().max(200).optional() }).parse(req.body);
  setKillSwitch(active, reason);
  res.json({ success: true, ...tradingState() });
});

tradingRouter.get("/audit", (req, res) => {
  const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
  res.json({ success: true, events: recentAudit(limit) });
});

tradingRouter.post("/alerts/test", (_req, res) => {
  if (!alertsConfigured()) throw new HttpError(400, "Telegram alerts are not configured (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID).");
  sendTestAlert();
  res.json({ success: true, message: "Test alert sent to Telegram." });
});
