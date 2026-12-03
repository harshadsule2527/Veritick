import { useEffect, useState } from "react";

/**
 * Hash routing: `#/analysis?i=NSE:RELIANCE&tf=1D`. Pages and their state live in the URL, so a
 * reload, the back button and a copied link all land on the same view.
 */

export type PageId = "overview" | "markets" | "analysis" | "scanner" | "lab" | "performance" | "trade" | "pine" | "position-size" | "settings";

export const PAGE_IDS: PageId[] = ["overview", "markets", "analysis", "scanner", "lab", "performance", "trade", "pine", "position-size", "settings"];

/** Old slugs keep working. */
const ALIASES: Record<string, PageId> = { terminal: "analysis", backtest: "lab", "ai-analysis": "analysis" };

export interface Route {
  page: PageId;
  params: URLSearchParams;
}

export function parseHash(hash = window.location.hash): Route {
  const raw = hash.replace(/^#\/?/, "");
  const [slug, qs = ""] = raw.split("?");
  const page = (PAGE_IDS as string[]).includes(slug) ? (slug as PageId) : ALIASES[slug] ?? "overview";
  return { page, params: new URLSearchParams(qs) };
}

export function href(page: PageId, params?: Record<string, string | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== "") qs.set(k, v);
  const s = qs.toString();
  return `#/${page}${s ? `?${s}` : ""}`;
}

export function navigate(page: PageId, params?: Record<string, string | undefined>, opts: { replace?: boolean } = {}) {
  const next = href(page, params);
  if (window.location.hash === next) return;
  if (opts.replace) {
    history.replaceState(null, "", next);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = next.slice(1);
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

/** Opens the analysis workspace for an instrument. */
export const openAnalysis = (id: string, tf?: string) => navigate("analysis", { i: id, tf });
