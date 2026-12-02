import React, { useCallback, useEffect, useState } from "react";
import { ChevronRight, Copy, RefreshCw } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import type { Signal, Timeframe } from "../types";
import { fixed, MINUS, shortTime } from "../lib/format";
import { Badge, Button, EmptyState, IconButton, Notice, Panel, Segmented, Skeleton, Spinner, TableWrap } from "./ui";

interface ScanResponse {
  timeframe: Timeframe;
  strategy: string;
  signals: Signal[];
  unavailable: { label: string; reason: string }[];
  generatedAt: string;
}

interface SignalScannerProps {
  selectedTicker?: string;
  onSelectTicker?: (ticker: string) => void;
  onAnalyzeTicker?: (ticker: string) => void;
  onCopySignal?: (signal: Signal) => void;
  onExecuteAngelOne?: (signal: Signal) => void;
}

const SCAN_TIMEFRAMES: Timeframe[] = ["15m", "1h", "4h", "1D"];

const STATUS: Record<Signal["status"], { label: string; tone: "neutral" | "up" | "down" }> = {
  ACTIVE: { label: "Active", tone: "neutral" },
  "TARGET 1 HIT": { label: "1R hit", tone: "up" },
  "TARGET 2 HIT": { label: "2R hit", tone: "up" },
  "TARGET 3 HIT": { label: "3R hit", tone: "up" },
  "STOP LOSS": { label: "Stopped", tone: "down" },
};

const priceFmt = (s: Signal) => {
  const d = s.entry >= 100 ? 2 : s.entry >= 1 ? 3 : 5;
  const cur = s.source === "angel" ? "₹" : "";
  return (v: number) => `${cur}${fixed(v, d)}`;
};

const ago = (s: Signal) => (s.barsAgo > 0 ? `${s.barsAgo} bar${s.barsAgo > 1 ? "s" : ""} ago` : "Last closed bar");

