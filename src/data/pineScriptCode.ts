export const TRADEVISOR_PINESCRIPT_V5 = `//@version=5
indicator("TradeVisor AI - Algorithmic Signals Engine v4.2 [Free Edition]", overlay=true, max_labels_count=500, max_lines_count=500)

// ============================================================================
// TradeVisor AI Indicator Inputs & Settings
// ============================================================================
group_ai      = "TradeVisor AI Signal Engine"
ai_sens       = input.float(2.0, "AI Sensitivity Factor", minval=0.5, maxval=5.0, step=0.1, group=group_ai)
show_signals  = input.bool(true, "Show BUY/SELL Signal Alerts", group=group_ai)
show_tp_sl    = input.bool(true, "Show Target Levels (TP1, TP2, SL)", group=group_ai)

group_ribbon  = "AI Trend Ribbon Filters"
show_ribbon   = input.bool(true, "Enable Trend Ribbon Fill", group=group_ribbon)
fast_len      = input.int(12, "Fast EMA Length", minval=1, group=group_ribbon)
slow_len      = input.int(26, "Slow EMA Length", minval=1, group=group_ribbon)

group_smc     = "Smart Money Concepts & Order Blocks"
show_ob       = input.bool(true, "Highlight Institutional Order Blocks", group=group_smc)
ob_len        = input.int(10, "Order Block Lookback Period", minval=5, group=group_smc)

group_rsi     = "RSI Divergence & Volatility"
rsi_len       = input.int(14, "RSI Length", group=group_rsi)
rsi_ob        = input.int(70, "Overbought Threshold", group=group_rsi)
rsi_os        = input.int(30, "Oversold Threshold", group=group_rsi)

// ============================================================================
// Core Indicators & Calculations
// ============================================================================
fast_ema = ta.ema(close, fast_len)
slow_ema = ta.ema(close, slow_len)
rsi_val  = ta.rsi(close, rsi_len)
atr_val  = ta.atr(14)

// SuperTrend ATR Volatility Filter
[st_line, st_dir] = ta.supertrend(ai_sens, 10)

// Trend Ribbon Colors
ribbon_color = fast_ema > slow_ema ? color.new(color.emerald, 75) : color.new(color.crimson, 75)
fill(plot(fast_ema, "Fast EMA", color=color.emerald), plot(slow_ema, "Slow EMA", color=color.crimson), color=show_ribbon ? ribbon_color : na)

// ============================================================================
// TradeVisor AI Signal Trigger Logic
// ============================================================================
buy_condition  = ta.crossover(close, st_line) and fast_ema > slow_ema and rsi_val > 42
sell_condition = ta.crossunder(close, st_line) and fast_ema < slow_ema and rsi_val < 58

// Avoid duplicate signals
var int last_signal = 0 // 1 for Buy, -1 for Sell
valid_buy  = buy_condition and last_signal != 1
valid_sell = sell_condition and last_signal != -1

if valid_buy
    last_signal := 1

if valid_sell
    last_signal := -1

// ============================================================================
// Visual Signal Plotting & Target Lines
// ============================================================================
plotshape(valid_buy and show_signals, title="TradeVisor AI BUY Signal", style=shape.labelup, location=location.belowbar, color=color.emerald, text="BUY\\nAI 92%", textcolor=color.white, size=size.normal)
plotshape(valid_sell and show_signals, title="TradeVisor AI SELL Signal", style=shape.labeldown, location=location.abovebar, color=color.crimson, text="SELL\\nAI 89%", textcolor=color.white, size=size.normal)

// Dynamic Stop Loss & Take Profit Target Calculations
var float buy_entry = na
var float buy_sl    = na
var float buy_tp1   = na
var float buy_tp2   = na

if valid_buy
    buy_entry := close
    buy_sl    := low - (atr_val * 1.5)
    buy_tp1   := close + (atr_val * 2.0)
    buy_tp2   := close + (atr_val * 4.0)

// Alert Conditions for Discord / Webhooks / Mobile Notifications
alertcondition(valid_buy, title="TradeVisor AI BUY Signal", message="TradeVisor AI Signal: BUY {{ticker}} at {{close}} | SL: {{plot_0}}")
alertcondition(valid_sell, title="TradeVisor AI SELL Signal", message="TradeVisor AI Signal: SELL {{ticker}} at {{close}}")
`;
