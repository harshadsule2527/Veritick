import React from "react";
import { Spinner } from "./Feedback";

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger" | "danger-soft" | "buy" | "sell";
type Size = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: React.ReactNode;
  block?: boolean;
}

const VARIANT: Record<Variant, string> = {
  primary: "bg-ink text-ink-inverse hover:bg-ink/85 active:bg-ink/75",
  accent: "bg-accent text-ink-inverse hover:bg-accent/90 active:bg-accent/80",
  secondary: "bg-surface text-ink border border-line-strong hover:bg-hover active:bg-line",
  ghost: "text-ink-2 hover:text-ink hover:bg-hover active:bg-line",
  danger: "bg-down text-white hover:bg-down/90 active:bg-down/80",
  "danger-soft": "text-down border border-down/35 bg-surface hover:bg-down-soft active:bg-down-soft",
  buy: "bg-up text-white hover:bg-up/90 active:bg-up/80",
  sell: "bg-down text-white hover:bg-down/90 active:bg-down/80",
};

const SIZE: Record<Size, string> = {
  sm: "h-7 px-2.5 text-xs gap-1.5 rounded-md",
  md: "h-9 px-3.5 text-sm gap-2 rounded-md",
  lg: "h-11 px-5 text-base gap-2 rounded-lg",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "secondary", size = "md", loading, icon, block, className = "", children, disabled, type = "button", ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center font-medium whitespace-nowrap select-none transition-colors duration-100 disabled:opacity-45 disabled:cursor-not-allowed ${VARIANT[variant]} ${SIZE[size]} ${block ? "w-full" : ""} ${className}`}
      {...rest}
    >
      {loading ? <Spinner className={size === "sm" ? "size-3" : "size-4"} /> : icon}
      {children}
    </button>
  )
);
Button.displayName = "Button";

/** Square icon-only button. Always pass a `label` for screen readers. */
export const IconButton: React.FC<
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { label: string; size?: "sm" | "md"; children: React.ReactNode }
> = ({ label, size = "md", className = "", type = "button", ...rest }) => (
  <button
    type={type}
    aria-label={label}
    title={label}
    className={`inline-flex items-center justify-center rounded-md text-ink-3 hover:text-ink hover:bg-hover active:bg-line transition-colors duration-100 disabled:opacity-40 disabled:cursor-not-allowed ${
      size === "sm" ? "size-7" : "size-9"
    } ${className}`}
    {...rest}
  />
);
