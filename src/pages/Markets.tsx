import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Star } from "lucide-react";
import { Badge, Button, EmptyState, Input, Notice, PageHeader, Panel, Select, Skeleton, StatusDot, TableWrap, Tabs, useToast } from "../components/ui";
import { Change } from "../components/intel/kit";
import { errorMessage } from "../lib/api";
import { compactMoney, useApi, type RegistryInstrument, type RegistryPage } from "../lib/intel";
import { inAnyWatchlist, toggleInWatchlist, useWatchlists } from "../lib/watchlists";
import { navigate, openAnalysis } from "../lib/nav";
import { price, shortTime } from "../lib/format";

type MarketTab = "crypto" | "nse" | "bse" | "indices";

const TAB_QUERY: Record<MarketTab, string> = {
  crypto: "assetClass=crypto",
  nse: "assetClass=equity&venue=NSE",
  bse: "assetClass=equity&venue=BSE",
  indices: "assetClass=index",
};

const SORTS: Record<MarketTab, { value: string; label: string }[]> = {
  crypto: [
    { value: "turnover", label: "24h volume" },
    { value: "change", label: "24h change" },
    { value: "marketCap", label: "Market cap" },
    { value: "name", label: "Symbol" },
  ],
  nse: [
    { value: "turnover", label: "Traded value" },
    { value: "change", label: "Day change" },
    { value: "change20d", label: "20-day change" },
    { value: "volatility", label: "Volatility (20d)" },
    { value: "name", label: "Symbol" },
  ],
  bse: [
    { value: "turnover", label: "Traded value" },
    { value: "change", label: "Day change" },
    { value: "change20d", label: "20-day change" },
    { value: "name", label: "Symbol" },
  ],
  indices: [
    { value: "change", label: "Day change" },
    { value: "change20d", label: "20-day change" },
    { value: "name", label: "Name" },
  ],
};

const PAGE = 50;

