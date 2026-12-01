import React, { useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BarChart2, CheckCircle, Play, RefreshCw, TrendingUp, XCircle } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { WATCHLIST, timeframesFor, watchItem, type Timeframe } from "../data/watchlist";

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

const field = "w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-semibold focus:outline-none focus:border-emerald-500";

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

  const run = async () => {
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
  const money = (v: number) =>
    `${v < 0 ? "−" : ""}${cur}${Math.abs(v).toLocaleString(cur ? "en-IN" : "en-US", { maximumFractionDigits: 2 })}${cur ? "" : " USDT"}`;
  const pct = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}%`;
  const date = (t: number) => new Date(t).toLocaleString([], { year: "2-digit", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const px = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: v >= 100 ? 2 : 5 });

  return (
    <div className="space-y-6">
      <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-800 pb-4">
          <div>
            <h3 className="text-xl font-black text-white flex items-center gap-2">
              <BarChart2 className="w-5 h-5 text-emerald-400" /> Strategy backtester
            </h3>
            <p className="text-xs text-gray-400 mt-0.5 max-w-3xl">
              Runs TradeVisor Trend v1 (the same rules as the scanner and the PineScript) on real historical candles from Binance or Angel One,
              with fees, entries at the next open and a conservative stop-first rule when a candle touches both stop and target.
            </p>
          </div>
          <button
            onClick={run}
            disabled={running}
            className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-90 text-gray-950 font-black px-5 py-2.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {running ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {running ? "Running…" : "Run backtest"}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs font-mono">
          <label className="block">
            <span className="text-gray-400 block mb-1 font-sans">Symbol</span>
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className={field}>
              {WATCHLIST.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label} ({w.source === "angel" ? "NSE" : "Binance"})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-gray-400 block mb-1 font-sans">Timeframe</span>
            <select value={allowed.includes(timeframe) ? timeframe : "1h"} onChange={(e) => setTimeframe(e.target.value as Timeframe)} className={field}>
              {allowed.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-gray-400 block mb-1 font-sans">Candles</span>
            <input type="number" min={100} max={1500} step={100} value={bars} onChange={(e) => setBars(Number(e.target.value))} className={field} />
          </label>
          <label className="block">
            <span className="text-gray-400 block mb-1 font-sans">Starting capital</span>
            <input type="number" min={1} value={capital} onChange={(e) => setCapital(Number(e.target.value))} className={field} />
          </label>
          <label className="block">
            <span className="text-gray-400 block mb-1 font-sans">Risk per trade (%)</span>
            <input type="number" min={0.1} max={10} step={0.1} value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))} className={field} />
          </label>
          <label className="block">
            <span className="text-gray-400 block mb-1 font-sans">Fee per side (bps)</span>
            <input
              type="number"
              min={0}
              max={100}
              placeholder={source === "binance" ? "5" : "3"}
              value={feeBps}
              onChange={(e) => setFeeBps(e.target.value === "" ? "" : Number(e.target.value))}
              className={field}
            />
          </label>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 text-xs text-rose-200 bg-rose-500/10 border border-rose-500/40 rounded-2xl p-4">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {!data && !error && !running && (
        <p className="text-xs text-gray-500 text-center py-8">Pick a symbol and run a backtest. Results come from real candles every time.</p>
      )}

      {r && data && (
        <>
          <p className="text-[11px] text-gray-400">
            {data.symbol.label} · {data.timeframe} · {r.bars} candles from {date(r.from)} to {date(r.to)} · fee {data.settings.feeBps} bps per side ·{" "}
            {data.rules}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 font-mono">
            {[
              ["Net return", pct(r.netProfitPercent), r.netProfitPercent >= 0 ? "text-emerald-400" : "text-rose-400"],
              ["Buy & hold", pct(r.buyHoldPercent), "text-gray-300"],
              ["Trades", String(r.totalTrades), "text-white"],
              ["Win rate", `${r.winRate.toFixed(1)}%`, "text-white"],
              ["Profit factor", r.profitFactor === null ? "—" : r.profitFactor.toFixed(2), "text-blue-400"],
              ["Max drawdown", `−${r.maxDrawdownPercent.toFixed(2)}%`, "text-rose-400"],
              ["Sharpe (ann.)", r.sharpeRatio === null ? "—" : r.sharpeRatio.toFixed(2), "text-purple-400"],
              ["Fees paid", money(r.feesPaid), "text-amber-300"],
            ].map(([label, value, tone]) => (
              <div key={label} className="bg-[#0e121b] border border-gray-800 p-3 rounded-xl">
                <span className="text-[11px] text-gray-400 block font-sans">{label}</span>
                <strong className={`text-lg font-black ${tone}`}>{value}</strong>
              </div>
            ))}
          </div>
          {r.totalTrades < 20 && (
            <p className="text-xs text-amber-200">Only {r.totalTrades} trades: too few to judge the strategy. Load more candles or a lower timeframe.</p>
          )}

          <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-2xl space-y-3">
            <h4 className="text-sm font-bold text-white flex items-center gap-2 border-b border-gray-800 pb-3">
              <TrendingUp className="w-4 h-4 text-emerald-400" /> Equity curve ({money(data.settings.capital)} → {money(data.settings.capital + r.netProfit)})
            </h4>
            <div className="h-72 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={r.equityCurve.map((p) => ({ ...p, label: date(p.t) }))}>
                  <defs>
                    <linearGradient id="colorEquity" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f293d" />
                  <XAxis dataKey="label" stroke="#6b7280" fontSize={10} fontFamily="monospace" minTickGap={40} />
                  <YAxis stroke="#6b7280" fontSize={10} fontFamily="monospace" domain={["auto", "auto"]} />
                  <Tooltip contentStyle={{ backgroundColor: "#0b0e14", borderColor: "#374151", borderRadius: 12, color: "#fff", fontSize: 12 }} />
                  <Area type="monotone" dataKey="equity" stroke="#10b981" strokeWidth={2} fill="url(#colorEquity)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#0e121b] border border-gray-800 rounded-2xl p-6 shadow-xl space-y-4">
            <h4 className="text-sm font-bold text-white border-b border-gray-800 pb-3">Trades ({r.trades.length})</h4>
            {r.trades.length === 0 ? (
              <p className="text-xs text-gray-500">No trades in this period.</p>
            ) : (
              <div className="overflow-x-auto max-h-[480px]">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="sticky top-0 bg-[#0e121b]">
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px]">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Side</th>
                      <th className="py-2.5 px-3">Entry</th>
                      <th className="py-2.5 px-3">Exit</th>
                      <th className="py-2.5 px-3">Exit reason</th>
                      <th className="py-2.5 px-3">P&amp;L</th>
                      <th className="py-2.5 px-3">Return</th>
                      <th className="py-2.5 px-3">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60 text-gray-300">
                    {[...r.trades].reverse().map((t) => {
                      const win = t.outcome === "WIN";
                      return (
                        <tr key={t.tradeNumber}>
                          <td className="py-2 px-3 text-white">{t.tradeNumber}</td>
                          <td className={`py-2 px-3 font-bold ${t.type === "BUY" ? "text-emerald-400" : "text-rose-400"}`}>{t.type}</td>
                          <td className="py-2 px-3">
                            {px(t.entryPrice)} <span className="text-gray-500">{date(t.entryTime)}</span>
                          </td>
                          <td className="py-2 px-3">
                            {px(t.exitPrice)} <span className="text-gray-500">{date(t.exitTime)}</span>
                          </td>
                          <td className="py-2 px-3 text-gray-400">{t.exitReason}</td>
                          <td className={`py-2 px-3 font-bold ${win ? "text-emerald-400" : "text-rose-400"}`}>{money(t.pnl)}</td>
                          <td className={`py-2 px-3 ${win ? "text-emerald-400" : "text-rose-400"}`}>{pct(t.pnlPercent)}</td>
                          <td className="py-2 px-3">
                            <span className={`flex items-center gap-1 font-bold ${win ? "text-emerald-400" : "text-rose-400"}`}>
                              {win ? <CheckCircle className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                              {t.outcome}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
