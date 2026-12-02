import fs from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getState, initStore, recentAudit, recentOrders, saveOrder, seal, setState, unseal } from "../src/server/store";
import { log } from "../src/server/http";
import { getAngelSession, getKillSwitch, restoreTradingState, setAngelSession, setKillSwitch } from "../src/server/tradingState";

let dir: string;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tv-store-"));
  await initStore(dir);
});

describe("SQLite store", () => {
  it("keeps orders, state and audit events across a restart", async () => {
    saveOrder({ broker: "binance", mode: "LIVE", source: "ui", orderId: "BIN-1", symbol: "BTCUSDT", side: "BUY", qty: 0.002, price: 60000, status: "FILLED" }, { orderId: "BIN-1", note: "first" });
    saveOrder({ broker: "binance", mode: "LIVE", source: "ui", orderId: "BIN-2", symbol: "BTCUSDT", side: "SELL" }, { orderId: "BIN-2" });
    saveOrder({ broker: "binance", mode: "SIMULATION", source: "ui", orderId: "PAPER-1", symbol: "ETHUSDT", side: "BUY" }, { orderId: "PAPER-1" });
    setState("answer", { value: 42 });
    log("trading.mode_changed", { from: "SIMULATION", to: "TESTNET" });

    await initStore(dir); // simulate a process restart: reload from disk

    expect(recentOrders<{ orderId: string }>("binance", "LIVE")!.map((o) => o.orderId)).toEqual(["BIN-2", "BIN-1"]);
    expect(recentOrders("binance", "SIMULATION")).toHaveLength(1);
    expect(getState("answer")).toEqual({ value: 42 });
    expect(recentAudit(5).some((e) => e.event === "trading.mode_changed" && e.data.to === "TESTNET")).toBe(true);
    expect(fs.existsSync(path.join(dir, "tradevisor.sqlite.tmp"))).toBe(false); // atomic write cleaned up
  });

  it("encrypts secrets at rest and rejects the wrong key or tampering", () => {
    const sealed = seal("jwt-token-value", "secret-one-at-least-32-characters-long!!");
    expect(sealed).not.toContain("jwt-token-value");
    expect(unseal(sealed, "secret-one-at-least-32-characters-long!!")).toBe("jwt-token-value");
    expect(unseal(sealed, "a-different-secret-of-32-characters-xx")).toBeNull();
    const tampered = sealed.slice(0, -2) + (sealed.endsWith("A") ? "B" : "A") + sealed.slice(-1);
    expect(unseal(tampered, "secret-one-at-least-32-characters-long!!")).toBeNull();
  });
});

describe("single server per data folder", () => {
  it("refuses a data folder locked by another running process", async () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "tv-lock-"));
    fs.writeFileSync(path.join(other, "tradevisor.lock"), String(process.ppid)); // the test runner's parent is alive
    await expect(initStore(other)).rejects.toThrow(/Another TradeVisor server/);
  });

  it("takes over a stale lock left by a crashed process", async () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "tv-lock-"));
    fs.writeFileSync(path.join(other, "tradevisor.lock"), "999999"); // no such process
    await expect(initStore(other)).resolves.toMatch(/tradevisor\.sqlite$/);
    expect(fs.readFileSync(path.join(other, "tradevisor.lock"), "utf8")).toBe(String(process.pid));
  });
});

describe("state restored after restart", () => {
  it("keeps the kill switch on", async () => {
    setKillSwitch(true, "test stop");
    await initStore(dir);
    restoreTradingState();
    expect(getKillSwitch()).toMatchObject({ active: true, reason: "test stop" });
    setKillSwitch(false);
  });

  it("restores today's Angel One session (stored encrypted) but not yesterday's", async () => {
    setAngelSession({ jwtToken: "jwt-abc", refreshToken: "r", feedToken: "f", clientCode: "T1", clientName: "T", connectedAt: "now" });
    const raw = fs.readFileSync(path.join(dir, "tradevisor.sqlite"));
    expect(raw.includes(Buffer.from("jwt-abc"))).toBe(false); // token is not stored in plain text

    await initStore(dir);
    restoreTradingState();
    expect(getAngelSession()?.jwtToken).toBe("jwt-abc");

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 2 * 86_400_000);
    expect(getAngelSession()).toBeNull(); // a new trading day ends the session
    vi.useRealTimers();
  });
});
