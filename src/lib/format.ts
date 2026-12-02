/** Number and time formatting shared across the app. Indian digit grouping, true minus signs. */

export const MINUS = "−";

export const num = (n: number | undefined | null, digits = 2) =>
  (n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: digits });

/** Fixed decimals, for prices in a column. */
export const fixed = (n: number | undefined | null, digits: number) =>
  (n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const signed = (n: number, prefix = "", digits = 2) => `${n >= 0 ? "+" : MINUS}${prefix}${num(Math.abs(n), digits)}`;

export const pct = (n: number, digits = 2) => `${n >= 0 ? "+" : MINUS}${Math.abs(n).toFixed(digits)}%`;

/** Sensible decimals for a price of this size. */
export const priceDigits = (p: number) => {
  const a = Math.abs(p);
  return a >= 100 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6;
};

export const price = (p: number, currency?: "INR" | "USDT" | "" | "₹") => {
  const cur = currency === "INR" || currency === "₹" ? "₹" : "";
  return `${cur}${fixed(p, priceDigits(p))}`;
};

/** Groups the digits of prices inside model-written text ("59400.00 - 59600.00" → "59,400.00 – 59,600.00"). Other text is left alone. */
export const groupNumbersInText = (s: string) =>
  s
    .replace(/\b\d{4,}(\.\d+)?\b/g, (m, frac: string | undefined) => fixed(Number(m), frac ? frac.length - 1 : 0))
    .replace(/(\d) - (\d)/g, "$1 – $2");

export const toneOf = (n: number) => (n > 0 ? "text-up" : n < 0 ? "text-down" : "text-ink-2");

export const shortTime = (iso: string | number) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};

export const clock = (iso: string | number, seconds = false) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}) });
