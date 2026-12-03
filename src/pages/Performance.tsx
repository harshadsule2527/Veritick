import React, { useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import { Badge, Button, EmptyState, Notice, PageHeader, Panel, Segmented, Skeleton, TableWrap, Tabs, useToast } from "../components/ui";
import { CalibrationChart, Change, DecisionBadge, Metric } from "../components/intel/kit";
import { api, errorMessage } from "../lib/api";
import { idLabel, prob, useApi } from "../lib/intel";
import { navigate, openAnalysis, useRoute } from "../lib/nav";
import { TrackRecordView } from "./TrackRecord";
import { price, shortTime } from "../lib/format";
import type { LedgerSummary } from "../server/quant/ledger";

interface LedgerRow {
  id: number;
  createdAt: string;
  source: "user" | "shadow";
  instrumentId: string;
  assetClass: string;
  timeframe: string;
  horizonBars: number;
  barTime: number;
  dueTime: number;
  modelVersion: string;
  provider: string;
  price: number;
  probability: number | null;
  decision: string;
  blockedBy: string[];
  outcome: null | { exitTime: number; exitPrice: number; forwardReturnPct: number; up: boolean; correct: boolean | null };
}

interface PerformanceBody {
  modelVersion: string;
  overall: LedgerSummary;
  byAssetClass: Record<string, LedgerSummary>;
  byTimeframe: Record<string, LedgerSummary>;
  byModel: Record<string, LedgerSummary>;
  bySource: Record<string, LedgerSummary>;
  recent: LedgerRow[];
  shadow: { running: boolean; lastRun: null | { at: string; recorded: number; failed: number; resolved?: number }; universe: string[]; timeframes: string[] };
}

const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(d)}%`);

function Breakdown({ title, rec }: { title: string; rec: Record<string, LedgerSummary> }) {
  const rows = Object.entries(rec);
  if (!rows.length) return null;
  return (
    <Panel title={title} flush>
      <TableWrap>
        <table className="tv-table w-full">
          <thead>
            <tr>
              <th>Group</th>
              <th className="text-right">Predictions</th>
              <th className="text-right">Resolved</th>
              <th className="text-right">Calls</th>
              <th className="text-right">Call hit rate</th>
              <th className="hidden text-right md:table-cell">z</th>
              <th className="hidden text-right md:table-cell">Avg call return</th>
              <th className="hidden text-right lg:table-cell">Brier</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, s]) => (
              <tr key={k}>
                <td className="font-medium text-ink">{k}</td>
                <td className="num text-right">{s.total}</td>
                <td className="num text-right">{s.resolved}</td>
                <td className="num text-right">
                  {s.resolvedCalls}/{s.calls}
                </td>
                <td className="num text-right">{pct(s.callHitRate)}</td>
                <td className={`num hidden text-right md:table-cell ${Math.abs(s.callHitZ ?? 0) >= 2 ? "font-semibold text-ink" : "text-ink-3"}`}>{s.callHitZ === null ? "—" : s.callHitZ.toFixed(2)}</td>
                <td className="hidden text-right md:table-cell">
                  <Change v={s.avgCallReturnPct} d={3} />
                </td>
                <td className="num hidden text-right lg:table-cell">{s.brier === null ? "—" : s.brier.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export const Performance: React.FC = () => {
  const route = useRoute();
  const view = route.params.get("v") === "ledger" ? "ledger" : "record";
  const [source, setSource] = useState<"all" | "shadow" | "user">("all");
  const { data, error, loading, reload } = useApi<PerformanceBody>(view === "ledger" ? `/api/performance?limit=200${source !== "all" ? `&source=${source}` : ""}` : null, { pollMs: 60_000 });
  const [recordKey, setRecordKey] = useState(0);
  const [busy, setBusy] = useState<"" | "shadow" | "resolve">("");
  const toast = useToast();
  const o = data?.overall;

  const act = async (kind: "shadow" | "resolve") => {
    setBusy(kind);
    try {
      if (kind === "shadow") {
        const d = await api<{ run: { recorded: number; failed: number } | null }>("/api/performance/shadow-run", { body: {} });
        toast(d.run ? `Shadow cycle recorded ${d.run.recorded} new predictions${d.run.failed ? `, ${d.run.failed} failed` : ""}` : "A shadow cycle is already running");
      } else {
        const d = await api<{ resolved: number }>("/api/performance/resolve", { body: {} });
        toast(`Scored ${d.resolved} predictions and rankings whose horizon has passed`);
      }
      reload();
      setRecordKey((k) => k + 1);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Audit & transparency"
        title="Performance"
        description="Every prediction and ranking the engine makes, live, is written to an append-only, hash-chained ledger before its outcome is known, then scored when its horizon passes. Failures stay in the record. Nothing here is backtested."
        actions={
          <>
            {view === "ledger" && (
            <Segmented
              size="sm"
              label="Source"
              value={source}
              onChange={setSource}
              options={[
                { value: "all", label: "All" },
                { value: "shadow", label: "Shadow" },
                { value: "user", label: "Viewed" },
              ]}
            />
            )}
            <Button size="sm" variant="secondary" onClick={() => act("resolve")} loading={busy === "resolve"} icon={<RefreshCw className="size-3.5" />}>
              Score due
            </Button>
            <Button size="sm" variant="primary" onClick={() => act("shadow")} loading={busy === "shadow"} disabled={data?.shadow.running} icon={<Play className="size-3.5" />}>
              Run shadow cycle
            </Button>
          </>
        }
      />

      <Tabs
        label="Performance view"
        value={view}
        onChange={(next) => navigate("performance", { v: next === "ledger" ? "ledger" : undefined }, { replace: true })}
        tabs={[
          { value: "record", label: "Track record" },
          { value: "ledger", label: "Ledger" },
        ]}
      />

      {view === "record" && <TrackRecordView key={recordKey} />}

      {view === "ledger" && error && <Notice tone="error" title="Could not read the ledger">{error}</Notice>}
      {view === "ledger" && !data && !error && <Skeleton className="h-32" />}

      {view === "ledger" && data && o && (
        <>
          <Panel>
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
              <Metric label="Predictions logged" value={o.total.toLocaleString("en-IN")} hint={`${o.resolved} resolved · ${o.pending} pending`} />
              <Metric label="Directional calls" value={o.calls} hint={`${o.resolvedCalls} resolved; the rest were no-calls`} />
              <Metric
                label="Call hit rate"
                value={pct(o.callHitRate)}
                tone={o.callHitRate === null ? "text-ink" : o.callHitRate > 0.5 ? "text-up" : "text-down"}
                hint={o.callHitZ === null ? "needs resolved calls" : `z = ${o.callHitZ.toFixed(2)} vs. a coin flip${Math.abs(o.callHitZ) < 2 ? " (not significant)" : ""}`}
              />
              <Metric label="Avg call return" value={<Change v={o.avgCallReturnPct} d={3} />} hint="before costs, in the call's direction" />
              <Metric label="Brier score" value={o.brier === null ? "—" : o.brier.toFixed(4)} hint={o.brierReference === null ? undefined : `hindsight base-rate reference ${o.brierReference.toFixed(4)}`} />
              <Metric label="Current model" value={<span className="text-sm">{data.modelVersion}</span>} />
              <Metric
                label="Shadow testing"
                value={data.shadow.running ? "Running…" : data.shadow.lastRun ? shortTime(data.shadow.lastRun.at) : "Not run yet"}
                hint={`${data.shadow.universe.length} instruments × ${data.shadow.timeframes.join(", ")}, every 15 min`}
              />
              <Metric label="Last cycle" value={data.shadow.lastRun ? `${data.shadow.lastRun.recorded} new` : "—"} hint={data.shadow.lastRun?.failed ? `${data.shadow.lastRun.failed} failed` : "one per closed bar per instrument"} />
            </div>
            {o.resolvedCalls < 30 && (
              <p className="mt-4 border-t border-line pt-3 text-xs text-ink-3">
                Fewer than 30 resolved calls: hit rates this early are mostly noise. The engine abstains often by design, so the ledger grows slowly; the shadow scheduler adds predictions every closed bar.
              </p>
            )}
          </Panel>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
            <Panel title="Live calibration" description="All resolved predictions, calls and no-calls.">
              <CalibrationChart bins={o.calibration} />
            </Panel>
            <div className="space-y-6">
              <Breakdown title="By timeframe" rec={data.byTimeframe} />
              <Breakdown title="By asset class" rec={data.byAssetClass} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Breakdown title="By source" rec={data.bySource} />
            <Breakdown title="By model version" rec={data.byModel} />
          </div>

          <Panel title="Ledger" description="Most recent first. Rows are never edited or deleted (enforced by database triggers)." flush>
            {data.recent.length === 0 ? (
              <EmptyState title="The ledger is empty">Open any instrument's analysis or run a shadow cycle; every prediction is recorded once per closed bar.</EmptyState>
            ) : (
              <TableWrap maxHeight="560px">
                <table className="tv-table w-full">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>Made at bar</th>
                      <th>Instrument</th>
                      <th>Decision</th>
                      <th className="text-right">P(up)</th>
                      <th className="hidden text-right md:table-cell">Price</th>
                      <th className="text-right">Outcome</th>
                      <th className="hidden lg:table-cell">Blocked by</th>
                      <th className="hidden xl:table-cell">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((r) => (
                      <tr key={r.id} className="cursor-pointer" onClick={() => openAnalysis(r.instrumentId, r.timeframe)}>
                        <td className="num text-xs">
                          {shortTime(r.barTime)}
                          <span className="block text-ink-3">
                            {r.timeframe} · {r.horizonBars} bars
                          </span>
                        </td>
                        <td className="font-medium text-ink">{idLabel(r.instrumentId)}</td>
                        <td>
                          <DecisionBadge decision={r.decision} />
                        </td>
                        <td className="num text-right">{prob(r.probability)}</td>
                        <td className="num hidden text-right md:table-cell">{price(r.price, r.assetClass === "crypto" ? "" : "INR")}</td>
                        <td className="text-right">
                          {r.outcome ? (
                            <span className="inline-flex items-center gap-2">
                              <Change v={r.outcome.forwardReturnPct} />
                              {r.outcome.correct === true && <Badge tone="up">Right</Badge>}
                              {r.outcome.correct === false && <Badge tone="down">Wrong</Badge>}
                            </span>
                          ) : (
                            <span className="text-xs text-ink-3">due {shortTime(r.dueTime)}</span>
                          )}
                        </td>
                        <td className="hidden max-w-[260px] truncate text-xs text-ink-3 lg:table-cell" title={r.blockedBy.join(", ")}>
                          {r.blockedBy.join(", ") || "—"}
                        </td>
                        <td className="hidden text-xs xl:table-cell">{r.source === "shadow" ? "Shadow" : "Viewed"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Panel>
        </>
      )}
      {loading && data && <p className="sr-only">Refreshing</p>}
    </div>
  );
};
