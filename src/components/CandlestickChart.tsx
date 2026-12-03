import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ScanSearch } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { timeframesFor, watchItem, type MarketSource, type Timeframe } from "../data/watchlist";
import { clock, fixed, MINUS } from "../lib/format";
import { Button, EmptyState, Segmented, Skeleton, Spinner, ToggleChip } from "./ui";

interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

interface CandleResponse {
  symbol: { id: string; label: string; source: MarketSource; exchange: string; assetClass: string };
  timeframe: Timeframe;
  candles: Candle[];
  formingLast: boolean;
  provider?: string;
  indicators: Record<"ema20" | "ema50" | "bbUpper" | "bbLower" | "rsi" | "macd" | "macdSignal" | "macdHist", (number | null)[]>;
  signals: { t: number; type: "BUY" | "SELL"; entry: number; stop: number; targets: number[] }[];
  strategy: string;
  asOf: string;
}

interface CandlestickChartProps {
  ticker: string; // watchlist id or any symbol the server can resolve
  timeframe: Timeframe;
  setTimeframe: (tf: Timeframe) => void;
  onAnalyzeTicker?: (ticker: string) => void;
}

const PAD_L = 4;
const PAD_R = 72;
const PAD_Y = 14;
const UP = "var(--tv-up)";
const DOWN = "var(--tv-down)";
const GRID = "var(--tv-grid)";
const AXIS = "var(--tv-ink-3)";

function heikinAshi(cs: Candle[]): Candle[] {
  const out: Candle[] = [];
  cs.forEach((c, i) => {
    const close = (c.o + c.h + c.l + c.c) / 4;
    const open = i === 0 ? (c.o + c.c) / 2 : (out[i - 1].o + out[i - 1].c) / 2;
    out.push({ ...c, o: open, c: close, h: Math.max(c.h, open, close), l: Math.min(c.l, open, close) });
  });
  return out;
}

const decimalsFor = (p: number) => (p >= 1000 ? 2 : p >= 1 ? 2 : p >= 0.01 ? 4 : 6);

