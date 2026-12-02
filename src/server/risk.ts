import { config } from "./config";
import { HttpError, log } from "./http";

export type RiskCurrency = "USDT" | "INR";

export const riskLimits = {
  maxOrderNotional: { USDT: config.MAX_ORDER_NOTIONAL_USDT, INR: config.MAX_ORDER_NOTIONAL_INR },
  maxDailyLoss: { USDT: config.MAX_DAILY_LOSS_USDT, INR: config.MAX_DAILY_LOSS_INR },
  maxLeverage: config.MAX_LEVERAGE,
};

const fmt = (n: number, c: RiskCurrency) => `${c === "INR" ? "₹" : ""}${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}${c === "USDT" ? " USDT" : ""}`;

export function assertLeverage(leverage: number) {
  if (leverage > riskLimits.maxLeverage) {
    throw new HttpError(422, `Leverage ${leverage}x is above your limit of ${riskLimits.maxLeverage}x (MAX_LEVERAGE).`);
  }
}

export function assertOrderNotional(currency: RiskCurrency, notional: number) {
  const max = riskLimits.maxOrderNotional[currency];
  if (!Number.isFinite(notional) || notional <= 0) throw new HttpError(422, "Could not work out the order value.");
  if (notional > max) {
    throw new HttpError(422, `Order value ${fmt(notional, currency)} is above your per-order limit of ${fmt(max, currency)}.`);
  }
}

/** `dailyPnl` is today's realized + unrealized PnL (negative = loss). */
export function assertDailyLoss(currency: RiskCurrency, dailyPnl: number) {
  const max = riskLimits.maxDailyLoss[currency];
  if (dailyPnl <= -max) {
    log("risk.daily_loss_block", { currency, dailyPnl: Math.round(dailyPnl * 100) / 100, limit: max });
    throw new HttpError(
      423,
      `Daily loss limit reached: today's PnL is ${fmt(dailyPnl, currency)} (limit −${fmt(max, currency)}). New orders are blocked until tomorrow; closing positions is still allowed.`
    );
  }
}
