import { Router } from "express";
import rateLimit from "express-rate-limit";
import { callsCsv, chainExport, trackRecord, type CallStats, type RankStats, type TrackRecord, type Verdict } from "../quant/trackRecord";

/**
 * The optional public track record (PUBLIC_TRACK_RECORD=true). Read-only, unauthenticated, and
 * limited to scored records: no balances, positions, orders, broker state or pending calls. The page
 * is server-rendered HTML with no scripts, so it works under the production CSP and on any device.
 */

export const publicRouter = Router();

const limiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, message: "Too many requests. Try again in a minute." });

publicRouter.get("/track-record", limiter, (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.type("html").send(renderTrackRecord(trackRecord()));
});
publicRouter.get("/track-record.json", limiter, (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json(trackRecord());
});
publicRouter.get("/track-record.csv", limiter, (_req, res) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="veritick-scored-calls.csv"');
  res.send(callsCsv());
});
publicRouter.get("/track-record/chain.json", limiter, (_req, res) => {
  res.setHeader("Content-Disposition", 'attachment; filename="veritick-ledger-chain.json"');
  res.json(chainExport());
});

// ---------- rendering ----------

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(d)}%`);
const sgn = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}%`);
const num = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? "—" : v.toFixed(d));
const date = (v: string | number | null) => (v === null ? "—" : new Date(v).toISOString().slice(0, 10));
const dateTime = (v: string | number) => new Date(v).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const tone = (v: number | null | undefined) => (v === null || v === undefined ? "" : v > 0 ? "up" : v < 0 ? "down" : "");

function verdictCard(title: string, v: Verdict) {
  return `<div class="card verdict ${v.level}"><p class="eyebrow">${esc(title)}</p><p class="vt">${esc(v.title)}</p><p class="muted">${esc(v.detail)}</p></div>`;
}

function callTable(rec: Record<string, CallStats>, label: string) {
  const rows = Object.entries(rec);
  if (!rows.length) return "";
  return `<h3>${esc(label)}</h3><div class="scroll"><table><thead><tr><th>Group</th><th class="r">Scored calls</th><th class="r">Independent</th><th class="r">Hit rate</th><th class="r">95% interval</th><th class="r">p</th><th class="r">Net / call</th><th>Verdict</th></tr></thead><tbody>${rows
    .map(
      ([k, s]) =>
        `<tr><td>${esc(k)}</td><td class="r">${s.calls}</td><td class="r">${s.independent}</td><td class="r">${pct(s.hitRate)}</td><td class="r">${s.ci95 ? `${pct(s.ci95[0], 0)}–${pct(s.ci95[1], 0)}` : "—"}</td><td class="r">${num(s.pValue)}</td><td class="r ${tone(s.meanNetPct)}">${sgn(s.meanNetPct, 3)}</td><td>${esc(s.verdict.title)}</td></tr>`
    )
    .join("")}</tbody></table></div>`;
}

function rankTable(rec: Record<string, RankStats>) {
  const rows = Object.entries(rec);
  if (!rows.length) return `<p class="muted">No ranking snapshot has been scored yet. Each daily ranking is recorded when it is made and scored after its horizon.</p>`;
  return `<div class="scroll"><table><thead><tr><th>Universe</th><th class="r">Scored snapshots</th><th class="r">Mean rank IC</th><th class="r">t</th><th class="r">IC &gt; 0</th><th class="r">Top vs universe, net</th><th>Verdict</th></tr></thead><tbody>${rows
    .map(
      ([k, s]) =>
        `<tr><td>${esc(k)}</td><td class="r">${s.snapshots}</td><td class="r ${tone(s.meanIc)}">${num(s.meanIc)}</td><td class="r">${num(s.icT, 2)}</td><td class="r">${pct(s.icPositive, 0)}</td><td class="r ${tone(s.meanTopNetPct)}">${sgn(s.meanTopNetPct, 3)}</td><td>${esc(s.verdict.title)}</td></tr>`
    )
    .join("")}</tbody></table></div>`;
}

