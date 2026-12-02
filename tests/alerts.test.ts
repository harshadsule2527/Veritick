import { afterEach, describe, expect, it, vi } from "vitest";

// Config is read at import time, so enable Telegram before loading the alert module.
async function loadAlerts(minLevel = "info") {
  vi.resetModules();
  process.env.TELEGRAM_BOT_TOKEN = "123:test-token";
  process.env.TELEGRAM_CHAT_ID = "42";
  process.env.ALERT_MIN_LEVEL = minLevel;
  return import("../src/server/alerts");
}

const sentTexts = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)).text as string);

afterEach(() => {
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  delete process.env.ALERT_MIN_LEVEL;
  vi.unstubAllGlobals();
});

describe("Telegram alerts", () => {
  it("sends critical events with details and drops non-alert events", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const { alertForEvent } = await loadAlerts();

    alertForEvent("order.binance.flatten_failed", { symbol: "BTCUSDT", error: "exchange busy" });
    alertForEvent("instruments.loaded", { count: 1 }); // not an alert
    alertForEvent("order.binance.result", { mode: "SIMULATION", status: "FILLED" }); // paper fills are not alerted
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.telegram.org/bot123:test-token/sendMessage");
    const text = sentTexts(fetchMock)[0];
    expect(text).toMatch(/🚨 TradeVisor — Stop-loss rejected AND emergency close failed/);
    expect(text).toMatch(/symbol: BTCUSDT/);
  });

  it("respects ALERT_MIN_LEVEL and de-duplicates repeats", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const { alertForEvent, notify } = await loadAlerts("warn");

    alertForEvent("auth.login", { ip: "1.2.3.4" }); // info: below the minimum
    expect(notify("warn", "Kill switch ON", { reason: "x" })).toBe(true);
    expect(notify("warn", "Kill switch ON", { reason: "x" })).toBe(false); // duplicate within 2 minutes
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sentTexts(fetchMock)[0]).toMatch(/Kill switch ON/);
  });

  it("never throws when Telegram is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("network down"))));
    const { notify } = await loadAlerts();
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => notify("critical", "Server error", {})).not.toThrow();
    await vi.waitFor(() => expect(spy).toHaveBeenCalledWith(expect.stringMatching(/Telegram send failed/)));
    spy.mockRestore();
  });
});
