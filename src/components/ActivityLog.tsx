import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { Checkbox, EmptyState, IconButton, Panel, TableWrap } from "./ui";

interface AuditEvent {
  ts: string;
  event: string;
  data: Record<string, unknown>;
}

const TONE: [RegExp, string][] = [
  [/flatten|server\.error|protection_failed/, "bg-down"],
  [/kill_switch|daily_loss|login_failed|rejected|auto_login|mode_changed/, "bg-warn"],
  [/order\./, "bg-up"],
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
  const [loaded, setLoaded] = useState(false);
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
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const shown = events.filter((e) => !ordersOnly || e.event.startsWith("order.")).slice(0, 100);

  return (
    <Panel
      flush
      title="Activity log"
      description="Orders, mode and kill-switch changes, sign-ins and failures. Stored on the server for a year, shown in your local time."
      actions={
        <>
          <Checkbox checked={ordersOnly} onChange={setOrdersOnly}>
            Orders only
          </Checkbox>
          <IconButton size="sm" label="Refresh activity log" onClick={load}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          </IconButton>
        </>
      }
    >
      {shown.length === 0 ? (
        <EmptyState compact title={loaded ? "No activity yet" : "Loading activity…"} />
      ) : (
        <TableWrap maxHeight="360px">
          <table className="tv-table">
            <thead className="sticky top-0 z-[1]">
              <tr>
                <th className="w-40">Time</th>
                <th className="w-56">Event</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e, i) => (
                <tr key={`${e.ts}-${i}`}>
                  <td className="!h-9 text-xs">
                    {new Date(e.ts).toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </td>
                  <td className="!h-9">
                    <span className="flex items-center gap-2 text-xs font-medium text-ink">
                      <span className={`size-1.5 shrink-0 rounded-full ${TONE.find(([re]) => re.test(e.event))?.[1] ?? "bg-line-strong"}`} aria-hidden />
                      {e.event}
                    </span>
                  </td>
                  <td className="!h-9 max-w-0 truncate font-mono text-xs text-ink-3" title={summarize(e.data)}>
                    {summarize(e.data)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Panel>
  );
};
