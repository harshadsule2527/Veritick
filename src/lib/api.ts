/** Fetch wrapper for the TradeVisor API: adds the anti-CSRF header and turns failures into errors. */

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: unknown
  ) {
    super(message);
  }
}

export const UNAUTHORIZED_EVENT = "tv:unauthorized";

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = opts.body !== undefined;
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (hasBody ? "POST" : "GET"),
      credentials: "same-origin",
      headers: {
        "x-tradevisor-client": "1",
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError("Cannot reach the TradeVisor server. Check your connection.", 0);
  }

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON body; handled below.
  }

  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  if (!res.ok || data?.success === false) {
    throw new ApiError(data?.message || `Request failed (HTTP ${res.status})`, res.status, data?.details);
  }
  return data as T;
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

// ---------- Shared response types ----------

export type TradingMode = "SIMULATION" | "TESTNET" | "LIVE";

export interface TradingState {
  mode: TradingMode;
  liveTradingEnabled: boolean;
  webhookTradingEnabled: boolean;
  killSwitch: { active: boolean; reason: string; at: string | null };
  limits: {
    maxOrderNotional: { USDT: number; INR: number };
    maxDailyLoss: { USDT: number; INR: number };
    maxLeverage: number;
  };
  brokers: {
    binance: { mainnetConfigured: boolean; testnetConfigured: boolean };
    angelone: { configured: boolean; pinConfigured: boolean; session: AngelSessionInfo };
  };
  aiConfigured: boolean;
  requireStopLoss: boolean;
  instruments: { loaded: boolean; count: number; forDay: string | null };
  alertsConfigured: boolean;
}

export interface AngelSessionInfo {
  connected: boolean;
  clientCode?: string;
  clientName?: string;
  connectedAt?: string;
}

export interface OrderResult {
  message: string;
  warnings: string[];
  mode: TradingMode;
}
