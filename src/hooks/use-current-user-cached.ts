import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { useOfflineSnapshot } from "./use-offline-snapshot.ts";

/** The signed-in staff member, falling back to the copy saved on this device while offline. */
export function useCurrentUserCached() {
  const live = useQuery(api.users.getCurrentUser);
  return useOfflineSnapshot("currentUser", live).data;
}
