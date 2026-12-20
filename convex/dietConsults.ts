import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import type { QueryCtx } from "./_generated/server";
import { consultStatus, isTherapeuticDiet, type ConsultStatus } from "./diningLogic.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";

const fail = (code: string, message: string): never => { throw new ConvexError({ code, message }); };

export async function latestConsult(ctx: QueryCtx, leadId: Id<"leads">) {
  return ctx.db.query("diet_consults").withIndex("by_lead_and_date", (q) => q.eq("leadId", leadId)).order("desc").first();
}

export type ConsultRow = {
  leadId: Id<"leads">;
  name: string;
  room: string | null;
  diet: string;
  last: Doc<"diet_consults"> | null;
  status: ConsultStatus;
  dueDate: string | null;
};

/** Current residents on a therapeutic diet and when their quarterly dietitian consult is due. */
export async function consultRows(ctx: QueryCtx, residents: Doc<"leads">[], today: string): Promise<ConsultRow[]> {
  const rows: ConsultRow[] = [];
  for (const r of residents) {
    if (!isTherapeuticDiet(r.dietaryRestrictions)) continue;
    const last = await latestConsult(ctx, r._id);
    rows.push({
      leadId: r._id,
      name: `${r.firstName} ${r.lastName}`.trim(),
      room: r.unitNumber ?? null,
      diet: r.dietaryRestrictions ?? "",
      last,
      ...consultStatus(last?.consultDate ?? null, today),
    });
  }
  return rows;
}

const RANK: Record<ConsultStatus, number> = { overdue: 0, never: 1, due_soon: 2, current: 3 };

export const board = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, rows: [], canRecord: false };
    const residents = await ctx.db
      .query("leads")
      .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
      .take(300);
    const rows = (await consultRows(ctx, residents, args.today))
      .sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name));
    return { locationId, rows, canRecord: await can(ctx, user, "dietitian", "edit") };
  },
});

export const record = mutation({
  args: {
    leadId: v.id("leads"),
    consultDate: v.string(),
    dietitianName: v.string(),
    recommendations: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Please sign in");
    if (!(await can(ctx, user, "dietitian", "edit"))) fail("FORBIDDEN", "Only dining, nursing or leadership can record consults");
    const lead = await ctx.db.get(args.leadId);
    if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return fail("NOT_FOUND", "Resident not found");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.consultDate)) fail("BAD_REQUEST", "Enter the consult date");
    if (args.consultDate > new Date().toISOString().slice(0, 10)) fail("BAD_REQUEST", "The consult date can't be in the future");
    const dietitianName = args.dietitianName.trim().slice(0, 120);
    if (!dietitianName) fail("BAD_REQUEST", "Enter the dietitian's name");
    return ctx.db.insert("diet_consults", {
      leadId: lead._id,
      locationId: lead.locationId,
      consultDate: args.consultDate,
      dietitianName,
      diet: lead.dietaryRestrictions?.trim() || "Not recorded",
      recommendations: args.recommendations?.trim().slice(0, 1000) || undefined,
      recordedBy: user._id,
      recordedByName: user.name ?? "Staff",
    });
  },
});
