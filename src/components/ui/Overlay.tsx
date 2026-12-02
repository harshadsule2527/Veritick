import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "./Button";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Escape to close, Tab stays inside, focus returns to the opener afterwards, page doesn't scroll behind. */
function useModalBehaviour(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = node?.querySelector<HTMLElement>("[data-autofocus]") ?? node?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === "Tab" && node) {
        const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (!items.length) return;
        const [a, b] = [items[0], items[items.length - 1]];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
  }, [open, ref]);
}

export const Dialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  tone?: "default" | "danger";
  width?: string;
}> = ({ open, onClose, title, description, children, footer, tone = "default", width = "max-w-md" }) => {
  const ref = useRef<HTMLDivElement>(null);
  useModalBehaviour(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div className="tv-fade-in absolute inset-0 bg-[rgb(10_12_15/0.5)]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tv-dialog-title"
        className={`tv-pop-in relative w-full ${width} max-h-[92vh] overflow-y-auto rounded-t-xl border bg-raised shadow-pop sm:rounded-xl ${
          tone === "danger" ? "border-live/50" : "border-line"
        }`}
      >
        {tone === "danger" && <div className="h-1 rounded-t-xl bg-live" aria-hidden />}
        <div className="flex items-start justify-between gap-4 px-5 pt-5">
          <div className="min-w-0">
            <h2 id="tv-dialog-title" className="text-md font-semibold text-ink">
              {title}
            </h2>
            {description && <p className="mt-1 text-sm text-ink-3">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1.5 -mt-1 rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
        {children && <div className="px-5 pt-4">{children}</div>}
        {footer && <div className="flex flex-col-reverse gap-2 px-5 pb-5 pt-5 sm:flex-row sm:justify-end">{footer}</div>}
        {!footer && <div className="pb-5" />}
      </div>
    </div>,
    document.body
  );
};

export const Drawer: React.FC<{ open: boolean; onClose: () => void; label: string; children: React.ReactNode; width?: string }> = ({
  open,
  onClose,
  label,
  children,
  width = "max-w-md",
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useModalBehaviour(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="tv-fade-in absolute inset-0 bg-[rgb(10_12_15/0.35)]" onClick={onClose} aria-hidden />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className={`tv-slide-in relative flex h-full w-full ${width} flex-col border-l border-line bg-surface shadow-pop`}>
        {children}
      </div>
    </div>,
    document.body
  );
};

// ---------- Confirmation ----------

export interface ConfirmOptions {
  title: string;
  body?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
}

const ConfirmCtx = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null);

/** `await confirm({...})` resolves true only when the owner presses the confirm button. */
export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [req, setReq] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);

  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setReq({ ...o, resolve })), []);
  const close = (v: boolean) => {
    req?.resolve(v);
    setReq(null);
  };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Dialog
        open={Boolean(req)}
        onClose={() => close(false)}
        title={req?.title}
        tone={req?.tone}
        footer={
          <>
            <Button onClick={() => close(false)} data-autofocus>
              {req?.cancelLabel ?? "Cancel"}
            </Button>
            <Button variant={req?.tone === "danger" ? "danger" : "primary"} onClick={() => close(true)}>
              {req?.confirmLabel}
            </Button>
          </>
        }
      >
        {req?.body && <div className="text-sm text-ink-2">{req.body}</div>}
      </Dialog>
    </ConfirmCtx.Provider>
  );
};

export function useConfirm() {
  const c = useContext(ConfirmCtx);
  if (!c) throw new Error("useConfirm must be used inside ConfirmProvider");
  return c;
}

// ---------- Tooltip ----------

/** A small label on hover or keyboard focus. Works around disabled buttons by wrapping them. */
export const Tooltip: React.FC<{
  content?: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "bottom";
  /** "end" keeps the bubble inside the viewport for triggers near the right edge. */
  align?: "center" | "end";
  className?: string;
}> = ({ content, children, side = "top", align = "center", className = "" }) => {
  if (!content) return <>{children}</>;
  return (
    <span className={`group/tip relative inline-flex ${className}`}>
      {children}
      <span
        role="tooltip"
        className={`tv-fade-in pointer-events-none absolute z-50 hidden w-max max-w-64 rounded-md bg-ink px-2.5 py-1.5 text-xs leading-snug text-ink-inverse shadow-pop group-hover/tip:block group-focus-within/tip:block ${
          align === "end" ? "right-0" : "left-1/2 -translate-x-1/2"
        } ${side === "top" ? "bottom-full mb-2" : "top-full mt-2"}`}
      >
        {content}
      </span>
    </span>
  );
};