export function renderTrackRecord(tr: TrackRecord): string {
  const c = tr.counts;
  const chainOk = tr.chain.ok;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Veritick track record</title>
<meta name="description" content="Every prediction recorded before its outcome, scored automatically, hash-chained.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
:root{--bg:#f6f4ef;--panel:#fffdf8;--ink:#1c1b19;--ink2:#4a4741;--ink3:#7a766d;--line:#e2ddd2;--accent:#9a7b3c;--up:#1f7a4d;--down:#b2412e;--warn:#9a6a12}
@media (prefers-color-scheme:dark){:root{--bg:#141412;--panel:#1b1a18;--ink:#ecebe6;--ink2:#c4c1b8;--ink3:#8f8b82;--line:#2c2a26;--accent:#c9a45c;--up:#4fbf86;--down:#e2765f;--warn:#d9a640}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 "IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1040px;margin:0 auto;padding:32px 16px 64px}
h1{font:600 30px/1.2 "IBM Plex Serif",Georgia,serif;margin:4px 0 6px}h2{font:600 19px/1.3 "IBM Plex Serif",Georgia,serif;margin:40px 0 10px;padding-top:16px;border-top:1px solid var(--line)}h3{font-size:14px;margin:22px 0 8px;color:var(--ink2)}
.eyebrow{font:500 11px/1.4 "IBM Plex Mono",ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin:0}
.muted{color:var(--ink3);margin:4px 0 0}.lead{color:var(--ink2);max-width:46rem}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
.card{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:14px 16px;min-width:0}
.verdict .vt{font:600 18px/1.3 "IBM Plex Serif",Georgia,serif;margin:6px 0 0}.verdict.evidence{border-left:3px solid var(--up)}.verdict.worse{border-left:3px solid var(--down)}.verdict.none,.verdict.early{border-left:3px solid var(--warn)}
.fig{font:600 22px/1.2 "IBM Plex Mono",ui-monospace,monospace;margin:4px 0 0;font-variant-numeric:tabular-nums}
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:8px;background:var(--panel)}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}th{font:500 11px/1.4 "IBM Plex Mono",ui-monospace,monospace;letter-spacing:.04em;text-transform:uppercase;color:var(--ink3)}
tr:last-child td{border-bottom:0}.r{text-align:right;font-variant-numeric:tabular-nums}.up{color:var(--up)}.down{color:var(--down)}
code,.mono{font:12px/1.5 "IBM Plex Mono",ui-monospace,monospace;word-break:break-all}
.ok{color:var(--up);font-weight:600}.bad{color:var(--down);font-weight:600}
ul{padding-left:20px}li{margin:4px 0;color:var(--ink2)}a{color:var(--accent)}
footer{margin-top:48px;color:var(--ink3);font-size:13px}
</style>
</head>
<body>
<main>
<p class="eyebrow">Veritick · Evidence before conviction</p>
<h1>Track record</h1>
<p class="lead">Every prediction is written to an append-only, hash-chained ledger before its outcome exists, then scored automatically. Misses and abstentions stay in the record. Nothing on this page is backtested.</p>
<p class="muted">Recording since ${esc(date(tr.firstPrediction))} · updated ${esc(dateTime(tr.generatedAt))}</p>

<div class="grid" style="margin-top:20px">
${verdictCard("Directional calls", tr.calls.verdict)}
${verdictCard("Relative rankings", tr.rankings.overall.verdict)}
<div class="card"><p class="eyebrow">Ledger integrity</p><p class="vt ${chainOk ? "ok" : "bad"}" style="font:600 18px/1.3 'IBM Plex Serif',Georgia,serif;margin:6px 0 0">${chainOk ? "Hash chain verified" : "Integrity problem found"}</p><p class="muted">${tr.chain.entries} entries checked ${esc(dateTime(tr.chain.checkedAt))}.</p></div>
</div>

<h2>Figures</h2>
<div class="grid">
<div class="card"><p class="eyebrow">Predictions recorded</p><p class="fig">${c.predictions}</p><p class="muted">${c.resolved} scored · ${c.pending} pending</p></div>
<div class="card"><p class="eyebrow">Abstained</p><p class="fig">${pct(c.predictions ? c.noCalls / c.predictions : null, 0)}</p><p class="muted">${c.noCalls} no-calls</p></div>
<div class="card"><p class="eyebrow">Directional calls</p><p class="fig">${c.resolvedCalls}</p><p class="muted">scored of ${c.calls} · ${tr.calls.independent} independent</p></div>
<div class="card"><p class="eyebrow">Hit rate (independent)</p><p class="fig">${pct(tr.calls.hitRate)}</p><p class="muted">95% ${tr.calls.ci95 ? `${pct(tr.calls.ci95[0], 0)}–${pct(tr.calls.ci95[1], 0)}` : "—"} · p ${num(tr.calls.pValue)}</p></div>
<div class="card"><p class="eyebrow">Net return per call</p><p class="fig ${tone(tr.calls.meanNetPct)}">${sgn(tr.calls.meanNetPct, 3)}</p><p class="muted">independent calls, after costs</p></div>
<div class="card"><p class="eyebrow">Probability skill vs coin</p><p class="fig ${tone(tr.probability.skillVsCoin)}">${pct(tr.probability.skillVsCoin, 2)}</p><p class="muted">Brier ${num(tr.probability.brier, 4)} on ${tr.probability.n} scored</p></div>
</div>

<h2>Directional calls</h2>
${callTable(tr.byModel, "By model version")}
${callTable(tr.byAssetClass, "By market")}
${callTable(tr.byTimeframe, "By timeframe")}
${tr.calls.calls ? "" : `<p class="muted">No directional call has been scored yet. The engine abstains unless its own validation supports a call.</p>`}

<h2>Relative rankings</h2>
${rankTable(tr.rankings.byUniverse)}

<h2>By month</h2>
<div class="scroll"><table><thead><tr><th>Month</th><th class="r">Predictions</th><th class="r">Calls</th><th class="r">Scored calls</th><th class="r">Independent</th><th class="r">Hit rate</th><th class="r">Net / call</th></tr></thead><tbody>
${tr.monthly.map((m) => `<tr><td>${esc(m.month)}</td><td class="r">${m.predictions}</td><td class="r">${m.calls}</td><td class="r">${m.scoredCalls}</td><td class="r">${m.independent}</td><td class="r">${pct(m.hitRate)}</td><td class="r ${tone(m.netPct)}">${sgn(m.netPct, 3)}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">Nothing recorded yet.</td></tr>`}
</tbody></table></div>

<h2>Calibration</h2>
<p class="muted">When the model said “60% up”, how often did the price go up? Every scored prediction, calls and no-calls.</p>
<div class="scroll"><table><thead><tr><th>Predicted</th><th class="r">Count</th><th class="r">Mean predicted</th><th class="r">Observed up</th></tr></thead><tbody>
${tr.probability.calibration.map((b) => `<tr><td>${pct(b.lo, 0)}–${pct(b.hi, 0)}</td><td class="r">${b.count}</td><td class="r">${pct(b.meanPredicted)}</td><td class="r">${pct(b.observed)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Nothing scored yet.</td></tr>`}
</tbody></table></div>

<h2>Latest scored calls</h2>
<div class="scroll"><table><thead><tr><th>Made</th><th>Instrument</th><th>TF</th><th>Call</th><th class="r">P(up)</th><th class="r">Entry</th><th class="r">Exit</th><th class="r">Move</th><th>Result</th><th class="r">Chain #</th></tr></thead><tbody>
${tr.recentCalls.slice(0, 100).map((r) => `<tr><td>${esc(dateTime(r.barTime))}</td><td>${esc(r.instrument)}</td><td>${esc(r.timeframe)}</td><td>${esc(r.decision)}</td><td class="r">${pct(r.probability)}</td><td class="r">${esc(r.entry)}</td><td class="r">${esc(r.exit)}</td><td class="r ${tone(r.returnPct)}">${sgn(r.returnPct)}</td><td class="${r.correct ? "up" : "down"}">${r.correct ? "Right" : "Wrong"}</td><td class="r">${r.chainSeq ?? "—"}</td></tr>`).join("") || `<tr><td colspan="10" class="muted">No directional call has been scored yet.</td></tr>`}
</tbody></table></div>

<h2>Integrity</h2>
<p>Status: <span class="${chainOk ? "ok" : "bad"}">${chainOk ? "every entry verified" : "problems found"}</span>. ${tr.chain.entries} entries.</p>
${tr.chain.head ? `<p>Head: entry #${tr.chain.head.seq}, ${esc(dateTime(tr.chain.head.at))}<br><code>${esc(tr.chain.head.hash)}</code></p>` : ""}
${tr.chain.problems.length ? `<ul>${tr.chain.problems.map((p) => `<li class="bad">${esc(p)}</li>`).join("")}</ul>` : ""}
${tr.chain.backfilled && tr.chain.backfilled.rows ? `<p class="muted">${tr.chain.backfilled.rows} rows written before the chain existed were chained on ${esc(date(tr.chain.backfilled.at))}; they are only as trustworthy as the database was until then.</p>` : ""}
<p class="muted">To verify independently, download the <a href="/track-record/chain.json">chain export</a>: for each entry, payload_hash = sha256(canonical row JSON) and hash = sha256(prev_hash|kind|ref_id|payload_hash), starting from 64 zeros. Rows are revealed once scored; pending ones appear only as hashes. If you saved an earlier head hash, it must still appear in the chain at the same position. Data: <a href="/track-record.json">JSON</a> · <a href="/track-record.csv">CSV of every scored call</a>.</p>

<h2>Method</h2>
<ul>${tr.method.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>

<footer>Research, not investment advice. Past results do not predict future ones. Market data from Binance (public) and Yahoo Finance (delayed, unofficial) or Angel One.</footer>
</main>
</body>
</html>`;
}
