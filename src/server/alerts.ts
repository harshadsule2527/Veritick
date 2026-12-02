import { config } from "./config";

/**
 * Telegram alerts. Off unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set.
 * Alert delivery never throws into trading code: failures are printed and dropped.
 */

export type AlertLevel = "info" | "warn" | "critical";
const RANK: Record<AlertLevel, number> = { info: 0, warn: 1, critical: 2 };
const ICON: Record<AlertLevel, string> = { info: "ℹ️", warn: "⚠️", critical: "🚨" };

export const alertsConfigured = () => Boolean(config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_CHAT_ID);

type Rule = (data: Record<string, unknown>) => { level: AlertLevel; title: string } | null;

/** Which logged events become alerts. */
const RULES: Record<string, Rule> = {
  "order.binance.flatten_failed": () => ({ level: "critical", title: "Stop-loss rejected AND emergency close failed — close the Binance position manually" }),
  "order.angel.flatten_failed": () => ({ level: "critical", title: "Stop-loss rejected AND exit failed — exit the Angel One position manually" }),
  "order.binance.flattened": () => ({ level: "critical", title: "Binance stop-loss rejected; position closed at market" }),
  "order.angel.flattened": () => ({ level: "critical", title: "Angel One stop-loss rejected; position exited at market" }),
  "server.error": () => ({ level: "critical", title: "Server error" }),
  "risk.daily_loss_block": () => ({ level: "warn", title: "Daily loss limit reached — new orders blocked" }),
  "trading.kill_switch": (d) => ({ level: "warn", title: d.active ? "Kill switch ON" : "Kill switch OFF" }),
  "trading.mode_changed": (d) => (d.to === "LIVE" ? { level: "warn", title: "Trading mode switched to LIVE" } : { level: "info", title: `Trading mode: ${d.to}` }),
  "angel.auto_login": (d) => (d.ok ? null : { level: "warn", title: "Angel One auto-login failed" }),
  "angel.session_expired": () => ({ level: "info", title: "Angel One session expired for the day" }),
  "auth.login_failed": () => ({ level: "warn", title: "Failed dashboard sign-in" }),
  "auth.login": () => ({ level: "info", title: "Dashboard sign-in" }),
  "webhook.rejected": () => ({ level: "warn", title: "Webhook rejected (bad secret)" }),
  "instruments.load_failed": () => ({ level: "warn", title: "Angel One instrument list failed to load" }),
  "order.binance.result": (d) => (d.mode === "SIMULATION" ? null : { level: "info", title: `${d.mode} Binance order ${d.status}` }),
  "order.binance.protection": (d) => (d.mode === "SIMULATION" ? null : { level: "info", title: "Binance stop/target placed" }),
  "order.angel.result": () => ({ level: "info", title: "LIVE Angel One order placed" }),
  "order.angel.protection": () => ({ level: "info", title: "Angel One stop-loss placed" }),
  "server.started": () => ({ level: "info", title: "Server started" }),
  "server.stopping": () => ({ level: "warn", title: "Server stopping" }),
};

const queue: string[] = [];
const recent = new Map<string, number>();
let sending = false;

function format(level: AlertLevel, title: string, data: Record<string, unknown>) {
  const lines = Object.entries(data)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  const body = lines.join("\n").slice(0, 1500);
  return `${ICON[level]} TradeVisor — ${title}${body ? `\n\n${body}` : ""}`;
}

async function drain() {
  if (sending) return;
  sending = true;
  try {
    while (queue.length) {
      const text = queue.shift()!;
      try {
        const res = await fetch(`https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: config.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) console.error(`[alerts] Telegram responded HTTP ${res.status}`);
      } catch (err) {
        console.error(`[alerts] Telegram send failed: ${(err as Error).message}`);
      }
      await new Promise((r) => setTimeout(r, 1100)); // stay under Telegram's per-chat rate limit
    }
  } finally {
    sending = false;
  }
}

export function notify(level: AlertLevel, title: string, data: Record<string, unknown> = {}) {
  if (!alertsConfigured() || RANK[level] < RANK[config.ALERT_MIN_LEVEL]) return false;
  // Identical alerts within 2 minutes are sent once (critical ones always go out).
  const key = `${title}|${JSON.stringify(data)}`;
  const now = Date.now();
  if (level !== "critical" && (recent.get(key) ?? 0) > now - 120_000) return false;
  recent.set(key, now);
  for (const [k, t] of recent) if (t < now - 600_000) recent.delete(k);
  queue.push(format(level, title, data));
  void drain();
  return true;
}

/** Called for every logged event; turns the ones listed in RULES into alerts. */
export function alertForEvent(event: string, data: Record<string, unknown>) {
  const rule = RULES[event];
  if (!rule) return;
  const r = rule(data);
  if (r) notify(r.level, r.title, data);
}

export function sendTestAlert() {
  return notify("critical", "Test alert — alerts are working", { at: new Date().toISOString() });
}
