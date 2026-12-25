# Veritick

*Evidence before conviction.*

[![CI](https://github.com/harshadsule2527/Veritick/actions/workflows/ci.yml/badge.svg)](https://github.com/harshadsule2527/Veritick/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Veritick is a self-hosted trading and market research console for a single owner.
Explore Binance USDT-M perpetuals and Indian equities and indices, compare
strategies, and track predictions against later market outcomes. Start in paper
mode and connect Binance Futures or Angel One when needed.

> **Trading risk** — Veritick provides research tools, not investment advice.
> Live orders use real money. Backtests and model scores cannot guarantee future
> returns. Protective orders and emergency exits can fail.

(Formerly "TradeVisor AI". Internal identifiers such as the package name, the `tradevisor.sqlite` file, the
`x-tradevisor-client` header and the credential-sealing key derivation are unchanged on purpose.)

## Quick start (local)

Use Git and Node.js 24 with npm, matching the CI and Docker environments.
For a new checkout, run the following commands.

```bash
git clone https://github.com/harshadsule2527/Veritick.git
cd Veritick
npm ci
cp .env.example .env
npm run hash-password
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

1. Choose an owner password of at least 12 characters. Replace the blank
   `APP_PASSWORD_HASH` line in `.env` with the line printed by the password tool.
2. Paste the random string from the last command into `SESSION_SECRET`.
   Set `HOST=127.0.0.1` for local-only access. Keep `.env` private.
3. Run `npm run dev`, open [localhost:3000](http://localhost:3000) and sign in
   with the password you chose. Leave live trading disabled for paper testing.

## How it works

The React interface calls an Express server that handles authentication,
market data, analysis and broker requests. The server stores orders and the
prediction ledger in SQLite. Gemini is optional and provides explanations.
See the [intelligence layer](#intelligence-layer) for the models and data sources.

## Deploying

See **[docs/DEPLOY.md](docs/DEPLOY.md)**: Docker Compose with Caddy (automatic HTTPS) on a static-IP server in Mumbai,
broker IP allow-listing, a pre-live checklist, backups and updates.

## Production build

```bash
npm run build
npm start                        # serves dist/ and the API on PORT; always runs in production mode
```

Run it behind HTTPS (Caddy or nginx) with `TRUST_PROXY=true`. Session cookies are Secure-only in production,
so sign-in will not work over plain HTTP.

## Trading modes

| Mode | Binance | Angel One |
|---|---|---|
| **Paper** (default on every start) | Paper book with real Binance mark prices | Paper book at the price you enter |
| **Testnet** | Binance futures testnet, testnet keys | Paper (Angel One has no sandbox) |
| **Live** | Binance mainnet, real money | Your Angel One account, real money |

- The mode lives on the server. Every order carries the mode the UI expected; if they differ the order is rejected.
- Live mode is impossible unless `LIVE_TRADING_ENABLED=true`, and every live order from the UI needs a confirmation.
- Broker errors are reported as errors. Nothing ever falls back to a simulated fill.

## Safety controls

- **Risk limits** (`MAX_*` in `.env`): per-order value, leverage, and daily loss (realized + unrealized, from 00:00 IST).
  If today's loss cannot be checked, the order is blocked.
- **Stop-losses** (`REQUIRE_STOP_LOSS=true` by default): every order sent to a real broker needs one.
  - Binance: after a MARKET entry fills, a close-position STOP_MARKET (and optional TAKE_PROFIT_MARKET) is placed via
    Binance's algo-order endpoint. If Binance rejects the stop-loss, Veritick attempts a market close.
  - Angel One: once the entry is confirmed filled, a STOPLOSS_LIMIT exit is placed (limit `ANGEL_SL_LIMIT_BUFFER_PCT`
    beyond the trigger). If it is rejected, Veritick attempts a market exit. This flow has no take-profit order.
  - If an emergency exit fails, the position can remain open. Check the broker directly.
- **Exchange rules**: Binance step size, tick size and minimum order value, and Angel One lot size and tick size, are checked
  before anything is sent. The Angel One instrument list downloads once a day into `INSTRUMENT_CACHE_DIR`.
- **Kill switch** on the Broker Hub: blocks all new orders. Closing and square-off stay allowed.
- **Webhooks** (`/api/webhooks/binance`, `/api/webhooks/angelone`) are off by default. Enabling them requires `WEBHOOK_TRADING_ENABLED=true` and a `WEBHOOK_SECRET` of at least 24 characters.

## Intelligence layer

| Area | What it does | Code |
| --- | --- | --- |
| Instrument registry | Discovers all trading Binance USDT perpetuals (exchangeInfo + 24h tickers + funding, optional CoinGecko market caps) and all NSE equities (NSE `EQUITY_L.csv`), BSE listings (Angel One scrip master, linked to NSE by symbol/ISIN), NIFTY index membership (niftyindices.com) and the main NSE/BSE indices. Ids look like `BINANCE:BTCUSDT`, `NSE:RELIANCE`, `BSE:RELIANCE`, `INDEX:NIFTY 50`. | `src/server/registry/` |
| Indian data without a broker session | Yahoo Finance chart/spark (delayed, unofficial; always labelled as such). Angel One data is used when a session exists. | `src/server/providers/yahoo.ts` |
| Prediction engine | 20 point-in-time features → L2 logistic regression → expanding walk-forward (5 folds, purge + embargo) → conditional Platt calibration → exact per-feature log-odds attribution → abstention gates (skill, history, freshness, liquidity, volatility, signal strength, edge vs. costs). Outputs LONG / SHORT / NO_CALL with the reasons. | `src/server/quant/` |
| Relative ranking | One pooled model per universe (crypto top 30/60, NIFTY 50, NEXT 50, BANK, IT) and timeframe: features rank-transformed across instruments on each bar, label = beat the universe median over the horizon, walk-forward over bars with a 2H purge. Reports rank IC (overlap-adjusted t-stat), bucket spreads, and top-bucket and long-short portfolios after costs. Shown as "no demonstrated edge" unless IC, recent IC and net returns all pass. Crypto universes are chosen point in time (top 30/60 by trailing turnover on each bar) from a pool of today's most traded contracts plus every contract Binance has delisted (history fetched at ≤ 1 request / 300 ms, cached). NIFTY universes still use today's membership, so their history carries survivorship bias. `GET /api/rank`. | `src/server/quant/ranking.ts` |
| Regime | EMA/ADX/efficiency-ratio trend regime, ATR-percentile volatility regime, 2-state Gaussian HMM turbulence probability. | `src/server/quant/regime.ts` |
| Ledger | Every prediction shown or produced by the shadow scheduler (every 15 min, crypto top 12 + India core, 1h and 1D) is written once per bar to SQLite tables protected by no-update/no-delete triggers, and scored when its horizon passes. | `src/server/quant/ledger.ts`, `shadow.ts` |
| Track record | Performance → Track record. Predictions, their outcomes, daily ranking snapshots (crypto top 30/60 and NIFTY 50, recorded by the shadow scheduler) and their outcomes are linked in a SHA-256 hash chain (`ledger_chain`): each entry hashes the row's canonical JSON and the previous entry, so any edit, insertion or deletion is detected on verification. Rows from before the chain existed are chained once at startup and marked as such. Verdicts use only non-overlapping calls (exact binomial test, Wilson interval, net of round-trip costs) and need 30 of them; rankings are judged on rank IC and top bucket vs. the universe after turnover costs. Exports: chain JSON (payloads revealed only for scored rows) and scored calls CSV. Publish the head hash somewhere outside the app now and then; the chain alone only proves consistency within one database file. | `src/server/quant/chain.ts`, `trackRecord.ts`, `rankLedger.ts` |
| Strategy lab | Up to six variants (trend, breakout, mean reversion, validated model) on identical candles with next-open fills, slippage, fees and approximate Indian statutory charges; per-regime breakdown. | `src/server/quant/lab.ts` |
| Scanner and overview | Breakouts, squeezes, regimes and optional model probabilities across universes; market regime dashboard with breadth, funding, VIX and sector rotation, with the rules printed. | `src/server/quant/scanner.ts`, `overview.ts` |
| AI | Gemini only narrates the engine's report (`/api/ai-research`) or answers chat with the report and live data as context. It cannot change the decision; numbers it writes that are not in the report are flagged. | `src/server/routes/ai.ts` |

Not modelled: news and sentiment (no licensed, timestamped feed; would add look-ahead risk), order book depth
and open interest history, corporate actions beyond Yahoo's split adjustment, and the official NSE holiday
calendar (a data-driven "likely holiday" check is used instead).

Set `SHADOW_PREDICTIONS=false` to turn off the shadow scheduler.

Set `PUBLIC_TRACK_RECORD=true` to serve a read-only, script-free copy of the track record without sign-in at
`/track-record` (plus `/track-record.json`, `/track-record.csv` and `/track-record/chain.json`, rate-limited,
`noindex`). It contains scored predictions and rankings, statistics and the chain; pending calls appear only as
hashes, and balances, positions, orders and broker state are never included. Scored rows show whether a
prediction came from the shadow schedule or from the owner opening that instrument. Off by default.

## Market data, signals and AI

- **Charts and quotes** use public Binance futures data and Angel One for NSE/BSE
  with an active session. Some Indian data can fall back to delayed Yahoo quotes.
  Indicators include EMA 20/50, Bollinger, RSI 14, MACD and Heikin-Ashi.
- **Veritick Trend v1** is the single rule-based strategy behind the scanner, the backtester and the PineScript:
  EMA20/EMA50 cross with an RSI filter, 1.5× ATR stop, targets at 1R/2R/3R. Code: `src/server/strategy.ts`.
- **Backtester** runs it on up to 1,500 real candles with fees, next-open entries, and stop-first when a candle hits both levels.
- **AI research notes** narrate the prediction engine's report; the engine's decision always stands. Set `GEMINI_MODEL`
  to a model your key can use.
- **Angel One auto-login**: set `ANGEL_PIN` and `ANGEL_TOTP_SECRET` and the server signs in each trading day by itself.

## Known gaps

- Binance: One-way position mode only (Hedge Mode is refused). Stop-loss/take-profit need a MARKET entry.
- Angel One: the stop-loss is skipped (with a warning) if the entry is not confirmed filled within 8 seconds.
  No 4-hour candles (Angel One's API has none). NSE holidays are not checked in the market-status badge.

## Operations

- **Database** (`DATA_DIR`, SQLite): every order, a one-year audit trail of events, the kill switch, sign-outs and the
  encrypted Angel One session. The kill switch and today's session survive restarts; the trading mode always restarts in Paper.
- **Alerts** (Telegram, optional): emergencies (stop-loss rejected, emergency close failed, server errors), kill switch,
  daily-loss blocks, failed sign-ins, Angel One auto-login failures, and live orders. Configure `TELEGRAM_*` in `.env`.
- **Health check**: `GET /healthz`. **Logs**: one JSON line per event on stdout.
- Paper-trading positions are kept in memory and reset on restart (paper order history is kept).

## Contributing and security

See [Contributing](CONTRIBUTING.md) for tests and pull requests.
Follow the [security policy](SECURITY.md) to report vulnerabilities privately.

## License

Veritick is distributed under the [MIT License](LICENSE). Third-party dependencies,
market data and broker services have their own terms.
