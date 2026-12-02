import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError } from "zod";
import { alertForEvent } from "./alerts";
import { saveAudit } from "./store";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

/** Express 4 does not forward rejected promises to the error handler; this does. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: "Invalid request: " + err.issues.map((i) => `${i.path.join(".") || "body"} ${i.message}`).join("; "),
    });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ success: false, message: err.message, details: err.details });
  }
  // Body-parser errors (malformed JSON, payload too large) carry a status.
  const status = (err as { status?: number })?.status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    return res.status(status).json({ success: false, message: (err as Error).message });
  }
  console.error(`[error] ${req.method} ${req.path}`, err);
  log("server.error", { method: req.method, path: req.path, error: (err as Error)?.message ?? String(err) });
  res.status(500).json({ success: false, message: "Internal server error." });
}

/**
 * Structured event log: printed as JSON, kept in the audit table, and turned into a Telegram
 * alert when the event is one listed in alerts.ts. Never throws.
 */
export function log(event: string, data: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV !== "test" || process.env.TEST_LOGS) {
    console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...data }));
  }
  try {
    saveAudit(event, data);
  } catch (err) {
    console.error(`[audit] could not save ${event}: ${(err as Error).message}`);
  }
  try {
    alertForEvent(event, data);
  } catch (err) {
    console.error(`[alerts] ${(err as Error).message}`);
  }
}