export const SignalScanner: React.FC<SignalScannerProps> = ({ selectedTicker, onSelectTicker, onAnalyzeTicker, onCopySignal, onExecuteAngelOne }) => {
  const [tf, setTf] = useState<Timeframe>("1h");
  const [data, setData] = useState<ScanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "BUY" | "SELL">("ALL");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<ScanResponse>(`/api/signals?tf=${tf}`));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [tf]);

  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 120_000);
    return () => clearInterval(timer);
  }, [load]);

  const all = data?.signals ?? [];
  const shown = all.filter((s) => filter === "ALL" || s.type === filter);
  const unavailable = data?.unavailable ?? [];
  const angelBlocked = unavailable.filter((u) => /Angel One/.test(u.reason));
  const otherFailures = unavailable.filter((u) => !/Angel One/.test(u.reason));
  const counts = { ALL: all.length, BUY: all.filter((s) => s.type === "BUY").length, SELL: all.filter((s) => s.type === "SELL").length };

  const showOnChart = (s: Signal) => {
    onSelectTicker?.(s.watchId);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const actions = (s: Signal, compact = false) => (
    <div className="flex items-center justify-end gap-1">
      {onCopySignal && (
        <IconButton size="sm" label={`Copy ${s.ticker} signal`} onClick={() => onCopySignal(s)}>
          <Copy className="size-3.5" />
        </IconButton>
      )}
      {onAnalyzeTicker && (
        <Button size="sm" variant="ghost" onClick={() => onAnalyzeTicker(s.watchId)}>
          Analyse
        </Button>
      )}
      {onExecuteAngelOne &&
        (s.tradable ? (
          <Button size="sm" variant="secondary" onClick={() => onExecuteAngelOne(s)} title={`Open the ${s.source === "binance" ? "Binance" : "Angel One"} order ticket`}>
            {compact ? (
              "Order"
            ) : (
              <>
                <span className="xl:hidden">Order</span>
                <span className="hidden xl:inline">Order ticket</span>
              </>
            )}
          </Button>
        ) : (
          <span className="px-2 text-xs text-ink-3" title="Indices can’t be traded directly">
            Index
          </span>
        ))}
    </div>
  );

  return (
    <Panel
      flush
      title={
        <span className="flex items-center gap-2">
          Signal scanner {loading && <Spinner className="size-3.5 text-ink-3" />}
        </span>
      }
      description={
        <>
          {data?.strategy ?? "TradeVisor Trend v1."} Signals from the last 5 closed candles of the watchlist: mechanical rules, not predictions.
          {data && ` Scanned ${new Date(data.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`}
        </>
      }
      actions={
        <>
          <Segmented
            size="sm"
            label="Signal side"
            value={filter}
            onChange={setFilter}
            options={(["ALL", "BUY", "SELL"] as const).map((f) => ({
              value: f,
              label: (
                <>
                  {f === "ALL" ? "All" : f === "BUY" ? "Buy" : "Sell"}
                  {data && <span className="ml-1 text-ink-3">{counts[f]}</span>}
                </>
              ),
            }))}
          />
          <Segmented size="sm" label="Scan timeframe" value={tf} onChange={setTf} options={SCAN_TIMEFRAMES.map((t) => ({ value: t, label: t }))} />
          <IconButton size="sm" label="Scan again" onClick={load} disabled={loading}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          </IconButton>
        </>
      }
    >
      {(error || angelBlocked.length > 0 || otherFailures.length > 0) && (
        <div className="space-y-2 border-b border-line p-4">
          {error && (
            <Notice tone="error" title="The scan failed" action={<Button size="sm" onClick={load}>Try again</Button>}>
              {error}
            </Notice>
          )}
          {angelBlocked.length > 0 && (
            <Notice tone="warning">
              {angelBlocked.length} NSE symbols were skipped. Connect Angel One on the Trade page to scan them.
            </Notice>
          )}
          {otherFailures.length > 0 && <p className="text-xs text-ink-3">Not scanned: {otherFailures.map((u) => `${u.label} (${u.reason})`).join("; ")}</p>}
        </div>
      )}

      {!data && !error ? (
        <div className="space-y-3 p-4" aria-busy>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : data && shown.length === 0 ? (
        <EmptyState compact title={`No ${filter === "ALL" ? "" : filter === "BUY" ? "buy " : "sell "}signals on ${tf}`}>
          Nothing triggered in the last 5 closed candles. Try another timeframe.
        </EmptyState>
      ) : (
        <>
          {/* Desktop table */}
          <TableWrap className="hidden md:block">
            <table className="tv-table">
              <thead>
                <tr>
                  <th className="w-8" aria-label="Details" />
                  <th>Symbol</th>
                  <th>Side</th>
                  <th className="is-num">Signal close</th>
                  <th className="is-num">Stop</th>
                  <th className="is-num hidden xl:table-cell">1R</th>
                  <th className="is-num">2R</th>
                  <th className="is-num hidden xl:table-cell">3R</th>
                  <th>Status</th>
                  <th className="is-num hidden xl:table-cell" title="The same rules backtested on the candles the scanner loaded">
                    Backtest
                  </th>
                  <th className="hidden xl:table-cell">Signal time</th>
                  <th className="is-sticky text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => {
                  const p = priceFmt(s);
                  const isOpen = open === s.id;
                  const selected = s.watchId === selectedTicker;
                  return (
                    <React.Fragment key={s.id}>
                      <tr className={isOpen ? "[&>td]:bg-sunken [&>td]:border-b-0" : ""}>
                        <td className="!px-1.5">
                          <IconButton size="sm" label={isOpen ? "Hide details" : "Show details"} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)}>
                            <ChevronRight className={`size-4 transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`} />
                          </IconButton>
                        </td>
                        <td>
                          <button type="button" onClick={() => showOnChart(s)} className="text-left hover:underline underline-offset-2" title="Show on chart">
                            <span className="block font-medium text-ink">{s.ticker}</span>
                          </button>
                          <span className="block text-xs text-ink-3">
                            {ago(s)}
                            {selected && ", on chart"}
                          </span>
                        </td>
                        <td>
                          <Badge tone={s.type === "BUY" ? "up" : "down"}>{s.type === "BUY" ? "Buy" : "Sell"}</Badge>
                        </td>
                        <td className="is-num font-medium text-ink">{p(s.entry)}</td>
                        <td className="is-num text-down">{p(s.stopLoss)}</td>
                        <td className="is-num hidden xl:table-cell">{p(s.target1)}</td>
                        <td className="is-num">{p(s.target2)}</td>
                        <td className="is-num hidden xl:table-cell">{p(s.target3)}</td>
                        <td>
                          <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>
                        </td>
                        <td className="is-num hidden xl:table-cell">
                          <span className={s.stats.netProfitPercent >= 0 ? "text-up" : "text-down"}>
                            {s.stats.netProfitPercent >= 0 ? "+" : MINUS}
                            {Math.abs(s.stats.netProfitPercent).toFixed(1)}%
                          </span>
                          <span className="block text-xs text-ink-3">{s.stats.winRate.toFixed(0)}% wins</span>
                        </td>
                        <td className="hidden xl:table-cell">
                          <span className="block text-ink-2">{shortTime(s.timestamp)}</span>
                          <span className="block text-xs text-ink-3">{s.assetClass}</span>
                        </td>
                        <td className="is-sticky">{actions(s)}</td>
                      </tr>
                      {isOpen && (
                        <tr className="hover:[&>td]:bg-sunken">
                          <td className="bg-sunken" />
                          <td colSpan={11} className="!h-auto whitespace-normal bg-sunken pb-4 pt-0">
                            <SignalDetail s={s} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>

          {/* Mobile list */}
          <ul className="divide-y divide-line md:hidden">
            {shown.map((s) => {
              const p = priceFmt(s);
              return (
                <li key={s.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <button type="button" onClick={() => showOnChart(s)} className="text-left">
                      <span className="flex items-center gap-2">
                        <span className="font-medium text-ink">{s.ticker}</span>
                        <Badge tone={s.type === "BUY" ? "up" : "down"}>{s.type === "BUY" ? "Buy" : "Sell"}</Badge>
                      </span>
                      <span className="mt-0.5 block text-xs text-ink-3">
                        {shortTime(s.timestamp)}, {ago(s).toLowerCase()}
                      </span>
                    </button>
                    <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>
                  </div>
                  <dl className="num grid grid-cols-3 gap-2 text-sm">
                    {(
                      [
                        ["Close", p(s.entry), "text-ink"],
                        ["Stop", p(s.stopLoss), "text-down"],
                        ["2R", p(s.target2), "text-ink"],
                      ] as const
                    ).map(([k, v, tone]) => (
                      <div key={k}>
                        <dt className="text-xs text-ink-3">{k}</dt>
                        <dd className={`font-medium ${tone}`}>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-sm text-ink-2">{s.reasoning}</p>
                  {actions(s, true)}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Panel>
  );
};

const SignalDetail: React.FC<{ s: Signal }> = ({ s }) => (
  <div className="grid gap-4 border-l-2 border-line-strong pl-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
    <div>
      <p className="text-xs font-medium text-ink-3">Why it triggered</p>
      <p className="mt-1 max-w-[72ch] text-sm leading-relaxed text-ink-2">{s.reasoning}</p>
      <p className="num mt-2 text-xs text-ink-3">
        {s.assetClass}, signal candle {shortTime(s.timestamp)}. Targets 1R {priceFmt(s)(s.target1)}, 2R {priceFmt(s)(s.target2)}, 3R {priceFmt(s)(s.target3)}.
      </p>
    </div>
    <div>
      <p className="text-xs font-medium text-ink-3">Same rules on the last {s.stats.bars} bars</p>
      <dl className="num mt-1 grid grid-cols-4 gap-3 text-sm">
        {(
          [
            ["Trades", String(s.stats.trades)],
            ["Wins", `${s.stats.winRate.toFixed(0)}%`],
            ["PF", s.stats.profitFactor === null ? "—" : s.stats.profitFactor.toFixed(2)],
            ["Net", `${s.stats.netProfitPercent >= 0 ? "+" : MINUS}${Math.abs(s.stats.netProfitPercent).toFixed(1)}%`],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-ink-3">{k}</dt>
            <dd className="font-medium text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  </div>
);
