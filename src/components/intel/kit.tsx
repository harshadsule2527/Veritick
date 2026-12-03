import React, { useLayoutEffect, useState } from "react";
import type { CalibrationBin } from "../../lib/intel";
import { MINUS } from "../../lib/format";
import { Badge } from "../ui";

/** Signed percentage, coloured by direction. */
export const Change: React.FC<{ v: number | null | undefined; d?: number; className?: string }> = ({ v, d = 2, className = "" }) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return <span className={`num text-ink-3 ${className}`}>—</span>;
  const tone = v > 0 ? "text-up" : v < 0 ? "text-down" : "text-ink-2";
  return (
    <span className={`num ${tone} ${className}`}>
      {v >= 0 ? "+" : MINUS}
      {Math.abs(v).toFixed(d)}%
    </span>
  );
};

/** The model's probability of an up move on a 0–100 scale, with the no-call band around 50%. */
export const ProbabilityMeter: React.FC<{ p: number | null; margin?: number; decision?: string; className?: string }> = ({ p, margin = 0.04, decision, className = "" }) => {
  const tone = decision === "LONG" ? "bg-up" : decision === "SHORT" ? "bg-down" : "bg-ink-2";
  return (
    <div className={className}>
      <div className="relative h-7">
        {/* Scale */}
        <div className="absolute inset-x-0 top-3 h-1.5 rounded-sm bg-sunken" />
        <div
          className="absolute top-3 h-1.5 bg-line-strong/70"
          style={{ left: `${(0.5 - margin) * 100}%`, width: `${margin * 200}%` }}
          title="No-call band: too close to 50% to act on"
        />
        {[0, 25, 50, 75, 100].map((t) => (
          <div key={t} className={`absolute top-2 w-px ${t === 50 ? "h-3.5 bg-ink-3" : "h-3.5 bg-line-strong"}`} style={{ left: `${t}%` }} aria-hidden />
        ))}
        {p !== null && (
          <div className="absolute top-0 -translate-x-1/2" style={{ left: `${Math.min(100, Math.max(0, p * 100))}%` }}>
            <div className={`h-7 w-[3px] rounded-sm ${tone}`} />
          </div>
        )}
      </div>
      <div className="num mt-1 flex justify-between text-2xs text-ink-3">
        <span>0% · down</span>
        <span>50%</span>
        <span>up · 100%</span>
      </div>
    </div>
  );
};

export const DecisionBadge: React.FC<{ decision: string; className?: string }> = ({ decision, className }) =>
  decision === "LONG" ? (
    <Badge tone="up" className={className}>
      Long bias
    </Badge>
  ) : decision === "SHORT" ? (
    <Badge tone="down" className={className}>
      Short bias
    </Badge>
  ) : (
    <Badge tone="outline" className={className}>
      No call
    </Badge>
  );

const TREND_TONE: Record<string, "up" | "down" | "neutral"> = {
  "Strong uptrend": "up",
  Uptrend: "up",
  Range: "neutral",
  Downtrend: "down",
  "Strong downtrend": "down",
};
const VOL_TONE: Record<string, "up" | "warn" | "neutral" | "down"> = { Calm: "neutral", Normal: "neutral", Elevated: "warn", Extreme: "down" };

export const TrendBadge: React.FC<{ trend: string }> = ({ trend }) => <Badge tone={TREND_TONE[trend] ?? "neutral"}>{trend}</Badge>;
export const VolBadge: React.FC<{ vol: string }> = ({ vol }) => <Badge tone={VOL_TONE[vol] ?? "neutral"}>{vol} vol</Badge>;

/** Width of a container, for SVG charts that draw at 1:1. */
export function useWidth<T extends HTMLElement>(initial = 600) {
  const [node, setNode] = useState<T | null>(null);
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    if (!node) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);
  return [setNode, width] as const;
}

/** Reliability diagram: predicted probability against the observed share of up moves. */
export const CalibrationChart: React.FC<{ bins: CalibrationBin[]; height?: number; caption?: React.ReactNode }> = ({ bins, height = 200, caption }) => {
  const [ref, W] = useWidth<HTMLElement>(320);
  const size = Math.min(W, height + 40);
  const pad = 28;
  const inner = size - pad - 8;
  const x = (v: number) => pad + v * inner;
  const y = (v: number) => 8 + (1 - v) * inner;
  const max = Math.max(1, ...bins.map((b) => b.count));
  const used = bins.filter((b) => b.count > 0);
  return (
    <figure ref={ref} className="w-full">
      {used.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-3">No resolved predictions to plot yet.</p>
      ) : (
        <svg width={size} height={size} className="mx-auto block" role="img" aria-label="Calibration: predicted probability against observed frequency">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} stroke="var(--tv-grid)" />
              <line x1={x(t)} x2={x(t)} y1={y(0)} y2={y(1)} stroke="var(--tv-grid)" />
              <text x={pad - 4} y={y(t) + 3} textAnchor="end" className="num fill-[var(--tv-ink-3)] text-[9px]">
                {t * 100}
              </text>
              <text x={x(t)} y={size - 2} textAnchor="middle" className="num fill-[var(--tv-ink-3)] text-[9px]">
                {t * 100}
              </text>
            </g>
          ))}
          <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="var(--tv-ink-3)" strokeDasharray="3 3" />
          <polyline fill="none" stroke="var(--tv-accent)" strokeWidth={1.5} points={used.map((b) => `${x(b.meanPredicted)},${y(b.observed)}`).join(" ")} />
          {used.map((b, i) => (
            <circle key={i} cx={x(b.meanPredicted)} cy={y(b.observed)} r={2.5 + 4 * Math.sqrt(b.count / max)} fill="var(--tv-accent)" fillOpacity={0.85}>
              <title>{`Predicted ${(b.meanPredicted * 100).toFixed(1)}% → observed ${(b.observed * 100).toFixed(1)}% (${b.count} predictions)`}</title>
            </circle>
          ))}
        </svg>
      )}
      <figcaption className="mt-2 text-center text-xs text-ink-3">{caption ?? "Predicted % up (x) against observed % up (y). Dots on the dashed line are well calibrated; size is sample count."}</figcaption>
    </figure>
  );
};

