import { useSyncExternalStore } from "react";

// Whether this device is a shared one (nurse-station tablet, front desk PC). Kept on the
// device itself, outside the offline cache, so it survives each person signing out.

const KEY = "abbington-device:shared";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setSharedDevice(shared: boolean): void {
  try {
    if (shared) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the choice just won't stick
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Other tabs on the same device
  const onStorage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSharedDevice(): [boolean, (shared: boolean) => void] {
  const shared = useSyncExternalStore(subscribe, read, () => false);
  return [shared, setSharedDevice];
}
