# TradeVisor AI

Private trading console for one owner: Binance USDT-M Futures and Angel One (NSE/BSE/NFO), with
Gemini-powered market commentary.

## Quick start (local)

Needs Node.js 20.19+ (Node 24 LTS recommended; Node 20 is end-of-life). The Docker image uses Node 24.

```bash
npm install
cp .env.example .env
npm run hash-password            # paste the output into .env as APP_PASSWORD_HASH
# set SESSION_SECRET in .env (32+ random characters)
npm run dev                      # http://localhost:3000
npm test                         # order-flow tests against mocked brokers
```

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
    Binance's algo-order endpoint. If Binance rejects the stop-loss, the position is closed at market immediately.
  - Angel One: once the entry is confirmed filled, a STOPLOSS_LIMIT exit is placed (limit `ANGEL_SL_LIMIT_BUFFER_PCT`
    beyond the trigger). If it is rejected, the position is exited at market. No take-profit, because Angel One has no OCO.
- **Exchange rules**: Binance step size, tick size and minimum order value, and Angel One lot size and tick size, are checked
  before anything is sent. The Angel One instrument list downloads once a day into `INSTRUMENT_CACHE_DIR`.
- **Kill switch** on the Broker Hub: blocks all new orders. Closing and square-off stay allowed.
- **Webhooks** (`/api/webhooks/binance`, `/api/webhooks/angelone`) are off by default and need `WEBHOOK_SECRET`.

## Market data, signals and AI

- **Charts and quotes** use real candles: Binance futures (public, always available) and Angel One for NSE/BSE
  (needs today's Angel One session). Indicators: EMA 20/50, Bollinger, RSI 14, MACD, Heikin-Ashi.
- **TradeVisor Trend v1** is the single rule-based strategy behind the scanner, the backtester and the PineScript:
  EMA20/EMA50 cross with an RSI filter, 1.5× ATR stop, targets at 1R/2R/3R. Code: `src/server/strategy.ts`.
- **Backtester** runs it on up to 1,500 real candles with fees, next-open entries, and stop-first when a candle hits both levels.
- **AI analysis** refuses to run without live data. Gemini gets the candles and indicators, the shown price is always the real one,
  and levels on the wrong side or >30% away are flagged. Set `GEMINI_MODEL` to a model your key can use.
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
