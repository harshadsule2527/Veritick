import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Check, CircleAlert, X } from "lucide-react";

type ToastTone = "success" | "error";
interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}

const Ctx = createContext<((text: string, tone?: ToastTone) => void) | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const show = useCallback(
    (text: string, tone: ToastTone = "success") => {
      const id = nextId.current++;
      setItems((xs) => [...xs.slice(-2), { id, text, tone }]);
      setTimeout(() => dismiss(id), tone === "error" ? 7000 : 3500);
    },
    [dismiss]
  );

  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex flex-col items-center gap-2 p-4 sm:items-end sm:p-5" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className="tv-pop-in pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-lg bg-ink px-3.5 py-3 text-sm text-ink-inverse shadow-pop"
          >
            {t.tone === "success" ? <Check className="mt-0.5 size-4 shrink-0 text-up" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-down" />}
            <span className="flex-1">{t.text}</span>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="-m-1 rounded p-1 opacity-60 hover:opacity-100">
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
};

export function useToast() {
  const t = useContext(Ctx);
  if (!t) throw new Error("useToast must be used inside ToastProvider");
  return t;
}
