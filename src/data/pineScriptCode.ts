// TradeVisor Trend v1 for TradingView. Same rules as src/server/strategy.ts (scanner and backtester).
export const PINE_FILENAME = "TradeVisor_Trend_v1.pine";

export const TRADEVISOR_PINESCRIPT_V5 = `//@version=5
strategy("TradeVisor Trend v1", overlay=true, initial_capital=100000, commission_type=strategy.commission.percent, commission_value=0.05, pyramiding=0)

// Same rules as the TradeVisor scanner and backtester:
//   BUY  when EMA(20) crosses above EMA(50) and RSI(14) is between 50 and 70
//   SELL when EMA(20) crosses below EMA(50) and RSI(14) is between 30 and 50
//   Stop 1.5 x ATR(14) from entry, take profit at 2R, reverse on an opposite signal.

fastLen = input.int(20, "Fast EMA", minval=1)
slowLen = input.int(50, "Slow EMA", minval=1)
rsiLen  = input.int(14, "RSI length", minval=1)
atrLen  = input.int(14, "ATR length", minval=1)
stopAtr = input.float(1.5, "Stop (x ATR)", minval=0.1, step=0.1)
exitR   = input.float(2.0, "Take profit (R multiple)", minval=0.5, step=0.5)
riskPct = input.float(1.0, "Risk per trade (% of equity)", minval=0.1, maxval=10, step=0.1)

grpHook   = "TradeVisor webhook alerts"
hookQty   = input.float(0.001, "Order quantity sent in alerts", minval=0, group=grpHook)
hookSym   = input.string("", "Broker symbol (blank = chart ticker)", group=grpHook)
hookToken = input.string("YOUR_WEBHOOK_SECRET", "Webhook secret", group=grpHook)

emaFast = ta.ema(close, fastLen)
emaSlow = ta.ema(close, slowLen)
rsiVal  = ta.rsi(close, rsiLen)
atrVal  = ta.atr(atrLen)

longSignal  = ta.crossover(emaFast, emaSlow) and rsiVal >= 50 and rsiVal <= 70
shortSignal = ta.crossunder(emaFast, emaSlow) and rsiVal >= 30 and rsiVal <= 50

riskUnitNow = stopAtr * atrVal
qty = math.min(strategy.equity * riskPct / 100 / riskUnitNow, strategy.equity / close)

var float riskUnit = na
if longSignal
    riskUnit := riskUnitNow
    strategy.entry("Long", strategy.long, qty=qty)
if shortSignal
    riskUnit := riskUnitNow
    strategy.entry("Short", strategy.short, qty=qty)

if strategy.position_size > 0
    strategy.exit("Long exit", from_entry="Long", stop=strategy.position_avg_price - riskUnit, limit=strategy.position_avg_price + exitR * riskUnit)
if strategy.position_size < 0
    strategy.exit("Short exit", from_entry="Short", stop=strategy.position_avg_price + riskUnit, limit=strategy.position_avg_price - exitR * riskUnit)

plot(emaFast, "EMA fast", color=color.new(color.green, 0), linewidth=2)
plot(emaSlow, "EMA slow", color=color.new(color.blue, 0), linewidth=2)
plotshape(longSignal, "BUY", shape.labelup, location.belowbar, color.new(color.green, 0), text="BUY", textcolor=color.white, size=size.small)
plotshape(shortSignal, "SELL", shape.labeldown, location.abovebar, color.new(color.red, 0), text="SELL", textcolor=color.white, size=size.small)

// Alert payloads match TradeVisor's /api/webhooks/binance format. Create one alert on this
// strategy with "alert() function calls only" and your server's webhook URL.
sym = hookSym == "" ? syminfo.ticker : hookSym
payload(action, stopPrice) =>
    '{"secret":"' + hookToken + '","ticker":"' + sym + '","action":"' + action + '","quantity":' + str.tostring(hookQty) + ',"stopLoss":' + str.tostring(stopPrice, format.mintick) + '}'

if longSignal
    alert(payload("BUY", close - riskUnitNow), alert.freq_once_per_bar_close)
if shortSignal
    alert(payload("SELL", close + riskUnitNow), alert.freq_once_per_bar_close)
`;
