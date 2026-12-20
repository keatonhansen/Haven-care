import { useEffect, useMemo } from "react";
import { readSnapshot, saveSnapshot } from "@/lib/offline-cache.ts";

/**
 * Pass a live Convex query result. While it's loaded it is saved on the device;
 * while it isn't (offline, or reopening the app without wifi) the saved copy is returned.
 */
export function useOfflineSnapshot<T>(key: string, live: T | undefined) {
  useEffect(() => {
    if (live !== undefined) saveSnapshot(key, live);
  }, [key, live]);

  const saved = useMemo(() => (live === undefined ? readSnapshot<T>(key) : null), [key, live]);

  if (live !== undefined) return { data: live, fromCache: false, savedAt: null };
  return { data: saved?.data, fromCache: saved !== null, savedAt: saved?.savedAt ?? null };
}
