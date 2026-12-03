import React, { useEffect, useState } from "react";
import { ArrowRightLeft, Check, CircleSlash, FileText, Minus, Plus, RefreshCw, Search, Star, X } from "lucide-react";
import { CandlestickChart } from "../components/CandlestickChart";
import { Badge, Button, EmptyState, KeyValues, Notice, PageHeader, Panel, Skeleton, Spinner, TableWrap, Tabs, useToast } from "../components/ui";
import { CalibrationChart, Change, DecisionBadge, Metric, ProbabilityMeter, SignedBar, TrendBadge, VolBadge } from "../components/intel/kit";
import { api, errorMessage } from "../lib/api";
import { assetLabel, prob, useApi, type ForecastMetrics, type PredictionReport, type RegistryInstrument } from "../lib/intel";
import { inAnyWatchlist, toggleInWatchlist, useWatchlists } from "../lib/watchlists";
import { price as fmtPrice, shortTime } from "../lib/format";
import type { Timeframe } from "../types";
import type { OrderPrefill } from "../App";

interface ResearchNote {
  decisionEcho: string;
  headline: string;
  summary: string;
  bullCase: string[];
  bearCase: string[];
  watch: string[];
  riskNotes: string;
}

const INDIA_TFS: Timeframe[] = ["1m", "5m", "15m", "1h", "1D"];
const ALL_TFS: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1D"];
export const timeframesForId = (id: string): Timeframe[] => (id.startsWith("BINANCE:") ? ALL_TFS : INDIA_TFS);

