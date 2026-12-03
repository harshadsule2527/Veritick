import React from "react";

/** Page title, one line on what the page is for, and the page's main actions. */
export const PageHeader: React.FC<{ title: string; eyebrow?: string; description?: React.ReactNode; actions?: React.ReactNode; meta?: React.ReactNode }> = ({
  title,
  eyebrow,
  description,
  actions,
  meta,
}) => (
  <div>
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="tv-eyebrow mb-1">{eyebrow}</p>}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-serif text-xl font-medium tracking-[-0.01em] text-ink">{title}</h1>
          {meta}
        </div>
        {description && <p className="mt-1 max-w-[72ch] text-sm text-ink-3">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 md:justify-end">{actions}</div>}
    </div>
    <div className="tv-ruler mt-4" aria-hidden />
  </div>
);

/** A bordered section of a page. The header is optional; the body can be flush for tables. */
export const Panel: React.FC<{
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
  as?: "section" | "div" | "form";
  onSubmit?: React.FormEventHandler;
}> = ({ title, description, actions, flush, className = "", bodyClassName = "", children, as: Tag = "section", onSubmit }) => (
  <Tag className={`min-w-0 rounded-lg border border-line bg-surface ${className}`} onSubmit={onSubmit as never}>
    {(title || actions) && (
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          {title && <h2 className="text-sm font-semibold tracking-[-0.005em] text-ink">{title}</h2>}
          {description && <p className="mt-0.5 text-xs text-ink-3">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
    )}
    <div className={`${flush ? "" : "p-4"} ${bodyClassName}`}>{children}</div>
  </Tag>
);

/** A row of figures separated by rules, instead of a grid of cards. */
/** A row of key numbers. `dense` is for eight stats: two rows of four until the screen is wide enough for one row. */
export const StatStrip: React.FC<{ children: React.ReactNode; className?: string; dense?: boolean }> = ({ children, className = "", dense }) => (
  <div
    className={`grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface [&>*]:border-line ${
      dense
        ? "sm:grid-cols-4 2xl:grid-flow-col 2xl:auto-cols-fr 2xl:grid-cols-none max-sm:[&>*:nth-child(odd)]:border-r max-sm:[&>*:nth-child(n+3)]:border-t sm:max-2xl:[&>*:not(:nth-child(4n+1))]:border-l sm:max-2xl:[&>*:nth-child(n+5)]:border-t 2xl:[&>*:not(:first-child)]:border-l"
        : "lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none max-lg:[&>*:nth-child(odd)]:border-r max-lg:[&>*:nth-child(n+3)]:border-t lg:[&>*:not(:first-child)]:border-l"
    } ${className}`}
  >
    {children}
  </div>
);

export const Stat: React.FC<{ label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; tone?: string; loading?: boolean }> = ({
  label,
  value,
  hint,
  tone = "text-ink",
  loading,
}) => (
  <div className="min-w-0 px-4 py-3">
    <p className="tv-eyebrow truncate">{label}</p>
    {loading ? (
      <div className="tv-skeleton mt-1.5 h-6 w-24" />
    ) : (
      <p className={`num mt-0.5 truncate text-md font-semibold ${tone}`}>{value}</p>
    )}
    {hint && <p className="mt-0.5 truncate text-xs text-ink-3">{hint}</p>}
  </div>
);

/** Label/value pairs in two columns. */
export const KeyValues: React.FC<{ items: [React.ReactNode, React.ReactNode, string?][]; className?: string }> = ({ items, className = "" }) => (
  <dl className={`divide-y divide-line text-sm ${className}`}>
    {items.map(([k, v, tone], i) => (
      <div key={i} className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
        <dt className="shrink-0 text-ink-3">{k}</dt>
        <dd className={`num min-w-0 text-right font-medium ${tone ?? "text-ink"}`}>{v}</dd>
      </div>
    ))}
  </dl>
);

/** Underlined tabs for switching views within a page. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  trailing,
}: {
  tabs: { value: T; label: React.ReactNode; badge?: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 border-b border-line">
      <div role="tablist" aria-label={label} className="no-scrollbar -mb-px flex min-w-0 flex-1 gap-5 overflow-x-auto">
        {tabs.map((t) => {
          const active = t.value === value;
          return (
            <button
              key={t.value}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => onChange(t.value)}
              className={`flex h-10 shrink-0 items-center gap-2 border-b-2 text-sm font-medium transition-colors duration-100 ${
                active ? "border-accent text-ink" : "border-transparent text-ink-3 hover:text-ink-2"
              }`}
            >
              {t.label}
              {t.badge}
            </button>
          );
        })}
      </div>
      {trailing && <div className="shrink-0 pb-1">{trailing}</div>}
    </div>
  );
}

/** Horizontal scroller for wide tables, with the table itself. */
export const TableWrap: React.FC<{ children: React.ReactNode; maxHeight?: string; className?: string }> = ({ children, maxHeight, className = "" }) => (
  <div className={`tv-scroll overflow-x-auto ${maxHeight ? "overflow-y-auto" : ""} ${className}`} style={maxHeight ? { maxHeight } : undefined}>
    {children}
  </div>
);
