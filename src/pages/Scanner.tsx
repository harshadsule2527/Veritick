import React, { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Badge, Button, Checkbox, EmptyState, Notice, PageHeader, Panel, Segmented, Select, Skeleton, Spinner, TableWrap, Tabs } from "../components/ui";
import { Change } from "../components/intel/kit";
import { prob, useApi, type ScanRow } from "../lib/intel";
import { navigate, openAnalysis } from "../lib/nav";
import { price, shortTime } from "../lib/format";
import type { Timeframe } from "../types";
import { Rankings } from "./Rankings";

interface ScanBody {
  universe: string;
  universeLabel: string;
  timeframe: Timeframe;
  rows: ScanRow[];
  unavailable: { id: string; reason: string }[];
  generatedAt: string;
}

type Filter = "all" | "breakout" | "squeeze" | "uptrend" | "downtrend" | "signal" | "oversold" | "overbought" | "call";

const FILTERS: { value: Filter; label: string; test: (r: ScanRow) => boolean }[] = [
  { value: "all", label: "All", test: () => true },
  { value: "breakout", label: "Breakouts", test: (r) => r.breakout !== null },
  { value: "squeeze", label: "Volatility squeeze", test: (r) => r.squeeze },
  { value: "uptrend", label: "Uptrends", test: (r) => /uptrend/i.test(r.regime) },
  { value: "downtrend", label: "Downtrends", test: (r) => /downtrend/i.test(r.regime) },
  { value: "signal", label: "Fresh trend signal (≤ 3 bars)", test: (r) => r.trendSignal !== null && r.trendSignal.barsAgo <= 3 },
  { value: "oversold", label: "RSI ≤ 30", test: (r) => (r.rsi ?? 50) <= 30 },
  { value: "overbought", label: "RSI ≥ 70", test: (r) => (r.rsi ?? 50) >= 70 },
  { value: "call", label: "Model makes a call", test: (r) => Boolean(r.model && r.model.decision !== "NO_CALL") },
];

type SortKey = "change1" | "change20" | "rsi" | "adx" | "atrPct" | "volumeRatio" | "prob";

