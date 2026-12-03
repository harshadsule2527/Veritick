import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import type { Watchlist } from "./intel";

/**
 * Watchlists live on the server (one owner, many devices). This tiny store shares them between the
 * shell's watchlist strip and the pages that add or remove instruments.
 */

let lists: Watchlist[] | null = null;
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

async function load() {
  if (!loading) {
    loading = api<{ watchlists: Watchlist[] }>("/api/watchlists")
      .then((d) => {
        lists = d.watchlists;
        emit();
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

export async function saveWatchlists(next: Watchlist[]) {
  const prev = lists;
  lists = next;
  emit();
  try {
    const d = await api<{ watchlists: Watchlist[] }>("/api/watchlists", { method: "PUT", body: next });
    lists = d.watchlists;
    emit();
  } catch (err) {
    lists = prev;
    emit();
    throw err;
  }
}

/** Adds or removes an instrument in a list (the first list by default). Returns true when added. */
export async function toggleInWatchlist(id: string, listId?: string): Promise<boolean> {
  if (!lists) await load();
  const all = lists ?? [];
  const target = all.find((l) => l.id === listId) ?? all[0];
  if (!target) return false;
  const has = target.items.includes(id);
  await saveWatchlists(all.map((l) => (l.id === target.id ? { ...l, items: has ? l.items.filter((x) => x !== id) : [...l.items, id] } : l)));
  return !has;
}

export function useWatchlists() {
  const value = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => lists
  );
  useEffect(() => {
    if (!lists) load().catch(() => undefined);
  }, []);
  return value;
}

export const inAnyWatchlist = (all: Watchlist[] | null, id: string) => Boolean(all?.some((l) => l.items.includes(id)));
