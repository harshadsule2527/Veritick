import React from "react";
import { RefreshCw } from "lucide-react";
import { Badge, Button, Notice, PageHeader, Panel, Skeleton, Spinner, TableWrap } from "../components/ui";
import { Change, SignedBar, TrendBadge, VolBadge } from "../components/intel/kit";
import { compactMoney, useApi } from "../lib/intel";
import { openAnalysis, navigate } from "../lib/nav";
import { price, shortTime } from "../lib/format";
import type { RegimeReading } from "../server/quant/regime";

interface Bench {
  regime: RegimeReading;
  last: number;
  change: number;
}
interface Brief {
  id: string;
  symbol: string;
  name: string;
  last?: number;
  changePercent?: number;
  turnover?: number;
}
interface Risk {
  label: string;
  score: number;
  parts: { factor: string; score: number; detail: string }[];
}
interface OverviewBody {
  generatedAt: string;
  crypto: {
    contracts: number;
    advancers: number;
    decliners: number;
    medianChange: number;
    turnover24h: number;
    breadthAbove50: number | null;
    breadthMeasured: number;
    fundingMedian: number | null;
    fundingPositiveShare: number | null;
    btc: Bench | null;
    eth: Bench | null;
    gainers: Brief[];
    losers: Brief[];
    risk: Risk;
  };
  india: {
    session: { open: boolean; note: string; likelyHoliday: boolean };
    tracked: number;
    advancers: number;
    decliners: number;
    breadthAbove50: number | null;
    nifty: Bench | null;
    bank: Bench | null;
    vix: { last: number; changePercent: number } | null;
    sectors: { sector: string; members: number; d1: number; d5: number; d20: number }[];
    gainers: Brief[];
    losers: Brief[];
    risk: Risk;
    provider: string;
  };
  method: string[];
}

const RiskLabel: React.FC<{ risk: Risk }> = ({ risk }) => (
  <div>
    <p className={`font-serif text-2xl font-medium ${risk.label === "Risk-on" ? "text-up" : risk.label === "Risk-off" ? "text-down" : "text-ink"}`}>{risk.label}</p>
    <ul className="mt-2 space-y-1 text-xs text-ink-3">
      {risk.parts.map((p) => (
        <li key={p.factor} className="flex gap-2">
          <span className={`num w-5 shrink-0 font-medium ${p.score > 0 ? "text-up" : p.score < 0 ? "text-down" : "text-ink-3"}`}>{p.score > 0 ? "+1" : p.score < 0 ? "−1" : "0"}</span>
          <span>
            <span className="text-ink-2">{p.factor}:</span> {p.detail}
          </span>
        </li>
      ))}
      {risk.parts.length === 0 && <li>Not enough data for a reading.</li>}
    </ul>
  </div>
);

const BenchCard: React.FC<{ id: string; name: string; b: Bench | null; inr?: boolean }> = ({ id, name, b, inr }) => (
  <button type="button" onClick={() => openAnalysis(id, "1D")} className="block w-full p-4 text-left transition-colors hover:bg-sunken">
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-sm font-medium text-ink">{name}</span>
      {b ? <Change v={b.change} className="text-xs" /> : null}
    </div>
    {b ? (
      <>
        <p className="num mt-0.5 text-md font-semibold text-ink">{price(b.last, inr ? "INR" : "")}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <TrendBadge trend={b.regime.trend} />
          <VolBadge vol={b.regime.volatility} />
        </div>
        <p className="num mt-2 text-xs text-ink-3">
          ADX {b.regime.adx.toFixed(0)} · vol {b.regime.volPercentile.toFixed(0)}th pct
          {b.regime.turbulentProbability !== null ? ` · turbulent ${(b.regime.turbulentProbability * 100).toFixed(0)}%` : ""}
        </p>
      </>
    ) : (
      <p className="mt-1 text-xs text-ink-3">No daily history available.</p>
    )}
  </button>
);

