import { useCallback } from "react";
import { useAuth } from "@usehercules/auth/react";
import { usePushNotifications } from "@/hooks/use-push-notifications.ts";
import { clearOfflineData } from "@/lib/offline-cache.ts";

/** Signs out and wipes what this device kept for the person: alerts and offline copies. */
export function useSignOut() {
  const { signout } = useAuth();
  const { unsubscribe: unsubscribePush } = usePushNotifications();
  return useCallback(async () => {
    // Don't let a failed push cleanup keep the next person on this device signed in as us
    await unsubscribePush().catch(() => undefined);
    clearOfflineData();
    await signout();
  }, [signout, unsubscribePush]);
}
