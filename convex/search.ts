import { opsQuery as query } from "./residentServer";
import { v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { MIN_QUERY, matchScore, topMatches } from "./searchLogic.ts";

export type SearchResult = {
  id: string;
  type: "lead" | "resident" | "staff" | "work_order";
  title: string;
  subtitle: string;
  url: string;
};

// Bounded reads so a big community can't blow the per-query limits
const SCAN_LIMIT = 2000;
// Roles that only see operational data: no family contact matching, no prospects
const OPERATIONS_ROLES = ["maintenance", "housekeeper", "driver"];

const ROLE_LABEL = (role: string | undefined) => (role ?? "staff").replace(/_/g, " ");

/** The community to search: an allowed requested one, else the person's own (corporate may search all). */
function scopeFor(user: Doc<"users">, requested: Id<"locations"> | undefined): Id<"locations"> | "all" | null {
  if (isCorporate(user)) return requested ?? "all";
  return user.locationId ?? null;
}

async function leadsIn(ctx: QueryCtx, scope: Id<"locations"> | "all") {
  const q = scope === "all"
    ? ctx.db.query("leads")
    : ctx.db.query("leads").withIndex("by_location", (i) => i.eq("locationId", scope));
  return q.take(SCAN_LIMIT);
}

async function staffIn(ctx: QueryCtx, scope: Id<"locations"> | "all") {
  const q = scope === "all"
    ? ctx.db.query("users")
    : ctx.db.query("users").withIndex("by_location", (i) => i.eq("locationId", scope));
  return q.take(SCAN_LIMIT);
}

async function workOrdersIn(ctx: QueryCtx, scope: Id<"locations"> | "all") {
  const q = scope === "all"
    ? ctx.db.query("work_orders").order("desc")
    : ctx.db.query("work_orders").withIndex("by_location", (i) => i.eq("locationId", scope)).order("desc");
  return q.take(SCAN_LIMIT);
}

export const globalSearch = query({
  args: { q: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<SearchResult[]> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return [];
    const term = args.q.trim();
    if (term.length < MIN_QUERY) return [];
    const scope = scopeFor(user, args.locationId);
    if (!scope) return [];

    const operationsOnly = OPERATIONS_ROLES.includes(user.role);
    const people: { item: SearchResult; score: number }[] = [];

    for (const lead of await leadsIn(ctx, scope)) {
      const isResident = lead.stage === "moved_in";
      if (operationsOnly && !isResident) continue;
      const name = `${lead.firstName} ${lead.lastName}`;
      const score = matchScore(term, name, [
        lead.preferredName,
        lead.unitNumber ? `unit ${lead.unitNumber}` : undefined,
        lead.unitNumber,
        lead.careLevel,
        operationsOnly ? undefined : lead.phone,
        operationsOnly ? undefined : lead.poaName,
      ]);
      if (score === null) continue;
      const subtitle = [
        lead.unitNumber ? `Unit ${lead.unitNumber}` : null,
        lead.careLevel ?? null,
        isResident ? null : lead.lostAt ? "lost lead" : lead.stage.replace(/_/g, " "),
      ].filter(Boolean).join(" · ");
      people.push({
        // Current residents rank above prospects with the same name match
        score: score + (isResident ? 0.5 : 0),
        item: {
          id: lead._id,
          type: isResident ? "resident" : "lead",
          title: name,
          subtitle: subtitle || (isResident ? "Resident" : "Lead"),
          url: `/leads/${lead._id}`,
        },
      });
    }

    const staff: { item: SearchResult; score: number }[] = [];
    for (const u of await staffIn(ctx, scope)) {
      if (u.isActive === false || !u.role || !u.name) continue;
      const score = matchScore(term, u.name, [u.title, u.department, ROLE_LABEL(u.role)]);
      if (score === null) continue;
      staff.push({
        score,
        item: {
          id: u._id,
          type: "staff",
          title: u.name,
          subtitle: [u.title, ROLE_LABEL(u.role)].filter(Boolean).join(" · "),
          url: `/staff?q=${encodeURIComponent(u.name)}`,
        },
      });
    }

    const orders: { item: SearchResult; score: number }[] = [];
    // Housekeepers and drivers don't work orders; everyone else can open the page
    if (user.role !== "housekeeper" && user.role !== "driver") {
      for (const wo of await workOrdersIn(ctx, scope)) {
        if (wo.status === "cancelled") continue;
        const score = matchScore(term, wo.description, [wo.residentName, wo.unitNumber, wo.orderType.replace(/_/g, " ")]);
        if (score === null) continue;
        orders.push({
          // Open work first
          score: score + (wo.status === "completed" ? 0 : 0.5),
          item: {
            id: wo._id,
            type: "work_order",
            title: wo.description.length > 60 ? `${wo.description.slice(0, 57)}…` : wo.description,
            subtitle: [wo.residentName, wo.unitNumber ? `Unit ${wo.unitNumber}` : null, wo.orderType.replace(/_/g, " "), wo.status.replace(/_/g, " ")]
              .filter(Boolean).join(" · "),
            url: `/work-orders?q=${encodeURIComponent(wo.description.slice(0, 40))}`,
          },
        });
      }
    }

    return [...topMatches(people), ...topMatches(staff), ...topMatches(orders, 5)];
  },
});
