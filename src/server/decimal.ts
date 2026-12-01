/**
 * Exchange-grid helpers. Quantities and prices must sit exactly on a step/tick grid, and the
 * decimal string sent to the broker must not carry floating-point noise (e.g. 0.30000000000000004).
 */

export function decimalsOf(step: string | number): number {
  const s = typeof step === "number" ? step.toString() : step;
  if (/e-/i.test(s)) return parseInt(s.split(/e-/i)[1], 10);
  const frac = s.split(".")[1] ?? "";
  return frac.replace(/0+$/, "").length;
}

function units(step: string | number) {
  const d = decimalsOf(step);
  const scale = 10 ** d;
  return { d, scale, stepUnits: Math.round(Number(step) * scale) };
}

export function isOnGrid(value: number, step: string | number): boolean {
  const { scale, stepUnits } = units(step);
  if (stepUnits <= 0) return true;
  const scaled = value * scale;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-6 && rounded % stepUnits === 0;
}

export function snap(value: number, step: string | number, mode: "floor" | "ceil" | "nearest" = "nearest"): number {
  const { scale, stepUnits } = units(step);
  if (stepUnits <= 0) return value;
  const n = (value * scale) / stepUnits;
  const k = mode === "floor" ? Math.floor(n + 1e-9) : mode === "ceil" ? Math.ceil(n - 1e-9) : Math.round(n);
  return (k * stepUnits) / scale;
}

export function formatOnGrid(value: number, step: string | number): string {
  return snap(value, step).toFixed(decimalsOf(step));
}
