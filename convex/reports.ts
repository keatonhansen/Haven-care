import { query } from "./_generated/server";
import { v } from "convex/values";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";

// Resolves the effective location to scope a report to: corporate can optionally
// filter to one location (or see everything), everyone else is locked to their own.
async function resolveScope(
  ctx: QueryCtx,
  requestedLocationId: Id<"locations"> | undefined,
): Promise<{ user: Doc<"users">; locationId: Id<"locations"> | undefined; locked: boolean } | null> {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  if (isCorporate(user)) return { user, locationId: requestedLocationId, locked: false };
  return { user, locationId: user.locationId, locked: true };
}

function scopeLeads(leads: Doc<"leads">[], locationId: Id<"locations"> | undefined, locked: boolean): Doc<"leads">[] {
  if (!locationId) return locked ? [] : leads;
  return leads.filter((l) => l.locationId === locationId);
}

// ─── Census Report ─────────────────────────────────────────────────────────────

export const censusReport = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await resolveScope(ctx, args.locationId);
    if (!scope) return null;

    const allLeadsRaw = await ctx.db.query("leads").collect();
    const allLeads = scopeLeads(allLeadsRaw, scope.locationId, scope.locked);

    const stageGroups: Record<string, number> = {
      inquiry: 0,
      tour: 0,
      application: 0,
      approved: 0,
      moved_in: 0,
      moved_out: 0,
    };
    for (const l of allLeads) stageGroups[l.stage] = (stageGroups[l.stage] ?? 0) + 1;

    const currentResidents = allLeads.filter((l) => l.stage === "moved_in");
    const careLevelGroups: Record<string, number> = {};
    for (const r of currentResidents) {
      const cl = r.careLevel ?? "Unassigned";
      careLevelGroups[cl] = (careLevelGroups[cl] ?? 0) + 1;
    }

    return {
      totalResidents: currentResidents.length,
      stageGroups,
      careLevelGroups,
      residents: currentResidents.map((r) => ({
        name: `${r.firstName} ${r.lastName}`,
        unit: r.unitNumber ?? "—",
        careLevel: r.careLevel ?? "—",
        moveInDate: r.moveInDate ?? "—",
        stage: r.stage,
      })),
    };
  },
});

// ─── Move-In/Out Summary ────────────────────────────────────────────────────

export const moveInOutSummary = query({
  args: { startDate: v.string(), endDate: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await resolveScope(ctx, args.locationId);
    if (!scope) return null;

    const allLeadsRaw = await ctx.db.query("leads").collect();
    const allLeads = scopeLeads(allLeadsRaw, scope.locationId, scope.locked);

    const moveIns = allLeads.filter(
      (l) => l.moveInDate && l.moveInDate >= args.startDate && l.moveInDate <= args.endDate
    );
    const moveOuts = allLeads.filter(
      (l) => l.moveOutDate && l.moveOutDate >= args.startDate && l.moveOutDate <= args.endDate
    );

    return {
      moveInCount: moveIns.length,
      moveOutCount: moveOuts.length,
      netChange: moveIns.length - moveOuts.length,
      moveIns: moveIns.map((l) => ({
        name: `${l.firstName} ${l.lastName}`,
        unit: l.unitNumber ?? "—",
        careLevel: l.careLevel ?? "—",
        moveInDate: l.moveInDate ?? "—",
        source: l.source ?? "—",
      })),
      moveOuts: moveOuts.map((l) => ({
        name: `${l.firstName} ${l.lastName}`,
        unit: l.unitNumber ?? "—",
        moveOutDate: l.moveOutDate ?? "—",
      })),
    };
  },
});

// ─── Document Completion Report ────────────────────────────────────────────

export const documentCompletionReport = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await resolveScope(ctx, args.locationId);
    if (!scope) return null;

    const activeLeadsRaw = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stage", "moved_in"))
      .collect();
    const activeLeads = scopeLeads(activeLeadsRaw, scope.locationId, scope.locked);

    const rows = await Promise.all(
      activeLeads.map(async (lead) => {
        const docs = await ctx.db
          .query("documents")
          .withIndex("by_lead", (q) => q.eq("leadId", lead._id))
          .collect();
        const total = docs.length;
        const completed = docs.filter(
          (d) => d.status === "signed" || d.status === "received" || d.status === "na"
        ).length;
        const pending = docs.filter(
          (d) => d.status === "not_started" || d.status === "sent"
        ).length;
        return {
          name: `${lead.firstName} ${lead.lastName}`,
          unit: lead.unitNumber ?? "—",
          total,
          completed,
          pending,
          completionPct: total > 0 ? Math.round((completed / total) * 100) : 0,
        };
      })
    );

    const avgCompletion =
      rows.length > 0
        ? Math.round(rows.reduce((s, r) => s + r.completionPct, 0) / rows.length)
        : 0;

    return { rows, avgCompletion };
  },
});

// ─── Incident Summary ──────────────────────────────────────────────────────

