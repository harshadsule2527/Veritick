import { describe, expect, it } from "vitest";
import { decimalsOf, formatOnGrid, isOnGrid, snap } from "../src/server/decimal";

describe("decimal grid helpers", () => {
  it("counts significant decimals of a step", () => {
    expect(decimalsOf("0.001")).toBe(3);
    expect(decimalsOf("0.10")).toBe(1);
    expect(decimalsOf("1")).toBe(0);
    expect(decimalsOf(0.05)).toBe(2);
    expect(decimalsOf("1e-7")).toBe(7);
  });

  it("detects values on and off the grid despite float noise", () => {
    expect(isOnGrid(0.003, "0.001")).toBe(true);
    expect(isOnGrid(0.1 + 0.2, "0.1")).toBe(true);
    expect(isOnGrid(0.0015, "0.001")).toBe(false);
    expect(isOnGrid(1400.05, 0.1)).toBe(false);
    expect(isOnGrid(1400.05, 0.05)).toBe(true);
  });

  it("snaps and formats without floating-point artefacts", () => {
    expect(snap(1366.2001, 0.1, "floor")).toBe(1366.2);
    expect(snap(1393.81, 0.05, "ceil")).toBe(1393.85);
    expect(formatOnGrid(59000, "0.10")).toBe("59000.0");
    expect(formatOnGrid(0.1 + 0.2, "0.001")).toBe("0.300");
  });
});