export const Analysis: React.FC<{
  instrumentId: string;
  timeframe: Timeframe;
  onTimeframe: (tf: Timeframe) => void;
  onOpenSearch: () => void;
  onOpenOrderPad: (p: OrderPrefill) => void;
}> = ({ instrumentId, timeframe, onTimeframe, onOpenSearch, onOpenOrderPad }) => {
  const tfs = timeframesForId(instrumentId);
  const tf = tfs.includes(timeframe) ? timeframe : "1h";
  const inst = useApi<{ instrument: RegistryInstrument }>(`/api/registry/instrument?id=${encodeURIComponent(instrumentId)}`, { pollMs: 30_000 });
  const pred = useApi<{ report: PredictionReport }>(`/api/predict?symbol=${encodeURIComponent(instrumentId)}&tf=${tf}`);
  const lists = useWatchlists();
  const toast = useToast();
  const i = inst.data?.instrument;
  const r = pred.data?.report;
  const watched = inAnyWatchlist(lists, instrumentId);

  const toggleWatch = async () => {
    try {
      const added = await toggleInWatchlist(instrumentId);
      toast(added ? `Added ${i?.symbol ?? instrumentId} to ${lists?.[0]?.name ?? "your watchlist"}` : `Removed ${i?.symbol ?? instrumentId} from your watchlist`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const orderPad = () => {
    if (!r) return;
    const call = r.decision !== "NO_CALL";
    onOpenOrderPad({
      symbol: r.instrument.brokerSymbol,
      type: r.decision === "SHORT" ? "SELL" : "BUY",
      entry: r.price,
      stopLoss: call ? r.risk.stop ?? undefined : undefined,
      target: call ? r.risk.target ?? undefined : undefined,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={i ? `${assetLabel(i)} · ${i.dataProvider}` : "Analysis"}
        title={i ? `${i.symbol}` : instrumentId.replace(/^\w+:/, "")}
        meta={
          i && (
            <span className="flex items-baseline gap-2">
              <span className="num text-md font-semibold text-ink">{i.metrics.last !== undefined ? fmtPrice(i.metrics.last, i.currency === "INR" ? "INR" : "") : "—"}</span>
              <Change v={i.metrics.changePercent} className="text-sm font-medium" />
            </span>
          )
        }
        description={
          i ? (
            <>
              {i.name}
              {i.sector ? ` · ${i.sector}` : ""}
              {i.isin ? ` · ${i.isin}` : ""}
              {i.otherListings?.length ? ` · also listed as ${i.otherListings.join(", ")}` : ""}
            </>
          ) : inst.error ? (
            inst.error
          ) : (
            "Loading instrument…"
          )
        }
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Search className="size-3.5" />} onClick={onOpenSearch}>
              Change
            </Button>
            <Button variant="secondary" size="sm" onClick={toggleWatch} icon={<Star className={`size-3.5 ${watched ? "fill-accent text-accent" : ""}`} />} aria-pressed={watched}>
              {watched ? "Watching" : "Watch"}
            </Button>
            {r?.instrument.tradable && (
              <Button variant="primary" size="sm" icon={<ArrowRightLeft className="size-3.5" />} onClick={orderPad}>
                Order ticket
              </Button>
            )}
          </>
        }
      />

      <CandlestickChart ticker={instrumentId} timeframe={tf} setTimeframe={onTimeframe} />

      {pred.error && !r && (
        <Notice tone="error" title="The prediction engine could not run for this instrument" action={<Button size="sm" onClick={pred.reload}>Try again</Button>}>
          {pred.error}
        </Notice>
      )}
      {!r && !pred.error && <PredictionSkeleton />}
      {r && <Report r={r} reloading={pred.loading} onReload={pred.reload} />}
    </div>
  );
};

const PredictionSkeleton = () => (
  <Panel title="Evidence" description="Walk-forward validating the model on this instrument's history. This takes a few seconds the first time.">
    <div className="flex items-center gap-3 text-sm text-ink-3">
      <Spinner /> Loading candles, building point-in-time features, fitting five purged folds…
    </div>
    <div className="mt-4 grid gap-3 md:grid-cols-3">
      <Skeleton className="h-24" />
      <Skeleton className="h-24" />
      <Skeleton className="h-24" />
    </div>
  </Panel>
);

function Report({ r, reloading, onReload }: { r: PredictionReport; reloading: boolean; onReload: () => void }) {
  const [tab, setTab] = useState<"evidence" | "validation" | "experts" | "note">("evidence");
  const blocks = r.gates.filter((g) => !g.passed && g.severity === "block");
  const warns = r.gates.filter((g) => !g.passed && g.severity === "warn");
  const cur = r.instrument.currency === "INR" ? "INR" : "";

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* Decision */}
        <div className="bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="tv-eyebrow">
              Next {r.horizonLabel} · {r.timeframe} bars
            </p>
            <Button variant="ghost" size="sm" onClick={onReload} loading={reloading} icon={<RefreshCw className="size-3.5" />} className="-mr-2">
              Re-run
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-2">
            <p className="font-serif text-2xl font-medium text-ink">{r.decision === "NO_CALL" ? "No call" : r.decision === "LONG" ? "Long bias" : "Short bias"}</p>
            <p className="num pb-1 text-sm text-ink-2">
              P(up) <span className="font-semibold text-ink">{prob(r.probabilityUp)}</span>
              {r.confidenceBand && <span className="ml-2 text-ink-3">· {r.confidenceBand}</span>}
              {r.agreement !== null && <span className="ml-2 text-ink-3">· {(r.agreement * 100).toFixed(0)}% of evidence agrees</span>}
            </p>
          </div>
          <ProbabilityMeter p={r.probabilityUp} decision={r.decision} className="mt-4" />

          {r.decision === "NO_CALL" && r.whyNot.length > 0 && (
            <div className="mt-5 rounded-md border border-line bg-sunken px-3.5 py-3">
              <p className="flex items-center gap-2 text-sm font-medium text-ink">
                <CircleSlash className="size-4 text-ink-3" /> Why not
              </p>
              <ul className="mt-1.5 space-y-1 text-sm text-ink-2">
                {r.whyNot.map((w, k) => (
                  <li key={k} className="flex gap-2">
                    <span className="text-ink-3">–</span>
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {warns.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-warn">
              {warns.map((g) => (
                <li key={g.key}>
                  {g.title}: {g.detail}
                </li>
              ))}
            </ul>
          )}

          <dl className="num mt-5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-ink-3 sm:grid-cols-3">
            <div>
              <dt>Model</dt>
              <dd className="truncate text-ink-2">{r.modelVersion}</dd>
            </div>
            <div>
              <dt>Bar</dt>
              <dd className="text-ink-2">{shortTime(r.barTime)}</dd>
            </div>
            <div>
              <dt>Data</dt>
              <dd className="truncate text-ink-2" title={r.provider}>
                {r.provider}
              </dd>
            </div>
          </dl>
        </div>

        {/* Gates and risk */}
        <div className="grid gap-px bg-line">
          <div className="bg-surface p-5">
            <p className="tv-eyebrow">Checks before a call</p>
            <ul className="mt-2 space-y-1.5">
              {r.gates.map((g) => (
                <li key={g.key} className="flex items-start gap-2 text-sm" title={g.detail}>
                  {g.passed ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-up" aria-label="passed" />
                  ) : g.severity === "block" ? (
                    <X className="mt-0.5 size-4 shrink-0 text-down" aria-label="blocked" />
                  ) : (
                    <Minus className="mt-0.5 size-4 shrink-0 text-warn" aria-label="warning" />
                  )}
                  <span className="min-w-0">
                    <span className={g.passed ? "text-ink-2" : "font-medium text-ink"}>{g.title}</span>
                    {!g.passed && <span className="block text-xs text-ink-3">{g.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {blocks.length === 0 && r.decision !== "NO_CALL" && <p className="mt-3 text-xs text-ink-3">All blocking checks passed.</p>}
          </div>
          <div className="bg-surface p-5">
            <p className="tv-eyebrow">{r.decision === "NO_CALL" ? "Reference levels (no call)" : "Risk plan"}</p>
            <KeyValues
              className="mt-2"
              items={[
                ["Last close", fmtPrice(r.price, cur)],
                ["Stop (1.5 ATR)", r.risk.stop !== null ? fmtPrice(r.risk.stop, cur) : "—", "text-down"],
                ["Target (2 ATR)", r.risk.target !== null ? fmtPrice(r.risk.target, cur) : "—", "text-up"],
                ["ATR", r.risk.atr !== null ? `${fmtPrice(r.risk.atr, cur)} (${r.risk.atrPercent?.toFixed(2)}%)` : "—"],
                ["Round-trip cost", `${r.risk.roundTripCostPct.toFixed(2)}%`],
                ["Expected edge", r.risk.expectedEdgePct !== null ? `${r.risk.expectedEdgePct.toFixed(2)}%` : "—", (r.risk.expectedEdgePct ?? 0) > r.risk.roundTripCostPct ? "text-up" : "text-ink-2"],
              ]}
            />
            <p className="mt-3 text-xs text-ink-3">{r.risk.invalidation}</p>
          </div>
        </div>
      </section>

      <Tabs
        label="Report sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "evidence", label: "Evidence & regime" },
          { value: "validation", label: "Validation", badge: r.validation.available ? undefined : <Badge tone="warn">none</Badge> },
          { value: "experts", label: "Rule experts" },
          { value: "note", label: "AI research note" },
        ]}
      />

      {tab === "evidence" && <EvidenceTab r={r} />}
      {tab === "validation" && <ValidationTab r={r} />}
      {tab === "experts" && <ExpertsTab r={r} />}
      {tab === "note" && <NoteTab r={r} />}
    </div>
  );
}

function EvidenceTab({ r }: { r: PredictionReport }) {
  const all = [...r.supporting, ...r.contradicting];
  const max = Math.max(0.01, ...all.map((e) => Math.abs(e.contribution)));
  const dirWord = r.direction === "DOWN" ? "down" : "up";
  const List = ({ title, items, empty }: { title: string; items: PredictionReport["supporting"]; empty: string }) => (
    <Panel title={title} flush>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-3">{empty}</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((e) => (
            <li key={e.group} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-ink">{e.group}</span>
                <span className={`num text-xs ${e.contribution >= 0 ? "text-up" : "text-down"}`}>
                  {e.contribution >= 0 ? "+" : "−"}
                  {Math.abs(e.contribution).toFixed(3)} log-odds
                </span>
              </div>
              <SignedBar v={e.contribution} max={max} className="mt-2" />
              <p className="mt-2 text-xs text-ink-3">{e.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
  return (
    <div className="space-y-6">
      <p className="max-w-[80ch] text-sm text-ink-3">
        Contributions are exact for this model: the logistic regression's log-odds are the intercept plus the sum of these terms (coefficient × standardized feature), grouped by family. Positive pushes toward an up move.
      </p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <List title={r.direction ? `Supporting the ${dirWord} view` : "Pushing toward up"} items={r.supporting} empty="Nothing in the features supports this view." />
        <List title={r.direction ? `Against the ${dirWord} view` : "Pushing toward down"} items={r.contradicting} empty="No feature family argues against this view." />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1fr]">
        <Panel title="Regime" description="Trend from EMA alignment and ADX; volatility as a percentile of the past year; turbulence from a 2-state hidden Markov model.">
          <div className="flex flex-wrap gap-2">
            <TrendBadge trend={r.regime.trend} />
            <VolBadge vol={r.regime.volatility} />
          </div>
          <KeyValues
            className="mt-3"
            items={[
              ["ADX (14)", r.regime.adx.toFixed(1)],
              ["Efficiency ratio", r.regime.efficiency.toFixed(2)],
              ["Volatility percentile", `${r.regime.volPercentile.toFixed(0)}th`],
              ["Turbulent-state probability", r.regime.turbulentProbability === null ? "—" : `${(r.regime.turbulentProbability * 100).toFixed(0)}%`],
            ]}
          />
          {r.regime.notes.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-ink-3">
              {r.regime.notes.map((n, k) => (
                <li key={k}>{n}</li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Context" description="What the engine does not model, and data caveats for this instrument.">
          <ul className="space-y-1.5 text-sm text-ink-2">
            {r.context.map((c, k) => (
              <li key={k} className="flex gap-2">
                <span className="text-ink-3">–</span>
                {c}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

const pctOr = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(d)}%`);

function MetricsRow({ m }: { m: ForecastMetrics }) {
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
      <Metric label="Brier skill" value={`${(m.brierSkill * 100).toFixed(2)}%`} tone={m.brierSkill > 0 ? "text-up" : "text-down"} hint="vs. always forecasting the training base rate; > 0 is better" />
      <Metric label="AUC" value={m.auc === null ? "—" : m.auc.toFixed(3)} tone={(m.auc ?? 0.5) > 0.52 ? "text-up" : "text-ink"} hint="0.5 = coin flip" />
      <Metric label="Log loss" value={m.logLoss.toFixed(4)} hint="ln 2 ≈ 0.6931 is a 50/50 forecast" />
      <Metric label="Accuracy" value={pctOr(m.accuracy)} hint={`base rate up ${pctOr(m.baseRate)}`} />
      <Metric label="Coverage" value={pctOr(m.coverage)} hint={`${m.calls} of ${m.n} bars cleared the call threshold`} />
      <Metric label="Call accuracy" value={pctOr(m.callAccuracy)} hint="direction right on those calls" />
      <Metric label="Precision / recall (up)" value={`${pctOr(m.precision, 0)} / ${pctOr(m.recall, 0)}`} hint={`F1 ${m.f1 === null ? "—" : m.f1.toFixed(2)}`} />
      <Metric label="Brier" value={m.brier.toFixed(4)} hint={`reference ${m.brierReference.toFixed(4)}`} />
    </div>
  );
}

function ValidationTab({ r }: { r: PredictionReport }) {
  const v = r.validation;
  if (!v.available || !v.metrics) {
    return (
      <Panel>
        <EmptyState title="No out-of-sample validation for this instrument and timeframe">{v.reason ?? "Not enough history to validate the model honestly, so the engine will not make a call."}</EmptyState>
      </Panel>
    );
  }
  const regimeRows = (rec: Record<string, ForecastMetrics> | undefined) =>
    Object.entries(rec ?? {}).map(([k, m]) => (
      <tr key={k}>
        <td>{k}</td>
        <td className="num text-right">{m.n}</td>
        <td className="num text-right">{pctOr(m.baseRate)}</td>
        <td className={`num text-right ${m.brierSkill > 0 ? "text-up" : "text-down"}`}>{(m.brierSkill * 100).toFixed(2)}%</td>
        <td className="num text-right">{m.auc === null ? "—" : m.auc.toFixed(3)}</td>
        <td className="num text-right">{pctOr(m.callAccuracy)}</td>
      </tr>
    ));
  const first = v.folds?.[0];
  const last = v.folds?.[v.folds.length - 1];
  return (
    <div className="space-y-6">
      <Panel
        title="Out-of-sample forecast quality"
        description={
          <>
            {v.metrics.n} predictions from {v.folds?.length ?? 0} expanding walk-forward folds
            {first && last ? ` (${shortTime(first.testStart)} → ${shortTime(last.testEnd)})` : ""}, each trained only on data that ended {r.horizonBars} bars plus an equal embargo before its test window.
            Calibration: {v.calibration === "platt" ? "Platt scaling fitted on earlier folds" : "none (Platt did not improve earlier folds)"}.
          </>
        }
      >
        <MetricsRow m={v.metrics} />
      </Panel>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Panel title="Calibration">
          <CalibrationChart bins={v.metrics.calibration} />
        </Panel>
        <div className="space-y-6">
          <Panel title="By regime" description="Same out-of-sample predictions, split by the regime at prediction time." flush>
            <TableWrap>
              <table className="tv-table w-full">
                <thead>
                  <tr>
                    <th className="text-left">Regime</th>
                    <th className="text-right">n</th>
                    <th className="text-right">Up rate</th>
                    <th className="text-right">Brier skill</th>
                    <th className="text-right">AUC</th>
                    <th className="text-right">Call acc.</th>
                  </tr>
                </thead>
                <tbody>
                  {regimeRows(v.byTrend)}
                  {regimeRows(v.byVol)}
                </tbody>
              </table>
            </TableWrap>
          </Panel>
          {v.similar && (
            <Panel title="Similar past setups">
              <p className="text-sm text-ink-2">
                {v.similar.count} out-of-sample bars in the same bucket ({v.similar.bucket}). Up {v.similar.hitRate === null ? "—" : pctOr(v.similar.hitRate)} of the time; mean forward return{" "}
                {v.similar.meanReturnPct === null ? "—" : `${v.similar.meanReturnPct.toFixed(3)}%`}.
              </p>
            </Panel>
          )}
        </div>
      </div>
      {v.featureImportance && v.featureImportance.length > 0 && (
        <Panel title="Largest model coefficients" description={`Final model trained on ${v.trainRows ?? "?"} rows. Coefficients are per standard deviation of each feature.`} flush>
          <TableWrap>
            <table className="tv-table w-full">
              <thead>
                <tr>
                  <th className="text-left">Feature</th>
                  <th className="text-left">Family</th>
                  <th className="text-right">Coefficient</th>
                </tr>
              </thead>
              <tbody>
                {v.featureImportance.map((f) => (
                  <tr key={f.key}>
                    <td>{f.label}</td>
                    <td className="text-ink-3">{f.group}</td>
                    <td className={`num text-right ${f.coef >= 0 ? "text-up" : "text-down"}`}>{f.coef.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      )}
    </div>
  );
}

function ExpertsTab({ r }: { r: PredictionReport }) {
  return (
    <Panel
      title="Independent rule experts"
      description="Classic rules evaluated on the same out-of-sample bars as the model. A hit rate means little unless its z-score is large (|z| ≥ 2 is roughly 95% confidence it differs from 50%)."
      flush
    >
      <TableWrap>
        <table className="tv-table w-full">
          <thead>
            <tr>
              <th className="text-left">Rule</th>
              <th className="text-left">Now</th>
              <th className="text-right">Active bars</th>
              <th className="text-right">Hit rate</th>
              <th className="text-right">z</th>
              <th className="text-right">Mean fwd return</th>
            </tr>
          </thead>
          <tbody>
            {r.experts.map((e) => (
              <tr key={e.key}>
                <td>
                  <span className="font-medium text-ink">{e.name}</span>
                  <span className="block max-w-[46ch] truncate text-xs text-ink-3" title={e.description}>
                    {e.description}
                  </span>
                </td>
                <td>
                  <span className={e.current > 0 ? "text-up" : e.current < 0 ? "text-down" : "text-ink-3"}>{e.current > 0 ? "Up" : e.current < 0 ? "Down" : "Neutral"}</span>
                  <span className="block max-w-[34ch] truncate text-xs text-ink-3" title={e.currentNote}>
                    {e.currentNote}
                  </span>
                </td>
                <td className="num text-right">{e.active}</td>
                <td className="num text-right">{pctOr(e.hitRate)}</td>
                <td className={`num text-right ${Math.abs(e.z) >= 2 ? "font-semibold text-ink" : "text-ink-3"}`}>{e.z.toFixed(2)}</td>
                <td className="num text-right">{e.meanReturnPct === null ? "—" : `${e.meanReturnPct.toFixed(3)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function NoteTab({ r }: { r: PredictionReport }) {
  const [state, setState] = useState<{ loading: boolean; error: string | null; note: ResearchNote | null; warnings: string[]; model?: string }>({ loading: false, error: null, note: null, warnings: [] });
  useEffect(() => setState({ loading: false, error: null, note: null, warnings: [] }), [r.instrument.id, r.timeframe]);
  const run = async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const d = await api<{ note: ResearchNote; warnings: string[]; model: string }>("/api/ai-research", { body: { ticker: r.instrument.id, timeframe: r.timeframe } });
      setState({ loading: false, error: null, note: d.note, warnings: d.warnings, model: d.model });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: errorMessage(err) }));
    }
  };
  const n = state.note;
  return (
    <Panel
      title="AI research note"
      description="The language model only narrates the engine's report above. It cannot change the decision, and any number it writes that is not in the report is flagged."
      actions={
        <Button variant={n ? "secondary" : "primary"} size="sm" icon={<FileText className="size-3.5" />} onClick={run} loading={state.loading}>
          {n ? "Rewrite" : "Write note"}
        </Button>
      }
    >
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {!n && !state.error && !state.loading && <p className="text-sm text-ink-3">Generate a plain-language summary of the evidence, the bull and bear case, and what would change the view.</p>}
      {state.loading && !n && (
        <div className="space-y-2">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      )}
      {n && (
        <article className="space-y-4">
          {state.warnings.map((w, k) => (
            <Notice key={k} tone="warning">
              {w}
            </Notice>
          ))}
          <div>
            <h3 className="font-serif text-lg font-medium text-ink">{n.headline}</h3>
            <p className="mt-1 text-sm text-ink-2">{n.summary}</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              ["Bull case", n.bullCase, "text-up"],
              ["Bear case", n.bearCase, "text-down"],
              ["What would change the view", n.watch, "text-ink"],
            ].map(([title, items, tone]) => (
              <div key={title as string}>
                <p className={`tv-eyebrow ${tone}`}>{title as string}</p>
                <ul className="mt-1.5 space-y-1 text-sm text-ink-2">
                  {(items as string[]).map((x, k) => (
                    <li key={k} className="flex gap-2">
                      <Plus className="mt-1 size-3 shrink-0 text-ink-3" />
                      {x}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="text-sm text-ink-2">
            <span className="font-medium text-ink">Risk: </span>
            {n.riskNotes}
          </p>
          <p className="text-xs text-ink-3">Written by {state.model ?? "the configured model"} from report {r.modelVersion} at bar {shortTime(r.barTime)}. Analysis, not advice.</p>
        </article>
      )}
    </Panel>
  );
}