export const incidentSummary = query({
  args: { startDate: v.string(), endDate: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await resolveScope(ctx, args.locationId);
    if (!scope) return null;

    const allIncidents = await ctx.db.query("incidents").collect();
    const scopedIncidents = scope.locationId
      ? allIncidents.filter((i) => i.locationId === scope.locationId)
      : scope.locked
        ? []
        : allIncidents;
    const filtered = scopedIncidents.filter(
      (i) => i.incidentDate >= args.startDate && i.incidentDate <= args.endDate
    );

    const byType: Record<string, number> = {};
    const bySeverity: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    for (const i of filtered) {
      byType[i.incidentType] = (byType[i.incidentType] ?? 0) + 1;
      bySeverity[i.severity] = (bySeverity[i.severity] ?? 0) + 1;
      byStatus[i.status] = (byStatus[i.status] ?? 0) + 1;
    }

    return {
      total: filtered.length,
      open: filtered.filter((i) => i.status === "open").length,
      closed: filtered.filter((i) => i.status === "closed").length,
      byType,
      bySeverity,
      byStatus,
      rows: filtered.map((i) => ({
        date: i.incidentDate,
        resident: i.residentName ?? "—",
        type: i.incidentType,
        severity: i.severity,
        status: i.status,
        description: i.description.slice(0, 80) + (i.description.length > 80 ? "…" : ""),
      })),
    };
  },
});

// ─── Billing Summary ──────────────────────────────────────────────────────

export const billingSummary = query({
  args: { startDate: v.string(), endDate: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await resolveScope(ctx, args.locationId);
    if (!scope) return null;

    const invoices = await ctx.db.query("invoices").collect();
    const filteredByDate = invoices.filter(
      (inv) => inv.periodStart >= args.startDate && inv.periodStart <= args.endDate
    );

    // Invoices are lead-linked, not location-linked directly — resolve via the lead.
    const filtered = await Promise.all(
      filteredByDate.map(async (inv) => {
        if (!scope.locationId && !scope.locked) return inv;
        const lead = await ctx.db.get(inv.leadId);
        if (!lead) return null;
        if (scope.locationId ? lead.locationId === scope.locationId : !scope.locked) return inv;
        return null;
      }),
    ).then((rows) => rows.filter((r): r is NonNullable<typeof r> => r !== null));

    const totalBilled = filtered.reduce((s, i) => s + i.totalAmount, 0);
    const totalPaid = filtered
      .filter((i) => i.status === "paid")
      .reduce((s, i) => s + (i.paidAmount ?? i.totalAmount), 0);
    const totalOutstanding = filtered
      .filter((i) => i.status === "sent" || i.status === "overdue")
      .reduce((s, i) => s + i.totalAmount, 0);

    const byStatus: Record<string, number> = {};
    for (const i of filtered) {
      byStatus[i.status] = (byStatus[i.status] ?? 0) + 1;
    }

    // Enrich with lead names
    const rows = await Promise.all(
      filtered.map(async (inv) => {
        const lead = await ctx.db.get(inv.leadId);
        return {
          invoiceNumber: inv.invoiceNumber,
          resident: lead ? `${lead.firstName} ${lead.lastName}` : "—",
          periodStart: inv.periodStart,
          periodEnd: inv.periodEnd,
          total: inv.totalAmount,
          status: inv.status,
          dueDate: inv.dueDate ?? "—",
          paidDate: inv.paidDate ?? "—",
        };
      })
    );

    return {
      totalBilled,
      totalPaid,
      totalOutstanding,
      invoiceCount: filtered.length,
      byStatus,
      rows,
    };
  },
});

// ─── Pipeline / Lead Source Report ─────────────────────────────────────────

export const pipelineReport = query({
  args: { startDate: v.string(), endDate: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const scope = await resolveScope(ctx, args.locationId);
    if (!scope) return null;

    const allLeadsRaw = await ctx.db.query("leads").collect();
    const allLeads = scopeLeads(allLeadsRaw, scope.locationId, scope.locked);
    const filtered = allLeads.filter((l) => {
      const d = new Date(l._creationTime).toISOString().slice(0, 10);
      return d >= args.startDate && d <= args.endDate;
    });

    const bySource: Record<string, number> = {};
    const byStage: Record<string, number> = {};
    for (const l of filtered) {
      const src = l.source ?? "unknown";
      bySource[src] = (bySource[src] ?? 0) + 1;
      byStage[l.stage] = (byStage[l.stage] ?? 0) + 1;
    }

    const conversionRate =
      filtered.length > 0
        ? Math.round(
            (filtered.filter((l) => l.stage === "moved_in" || l.stage === "moved_out").length /
              filtered.length) *
              100
          )
        : 0;

    return {
      total: filtered.length,
      conversionRate,
      bySource,
      byStage,
      rows: filtered.map((l) => ({
        name: `${l.firstName} ${l.lastName}`,
        stage: l.stage,
        source: l.source ?? "—",
        created: new Date(l._creationTime).toISOString().slice(0, 10),
        moveInDate: l.moveInDate ?? "—",
      })),
    };
  },
});