export const Scanner: React.FC<{ params: URLSearchParams; strategySignals: React.ReactNode }> = ({ params, strategySignals }) => {
  const v = params.get("v");
  const view = v === "signals" ? "signals" : v === "rank" ? "rank" : "scan";
  const [universe, setUniverse] = useState(params.get("u") ?? "crypto-top30");
  const [tf, setTf] = useState<Timeframe>("1D");
  const [withModel, setWithModel] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "change1", dir: -1 });
  const universes = useApi<{ universes: { id: string; label: string }[] }>("/api/scan/universes");
  const isIndia = !universe.startsWith("crypto");
  const tfOptions: Timeframe[] = isIndia ? ["15m", "1h", "1D"] : ["15m", "1h", "4h", "1D"];
  const effTf = tfOptions.includes(tf) ? tf : "1D";
  const scan = useApi<ScanBody>(view === "scan" ? `/api/scan?universe=${universe}&tf=${effTf}&model=${withModel ? 1 : 0}` : null);

  const rows = useMemo(() => {
    const f = FILTERS.find((x) => x.value === filter)!;
    const val = (r: ScanRow): number => (sort.key === "prob" ? r.model?.probabilityUp ?? -1 : (r[sort.key] as number | null) ?? -Infinity);
    return (scan.data?.rows ?? []).filter(f.test).sort((a, b) => sort.dir * (val(a) - val(b)));
  }, [scan.data, filter, sort]);

  const th = (key: SortKey, label: string, cls = "") => (
    <th className={`text-right ${cls}`} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="uppercase hover:text-ink" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
        {label}
        {sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Screening"
        title="Scanner"
        description="Screen a universe for breakouts, squeezes, trend and momentum, rank its instruments against each other with a pooled, walk-forward-validated model, or run the single-instrument model on each."
      />
      <Tabs
        label="Scanner view"
        value={view}
        onChange={(next) => navigate("scanner", { v: next === "scan" ? undefined : next }, { replace: true })}
        tabs={[
          { value: "scan", label: "Market scanner" },
          { value: "rank", label: "Relative ranking" },
          { value: "signals", label: "Strategy signals" },
        ]}
      />

      {view === "signals" && strategySignals}

      {view === "rank" && <Rankings initialUniverse={params.get("u") ?? undefined} />}

      {view === "scan" && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-64">
              <Select value={universe} onChange={(e) => setUniverse(e.target.value)} aria-label="Universe">
                {(universes.data?.universes ?? [{ id: "crypto-top30", label: "Crypto: top 30 by 24h volume" }]).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </Select>
            </div>
            <Segmented label="Timeframe" value={effTf} onChange={setTf} options={tfOptions.map((t) => ({ value: t, label: t }))} />
            <Checkbox checked={withModel} onChange={setWithModel}>
              Run the model on each (slower)
            </Checkbox>
            <Button variant="ghost" size="sm" className="ml-auto" onClick={scan.reload} loading={scan.loading} icon={<RefreshCw className="size-3.5" />}>
              {scan.data ? `Scanned ${shortTime(scan.data.generatedAt)}` : "Scan"}
            </Button>
          </div>

          <div className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1">
            {FILTERS.filter((f) => f.value !== "call" || withModel).map((f) => {
              const count = (scan.data?.rows ?? []).filter(f.test).length;
              return (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={`h-7 shrink-0 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    filter === f.value ? "border-ink bg-ink text-ink-inverse" : "border-line-strong text-ink-2 hover:bg-hover"
                  }`}
                >
                  {f.label}
                  {scan.data && <span className="num ml-1.5 opacity-70">{count}</span>}
                </button>
              );
            })}
          </div>

          {scan.error && <Notice tone="error" title="Scan failed">{scan.error}</Notice>}

          <Panel flush>
            {!scan.data && !scan.error && (
              <div className="space-y-2 p-4">
                <p className="flex items-center gap-2 text-sm text-ink-3">
                  <Spinner /> Scanning {universes.data?.universes.find((u) => u.id === universe)?.label ?? universe}
                  {withModel ? " and validating the model on each instrument (up to a minute)" : ""}…
                </p>
                {Array.from({ length: 6 }, (_, k) => (
                  <Skeleton key={k} className="h-6" />
                ))}
              </div>
            )}
            {scan.data && (
              <TableWrap>
                <table className="tv-table w-full">
                  <thead>
                    <tr>
                      <th>Instrument</th>
                      <th className="text-right">Last</th>
                      {th("change1", "1 bar")}
                      {th("change20", "20 bars")}
                      <th className="hidden md:table-cell">Regime</th>
                      {th("rsi", "RSI", "hidden md:table-cell")}
                      {th("adx", "ADX", "hidden lg:table-cell")}
                      {th("atrPct", "ATR %", "hidden lg:table-cell")}
                      {th("volumeRatio", "Vol ×", "hidden xl:table-cell")}
                      <th>Setups</th>
                      {withModel && th("prob", "P(up)")}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="cursor-pointer" onClick={() => openAnalysis(r.id, effTf)}>
                        <td className="max-w-[220px]">
                          <span className="block truncate font-medium text-ink">{r.symbol}</span>
                          <span className="block truncate text-xs text-ink-3">{r.name}</span>
                        </td>
                        <td className="num text-right text-ink">{price(r.last, r.currency === "INR" ? "INR" : "")}</td>
                        <td className="text-right">
                          <Change v={r.change1} />
                        </td>
                        <td className="text-right">
                          <Change v={r.change20} />
                        </td>
                        <td className="hidden text-xs md:table-cell">
                          <span className={/uptrend/i.test(r.regime) ? "text-up" : /downtrend/i.test(r.regime) ? "text-down" : "text-ink-2"}>{r.regime}</span>
                          <span className="block text-ink-3">{r.volRegime} vol</span>
                        </td>
                        <td className={`num hidden text-right md:table-cell ${(r.rsi ?? 50) >= 70 ? "text-down" : (r.rsi ?? 50) <= 30 ? "text-up" : ""}`}>{r.rsi?.toFixed(0) ?? "—"}</td>
                        <td className="num hidden text-right lg:table-cell">{r.adx?.toFixed(0) ?? "—"}</td>
                        <td className="num hidden text-right lg:table-cell">{r.atrPct?.toFixed(2) ?? "—"}</td>
                        <td className="num hidden text-right xl:table-cell">{r.volumeRatio?.toFixed(2) ?? "—"}</td>
                        <td>
                          <span className="flex flex-wrap gap-1">
                            {r.breakout && <Badge tone={r.breakout === "UP" ? "up" : "down"}>{r.breakout === "UP" ? "20-bar high" : "20-bar low"}</Badge>}
                            {r.squeeze && <Badge tone="accent">Squeeze</Badge>}
                            {r.trendSignal && r.trendSignal.barsAgo <= 3 && (
                              <Badge tone={r.trendSignal.type === "BUY" ? "up" : "down"}>
                                {r.trendSignal.type === "BUY" ? "Buy" : "Sell"} signal {r.trendSignal.barsAgo === 0 ? "now" : `${r.trendSignal.barsAgo}b ago`}
                              </Badge>
                            )}
                          </span>
                        </td>
                        {withModel && (
                          <td className="num text-right" title={r.model?.whyNot.join(" · ")}>
                            {r.model ? (
                              <>
                                <span className={r.model.decision === "LONG" ? "text-up" : r.model.decision === "SHORT" ? "text-down" : "text-ink-2"}>{prob(r.model.probabilityUp, 0)}</span>
                                <span className="block text-2xs text-ink-3">{r.model.decision === "NO_CALL" ? "no call" : r.model.decision.toLowerCase()}</span>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
            {scan.data && rows.length === 0 && <EmptyState compact title="Nothing in this universe matches the filter">Pick another filter or timeframe.</EmptyState>}
          </Panel>
          {scan.data && scan.data.unavailable.length > 0 && (
            <p className="text-xs text-ink-3">
              Skipped {scan.data.unavailable.length}: {scan.data.unavailable.slice(0, 6).map((u) => `${u.id.replace(/^\w+:/, "")} (${u.reason})`).join(", ")}
              {scan.data.unavailable.length > 6 ? "…" : ""}
            </p>
          )}
          <p className="text-xs text-ink-3">
            Squeeze: Bollinger band width in the lowest decile of the last 120 bars. Breakout: close beyond the prior 20-bar range. Trend signal: the live strategy's EMA crossover rules.
            {withModel ? " P(up): validated model probability; hover for the reasons it did not make a call." : ""}
          </p>
        </>
      )}
    </div>
  );
};
