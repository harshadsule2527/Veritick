import dotenv from "dotenv";
import { z } from "zod";

// .env.local wins over .env (dotenv does not override keys that are already set).
dotenv.config({ path: [".env.local", ".env"], quiet: true });

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optionalString = z.preprocess(emptyToUndefined, z.string().trim().min(1).optional());
const bool = (def: boolean) =>
  z.preprocess(emptyToUndefined, z.enum(["true", "false"]).default(def ? "true" : "false")).transform((v) => v === "true");
const positiveNumber = (def: number) => z.preprocess(emptyToUndefined, z.coerce.number().positive().default(def));

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    HOST: z.string().default("0.0.0.0"),
    PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(3000)),
    TRUST_PROXY: bool(false),
    COOKIE_SECURE: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional()),

    // Owner login
    APP_PASSWORD_HASH: z
      .string({ error: "APP_PASSWORD_HASH is required. Generate it with: npm run hash-password" })
      .regex(/^scrypt:\d+:\d+:\d+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/, "APP_PASSWORD_HASH must come from: npm run hash-password"),
    SESSION_SECRET: z
      .string({ error: "SESSION_SECRET is required (at least 32 random characters)." })
      .min(32, "SESSION_SECRET must be at least 32 characters."),
    SESSION_TTL_HOURS: positiveNumber(12),

    // AI
    GEMINI_API_KEY: optionalString,
    // Tested on the free tier (Dec 2026): flash-lite models answer in 1–3 s; larger Flash models were slow or overloaded.
    GEMINI_MODEL: z.preprocess(emptyToUndefined, z.string().default("gemini-3.5-flash-lite")),
    // Tried in order when the main model is overloaded, rate-limited, retired or too slow.
    GEMINI_FALLBACK_MODELS: z.preprocess(emptyToUndefined, z.string().default("gemini-3.1-flash-lite,gemini-3.8-flash")),
    GEMINI_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(5000).max(300000).default(45000)),

    // Trading switches
    LIVE_TRADING_ENABLED: bool(false),
    WEBHOOK_TRADING_ENABLED: bool(false),
    WEBHOOK_SECRET: optionalString,

    // Track record: serve a read-only public page at /track-record with scored predictions only
    // (pending calls appear as hash commitments). Off by default; the rest of the app stays private.
    PUBLIC_TRACK_RECORD: bool(false),

    // Binance (mainnet keys are only used in LIVE mode, testnet keys only in TESTNET mode)
    BINANCE_API_KEY: optionalString,
    BINANCE_API_SECRET: optionalString,
    BINANCE_TESTNET_API_KEY: optionalString,
    BINANCE_TESTNET_API_SECRET: optionalString,

    // Angel One SmartAPI
    ANGEL_CLIENT_CODE: optionalString,
    ANGEL_API_KEY: optionalString,
    ANGEL_PIN: optionalString,
    // Optional: the base32 secret behind your Angel One authenticator. With ANGEL_PIN set, the server
    // signs in by itself each trading day. Anyone with these two values and your API key can trade.
    ANGEL_TOTP_SECRET: optionalString,

    // Risk limits (enforced server-side on every new order, in every mode)
    MAX_ORDER_NOTIONAL_USDT: positiveNumber(1000),
    MAX_ORDER_NOTIONAL_INR: positiveNumber(100000),
    MAX_LEVERAGE: positiveNumber(5),
    MAX_DAILY_LOSS_USDT: positiveNumber(100),
    MAX_DAILY_LOSS_INR: positiveNumber(10000),
    // New orders that reach a broker (Binance testnet/live, Angel One live) must carry a stop-loss.
    REQUIRE_STOP_LOSS: bool(true),
    // Angel One stop-losses are STOPLOSS_LIMIT orders; the limit sits this % beyond the trigger.
    ANGEL_SL_LIMIT_BUFFER_PCT: positiveNumber(1),
    // Where the daily Angel One instrument list is cached.
    INSTRUMENT_CACHE_DIR: z.preprocess(emptyToUndefined, z.string().default(".cache")),
    // SQLite database (orders, audit trail, kill switch, sessions).
    DATA_DIR: z.preprocess(emptyToUndefined, z.string().default("data")),

    // Telegram alerts (optional)
    TELEGRAM_BOT_TOKEN: optionalString,
    TELEGRAM_CHAT_ID: optionalString,
    ALERT_MIN_LEVEL: z.preprocess(emptyToUndefined, z.enum(["info", "warn", "critical"]).default("info")),

    // Paper trading starting balances
    PAPER_BALANCE_USDT: positiveNumber(10000),
    PAPER_BALANCE_INR: positiveNumber(500000),
  })
  .superRefine((c, ctx) => {
    if (c.WEBHOOK_TRADING_ENABLED && (!c.WEBHOOK_SECRET || c.WEBHOOK_SECRET.length < 24)) {
      ctx.addIssue({
        code: "custom",
        path: ["WEBHOOK_SECRET"],
        message: "WEBHOOK_SECRET (24+ characters) is required when WEBHOOK_TRADING_ENABLED=true.",
      });
    }
    if (Boolean(c.BINANCE_API_KEY) !== Boolean(c.BINANCE_API_SECRET)) {
      ctx.addIssue({ code: "custom", path: ["BINANCE_API_SECRET"], message: "Set both BINANCE_API_KEY and BINANCE_API_SECRET, or neither." });
    }
    if (Boolean(c.BINANCE_TESTNET_API_KEY) !== Boolean(c.BINANCE_TESTNET_API_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["BINANCE_TESTNET_API_SECRET"],
        message: "Set both BINANCE_TESTNET_API_KEY and BINANCE_TESTNET_API_SECRET, or neither.",
      });
    }
    if (Boolean(c.TELEGRAM_BOT_TOKEN) !== Boolean(c.TELEGRAM_CHAT_ID)) {
      ctx.addIssue({ code: "custom", path: ["TELEGRAM_CHAT_ID"], message: "Set both TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID, or neither." });
    }
    if (Boolean(c.ANGEL_CLIENT_CODE) !== Boolean(c.ANGEL_API_KEY)) {
      ctx.addIssue({ code: "custom", path: ["ANGEL_API_KEY"], message: "Set both ANGEL_CLIENT_CODE and ANGEL_API_KEY, or neither." });
    }
  });

export type AppConfig = z.infer<typeof schema> & { cookieSecure: boolean; isProduction: boolean };

function loadConfig(): AppConfig {
  // Referenced directly so the production bundle can pin it with esbuild --define.
  const parsed = schema.safeParse({ ...process.env, NODE_ENV: process.env.NODE_ENV });
  if (!parsed.success) {
    console.error("\n[config] Invalid server configuration:");
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join(".") || "(root)"}: ${issue.message}`);
    }
    console.error("\nSee .env.example for every setting.\n");
    process.exit(1);
  }
  const c = parsed.data;
  const isProduction = c.NODE_ENV === "production";
  return {
    ...c,
    isProduction,
    cookieSecure: c.COOKIE_SECURE ? c.COOKIE_SECURE === "true" : isProduction,
  };
}

export const config = loadConfig();
