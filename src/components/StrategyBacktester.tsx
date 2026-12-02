import React, { useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FlaskConical, Play } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { WATCHLIST, timeframesFor, watchItem, type Timeframe } from "../data/watchlist";
import { MINUS, fixed, priceDigits } from "../lib/format";
import { Badge, Button, EmptyState, Field, Input, Notice, PageHeader, Panel, Select, Skeleton, Stat, StatStrip, TableWrap } from "./ui";

interface BacktestTrade {
  tradeNumber: number;
  type: "BUY" | "SELL";
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  pnl: number;
  pnlPercent: number;
  outcome: "WIN" | "LOSS";
  exitReason: "target" | "stop" | "signal" | "end";
}

interface BacktestResponse {
  symbol: { label: string; source: "angel" | "binance" };
  timeframe: Timeframe;
  settings: { capital: number; riskPct: number; feeBps: number };
  rules: string;
  result: {
    strategy: string;
    bars: number;
    from: number;
    to: number;
    totalTrades: number;
    winRate: number;
    profitFactor: number | null;
    netProfit: number;
    netProfitPercent: number;
    buyHoldPercent: number;
    maxDrawdownPercent: number;
    sharpeRatio: number | null;
    feesPaid: number;
    equityCurve: { t: number; equity: number }[];
    trades: BacktestTrade[];
  };
}

const EXIT_LABEL: Record<BacktestTrade["exitReason"], string> = { target: "Target", stop: "Stop", signal: "Opposite signal", end: "End of data" };

