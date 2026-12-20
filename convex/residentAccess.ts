import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope.ts";
import { activeSessionFor } from "./staffSessions.ts";
import { canOpenFullRecord, normallyCanOpen, seesFullRecord } from "./securityAccess.ts";
import { can } from "./permissionGuard.ts";

/**
 * Resident-level access for functions that used to check only "is someone signed in".
 *
 * A caller reaches a resident's clinical data only when all of these hold:
 *  - they have a staff role (new sign-ins have none until an admin assigns one),
 *  - their account is active,
 *  - they have an unlocked, MFA-verified session,
 *  - the resident is in their community (corporate: any), and their role sees full records,
 *    or they hold an active break-glass grant for that resident.
 * Writes to medications and the MAR also need "Pharmacy Orders: edit" (role grid or personal override).
 */

type Ctx = QueryCtx | MutationCtx;

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** Signed-in staff with a role and an active session, or null. Never throws. */
export async function staffWithSession(ctx: Ctx): Promise<Doc<"users"> | null> {
  const user = await getCurrentUser(ctx);
  if (!user || !user.role || user.isActive === false) return null;
  const session = await activeSessionFor(ctx, user._id);
  return session ? user : null;
}

/** Throwing form of `staffWithSession`, for mutations. */
export async function requireStaffWithSession(ctx: Ctx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Not authenticated");
  if (!user.role) return fail("FORBIDDEN", "An administrator has not assigned your role yet.");
  if (user.isActive === false) return fail("FORBIDDEN", "This account is turned off.");
  const session = await activeSessionFor(ctx, user._id);
  if (!session) return fail("SESSION_REQUIRED", "Unlock the screen (or sign in with your authenticator code) to see resident information.");
  return user;
}

/** The resident, if this person may see their full record now; otherwise null. */
export async function residentFor(ctx: Ctx, user: Doc<"users">, leadId: Id<"leads">): Promise<Doc<"leads"> | null> {
  const lead = await ctx.db.get(leadId);
  if (!lead) return null;
  return (await canOpenFullRecord(ctx, user, lead)) ? lead : null;
}

/** Throws NOT_FOUND (never "forbidden", so ids from other communities don't leak) unless the person may open this resident. */
export async function requireResident(ctx: Ctx, user: Doc<"users">, leadId: Id<"leads">): Promise<Doc<"leads">> {
  const lead = await residentFor(ctx, user, leadId);
  return lead ?? fail("NOT_FOUND", "Resident not found");
}

/** Residents this person sees on community-wide screens (no break-glass: that is per record). */
export function inScope(user: Doc<"users">, lead: Doc<"leads">): boolean {
  return normallyCanOpen(user, lead) && seesFullRecord(user);
}

/** Only roles (or people) with Pharmacy Orders edit may add, change, delete or chart medications. */
export async function requireMedWriter(ctx: Ctx, user: Doc<"users">): Promise<void> {
  if (!(await can(ctx, user, "pharmacy_orders", "edit"))) {
    fail("FORBIDDEN", "Only nurses and med techs can change or chart medications.");
  }
}

/** The medication, checked to belong to this resident. Stops charting resident X's med under resident Y. */
export async function requireMedOf(ctx: Ctx, medicationId: Id<"medications">, leadId: Id<"leads">): Promise<Doc<"medications">> {
  const med = await ctx.db.get(medicationId);
  if (!med) return fail("NOT_FOUND", "Medication not found");
  if (med.leadId !== leadId) return fail("BAD_REQUEST", "That medication belongs to a different resident.");
  return med;
}
