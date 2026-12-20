import { query, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { enforceDacsGate } from "./dacsGate.ts";
import type { Doc, Id } from "./_generated/dataModel.d.ts";

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  return user;
}

function isAdmin(user: Doc<"users">) {
  return user.role === "admin" || isCorporate(user);
}

// Request coverage or a swap for one of my own shifts
export const request = mutation({
  args: {
    shiftId: v.id("staff_shifts"),
    type: v.union(v.literal("coverage"), v.literal("swap")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const shift = await ctx.db.get(args.shiftId);
    if (!shift) throw new ConvexError({ message: "Shift not found", code: "NOT_FOUND" });
    if (shift.userId !== user._id && !isAdmin(user)) {
      throw new ConvexError({ message: "You can only request coverage for your own shifts", code: "FORBIDDEN" });
    }
    // Prevent duplicate open requests for the same shift
    const existing = await ctx.db
      .query("shift_swap_requests")
      .withIndex("by_shift", (q) => q.eq("shiftId", args.shiftId))
      .collect();
    if (existing.some((r) => r.status === "open" || r.status === "claimed")) {
      throw new ConvexError({ message: "This shift already has an open coverage request", code: "CONFLICT" });
    }
    return ctx.db.insert("shift_swap_requests", {
      shiftId: args.shiftId,
      requestedBy: shift.userId,
      type: args.type,
      reason: args.reason,
      status: "open",
    });
  },
});

// Claim an open request (a coworker offering to cover it)
export const claim = mutation({
  args: { id: v.id("shift_swap_requests") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const reqDoc = await ctx.db.get(args.id);
    if (!reqDoc) throw new ConvexError({ message: "Request not found", code: "NOT_FOUND" });
    if (reqDoc.status !== "open") throw new ConvexError({ message: "This request is no longer open", code: "CONFLICT" });
    if (reqDoc.requestedBy === user._id) {
      throw new ConvexError({ message: "You cannot claim your own request", code: "BAD_REQUEST" });
    }
    await ctx.db.patch(args.id, { status: "claimed", claimedBy: user._id, claimedAt: new Date().toISOString() });
  },
});

// Withdraw a claim (coworker changes their mind), reopens the request
export const unclaim = mutation({
  args: { id: v.id("shift_swap_requests") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const reqDoc = await ctx.db.get(args.id);
    if (!reqDoc) throw new ConvexError({ message: "Request not found", code: "NOT_FOUND" });
    if (reqDoc.claimedBy !== user._id) throw new ConvexError({ message: "Not your claim", code: "FORBIDDEN" });
    await ctx.db.patch(args.id, { status: "open", claimedBy: undefined, claimedAt: undefined });
  },
});

// Admin approves a claimed request: reassigns the shift and closes the request
export const approve = mutation({
  args: { id: v.id("shift_swap_requests"), reviewNote: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!isAdmin(user)) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    const reqDoc = await ctx.db.get(args.id);
    if (!reqDoc) throw new ConvexError({ message: "Request not found", code: "NOT_FOUND" });
    if (reqDoc.status !== "claimed") {
      throw new ConvexError({ message: "Only claimed requests can be approved", code: "CONFLICT" });
    }
    if (!reqDoc.claimedBy) throw new ConvexError({ message: "No one has claimed this shift", code: "CONFLICT" });
    const shift = await ctx.db.get(reqDoc.shiftId);
    const claimer = await ctx.db.get(reqDoc.claimedBy);
    if (!shift || !claimer) throw new ConvexError({ message: "Shift or staff member not found", code: "NOT_FOUND" });
    // A swap can't hand a solo shift to someone without DACS clearance; schedule it with an override instead
    await enforceDacsGate(ctx, {
      caller: user, staff: claimer, onDate: shift.date, resourceType: "shift", resourceId: shift._id,
      context: `swap of shift on ${shift.date}`,
    });
    await ctx.db.patch(reqDoc.shiftId, { userId: reqDoc.claimedBy, supervisedOverride: undefined });
    await ctx.db.patch(args.id, {
      status: "approved",
      reviewedBy: user._id,
      reviewedAt: new Date().toISOString(),
      reviewNote: args.reviewNote,
    });
  },
});

