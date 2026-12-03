import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { api, errorMessage } from "../../lib/api";
import { assetLabel, compactMoney, type RegistryInstrument } from "../../lib/intel";
import { price } from "../../lib/format";
import { Spinner } from "../ui";
import { Change } from "./kit";

/**
 * Search every instrument in the registry: crypto perpetuals, NSE and BSE equities, indices.
 * Matches symbol, name words and ISIN. Keyboard: ↑ ↓ to move, Enter to open, Esc to close.
 */
export const SearchDialog: React.FC<{ open: boolean; onClose: () => void; onPick: (id: string) => void; title?: string }> = ({ open, onClose, onPick, title = "Search instruments" }) => {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<RegistryInstrument[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    setQ("");
    setItems([]);
    setActive(0);
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prev;
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    const term = q.trim();
    if (!open || !term) {
      setItems([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const d = await api<{ items: RegistryInstrument[] }>(`/api/search?q=${encodeURIComponent(term)}`);
        if (!cancelled) {
          setItems(d.items);
          setActive(0);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  if (!open) return null;

  const pick = (i: RegistryInstrument) => {
    onPick(i.id);
    onClose();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && items[active]) {
      e.preventDefault();
      pick(items[active]);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-3 pt-[10vh]" onKeyDown={onKey}>
      <div className="tv-fade-in absolute inset-0 bg-[rgb(10_12_15/0.45)]" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={title} className="tv-pop-in relative w-full max-w-xl overflow-hidden rounded-lg border border-line bg-raised shadow-pop">
        <div className="flex items-center gap-2.5 border-b border-line px-3.5">
          <Search className="size-4 shrink-0 text-ink-3" aria-hidden />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Symbol, company, or ISIN: BTC, Reliance, HDFC Bank, NIFTY 50"
            className="h-12 w-full bg-transparent text-base text-ink placeholder:text-ink-3 focus:outline-none"
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="vt-search-results"
            aria-activedescendant={items[active] ? `vt-search-${active}` : undefined}
          />
          {loading && <Spinner className="size-4 text-ink-3" />}
          <kbd className="hidden shrink-0 rounded-sm border border-line px-1.5 text-2xs text-ink-3 sm:inline">Esc</kbd>
        </div>
        <ul id="vt-search-results" role="listbox" className="tv-scroll max-h-[60vh] overflow-y-auto py-1">
          {error && <li className="px-4 py-3 text-sm text-down">{error}</li>}
          {!error && q.trim() && !loading && items.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-3">No instrument matches “{q.trim()}”.</li>}
          {!q.trim() && (
            <li className="px-4 py-5 text-sm text-ink-3">
              Every Binance USDT perpetual, every NSE and BSE equity, and the main NSE and BSE indices. Results show the venue so NSE and BSE listings of the same company are never confused.
            </li>
          )}
          {items.map((i, n) => (
            <li
              key={i.id}
              id={`vt-search-${n}`}
              role="option"
              aria-selected={n === active}
              onMouseEnter={() => setActive(n)}
              onClick={() => pick(i)}
              className={`flex cursor-pointer items-center gap-3 px-3.5 py-2 ${n === active ? "bg-hover" : ""}`}
            >
              <span className="w-14 shrink-0 text-2xs font-medium uppercase tracking-[0.06em] text-ink-3">{i.venue === "BINANCE" ? "Crypto" : i.assetClass === "index" ? "Index" : i.venue}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">
                  {i.symbol}
                  {i.tags.includes("BSE only") && <span className="ml-2 text-2xs font-normal text-ink-3">BSE only</span>}
                </span>
                <span className="block truncate text-xs text-ink-3">
                  {i.name} · {assetLabel(i)}
                  {i.isin ? ` · ${i.isin}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="num block text-sm text-ink">{i.metrics.last !== undefined ? price(i.metrics.last, i.currency === "INR" ? "INR" : "") : "—"}</span>
                <span className="block text-xs">
                  <Change v={i.metrics.changePercent} />
                  {i.metrics.turnover !== undefined && <span className="num ml-2 text-ink-3">{compactMoney(i.metrics.turnover, i.currency)}</span>}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body
  );
};
