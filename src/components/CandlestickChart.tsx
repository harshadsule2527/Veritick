import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, RefreshCw, Zap } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { timeframesFor, watchItem, type MarketSource, type Timeframe } from "../data/watchlist";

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

const W = 800;
const H = 320;
const PAD_L = 8;
const PAD_R = 70;
const PAD_Y = 16;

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

export const CandlestickChart: React.FC<CandlestickChartProps> = ({ ticker, timeframe, setTimeframe, onAnalyzeTicker }) => {
  const [data, setData] = useState<CandleResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [chartType, setChartType] = useState<"candles" | "heikinAshi" | "line">("candles");
  const [show, setShow] = useState({ signals: true, ema: true, bands: false, rsi: true, macd: false });

  const source = watchItem(ticker)?.source ?? data?.symbol.source ?? "binance";
  const allowed = timeframesFor(source);
  const tf: Timeframe = allowed.includes(timeframe) ? timeframe : "1h";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<CandleResponse>(`/api/market/candles?symbol=${encodeURIComponent(ticker)}&tf=${tf}&limit=120`);
      setData(res);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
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

  if (!data) {
    return (
      <div className="bg-[#0e121b] border border-gray-800 rounded-2xl p-6 min-h-[420px] flex items-center justify-center text-sm">
        {error ? (
          <div className="flex items-start gap-3 text-amber-200 max-w-lg">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">No chart data for {watchItem(ticker)?.label ?? ticker}</p>
              <p className="text-xs text-amber-200/80 mt-1">{error}</p>
              <button onClick={load} className="mt-3 text-xs text-emerald-400 hover:underline cursor-pointer">
                Try again
              </button>
            </div>
          </div>
        ) : (
          <span className="flex items-center gap-2 text-gray-400">
            <RefreshCw className="w-4 h-4 animate-spin" /> Loading live candles…
          </span>
        )}
      </div>
    );
  }

  const ind = data.indicators;
  const n = candles.length;
  const idx = hover ?? n - 1;
  const cur = candles[idx];
  const prev = candles[idx - 1];
  const change = prev ? ((cur.c - prev.c) / prev.c) * 100 : 0;
  const d = decimalsFor(cur.c);
  const fmtP = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
  const currency = data.symbol.source === "angel" ? "₹" : "";

  const levels = candles.flatMap((c) => [c.h, c.l]);
  if (show.bands) levels.push(...(ind.bbUpper.filter((v) => v !== null) as number[]), ...(ind.bbLower.filter((v) => v !== null) as number[]));
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  const range = max - min || 1;
  const x = (i: number) => PAD_L + (i + 0.5) * ((W - PAD_L - PAD_R) / n);
  const y = (p: number) => PAD_Y + (1 - (p - min) / range) * (H - 2 * PAD_Y);
  const bodyW = Math.max(1.5, ((W - PAD_L - PAD_R) / n) * 0.65);
  const path = (vals: (number | null)[], fy: (v: number) => number) =>
    vals.reduce((acc, v, i) => (v === null ? acc : `${acc}${acc && vals[i - 1] !== null ? " L" : " M"} ${x(i)} ${fy(v)}`), "");
  const timeLabel = (t: number) =>
    new Date(t).toLocaleString([], tf === "1D" ? { month: "short", day: "2-digit" } : { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const signalAt = new Map(data.signals.map((s) => [s.t, s]));

  const Toggle = ({ k, label, tone }: { k: keyof typeof show; label: string; tone: string }) => (
    <button
      onClick={() => setShow((s) => ({ ...s, [k]: !s[k] }))}
      aria-pressed={show[k]}
      className={`px-2.5 py-1 rounded-md border text-xs cursor-pointer ${show[k] ? tone : "bg-gray-900 border-gray-800 text-gray-400"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="bg-[#0e121b] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
      <div className="bg-[#0b0e14] px-4 py-3 border-b border-gray-800/80 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg font-black text-white font-mono">{data.symbol.label}</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-gray-800 text-gray-300">
              {data.symbol.source === "angel" ? `Angel One · ${data.symbol.exchange}` : "Binance futures"}
            </span>
            {loading && <RefreshCw className="w-3.5 h-3.5 text-gray-500 animate-spin" />}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-gray-300 mt-0.5">
            <span className="text-gray-500">{timeLabel(cur.t)}</span>
            <span>O <strong className="text-white">{fmtP(cur.o)}</strong></span>
            <span>H <strong className="text-emerald-400">{fmtP(cur.h)}</strong></span>
            <span>L <strong className="text-rose-400">{fmtP(cur.l)}</strong></span>
            <span>C <strong className="text-white">{currency}{fmtP(cur.c)}</strong></span>
            <span className={change >= 0 ? "text-emerald-400" : "text-rose-400"}>
              {change >= 0 ? "+" : ""}
              {change.toFixed(2)}%
            </span>
            {idx === n - 1 && data.formingLast && <span className="text-[10px] text-gray-500">(candle forming)</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-gray-900 border border-gray-800 rounded-lg p-1 flex items-center gap-1 text-xs">
            {(["candles", "heikinAshi", "line"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setChartType(t)}
                className={`px-2 py-1 rounded cursor-pointer ${chartType === t ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-400 hover:text-white"}`}
              >
                {t === "candles" ? "Candles" : t === "heikinAshi" ? "Heikin-Ashi" : "Line"}
              </button>
            ))}
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-lg p-1 flex items-center gap-1 text-xs font-mono">
            {allowed.map((t) => (
              <button
                key={t}
                onClick={() => setTimeframe(t)}
                className={`px-2 py-1 rounded cursor-pointer ${tf === t ? "bg-blue-600 text-white font-bold" : "text-gray-400 hover:text-white"}`}
              >
                {t}
              </button>
            ))}
          </div>
          {onAnalyzeTicker && (
            <button
              onClick={() => onAnalyzeTicker(ticker)}
              className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-gray-950 font-black px-3 py-1.5 rounded-lg text-xs cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" /> AI analysis
            </button>
          )}
        </div>
      </div>

      <div className="bg-[#0a0d13] border-b border-gray-800/60 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Toggle k="signals" label="Strategy signals" tone="bg-emerald-950/60 border-emerald-500/50 text-emerald-300" />
          <Toggle k="ema" label="EMA 20 / 50" tone="bg-blue-950/60 border-blue-500/50 text-blue-300" />
          <Toggle k="bands" label="Bollinger" tone="bg-purple-950/60 border-purple-500/50 text-purple-300" />
          <Toggle k="rsi" label="RSI 14" tone="bg-amber-950/60 border-amber-500/50 text-amber-300" />
          <Toggle k="macd" label="MACD" tone="bg-cyan-950/60 border-cyan-500/50 text-cyan-300" />
        </div>
        <span className="text-[11px] font-mono text-gray-500">
          Updated {new Date(data.asOf).toLocaleTimeString()} {error && <span className="text-amber-300">· refresh failed: {error}</span>}
        </span>
      </div>

      <div className="relative p-2 bg-[#090b10]">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" onMouseLeave={() => setHover(null)} role="img" aria-label={`${data.symbol.label} ${tf} price chart`}>
          {[0, 0.25, 0.5, 0.75, 1].map((p) => {
            const price = min + range * p;
            return (
              <g key={p}>
                <line x1={PAD_L} y1={y(price)} x2={W - PAD_R} y2={y(price)} stroke="#1f293d" strokeDasharray="4 4" />
                <text x={W - PAD_R + 4} y={y(price) + 3} fill="#6b7280" fontSize="10" fontFamily="monospace">
                  {fmtP(price)}
                </text>
              </g>
            );
          })}

          {show.bands && (
            <g opacity="0.7">
              <path d={path(ind.bbUpper, y)} fill="none" stroke="#a855f7" strokeWidth="1" />
              <path d={path(ind.bbLower, y)} fill="none" stroke="#a855f7" strokeWidth="1" />
            </g>
          )}
          {show.ema && (
            <g>
              <path d={path(ind.ema20, y)} fill="none" stroke="#10b981" strokeWidth="1.6" />
              <path d={path(ind.ema50, y)} fill="none" stroke="#3b82f6" strokeWidth="1.4" strokeDasharray="4 3" />
            </g>
          )}

          {chartType === "line" ? (
            <path d={path(candles.map((c) => c.c), y)} fill="none" stroke="#10b981" strokeWidth="2" />
          ) : (
            candles.map((c, i) => {
              const up = c.c >= c.o;
              const color = up ? "#10b981" : "#f43f5e";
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
              const yy = buy ? y(c.l) + 14 : y(c.h) - 14;
              return (
                <g key={`s-${c.t}`}>
                  <polygon
                    points={buy ? `${x(i)},${yy - 8} ${x(i) - 6},${yy + 2} ${x(i) + 6},${yy + 2}` : `${x(i)},${yy + 8} ${x(i) - 6},${yy - 2} ${x(i) + 6},${yy - 2}`}
                    fill={buy ? "#10b981" : "#f43f5e"}
                  />
                  <text x={x(i)} y={buy ? yy + 14 : yy - 8} fill={buy ? "#10b981" : "#f43f5e"} fontSize="9" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
                    {s.type}
                  </text>
                </g>
              );
            })}

          {hover !== null && <line x1={x(hover)} y1={PAD_Y} x2={x(hover)} y2={H - PAD_Y} stroke="#4b5563" strokeDasharray="2 3" />}

          {/* Hover targets */}
          {candles.map((c, i) => (
            <rect
              key={`h-${c.t}`}
              x={x(i) - (W - PAD_L - PAD_R) / n / 2}
              y={0}
              width={(W - PAD_L - PAD_R) / n}
              height={H}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          ))}
        </svg>
        <div className="flex justify-between text-[10px] font-mono text-gray-500 px-2">
          <span>{timeLabel(candles[0].t)}</span>
          <span>{timeLabel(candles[Math.floor(n / 2)].t)}</span>
          <span>{timeLabel(candles[n - 1].t)}</span>
        </div>

        {show.rsi && (
          <div className="mt-2 pt-2 border-t border-gray-800 p-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-gray-400 mb-1">
              <span className="text-amber-400 font-bold">RSI 14</span>
              <span>
                <strong className="text-white">{ind.rsi[idx]?.toFixed(1) ?? "—"}</strong>
              </span>
            </div>
            <svg viewBox={`0 0 ${W} 60`} className="w-full h-14">
              {[30, 70].map((lvl) => (
                <line key={lvl} x1={PAD_L} x2={W - PAD_R} y1={60 - lvl * 0.6} y2={60 - lvl * 0.6} stroke="#eab308" strokeDasharray="3 3" opacity="0.35" />
              ))}
              <path d={path(ind.rsi, (v) => 60 - v * 0.6)} fill="none" stroke="#eab308" strokeWidth="1.5" />
            </svg>
          </div>
        )}

        {show.macd && (() => {
          const vals = [...ind.macd, ...ind.macdSignal, ...ind.macdHist].filter((v): v is number => v !== null);
          const m = Math.max(...vals.map(Math.abs), 1e-9);
          const my = (v: number) => 35 - (v / m) * 30;
          return (
            <div className="mt-2 pt-2 border-t border-gray-800 p-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-gray-400 mb-1">
                <span className="text-cyan-400 font-bold">MACD 12/26/9</span>
                <span>
                  <strong className="text-white">{ind.macdHist[idx]?.toFixed(d) ?? "—"}</strong>
                </span>
              </div>
              <svg viewBox={`0 0 ${W} 70`} className="w-full h-16">
                <line x1={PAD_L} x2={W - PAD_R} y1={35} y2={35} stroke="#374151" />
                {ind.macdHist.map((v, i) =>
                  v === null ? null : <rect key={i} x={x(i) - bodyW / 2} y={Math.min(35, my(v))} width={bodyW} height={Math.abs(my(v) - 35)} fill={v >= 0 ? "#10b98188" : "#f43f5e88"} />
                )}
                <path d={path(ind.macd, my)} fill="none" stroke="#22d3ee" strokeWidth="1.4" />
                <path d={path(ind.macdSignal, my)} fill="none" stroke="#f59e0b" strokeWidth="1.2" />
              </svg>
            </div>
          );
        })()}
        <p className="text-[10px] text-gray-500 px-2 pt-1">Signals: {data.strategy} (rule-based, shown on closed candles only).</p>
      </div>
    </div>
  );
};
