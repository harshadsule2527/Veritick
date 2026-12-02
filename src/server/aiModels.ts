/**
 * Gemini model availability changes often (models are retired, free-tier capacity spikes), so
 * every AI call tries a list of models in order with a time limit per attempt.
 */

export class ModelAttemptError extends Error {
  constructor(public attempts: { model: string; reason: string }[]) {
    super(`All AI models failed: ${attempts.map((a) => `${a.model} (${a.reason})`).join("; ")}`);
  }
}

/** Errors worth trying the next model for: overload, quota, timeouts, retired models, server errors. */
export function isRetryable(err: unknown): boolean {
  const e = err as { status?: number; code?: number; name?: string; message?: string };
  const status = e?.status ?? e?.code;
  if (typeof status === "number" && [404, 408, 429, 500, 502, 503, 504].includes(status)) return true;
  return /timed out|timeout|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|NOT_FOUND|no longer available|ECONNRESET|fetch failed/i.test(
    `${e?.name ?? ""} ${e?.message ?? String(err)}`
  );
}

export async function withModelFallback<T>(
  models: string[],
  call: (model: string, signal: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<{ result: T; model: string; attempts: { model: string; reason: string }[] }> {
  const attempts: { model: string; reason: string }[] = [];
  for (const model of models) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);
      });
      const result = await Promise.race([call(model, controller.signal), timeout]);
      return { result, model, attempts };
    } catch (err) {
      const reason = ((err as Error)?.message ?? String(err)).slice(0, 160);
      attempts.push({ model, reason });
      if (!isRetryable(err)) throw new ModelAttemptError(attempts); // e.g. invalid key: other models won't help
    } finally {
      clearTimeout(timer);
    }
  }
  throw new ModelAttemptError(attempts);
}
