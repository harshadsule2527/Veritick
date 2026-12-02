import React, { useCallback, useEffect, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { api } from "../lib/api";

interface AuditEvent {
  ts: string;
  event: string;
  data: Record<string, unknown>;
}

const TONE: [RegExp, string][] = [
  [/flatten|server\.error|protection_failed/, "text-rose-400"],
  [/kill_switch|daily_loss|login_failed|rejected|auto_login|mode_changed/, "text-amber-300"],
  [/order\./, "text-emerald-300"],
];

const summarize = (d: Record<string, unknown>) =>
  Object.entries(d)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .slice(0, 6)
    .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join("  ");

/** The server's audit trail: orders, mode and kill-switch changes, sign-ins, failures. */
export const ActivityLog: React.FC = () => {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [ordersOnly, setOrdersOnly] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEvents((await api<{ events: AuditEvent[] }>("/api/audit?limit=200")).events);
    } catch {
      // The panel is informational; the rest of the page reports errors.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const shown = events.filter((e) => !ordersOnly || e.event.startsWith("order.")).slice(0, 100);

  return (
    <div className="bg-[#0e121b] border border-gray-800 rounded-2xl shadow-xl p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800 pb-3">
        <h3 className="text-lg font-black text-white flex items-center gap-2">
          <History className="w-5 h-5 text-gray-400" /> Activity log
        </h3>
        <div className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-gray-400 cursor-pointer">
            <input type="checkbox" checked={ordersOnly} onChange={(e) => setOrdersOnly(e.target.checked)} /> Orders only
          </label>
          <button onClick={load} className="p-1.5 text-gray-400 hover:text-white cursor-pointer" aria-label="Refresh activity log">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>
      <p className="text-[11px] text-gray-500">Stored on the server and kept for a year. Times are your local time.</p>
      {shown.length === 0 ? (
        <p className="text-xs text-gray-500 font-mono py-4 text-center">No activity yet.</p>
      ) : (
        <div className="max-h-80 overflow-y-auto font-mono text-[11px] divide-y divide-gray-800/60">
          {shown.map((e, i) => (
            <div key={`${e.ts}-${i}`} className="py-1.5 flex gap-3">
              <span className="text-gray-500 shrink-0">{new Date(e.ts).toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
              <span className={`shrink-0 font-bold ${TONE.find(([re]) => re.test(e.event))?.[1] ?? "text-gray-300"}`}>{e.event}</span>
              <span className="text-gray-400 break-all">{summarize(e.data)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
