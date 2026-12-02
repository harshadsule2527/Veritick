import crypto from "crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "./config";
import { HttpError, log } from "./http";
import { verifyPassword } from "./password";
import { getState, setState } from "./store";

const COOKIE_NAME = "tv_session";
/** Every state-changing browser request must carry this header. Cross-site forms cannot set it. */
export const CLIENT_HEADER = "x-tradevisor-client";

// ---------- Signed session tokens ----------

interface SessionPayload {
  sid: string;
  iat: number;
  exp: number;
}

const revokedSessions = new Map<string, number>(); // sid -> exp (ms)

const saveRevoked = () => setState("revokedSessions", Object.fromEntries(revokedSessions));

/** Signed-out sessions stay signed out after a restart. */
export function restoreRevokedSessions() {
  const now = Date.now();
  for (const [sid, exp] of Object.entries(getState<Record<string, number>>("revokedSessions") ?? {})) {
    if (exp > now) revokedSessions.set(sid, exp);
  }
}

function sign(data: string) {
  return crypto.createHmac("sha256", config.SESSION_SECRET).update(data).digest("base64url");
}

function createSessionToken(): { token: string; payload: SessionPayload } {
  const now = Date.now();
  const payload: SessionPayload = {
    sid: crypto.randomBytes(16).toString("base64url"),
    iat: now,
    exp: now + config.SESSION_TTL_HOURS * 3600_000,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { token: `${body}.${sign(body)}`, payload };
}

function readSession(req: Request): SessionPayload | null {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as SessionPayload;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    if (revokedSessions.has(payload.sid)) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "strict" as const,
    path: "/",
    maxAge: maxAgeMs,
  };
}

// ---------- Middleware ----------

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!readSession(req)) return next(new HttpError(401, "Not signed in."));
  next();
}

/** Blocks cross-site request forgery on state-changing routes. */
export function requireClientHeader(req: Request, _res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  if (req.get(CLIENT_HEADER) !== "1") return next(new HttpError(403, "Missing client header."));
  next();
}

// ---------- Routes ----------

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many failed sign-in attempts. Try again in 15 minutes." },
});

export const authRouter = Router();

authRouter.post("/login", loginLimiter, (req, res) => {
  const { password } = z.object({ password: z.string().min(1).max(256) }).parse(req.body);
  if (!verifyPassword(password, config.APP_PASSWORD_HASH)) {
    log("auth.login_failed", { ip: req.ip });
    throw new HttpError(401, "Incorrect password.");
  }
  const { token, payload } = createSessionToken();
  res.cookie(COOKIE_NAME, token, cookieOptions(payload.exp - payload.iat));
  log("auth.login", { ip: req.ip, userAgent: req.get("user-agent")?.slice(0, 120) });
  res.json({ success: true });
});

authRouter.post("/logout", (req, res) => {
  const session = readSession(req);
  if (session) {
    revokedSessions.set(session.sid, session.exp);
    saveRevoked();
  }
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(0), maxAge: undefined });
  res.json({ success: true });
});

authRouter.get("/me", (req, res) => {
  const session = readSession(req);
  res.json({ success: true, authenticated: Boolean(session), expiresAt: session ? new Date(session.exp).toISOString() : null });
});

// Drop expired revocations so the map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [sid, exp] of revokedSessions) if (exp < now) revokedSessions.delete(sid);
  saveRevoked();
}, 3600_000).unref();
