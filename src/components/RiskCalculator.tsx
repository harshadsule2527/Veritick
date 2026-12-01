import React, { useState } from "react";
import { Calculator, Shield, Scale, AlertTriangle, ArrowRight, RefreshCw, IndianRupee, DollarSign } from "lucide-react";

export const RiskCalculator: React.FC = () => {
  const [currency, setCurrency] = useState<"INR" | "USD">("INR");
  const [accountBalance, setAccountBalance] = useState<number>(currency === "INR" ? 500000 : 10000);
  const [riskPercent, setRiskPercent] = useState<number>(1.5);
  const [entryPrice, setEntryPrice] = useState<number>(currency === "INR" ? 24250 : 96450);
  const [stopLossPrice, setStopLossPrice] = useState<number>(currency === "INR" ? 24100 : 94800);
  const [takeProfitPrice, setTakeProfitPrice] = useState<number>(currency === "INR" ? 24600 : 101200);
  const [leverage, setLeverage] = useState<number>(10);

  const handleCurrencyChange = (newCurr: "INR" | "USD") => {
    setCurrency(newCurr);
    if (newCurr === "INR") {
      setAccountBalance(500000);
      setEntryPrice(24250);
      setStopLossPrice(24100);
      setTakeProfitPrice(24600);
    } else {
      setAccountBalance(10000);
      setEntryPrice(96450);
      setStopLossPrice(94800);
      setTakeProfitPrice(101200);
    }
  };

  const currSymbol = currency === "INR" ? "₹" : "$";

  // Math Calculations
  const maxRiskAmount = (accountBalance * riskPercent) / 100;
  const priceDistanceSL = Math.abs(entryPrice - stopLossPrice);
  const priceDistanceTP = Math.abs(takeProfitPrice - entryPrice);

  const riskRewardRatio = priceDistanceSL > 0 ? (priceDistanceTP / priceDistanceSL).toFixed(2) : "0.0";
  const positionUnits = priceDistanceSL > 0 ? maxRiskAmount / priceDistanceSL : 0;
  const positionValueDollars = positionUnits * entryPrice;
  const requiredMargin = leverage > 0 ? positionValueDollars / leverage : positionValueDollars;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Title Header */}
      <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-2xl flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            <Calculator className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-black text-white">TradeVisor Institutional Position Size & Risk Calculator</h2>
            <p className="text-xs text-gray-400">
              Calculate exact position units, required margin, maximum capital exposure, and risk-to-reward ratio for Indian (NSE/BSE/Crypto) & Global trades.
            </p>
          </div>
        </div>

        {/* Currency Selector Toggle */}
        <div className="bg-gray-900 border border-gray-800 p-1 rounded-xl flex items-center text-xs">
          <button
            onClick={() => handleCurrencyChange("INR")}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1 font-bold cursor-pointer transition-all ${
              currency === "INR" ? "bg-emerald-500 text-gray-950 shadow-md shadow-emerald-500/20" : "text-gray-400 hover:text-white"
            }`}
          >
            <span>🇮🇳 Indian Rupee (₹)</span>
          </button>
          <button
            onClick={() => handleCurrencyChange("USD")}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1 font-bold cursor-pointer transition-all ${
              currency === "USD" ? "bg-emerald-500 text-gray-950 shadow-md shadow-emerald-500/20" : "text-gray-400 hover:text-white"
            }`}
          >
            <span>🌐 US Dollar ($)</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Input Parameters Form */}
        <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-4">
          <h3 className="text-sm font-bold text-white border-b border-gray-800 pb-3 flex items-center gap-2">
            <Scale className="w-4 h-4 text-emerald-400" />
            Trade Inputs & Portfolio Parameters
          </h3>

          <div className="space-y-3 font-mono text-xs">
            <div>
              <label className="text-gray-400 block mb-1 font-sans">Account Balance ({currSymbol})</label>
              <input
                type="number"
                value={accountBalance}
                onChange={(e) => setAccountBalance(Number(e.target.value))}
                className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="text-gray-400 block mb-1 font-sans">Risk Per Trade (% of Account)</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.1"
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
                <span className="text-emerald-400 font-bold font-mono min-w-[100px] text-right">
                  {currSymbol}{maxRiskAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-gray-400 block mb-1 font-sans">Entry Price ({currSymbol})</label>
                <input
                  type="number"
                  value={entryPrice}
                  onChange={(e) => setEntryPrice(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-rose-400 block mb-1 font-sans">Stop Loss Price ({currSymbol})</label>
                <input
                  type="number"
                  value={stopLossPrice}
                  onChange={(e) => setStopLossPrice(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-rose-400 font-bold focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-emerald-400 block mb-1 font-sans">Take Profit Target ({currSymbol})</label>
                <input
                  type="number"
                  value={takeProfitPrice}
                  onChange={(e) => setTakeProfitPrice(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-emerald-400 font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1 font-sans">Leverage Multiplier (x)</label>
                <input
                  type="number"
                  value={leverage}
                  onChange={(e) => setLeverage(Number(e.target.value))}
                  className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Calculated Results Panel */}
        <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl space-y-4 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-white border-b border-gray-800 pb-3 flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-400" />
              Optimal Sizing & Exposure Output
            </h3>

            <div className="space-y-3 mt-4 font-mono text-xs">
              <div className="bg-gray-900/80 border border-gray-800 p-3.5 rounded-xl flex items-center justify-between">
                <span className="text-gray-400">Max Capital at Risk:</span>
                <strong className="text-rose-400 text-lg font-black">{currSymbol}{maxRiskAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
              </div>

              <div className="bg-gray-900/80 border border-gray-800 p-3.5 rounded-xl flex items-center justify-between">
                <span className="text-gray-400">Position Sizing (Units / Shares):</span>
                <strong className="text-white text-lg font-black">{positionUnits.toFixed(2)} Units / Lots</strong>
              </div>

              <div className="bg-gray-900/80 border border-gray-800 p-3.5 rounded-xl flex items-center justify-between">
                <span className="text-gray-400">Total Position Notional Value:</span>
                <strong className="text-blue-400 text-lg font-black">{currSymbol}{positionValueDollars.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
              </div>

              <div className="bg-gray-900/80 border border-gray-800 p-3.5 rounded-xl flex items-center justify-between">
                <span className="text-gray-400">Required Margin ({leverage}x Leverage):</span>
                <strong className="text-emerald-400 text-lg font-black">{currSymbol}{requiredMargin.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
              </div>

              <div className="bg-emerald-950/40 border border-emerald-500/40 p-3.5 rounded-xl flex items-center justify-between">
                <span className="text-emerald-300 font-bold">Risk-To-Reward Ratio:</span>
                <strong className="text-emerald-400 text-xl font-black">1 : {riskRewardRatio}</strong>
              </div>
            </div>
          </div>

          <div className="bg-gray-900/50 p-3 rounded-xl border border-gray-800 text-[11px] text-gray-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Risk-reward ratio above <strong>1:2.0</strong> is recommended by TradeVisor AI risk rules for positive long-term statistical expectancy.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

