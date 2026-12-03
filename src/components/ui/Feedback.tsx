import React from "react";
import { AlertTriangle, CircleAlert, Info, X } from "lucide-react";

export const Spinner: React.FC<{ className?: string; label?: string }> = ({ className = "size-4", label }) => (
  <svg viewBox="0 0 16 16" className={`animate-spin shrink-0 ${className}`} role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
    <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className = "h-4 w-full" }) => <div className={`tv-skeleton ${className}`} aria-hidden />;

type NoticeTone = "error" | "warning" | "info";

const NOTICE: Record<NoticeTone, { box: string; icon: React.ReactNode }> = {
  error: { box: "bg-down-soft text-ink border-down/30", icon: <CircleAlert className="size-4 text-down" /> },
  warning: { box: "bg-warn-soft text-ink border-warn/30", icon: <AlertTriangle className="size-4 text-warn" /> },
  info: { box: "bg-sunken text-ink-2 border-line", icon: <Info className="size-4 text-ink-3" /> },
};

/** Inline message. Errors say what happened and what to do next. */
export const Notice = React.forwardRef<
  HTMLDivElement,
  { tone?: NoticeTone; title?: React.ReactNode; children?: React.ReactNode; onDismiss?: () => void; action?: React.ReactNode; className?: string }
>(({ tone = "info", title, children, onDismiss, action, className = "" }, ref) => (
  <div
    ref={ref}
    role={tone === "info" ? "status" : "alert"}
    className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${NOTICE[tone].box} ${className}`}
  >
    <span className="mt-0.5 shrink-0">{NOTICE[tone].icon}</span>
    <div className="min-w-0 flex-1">
      {title && <p className="font-medium text-ink">{title}</p>}
      {children && <div className={`${title ? "mt-0.5" : ""} text-ink-2 [&_strong]:text-ink [&_strong]:font-medium`}>{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
    {onDismiss && (
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="-m-1 rounded p-1 text-ink-3 hover:text-ink">
        <X className="size-4" />
      </button>
    )}
  </div>
));
Notice.displayName = "Notice";

/** What to show when there is nothing yet, and what to do about it. */
export const EmptyState: React.FC<{ title: string; children?: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode; compact?: boolean }> = ({
  title,
  children,
  action,
  icon,
  compact,
}) => (
  <div className={`flex flex-col items-center justify-center text-center ${compact ? "py-8 px-4" : "py-14 px-6"}`}>
    {icon && <div className="mb-3 text-ink-3">{icon}</div>}
    <p className="text-sm font-medium text-ink">{title}</p>
    {children && <div className="mt-1 max-w-sm text-sm text-ink-3">{children}</div>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

type BadgeTone = "neutral" | "up" | "down" | "warn" | "live" | "solid" | "accent" | "outline";

const BADGE: Record<BadgeTone, string> = {
  neutral: "bg-hover text-ink-2",
  up: "bg-up-soft text-up",
  down: "bg-down-soft text-down",
  warn: "bg-warn-soft text-warn",
  live: "bg-live text-white",
  solid: "bg-ink text-ink-inverse",
  accent: "bg-accent-soft text-accent",
  outline: "border border-line-strong text-ink-2",
};

export const Badge: React.FC<{ tone?: BadgeTone; children: React.ReactNode; className?: string; dot?: boolean; title?: string }> = ({
  tone = "neutral",
  children,
  className = "",
  dot,
  title,
}) => (
  <span title={title} className={`inline-flex h-5 items-center gap-1.5 rounded px-1.5 text-xs font-medium whitespace-nowrap ${BADGE[tone]} ${className}`}>
    {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
    {children}
  </span>
);

/** A status light with a label: market sessions, broker connections. */
export const StatusDot: React.FC<{ on: boolean; tone?: "up" | "warn" | "live"; className?: string }> = ({ on, tone = "up", className = "" }) => (
  <span
    className={`inline-block size-2 shrink-0 rounded-full ${on ? (tone === "up" ? "bg-up" : tone === "warn" ? "bg-warn" : "bg-live") : "bg-line-strong"} ${className}`}
    aria-hidden
  />
);
