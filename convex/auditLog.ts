import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import { ConvexError } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel.d.ts";
import { AUDIT_ACTIONS, MAX_EXPORT_ROWS, auditCsvRows } from "./securityLogic.ts";

// ─── Internal helper to write audit log entries ───────────────────────────────
// Call this from other mutations to record changes.

export const writeLog = internalMutation({
  args: {
    userId: v.optional(v.id("users")),
    userName: v.optional(v.string()),
    userEmail: v.optional(v.string()),
    action: v.string(),
    resourceType: v.string(),
    resourceId: v.optional(v.string()),
    resourceLabel: v.optional(v.string()),
    before: v.optional(v.string()),
    after: v.optional(v.string()),
    description: v.string(),
    leadId: v.optional(v.id("leads")),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("audit_logs", args);
  },
});

// Helper function for use inside other mutations (ctx already available)
export async function logAction(
  ctx: MutationCtx,
  params: {
    action: string;
    resourceType: string;
    resourceId?: string;
    resourceLabel?: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    description: string;
    leadId?: Id<"leads">;
    priority?: "high";
  }
) {
  const identity = await ctx.auth.getUserIdentity();
  let userId: Id<"users"> | undefined;
  let userName: string | undefined;
  let userEmail: string | undefined;

  if (identity) {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    if (user) {
      userId = user._id;
      userName = user.name ?? identity.name;
      userEmail = user.email ?? identity.email;
    }
  }

  await ctx.db.insert("audit_logs", {
    userId,
    userName,
    userEmail,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    resourceLabel: params.resourceLabel,
    before: params.before ? JSON.stringify(params.before) : undefined,
    after: params.after ? JSON.stringify(params.after) : undefined,
    description: params.description,
    leadId: params.leadId,
    priority: params.priority,
  });
}

// ─── Auth helper ──────────────────────────────────────────────────────────────

async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
  if (!user) throw new ConvexError({ message: "User not found", code: "NOT_FOUND" });
  if (user.role !== "admin" && user.role !== "corporate") {
    throw new ConvexError({ message: "Admin access required", code: "FORBIDDEN" });
  }
  return user;
}

// ─── Queries ──────────────────────────────────────────────────────────────────

const filterArgs = {
  resourceType: v.optional(v.string()),
  userId: v.optional(v.id("users")),
  leadId: v.optional(v.id("leads")),
  action: v.optional(v.string()),
  // Epoch ms bounds (inclusive), already converted from the viewer's local days
  fromMs: v.optional(v.number()),
  toMs: v.optional(v.number()),
};
type AuditFilters = { resourceType?: string; userId?: Id<"users">; leadId?: Id<"leads">; action?: string; fromMs?: number; toMs?: number };

/**
 * Every filter is applied in the database before paging, so a page is never emptied afterwards.
 * The most selective filter picks the index; dates narrow it by creation time.
 */
function filteredLogs(ctx: QueryCtx | MutationCtx, f: AuditFilters) {
  const from = f.fromMs ?? 0;
  const to = f.toMs ?? Number.MAX_SAFE_INTEGER;
  const base = ctx.db.query("audit_logs");
  const indexed = f.leadId
    ? base.withIndex("by_lead", (q) => q.eq("leadId", f.leadId).gte("_creationTime", from).lte("_creationTime", to))
    : f.userId
      ? base.withIndex("by_user", (q) => q.eq("userId", f.userId).gte("_creationTime", from).lte("_creationTime", to))
      : f.action
        ? base.withIndex("by_action", (q) => q.eq("action", f.action!).gte("_creationTime", from).lte("_creationTime", to))
        : base.withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to));
  return indexed
    .order("desc")
    .filter((q) =>
      q.and(
        f.userId ? q.eq(q.field("userId"), f.userId) : true,
        f.action ? q.eq(q.field("action"), f.action) : true,
        f.resourceType ? q.eq(q.field("resourceType"), f.resourceType) : true,
      ),
    );
}

