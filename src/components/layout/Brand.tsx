import React from "react";

export const BRAND = {
  name: "Veritick",
  tagline: "Evidence before conviction.",
  description: "Private market-intelligence console: validated, explainable signals for crypto and Indian equities.",
};

/**
 * The Veritick mark: a price path that resolves into a tick (✓) meeting a reference level.
 * It stands for the product's promise: a signal only counts once the evidence checks out.
 */
export const BrandMark: React.FC<{ className?: string }> = ({ className = "size-6" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden>
    <rect width="24" height="24" rx="3" fill="var(--tv-ink)" />
    <path d="M5 7h7" stroke="var(--tv-ink-inverse)" strokeOpacity="0.4" strokeWidth="1.25" strokeLinecap="square" />
    <path d="M4.75 13.25l4.25 4.25L19.25 6.25" fill="none" stroke="var(--tv-accent)" strokeWidth="2.25" strokeLinecap="square" strokeLinejoin="miter" />
  </svg>
);

export const Wordmark: React.FC<{ className?: string }> = ({ className = "" }) => (
  <span className={`flex items-center gap-2.5 ${className}`}>
    <BrandMark />
    <span className="font-serif text-[17px] font-medium tracking-[-0.01em] text-ink">{BRAND.name}</span>
  </span>
);
