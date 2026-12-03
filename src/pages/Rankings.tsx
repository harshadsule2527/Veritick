import React, { useEffect, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { Badge, Button, Notice, Panel, Segmented, Select, Skeleton, Spinner, TableWrap } from "../components/ui";
import { Change, EquityChart, Metric, SignedBar } from "../components/intel/kit";
import { prob, useApi } from "../lib/intel";
import { openAnalysis } from "../lib/nav";
import { price, shortTime } from "../lib/format";
import type { RankingPending, RankingReport } from "../server/quant/ranking";
import type { Timeframe } from "../types";

// Same rounding as the server's checks (down), so the panel and the checks never disagree.
const fl = (x: number, d: number) => (Math.floor(x * 10 ** d) / 10 ** d).toFixed(d);
const signed = (v: number, d = 2, suffix = "%") => `${v >= 0 ? "+" : ""}${v.toFixed(d)}${suffix}`;
const dateY = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

const STATUS: Record<RankingReport["status"], { tone: "info" | "warning"; title: string; body: string }> = {
  EDGE: {
    tone: "info",
    title: "Validated out of sample",
    body: "The ranking beat chance on bars it was not trained on, kept working in the most recent stretch and stayed profitable after costs. It is a tilt in the odds, not a forecast of any single instrument, and the historical returns below are inflated by survivorship bias (see the notes at the bottom), so expect live results to be well below them.",
  },
  NO_EDGE: {
    tone: "warning",
    title: "No demonstrated edge",
    body: "Out of sample, this ranking did not reliably separate winners from losers after costs. The order below describes the current cross-section; do not trade it as a signal.",
  },
  INSUFFICIENT: {
    tone: "warning",
    title: "Not enough data to validate",
    body: "Too few instruments or aligned bars for purged walk-forward validation, so the ranking (if shown) is unvalidated.",
  },
};

export const Rankings: React.FC<{ initialUniverse?: string }> = ({ initialUniverse }) => {
  const [universe, setUniverse] = useState(initialUniverse && initialUniverse !== "watchlist" ? initialUniverse : "crypto-top30");
  const [tf, setTf] = useState<Timeframe>("1D");
  const meta = useApi<{ universes: { id: string; label: string }[] }>("/api/rank/universes");
  const isIndia = !universe.startsWith("crypto");
  const tfOptions: Timeframe[] = isIndia ? ["1h", "1D"] : ["1h", "4h", "1D"];
  const effTf = tfOptions.includes(tf) ? tf : "1D";
  const rep = useApi<RankingReport | RankingPending>(`/api/rank?universe=${universe}&tf=${effTf}`);
  const pending = rep.data?.pending ? rep.data : null;
  const r = rep.data && !rep.data.pending ? rep.data : null;
  const refreshing = Boolean(r?.refreshing);
  // The first crypto build downloads a few hundred contracts; poll until it is ready.
  const { reload } = rep;
  useEffect(() => {
    if (!pending && !refreshing) return;
    const t = setTimeout(reload, 2500);
    return () => clearTimeout(t);
  }, [pending, refreshing, reload, rep.data]);
  const v = r?.validation ?? null;
  const st = r ? STATUS[r.status] : null;
  const maxBucket = v ? Math.max(1e-9, ...v.buckets.map((b) => Math.abs(b.meanExcessPct))) : 1;
  const maxCoef = v ? Math.max(1e-9, ...v.importance.map((x) => Math.abs(x.coef))) : 1;
  const universeLabel = meta.data?.universes.find((u) => u.id === universe)?.label ?? universe;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-64">
          <Select value={universe} onChange={(e) => setUniverse(e.target.value)} aria-label="Universe">
            {(meta.data?.universes ?? [{ id: "crypto-top30", label: "Crypto: top 30 by 24h volume" }]).map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </div>
        <Segmented label="Timeframe" value={effTf} onChange={setTf} options={tfOptions.map((t) => ({ value: t, label: t }))} />
        <Button variant="ghost" size="sm" className="ml-auto" onClick={rep.reload} loading={rep.loading} icon={<RefreshCw className="size-3.5" />}>
          {r ? `Ranked ${shortTime(r.generatedAt)}` : "Rank"}
        </Button>
      </div>

      {rep.error && (
        <Notice tone="error" title="Ranking failed">
          {rep.error}
        </Notice>
      )}

      {!r && !rep.error && (
        <Panel>
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm text-ink-3">
              <Spinner />
              {pending
                ? `${pending.progress.phase}${pending.progress.total ? `: ${pending.progress.done} of ${pending.progress.total}` : ""}…`
                : `Loading ${universeLabel}, aligning every instrument bar by bar and fitting five purged walk-forward folds…`}
            </p>
            {pending && pending.progress.total > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={pending.progress.total} aria-valuenow={pending.progress.done}>
                <div className="h-full bg-accent transition-[width]" style={{ width: `${(pending.progress.done / pending.progress.total) * 100}%` }} />
              </div>
            )}
            {pending && universe.startsWith("crypto") && (
              <p className="text-xs text-ink-3">
                The first crypto build downloads history for today's most traded contracts and every contract Binance has delisted, throttled to stay well inside Binance's rate limit. Later loads use the cache.
              </p>
            )}
            {Array.from({ length: 6 }, (_, k) => (
              <Skeleton key={k} className="h-6" />
            ))}
          </div>
        </Panel>
      )}

      {r && st && (
        <>
          <Notice tone={st.tone} title={st.title}>
            {st.body}
          </Notice>
          {refreshing && <p className="text-xs text-ink-3">Showing the previous result while a fresh one is built.</p>}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <Panel title="Checks" description={`${r.modelVersion} · horizon ${r.horizonLabel} · data ${r.provider}`}>
              <ul className="space-y-2.5">
                {r.gates.map((g) => (
                  <li key={g.key} className="flex items-start gap-2 text-sm">
                    {g.passed ? <Check className="mt-0.5 size-4 shrink-0 text-up" aria-label="passed" /> : <X className="mt-0.5 size-4 shrink-0 text-down" aria-label="failed" />}
                    <span className="min-w-0">
                      <span className={g.passed ? "text-ink-2" : "font-medium text-ink"}>{g.title}</span>
                      <span className="block text-xs text-ink-3">{g.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Out-of-sample skill" description="Rank IC: correlation between the score order and the realised order of excess returns on each test bar.">
              {v ? (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <Metric label="Mean rank IC" value={fl(v.meanIc, 3)} tone={v.meanIc > 0 ? "text-up" : "text-down"} hint={`σ ${v.icStd.toFixed(3)}`} />
                  <Metric label="IC t-stat" value={fl(v.icT, 2)} hint="overlap-adjusted" />
                  <Metric label="Bars with IC > 0" value={prob(v.icHitRate, 0)} hint={`${v.testBars} test bars`} />
                  <Metric label="AUC (beat median)" value={v.auc?.toFixed(3) ?? "—"} hint="0.5 = chance" />
                  <Metric label="Bucket ordering" value={v.monotonicity.toFixed(2)} hint="1 = top to bottom in order" />
                  <Metric label="Training rows" value={v.trainRows.toLocaleString()} hint={`${v.folds} folds`} />
                </div>
              ) : (
                <p className="text-sm text-ink-3">No validation available.</p>
              )}
            </Panel>
          </div>

          <Panel
            title="Current ranking"
            description={r.scoringTime ? `${r.universeLabel}. Scored on the bar opening ${dateY(r.scoringTime)}${effTf === "1D" ? "" : ` ${new Date(r.scoringTime).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`}. Score: probability of beating the universe median over ${r.horizonLabel}.` : undefined}
            flush
          >
            {r.rows.length ? (
              <TableWrap>
                <table className="tv-table w-full">
                  <thead>
                    <tr>
                      <th className="w-12 text-right">#</th>
                      <th>Instrument</th>
                      <th className="text-right">Score</th>
                      <th>Bucket</th>
                      <th className="hidden md:table-cell">Main drivers</th>
                      <th className="text-right">20 bars</th>
                      <th className="hidden text-right sm:table-cell">Last</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.rows.map((row) => {
                      const info = r.instruments[row.id];
                      const q = Math.max(...r.rows.map((x) => x.bucket));
                      return (
                        <tr key={row.id} className="cursor-pointer" onClick={() => openAnalysis(row.id, effTf)}>
                          <td className="num text-right text-ink-3">{row.rank}</td>
                          <td className="max-w-[220px]">
                            <span className="block truncate font-medium text-ink">{info?.symbol ?? row.id}</span>
                            <span className="block truncate text-xs text-ink-3">{info?.name}</span>
                          </td>
                          <td className={`num text-right ${r.status === "EDGE" ? (row.score >= 0.5 ? "text-up" : "text-down") : "text-ink-2"}`}>{prob(row.score, 1)}</td>
                          <td>
                            {row.bucket === 1 ? <Badge tone={r.status === "EDGE" ? "up" : "outline"}>Top</Badge> : row.bucket === q ? <Badge tone={r.status === "EDGE" ? "down" : "outline"}>Bottom</Badge> : <span className="text-xs text-ink-3">{row.bucket}</span>}
                          </td>
                          <td className="hidden text-xs md:table-cell">
                            {row.drivers.slice(0, 2).map((d) => (
                              <span key={d.group} className={`mr-2 whitespace-nowrap ${d.contribution >= 0 ? "text-up" : "text-down"}`}>
                                {d.contribution >= 0 ? "▲" : "▼"} {d.group}
                              </span>
                            ))}
                          </td>
                          <td className="text-right">{row.change20 === null ? "—" : <Change v={row.change20} />}</td>
                          <td className="num hidden text-right text-ink sm:table-cell">{price(row.last, info?.currency === "INR" ? "INR" : "")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            ) : (
              <p className="p-4 text-sm text-ink-3">No bar has enough instruments to rank.</p>
            )}
          </Panel>

          {v && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Panel title="Excess return by bucket" description={`Mean forward return minus the universe's equal-weight return over ${r.horizonBars} bars, out of sample, before costs.`}>
                <ul className="space-y-2.5">
                  {v.buckets.map((b) => (
                    <li key={b.bucket} className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm">
                      <span className="text-ink-2">{b.label === "Top" || b.label === "Bottom" ? b.label : `Bucket ${b.label}`}</span>
                      <SignedBar v={b.meanExcessPct} max={maxBucket} />
                      <span className={`num text-right ${b.meanExcessPct >= 0 ? "text-up" : "text-down"}`}>{signed(b.meanExcessPct, 2)}</span>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel title="Portfolios after costs" description={`Rebalanced every ${r.horizonBars} bars on out-of-sample scores; ${v.costPct}% round trip per replaced position.`}>
                <EquityChart
                  height={200}
                  series={[
                    { label: "Top bucket vs universe", points: v.longOnly.equity },
                    { label: "Long top, short bottom", points: v.longShort.equity },
                  ]}
                />
                <TableWrap className="mt-3">
                  <table className="tv-table w-full">
                    <thead>
                      <tr>
                        <th>Net of costs</th>
                        <th className="text-right">Per period</th>
                        <th className="text-right">Annual</th>
                        <th className="text-right">Sharpe</th>
                        <th className="hidden text-right sm:table-cell">Win %</th>
                        <th className="hidden text-right sm:table-cell">Max DD</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        ["Top vs universe", v.longOnly],
                        ["Long-short", v.longShort],
                      ].map(([label, p]) => {
                        const s = p as typeof v.longOnly;
                        return (
                          <tr key={label as string}>
                            <td className="text-ink-2">{label as string}</td>
                            <td className={`num text-right ${s.meanPct >= 0 ? "text-up" : "text-down"}`}>{signed(s.meanPct)}</td>
                            <td className="num text-right">{s.annualPct === null ? "—" : signed(s.annualPct, 1)}</td>
                            <td className="num text-right">{s.sharpe?.toFixed(2) ?? "—"}</td>
                            <td className="num hidden text-right sm:table-cell">{(s.hitRate * 100).toFixed(0)}%</td>
                            <td className="num hidden text-right sm:table-cell">{s.maxDrawdownPct.toFixed(1)}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableWrap>
                <p className="mt-2 text-xs text-ink-3">
                  {v.longOnly.periods} rebalances; average turnover {(v.longOnly.avgTurnover * 100).toFixed(0)}% of the top bucket per rebalance.
                </p>
              </Panel>

              <Panel title="What the model weights" description="Coefficients on cross-sectional ranks. Positive: ranking higher on this feature raised the odds of beating the median.">
                <ul className="space-y-2">
                  {v.importance.slice(0, 10).map((x) => (
                    <li key={x.key} className="grid grid-cols-[minmax(0,1fr)_6rem_3.5rem] items-center gap-3 text-sm">
                      <span className="truncate text-ink-2" title={x.group}>
                        {x.label}
                      </span>
                      <SignedBar v={x.coef} max={maxCoef} />
                      <span className="num text-right text-xs text-ink-3">{x.coef.toFixed(3)}</span>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel title="Stability over time" description="Mean rank IC in consecutive slices of the test period. Skill that comes and goes is not skill to rely on.">
                <ul className="space-y-2">
                  {v.icByPeriod.map((x) => (
                    <li key={x.from} className="grid grid-cols-[minmax(0,1fr)_6rem_3.5rem] items-center gap-3 text-sm">
                      <span className="truncate text-ink-2">
                        {dateY(x.from)} – {dateY(x.to)}
                      </span>
                      <SignedBar v={x.meanIc} max={Math.max(1e-9, ...v.icByPeriod.map((p) => Math.abs(p.meanIc)))} />
                      <span className={`num text-right text-xs ${x.meanIc >= 0 ? "text-up" : "text-down"}`}>{x.meanIc.toFixed(3)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-ink-3">
                  {v.icByPeriod.filter((x) => x.meanIc > 0).length} of {v.icByPeriod.length} periods positive.
                </p>
              </Panel>
            </div>
          )}

          <Panel title="Read before using">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-2">
              {r.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            {r.unavailable.length > 0 && (
              <p className="mt-3 text-xs text-ink-3">
                Skipped {r.unavailable.length}: {r.unavailable.slice(0, 6).map((u) => `${u.id.replace(/^\w+:/, "")} (${u.reason})`).join(", ")}
                {r.unavailable.length > 6 ? "…" : ""}
              </p>
            )}
          </Panel>
        </>
      )}
    </div>
  );
};
