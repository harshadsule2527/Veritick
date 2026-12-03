import type { Timeframe } from "../../data/watchlist";
import { log } from "../http";
import { registryInstrumentsSync, refreshRegistry } from "../registry";
import { predict } from "./engine";
import { recordPrediction, resolveDuePredictions } from "./ledger";
import { rankUniverse } from "./ranking";
import { resolveDueRankings } from "./rankLedger";
import type { Universe } from "./scanner";

/**
 * Live shadow testing: on a schedule, the engine predicts a fixed, liquid universe on every newly
 * closed bar and writes each prediction to the append-only ledger. Nothing is traded. Outcomes are
 * filled in when the horizon passes, so the Performance page shows how the model does on data it
 * had not seen, including every miss and every abstention.
 */

const SHADOW_TIMEFRAMES: Timeframe[] = ["1h", "1D"];
/** Daily rankings recorded for the track record (one snapshot per universe per daily bar). */
const SHADOW_RANKINGS: [Universe, Timeframe][] = [
  ["crypto-top30", "1D"],
  ["crypto-top60", "1D"],
  ["nifty50", "1D"],
];
const INDIA_CORE = ["INDEX:NIFTY 50", "INDEX:NIFTY BANK", "NSE:RELIANCE", "NSE:HDFCBANK", "NSE:ICICIBANK", "NSE:INFY", "NSE:TCS", "NSE:SBIN"];

export function shadowUniverse(): string[] {
  const crypto = registryInstrumentsSync()
    .filter((i) => i.assetClass === "crypto" && i.metrics.turnover)
    .sort((a, b) => (b.metrics.turnover ?? 0) - (a.metrics.turnover ?? 0))
    .slice(0, 12)
    .map((i) => i.id);
  return [...(crypto.length ? crypto : ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"]), ...INDIA_CORE];
}

let running = false;
let lastRun: { at: string; recorded: number; resolved: number; failed: number; rankings?: number; rankingsResolved?: number } | null = null;

export async function runShadowCycle() {
  if (running) return lastRun;
  running = true;
  let recorded = 0;
  let failed = 0;
  try {
    await refreshRegistry("crypto").catch(() => undefined);
    for (const id of shadowUniverse()) {
      for (const tf of SHADOW_TIMEFRAMES) {
        try {
          if (recordPrediction(await predict(id, tf), "shadow")) recorded++;
        } catch {
          failed++;
        }
      }
    }
    // Rankings are cached for 30 minutes and record at most one snapshot per bar, so starting them
    // every cycle costs little after the first build.
    let rankings = 0;
    for (const [u, tf] of SHADOW_RANKINGS) {
      try {
        // A cold crypto build takes a minute or two; it keeps running in the background and records
        // its snapshot when it finishes, so the cycle does not wait for it.
        const r = await rankUniverse(u, tf, 8_000, "shadow");
        if (!r.pending) rankings++;
      } catch {
        failed++;
      }
    }
    const resolved = await resolveDuePredictions(200);
    const rankingsResolved = await resolveDueRankings(3).catch(() => 0);
    lastRun = { at: new Date().toISOString(), recorded, resolved, failed, rankings, rankingsResolved };
    if (recorded || resolved) log("shadow.cycle", lastRun);
  } finally {
    running = false;
  }
  return lastRun;
}

export const shadowStatus = () => ({ running, lastRun, universe: shadowUniverse(), timeframes: SHADOW_TIMEFRAMES, rankings: SHADOW_RANKINGS.map(([u, tf]) => `${u} ${tf}`) });

export function startShadowScheduler() {
  const tick = () => runShadowCycle().catch((err) => log("shadow.failed", { error: (err as Error).message }));
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 15 * 60_000).unref();
}
