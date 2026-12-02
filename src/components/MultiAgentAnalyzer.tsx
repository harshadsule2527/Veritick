import React, { useState } from "react";
import { ArrowRightLeft, ChartCandlestick, ScanSearch } from "lucide-react";
import { AIAnalysisResult } from "../types";
import { WATCHLIST } from "../data/watchlist";
import { api, errorMessage } from "../lib/api";
import { clock, groupNumbersInText, priceDigits } from "../lib/format";
import type { OrderPrefill } from "../App";
import { Badge, Button, EmptyState, Field, Input, KeyValues, Notice, PageHeader, Panel, Segmented, Skeleton, Spinner } from "./ui";

interface MultiAgentAnalyzerProps {
  initialTicker?: string;
  onApplySignalToChart?: (ticker: string) => void;
  onOpenOrderPad?: (prefill: OrderPrefill) => void;
}

interface MarketInfo {
  label: string;
  symbol: string;
  source: "angel" | "binance";
  tradable: boolean;
  price: number;
  currency: "INR" | "USDT";
  asOf: string;
}

const TIMEFRAMES = ["5m", "15m", "1h", "4h", "1D"] as const;

const VERDICT: Record<AIAnalysisResult["signal"], string> = {
  "STRONG BUY": "bg-up text-white",
  BUY: "bg-up-soft text-up",
  NEUTRAL: "bg-hover text-ink-2",
  SELL: "bg-down-soft text-down",
  "STRONG SELL": "bg-down text-white",
};

const verdictLabel = (s: AIAnalysisResult["signal"]) => s.charAt(0) + s.slice(1).toLowerCase();

