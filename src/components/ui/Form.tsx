import React, { useId } from "react";
import { ChevronDown } from "lucide-react";

const control =
  "w-full h-9 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 num " +
  "transition-[border-color,box-shadow] duration-100 hover:border-ink-3 " +
  "focus:outline-none focus:border-ink focus:ring-2 focus:ring-ink/12 " +
  "disabled:bg-sunken disabled:text-ink-3 disabled:cursor-not-allowed disabled:hover:border-line-strong " +
  "aria-[invalid=true]:border-down aria-[invalid=true]:focus:ring-down/15";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { suffix?: React.ReactNode }>(
  ({ className = "", suffix, ...rest }, ref) =>
    suffix ? (
      <div className="relative">
        <input ref={ref} className={`${control} pr-14 ${className}`} {...rest} />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-ink-3">{suffix}</span>
      </div>
    ) : (
      <input ref={ref} className={`${control} ${className}`} {...rest} />
    )
);
Input.displayName = "Input";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className = "", children, ...rest }, ref) => (
    <div className="relative">
      <select ref={ref} className={`${control} appearance-none pr-8 ${className}`} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
    </div>
  )
);
Select.displayName = "Select";

interface FieldProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  /** Shown at the right of the label row, e.g. a live value. */
  aside?: React.ReactNode;
  className?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => React.ReactNode;
}

/** Label, control, then hint or error. Wires up ids so the label and messages are announced. */
export const Field: React.FC<FieldProps> = ({ label, hint, error, aside, className = "", children }) => {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-ink-2">
          {label}
        </label>
        {aside && <span className="text-xs text-ink-3 num">{aside}</span>}
      </div>
      {children({ id, "aria-describedby": hint || error ? msgId : undefined, "aria-invalid": error ? true : undefined })}
      {(error || hint) && (
        <p id={msgId} className={`mt-1.5 text-xs ${error ? "text-down" : "text-ink-3"}`}>
          {error || hint}
        </p>
      )}
    </div>
  );
};

export interface SegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
  title?: string;
}

/** A row of mutually exclusive options (timeframes, modes, filters). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = "md",
  className = "",
  activeClassName,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
  className?: string;
  /** Override the selected style for one option, e.g. red for LIVE. */
  activeClassName?: (v: T) => string | undefined;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex items-center rounded-md bg-hover p-0.5 ${className}`}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={o.disabled}
            title={o.title}
            onClick={() => !active && onChange(o.value)}
            className={`num whitespace-nowrap rounded-[5px] font-medium transition-colors duration-100 disabled:opacity-40 disabled:cursor-not-allowed ${
              size === "sm" ? "h-6 px-2 text-xs" : "h-8 px-3 text-sm"
            } ${
              active
                ? activeClassName?.(o.value) ?? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-raised"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** An on/off chip, e.g. a chart overlay. The swatch doubles as the series legend. */
export const ToggleChip: React.FC<{ pressed: boolean; onChange: (v: boolean) => void; swatch?: string; children: React.ReactNode }> = ({
  pressed,
  onChange,
  swatch,
  children,
}) => (
  <button
    type="button"
    aria-pressed={pressed}
    onClick={() => onChange(!pressed)}
    className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors duration-100 ${
      pressed ? "border-line-strong bg-surface text-ink" : "border-transparent text-ink-3 hover:text-ink-2 hover:bg-hover"
    }`}
  >
    {swatch && <span className="h-0.5 w-3 rounded-full" style={{ background: pressed ? swatch : "var(--tv-line-strong)" }} aria-hidden />}
    {children}
  </button>
);

export const Checkbox: React.FC<{ checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }> = ({ checked, onChange, children }) => (
  <label className="inline-flex items-center gap-2 text-xs text-ink-2 select-none cursor-pointer">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-3.5 accent-[var(--tv-ink)] cursor-pointer" />
    {children}
  </label>
);
