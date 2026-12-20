import { createContext, useContext, useEffect } from "react";

// Shared state for the unsaved-changes warning on the resident page (provider in unsaved-changes.tsx).

export type UnsavedCtx = {
  setDirty: (key: string, dirty: boolean) => void;
  /** Resolves true when there is nothing unsaved or the person chose to discard it */
  confirmLeave: () => Promise<boolean>;
  hasChanges: boolean;
};

export const UnsavedContext = createContext<UnsavedCtx | null>(null);

const NOOP: UnsavedCtx = { setDirty: () => {}, confirmLeave: async () => true, hasChanges: false };

/** Outside the provider (e.g. a tab reused on another page) this is a harmless no-op. */
export function useUnsavedChanges(): UnsavedCtx {
  return useContext(UnsavedContext) ?? NOOP;
}

/** Reports one section's unsaved state; cleared automatically when the section closes. */
export function useDirtyFlag(key: string, dirty: boolean) {
  const { setDirty } = useUnsavedChanges();
  useEffect(() => {
    setDirty(key, dirty);
    return () => setDirty(key, false);
  }, [key, dirty, setDirty]);
}