function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export const Markets: React.FC<{ params: URLSearchParams }> = ({ params }) => {
  const tab = (["crypto", "nse", "bse", "indices"].includes(params.get("m") ?? "") ? params.get("m") : "crypto") as MarketTab;
  const [q, setQ] = useState(params.get("q") ?? "");
  const [tag, setTag] = useState(params.get("tag") ?? "");
  const [sector, setSector] = useState("");
  const [sort, setSort] = useState("turnover");
  const [dir, setDir] = useState<"desc" | "asc">("desc");
  const [liquidOnly, setLiquidOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  const dq = useDebounced(q);
  const lists = useWatchlists();
  const toast = useToast();

  // Reset filters that do not apply to the new tab.
  useEffect(() => {
    setTag(params.get("tag") ?? "");
    setSector("");
    setSort(tab === "indices" ? "change" : "turnover");
    setOffset(0);
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setOffset(0), [dq, tag, sector, sort, dir, liquidOnly]);

  const minTurnover = liquidOnly ? (tab === "crypto" ? 10_000_000 : 100_000_000) : 0;
  const path = `/api/registry?${TAB_QUERY[tab]}&limit=${PAGE}&offset=${offset}&sort=${sort}&dir=${dir}${dq ? `&q=${encodeURIComponent(dq)}` : ""}${tag ? `&tag=${encodeURIComponent(tag)}` : ""}${
    sector ? `&sector=${encodeURIComponent(sector)}` : ""
  }${minTurnover ? `&minTurnover=${minTurnover}` : ""}`;
  const { data, error, loading } = useApi<RegistryPage>(path, { pollMs: tab === "crypto" ? 30_000 : 120_000 });

  const setTab = (m: MarketTab) => navigate("markets", { m }, { replace: true });
  const toggle = async (i: RegistryInstrument) => {
    try {
      const added = await toggleInWatchlist(i.id);
      toast(added ? `Added ${i.symbol}` : `Removed ${i.symbol}`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const tags = useMemo(() => (data?.facets.tags ?? []).filter((t) => t.count >= 2).slice(0, 60), [data]);
  const isCrypto = tab === "crypto";
  const isIndia = !isCrypto;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Discovery"
        title="Markets"
        description="Every Binance USDT perpetual, every NSE and BSE equity, and the main Indian indices, discovered from the exchanges' own listings. Nothing here is a fixed list."
      />

      <Tabs
        label="Market"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "crypto", label: "Crypto" },
          { value: "nse", label: "NSE" },
          { value: "bse", label: "BSE" },
          { value: "indices", label: "Indices" },
        ]}
        trailing={data && <span className="num text-xs text-ink-3">{data.total.toLocaleString("en-IN")} instruments</span>}
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={isCrypto ? "Search BTC, SOL, PEPE…" : "Search symbol, company or ISIN"} className="pl-8" aria-label="Search this market" />
        </div>
        {tab !== "indices" && (
          <div className="w-full sm:w-56">
            <Select value={tag} onChange={(e) => setTag(e.target.value)} aria-label={isCrypto ? "Category" : "Index membership"}>
              <option value="">{isCrypto ? "All categories" : "All listed"}</option>
              {tags.map((t) => (
                <option key={t.tag} value={t.tag}>
                  {t.tag} ({t.count})
                </option>
              ))}
            </Select>
          </div>
        )}
        {isIndia && tab !== "indices" && (data?.facets.sectors.length ?? 0) > 0 && (
          <div className="w-full sm:w-56">
            <Select value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Sector">
              <option value="">All sectors</option>
              {data!.facets.sectors.map((s) => (
                <option key={s.sector} value={s.sector}>
                  {s.sector} ({s.count})
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by" className="sm:w-44">
            {SORTS[tab].map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
          <Button variant="secondary" onClick={() => setDir(dir === "desc" ? "asc" : "desc")} aria-label={`Sort ${dir === "desc" ? "ascending" : "descending"}`}>
            {dir === "desc" ? "High → low" : "Low → high"}
          </Button>
        </div>
        {tab !== "indices" && (
          <label className="flex h-9 items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={liquidOnly} onChange={(e) => setLiquidOnly(e.target.checked)} className="size-3.5 accent-[var(--tv-ink)]" />
            Liquid only ({isCrypto ? "≥ $10M" : "≥ ₹10 Cr"})
          </label>
        )}
      </div>

      {error && <Notice tone="error" title="Could not load this market">{error}</Notice>}

      <Panel flush>
        <TableWrap>
          <table className="tv-table w-full">
            <thead>
              <tr>
                <th className="w-8" aria-label="Watch" />
                <th>Instrument</th>
                <th className="text-right">Last</th>
                <th className="text-right">{isCrypto ? "24h" : "Day"}</th>
                {isIndia && <th className="hidden text-right md:table-cell">5d</th>}
                <th className="hidden text-right md:table-cell">{isCrypto ? "24h volume" : "20d"}</th>
                {isCrypto && <th className="hidden text-right lg:table-cell">Market cap</th>}
                {isCrypto && <th className="hidden text-right lg:table-cell">Funding</th>}
                {isIndia && tab !== "indices" && <th className="hidden text-right lg:table-cell">Traded value</th>}
                {isIndia && <th className="hidden text-right xl:table-cell">Vol (20d, ann.)</th>}
                <th className="hidden xl:table-cell">Tags</th>
              </tr>
            </thead>
            <tbody>
              {!data &&
                Array.from({ length: 10 }, (_, k) => (
                  <tr key={k}>
                    <td colSpan={9}>
                      <Skeleton className="h-4 w-full" />
                    </td>
                  </tr>
                ))}
              {data?.items.map((i) => {
                const watched = inAnyWatchlist(lists, i.id);
                return (
                  <tr key={i.id} className="cursor-pointer" onClick={() => openAnalysis(i.id)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <button type="button" onClick={() => toggle(i)} aria-label={watched ? `Remove ${i.symbol} from watchlist` : `Add ${i.symbol} to watchlist`} aria-pressed={watched} className="-m-1 rounded p-1 text-ink-3 hover:text-ink">
                        <Star className={`size-3.5 ${watched ? "fill-accent text-accent" : ""}`} />
                      </button>
                    </td>
                    <td className="max-w-[260px]">
                      <a href={`#/analysis?i=${encodeURIComponent(i.id)}`} onClick={(e) => e.preventDefault()} className="block truncate font-medium text-ink">
                        {i.symbol}
                        {i.multiplier && i.multiplier > 1 ? <span className="ml-1.5 text-2xs font-normal text-ink-3">×{i.multiplier.toLocaleString()}</span> : null}
                      </a>
                      <span className="block truncate text-xs text-ink-3">{i.name}</span>
                    </td>
                    <td className="num text-right text-ink">{i.metrics.last !== undefined ? price(i.metrics.last, i.currency === "INR" ? "INR" : "") : "—"}</td>
                    <td className="text-right">
                      <Change v={i.metrics.changePercent} />
                    </td>
                    {isIndia && (
                      <td className="hidden text-right md:table-cell">
                        <Change v={i.metrics.change5d} />
                      </td>
                    )}
                    <td className="num hidden text-right md:table-cell">{isCrypto ? compactMoney(i.metrics.turnover, "USDT") : <Change v={i.metrics.change20d} />}</td>
                    {isCrypto && (
                      <td className="num hidden text-right lg:table-cell">
                        {i.metrics.marketCap ? (
                          <>
                            {compactMoney(i.metrics.marketCap, "USDT")}
                            {i.metrics.marketCapRank && <span className="ml-1.5 text-2xs text-ink-3">#{i.metrics.marketCapRank}</span>}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    )}
                    {isCrypto && (
                      <td className={`num hidden text-right lg:table-cell ${(i.metrics.fundingRate ?? 0) > 0 ? "text-up" : (i.metrics.fundingRate ?? 0) < 0 ? "text-down" : ""}`}>
                        {i.metrics.fundingRate !== undefined ? `${(i.metrics.fundingRate * 100).toFixed(4)}%` : "—"}
                      </td>
                    )}
                    {isIndia && tab !== "indices" && <td className="num hidden text-right lg:table-cell">{compactMoney(i.metrics.turnover, "INR")}</td>}
                    {isIndia && <td className="num hidden text-right xl:table-cell">{i.metrics.volatility20d !== undefined ? `${i.metrics.volatility20d.toFixed(0)}%` : "—"}</td>}
                    <td className="hidden max-w-[220px] xl:table-cell">
                      <span className="flex gap-1 overflow-hidden">
                        {i.tags.slice(0, 3).map((t) => (
                          <Badge key={t} tone={t === "BSE only" ? "warn" : "neutral"}>
                            {t}
                          </Badge>
                        ))}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
        {data && data.items.length === 0 && <EmptyState compact title="Nothing matches these filters">Clear the search or pick another category.</EmptyState>}
        {data && data.total > PAGE && (
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-xs text-ink-3">
            <span className="num">
              {offset + 1}–{Math.min(offset + PAGE, data.total)} of {data.total.toLocaleString("en-IN")}
            </span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE))} icon={<ChevronLeft className="size-3.5" />}>
                Previous
              </Button>
              <Button size="sm" variant="ghost" disabled={offset + PAGE >= data.total || loading} onClick={() => setOffset(offset + PAGE)}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </span>
          </div>
        )}
      </Panel>

      {data && data.sources.length > 0 && (
        <section aria-label="Data sources" className="grid gap-x-6 gap-y-2 text-xs text-ink-3 sm:grid-cols-2">
          {data.sources.map((s) => (
            <p key={s.name} className="flex items-start gap-2">
              <StatusDot on={s.status !== "unavailable"} tone={s.status === "ok" ? "up" : "warn"} className="mt-1" />
              <span>
                <span className="font-medium text-ink-2">{s.name}</span> · {s.detail}
                {s.asOf ? ` · ${shortTime(s.asOf)}` : ""}
              </span>
            </p>
          ))}
        </section>
      )}
      {isIndia && <p className="text-xs text-ink-3">Indian quotes come from Yahoo Finance (delayed, unofficial) unless an Angel One session is connected. Quotes are fetched for the rows on screen.</p>}
    </div>
  );
};
