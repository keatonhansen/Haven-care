import { useSyncExternalStore } from "react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

/**
 * This browser's staff session (MFA, lock and 12-hour limit live on the server, keyed by this id).
 * Kept in localStorage so every tab on the device shares one session and one lock.
 */
const KEY = "haven-device:staffSession";
const listeners = new Set<() => void>();

export type StaffSessionId = Id<"staff_sessions">;

export function readStaffSession(): StaffSessionId | null {
  try {
    return (localStorage.getItem(KEY) as StaffSessionId | null) ?? null;
  } catch {
    return null;
  }
}

export function writeStaffSession(id: StaffSessionId | null) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the session still works for this tab until reload
  }
  listeners.forEach((l) => l());
}

/** The current session id, or null before sign-in finishes. Pass it to resident reads and audit calls. */
export function useStaffSession(): StaffSessionId | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      const onStorage = (e: StorageEvent) => e.key === KEY && l();
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(l);
        window.removeEventListener("storage", onStorage);
      };
    },
    readStaffSession,
    () => null,
  );
}
