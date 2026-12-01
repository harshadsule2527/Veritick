import React from "react";
import { ECONOMIC_CALENDAR } from "../data/mockData";
import { Newspaper, AlertTriangle, Clock, Globe } from "lucide-react";

export const EconomicCalendar: React.FC = () => {
  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="bg-[#0e121b] border border-gray-800 p-6 rounded-2xl shadow-xl">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <Newspaper className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-black text-white">TradeVisor Macroeconomic & High-Impact News Calendar</h2>
            <p className="text-xs text-gray-400">
              Live tracking of central bank rate announcements, CPI inflation prints, NFP employment figures, and tech earnings that drive market volatility.
            </p>
          </div>
        </div>
      </div>

      {/* Events Table */}
      <div className="bg-[#0e121b] border border-gray-800 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400 uppercase text-[10px]">
                <th className="py-3 px-3">Time</th>
                <th className="py-3 px-3">Country</th>
                <th className="py-3 px-3">Economic Event</th>
                <th className="py-3 px-3">Impact Level</th>
                <th className="py-3 px-3">Actual</th>
                <th className="py-3 px-3">Forecast</th>
                <th className="py-3 px-3">Previous</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60 text-gray-300">
              {ECONOMIC_CALENDAR.map((ev) => {
                const isHigh = ev.impact === "HIGH";
                return (
                  <tr key={ev.id} className="hover:bg-gray-900/50 transition-all">
                    <td className="py-3 px-3 text-gray-400 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-gray-500" />
                      {ev.time}
                    </td>
                    <td className="py-3 px-3 font-bold text-white">
                      <span className="bg-gray-800 border border-gray-700 px-2 py-0.5 rounded text-[11px]">
                        {ev.country}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-bold text-white text-sm">{ev.event}</td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 w-fit ${
                          isHigh ? "bg-rose-950/80 text-rose-300 border border-rose-500/40" : "bg-amber-950/80 text-amber-300 border border-amber-500/40"
                        }`}
                      >
                        {isHigh && <AlertTriangle className="w-3 h-3 text-rose-400" />}
                        {ev.impact}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-black text-emerald-400 text-sm">{ev.actual}</td>
                    <td className="py-3 px-3 text-gray-400">{ev.forecast}</td>
                    <td className="py-3 px-3 text-gray-400">{ev.previous}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
