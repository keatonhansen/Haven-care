import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { SEPARATION_REASONS, retentionUntil } from "./staffSeparationLogic.ts";

const fail = (code: string, message: string) => new ConvexError({ code, message });

/** Ends employment: records the last day and reason (R432-270-20) and deactivates the account. */
export const separate = mutation({
  args: { userId: v.id("users"), terminationDate: v.string(), reason: v.string(), details: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const caller = await getCurrentUser(ctx);
    if (!caller) throw fail("UNAUTHENTICATED", "Not authenticated");
    if (caller.role !== "admin" && !isCorporate(caller)) throw fail("FORBIDDEN", "Only administrators can end employment");
    const reason = SEPARATION_REASONS.find((r) => r.key === args.reason);
    if (!reason) throw fail("BAD_REQUEST", "Pick a reason for leaving");
    if (reason.key === "other" && !args.details?.trim()) throw fail("BAD_REQUEST", "Describe the reason for leaving");
    const staff = await ctx.db.get(args.userId);
    if (!staff) throw fail("NOT_FOUND", "Staff member not found");
    if (staff._id === caller._id) throw fail("BAD_REQUEST", "You can't end your own employment");
    if (!isCorporate(caller) && staff.locationId !== caller.locationId) throw fail("FORBIDDEN", "That person works at another community");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.terminationDate)) throw fail("BAD_REQUEST", "Enter the last day worked");
    if (staff.hireDate && args.terminationDate < staff.hireDate.slice(0, 10)) throw fail("BAD_REQUEST", "The last day can't be before the hire date");
    const label = reason.label;
    const terminationReason = args.details?.trim() ? `${label}: ${args.details.trim()}` : label;

    await ctx.db.patch(staff._id, { isActive: false, terminationDate: args.terminationDate, terminationReason });
    await logAction(ctx, {
      action: "staff.separate", resourceType: "user", resourceId: staff._id, resourceLabel: staff.name ?? "Staff",
      description: `Ended employment for ${staff.name ?? "staff"} on ${args.terminationDate} (${label}). Keep the personnel file until ${retentionUntil(args.terminationDate)}.`,
      after: { terminationDate: args.terminationDate, terminationReason },
    });
  },
});

/** Rehire or undo a separation. The old dates stay in the audit log. */
export const reinstate = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const caller = await getCurrentUser(ctx);
    if (!caller) throw fail("UNAUTHENTICATED", "Not authenticated");
    if (caller.role !== "admin" && !isCorporate(caller)) throw fail("FORBIDDEN", "Only administrators can reactivate staff");
    const staff = await ctx.db.get(args.userId);
    if (!staff) throw fail("NOT_FOUND", "Staff member not found");
    if (!isCorporate(caller) && staff.locationId !== caller.locationId) throw fail("FORBIDDEN", "That person works at another community");
    await ctx.db.patch(staff._id, { isActive: true, terminationDate: undefined, terminationReason: undefined });
    await logAction(ctx, {
      action: "staff.reinstate", resourceType: "user", resourceId: staff._id, resourceLabel: staff.name ?? "Staff",
      description: `Reactivated ${staff.name ?? "staff"}`,
      before: { terminationDate: staff.terminationDate ?? null, terminationReason: staff.terminationReason ?? null },
    });
  },
});