export const MultiAgentAnalyzer: React.FC<MultiAgentAnalyzerProps> = ({ initialTicker = "BTCUSDT", onApplySignalToChart, onOpenOrderPad }) => {
  const [ticker, setTicker] = useState(initialTicker);
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>("1h");
  const [market, setMarket] = useState<MarketInfo | null>(null);
  const [levelWarnings, setLevelWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState<string>("");
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const runMultiAgentAudit = async (targetTicker = ticker) => {
    const sym = targetTicker.trim();
    if (!sym) return;
    setLoading(true);
    setRunning(sym);
    setAnalysis(null);
    setAnalysisError(null);
    setLevelWarnings([]);

    try {
      const data = await api<{ data: AIAnalysisResult; market: MarketInfo; warnings: string[] }>("/api/ai-analysis", {
        body: { ticker: sym, timeframe },
      });
      setAnalysis(data.data);
      setMarket(data.market);
      setLevelWarnings(data.warnings ?? []);
    } catch (err) {
      setAnalysisError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const money = (v: number) => {
    const d = Math.abs(v) >= 100 ? 2 : Math.abs(v) >= 1 ? 3 : 5;
    return `${market?.currency === "INR" ? "₹" : ""}${Number(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}${market?.currency === "USDT" ? " USDT" : ""}`;
  };

  const canOrder = Boolean(onOpenOrderPad && market?.tradable && analysis && analysis.signal !== "NEUTRAL" && levelWarnings.length === 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI analysis"
        description="The server loads live candles and indicators (EMA, RSI, ATR, MACD, Bollinger) and asks Gemini for a structured plan based only on that data. The current price shown is always the real one; levels that look wrong are flagged."
      />

      <Panel>
        <form
          className="flex flex-col gap-3 md:flex-row md:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            runMultiAgentAudit();
          }}
        >
          <Field label="Symbol" className="md:w-72">
            {(p) => (
              <>
                <Input
                  {...p}
                  list="tv-watchlist-symbols"
                  value={ticker}
                  onChange={(e) => setTicker(e.target.value.toUpperCase())}
                  placeholder="BTCUSDT, RELIANCE, NIFTY…"
                  autoComplete="off"
                  spellCheck={false}
                />
                <datalist id="tv-watchlist-symbols">
                  {WATCHLIST.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.label}
                    </option>
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <div>
            <p className="mb-1.5 text-xs font-medium text-ink-2">Timeframe</p>
            <Segmented label="Timeframe" value={timeframe} onChange={setTimeframe} options={TIMEFRAMES.map((t) => ({ value: t, label: t }))} />
          </div>
          <Button type="submit" variant="primary" loading={loading} disabled={!ticker.trim()} icon={<ScanSearch className="size-4" />} className="md:ml-auto">
            {loading ? "Analysing…" : "Run analysis"}
          </Button>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
          <span className="mr-1 text-xs text-ink-3">Analyse now:</span>
          {WATCHLIST.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={loading}
              onClick={() => {
                setTicker(t.id);
                runMultiAgentAudit(t.id);
              }}
              className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                ticker === t.id ? "bg-ink text-ink-inverse" : "bg-hover text-ink-2 hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Panel>

      {loading && (
        <Panel>
          <div className="flex items-center gap-2.5 text-sm text-ink-2" role="status">
            <Spinner className="size-4 text-ink-3" />
            Loading live data for {running} on {timeframe} and asking the model. This usually takes a few seconds.
          </div>
          <div className="mt-5 space-y-3">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-full max-w-2xl" />
            <Skeleton className="h-4 w-full max-w-xl" />
            <Skeleton className="mt-4 h-12 w-full" />
          </div>
        </Panel>
      )}

      {analysisError && !loading && (
        <Notice tone="error" title="The analysis didn’t complete" action={<Button size="sm" onClick={() => runMultiAgentAudit()}>Try again</Button>}>
          {analysisError}
        </Notice>
      )}

      {!analysis && !loading && !analysisError && (
        <Panel>
          <EmptyState icon={<ScanSearch className="size-6" strokeWidth={1.5} />} title="Pick a symbol to analyse">
            You’ll get a verdict, a trade plan with stop and targets, and separate technical, macro, sentiment and risk notes.
          </EmptyState>
        </Panel>
      )}

      {analysis && !loading && (
        <div className="space-y-5">
          {levelWarnings.length > 0 && (
            <Notice tone="warning" title="These levels look wrong. Don’t use them as they are.">
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {levelWarnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Notice>
          )}

          {/* Verdict and plan */}
          <section className="rounded-lg border border-line bg-surface">
            <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_260px]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-semibold text-ink">{analysis.ticker}</h2>
                  <Badge>{analysis.timeframe}</Badge>
                  <span className={`inline-flex h-6 items-center rounded px-2 text-sm font-semibold ${VERDICT[analysis.signal]}`}>{verdictLabel(analysis.signal)}</span>
                </div>
                <p className="mt-3 max-w-[72ch] text-sm leading-relaxed text-ink-2">{analysis.summary}</p>
                {market && (
                  <p className="mt-3 text-xs text-ink-3">
                    Based on live {market.source === "angel" ? "Angel One" : "Binance"} data for {market.label} at {clock(market.asOf, true)}, price {money(market.price)}. AI
                    output is analysis, not a guarantee; check the chart before trading.
                  </p>
                )}
              </div>
              <div className="lg:border-l lg:border-line lg:pl-6">
                <p className="text-xs text-ink-3">Model confidence</p>
                <p className="num mt-0.5 text-2xl font-semibold tracking-[-0.02em] text-ink">{analysis.confidenceScore}%</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-hover" aria-hidden>
                  <div className="h-full rounded-full bg-ink" style={{ width: `${Math.max(0, Math.min(100, analysis.confidenceScore))}%` }} />
                </div>
                <p className="mt-2 text-xs text-ink-3">Subjective, not a win probability.</p>
              </div>
            </div>

            <div className="border-t border-line px-5 py-5">
              <PriceLadder a={analysis} money={money} unit={market?.currency} />
            </div>

            <div className="grid border-t border-line sm:grid-cols-2 lg:grid-cols-4 [&>div]:border-line max-sm:[&>div:not(:first-child)]:border-t sm:max-lg:[&>div:nth-child(even)]:border-l sm:max-lg:[&>div:nth-child(n+3)]:border-t lg:[&>div:not(:first-child)]:border-l">
              {(
                [
                  ["Entry zone", groupNumbersInText(analysis.entryZone ?? ""), "text-ink"],
                  ["Stop loss", money(analysis.stopLoss), "text-down"],
                  ["Risk / reward", analysis.riskRewardRatio, "text-ink"],
                  ["Suggested risk", analysis.recommendedRisk, "text-ink"],
                ] as const
              ).map(([k, v, tone]) => (
                <div key={k} className="min-w-0 px-5 py-3">
                  <p className="text-xs text-ink-3">{k}</p>
                  <p className={`num mt-0.5 text-sm font-medium ${tone}`}>
                    {v}
                  </p>
                </div>
              ))}
            </div>

            {(onApplySignalToChart || canOrder) && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
                {onApplySignalToChart && (
                  <Button onClick={() => onApplySignalToChart(analysis.ticker)} icon={<ChartCandlestick className="size-4" />}>
                    Show on chart
                  </Button>
                )}
                {canOrder && market && (
                  <Button
                    variant="primary"
                    icon={<ArrowRightLeft className="size-4" />}
                    onClick={() =>
                      onOpenOrderPad!({
                        symbol: market.symbol,
                        type: analysis.signal.includes("BUY") ? "BUY" : "SELL",
                        entry: analysis.currentPrice,
                        stopLoss: analysis.stopLoss,
                        target: analysis.target2,
                      })
                    }
                  >
                    Open {market.source === "binance" ? "Binance" : "Angel One"} order ticket
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* Agent notes */}
          <div className="grid gap-5 md:grid-cols-2">
            <AgentPanel
              title="Technical"
              description="Trend, levels and momentum from the candles"
              items={[
                ["Trend", analysis.technicalAgent?.trend],
                ["Support", analysis.technicalAgent?.keySupport && groupNumbersInText(analysis.technicalAgent.keySupport)],
                ["Resistance", analysis.technicalAgent?.keyResistance && groupNumbersInText(analysis.technicalAgent.keyResistance)],
                ["RSI", analysis.technicalAgent?.rsiReading],
                ["MACD", analysis.technicalAgent?.macdSignal],
              ]}
              commentary={analysis.technicalAgent?.commentary}
            />
            <AgentPanel
              title="Macro and fundamentals"
              description="Context the model considers relevant"
              items={[
                ["Macro rating", analysis.fundamentalAgent?.macroRating],
                ["Catalyst", analysis.fundamentalAgent?.catalyst],
              ]}
              commentary={analysis.fundamentalAgent?.commentary}
            />
            <AgentPanel
              title="Sentiment"
              description="Positioning and mood"
              items={[
                ["Bias", analysis.sentimentAgent?.overallBias],
                ["Fear & greed", analysis.sentimentAgent?.fearGreedIndex != null ? `${analysis.sentimentAgent.fearGreedIndex} / 100` : "n/a"],
              ]}
              commentary={analysis.sentimentAgent?.commentary}
            />
            <AgentPanel
              title="Risk"
              description="Volatility and sizing"
              items={[
                ["Volatility", analysis.riskAgent?.volatilityLevel],
                ["Stop distance", analysis.riskAgent?.recommendedStopPipsPercent],
                ["Suggested account risk", analysis.recommendedRisk],
              ]}
              commentary={analysis.riskAgent?.commentary}
            />
          </div>
        </div>
      )}
    </div>
  );
};

const AgentPanel: React.FC<{ title: string; description: string; items: [string, React.ReactNode][]; commentary?: string }> = ({ title, description, items, commentary }) => (
  <Panel title={title} description={description}>
    <KeyValues items={items.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, v])} />
    {commentary && <p className="mt-4 border-t border-line pt-4 text-sm leading-relaxed text-ink-2">{commentary}</p>}
  </Panel>
);

/** Stop, price and targets drawn to scale, so the shape of the trade is visible at a glance. */
const PriceLadder: React.FC<{ a: AIAnalysisResult; money: (v: number) => string; unit?: "INR" | "USDT" }> = ({ a, money, unit }) => {
  const points = [
    { key: "Stop", short: "Stop", v: a.stopLoss, tone: "down" as const },
    { key: "Price", short: "Price", v: a.currentPrice, tone: "ink" as const },
    { key: "Target 1", short: "T1", v: a.target1, tone: "up" as const },
    { key: "Target 2", short: "T2", v: a.target2, tone: "up" as const },
    { key: "Target 3", short: "T3", v: a.target3, tone: "up" as const },
  ].filter((p) => Number.isFinite(p.v) && p.v > 0);
  if (points.length < 2) return null;

  const lo = Math.min(...points.map((p) => p.v));
  const hi = Math.max(...points.map((p) => p.v));
  const span = hi - lo || 1;
  const pos = (v: number) => 1 + ((v - lo) / span) * 98;
  // The outermost labels hang inwards from their tick so they never spill past the card.
  const anchor = (v: number) =>
    v === lo ? "items-start" : v === hi ? "-translate-x-full items-end" : "-translate-x-1/2 items-center";
  // Values closer than ~15% of the width would overlap, so every other crowded one drops to a second row.
  const lowered = new Set<string>();
  [...points]
    .sort((x, y) => x.v - y.v)
    .forEach((p, i, arr) => {
      if (i > 0 && pos(p.v) - pos(arr[i - 1].v) < 15 && !lowered.has(arr[i - 1].key)) lowered.add(p.key);
    });
  const bare = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: priceDigits(v), maximumFractionDigits: priceDigits(v) });
  const price = points.find((p) => p.key === "Price")?.v ?? a.currentPrice;
  const stop = a.stopLoss;
  const farTarget = Math.max(...points.filter((p) => p.tone === "up").map((p) => (a.signal.includes("SELL") ? -p.v : p.v))) * (a.signal.includes("SELL") ? -1 : 1);

  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between gap-4 text-xs text-ink-3">
        <p>Trade plan, to scale</p>
        {unit && <p className="hidden sm:block">Prices in {unit === "INR" ? "₹" : unit}</p>}
      </div>
      {/* Desktop: horizontal ladder */}
      <div className={`relative hidden sm:block ${lowered.size ? "h-[94px]" : "h-[72px]"}`} aria-hidden>
        <div className="absolute inset-x-0 top-[31px] h-2 rounded-full bg-hover" />
        {stop > 0 && (
          <div
            className="absolute top-[31px] h-2 bg-down/25"
            style={{ left: `${Math.min(pos(stop), pos(price))}%`, width: `${Math.abs(pos(price) - pos(stop))}%` }}
          />
        )}
        {Number.isFinite(farTarget) && (
          <div
            className="absolute top-[31px] h-2 bg-up/25"
            style={{ left: `${Math.min(pos(farTarget), pos(price))}%`, width: `${Math.abs(pos(farTarget) - pos(price))}%` }}
          />
        )}
        {points.map((p) => (
          <div key={p.key} className={`absolute top-0 flex flex-col ${anchor(p.v)}`} style={{ left: `${pos(p.v)}%` }}>
            <span title={p.key} className={`h-[18px] text-xs leading-[18px] ${p.tone === "ink" ? "font-medium text-ink" : "text-ink-3"}`}>{p.short}</span>
            <span
              className={`mt-1 block rounded-full ${lowered.has(p.key) ? "h-[48px]" : "h-[26px]"} ${p.tone === "ink" ? "w-[3px] bg-ink" : p.tone === "down" ? "w-0.5 bg-down" : "w-0.5 bg-up"}`}
            />
            <span className={`num mt-1 h-[18px] whitespace-nowrap text-xs font-medium leading-[18px] ${p.tone === "down" ? "text-down" : p.tone === "up" ? "text-up" : "text-ink"}`}>
              {bare(p.v)}
            </span>
          </div>
        ))}
      </div>
      {/* Mobile and screen readers: list */}
      <dl className="num grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:sr-only">
        {points.map((p) => (
          <div key={p.key} className="flex justify-between gap-2">
            <dt className="text-ink-3">{p.key}</dt>
            <dd className={`font-medium ${p.tone === "down" ? "text-down" : p.tone === "up" ? "text-up" : "text-ink"}`}>{money(p.v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
};
