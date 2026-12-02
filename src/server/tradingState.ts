import { config } from "./config";
import { HttpError, log } from "./http";
import type { AngelOneCredentials, BinanceCredentials, BinanceNetwork } from "./liveBrokerEngine";
import { deleteState, getState, seal, setState, unseal } from "./store";

/**
 * SIMULATION: paper trading only; no broker order is ever sent.
 * TESTNET:    Binance orders go to the Binance futures testnet with testnet keys. Angel One has no
 *             sandbox, so Angel One stays on paper trading.
 * LIVE:       real orders on Binance mainnet and Angel One. Requires LIVE_TRADING_ENABLED=true.
 *
 * The Binance network is derived from the mode, never chosen separately, so "TESTNET" can never
 * reach mainnet.
 */
export type TradingMode = "SIMULATION" | "TESTNET" | "LIVE";

interface AngelSession {
  jwtToken: string;
  refreshToken: string;
  feedToken: string;
  clientCode: string;
  clientName: string;
  connectedAt: string;
  /** IST trading day the session was created on; Angel One sessions end with the day. */
  day: number;
}

const state = {
  mode: "SIMULATION" as TradingMode,
  modeChangedAt: new Date().toISOString(),
  killSwitch: false,
  killSwitchReason: "",
  killSwitchAt: null as string | null,
  angelSession: null as AngelSession | null,
};

export const brokerConfig = {
  binanceMainnet: Boolean(config.BINANCE_API_KEY && config.BINANCE_API_SECRET),
  binanceTestnet: Boolean(config.BINANCE_TESTNET_API_KEY && config.BINANCE_TESTNET_API_SECRET),
  angel: Boolean(config.ANGEL_CLIENT_CODE && config.ANGEL_API_KEY),
  angelPin: Boolean(config.ANGEL_PIN),
  angelAutoLogin: Boolean(config.ANGEL_CLIENT_CODE && config.ANGEL_API_KEY && config.ANGEL_PIN && config.ANGEL_TOTP_SECRET),
};

export function getMode(): TradingMode {
  return state.mode;
}

export function setMode(mode: TradingMode) {
  if (mode === "LIVE" && !config.LIVE_TRADING_ENABLED) {
    throw new HttpError(403, "Live trading is disabled on the server. Set LIVE_TRADING_ENABLED=true and restart to allow it.");
  }
  if (mode === "TESTNET" && !brokerConfig.binanceTestnet) {
    throw new HttpError(400, "TESTNET mode needs BINANCE_TESTNET_API_KEY and BINANCE_TESTNET_API_SECRET in the server environment.");
  }
  if (mode !== state.mode) {
    log("trading.mode_changed", { from: state.mode, to: mode });
    state.mode = mode;
    state.modeChangedAt = new Date().toISOString();
  }
}

/**
 * Every order request carries the mode the UI believed it was in. If the server mode has
 * changed since (another tab, a restart), reject instead of trading in the wrong mode.
 */
export function assertExpectedMode(expected: TradingMode | undefined): TradingMode {
  if (expected && expected !== state.mode) {
    throw new HttpError(409, `Server is in ${state.mode} mode but this request expected ${expected}. Refresh and try again.`);
  }
  return state.mode;
}

export function getKillSwitch() {
  return { active: state.killSwitch, reason: state.killSwitchReason, at: state.killSwitchAt };
}

export function setKillSwitch(active: boolean, reason = "") {
  state.killSwitch = active;
  state.killSwitchReason = active ? reason || "Activated manually" : "";
  state.killSwitchAt = active ? new Date().toISOString() : null;
  setState("killSwitch", getKillSwitch()); // survives restarts
  log("trading.kill_switch", { active, reason: state.killSwitchReason });
}

/**
 * Restores durable state after the store opens. The trading mode is deliberately NOT restored:
 * every start begins in SIMULATION. The kill switch IS restored, so a restart cannot lift it.
 */
export function restoreTradingState() {
  const ks = getState<{ active: boolean; reason: string; at: string | null }>("killSwitch");
  if (ks?.active) {
    state.killSwitch = true;
    state.killSwitchReason = ks.reason;
    state.killSwitchAt = ks.at;
  }
  const sealed = getState<string>("angelSession");
  if (sealed) {
    const raw = unseal(sealed, config.SESSION_SECRET);
    const s = raw ? (JSON.parse(raw) as AngelSession) : null;
    if (s && s.day === istStartOfDay()) state.angelSession = s;
    else deleteState("angelSession");
  }
  return { killSwitch: state.killSwitch, angelSession: Boolean(state.angelSession) };
}

export function assertKillSwitchOff() {
  if (state.killSwitch) {
    throw new HttpError(423, `Kill switch is ON (${state.killSwitchReason}). New orders are blocked; closing positions is still allowed.`);
  }
}

// ---------- Binance credentials per mode ----------

/** Public market data comes from the network that matches the mode (paper uses mainnet prices). */
export function binanceNetworkFor(mode: TradingMode): BinanceNetwork {
  return mode === "TESTNET" ? "TESTNET" : "MAINNET";
}

export function binanceCredsFor(mode: TradingMode): BinanceCredentials {
  if (mode === "LIVE") {
    if (!brokerConfig.binanceMainnet) throw new HttpError(400, "Binance mainnet keys are not configured (BINANCE_API_KEY / BINANCE_API_SECRET).");
    return { apiKey: config.BINANCE_API_KEY!, secretKey: config.BINANCE_API_SECRET!, network: "MAINNET" };
  }
  if (mode === "TESTNET") {
    if (!brokerConfig.binanceTestnet) throw new HttpError(400, "Binance testnet keys are not configured.");
    return { apiKey: config.BINANCE_TESTNET_API_KEY!, secretKey: config.BINANCE_TESTNET_API_SECRET!, network: "TESTNET" };
  }
  throw new HttpError(500, "No Binance credentials in SIMULATION mode.");
}

// ---------- Angel One session ----------

export function getAngelSession() {
  if (state.angelSession && state.angelSession.day !== istStartOfDay()) {
    log("angel.session_expired", { clientCode: state.angelSession.clientCode });
    state.angelSession = null;
    deleteState("angelSession");
  }
  return state.angelSession;
}

export function setAngelSession(session: (Omit<AngelSession, "day"> & { day?: number }) | null) {
  state.angelSession = session ? { ...session, day: session.day ?? istStartOfDay() } : null;
  // Tokens are stored encrypted so a restart during the day does not need a new TOTP.
  if (state.angelSession) setState("angelSession", seal(JSON.stringify(state.angelSession), config.SESSION_SECRET));
  else deleteState("angelSession");
  log(session ? "angel.connected" : "angel.disconnected", session ? { clientCode: session.clientCode } : {});
}

export function angelCreds(): AngelOneCredentials {
  if (!brokerConfig.angel) throw new HttpError(400, "Angel One is not configured (ANGEL_CLIENT_CODE / ANGEL_API_KEY).");
  const s = getAngelSession();
  if (!s) throw new HttpError(409, "Angel One is not connected. Sign in with your TOTP first.");
  return { clientCode: s.clientCode, apiKey: config.ANGEL_API_KEY!, jwtToken: s.jwtToken };
}

// ---------- Time helpers ----------

const IST_OFFSET_MS = 5.5 * 3600_000;

/** Start of the current trading day in India (00:00 IST), as epoch ms. */
export function istStartOfDay(now = Date.now()): number {
  const ist = new Date(now + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS;
}
