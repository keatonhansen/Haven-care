import { useCallback } from "react";
import { useMutation } from "convex/react";
import { useAuth } from "@usehercules/auth/react";
import { api } from "@/convex/_generated/api.js";
import { usePushNotifications } from "@/hooks/use-push-notifications.ts";
import { clearOfflineData } from "@/lib/offline-cache.ts";
import { readStaffSession, writeStaffSession } from "@/lib/staff-session.ts";

/**
 * Signs out and wipes what this device kept for the person: alerts, offline copies,
 * and this browser's staff session (so the next person starts with their own MFA check).
 */
export function useSignOut() {
  const { signout } = useAuth();
  const { unsubscribe: unsubscribePush } = usePushNotifications();
  const endSession = useMutation(api.staffSessions.end);
  return useCallback(async (reason: "sign_out" | "expired" = "sign_out") => {
    const sessionId = readStaffSession();
    writeStaffSession(null);
    if (sessionId) await endSession({ sessionId, reason }).catch(() => undefined);
    // Don't let a failed push cleanup keep the next person on this device signed in as us
    await unsubscribePush().catch(() => undefined);
    clearOfflineData();
    await signout();
  }, [signout, unsubscribePush, endSession]);
}
