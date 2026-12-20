import { getAuthUserId } from "@convex-dev/auth/server";
import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

/** The signed-in user's id, or null. Isolated here so tests can stand in for Convex Auth. */
export async function authUserId(ctx: QueryCtx): Promise<Id<"users"> | null> {
  return (await getAuthUserId(ctx)) as Id<"users"> | null;
}