const SERIES = ["var(--tv-accent)", "var(--tv-ink)", "var(--tv-up)", "var(--tv-down)", "var(--tv-warn)", "var(--tv-ink-3)"];
export const seriesColor = (i: number) => SERIES[i % SERIES.length];

/** Equity curves on one axis, as % of starting capital. */
export const EquityChart: React.FC<{ series: { label: string; points: { t: number; equity: number }[] }[]; height?: number }> = ({ series, height = 220 }) => {
  const [ref, W] = useWidth<HTMLDivElement>(600);
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return <div ref={ref} className="py-10 text-center text-sm text-ink-3">Not enough data to draw the equity curve.</div>;
  const norm = series.map((s) => ({ ...s, pts: s.points.map((p) => ({ t: p.t, v: (p.equity / (s.points[0]?.equity || 1) - 1) * 100 })) }));
  const t0 = Math.min(...all.map((p) => p.t));
  const t1 = Math.max(...all.map((p) => p.t));
  const vs = norm.flatMap((s) => s.pts.map((p) => p.v));
  const lo = Math.min(0, ...vs);
  const hi = Math.max(0, ...vs);
  const padL = 44;
  const padR = 8;
  const padY = 10;
  const x = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
  const y = (v: number) => padY + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (height - 2 * padY - 14);
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <div ref={ref} className="relative w-full">
      <svg
        width={W}
        height={height}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          setHover(t0 + ((e.clientX - r.left - padL) / Math.max(1, W - padL - padR)) * (t1 - t0));
        }}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label="Equity curves"
      >
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="var(--tv-grid)" />
            <text x={padL - 6} y={y(v) + 3} textAnchor="end" className="num fill-[var(--tv-ink-3)] text-[10px]">
              {v.toFixed(0)}%
            </text>
          </g>
        ))}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--tv-ink-3)" strokeDasharray="2 3" />
        {norm.map((s, i) => (
          <polyline key={s.label} fill="none" stroke={seriesColor(i)} strokeWidth={1.5} points={s.pts.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} />
        ))}
        <text x={padL} y={height - 2} className="num fill-[var(--tv-ink-3)] text-[10px]">
          {new Date(t0).toLocaleDateString([], { day: "2-digit", month: "short", year: "2-digit" })}
        </text>
        <text x={W - padR} y={height - 2} textAnchor="end" className="num fill-[var(--tv-ink-3)] text-[10px]">
          {new Date(t1).toLocaleDateString([], { day: "2-digit", month: "short", year: "2-digit" })}
        </text>
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={padY} y2={height - 14} stroke="var(--tv-line-strong)" />}
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute right-2 top-2 rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs shadow-pop">
          <p className="num text-ink-3">{new Date(hover).toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" })}</p>
          {norm.map((s, i) => {
            const pt = [...s.pts].reverse().find((p) => p.t <= hover);
            return (
              <p key={s.label} className="num flex items-center gap-2">
                <span className="h-0.5 w-3" style={{ background: seriesColor(i) }} />
                <span className="text-ink-2">{s.label}</span>
                <span className="ml-auto font-medium text-ink">{pt ? `${pt.v >= 0 ? "+" : MINUS}${Math.abs(pt.v).toFixed(1)}%` : "—"}</span>
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** A thin horizontal bar for a signed value (sector returns, contributions). */
export const SignedBar: React.FC<{ v: number; max: number; className?: string }> = ({ v, max, className = "" }) => {
  const w = Math.min(50, (Math.abs(v) / Math.max(1e-9, max)) * 50);
  return (
    <div className={`relative h-2 w-full rounded-sm bg-sunken ${className}`} aria-hidden>
      <div className="absolute inset-y-0 left-1/2 w-px bg-line-strong" />
      <div className={`absolute inset-y-0 ${v >= 0 ? "bg-up/70" : "bg-down/70"}`} style={v >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
    </div>
  );
};

/** A metric with an honest caption: what it is, and what "good" looks like. */
export const Metric: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: string }> = ({ label, value, hint, tone = "text-ink" }) => (
  <div className="min-w-0">
    <p className="tv-eyebrow truncate">{label}</p>
    <p className={`num mt-0.5 text-base font-semibold ${tone}`}>{value}</p>
    {hint && <p className="mt-0.5 text-xs text-ink-3">{hint}</p>}
  </div>
);
