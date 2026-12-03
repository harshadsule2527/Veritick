import { describe, expect, it } from "vitest";
import { isRetryable, ModelAttemptError, withModelFallback } from "../src/server/aiModels";

const fail = (message: string, status?: number) => Object.assign(new Error(message), status ? { status } : {});

describe("AI model fallback", () => {
  it("uses the first model that answers and reports the failures before it", async () => {
    const out = await withModelFallback(
      ["a", "b", "c"],
      async (m) => {
        if (m === "a") throw fail("This model is currently experiencing high demand", 503);
        return `answer from ${m}`;
      },
      1000
    );
    expect(out.result).toBe("answer from b");
    expect(out.model).toBe("b");
    expect(out.attempts).toEqual([{ model: "a", reason: "This model is currently experiencing high demand" }]);
  });

  it("moves on when a model is slower than the timeout, and aborts the slow call", async () => {
    let aborted = false;
    const out = await withModelFallback(
      ["slow", "fast"],
      (m, signal) =>
        m === "slow"
          ? new Promise<string>((resolve) => {
              signal.addEventListener("abort", () => (aborted = true));
              setTimeout(() => resolve("too late"), 500);
            })
          : Promise.resolve("ok"),
      50
    );
    expect(out.model).toBe("fast");
    expect(out.attempts[0].reason).toMatch(/timed out/);
    expect(aborted).toBe(true);
  });

  it("stops immediately on errors another model cannot fix (e.g. an invalid key)", async () => {
    const tried: string[] = [];
    await expect(
      withModelFallback(
        ["a", "b"],
        async (m) => {
          tried.push(m);
          throw fail("API key not valid", 400);
        },
        1000
      )
    ).rejects.toBeInstanceOf(ModelAttemptError);
    expect(tried).toEqual(["a"]);
  });

  it("lists every attempt when all models fail", async () => {
    await expect(withModelFallback(["a", "b"], async () => Promise.reject(fail("RESOURCE_EXHAUSTED", 429)), 1000)).rejects.toThrow(
      /All AI models failed: a \(RESOURCE_EXHAUSTED\); b \(RESOURCE_EXHAUSTED\)/
    );
  });

  it("classifies retryable errors", () => {
    expect(isRetryable(fail("models/x is no longer available to new users", 404))).toBe(true);
    expect(isRetryable(fail("fetch failed"))).toBe(true);
    expect(isRetryable(fail("Thinking level MINIMAL is not supported", 400))).toBe(false);
  });
});

describe("AI note grounding check", () => {
  it("flags numbers that are not in the report, ignoring digit-grouping commas", async () => {
    const { unsupportedNumbers } = await import("../src/server/routes/ai");
    const report = "Stop 60073.41, target 58469.69, ATR 0.77%, P(up) 46.5%.";
    expect(unsupportedNumbers({ risk: "Stop 60,073.41 and target 58,469.69" }, report)).toEqual([]);
    expect(unsupportedNumbers({ risk: "Target 61,250.00" }, report)).toEqual(["61250.00"]);
  });
});
