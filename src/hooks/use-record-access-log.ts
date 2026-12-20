import { useCallback, useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { readStaffSession } from "@/lib/staff-session.ts";

type Access = { kind: "view" | "print" | "export"; what: string; leadId?: Id<"leads">; residentCount?: number };

/**
 * Records a view, print or export of resident data in the append-only audit log
 * (who, which resident, when, and this device). Never blocks the action itself:
 * the server already refuses reads from a locked or unverified session.
 */
export function useRecordAccessLog() {
  const log = useMutation(api.auditLog.logRecordAccess);
  return useCallback(
    (a: Access) => {
      void log({ ...a, sessionId: readStaffSession() ?? undefined }).catch(() => undefined);
    },
    [log],
  );
}

/** Logs one view when a resident record opens, and a print whenever the browser prints it. */
export function useLogRecordView(leadId: Id<"leads"> | undefined, what = "Resident record") {
  const logAccess = useRecordAccessLog();
  const logged = useRef<string | null>(null);
  useEffect(() => {
    if (!leadId || logged.current === leadId) return;
    logged.current = leadId;
    logAccess({ kind: "view", leadId, what });
  }, [leadId, what, logAccess]);
  useEffect(() => {
    if (!leadId) return;
    const onPrint = () => logAccess({ kind: "print", leadId, what: `${what} (browser print)` });
    window.addEventListener("beforeprint", onPrint);
    return () => window.removeEventListener("beforeprint", onPrint);
  }, [leadId, what, logAccess]);
}

/** For rosters that show many residents (code status, evacuation): logs each browser print. */
export function useLogRosterPrint(what: string, residentCount: number | undefined) {
  const logAccess = useRecordAccessLog();
  useEffect(() => {
    const onPrint = () => logAccess({ kind: "print", what, residentCount });
    window.addEventListener("beforeprint", onPrint);
    return () => window.removeEventListener("beforeprint", onPrint);
  }, [what, residentCount, logAccess]);
}
