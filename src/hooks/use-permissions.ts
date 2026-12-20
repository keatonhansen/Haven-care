import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { atLeast, type AreaKey, type Level } from "@/convex/permissionsLogic.ts";
import { useOfflineSnapshot } from "./use-offline-snapshot.ts";

/**
 * The signed-in person's permission levels, for showing or hiding buttons.
 * The server checks every action again, so this is only for display.
 */
export function usePermissions() {
  const { isAuthenticated } = useConvexAuth();
  const live = useQuery(api.permissions.mine, isAuthenticated ? {} : "skip");
  // Keep the last copy on this device so the menu still works offline
  const levels = useOfflineSnapshot("permissions", live).data;
  const level = (area: AreaKey): Level => levels?.[area] ?? "none";
  return {
    loaded: levels !== undefined,
    level,
    can: (area: AreaKey, need: Level) => atLeast(level(area), need),
  };
}
