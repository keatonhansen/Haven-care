import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { useCurrentUserCached } from "./use-current-user-cached.ts";

const ALL = "all";

/**
 * The community a staff member works in. Corporate users choose one and it is saved to their
 * profile, so every page (and every device) opens on it. Everyone else is fixed to their own.
 */
export function useHomeCommunity() {
  const me = useCurrentUserCached();
  const isCorporate = me?.role === "corporate";
  // Optimistic so the whole app switches the moment a community is picked
  const save = useMutation(api.users.setHomeLocation).withOptimisticUpdate((store, args) => {
    const current = store.getQuery(api.users.getCurrentUser, {});
    if (current) store.setQuery(api.users.getCurrentUser, {}, { ...current, homeLocationId: args.locationId });
  });

  const homeId: Id<"locations"> | undefined = isCorporate ? me?.homeLocationId : me?.locationId;

  const choose = (locationId: Id<"locations"> | undefined) => {
    if (!isCorporate || locationId === homeId) return;
    save({ locationId }).catch(() => toast.error("Couldn't switch community. Please try again."));
  };

  return {
    me,
    isCorporate,
    homeId,
    choose,
    /** For "All Locations" filters: the saved community, or "all" when none is chosen */
    filterValue: isCorporate && homeId ? homeId : ALL,
    setFilter: (value: string) => choose(value === ALL ? undefined : (value as Id<"locations">)),
    /** The community id to send with a query, or undefined for all communities */
    filterId: isCorporate ? homeId : undefined,
  };
}
