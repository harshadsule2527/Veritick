import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import type { RegistryInstrument, RegistryPage } from "../data/registry";
import type { PredictionReport, Evidence, Gate } from "../server/quant/engine";
import type { LabResult } from "../server/quant/lab";
import type { ScanRow } from "../server/quant/scanner";
import type { ForecastMetrics, CalibrationBin } from "../server/quant/metrics";

export type { RegistryInstrument, RegistryPage, PredictionReport, Evidence, Gate, LabResult, ScanRow, ForecastMetrics, CalibrationBin };

/** Loads a GET endpoint, optionally polling while the tab is visible. `path = null` skips loading. */
export function useApi<T>(path: string | null, opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (id === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (err) {
      if (id === seq.current) setError(errorMessage(err));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setData(null);
    load();
    if (!opts.pollMs) return;
    const t = setInterval(() => document.visibilityState === "visible" && load(), opts.pollMs);
    return () => clearInterval(t);
  }, [load, opts.pollMs]);

  return { data, error, loading, reload: load };
}

export interface Watchlist {
  id: string;
  name: string;
  items: string[];
}

export const assetLabel = (i: Pick<RegistryInstrument, "assetClass" | "venue">) =>
  i.assetClass === "crypto" ? "Crypto perp" : i.assetClass === "index" ? `${i.venue} index` : `${i.venue} equity`;

/** Short, human label for a registry id: "BINANCE:BTCUSDT" → "BTCUSDT", "INDEX:NIFTY 50" → "NIFTY 50". */
export const idLabel = (id: string) => id.replace(/^(BINANCE|NSE|BSE|INDEX):/, "");
export const idVenue = (id: string) => id.split(":")[0];

export const compactMoney = (v: number | undefined | null, currency: "INR" | "USDT" | string) => {
  if (v === undefined || v === null || !Number.isFinite(v)) return "—";
  if (currency === "INR") {
    if (v >= 1e7) return `₹${(v / 1e7).toFixed(v >= 1e9 ? 0 : 1)} Cr`;
    if (v >= 1e5) return `₹${(v / 1e5).toFixed(1)} L`;
    return `₹${Math.round(v).toLocaleString("en-IN")}`;
  }
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
};

export const pctText = (v: number | undefined | null, d = 2) => (v === undefined || v === null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}%`);
export const prob = (p: number | null | undefined, d = 1) => (p === null || p === undefined ? "—" : `${(p * 100).toFixed(d)}%`);