/** Width of the chart area in CSS pixels, so the SVG draws at 1:1 instead of scaling text. */
function useWidth<T extends HTMLElement>() {
  const [node, setNode] = useState<T | null>(null);
  const [width, setWidth] = useState(800);
  useLayoutEffect(() => {
    if (!node) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);
  return [setNode, width] as const;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({ ticker, timeframe, setTimeframe, onAnalyzeTicker }) => {
  const [data, setData] = useState<CandleResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [chartType, setChartType] = useState<"candles" | "heikinAshi" | "line">("candles");
  const [show, setShow] = useState({ signals: true, ema: true, bands: false, rsi: true, macd: false });
  const [boxRef, W] = useWidth<HTMLDivElement>();

  const source = watchItem(ticker)?.source ?? data?.symbol.source ?? (/^(NSE|BSE|INDEX):/.test(ticker) ? "angel" : "binance");
  const allowed = timeframesFor(source);
  const tf: Timeframe = allowed.includes(timeframe) ? timeframe : "1h";

  // Only the latest request may update the chart: switching instruments quickly must never let a
  // slower, older response paint the previous instrument's candles.
  const reqSeq = useRef(0);
  const load = useCallback(async () => {
    const id = ++reqSeq.current;
    setLoading(true);
    try {
      const res = await api<CandleResponse>(`/api/market/candles?symbol=${encodeURIComponent(ticker)}&tf=${tf}&limit=120`);
      if (id !== reqSeq.current) return;
      setData(res);
      setError(null);
    } catch (err) {
      if (id === reqSeq.current) setError(errorMessage(err));
    } finally {
      if (id === reqSeq.current) setLoading(false);
    }
  }, [ticker, tf]);

  useEffect(() => {
    setData(null);
    setHover(null);
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), tf === "1m" ? 5_000 : 15_000);
    return () => clearInterval(timer);
  }, [load, tf]);

  const candles = useMemo(() => (data ? (chartType === "heikinAshi" ? heikinAshi(data.candles) : data.candles) : []), [data, chartType]);
  const label = watchItem(ticker)?.label ?? data?.symbol.label ?? ticker;

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        size="sm"
        label="Chart type"
        value={chartType}
        onChange={setChartType}
        options={[
          { value: "candles", label: "Candles" },
          { value: "heikinAshi", label: "Heikin-Ashi" },
          { value: "line", label: "Line" },
        ]}
      />
      <Segmented size="sm" label="Timeframe" value={tf} onChange={setTimeframe} options={allowed.map((t) => ({ value: t, label: t }))} />
      {onAnalyzeTicker && (
        <Button size="sm" variant="primary" icon={<ScanSearch className="size-3.5" />} onClick={() => onAnalyzeTicker(ticker)}>
          Analyse with AI
        </Button>
      )}
    </div>
  );

  // ----- Loading / error before the first candles arrive -----
  if (!data || candles.length === 0) {
    return (
      <section className="rounded-lg border border-line bg-surface" aria-busy={!error}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-4 py-4">
          <div>
            <p className="text-sm font-medium text-ink">{label}</p>
            {error ? <p className="mt-1 text-sm text-ink-3">No data</p> : <Skeleton className="mt-2 h-8 w-44" />}
          </div>
          {toolbar}
        </div>
        <div ref={boxRef} className="flex min-h-[380px] items-center justify-center">
          {error ? (
            <EmptyState title={`Couldn’t load ${label} candles`} action={<Button onClick={load}>Try again</Button>}>
              {error}
            </EmptyState>
          ) : (
            <span className="flex items-center gap-2 text-sm text-ink-3">
              <Spinner /> Loading candles…
            </span>
          )}
        </div>
      </section>
    );
  }

  const H = W < 640 ? 260 : 380;
  const ind = data.indicators;
  const n = candles.length;
  const idx = hover ?? n - 1;
  const cur = candles[idx];
  const prev = candles[idx - 1];
  const change = prev ? cur.c - prev.c : 0;
  const changePct = prev ? (change / prev.c) * 100 : 0;
  const d = decimalsFor(cur.c);
  const fmtP = (v: number) => fixed(v, d);
  const currency = data.symbol.source === "angel" ? "₹" : "";
  const last = candles[n - 1];
  const lastUp = n > 1 ? last.c >= candles[n - 2].c : true;

  const levels = candles.flatMap((c) => [c.h, c.l]);
  if (show.bands) levels.push(...(ind.bbUpper.filter((v) => v !== null) as number[]), ...(ind.bbLower.filter((v) => v !== null) as number[]));
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  const range = max - min || 1;
  const step = (W - PAD_L - PAD_R) / n;
  const x = (i: number) => PAD_L + (i + 0.5) * step;
  const y = (p: number) => PAD_Y + (1 - (p - min) / range) * (H - 2 * PAD_Y);
  const bodyW = Math.max(1.5, step * 0.62);
  const path = (vals: (number | null)[], fy: (v: number) => number) =>
    vals.reduce((acc, v, i) => (v === null ? acc : `${acc}${acc && vals[i - 1] !== null ? " L" : " M"} ${x(i).toFixed(1)} ${fy(v).toFixed(1)}`), "");
  const timeLabel = (t: number) =>
    new Date(t).toLocaleString([], tf === "1D" ? { month: "short", day: "2-digit" } : { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const signalAt = new Map(data.signals.map((s) => [s.t, s]));

  const onPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - PAD_L) / step);
    setHover(i >= 0 && i < n ? i : null);
  };

  return (
    <section className="rounded-lg border border-line bg-surface" aria-label={`${label} chart`}>
      {/* Quote header */}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 px-4 pt-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm">
            <h1 className="font-semibold text-ink">{data.symbol.label}</h1>
            <span className="text-ink-3" title={data.provider}>{data.provider ? `${data.symbol.exchange} · ${data.provider}` : data.symbol.source === "angel" ? `Angel One, ${data.symbol.exchange}` : "Binance USDT-M futures"}</span>
            {loading && <Spinner className="size-3.5 text-ink-3" />}
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
            <span className="num text-2xl font-semibold tracking-[-0.02em] text-ink">
              {currency}
              {fmtP(cur.c)}
            </span>
            <span className={`num text-sm font-medium ${change >= 0 ? "text-up" : "text-down"}`}>
              {change >= 0 ? "+" : MINUS}
              {fmtP(Math.abs(change))} ({change >= 0 ? "+" : MINUS}
              {Math.abs(changePct).toFixed(2)}%)
            </span>
          </div>
          <dl className="num mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
            <div className="flex gap-1.5">
              <dt>{hover !== null ? "Candle" : idx === n - 1 && data.formingLast ? "Forming" : "Last"}</dt>
              <dd className="text-ink-2">{timeLabel(cur.t)}</dd>
            </div>
            {(
              [
                ["Open", cur.o],
                ["High", cur.h],
                ["Low", cur.l],
                ["Close", cur.c],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex gap-1.5">
                <dt>{k}</dt>
                <dd className="text-ink-2">{fmtP(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
        {toolbar}
      </div>

      {/* Overlays */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-y border-line px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-0.5">
          <ToggleChip pressed={show.signals} onChange={(v) => setShow((s) => ({ ...s, signals: v }))} swatch={UP}>
            Strategy signals
          </ToggleChip>
          <ToggleChip pressed={show.ema} onChange={(v) => setShow((s) => ({ ...s, ema: v }))} swatch="var(--tv-series-1)">
            EMA 20 / 50
          </ToggleChip>
          <ToggleChip pressed={show.bands} onChange={(v) => setShow((s) => ({ ...s, bands: v }))} swatch="var(--tv-series-5)">
            Bollinger
          </ToggleChip>
          <ToggleChip pressed={show.rsi} onChange={(v) => setShow((s) => ({ ...s, rsi: v }))} swatch="var(--tv-series-3)">
            RSI 14
          </ToggleChip>
          <ToggleChip pressed={show.macd} onChange={(v) => setShow((s) => ({ ...s, macd: v }))} swatch="var(--tv-series-1)">
            MACD
          </ToggleChip>
        </div>
        <span className="px-1 text-xs text-ink-3">
          Updated {clock(data.asOf, true)}
          {error && <span className="text-warn"> · refresh failed: {error}</span>}
        </span>
      </div>

      <div ref={boxRef} className="relative select-none px-1 pt-2">
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block max-w-full touch-pan-y"
          onPointerMove={onPointer}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`${data.symbol.label} ${tf} price chart`}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((p) => {
            const pr = min + range * p;
            return (
              <g key={p}>
                <line x1={PAD_L} y1={y(pr)} x2={W - PAD_R} y2={y(pr)} stroke={GRID} />
                <text x={W - PAD_R + 8} y={y(pr) + 3.5} fill={AXIS} fontSize="11" className="num">
                  {fmtP(pr)}
                </text>
              </g>
            );
          })}

          {show.bands && (
            <g>
              <path d={path(ind.bbUpper, y)} fill="none" stroke="var(--tv-series-5)" strokeWidth="1" />
              <path d={path(ind.bbLower, y)} fill="none" stroke="var(--tv-series-5)" strokeWidth="1" />
            </g>
          )}
          {show.ema && (
            <g>
              <path d={path(ind.ema20, y)} fill="none" stroke="var(--tv-series-1)" strokeWidth="1.5" />
              <path d={path(ind.ema50, y)} fill="none" stroke="var(--tv-series-2)" strokeWidth="1.25" />
            </g>
          )}

          {chartType === "line" ? (
            <path d={path(candles.map((c) => c.c), y)} fill="none" stroke="var(--tv-ink)" strokeWidth="1.75" />
          ) : (
            candles.map((c, i) => {
              const color = c.c >= c.o ? UP : DOWN;
              return (
                <g key={c.t}>
                  <line x1={x(i)} y1={y(c.h)} x2={x(i)} y2={y(c.l)} stroke={color} strokeWidth="1" />
                  <rect x={x(i) - bodyW / 2} y={Math.min(y(c.o), y(c.c))} width={bodyW} height={Math.max(1, Math.abs(y(c.c) - y(c.o)))} fill={color} />
                </g>
              );
            })
          )}

          {show.signals &&
            candles.map((c, i) => {
              const s = signalAt.get(c.t);
              if (!s) return null;
              const buy = s.type === "BUY";
              const yy = buy ? y(c.l) + 12 : y(c.h) - 12;
              return (
                <g key={`s-${c.t}`}>
                  <polygon
                    points={buy ? `${x(i)},${yy - 6} ${x(i) - 5},${yy + 3} ${x(i) + 5},${yy + 3}` : `${x(i)},${yy + 6} ${x(i) - 5},${yy - 3} ${x(i) + 5},${yy - 3}`}
                    fill={buy ? UP : DOWN}
                  />
                  <text x={x(i)} y={buy ? yy + 15 : yy - 9} fill={buy ? UP : DOWN} fontSize="10" fontWeight="600" textAnchor="middle">
                    {buy ? "Buy" : "Sell"}
                  </text>
                </g>
              );
            })}

          {/* Last price marker */}
          <line x1={PAD_L} x2={W - PAD_R} y1={y(last.c)} y2={y(last.c)} stroke={lastUp ? UP : DOWN} strokeDasharray="2 3" strokeWidth="1" opacity="0.7" />
          <rect x={W - PAD_R + 2} y={y(last.c) - 9} width={PAD_R - 4} height={18} rx="3" fill={lastUp ? UP : DOWN} />
          <text x={W - PAD_R + 8} y={y(last.c) + 4} fill="#fff" fontSize="11" fontWeight="500" className="num">
            {fmtP(last.c)}
          </text>

          {hover !== null && <line x1={x(hover)} y1={PAD_Y - 6} x2={x(hover)} y2={H - PAD_Y + 6} stroke="var(--tv-ink-3)" strokeDasharray="2 3" />}
        </svg>
        <div className="num flex justify-between px-1 pb-1 text-xs text-ink-3" style={{ paddingRight: PAD_R }}>
          <span>{timeLabel(candles[0].t)}</span>
          <span className="hidden sm:inline">{timeLabel(candles[Math.floor(n / 2)].t)}</span>
          <span>{timeLabel(candles[n - 1].t)}</span>
        </div>

        {show.rsi && (
          <div className="border-t border-line pt-2">
            <div className="flex items-center justify-between px-2 text-xs">
              <span className="font-medium text-ink-2">RSI 14</span>
              <span className="num font-medium text-ink">{ind.rsi[idx]?.toFixed(1) ?? "—"}</span>
            </div>
            <svg width={W} height={64} viewBox={`0 0 ${W} 64`} className="block max-w-full" aria-hidden>
              <rect x={PAD_L} y={62 - 70 * 0.6} width={W - PAD_L - PAD_R} height={40 * 0.6} fill="var(--tv-series-3)" opacity="0.06" />
              {[30, 70].map((lvl) => (
                <g key={lvl}>
                  <line x1={PAD_L} x2={W - PAD_R} y1={62 - lvl * 0.6} y2={62 - lvl * 0.6} stroke={GRID} />
                  <text x={W - PAD_R + 8} y={62 - lvl * 0.6 + 3.5} fill={AXIS} fontSize="11" className="num">
                    {lvl}
                  </text>
                </g>
              ))}
              <path d={path(ind.rsi, (v) => 62 - v * 0.6)} fill="none" stroke="var(--tv-series-3)" strokeWidth="1.5" />
            </svg>
          </div>
        )}

        {show.macd &&
          (() => {
            const vals = [...ind.macd, ...ind.macdSignal, ...ind.macdHist].filter((v): v is number => v !== null);
            const m = Math.max(...vals.map(Math.abs), 1e-9);
            const my = (v: number) => 36 - (v / m) * 30;
            return (
              <div className="border-t border-line pt-2">
                <div className="flex items-center justify-between px-2 text-xs">
                  <span className="flex items-center gap-3 font-medium text-ink-2">
                    MACD 12 / 26 / 9
                    <span className="flex items-center gap-1.5 font-normal text-ink-3">
                      <span className="h-0.5 w-3 rounded-full bg-[var(--tv-series-1)]" /> MACD
                      <span className="ml-1.5 h-0.5 w-3 rounded-full bg-[var(--tv-series-4)]" /> Signal
                    </span>
                  </span>
                  <span className="num font-medium text-ink">{ind.macdHist[idx]?.toFixed(d) ?? "—"}</span>
                </div>
                <svg width={W} height={72} viewBox={`0 0 ${W} 72`} className="block max-w-full" aria-hidden>
                  <line x1={PAD_L} x2={W - PAD_R} y1={36} y2={36} stroke={GRID} />
                  {ind.macdHist.map((v, i) =>
                    v === null ? null : (
                      <rect key={i} x={x(i) - bodyW / 2} y={Math.min(36, my(v))} width={bodyW} height={Math.abs(my(v) - 36)} fill={v >= 0 ? UP : DOWN} opacity="0.45" />
                    )
                  )}
                  <path d={path(ind.macd, my)} fill="none" stroke="var(--tv-series-1)" strokeWidth="1.4" />
                  <path d={path(ind.macdSignal, my)} fill="none" stroke="var(--tv-series-4)" strokeWidth="1.2" />
                </svg>
              </div>
            );
          })()}
        <p className="border-t border-line px-2 py-2.5 text-xs text-ink-3">
          Signals use {data.strategy}: rule-based, drawn on closed candles only.
          {show.ema && (
            <span className="ml-3 inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded-full bg-[var(--tv-series-1)]" /> EMA 20
              <span className="ml-1.5 h-0.5 w-3 rounded-full bg-[var(--tv-series-2)]" /> EMA 50
            </span>
          )}
        </p>
      </div>
    </section>
  );
};