export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    ...filterArgs,
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const result = await filteredLogs(ctx, args).paginate(args.paginationOpts);
    if (!args.search) return result;

    // Free-text search can't run in the database; the page keeps its cursor so "Load more" still works
    const s = args.search.toLowerCase();
    const page = result.page.filter((log) =>
      log.description.toLowerCase().includes(s) ||
      (log.userName ?? "").toLowerCase().includes(s) ||
      (log.resourceLabel ?? "").toLowerCase().includes(s) ||
      log.action.toLowerCase().includes(s),
    );
    return { ...result, page };
  },
});

/** People and residents that appear in the filter pickers. */
export const filterOptions = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireAdmin(ctx);
    const users = me.role === "corporate"
      ? await ctx.db.query("users").take(1000)
      : await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", me.locationId)).take(1000);
    const leads = me.role === "corporate"
      ? await ctx.db.query("leads").take(3000)
      : await ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", me.locationId)).take(3000);
    return {
      users: users.map((u) => ({ id: u._id, name: u.name ?? u.email ?? "Unnamed" })).sort((a, b) => a.name.localeCompare(b.name)),
      residents: leads
        .map((l) => ({ id: l._id, name: `${l.firstName} ${l.lastName}`.trim(), unit: l.unitNumber ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      canExport: me.role === "admin" || me.role === "corporate",
    };
  },
});

/**
 * Admin-only CSV export of the filtered log. A mutation so the export itself is recorded.
 * Returns rows newest first, capped so a single file stays manageable.
 */
export const exportRows = mutation({
  args: filterArgs,
  handler: async (ctx, args) => {
    const user = await requireAdmin(ctx);
    const rows = await filteredLogs(ctx, args).take(MAX_EXPORT_ROWS);
    await ctx.db.insert("audit_logs", {
      userId: user._id, userName: user.name, userEmail: user.email,
      action: AUDIT_ACTIONS.AUDIT_EXPORT, resourceType: "audit_log",
      after: JSON.stringify({ ...args, rows: rows.length }),
      description: `${user.name ?? "Admin"} exported ${rows.length} audit log entr${rows.length === 1 ? "y" : "ies"} to CSV`,
    });
    return { rows: auditCsvRows(rows), truncated: rows.length >= MAX_EXPORT_ROWS };
  },
});

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    // Allow any authenticated staff to view audit log for a resident
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    return await ctx.db
      .query("audit_logs")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(100);
  },
});

export const stats = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const recent = await ctx.db.query("audit_logs").order("desc").take(500);

    const byType: Record<string, number> = {};
    const byUser: Record<string, { name: string; count: number }> = {};

    for (const log of recent) {
      byType[log.resourceType] = (byType[log.resourceType] ?? 0) + 1;
      if (log.userId) {
        const key = log.userId;
        if (!byUser[key]) byUser[key] = { name: log.userName ?? "Unknown", count: 0 };
        byUser[key].count++;
      }
    }

    const topUsers = Object.entries(byUser)
      .map(([id, v]) => ({ userId: id, name: v.name, count: v.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return { byType, topUsers, totalRecent: recent.length };
  },
});

// ─── Manual log entry (for admin use) ────────────────────────────────────────

export const createManualEntry = mutation({
  args: {
    description: v.string(),
    resourceType: v.string(),
    resourceId: v.optional(v.string()),
    resourceLabel: v.optional(v.string()),
    leadId: v.optional(v.id("leads")),
  },
  handler: async (ctx, args) => {
    const user = await requireAdmin(ctx);
    await ctx.db.insert("audit_logs", {
      userId: user._id,
      userName: user.name,
      userEmail: user.email,
      action: "manual_entry",
      resourceType: args.resourceType,
      resourceId: args.resourceId,
      resourceLabel: args.resourceLabel,
      description: args.description,
      leadId: args.leadId,
    });
  },
});
