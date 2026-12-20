import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

const KEY = "haven.staffSession";
// Per tab: closing the tab drops the session, which suits shared workstations.
export const loadSessionId = () => (sessionStorage.getItem(KEY) as Id<"staffSessions"> | null);
export const saveSessionId = (id: Id<"staffSessions"> | null) => (id ? sessionStorage.setItem(KEY, id) : sessionStorage.removeItem(KEY));

type Ctx = { sessionId: Id<"staffSessions">; caps: string[]; can: (c: string) => boolean; user: { _id: Id<"users">; name: string; role: string; title: string | null } };
const SessionContext = createContext<Ctx | null>(null);
export function useSession() {
  const c = useContext(SessionContext);
  if (!c) throw new Error("useSession outside SessionProvider");
  return c;
}

const IDLE_MS = 10 * 60_000;
const HEARTBEAT_EVERY_MS = 60_000;

/**
 * Keeps the server's idle timer in step with real use of this screen:
 * a heartbeat at most once a minute while someone is using it, and a lock
 * a little before the server would lock anyway, so the screen never shows data
 * the server has stopped serving.
 */
function useIdleLock(sessionId: Id<"staffSessions">) {
  const heartbeat = useMutation(api.sessions.heartbeat);
  const lock = useMutation(api.sessions.lock);
  const lastInput = useRef(Date.now());
  const lastServerTouch = useRef(Date.now());
  useEffect(() => {
    const onInput = () => { lastInput.current = Date.now(); };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, onInput, { passive: true }));
    const tick = setInterval(() => {
      const now = Date.now();
      if (lastInput.current > lastServerTouch.current && now - lastServerTouch.current >= HEARTBEAT_EVERY_MS) {
        lastServerTouch.current = now;
        heartbeat({ sessionId }).catch(() => lock({ sessionId }).catch(() => {}));
      } else if (now - lastServerTouch.current >= IDLE_MS - 20_000) {
        lock({ sessionId }).catch(() => {});
      }
    }, 10_000);
    return () => { clearInterval(tick); events.forEach((e) => window.removeEventListener(e, onInput)); };
  }, [sessionId, heartbeat, lock]);
}

export function SessionProvider({ sessionId, user, children }: { sessionId: Id<"staffSessions">; user: Ctx["user"]; children: ReactNode }) {
  useIdleLock(sessionId);
  const caps = useQuery(api.staff.myCapabilities, { sessionId }) ?? [];
  const can = useCallback((c: string) => caps.includes(c), [caps]);
  return <SessionContext.Provider value={{ sessionId, caps, can, user }}>{children}</SessionContext.Provider>;
}
