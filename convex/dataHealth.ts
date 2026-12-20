import { query, mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate, canAccessLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";


export type HealthIssueKind =
  | "med_past_end"
  | "med_moved_out"
  | "no_care_plan"
  | "no_assessment"
  | "cert_expired"
  | "staff_no_role"
  | "staff_no_location"
  | "room_no_resident"
  | "resident_no_room";

export type HealthIssue = {
  id: string;
  kind: HealthIssueKind;
  severity: "high" | "medium";
  title: string;
  detail: string;
  leadId?: Id<"leads">;
  userId?: Id<"users">;
  medicationId?: Id<"medications">;
  roomId?: Id<"rooms">;
  /** Best guess at the right match, so fixing is one click */
  suggestion?: { leadId?: Id<"leads">; roomId?: Id<"rooms">; label: string };
};

const CERT_LABELS: Record<Doc<"staff_certifications">["type"], string> = {
  cna_license: "CNA license",
  cpr_first_aid: "CPR / First Aid",
  food_handler: "Food handler permit",
  background_check: "Background check",
  tb_test: "TB test",
  other: "Certification",
};

function fullName(lead: Doc<"leads">): string {
  return `${lead.firstName} ${lead.lastName}`.trim();
}

async function leadsInStage(ctx: QueryCtx, user: Doc<"users">, stage: "moved_in" | "moved_out") {
  if (isCorporate(user)) {
    return ctx.db.query("leads").withIndex("by_stage", (q) => q.eq("stage", stage)).collect();
  }
  if (!user.locationId) return [];
  const locationId = user.locationId;
  return ctx.db
    .query("leads")
    .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", stage))
    .collect();
}

async function residentIssues(ctx: QueryCtx, user: Doc<"users">, today: string): Promise<HealthIssue[]> {
  const issues: HealthIssue[] = [];
  const residents = await leadsInStage(ctx, user, "moved_in");

  await Promise.all(
    residents.map(async (lead) => {
      const name = fullName(lead);
      const [activeMeds, activePlan, assessments] = await Promise.all([
        ctx.db
          .query("medications")
          .withIndex("by_lead_and_active", (q) => q.eq("leadId", lead._id).eq("isActive", true))
          .collect(),
        ctx.db
          .query("care_plans")
          .withIndex("by_lead_and_status", (q) => q.eq("leadId", lead._id).eq("status", "active"))
          .first(),
        ctx.db.query("assessments").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).collect(),
      ]);

      for (const med of activeMeds) {
        if (med.endDate && med.endDate.slice(0, 10) < today) {
          issues.push({
            id: `med_past_end:${med._id}`,
            kind: "med_past_end",
            severity: "high",
            title: `${med.name} ${med.dose} still active after its order ended`,
            detail: `${name} · order ended ${med.endDate.slice(0, 10)}`,
            leadId: lead._id,
            medicationId: med._id,
          });
        }
      }
      if (!activePlan) {
        issues.push({
          id: `no_care_plan:${lead._id}`,
          kind: "no_care_plan",
          severity: "high",
          title: `${name} has no active care plan`,
          detail: "Add at least one active care plan goal",
          leadId: lead._id,
        });
      }
      if (!assessments.some((a) => a.status === "completed")) {
        issues.push({
          id: `no_assessment:${lead._id}`,
          kind: "no_assessment",
          severity: "medium",
          title: `${name} has no completed assessment`,
          detail: assessments.length > 0 ? `${assessments.length} assessment(s) not yet completed` : "No assessments on file",
          leadId: lead._id,
        });
      }
    }),
  );

  // Moved-out residents should not have any active medications left on the MAR
  const movedOut = await leadsInStage(ctx, user, "moved_out");
  await Promise.all(
    movedOut.map(async (lead) => {
      const meds = await ctx.db
        .query("medications")
        .withIndex("by_lead_and_active", (q) => q.eq("leadId", lead._id).eq("isActive", true))
        .collect();
      for (const med of meds) {
        issues.push({
          id: `med_moved_out:${med._id}`,
          kind: "med_moved_out",
          severity: "high",
          title: `${med.name} ${med.dose} still active for a moved-out resident`,
          detail: `${fullName(lead)} has moved out`,
          leadId: lead._id,
          medicationId: med._id,
        });
      }
    }),
  );

  return issues;
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Apartments marked occupied with nobody linked, and residents who aren't linked to any apartment. */
async function roomIssues(ctx: QueryCtx, user: Doc<"users">): Promise<HealthIssue[]> {
  const rooms = isCorporate(user)
    ? await ctx.db.query("rooms").take(2000)
    : user.locationId
      ? await ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", user.locationId)).take(2000)
      : [];
  const residents = await leadsInStage(ctx, user, "moved_in");
  const linked = new Set(rooms.map((r) => r.currentLeadId).filter(Boolean));
  const unplaced = residents.filter((l) => !linked.has(l._id));
  const issues: HealthIssue[] = [];

  for (const r of rooms) {
    if (r.status !== "occupied" || r.currentLeadId) continue;
    const here = unplaced.filter((l) => l.locationId === r.locationId);
    // Older apartments kept the resident's name in notes; otherwise match on unit number
    const byName = r.notes ? here.find((l) => norm(fullName(l)).includes(norm(r.notes!)) || norm(r.notes!).includes(norm(fullName(l)))) : undefined;
    const match = byName ?? here.find((l) => l.unitNumber === r.roomNumber);
    issues.push({
      id: `room_no_resident:${r._id}`,
      kind: "room_no_resident",
      severity: "medium",
      title: `Apt ${r.roomNumber} is marked occupied but no resident is linked`,
      detail: r.notes ? `Note on the apartment says "${r.notes}"` : "Link the resident who lives here, or mark it vacant",
      roomId: r._id,
      suggestion: match ? { leadId: match._id, label: fullName(match) } : undefined,
    });
  }
  for (const l of unplaced) {
    const open = rooms.find((r) => r.locationId === l.locationId && r.roomNumber === l.unitNumber && !r.currentLeadId);
    issues.push({
      id: `resident_no_room:${l._id}`,
      kind: "resident_no_room",
      severity: "medium",
      title: `${fullName(l)} isn't linked to an apartment`,
      detail: l.unitNumber ? `Record says unit ${l.unitNumber}` : "No unit number on their record",
      leadId: l._id,
      suggestion: open ? { roomId: open._id, label: `Apt ${open.roomNumber}` } : undefined,
    });
  }
  return issues;
}

async function staffIssues(ctx: QueryCtx, user: Doc<"users">, today: string): Promise<HealthIssue[]> {
  const issues: HealthIssue[] = [];
  let staff: Doc<"users">[];
  if (isCorporate(user)) {
    staff = await ctx.db.query("users").collect();
  } else if (user.locationId) {
    const locationId = user.locationId;
    staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect();
  } else {
    staff = [];
  }
  const activeStaff = staff.filter((s) => s.isActive !== false);

  await Promise.all(
    activeStaff.map(async (s) => {
      const name = s.name ?? s.email ?? "Unnamed staff member";
      if (!s.role) {
        issues.push({
          id: `staff_no_role:${s._id}`,
          kind: "staff_no_role",
          severity: "medium",
          title: `${name} has no role assigned`,
          detail: "They can't see the right pages until a role is set",
          userId: s._id,
        });
      }
      if (s.role !== "corporate" && !s.locationId) {
        issues.push({
          id: `staff_no_location:${s._id}`,
          kind: "staff_no_location",
          severity: "medium",
          title: `${name} has no location assigned`,
          detail: "Non-corporate staff need a community to see residents",
          userId: s._id,
        });
      }

      const certs = await ctx.db.query("staff_certifications").withIndex("by_user", (q) => q.eq("userId", s._id)).collect();
      // Only the most recent cert of each type counts, so a renewed cert clears the issue
      const latestByType = new Map<string, Doc<"staff_certifications">>();
      for (const c of certs) {
        const prev = latestByType.get(c.type);
        if (!prev || (c.expiryDate ?? "") > (prev.expiryDate ?? "")) latestByType.set(c.type, c);
      }
      for (const c of latestByType.values()) {
        if (c.expiryDate && c.expiryDate.slice(0, 10) < today) {
          issues.push({
            id: `cert_expired:${c._id}`,
            kind: "cert_expired",
            severity: "high",
            title: `${name}'s ${CERT_LABELS[c.type]} has expired`,
            detail: `Expired ${c.expiryDate.slice(0, 10)}`,
            userId: s._id,
          });
        }
      }
    }),
  );
  return issues;
}

async function collectIssues(ctx: QueryCtx, user: Doc<"users">, today: string): Promise<HealthIssue[]> {
  const [residents, staff, rooms] = await Promise.all([
    residentIssues(ctx, user, today),
    staffIssues(ctx, user, today),
    roomIssues(ctx, user),
  ]);
  const severityRank = { high: 0, medium: 1 } as const;
  return [...residents, ...staff, ...rooms].sort(
    (a, b) => severityRank[a.severity] - severityRank[b.severity] || a.title.localeCompare(b.title),
  );
}

/** Full list of record problems for the Data Health page. Returns null for roles without access. */
export const listIssues = query({
  args: { today: v.string() },
  handler: async (ctx, args): Promise<HealthIssue[] | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "data_health", "edit"))) return null;
    return collectIssues(ctx, user, args.today);
  },
});

