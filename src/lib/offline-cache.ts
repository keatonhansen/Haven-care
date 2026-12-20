// Saves the last loaded copy of floor screens (Med Pass, charting, run sheets) on this
// device so staff can still read them when wifi drops. Cleared on sign out.

const PREFIX = "abbington-offline:";
const SESSION_KEY = `${PREFIX}currentUser`;

export type Snapshot<T> = { savedAt: string; data: T };

export function saveSnapshot<T>(key: string, data: T): void {
  try {
    const snap: Snapshot<T> = { savedAt: new Date().toISOString(), data };
    localStorage.setItem(PREFIX + key, JSON.stringify(snap));
    pruneOld();
  } catch {
    // Storage full or blocked: offline copy is best-effort, the live app still works
  }
}

const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

// Day-keyed snapshots would pile up forever; drop anything older than a few days
function pruneOld() {
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(PREFIX) || k === SESSION_KEY) continue;
    const snap = readSnapshot<unknown>(k.slice(PREFIX.length));
    if (!snap || new Date(snap.savedAt).getTime() < cutoff) localStorage.removeItem(k);
  }
}

export function readSnapshot<T>(key: string): Snapshot<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && "savedAt" in parsed && "data" in parsed) {
      return parsed as Snapshot<T>;
    }
    return null;
  } catch {
    return null;
  }
}

/** A saved signed-in user means this device may open the floor screens offline. */
export function hasOfflineSession(): boolean {
  return readSnapshot<unknown>("currentUser")?.data != null;
}

export function clearOfflineData(): void {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // Nothing to clear
  }
}
