import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";

// Shared access rules for the Front Desk logs (visitors, packages).

/** Removing a log entry is reserved for the people who own the desk. */
export const DESK_MANAGER_ROLES = new Set(["corporate", "admin", "front_desk"]);

/** Any signed-in staff member with a role can keep the logs for their community. */
export async function staffScope(ctx: QueryCtx | MutationCtx, requested?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user?.role) return null;
  const locationId = await resolveLocation(ctx, user, requested);
  return locationId ? { user, locationId } : null;
}

export async function requireScope(ctx: QueryCtx | MutationCtx, requested?: Id<"locations">) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!user.role) return fail("FORBIDDEN", "Your account doesn't have a staff role yet");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) return fail("FORBIDDEN", "You don't have access to that community");
  return { user, locationId };
}
