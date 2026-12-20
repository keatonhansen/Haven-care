import type { MutationCtx, QueryCtx } from "./_generated/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";

// Shared access rules for the Maintenance Desk pages.
// Editors change setup (schedules, providers); anyone at the community can log work.
const EDITORS = new Set(["corporate", "admin", "maintenance"]);

export const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  return user;
}

export async function requireLocation(ctx: QueryCtx | MutationCtx, user: Doc<"users">, requested: Id<"locations"> | undefined) {
  const id = await resolveLocation(ctx, user, requested);
  if (!id) return fail("FORBIDDEN", "You don't have access to that community");
  return id;
}

export const canEditMaintenance = (user: Doc<"users">) => !!user.role && EDITORS.has(user.role);

export function requireMaintenanceEditor(user: Doc<"users">, message: string) {
  if (!canEditMaintenance(user)) fail("FORBIDDEN", message);
}

/** Tomorrow in UTC: a day of slack, since the user's calendar day can be ahead of UTC. */
export function latestLoggableDay(): string {
  return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
}
