# Deploying TradeVisor AI

One small Linux server with a **fixed public IP** in India, running Docker. Caddy in front
handles HTTPS automatically. Expect about an hour the first time.

> **Why a fixed IP:** under SEBI's 2025 rules for retail algo trading, brokers only accept API
> orders from a static IP registered with them, and Angel One enforces this for SmartAPI.
> Binance also lets you lock an API key to one IP, which you should do. Confirm Angel One's current
> requirements in their SmartAPI developer portal before going live.

---

## 1. Create the server

Any provider works. A simple choice is **AWS Lightsail, Mumbai (ap-south-1)**:

1. Create an instance: Linux, **Ubuntu 24.04 LTS**, the 2 GB RAM plan.
2. Networking → **Create static IP** → attach it to the instance. Note the IP.
3. Instance firewall (Networking tab): allow **TCP 80** and **TCP 443** from anywhere, and restrict
   **TCP 22 (SSH)** to your own IP.

(EC2 alternative: t4g.small or t3.small in ap-south-1 with an Elastic IP and a security group with the
same three rules.)

## 2. Point a domain at it

Create a DNS **A record**, for example `trade.yourdomain.com` → the static IP. Wait until
`nslookup trade.yourdomain.com` returns the IP. Caddy needs this to get the HTTPS certificate.

## 3. Register the IP with your brokers

- **Angel One:** SmartAPI developer portal → your app → set the static IP to the server's IP.
- **Binance:** API Management → edit the key → *Restrict access to trusted IPs only* → add the IP.
  Keep **Enable Withdrawals off**. Enable *Futures*.
- **Binance testnet** keys come from <https://testnet.binancefuture.com> (no IP restriction needed).

## 4. Install Docker

SSH in, then:

```bash
sudo apt-get update && sudo apt-get -y upgrade
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
sudo apt-get -y install unattended-upgrades git
sudo timedatectl set-timezone Asia/Kolkata   # optional; the app works in IST regardless
```

## 5. Get the code and configure it

```bash
sudo mkdir -p /opt/tradevisor-ai && sudo chown $USER /opt/tradevisor-ai
git clone https://github.com/<you>/tradevisor-ai.git /opt/tradevisor-ai   # private repo: use a deploy key or `gh auth login`
cd /opt/tradevisor-ai
cp .env.example .env
chmod 600 .env
```

Fill in `.env` (see the comments in the file). The essentials:

| Setting | Value |
|---|---|
| `APP_PASSWORD_HASH` | output of `npm run hash-password` (run it on your laptop and paste the line) |
| `SESSION_SECRET` | 32+ random characters: `openssl rand -base64 48` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | your key; a model name your key can use |
| `BINANCE_TESTNET_API_KEY/SECRET` | for the first round of testing |
| `ANGEL_CLIENT_CODE`, `ANGEL_API_KEY`, `ANGEL_PIN` | from Angel One |
| `ANGEL_TOTP_SECRET` | optional, for automatic daily sign-in |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | for alerts |
| `LIVE_TRADING_ENABLED` | **keep `false`** until the checks in step 7 pass |
| Risk limits (`MAX_*`) | start small |

`NODE_ENV`, `TRUST_PROXY`, `DATA_DIR` and `INSTRUMENT_CACHE_DIR` are set by `docker-compose.yml`.

## 6. Start it

```bash
DOMAIN=trade.yourdomain.com docker compose up -d --build
docker compose logs -f app          # wait for "server.started"
```

The image build runs the typecheck and the test suite and stops if either fails. Then open
`https://trade.yourdomain.com` and sign in.

To avoid typing `DOMAIN` each time, put `DOMAIN=trade.yourdomain.com` in a file named `.env` next to
`docker-compose.yml`. It's the same `.env`; Compose reads `DOMAIN` from it.

## 7. Checks before real money

1. **Health:** `curl https://trade.yourdomain.com/healthz` returns `{"ok":true,...}`.
2. **Alerts:** Broker Hub → *Send test alert* → a message arrives in Telegram.
3. **Angel One:** connect (or let auto-login do it). The header shows NSE quotes and the NIFTY chart loads.
4. **Binance testnet:** switch to *Testnet*, place a small MARKET order with a stop-loss and a take-profit.
   On testnet.binancefuture.com, confirm the position **and both conditional orders**. Then close it from
   TradeVisor and confirm the conditional orders were cancelled.
5. **Kill switch:** turn it on, restart (`docker compose restart app`), and confirm it's still on. Turn it off.
6. Only then set `LIVE_TRADING_ENABLED=true`, run `docker compose up -d`, switch to *LIVE*, and place one
   minimum-size order with a stop-loss on each broker. Check them in the brokers' own apps.

## Day to day

| Task | Command |
|---|---|
| Logs | `docker compose logs -f app` |
| Update to the latest code | `git pull && docker compose up -d --build` |
| Restart | `docker compose restart app` |
| Stop everything | `docker compose down` (data is kept in the `tradevisor-data` volume) |
| Back up the database | `./deploy/backup.sh` |

After every restart the trading mode is back to **Paper**. The kill switch, order history, audit trail
and today's Angel One session are restored.

**Backups:** add a daily cron job and copy the backup folder off the server now and then:

```bash
crontab -e
15 2 * * * cd /opt/tradevisor-ai && ./deploy/backup.sh >> /var/log/tradevisor-backup.log 2>&1
```

(Create the folder first: `sudo mkdir -p /var/backups/tradevisor && sudo chown $USER /var/backups/tradevisor`.)

## Security notes

- Only ports 80 and 443 are public; SSH is limited to your IP. Use SSH keys, not passwords.
- `.env` holds every secret: keep it `chmod 600`, never commit it, and keep an offline copy.
  Rotating `SESSION_SECRET` signs you out and invalidates the stored Angel One session.
- If you suspect a leak: turn on the kill switch, then revoke the Binance and Angel One keys in their apps.
