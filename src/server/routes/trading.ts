import { Router } from "express";
import { z } from "zod";
import { angelSessionInfo } from "../angelService";
import { config } from "../config";
import { DEMO_SIGNALS } from "../demoSignals";
import { instrumentsStatus } from "../instruments";
import { riskLimits } from "../risk";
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
      angelone: { configured: brokerConfig.angel, pinConfigured: brokerConfig.angelPin, session: angelSessionInfo() },
    },
    aiConfigured: Boolean(config.GEMINI_API_KEY),
    requireStopLoss: config.REQUIRE_STOP_LOSS,
    instruments: instrumentsStatus(),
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

tradingRouter.get("/signals", (_req, res) => {
  res.json({ success: true, demo: true, signals: DEMO_SIGNALS });
});
