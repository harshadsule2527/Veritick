import React from "react";

/** The TradeVisor mark: two candles inside an ink square. */
export const BrandMark: React.FC<{ className?: string }> = ({ className = "size-6" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden>
    <rect width="24" height="24" rx="6" fill="var(--tv-ink)" />
    <path d="M8.5 5.5v13" stroke="var(--tv-ink-inverse)" strokeOpacity="0.55" strokeWidth="1.25" strokeLinecap="round" />
    <rect x="6.5" y="9" width="4" height="7" rx="1" fill="var(--tv-ink-inverse)" fillOpacity="0.55" />
    <path d="M15.5 4.5v14" stroke="var(--tv-ink-inverse)" strokeWidth="1.25" strokeLinecap="round" />
    <rect x="13.5" y="6.5" width="4" height="9" rx="1" fill="var(--tv-ink-inverse)" />
  </svg>
);

export const Wordmark: React.FC<{ className?: string }> = ({ className = "" }) => (
  <span className={`flex items-center gap-2.5 ${className}`}>
    <BrandMark />
    <span className="text-[15px] font-semibold tracking-[-0.015em] text-ink">TradeVisor</span>
  </span>
);
