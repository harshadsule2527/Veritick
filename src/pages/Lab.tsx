import React, { useState } from "react";
import { FlaskConical, Plus, Search, Trash2 } from "lucide-react";
import { Badge, Button, EmptyState, Field, Input, Notice, PageHeader, Panel, Segmented, Select, TableWrap, Tabs } from "../components/ui";
import { EquityChart, seriesColor } from "../components/intel/kit";
import { api, errorMessage } from "../lib/api";
import { idLabel, type LabResult } from "../lib/intel";
import { navigate } from "../lib/nav";
import { shortTime } from "../lib/format";
import type { Timeframe } from "../types";

type Template = "trend" | "breakout" | "meanrev" | "model";
type Spec =
  | { template: "trend"; fast: number; slow: number; rsiFilter: boolean }
  | { template: "breakout"; lookback: number; volumeConfirm: boolean }
  | { template: "meanrev"; rsiPeriod: number; lower: number; upper: number; trendFilter: boolean }
  | { template: "model"; threshold: number };

interface Variant {
  key: number;
  label: string;
  spec: Spec;
}

const DEFAULTS: Record<Template, Spec> = {
  trend: { template: "trend", fast: 20, slow: 50, rsiFilter: true },
  breakout: { template: "breakout", lookback: 20, volumeConfirm: false },
  meanrev: { template: "meanrev", rsiPeriod: 2, lower: 10, upper: 90, trendFilter: true },
  model: { template: "model", threshold: 0.55 },
};

const TEMPLATE_LABEL: Record<Template, string> = {
  trend: "Trend following (EMA cross)",
  breakout: "Channel breakout",
  meanrev: "RSI mean reversion",
  model: "Validated model",
};

interface LabResponse {
  symbol: { id: string; label: string; exchange: string };
  timeframe: Timeframe;
  provider: string;
  costProfile: string;
  results: LabResult[];
}

const num = (v: number | null | undefined, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(d));

let seq = 3;
const dateY = (t: number) => new Date(t).toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" });

