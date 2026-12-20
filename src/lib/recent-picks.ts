import { useSyncExternalStore } from "react";

// Recently picked items per dropdown (e.g. "resident", "staff"), kept on this device so the
// people a nurse works with most are always at the top.

const PREFIX = "haven-recent:";
const MAX_RECENT = 5;
const listeners = new Set<() => void>();
const cache = new Map<string, string[]>();

function read(key: string): string[] {
  const hit = cache.get(key);
  if (hit) return hit;
  let ids: string[] = [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PREFIX + key) ?? "[]");
    ids = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(0, MAX_RECENT) : [];
  } catch {
    ids = [];
  }
  cache.set(key, ids);
  return ids;
}

/** Most recent first, without duplicates, capped. */
export function withRecent(ids: readonly string[], id: string, max = MAX_RECENT): string[] {
  return [id, ...ids.filter((x) => x !== id)].slice(0, max);
}

export function rememberRecent(key: string, id: string) {
  const next = withRecent(read(key), id);
  cache.set(key, next);
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(next));
  } catch {
    // Storage blocked: recents just won't stick
  }
  listeners.forEach((l) => l());
}

const EMPTY: string[] = [];

export function useRecentIds(key: string | undefined): string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (key ? read(key) : EMPTY),
    () => EMPTY,
  );
}
