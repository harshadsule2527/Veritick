import React, { useState } from "react";
import { Check, Copy, Download, ExternalLink, RefreshCw, X } from "lucide-react";
import { Badge, Button, Notice, Panel, Skeleton, TableWrap, useToast } from "../components/ui";
import { CalibrationChart, Change, EquityChart, Metric } from "../components/intel/kit";
import { errorMessage } from "../lib/api";
import { idLabel, prob, useApi } from "../lib/intel";
import { shortTime } from "../lib/format";
import type { CallStats, RankStats, TrackRecord as TR, Verdict } from "../server/quant/trackRecord";

type Body = TR & { publicEnabled: boolean };

const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(d)}%`);
const num = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? "—" : v.toFixed(d));
const dateY = (v: string | number | null) => (v === null ? "—" : new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }));

const VERDICT_TONE: Record<Verdict["level"], string> = {
  evidence: "border-l-up",
  worse: "border-l-down",
  none: "border-l-warn",
  early: "border-l-warn",
};

function VerdictCard({ label, v }: { label: string; v: Verdict }) {
  return (
    <div className={`rounded-lg border border-line border-l-[3px] bg-raised p-4 ${VERDICT_TONE[v.level]}`}>
      <p className="tv-eyebrow">{label}</p>
      <p className="mt-1 font-serif text-lg font-semibold text-ink">{v.title}</p>
      <p className="mt-1 text-sm text-ink-3">{v.detail}</p>
    </div>
  );
}

function CallTable({ title, rec }: { title: string; rec: Record<string, CallStats> }) {
  const rows = Object.entries(rec);
  if (!rows.length) return null;
  return (
    <Panel title={title} flush>
      <TableWrap>
        <table className="tv-table w-full">
          <thead>
            <tr>
              <th>Group</th>
              <th className="text-right">Scored</th>
              <th className="text-right">Independent</th>
              <th className="text-right">Hit rate</th>
              <th className="hidden text-right md:table-cell">95% interval</th>
              <th className="hidden text-right md:table-cell">p</th>
              <th className="text-right">Net / call</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, s]) => (
              <tr key={k}>
                <td className="font-medium text-ink">{k}</td>
                <td className="num text-right">{s.calls}</td>
                <td className="num text-right">{s.independent}</td>
                <td className="num text-right">{pct(s.hitRate)}</td>
                <td className="num hidden text-right md:table-cell">{s.ci95 ? `${pct(s.ci95[0], 0)}–${pct(s.ci95[1], 0)}` : "—"}</td>
                <td className="num hidden text-right md:table-cell">{num(s.pValue)}</td>
                <td className="text-right">
                  <Change v={s.meanNetPct} d={3} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function RankTable({ rec }: { rec: Record<string, RankStats> }) {
  const rows = Object.entries(rec);
  return (
    <Panel title="Relative rankings" description="Daily rankings are recorded when made and scored after their horizon." flush>
      {rows.length ? (
        <TableWrap>
          <table className="tv-table w-full">
            <thead>
              <tr>
                <th>Universe</th>
                <th className="text-right">Scored</th>
                <th className="text-right">Mean IC</th>
                <th className="hidden text-right sm:table-cell">t</th>
                <th className="hidden text-right md:table-cell">IC &gt; 0</th>
                <th className="text-right">Top vs universe, net</th>
                <th className="hidden lg:table-cell">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, s]) => (
                <tr key={k}>
                  <td className="font-medium text-ink">{k}</td>
                  <td className="num text-right">{s.snapshots}</td>
                  <td className={`num text-right ${(s.meanIc ?? 0) > 0 ? "text-up" : (s.meanIc ?? 0) < 0 ? "text-down" : ""}`}>{num(s.meanIc)}</td>
                  <td className="num hidden text-right sm:table-cell">{num(s.icT, 2)}</td>
                  <td className="num hidden text-right md:table-cell">{pct(s.icPositive, 0)}</td>
                  <td className="text-right">
                    <Change v={s.meanTopNetPct} d={3} />
                  </td>
                  <td className="hidden text-xs text-ink-2 lg:table-cell">{s.verdict.title}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : (
        <p className="p-4 text-sm text-ink-3">No ranking snapshot has been scored yet. The shadow schedule records the daily crypto and NIFTY 50 rankings; the first ones are scored about a week after they are made.</p>
      )}
    </Panel>
  );
}

/** Authenticated download (the API needs the client header, so a plain link would be refused). */
async function download(path: string, filename: string) {
  const res = await fetch(path, { credentials: "same-origin", headers: { "x-tradevisor-client": "1" } });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const TrackRecordView: React.FC = () => {
  const { data, error, loading, reload } = useApi<Body>("/api/track-record", { pollMs: 120_000 });
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const get = async (kind: "chain" | "csv") => {
    setBusy(kind);
    try {
      if (kind === "chain") await download("/api/track-record/chain.json", "veritick-ledger-chain.json");
      else await download("/api/track-record/calls.csv", "veritick-scored-calls.csv");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy("");
    }
  };

  if (error) return <Notice tone="error" title="Could not build the track record">{error}</Notice>;
  if (!data) return <Skeleton className="h-40" />;
  const c = data.counts;
  const publicUrl = `${window.location.origin}/track-record`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <VerdictCard label="Directional calls" v={data.calls.verdict} />
        <VerdictCard label="Relative rankings" v={data.rankings.overall.verdict} />
        <div className={`rounded-lg border border-line border-l-[3px] bg-raised p-4 ${data.chain.ok ? "border-l-up" : "border-l-down"}`}>
          <p className="tv-eyebrow">Ledger integrity</p>
          <p className="mt-1 flex items-center gap-1.5 font-serif text-lg font-semibold text-ink">
            {data.chain.ok ? <Check className="size-4 text-up" aria-hidden /> : <X className="size-4 text-down" aria-hidden />}
            {data.chain.ok ? "Hash chain verified" : "Integrity problem"}
          </p>
          <p className="mt-1 text-sm text-ink-3">
            {data.chain.entries} entries checked {shortTime(data.chain.checkedAt)}.
          </p>
        </div>
      </div>

      <Panel>
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
          <Metric label="Predictions" value={c.predictions.toLocaleString("en-IN")} hint={`${c.resolved} scored · ${c.pending} pending`} />
          <Metric label="Abstained" value={pct(c.predictions ? c.noCalls / c.predictions : null, 0)} hint={`${c.noCalls} no-calls`} />
          <Metric label="Independent calls" value={data.calls.independent} hint={`of ${c.resolvedCalls} scored calls`} />
          <Metric
            label="Hit rate"
            value={pct(data.calls.hitRate)}
            hint={data.calls.ci95 ? `95% ${pct(data.calls.ci95[0], 0)}–${pct(data.calls.ci95[1], 0)} · p ${num(data.calls.pValue)}` : "needs scored calls"}
          />
          <Metric label="Net / call" value={<Change v={data.calls.meanNetPct} d={3} />} hint="independent calls, after costs" />
          <Metric
            label="Skill vs coin"
            value={pct(data.probability.skillVsCoin, 2)}
            tone={(data.probability.skillVsCoin ?? 0) > 0 ? "text-up" : (data.probability.skillVsCoin ?? 0) < 0 ? "text-down" : "text-ink"}
            hint={`Brier ${num(data.probability.brier, 4)}, ${data.probability.n} scored`}
          />
        </div>
        <p className="mt-4 border-t border-line pt-3 text-xs text-ink-3">
          Recording since {dateY(data.firstPrediction)}. Significance counts only non-overlapping calls per instrument; a verdict needs 30 of them.
        </p>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Integrity" description="A SHA-256 chain over every prediction, outcome and ranking. Editing, inserting or deleting any row breaks every hash after it.">
          {data.chain.head ? (
            <div className="space-y-3 text-sm">
              <p className="text-ink-2">
                Head: entry #{data.chain.head.seq}, {shortTime(data.chain.head.at)}
              </p>
              <div className="flex items-start gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md bg-sunken px-2 py-1.5 font-mono text-xs text-ink">{data.chain.head.hash}</code>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Copy head hash"
                  icon={<Copy className="size-3.5" />}
                  onClick={() => navigator.clipboard?.writeText(data.chain.head!.hash).then(() => toast("Head hash copied"), () => toast("Copy failed", "error"))}
                />
              </div>
              <p className="text-xs text-ink-3">
                Post this hash somewhere public now and then (a message, a tweet, an email to yourself). Later, anyone can check that the record up to that point has not changed.
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-3">The chain is empty; it starts with the first recorded prediction.</p>
          )}
          {data.chain.problems.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-down">
              {data.chain.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {data.chain.backfilled && data.chain.backfilled.rows > 0 && (
            <p className="mt-3 text-xs text-ink-3">
              {data.chain.backfilled.rows} rows written before the chain existed were chained on {dateY(data.chain.backfilled.at)}; they are only as trustworthy as the database was until then.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={reload} loading={loading} icon={<RefreshCw className="size-3.5" />}>
              Verify again
            </Button>
            <Button size="sm" variant="ghost" onClick={() => get("chain")} loading={busy === "chain"} icon={<Download className="size-3.5" />}>
              Chain (JSON)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => get("csv")} loading={busy === "csv"} icon={<Download className="size-3.5" />}>
              Scored calls (CSV)
            </Button>
          </div>
        </Panel>

        <Panel title="Public page" description="A read-only copy of this record anyone can open without signing in.">
          {data.publicEnabled ? (
            <div className="space-y-3 text-sm">
              <p className="flex items-center gap-2">
                <Badge tone="up">On</Badge>
                <a href="/track-record" target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-accent hover:underline">
                  {publicUrl} <ExternalLink className="size-3.5" aria-hidden />
                </a>
              </p>
              <p className="text-xs text-ink-3">
                Shows scored predictions and rankings, the statistics on this tab and the chain. Pending calls appear only as hashes. Balances, positions, orders and broker state are never included. Scored rows show whether a prediction came from the shadow schedule or from you opening that instrument.
              </p>
            </div>
          ) : (
            <div className="space-y-2 text-sm text-ink-2">
              <p className="flex items-center gap-2">
                <Badge tone="outline">Off</Badge> The rest of the console stays private either way.
              </p>
              <p className="text-xs text-ink-3">
                To publish it, set <code className="font-mono">PUBLIC_TRACK_RECORD=true</code> in the server's environment and restart. It would show scored predictions and rankings, the statistics on this tab and the chain export. Pending calls appear only as hashes, and balances, positions, orders and broker state are never included.
              </p>
            </div>
          )}
        </Panel>
      </div>

      {(data.callCurve.length > 1 || data.rankings.curves.length > 0) && (
        <Panel title="Cumulative net result" description="Independent calls with an equal stake, and the top ranking bucket against its universe held for each horizon. Sum of net % returns, after costs.">
          <EquityChart
            series={[...(data.callCurve.length > 1 ? [{ label: "Directional calls", points: data.callCurve }] : []), ...data.rankings.curves.map((c) => ({ label: `Top bucket · ${c.label}`, points: c.points }))]}
          />
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CallTable title="Calls by model version" rec={data.byModel} />
        <CallTable title="Calls by market" rec={data.byAssetClass} />
        <CallTable title="Calls by timeframe" rec={data.byTimeframe} />
        <RankTable rec={data.rankings.byUniverse} />
      </div>
      {data.counts.resolvedCalls === 0 && (
        <p className="text-sm text-ink-3">No directional call has been scored yet. The engine abstains unless its own validation supports a call, so calls are rare by design.</p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Panel title="Calibration" description="Every scored prediction, calls and no-calls.">
          <CalibrationChart bins={data.probability.calibration} />
        </Panel>
        <Panel title="By month" flush>
          <TableWrap>
            <table className="tv-table w-full">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="text-right">Predictions</th>
                  <th className="text-right">Calls</th>
                  <th className="text-right">Scored</th>
                  <th className="text-right">Independent</th>
                  <th className="text-right">Hit rate</th>
                  <th className="text-right">Net / call</th>
                </tr>
              </thead>
              <tbody>
                {data.monthly.map((m) => (
                  <tr key={m.month}>
                    <td className="num">{m.month}</td>
                    <td className="num text-right">{m.predictions}</td>
                    <td className="num text-right">{m.calls}</td>
                    <td className="num text-right">{m.scoredCalls}</td>
                    <td className="num text-right">{m.independent}</td>
                    <td className="num text-right">{pct(m.hitRate)}</td>
                    <td className="text-right">
                      <Change v={m.netPct} d={3} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      </div>

      {data.recentCalls.length > 0 && (
        <Panel title="Latest scored calls" flush>
          <TableWrap maxHeight="420px">
            <table className="tv-table w-full">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Made at bar</th>
                  <th>Instrument</th>
                  <th>Call</th>
                  <th className="text-right">P(up)</th>
                  <th className="text-right">Move</th>
                  <th>Result</th>
                  <th className="hidden text-right md:table-cell">Chain #</th>
                </tr>
              </thead>
              <tbody>
                {data.recentCalls.map((r) => (
                  <tr key={r.id}>
                    <td className="num text-xs">
                      {shortTime(r.barTime)}
                      <span className="block text-ink-3">{r.timeframe}</span>
                    </td>
                    <td className="font-medium text-ink">{idLabel(r.instrument)}</td>
                    <td className="text-xs">{r.decision === "LONG" ? "Long" : "Short"}</td>
                    <td className="num text-right">{prob(r.probability)}</td>
                    <td className="text-right">
                      <Change v={r.returnPct} />
                    </td>
                    <td>{r.correct ? <Badge tone="up">Right</Badge> : <Badge tone="down">Wrong</Badge>}</td>
                    <td className="num hidden text-right text-ink-3 md:table-cell">{r.chainSeq ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      )}

      <Panel title="Method">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-2">
          {data.method.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </Panel>
    </div>
  );
};
