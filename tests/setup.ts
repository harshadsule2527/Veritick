import os from "os";
import path from "path";

// Config is read once at import time, so the test environment must be set before any server module loads.
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_PASSWORD_HASH: "scrypt:16384:8:1:dGVzdHNhbHQ:dGVzdGhhc2g",
  SESSION_SECRET: "test-session-secret-at-least-32-characters-long",
  LIVE_TRADING_ENABLED: "true",
  REQUIRE_STOP_LOSS: "true",
  BINANCE_API_KEY: "test-mainnet-key",
  BINANCE_API_SECRET: "test-mainnet-secret",
  BINANCE_TESTNET_API_KEY: "test-testnet-key",
  BINANCE_TESTNET_API_SECRET: "test-testnet-secret",
  ANGEL_CLIENT_CODE: "T12345",
  ANGEL_API_KEY: "test-angel-key",
  ANGEL_PIN: "1234",
  MAX_ORDER_NOTIONAL_USDT: "1000",
  MAX_ORDER_NOTIONAL_INR: "100000",
  MAX_LEVERAGE: "5",
  MAX_DAILY_LOSS_USDT: "100",
  MAX_DAILY_LOSS_INR: "10000",
  INSTRUMENT_CACHE_DIR: path.join(os.tmpdir(), "tradevisor-test-cache"),
});
