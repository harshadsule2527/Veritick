import React, { useState, useEffect, useRef } from "react";
import { CandlestickData, Timeframe } from "../types";
import { generateCandlestickData } from "../data/mockData";
import { formatPrice } from "../utils/formatters";
import {
  Maximize2,
  TrendingUp,
  Layers,
  SlidersHorizontal,
  Eye,
  EyeOff,
  Crosshair,
  Zap,
} from "lucide-react";

interface CandlestickChartProps {
  ticker: string;
  timeframe: Timeframe;
  setTimeframe: (tf: Timeframe) => void;
  onAnalyzeTicker?: (ticker: string) => void;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  ticker,
  timeframe,
  setTimeframe,
  onAnalyzeTicker,
}) => {
  const [chartType, setChartType] = useState<"candlestick" | "line" | "heikinAshi">("candlestick");
  const [data, setData] = useState<CandlestickData[]>([]);
  const [hoveredData, setHoveredData] = useState<CandlestickData | null>(null);

  // Indicator Toggles
  const [showSignals, setShowSignals] = useState(true);
  const [showTrendRibbon, setShowTrendRibbon] = useState(true);
  const [showOrderBlocks, setShowOrderBlocks] = useState(true);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showRSI, setShowRSI] = useState(true);
  const [showMACD, setShowMACD] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Regenerate data when ticker or timeframe changes
    const candles = generateCandlestickData(ticker, 50);
    setData(candles);
    setHoveredData(candles[candles.length - 1]);
  }, [ticker, timeframe]);

  if (data.length === 0) return null;

  const currentCandle = hoveredData || data[data.length - 1];
  const isUp = currentCandle.close >= currentCandle.open;
  const priceChange = currentCandle.close - currentCandle.open;
  const priceChangePct = (priceChange / currentCandle.open) * 100;

  // Max and Min calculations for SVG rendering
  const minPrice = Math.min(...data.map((d) => d.low)) * 0.995;
  const maxPrice = Math.max(...data.map((d) => d.high)) * 1.005;
  const priceRange = maxPrice - minPrice || 1;

  const chartHeight = 320;
  const subChartHeight = 80;
  const chartWidth = 800; // viewBox SVG scale width

  const getY = (price: number) => {
    return chartHeight - ((price - minPrice) / priceRange) * (chartHeight - 40) - 20;
  };

  const candleWidth = (chartWidth / data.length) * 0.65;

  return (
    <div className="bg-[#0e121b] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
      {/* Chart Top Action Bar */}
      <div className="bg-[#0b0e14] px-4 py-3 border-b border-gray-800/80 flex flex-wrap items-center justify-between gap-3">
        {/* Ticker Title & OHLC Stats */}
        <div className="flex items-center gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-black text-white font-mono">{ticker}</span>
              <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold px-2 py-0.5 rounded">
                LIVE 1s
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono text-gray-300 mt-0.5">
              <span>
                O: <strong className="text-white">{formatPrice(currentCandle.open, ticker)}</strong>
              </span>
              <span>
                H: <strong className="text-emerald-400">{formatPrice(currentCandle.high, ticker)}</strong>
              </span>
              <span>
                L: <strong className="text-rose-400">{formatPrice(currentCandle.low, ticker)}</strong>
              </span>
              <span>
                C: <strong className="text-white">{formatPrice(currentCandle.close, ticker)}</strong>
              </span>
              <span className={`font-semibold ${isUp ? "text-emerald-400" : "text-rose-400"}`}>
                {isUp ? "+" : ""}
                {priceChangePct.toFixed(2)}%
              </span>
            </div>
          </div>
        </div>

        {/* Indicator Control Toggles */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Chart Type */}
          <div className="bg-gray-900 border border-gray-800 rounded-lg p-1 flex items-center gap-1 text-xs">
            <button
              onClick={() => setChartType("candlestick")}
              className={`px-2 py-1 rounded cursor-pointer transition-all ${
                chartType === "candlestick" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-400 hover:text-white"
              }`}
            >
              Candles
            </button>
            <button
              onClick={() => setChartType("heikinAshi")}
              className={`px-2 py-1 rounded cursor-pointer transition-all ${
                chartType === "heikinAshi" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-400 hover:text-white"
              }`}
            >
              Heikin-Ashi
            </button>
            <button
              onClick={() => setChartType("line")}
              className={`px-2 py-1 rounded cursor-pointer transition-all ${
                chartType === "line" ? "bg-emerald-500 text-gray-950 font-bold" : "text-gray-400 hover:text-white"
              }`}
            >
              Line
            </button>
          </div>

          {/* Timeframe selector */}
          <div className="bg-gray-900 border border-gray-800 rounded-lg p-1 flex items-center gap-1 text-xs font-mono">
            {(["1m", "5m", "15m", "1h", "4h", "1D"] as Timeframe[]).map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`px-2 py-1 rounded transition-all cursor-pointer ${
                  timeframe === tf ? "bg-blue-600 text-white font-bold" : "text-gray-400 hover:text-white"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {onAnalyzeTicker && (
            <button
              onClick={() => onAnalyzeTicker(ticker)}
              className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-gray-950 font-black px-3 py-1.5 rounded-lg text-xs shadow-md shadow-emerald-500/20 hover:opacity-90 transition-all cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 fill-gray-950" />
              Audit with Gemini
            </button>
          )}
        </div>
      </div>

      {/* Indicator Overlay Toolbar */}
      <div className="bg-[#0a0d13] border-b border-gray-800/60 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-300">
        <div className="flex items-center gap-2 font-medium">
          <span className="text-gray-400 text-[11px] uppercase tracking-wider font-semibold">Overlays:</span>
          <button
            onClick={() => setShowSignals(!showSignals)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 cursor-pointer transition-all ${
              showSignals
                ? "bg-emerald-950/60 border-emerald-500/50 text-emerald-300 font-bold"
                : "bg-gray-900 border-gray-800 text-gray-400"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
            AI Signals
          </button>

          <button
            onClick={() => setShowTrendRibbon(!showTrendRibbon)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 cursor-pointer transition-all ${
              showTrendRibbon
                ? "bg-blue-950/60 border-blue-500/50 text-blue-300 font-bold"
                : "bg-gray-900 border-gray-800 text-gray-400"
            }`}
          >
            Trend Ribbon
          </button>

          <button
            onClick={() => setShowOrderBlocks(!showOrderBlocks)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 cursor-pointer transition-all ${
              showOrderBlocks
                ? "bg-purple-950/60 border-purple-500/50 text-purple-300 font-bold"
                : "bg-gray-900 border-gray-800 text-gray-400"
            }`}
          >
            Order Blocks (SMC)
          </button>

          <button
            onClick={() => setShowRSI(!showRSI)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 cursor-pointer transition-all ${
              showRSI
                ? "bg-amber-950/60 border-amber-500/50 text-amber-300 font-bold"
                : "bg-gray-900 border-gray-800 text-gray-400"
            }`}
          >
            RSI 14
          </button>

          <button
            onClick={() => setShowMACD(!showMACD)}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 cursor-pointer transition-all ${
              showMACD
                ? "bg-cyan-950/60 border-cyan-500/50 text-cyan-300 font-bold"
                : "bg-gray-900 border-gray-800 text-gray-400"
            }`}
          >
            MACD Histogram
          </button>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono text-gray-400">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            Order Block Demand: {formatPrice(minPrice, ticker)}
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
            Order Block Supply: {formatPrice(maxPrice, ticker)}
          </span>
        </div>
      </div>

      {/* Main Interactive SVG Chart Canvas */}
      <div ref={containerRef} className="relative p-2 bg-[#090b10] flex-1 min-h-[380px]">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full h-full overflow-visible"
          onMouseLeave={() => setHoveredData(data[data.length - 1])}
        >
          {/* Horizontal Gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
            const price = minPrice + priceRange * pct;
            const y = getY(price);
            return (
              <g key={pct}>
                <line x1="0" y1={y} x2={chartWidth} y2={y} stroke="#1f293d" strokeWidth="1" strokeDasharray="4 4" />
                <text x={chartWidth - 5} y={y - 4} fill="#6b7280" fontSize="10" fontFamily="monospace" textAnchor="end">
                  {formatPrice(price, ticker)}
                </text>
              </g>
            );
          })}

          {/* Smart Money Order Blocks (SMC Demand & Supply Boxes) */}
          {showOrderBlocks && (
            <g>
              {/* Supply Zone */}
              <rect
                x="0"
                y={getY(maxPrice)}
                width={chartWidth}
                height="30"
                fill="url(#supplyGrad)"
                opacity="0.3"
              />
              <text x="10" y={getY(maxPrice) + 18} fill="#f43f5e" fontSize="10" fontWeight="bold" fontFamily="monospace">
                INSTITUTIONAL SUPPLY ZONE (SELL BLOCK)
              </text>

              {/* Demand Zone */}
              <rect
                x="0"
                y={getY(minPrice) - 30}
                width={chartWidth}
                height="30"
                fill="url(#demandGrad)"
                opacity="0.3"
              />
              <text x="10" y={getY(minPrice) - 10} fill="#10b981" fontSize="10" fontWeight="bold" fontFamily="monospace">
                INSTITUTIONAL DEMAND ZONE (BUY BLOCK)
              </text>

              <defs>
                <linearGradient id="supplyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.6" />
                  <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="demandGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.6" />
                </linearGradient>
              </defs>
            </g>
          )}

          {/* AI Trend Ribbon (20 SMA & 50 EMA Ribbon Fill) */}
          {showTrendRibbon && (
            <g>
              <path
                d={data.reduce((acc, point, i) => {
                  const x = (i / (data.length - 1)) * (chartWidth - 60) + 30;
                  const ySma = getY(point.sma20 || point.close);
                  return `${acc} ${i === 0 ? "M" : "L"} ${x} ${ySma}`;
                }, "")}
                fill="none"
                stroke="#10b981"
                strokeWidth="2"
                opacity="0.8"
              />
              <path
                d={data.reduce((acc, point, i) => {
                  const x = (i / (data.length - 1)) * (chartWidth - 60) + 30;
                  const yEma = getY(point.ema50 || point.close);
                  return `${acc} ${i === 0 ? "M" : "L"} ${x} ${yEma}`;
                }, "")}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="1.5"
                strokeDasharray="3 3"
                opacity="0.8"
              />
            </g>
          )}

          {/* Line or Candlestick Plotting */}
          {chartType === "line" ? (
            <path
              d={data.reduce((acc, point, i) => {
                const x = (i / (data.length - 1)) * (chartWidth - 60) + 30;
                const y = getY(point.close);
                return `${acc} ${i === 0 ? "M" : "L"} ${x} ${y}`;
              }, "")}
              fill="none"
              stroke="#10b981"
              strokeWidth="2.5"
            />
          ) : (
            data.map((point, i) => {
              const x = (i / (data.length - 1)) * (chartWidth - 60) + 30;
              const yOpen = getY(point.open);
              const yClose = getY(point.close);
              const yHigh = getY(point.high);
              const yLow = getY(point.low);
              const isGreen = point.close >= point.open;
              const candleColor = isGreen ? "#10b981" : "#f43f5e";

              return (
                <g
                  key={i}
                  onMouseEnter={() => setHoveredData(point)}
                  className="cursor-pointer transition-all hover:opacity-80"
                >
                  {/* Wick */}
                  <line x1={x} y1={yHigh} x2={x} y2={yLow} stroke={candleColor} strokeWidth="1.5" />
                  {/* Body */}
                  <rect
                    x={x - candleWidth / 2}
                    y={Math.min(yOpen, yClose)}
                    width={candleWidth}
                    height={Math.max(2, Math.abs(yClose - yOpen))}
                    fill={candleColor}
                    rx="1"
                  />

                  {/* AI Signal Overlays (BUY / SELL Markers) */}
                  {showSignals && point.signal && (
                    <g transform={`translate(${x}, ${point.signal === "BUY" ? yLow + 18 : yHigh - 18})`}>
                      <rect
                        x="-28"
                        y={point.signal === "BUY" ? "0" : "-22"}
                        width="56"
                        height="20"
                        rx="4"
                        fill={point.signal === "BUY" ? "#10b981" : "#f43f5e"}
                      />
                      <text
                        x="0"
                        y={point.signal === "BUY" ? "14" : "-8"}
                        fill="#000"
                        fontSize="10"
                        fontWeight="900"
                        textAnchor="middle"
                        fontFamily="monospace"
                      >
                        {point.signal} AI
                      </text>
                    </g>
                  )}
                </g>
              );
            })
          )}
        </svg>

        {/* RSI Subchart */}
        {showRSI && (
          <div className="mt-2 pt-2 border-t border-gray-800 bg-[#07090f] p-2 rounded-xl">
            <div className="flex items-center justify-between text-[11px] font-mono text-gray-400 mb-1">
              <span className="text-amber-400 font-bold">RSI (14) Relative Strength Index</span>
              <span>Value: <strong className="text-white">{currentCandle.rsi?.toFixed(1) || "54.2"}</strong></span>
            </div>
            <svg viewBox="0 0 800 50" className="w-full h-12">
              <line x1="0" y1="12" x2="800" y2="12" stroke="#eab308" strokeWidth="1" strokeDasharray="3 3" opacity="0.3" />
              <line x1="0" y1="38" x2="800" y2="38" stroke="#eab308" strokeWidth="1" strokeDasharray="3 3" opacity="0.3" />
              <path
                d={data.reduce((acc, point, i) => {
                  const x = (i / (data.length - 1)) * 740 + 30;
                  const y = 50 - ((point.rsi || 50) / 100) * 50;
                  return `${acc} ${i === 0 ? "M" : "L"} ${x} ${y}`;
                }, "")}
                fill="none"
                stroke="#eab308"
                strokeWidth="1.8"
              />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
};
