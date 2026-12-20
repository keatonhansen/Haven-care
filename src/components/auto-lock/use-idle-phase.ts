import { useEffect, useRef, useState } from "react";
import { idlePhase, type IdlePhase } from "@/convex/autoLockLogic.ts";

const LAST_ACTIVE_KEY = "abbington-device:lastActive";
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove", "scroll"] as const;
// Writing on every mouse move is wasteful; a few seconds of slack doesn't matter
const SAVE_EVERY_MS = 5000;

function readStored(): number {
  try {
    return Number(localStorage.getItem(LAST_ACTIVE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveStored(at: number) {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(at));
  } catch {
    // Storage blocked: this tab still tracks its own activity
  }
}

/**
 * Tracks how long this device has been untouched. Activity in any tab counts, so a
 * nurse working in one tab isn't signed out by another. Time is measured from timestamps,
 * so a tablet that slept with the app open is handled the moment it wakes.
 */
export function useIdlePhase(limitMinutes: number | null): { phase: IdlePhase; stillHere: () => void } {
  const lastActive = useRef(Date.now());
  const lastSaved = useRef(0);
  const [phase, setPhase] = useState<IdlePhase>({ phase: "active" });
  // While the warning is up, moving the mouse shouldn't dismiss it; only the button does
  const warning = useRef(false);

  const markActive = (force = false) => {
    if (warning.current && !force) return;
    const now = Date.now();
    lastActive.current = now;
    if (force || now - lastSaved.current > SAVE_EVERY_MS) {
      lastSaved.current = now;
      saveStored(now);
    }
  };

  useEffect(() => {
    if (limitMinutes === null) {
      warning.current = false;
      setPhase({ phase: "active" });
      return;
    }
    // Starting the timer counts as activity: the person just signed in or opened the app
    lastActive.current = Date.now();
    saveStored(lastActive.current);

    const onActivity = () => markActive();
    const tick = () => {
      const idleMs = Date.now() - Math.max(lastActive.current, readStored());
      const next = idlePhase(idleMs, limitMinutes);
      warning.current = next.phase === "warning";
      setPhase((prev) => (prev.phase === next.phase && (next.phase !== "warning" || (prev.phase === "warning" && prev.secondsLeft === next.secondsLeft)) ? prev : next));
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", tick);
    const id = window.setInterval(tick, 1000);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity, { capture: true }));
      document.removeEventListener("visibilitychange", tick);
      window.clearInterval(id);
    };
  }, [limitMinutes]);

  return {
    phase,
    stillHere: () => {
      warning.current = false;
      markActive(true);
      setPhase({ phase: "active" });
    },
  };
}