/** Count for the sidebar badge. Returns 0 for roles without access. */
export const issueCount = query({
  args: { today: v.string() },
  handler: async (ctx, args): Promise<number> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "data_health", "edit"))) return 0;
    const issues = await collectIssues(ctx, user, args.today);
    return issues.length;
  },
});

/** One-click fix: take medications off the active MAR. */
export const discontinueMedications = mutation({
  args: { ids: v.array(v.id("medications")) },
  handler: async (ctx, args): Promise<number> => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (!(await can(ctx, user, "data_health", "edit"))) {
      throw new ConvexError({ message: "You don't have permission to change medications", code: "FORBIDDEN" });
    }
    if (args.ids.length > 200) {
      throw new ConvexError({ message: "Too many medications at once", code: "BAD_REQUEST" });
    }

    let changed = 0;
    for (const id of args.ids) {
      const med = await ctx.db.get(id);
      if (!med || !med.isActive) continue;
      const lead = await ctx.db.get(med.leadId);
      if (!lead || !canAccessLocation(user, lead.locationId)) continue;
      await ctx.db.patch(id, { isActive: false });
      await logAction(ctx, {
        action: "medication.discontinue",
        resourceType: "medication",
        resourceId: id,
        resourceLabel: `${med.name} ${med.dose}`,
        description: `Discontinued ${med.name} from Data Health check`,
        before: { isActive: true },
        after: { isActive: false },
        leadId: med.leadId,
      });
      changed++;
    }
    return changed;
  },
});