const Movers: React.FC<{ title: string; items: Brief[]; inr?: boolean }> = ({ title, items, inr }) => (
  <div className="min-w-0">
    <p className="tv-eyebrow px-4 pt-3">{title}</p>
    <ul className="mt-1">
      {items.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => openAnalysis(m.id)} className="flex w-full items-center gap-3 px-4 py-1.5 text-left text-sm hover:bg-sunken">
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{m.symbol}</span>
            <span className="num text-xs text-ink-3">{m.last !== undefined ? price(m.last, inr ? "INR" : "") : ""}</span>
            <Change v={m.changePercent} className="w-16 text-right text-xs" />
          </button>
        </li>
      ))}
      {items.length === 0 && <li className="px-4 py-2 text-xs text-ink-3">No data.</li>}
    </ul>
  </div>
);

const Figure: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode }> = ({ label, value, hint }) => (
  <div className="min-w-0">
    <p className="tv-eyebrow">{label}</p>
    <p className="num mt-0.5 text-base font-semibold text-ink">{value}</p>
    {hint && <p className="text-xs text-ink-3">{hint}</p>}
  </div>
);

export const Overview: React.FC = () => {
  const { data, error, loading, reload } = useApi<OverviewBody>("/api/overview", { pollMs: 120_000 });
  const c = data?.crypto;
  const n = data?.india;
  const maxSector = Math.max(0.5, ...(n?.sectors ?? []).map((s) => Math.abs(s.d20)));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Market regime"
        title="Overview"
        description="Trend, volatility, breadth and rotation for crypto and Indian markets, with the rules behind every label. Click any instrument to open its analysis."
        actions={
          <Button variant="secondary" size="sm" onClick={reload} loading={loading} icon={<RefreshCw className="size-3.5" />}>
            {data ? `Updated ${shortTime(data.generatedAt)}` : "Refresh"}
          </Button>
        }
      />
      {error && <Notice tone="error" title="Could not build the overview">{error}</Notice>}
      {!data && !error && (
        <Panel>
          <div className="flex items-center gap-3 text-sm text-ink-3">
            <Spinner /> Reading benchmarks and breadth across both markets. The first load takes a few seconds.
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        </Panel>
      )}

      {c && n && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* Crypto */}
          <section className="space-y-4" aria-labelledby="ov-crypto">
            <div className="flex items-baseline justify-between">
              <h2 id="ov-crypto" className="text-sm font-semibold text-ink">
                Crypto · Binance USD-M perpetuals
              </h2>
              <button type="button" className="text-xs text-ink-3 underline-offset-2 hover:text-ink hover:underline" onClick={() => navigate("markets", { m: "crypto" })}>
                All {c.contracts} contracts
              </button>
            </div>
            <Panel flush>
              <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <div className="bg-surface p-4">
                  <p className="tv-eyebrow">Reading</p>
                  <RiskLabel risk={c.risk} />
                </div>
                <div className="bg-surface">
                  <BenchCard id="BINANCE:BTCUSDT" name="Bitcoin" b={c.btc} />
                </div>
                <div className="bg-surface">
                  <BenchCard id="BINANCE:ETHUSDT" name="Ether" b={c.eth} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 border-t border-line p-4 sm:grid-cols-4">
                <Figure label="Advancing" value={`${c.advancers} / ${c.advancers + c.decliners}`} hint={<Change v={c.medianChange} className="text-xs" />} />
                <Figure label="Above 50-day" value={c.breadthAbove50 === null ? "—" : `${c.breadthAbove50.toFixed(0)}%`} hint={`of ${c.breadthMeasured} most liquid`} />
                <Figure label="24h volume" value={compactMoney(c.turnover24h, "USDT")} hint="all contracts" />
                <Figure
                  label="Funding (median)"
                  value={c.fundingMedian === null ? "—" : `${(c.fundingMedian * 100).toFixed(4)}%`}
                  hint={c.fundingPositiveShare === null ? undefined : `${c.fundingPositiveShare.toFixed(0)}% of liquid contracts positive`}
                />
              </div>
              <div className="grid border-t border-line pb-2 sm:grid-cols-2 sm:divide-x sm:divide-line">
                <Movers title="Top gainers (≥ $10M volume)" items={c.gainers} />
                <Movers title="Top losers" items={c.losers} />
              </div>
            </Panel>
          </section>

          {/* India */}
          <section className="space-y-4" aria-labelledby="ov-india">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="ov-india" className="flex items-center gap-2 text-sm font-semibold text-ink">
                India · NSE
                <Badge tone={n.session.open && !n.session.likelyHoliday ? "up" : "neutral"} dot>
                  {n.session.likelyHoliday ? "Likely holiday" : n.session.open ? "Open" : "Closed"}
                </Badge>
              </h2>
              <button type="button" className="text-xs text-ink-3 underline-offset-2 hover:text-ink hover:underline" onClick={() => navigate("markets", { m: "nse" })}>
                All NSE equities
              </button>
            </div>
            <Panel flush>
              <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <div className="bg-surface p-4">
                  <p className="tv-eyebrow">Reading</p>
                  <RiskLabel risk={n.risk} />
                </div>
                <div className="bg-surface">
                  <BenchCard id="INDEX:NIFTY 50" name="NIFTY 50" b={n.nifty} inr />
                </div>
                <div className="bg-surface">
                  <BenchCard id="INDEX:NIFTY BANK" name="NIFTY BANK" b={n.bank} inr />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 border-t border-line p-4 sm:grid-cols-4">
                <Figure label="Advancing" value={`${n.advancers} / ${n.advancers + n.decliners}`} hint={`of ${n.tracked} NIFTY 500 quoted`} />
                <Figure label="Above 50-day" value={n.breadthAbove50 === null ? "—" : `${n.breadthAbove50.toFixed(0)}%`} hint="NIFTY 500 members" />
                <Figure label="India VIX" value={n.vix ? n.vix.last.toFixed(2) : "—"} hint={n.vix ? <Change v={n.vix.changePercent} className="text-xs" /> : undefined} />
                <Figure label="Session" value={n.session.open ? "09:15–15:30" : "Closed"} hint={n.session.likelyHoliday ? "No NSE prints for 30 min" : n.session.note} />
              </div>
              <div className="grid border-t border-line pb-2 sm:grid-cols-2 sm:divide-x sm:divide-line">
                <Movers title="Top gainers (NIFTY 500)" items={n.gainers} inr />
                <Movers title="Top losers" items={n.losers} inr />
              </div>
            </Panel>
          </section>
        </div>
      )}

      {n && n.sectors.length > 0 && (
        <Panel title="Sector rotation" description="Equal-weighted average return of NIFTY 500 members in each sector, sorted by the 20-day move." flush>
          <TableWrap>
            <table className="tv-table w-full">
              <thead>
                <tr>
                  <th>Sector</th>
                  <th className="text-right">Members</th>
                  <th className="text-right">Day</th>
                  <th className="text-right">5 days</th>
                  <th className="text-right">20 days</th>
                  <th className="hidden w-[28%] md:table-cell" aria-label="20-day bar" />
                </tr>
              </thead>
              <tbody>
                {n.sectors.map((s) => (
                  <tr key={s.sector} className="cursor-pointer" onClick={() => navigate("markets", { m: "nse" })}>
                    <td className="font-medium text-ink">{s.sector}</td>
                    <td className="num text-right">{s.members}</td>
                    <td className="text-right">
                      <Change v={s.d1} />
                    </td>
                    <td className="text-right">
                      <Change v={s.d5} />
                    </td>
                    <td className="text-right">
                      <Change v={s.d20} />
                    </td>
                    <td className="hidden md:table-cell">
                      <SignedBar v={s.d20} max={maxSector} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      )}

      {data && (
        <section className="rounded-lg border border-line bg-sunken px-4 py-3">
          <p className="tv-eyebrow">How these labels are computed</p>
          <ul className="mt-1.5 space-y-1 text-xs text-ink-3">
            {data.method.map((m, k) => (
              <li key={k}>{m}</li>
            ))}
            <li>{n?.provider}.</li>
          </ul>
        </section>
      )}
    </div>
  );
};
