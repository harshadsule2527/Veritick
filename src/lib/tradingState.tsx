import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, errorMessage, type TradingState } from "./api";

interface TradingStateValue {
  trading: TradingState | null;
  error: string | null;
  /** Re-reads /api/trading/state. */
  refresh: () => Promise<void>;
  /** Use the state an action endpoint returned, without waiting for the next poll. */
  setTrading: (s: TradingState) => void;
}

const Ctx = createContext<TradingStateValue | null>(null);

/**
 * The server's trading mode, kill switch and limits, shared by the app shell (which shows the mode
 * on every page) and the trade page (which changes it).
 */
export const TradingStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [trading, setTrading] = useState<TradingState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setTrading(await api<TradingState>("/api/trading/state"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(() => document.visibilityState === "visible" && refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  return <Ctx.Provider value={{ trading, error, refresh, setTrading }}>{children}</Ctx.Provider>;
};

export function useTradingState() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTradingState must be used inside TradingStateProvider");
  return v;
}
