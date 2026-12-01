# TradeVisor AI

Private trading console for one owner: Binance USDT-M Futures and Angel One (NSE/BSE/NFO), with
Gemini-powered market commentary.

## Quick start (local)

```bash
npm install
cp .env.example .env
npm run hash-password            # paste the output into .env as APP_PASSWORD_HASH
# set SESSION_SECRET in .env (32+ random characters)
npm run dev                      # http://localhost:3000
```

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
- **Kill switch** on the Broker Hub: blocks all new orders. Closing and square-off stay allowed.
- **Webhooks** (`/api/webhooks/binance`, `/api/webhooks/angelone`) are off by default and need `WEBHOOK_SECRET`.

## Known gaps (Phase 2+)

- Angel One live orders need the instrument token typed in; automatic lookup is not built yet.
- Stop-loss / take-profit are not placed on the broker.
- Binance quantities are not rounded to exchange step sizes (Binance rejects bad precision).
- Charts, signals, backtester and calendar use demo data. AI analysis is not given live prices.
- Kill switch, order log and Angel One session are in memory and reset on restart.
