import React, { useState } from "react";
import { Field, Input, Notice, PageHeader, Panel, Segmented } from "./ui";

type Currency = "INR" | "USD";

const DEFAULTS: Record<Currency, { balance: number; entry: number; stop: number; target: number }> = {
  INR: { balance: 500000, entry: 24250, stop: 24100, target: 24600 },
  USD: { balance: 10000, entry: 96450, stop: 94800, target: 101200 },
};

export const RiskCalculator: React.FC = () => {
  const [currency, setCurrency] = useState<Currency>("INR");
  const [accountBalance, setAccountBalance] = useState<number>(DEFAULTS.INR.balance);
  const [riskPercent, setRiskPercent] = useState<number>(1.5);
  const [entryPrice, setEntryPrice] = useState<number>(DEFAULTS.INR.entry);
  const [stopLossPrice, setStopLossPrice] = useState<number>(DEFAULTS.INR.stop);
  const [takeProfitPrice, setTakeProfitPrice] = useState<number>(DEFAULTS.INR.target);
  const [leverage, setLeverage] = useState<number>(10);

  const handleCurrencyChange = (next: Currency) => {
    setCurrency(next);
    setAccountBalance(DEFAULTS[next].balance);
    setEntryPrice(DEFAULTS[next].entry);
    setStopLossPrice(DEFAULTS[next].stop);
    setTakeProfitPrice(DEFAULTS[next].target);
  };

  const sym = currency === "INR" ? "₹" : "$";
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const money = (v: number, digits = 2) => `${sym}${v.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

  // Same maths as before.
  const maxRiskAmount = (accountBalance * riskPercent) / 100;
  const priceDistanceSL = Math.abs(entryPrice - stopLossPrice);
  const priceDistanceTP = Math.abs(takeProfitPrice - entryPrice);
  const rr = priceDistanceSL > 0 ? priceDistanceTP / priceDistanceSL : 0;
  const positionUnits = priceDistanceSL > 0 ? maxRiskAmount / priceDistanceSL : 0;
  const positionValue = positionUnits * entryPrice;
  const requiredMargin = leverage > 0 ? positionValue / leverage : positionValue;
  const potentialProfit = positionUnits * priceDistanceTP;

  // Direction comes from where the stop is; the target must be on the other side.
  const isLong = stopLossPrice < entryPrice;
  const errors = {
    balance: !(accountBalance > 0) ? "Enter your account balance." : undefined,
    risk: !(riskPercent > 0) ? "Must be more than 0." : riskPercent > 10 ? "More than 10% per trade is unusually high." : undefined,
    stop: priceDistanceSL === 0 ? "The stop can’t equal the entry price." : undefined,
    target:
      priceDistanceSL > 0 && takeProfitPrice > 0 && ((isLong && takeProfitPrice <= entryPrice) || (!isLong && takeProfitPrice >= entryPrice))
        ? `For a ${isLong ? "long" : "short"}, the target should be ${isLong ? "above" : "below"} the entry.`
        : undefined,
    leverage: leverage < 1 ? "At least 1x." : undefined,
  };
  const valid = !errors.balance && !errors.stop && riskPercent > 0;
  const overBalance = valid && requiredMargin > accountBalance;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Position size"
        description="How much to buy so that hitting your stop loses exactly the amount you chose to risk, and what that position needs in margin."
        actions={
          <Segmented
            label="Currency"
            value={currency}
            onChange={handleCurrencyChange}
            options={[
              { value: "INR", label: "Rupees (₹)" },
              { value: "USD", label: "Dollars ($)" },
            ]}
          />
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="Your trade">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Account balance" className="col-span-2" error={errors.balance}>
              {(p) => <Input {...p} type="number" min={0} value={accountBalance} onChange={(e) => setAccountBalance(Number(e.target.value))} suffix={sym} />}
            </Field>
            <Field label="Risk per trade" className="col-span-2" aside={valid ? `${money(maxRiskAmount)} at risk` : undefined} error={errors.risk}>
              {(p) => <Input {...p} type="number" step="0.1" min={0} value={riskPercent} onChange={(e) => setRiskPercent(Number(e.target.value))} suffix="%" />}
            </Field>
            <Field label="Entry price">
              {(p) => <Input {...p} type="number" min={0} value={entryPrice} onChange={(e) => setEntryPrice(Number(e.target.value))} />}
            </Field>
            <Field label="Stop loss" error={errors.stop} hint={!errors.stop && priceDistanceSL > 0 ? `${isLong ? "Long" : "Short"} · ${((priceDistanceSL / entryPrice) * 100).toFixed(2)}% away` : undefined}>
              {(p) => <Input {...p} type="number" min={0} value={stopLossPrice} onChange={(e) => setStopLossPrice(Number(e.target.value))} />}
            </Field>
            <Field label="Take profit" error={errors.target}>
              {(p) => <Input {...p} type="number" min={0} value={takeProfitPrice} onChange={(e) => setTakeProfitPrice(Number(e.target.value))} />}
            </Field>
            <Field label="Leverage" error={errors.leverage}>
              {(p) => <Input {...p} type="number" min={1} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} suffix="x" />}
            </Field>
          </div>
        </Panel>

        <Panel title="Result">
          {!valid ? (
            <p className="py-6 text-sm text-ink-3">Fix the highlighted inputs to see the position size.</p>
          ) : (
            <div>
              <p className="text-xs text-ink-3">Position size</p>
              <p className="num mt-1 text-2xl font-semibold tracking-[-0.02em] text-ink">
                {positionUnits.toLocaleString(locale, { maximumFractionDigits: positionUnits < 10 ? 4 : 2 })} <span className="text-md font-normal text-ink-3">units</span>
              </p>
              <p className="mt-1 text-sm text-ink-3">Shares, coins or contracts. Round down to the instrument’s lot size.</p>

              <dl className="mt-6 divide-y divide-line border-t border-line text-sm">
                {(
                  [
                    ["Amount at risk", money(maxRiskAmount), "text-down"],
                    ["Potential profit at target", money(potentialProfit), "text-up"],
                    ["Position value", money(positionValue), "text-ink"],
                    [`Margin needed at ${leverage || 1}x`, money(requiredMargin), overBalance ? "text-down" : "text-ink"],
                    ["Reward to risk", rr ? `${rr.toFixed(2)} : 1` : "—", rr >= 2 ? "text-up" : "text-ink"],
                  ] as const
                ).map(([k, v, tone]) => (
                  <div key={k} className="flex items-baseline justify-between gap-4 py-3">
                    <dt className="text-ink-2">{k}</dt>
                    <dd className={`num font-medium ${tone}`}>{v}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-4 space-y-2">
                {overBalance && <Notice tone="error">The margin needed is more than your account balance. Lower the risk per trade or check the leverage.</Notice>}
                {rr > 0 && rr < 2 && <Notice tone="warning">Reward to risk is below 2 : 1. TradeVisor’s risk rules recommend at least 2 : 1 for positive long-run expectancy.</Notice>}
              </div>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