export const deny = mutation({
  args: { id: v.id("shift_swap_requests"), reviewNote: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!isAdmin(user)) throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    const reqDoc = await ctx.db.get(args.id);
    if (!reqDoc) throw new ConvexError({ message: "Request not found", code: "NOT_FOUND" });
    await ctx.db.patch(args.id, {
      status: "denied",
      reviewedBy: user._id,
      reviewedAt: new Date().toISOString(),
      reviewNote: args.reviewNote,
    });
  },
});

export const cancel = mutation({
  args: { id: v.id("shift_swap_requests") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const reqDoc = await ctx.db.get(args.id);
    if (!reqDoc) throw new ConvexError({ message: "Request not found", code: "NOT_FOUND" });
    if (reqDoc.requestedBy !== user._id && !isAdmin(user)) {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }
    await ctx.db.patch(args.id, { status: "cancelled" });
  },
});

// List all open/claimed requests available for coworkers to browse & pick up (bounded by status index)
export const listOpen = query({
  args: {},
  handler: async (ctx): Promise<Array<Doc<"shift_swap_requests"> & { shift: Doc<"staff_shifts"> | null; requestedByName: string; claimedByName: string | null }>> => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const open = await ctx.db.query("shift_swap_requests").withIndex("by_status", (q) => q.eq("status", "open")).collect();
    const claimed = await ctx.db.query("shift_swap_requests").withIndex("by_status", (q) => q.eq("status", "claimed")).collect();
    const all = [...open, ...claimed];
    return Promise.all(
      all.map(async (r) => {
        const shift = await ctx.db.get(r.shiftId);
        const requester = await ctx.db.get(r.requestedBy);
        const claimant = r.claimedBy ? await ctx.db.get(r.claimedBy) : null;
        return {
          ...r,
          shift,
          requestedByName: requester?.name ?? requester?.email ?? "Unknown",
          claimedByName: claimant?.name ?? claimant?.email ?? null,
        };
      }),
    );
  },
});

// Admin: list requests awaiting approval (claimed) plus recent history
export const listForAdmin = query({
  args: {},
  handler: async (ctx): Promise<Array<Doc<"shift_swap_requests"> & { shift: Doc<"staff_shifts"> | null; requestedByName: string; claimedByName: string | null }>> => {
    const user = await getCurrentUser(ctx);
    if (!user || !isAdmin(user)) return [];
    const all = await ctx.db.query("shift_swap_requests").order("desc").take(100);
    return Promise.all(
      all.map(async (r) => {
        const shift = await ctx.db.get(r.shiftId);
        const requester = await ctx.db.get(r.requestedBy);
        const claimant = r.claimedBy ? await ctx.db.get(r.claimedBy) : null;
        return {
          ...r,
          shift,
          requestedByName: requester?.name ?? requester?.email ?? "Unknown",
          claimedByName: claimant?.name ?? claimant?.email ?? null,
        };
      }),
    );
  },
});

// My own requests (as requester)
export const myRequests = query({
  args: {},
  handler: async (ctx): Promise<Array<Doc<"shift_swap_requests"> & { shift: Doc<"staff_shifts"> | null; claimedByName: string | null }>> => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const mine = await ctx.db.query("shift_swap_requests").withIndex("by_requested_by", (q) => q.eq("requestedBy", user._id)).collect();
    return Promise.all(
      mine.map(async (r) => {
        const shift = await ctx.db.get(r.shiftId);
        const claimant = r.claimedBy ? await ctx.db.get(r.claimedBy) : null;
        return { ...r, shift, claimedByName: claimant?.name ?? claimant?.email ?? null };
      }),
    );
  },
});

export type ShiftSwapId = Id<"shift_swap_requests">;