export const Lab: React.FC<{ params: URLSearchParams; instrumentId: string; onOpenSearch: (onPick: (id: string) => void) => void; liveBacktest: React.ReactNode }> = ({
  params,
  instrumentId,
  onOpenSearch,
  liveBacktest,
}) => {
  const view = params.get("v") === "live" ? "live" : "lab";
  const [symbol, setSymbol] = useState(instrumentId);
  const [tf, setTf] = useState<Timeframe>("1D");
  const [variants, setVariants] = useState<Variant[]>([
    { key: 1, label: "EMA 20/50", spec: DEFAULTS.trend },
    { key: 2, label: "Breakout 20", spec: DEFAULTS.breakout },
  ]);
  const [opts, setOpts] = useState({ capital: 100000, riskPct: 1, stopAtr: 1.5, targetR: 2, maxHoldBars: 0, direction: "both" as "both" | "long" | "short", maxLeverage: 1 });
  const [costs, setCosts] = useState({ profile: "auto", feeBps: "", slippageBps: "" });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<LabResponse | null>(null);
  const [selected, setSelected] = useState(0);

  const isIndia = !symbol.startsWith("BINANCE:");
  const tfs: Timeframe[] = isIndia ? ["15m", "1h", "1D"] : ["15m", "1h", "4h", "1D"];
  const effTf = tfs.includes(tf) ? tf : "1D";

  const update = (key: number, patch: Partial<Variant>) => setVariants((vs) => vs.map((v) => (v.key === key ? { ...v, ...patch } : v)));
  const setSpec = (key: number, patch: Record<string, unknown>) => setVariants((vs) => vs.map((v) => (v.key === key ? { ...v, spec: { ...v.spec, ...patch } as Spec } : v)));

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const body = {
        symbol,
        timeframe: effTf,
        bars: 1500,
        variants: variants.map((v) => ({ label: v.label || undefined, spec: v.spec })),
        options: {
          ...opts,
          ...(costs.feeBps !== "" ? { feeBps: Number(costs.feeBps) } : {}),
          ...(costs.slippageBps !== "" ? { slippageBps: Number(costs.slippageBps) } : {}),
        },
        costProfile: costs.profile,
      };
      const d = await api<LabResponse>("/api/lab", { body });
      setRes(d);
      setSelected(0);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const sel = res?.results[selected];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Research"
        title="Strategy lab"
        description="Compare up to six strategy variants on the same history, with next-bar fills, slippage, fees and Indian statutory charges. Results are in-sample unless a variant uses the validated model."
      />
      <Tabs
        label="Lab view"
        value={view}
        onChange={(v) => navigate("lab", { v: v === "live" ? "live" : undefined }, { replace: true })}
        tabs={[
          { value: "lab", label: "Research lab" },
          { value: "live", label: "Live strategy backtest" },
        ]}
      />

      {view === "live" && liveBacktest}

      {view === "lab" && (
        <>
          <Panel title="Setup">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1.2fr)_auto_minmax(0,1fr)]">
              <Field label="Instrument">
                {() => (
                  <Button variant="secondary" block className="justify-between" onClick={() => onOpenSearch(setSymbol)} icon={<Search className="size-3.5 text-ink-3" />}>
                    <span className="mr-auto truncate">{symbol}</span>
                  </Button>
                )}
              </Field>
              <Field label="Timeframe">{() => <Segmented label="Timeframe" value={effTf} onChange={setTf} options={tfs.map((t) => ({ value: t, label: t }))} />}</Field>
              <Field label="Direction">
                {() => (
                  <Segmented
                    label="Direction"
                    value={opts.direction}
                    onChange={(direction) => setOpts({ ...opts, direction })}
                    options={[
                      { value: "both", label: "Both" },
                      { value: "long", label: "Long only" },
                      { value: "short", label: "Short only" },
                    ]}
                  />
                )}
              </Field>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {(
                [
                  ["capital", "Capital", 1000, undefined],
                  ["riskPct", "Risk per trade", 0.1, "%"],
                  ["stopAtr", "Stop", 0.1, "× ATR"],
                  ["targetR", "Target", 0.1, "R"],
                  ["maxHoldBars", "Max hold (0 = none)", 1, "bars"],
                  ["maxLeverage", "Max leverage", 1, "×"],
                ] as const
              ).map(([k, label, step, suffix]) => (
                <Field key={k} label={label}>
                  {(p) => <Input {...p} type="number" step={step} min={0} value={opts[k]} suffix={suffix} onChange={(e) => setOpts({ ...opts, [k]: Number(e.target.value) })} />}
                </Field>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Cost profile" hint="Auto: crypto taker fees; Indian delivery (daily) or intraday charges; index futures.">
                {(p) => (
                  <Select {...p} value={costs.profile} onChange={(e) => setCosts({ ...costs, profile: e.target.value })}>
                    <option value="auto">Auto</option>
                    <option value="crypto">Crypto futures</option>
                    <option value="india_intraday">India intraday (MIS)</option>
                    <option value="india_delivery">India delivery (CNC)</option>
                    <option value="index">Index futures</option>
                  </Select>
                )}
              </Field>
              <Field label="Fee override" hint="Per side, basis points. Blank uses the profile.">
                {(p) => <Input {...p} type="number" min={0} step={0.5} value={costs.feeBps} suffix="bps" onChange={(e) => setCosts({ ...costs, feeBps: e.target.value })} />}
              </Field>
              <Field label="Slippage override" hint="Per side, basis points.">
                {(p) => <Input {...p} type="number" min={0} step={0.5} value={costs.slippageBps} suffix="bps" onChange={(e) => setCosts({ ...costs, slippageBps: e.target.value })} />}
              </Field>
            </div>
          </Panel>

          <Panel
            title="Variants"
            description="Each variant runs on identical candles and costs."
            actions={
              <Button
                size="sm"
                variant="secondary"
                disabled={variants.length >= 6}
                icon={<Plus className="size-3.5" />}
                onClick={() => setVariants((vs) => [...vs, { key: ++seq, label: `Variant ${vs.length + 1}`, spec: DEFAULTS.meanrev }])}
              >
                Add variant
              </Button>
            }
            flush
          >
            <ul className="divide-y divide-line">
              {variants.map((v, idx) => (
                <li key={v.key} className="grid gap-3 px-4 py-3 md:grid-cols-[12px_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,2fr)_auto] md:items-end">
                  <span className="mt-2 hidden h-0.5 w-3 md:block md:self-center" style={{ background: seriesColor(idx) }} aria-hidden />
                  <Field label="Label">{(p) => <Input {...p} value={v.label} maxLength={40} onChange={(e) => update(v.key, { label: e.target.value })} />}</Field>
                  <Field label="Template">
                    {(p) => (
                      <Select {...p} value={v.spec.template} onChange={(e) => update(v.key, { spec: DEFAULTS[e.target.value as Template] })}>
                        {(Object.keys(TEMPLATE_LABEL) as Template[]).map((t) => (
                          <option key={t} value={t}>
                            {TEMPLATE_LABEL[t]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {v.spec.template === "trend" && (
                      <>
                        <Field label="Fast EMA">{(p) => <Input {...p} type="number" min={2} value={v.spec.template === "trend" ? v.spec.fast : 0} onChange={(e) => setSpec(v.key, { fast: Number(e.target.value) })} />}</Field>
                        <Field label="Slow EMA">{(p) => <Input {...p} type="number" min={3} value={v.spec.template === "trend" ? v.spec.slow : 0} onChange={(e) => setSpec(v.key, { slow: Number(e.target.value) })} />}</Field>
                        <label className="col-span-2 flex h-9 items-center gap-2 self-end text-xs text-ink-2">
                          <input type="checkbox" checked={v.spec.rsiFilter} onChange={(e) => setSpec(v.key, { rsiFilter: e.target.checked })} className="size-3.5 accent-[var(--tv-ink)]" />
                          RSI filter (skip overextended entries)
                        </label>
                      </>
                    )}
                    {v.spec.template === "breakout" && (
                      <>
                        <Field label="Lookback">{(p) => <Input {...p} type="number" min={5} value={v.spec.template === "breakout" ? v.spec.lookback : 0} onChange={(e) => setSpec(v.key, { lookback: Number(e.target.value) })} />}</Field>
                        <label className="col-span-3 flex h-9 items-center gap-2 self-end text-xs text-ink-2">
                          <input type="checkbox" checked={v.spec.volumeConfirm} onChange={(e) => setSpec(v.key, { volumeConfirm: e.target.checked })} className="size-3.5 accent-[var(--tv-ink)]" />
                          Require above-average volume
                        </label>
                      </>
                    )}
                    {v.spec.template === "meanrev" && (
                      <>
                        <Field label="RSI period">{(p) => <Input {...p} type="number" min={2} value={v.spec.template === "meanrev" ? v.spec.rsiPeriod : 0} onChange={(e) => setSpec(v.key, { rsiPeriod: Number(e.target.value) })} />}</Field>
                        <Field label="Buy below">{(p) => <Input {...p} type="number" min={1} max={49} value={v.spec.template === "meanrev" ? v.spec.lower : 0} onChange={(e) => setSpec(v.key, { lower: Number(e.target.value) })} />}</Field>
                        <Field label="Sell above">{(p) => <Input {...p} type="number" min={51} max={99} value={v.spec.template === "meanrev" ? v.spec.upper : 0} onChange={(e) => setSpec(v.key, { upper: Number(e.target.value) })} />}</Field>
                        <label className="flex h-9 items-center gap-2 self-end text-xs text-ink-2">
                          <input type="checkbox" checked={v.spec.trendFilter} onChange={(e) => setSpec(v.key, { trendFilter: e.target.checked })} className="size-3.5 accent-[var(--tv-ink)]" />
                          With trend
                        </label>
                      </>
                    )}
                    {v.spec.template === "model" && (
                      <Field label="Probability threshold" className="col-span-2" hint="Out-of-sample walk-forward probabilities only.">
                        {(p) => <Input {...p} type="number" min={0.5} max={0.8} step={0.01} value={v.spec.template === "model" ? v.spec.threshold : 0.55} onChange={(e) => setSpec(v.key, { threshold: Number(e.target.value) })} />}
                      </Field>
                    )}
                  </div>
                  <Button variant="ghost" size="sm" disabled={variants.length <= 1} onClick={() => setVariants((vs) => vs.filter((x) => x.key !== v.key))} icon={<Trash2 className="size-3.5" />} aria-label={`Remove ${v.label}`} />
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <p className="text-xs text-ink-3">Up to 1,500 bars of history. Fills at the next bar's open; stops are checked before targets inside a bar.</p>
              <Button variant="primary" onClick={run} loading={running} icon={<FlaskConical className="size-4" />}>
                Run {variants.length} variant{variants.length === 1 ? "" : "s"}
              </Button>
            </div>
          </Panel>

          {error && <Notice tone="error" title="The lab run failed">{error}</Notice>}
          {!res && !error && (
            <Panel>
              <EmptyState title="No results yet">Set up variants and run them to compare net returns, drawdowns and costs side by side.</EmptyState>
            </Panel>
          )}

          {res && (
            <>
              <Panel
                title={`${res.symbol.label} · ${res.timeframe}`}
                description={`${res.results[0] ? `${dateY(res.results[0].from)} → ${dateY(res.results[0].to)} · ${res.results[0].bars} bars` : ""} · cost profile ${res.costProfile.replace("_", " ")} · ${res.provider}`}
                flush
              >
                <TableWrap>
                  <table className="tv-table w-full">
                    <thead>
                      <tr>
                        <th>Variant</th>
                        <th className="text-right">Net</th>
                        <th className="text-right">Buy &amp; hold</th>
                        <th className="text-right">Max DD</th>
                        <th className="text-right">Trades</th>
                        <th className="hidden text-right md:table-cell">Win rate</th>
                        <th className="hidden text-right md:table-cell">Profit factor</th>
                        <th className="hidden text-right lg:table-cell">Expectancy</th>
                        <th className="hidden text-right lg:table-cell">Sharpe</th>
                        <th className="hidden text-right xl:table-cell">Sortino</th>
                        <th className="hidden text-right xl:table-cell">Costs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {res.results.map((r, k) => (
                        <tr key={k} className={`cursor-pointer ${k === selected ? "[&>td]:bg-sunken" : ""}`} onClick={() => setSelected(k)} aria-selected={k === selected}>
                          <td>
                            <span className="flex items-center gap-2 font-medium text-ink">
                              <span className="h-0.5 w-3 shrink-0" style={{ background: seriesColor(k) }} aria-hidden />
                              {r.label}
                            </span>
                          </td>
                          <td className={`num text-right font-medium ${r.netProfitPercent >= 0 ? "text-up" : "text-down"}`}>{num(r.netProfitPercent, 1)}%</td>
                          <td className="num text-right">{num(r.buyHoldPercent, 1)}%</td>
                          <td className="num text-right text-down">{num(r.maxDrawdownPercent, 1)}%</td>
                          <td className="num text-right">{r.totalTrades}</td>
                          <td className="num hidden text-right md:table-cell">{num(r.winRate, 0)}%</td>
                          <td className="num hidden text-right md:table-cell">{num(r.profitFactor)}</td>
                          <td className="num hidden text-right lg:table-cell">{r.expectancyR === null ? "—" : `${num(r.expectancyR)}R`}</td>
                          <td className="num hidden text-right lg:table-cell">{num(r.sharpe)}</td>
                          <td className="num hidden text-right xl:table-cell">{num(r.sortino)}</td>
                          <td className="num hidden text-right xl:table-cell">{r.costsPaid.toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
                <div className="border-t border-line p-4">
                  <EquityChart series={res.results.map((r) => ({ label: r.label, points: r.equityCurve }))} />
                </div>
              </Panel>

              {sel && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
                  <div className="space-y-6">
                    <Panel title={`${sel.label}: by regime`} description="Trades grouped by the trend regime when they were entered." flush>
                      <TableWrap>
                        <table className="tv-table w-full">
                          <thead>
                            <tr>
                              <th>Regime</th>
                              <th className="text-right">Trades</th>
                              <th className="text-right">Win rate</th>
                              <th className="text-right">Net</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...sel.byRegime, ...sel.bySide.map((s) => ({ regime: s.side === "LONG" ? "All longs" : "All shorts", ...s }))].map((g) => (
                              <tr key={g.regime}>
                                <td>{g.regime}</td>
                                <td className="num text-right">{g.trades}</td>
                                <td className="num text-right">{num(g.winRate, 0)}%</td>
                                <td className={`num text-right ${g.netProfit >= 0 ? "text-up" : "text-down"}`}>{g.netProfit.toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableWrap>
                    </Panel>
                    <Panel title="Assumptions">
                      <p className="text-sm text-ink-2">{sel.note}</p>
                      <ul className="mt-2 space-y-1 text-xs text-ink-3">
                        {sel.assumptions.map((a, k) => (
                          <li key={k}>{a}</li>
                        ))}
                        <li>Exposure {num(sel.exposurePercent, 0)}% of bars · CAGR {sel.cagrPercent === null ? "—" : `${num(sel.cagrPercent, 1)}%`}.</li>
                      </ul>
                    </Panel>
                  </div>
                  <Panel title={`${sel.label}: trades`} description={`${sel.totalTrades} trades. R is the result in multiples of the initial risk.`} flush>
                    <TableWrap maxHeight="460px">
                      <table className="tv-table w-full">
                        <thead className="sticky top-0">
                          <tr>
                            <th>Entry</th>
                            <th>Side</th>
                            <th className="text-right">Entry px</th>
                            <th className="text-right">Exit px</th>
                            <th className="text-right">R</th>
                            <th className="text-right">P&amp;L</th>
                            <th className="hidden md:table-cell">Exit</th>
                            <th className="hidden lg:table-cell">Regime</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...sel.trades].reverse().map((t) => (
                            <tr key={t.n}>
                              <td className="num">{shortTime(t.entryTime)}</td>
                              <td>
                                <Badge tone={t.side === "LONG" ? "up" : "down"}>{t.side === "LONG" ? "Long" : "Short"}</Badge>
                              </td>
                              <td className="num text-right">{t.entryPrice.toPrecision(6)}</td>
                              <td className="num text-right">{t.exitPrice.toPrecision(6)}</td>
                              <td className={`num text-right ${t.r >= 0 ? "text-up" : "text-down"}`}>{t.r.toFixed(2)}</td>
                              <td className={`num text-right ${t.pnl >= 0 ? "text-up" : "text-down"}`}>{t.pnl.toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              <td className="hidden text-xs md:table-cell">
                                {t.exitReason} · {t.bars} bars
                              </td>
                              <td className="hidden text-xs text-ink-3 lg:table-cell">{t.regime}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                    {sel.trades.length === 0 && <EmptyState compact title="No trades">The rules never triggered on this history.</EmptyState>}
                  </Panel>
                </div>
              )}
            </>
          )}
          <p className="text-xs text-ink-3">
            Backtests on {idLabel(symbol)} show what the rules would have done on past data. Rule parameters chosen by looking at these results are fitted to the past; check them on another instrument or period before trusting them.
          </p>
        </>
      )}
    </div>
  );
};