export const StrategyBacktester: React.FC<{ initialSymbol?: string }> = ({ initialSymbol = "BTCUSDT" }) => {
  const [symbol, setSymbol] = useState(watchItem(initialSymbol) ? initialSymbol : "BTCUSDT");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [capital, setCapital] = useState(100_000);
  const [riskPct, setRiskPct] = useState(1);
  const [feeBps, setFeeBps] = useState<number | "">("");
  const [bars, setBars] = useState(1000);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<BacktestResponse | null>(null);

  const source = watchItem(symbol)?.source ?? "binance";
  const allowed = timeframesFor(source);

  const errors = {
    bars: bars < 100 || bars > 1500 ? "Between 100 and 1,500." : undefined,
    capital: !(capital > 0) ? "Must be more than 0." : undefined,
    riskPct: riskPct < 0.1 || riskPct > 10 ? "Between 0.1% and 10%." : undefined,
    feeBps: feeBps !== "" && (feeBps < 0 || feeBps > 100) ? "Between 0 and 100." : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);

  const run = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (invalid) return;
    setRunning(true);
    setError(null);
    try {
      setData(
        await api<BacktestResponse>("/api/backtest", {
          body: { symbol, timeframe: allowed.includes(timeframe) ? timeframe : "1h", capital, riskPct, bars, feeBps: feeBps === "" ? undefined : feeBps },
        })
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const r = data?.result;
  const cur = data?.symbol.source === "angel" ? "₹" : "";
  const money = (v: number) => `${v < 0 ? MINUS : ""}${cur}${Math.abs(v).toLocaleString(cur ? "en-IN" : "en-US", { maximumFractionDigits: 2 })}${cur ? "" : " USDT"}`;
  const pct = (v: number) => `${v >= 0 ? "+" : MINUS}${Math.abs(v).toFixed(2)}%`;
  const thisYear = new Date().getFullYear();
  const date = (t: number) => {
    const d = new Date(t);
    return d.toLocaleString([], { month: "short", day: "2-digit", ...(d.getFullYear() !== thisYear ? { year: "numeric" } : {}), hour: "2-digit", minute: "2-digit" });
  };
  const px = (v: number) => fixed(v, priceDigits(v));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Backtest"
        description="Runs TradeVisor Trend v1, the same rules as the scanner and the Pine script, on real historical candles. Includes fees, entries at the next open, and a conservative stop-first rule when one candle touches both stop and target."
      />

      <Panel as="form" onSubmit={run}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-[minmax(0,1.5fr)_repeat(5,minmax(0,1fr))_auto] xl:items-start">
          <Field label="Symbol" className="col-span-2 sm:col-span-1">
            {(p) => (
              <Select {...p} value={symbol} onChange={(e) => setSymbol(e.target.value)}>
                {WATCHLIST.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label} ({w.source === "angel" ? "NSE" : "Binance"})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Timeframe">
            {(p) => (
              <Select {...p} value={allowed.includes(timeframe) ? timeframe : "1h"} onChange={(e) => setTimeframe(e.target.value as Timeframe)}>
                {allowed.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Candles" error={errors.bars}>
            {(p) => <Input {...p} type="number" min={100} max={1500} step={100} value={bars} onChange={(e) => setBars(Number(e.target.value))} />}
          </Field>
          <Field label="Starting capital" error={errors.capital}>
            {(p) => <Input {...p} type="number" min={1} value={capital} onChange={(e) => setCapital(Number(e.target.value))} />}
          </Field>
          <Field label="Risk per trade" error={errors.riskPct}>
            {(p) => <Input {...p} type="number" min={0.1} max={10} step={0.1} value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))} suffix="%" />}
          </Field>
          <Field label="Fee per side" error={errors.feeBps}>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                max={100}
                placeholder={source === "binance" ? "5" : "3"}
                value={feeBps}
                onChange={(e) => setFeeBps(e.target.value === "" ? "" : Number(e.target.value))}
                suffix="bps"
              />
            )}
          </Field>
          <div className="col-span-2 sm:col-span-3 sm:flex sm:justify-end xl:col-span-1 xl:block xl:pt-[26px]">
            <Button type="submit" variant="primary" loading={running} disabled={invalid} icon={<Play className="size-4" />} className="w-full sm:w-auto xl:w-full">
              {running ? "Running…" : "Run backtest"}
            </Button>
          </div>
        </div>
      </Panel>

      {error && (
        <Notice tone="error" title="The backtest didn’t run" action={<Button size="sm" onClick={() => run()}>Try again</Button>}>
          {error}
        </Notice>
      )}

      {running && !r && (
        <div className="space-y-4" aria-busy>
          <Skeleton className="h-[74px] w-full rounded-lg" />
          <Skeleton className="h-80 w-full rounded-lg" />
        </div>
      )}

      {!data && !error && !running && (
        <Panel>
          <EmptyState icon={<FlaskConical className="size-6" strokeWidth={1.5} />} title="No backtest yet">
            Choose a symbol and settings, then run it. Results come from real candles every time.
          </EmptyState>
        </Panel>
      )}

      {r && data && (
        <div className={`space-y-5 ${running ? "opacity-60 transition-opacity" : ""}`}>
          <p className="text-sm text-ink-3">
            <span className="font-medium text-ink">
              {data.symbol.label}, {data.timeframe}
            </span>{" "}
            · {r.bars} candles from {date(r.from)} to {date(r.to)} · fee {data.settings.feeBps} bps per side. {data.rules}
          </p>

          <StatStrip dense>
            <Stat label="Net return" value={pct(r.netProfitPercent)} tone={r.netProfitPercent >= 0 ? "text-up" : "text-down"} hint={money(r.netProfit)} />
            <Stat label="Buy and hold" value={pct(r.buyHoldPercent)} tone="text-ink-2" />
            <Stat label="Trades" value={String(r.totalTrades)} />
            <Stat label="Win rate" value={`${r.winRate.toFixed(1)}%`} />
            <Stat label="Profit factor" value={r.profitFactor === null ? "—" : r.profitFactor.toFixed(2)} />
            <Stat label="Max drawdown" value={`${MINUS}${r.maxDrawdownPercent.toFixed(2)}%`} tone="text-down" />
            <Stat label="Sharpe (ann.)" value={r.sharpeRatio === null ? "—" : r.sharpeRatio.toFixed(2)} />
            <Stat label="Fees paid" value={money(r.feesPaid)} />
          </StatStrip>
          {r.totalTrades < 20 && (
            <Notice tone="warning">
              Only {r.totalTrades} trades, too few to judge the strategy. Load more candles or use a lower timeframe.
            </Notice>
          )}

          <Panel
            title="Equity curve"
            description={`${money(data.settings.capital)} to ${money(data.settings.capital + r.netProfit)}`}
          >
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={r.equityCurve.map((p) => ({ ...p, label: date(p.t) }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="tv-equity" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--tv-ink)" stopOpacity={0.12} />
                      <stop offset="100%" stopColor="var(--tv-ink)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--tv-grid)" vertical={false} />
                  <XAxis dataKey="label" stroke="var(--tv-ink-3)" fontSize={11} tickLine={false} axisLine={{ stroke: "var(--tv-line)" }} minTickGap={48} />
                  <YAxis
                    stroke="var(--tv-ink-3)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    domain={["auto", "auto"]}
                    width={72}
                    tickFormatter={(v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                  />
                  <Tooltip
                    cursor={{ stroke: "var(--tv-ink-3)", strokeDasharray: "2 3" }}
                    formatter={(v) => [money(Number(v)), "Equity"]}
                    contentStyle={{
                      background: "var(--tv-raised)",
                      border: "1px solid var(--tv-line)",
                      borderRadius: 6,
                      color: "var(--tv-ink)",
                      fontSize: 12,
                      boxShadow: "var(--tv-shadow-pop)",
                    }}
                    labelStyle={{ color: "var(--tv-ink-3)", marginBottom: 2 }}
                  />
                  <Area type="monotone" dataKey="equity" stroke="var(--tv-ink)" strokeWidth={1.5} fill="url(#tv-equity)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel flush title={`Trades (${r.trades.length})`} description="Newest first">
            {r.trades.length === 0 ? (
              <EmptyState compact title="No trades in this period">
                The rules didn’t trigger. Try more candles or another timeframe.
              </EmptyState>
            ) : (
              <TableWrap maxHeight="480px">
                <table className="tv-table">
                  <thead className="sticky top-0 z-[1]">
                    <tr>
                      <th className="is-num">#</th>
                      <th>Side</th>
                      <th className="is-num">Entry</th>
                      <th className="max-xl:hidden">Entry time</th>
                      <th className="is-num">Exit</th>
                      <th className="max-xl:hidden">Exit time</th>
                      <th>Exit reason</th>
                      <th className="is-num">P&amp;L{cur ? "" : " (USDT)"}</th>
                      <th className="is-num">Return</th>
                      <th className="max-xl:hidden">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...r.trades].reverse().map((t) => {
                      const win = t.outcome === "WIN";
                      return (
                        <tr key={t.tradeNumber}>
                          <td className="is-num text-ink-3">{t.tradeNumber}</td>
                          <td className={t.type === "BUY" ? "text-up" : "text-down"}>{t.type === "BUY" ? "Buy" : "Sell"}</td>
                          <td className="is-num text-ink">
                            {px(t.entryPrice)}
                            <div className="text-2xs font-normal text-ink-3 xl:hidden">{date(t.entryTime)}</div>
                          </td>
                          <td className="text-xs text-ink-3 max-xl:hidden">{date(t.entryTime)}</td>
                          <td className="is-num text-ink">
                            {px(t.exitPrice)}
                            <div className="text-2xs font-normal text-ink-3 xl:hidden">{date(t.exitTime)}</div>
                          </td>
                          <td className="text-xs text-ink-3 max-xl:hidden">{date(t.exitTime)}</td>
                          <td>{EXIT_LABEL[t.exitReason] ?? t.exitReason}</td>
                          <td className={`is-num font-medium ${win ? "text-up" : "text-down"}`}>{`${t.pnl < 0 ? MINUS : ""}${cur}${fixed(Math.abs(t.pnl), 2)}`}</td>
                          <td className={`is-num ${win ? "text-up" : "text-down"}`}>{pct(t.pnlPercent)}</td>
                          <td className="max-xl:hidden">
                            <Badge tone={win ? "up" : "down"}>{win ? "Win" : "Loss"}</Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
};
