import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { vAuditAction } from "./schema";
import { requireCap, requireSession, touch, writeAudit } from "./lib/core";
import type { AuditAction } from "./lib/core";

const vFilters = {
  userId: v.optional(v.id("users")),
  residentId: v.optional(v.id("residents")),
  action: v.optional(vAuditAction),
  from: v.optional(v.number()), // ms, inclusive
  to: v.optional(v.number()), // ms, exclusive
  flaggedOnly: v.optional(v.boolean()),
};
type Filters = {
  userId?: Id<"users">; residentId?: Id<"residents">; action?: AuditAction; from?: number; to?: number; flaggedOnly?: boolean;
};

const MAX_ROWS = 5000;

/** Admins see their own community; corporate sees all. */
async function filtered(ctx: QueryCtx, viewer: Doc<"users">, f: Filters, limit: number) {
  const from = f.from ?? 0;
  const to = f.to ?? Number.MAX_SAFE_INTEGER;
  const base = f.residentId
    ? ctx.db.query("audit").withIndex("by_resident_and_at", (q) => q.eq("residentId", f.residentId).gte("at", from).lt("at", to))
    : f.userId
      ? ctx.db.query("audit").withIndex("by_user_and_at", (q) => q.eq("userId", f.userId!).gte("at", from).lt("at", to))
      : f.action
        ? ctx.db.query("audit").withIndex("by_action_and_at", (q) => q.eq("action", f.action!).gte("at", from).lt("at", to))
        : ctx.db.query("audit").withIndex("by_at", (q) => q.gte("at", from).lt("at", to));
  const out: Doc<"audit">[] = [];
  for await (const row of base.order("desc")) {
    if (f.userId && row.userId !== f.userId) continue;
    if (f.action && row.action !== f.action) continue;
    if (f.flaggedOnly && !row.flagged) continue;
    if (viewer.role !== "corporate" && row.communityId !== viewer.communityId) continue;
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

export const list = query({
  args: { sessionId: v.id("staffSessions"), ...vFilters, limit: v.optional(v.number()) },
  handler: async (ctx, { sessionId, limit, ...f }) => {
    const { user } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "audit.view");
    return await filtered(ctx, user, f, Math.min(Math.max(limit ?? 200, 1), 1000));
  },
});

function csvCell(s: unknown) {
  const t = s === undefined || s === null ? "" : String(s);
  // Quote everything; neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** CSV of the filtered rows. The export itself is logged before the data is returned. */
export const exportCsv = mutation({
  args: { sessionId: v.id("staffSessions"), ...vFilters },
  handler: async (ctx, { sessionId, ...f }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "audit.view");
    const rows = await filtered(ctx, user, f, MAX_ROWS);
    await writeAudit(ctx, { user, action: "audit_export", session, detail: `${rows.length} rows; filters ${JSON.stringify(f)}` });
    await touch(ctx, session);
    const header = ["When (UTC)", "User", "Role", "Action", "Resident", "Detail", "Flagged", "Session", "Device"];
    const lines = rows.map((r) =>
      [new Date(r.at).toISOString(), r.userName, r.userRole, r.action, r.residentName, r.detail, r.flagged ? "yes" : "", r.sessionId, r.clientInfo].map(csvCell).join(","),
    );
    return { filename: `haven-audit-${new Date().toISOString().slice(0, 10)}.csv`, csv: [header.map(csvCell).join(","), ...lines].join("\r\n"), rows: rows.length, truncated: rows.length >= MAX_ROWS };
  },
});
