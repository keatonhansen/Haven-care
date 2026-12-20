import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { UnsavedContext } from "./unsaved-context.ts";

// Unsaved-changes protection for the resident page. Each section that is being edited reports
// whether it has changes. While any do:
//   - closing or reloading the browser tab shows the browser's "Leave site?" prompt
//   - clicking any in-app link (sidebar, search, links inside the page) asks first
//   - switching profile tabs or pressing Back asks first (via `confirmLeave`)
// The app uses a declarative router, which has no navigation blocker, so links are caught here.

const LEAVE_PROMPT = {
  title: "Discard unsaved changes?",
  description: "You have edits that haven't been saved. If you leave now they will be lost.",
  confirmLabel: "Discard changes",
  cancelLabel: "Keep editing",
  destructive: true,
};

function internalPath(anchor: HTMLAnchorElement): string | null {
  if (anchor.target && anchor.target !== "_self") return null;
  if (anchor.hasAttribute("download")) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  const next = url.pathname + url.search + url.hash;
  const here = window.location.pathname + window.location.search + window.location.hash;
  return next === here ? null : next;
}

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const [dirtyKeys, setDirtyKeys] = useState<ReadonlySet<string>>(new Set());
  const { confirm, ConfirmDialog } = useConfirm();
  const navigate = useNavigate();
  const hasChanges = dirtyKeys.size > 0;
  // Read inside listeners without re-subscribing on every change
  const hasChangesRef = useRef(hasChanges);
  hasChangesRef.current = hasChanges;

  const setDirty = useCallback((key: string, dirty: boolean) => {
    setDirtyKeys((prev) => {
      if (prev.has(key) === dirty) return prev;
      const next = new Set(prev);
      if (dirty) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const confirmLeave = useCallback(async () => {
    if (!hasChangesRef.current) return true;
    const ok = await confirm(LEAVE_PROMPT);
    if (ok) setDirtyKeys(new Set());
    return ok;
  }, [confirm]);

  // Browser-level: reload, close tab, type a new address
  useEffect(() => {
    if (!hasChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasChanges]);

  // In-app links: caught in the capture phase, before the router's own click handler runs
  useEffect(() => {
    if (!hasChanges) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const path = internalPath(anchor);
      if (!path) return;
      e.preventDefault();
      e.stopPropagation();
      void confirmLeave().then((ok) => ok && navigate(path));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [hasChanges, confirmLeave, navigate]);

  const value = useMemo(() => ({ setDirty, confirmLeave, hasChanges }), [setDirty, confirmLeave, hasChanges]);
  return (
    <UnsavedContext.Provider value={value}>
      {children}
      {ConfirmDialog}
    </UnsavedContext.Provider>
  );
}
