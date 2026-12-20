import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { keepUntil, retentionStatus, safeName } from "./recordsRetentionLogic.ts";

const PER_TABLE = 500;
const DENIED = "Only administrators can open the records archive";

type ArchiveFile = { folder: string; name: string; url: string };

/** Former staff and discharged residents at a community, with the date each record can be destroyed. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    if (!(await can(ctx, user, "records_archive", "edit"))) return { allowed: false as const };
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { allowed: true as const, locationId: null, staff: [], residents: [] };
    const [users, leads] = await Promise.all([
      ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(1000),
      ctx.db.query("leads").withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_out")).take(1000),
    ]);
    const row = (end: string | undefined) => ({
      endDate: end ?? null, keepUntil: end ? keepUntil(end) : null, status: retentionStatus(end, args.today),
    });
    return {
      allowed: true as const, locationId,
      staff: users.filter((u) => u.isActive === false || !!u.terminationDate)
        .map((u) => ({ _id: u._id, name: u.name ?? u.email ?? "Staff", title: u.title ?? null, reason: u.terminationReason ?? null, ...row(u.terminationDate) }))
        .sort((a, b) => (b.endDate ?? "").localeCompare(a.endDate ?? "")),
      residents: leads
        .map((l) => ({ _id: l._id, name: `${l.firstName} ${l.lastName}`, title: l.unitNumber ? `Apt ${l.unitNumber}` : null, reason: null, ...row(l.moveOutDate) }))
        .sort((a, b) => (b.endDate ?? "").localeCompare(a.endDate ?? "")),
    };
  },
});

async function requireArchive(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, user, "records_archive", "edit"))) return fail("FORBIDDEN", DENIED);
  return user;
}

async function fileUrl(ctx: MutationCtx, files: ArchiveFile[], folder: string, storageId: Id<"_storage"> | undefined, name: string) {
  if (!storageId) return;
  const url = await ctx.storage.getUrl(storageId);
  if (url) files.push({ folder, name: safeName(name), url });
}

/** Drops sign-in identifiers that mean nothing outside the app. */
function strip<T extends Record<string, unknown>>(doc: T) {
  const { tokenIdentifier: _t, ...rest } = doc;
  return rest;
}

async function residentBundle(ctx: MutationCtx, lead: Doc<"leads">) {
  const by = { leadId: lead._id };
  const q = <T>(p: Promise<T>) => p;
  const [documents, medications, orders, labs, incidents, assessments, notes, contacts, dispositions] = await Promise.all([
    q(ctx.db.query("documents").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("medications").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("physician_orders").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("lab_orders").withIndex("by_lead_and_ordered", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("incidents").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("assessments").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("clinical_notes").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("emergency_contacts").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
    q(ctx.db.query("med_dispositions").withIndex("by_lead", (x) => x.eq("leadId", by.leadId)).take(PER_TABLE)),
  ]);
  const files: ArchiveFile[] = [];
  for (const d of documents) await fileUrl(ctx, files, "Documents", d.storageId, d.fileName ?? `${d.docType}`);
  for (const o of orders) await fileUrl(ctx, files, "Physician orders", o.orderFileStorageId, o.orderFileName ?? `order-${o._id}`);
  for (const l of labs) await fileUrl(ctx, files, "Lab reports", l.reportStorageId, l.reportFileName ?? `${l.testName}`);
  return {
    files,
    record: {
      resident: lead, emergencyContacts: contacts, medications, physicianOrders: orders, labOrders: labs,
      incidents, assessments, clinicalNotes: notes, medicationDispositions: dispositions, documents,
    },
  };
}

async function staffBundle(ctx: MutationCtx, staff: Doc<"users">) {
  const [certs, papers] = await Promise.all([
    ctx.db.query("staff_certifications").withIndex("by_user", (x) => x.eq("userId", staff._id)).take(PER_TABLE),
    ctx.db.query("staff_documents").withIndex("by_user", (x) => x.eq("userId", staff._id)).take(PER_TABLE),
  ]);
  const files: ArchiveFile[] = [];
  for (const c of certs) await fileUrl(ctx, files, "Certifications", c.storageId, c.fileName ?? c.type);
  for (const p of papers) await fileUrl(ctx, files, "Personnel file", p.storageId, p.fileName);
  return { files, record: { employee: strip(staff), certifications: certs, personnelDocuments: papers } };
}

/**
 * Everything needed to build a ZIP of one person's record: the data as JSON plus short-lived
 * file links. A mutation so every export lands in the audit log.
 */
export const exportBundle = mutation({
  args: { kind: v.union(v.literal("staff"), v.literal("resident")), id: v.string() },
  handler: async (ctx, args) => {
    const user = await requireArchive(ctx);
    const exportedAt = new Date().toISOString();
    if (args.kind === "resident") {
      const id = ctx.db.normalizeId("leads", args.id);
      const lead = id ? await ctx.db.get("leads", id) : null;
      if (!lead || !canAccessLocation(user, lead.locationId)) return fail("NOT_FOUND", "Resident not found");
      const name = `${lead.firstName} ${lead.lastName}`;
      const bundle = await residentBundle(ctx, lead);
      await logAction(ctx, { action: "export", resourceType: "resident_record", resourceId: lead._id, resourceLabel: name, leadId: lead._id, description: `Exported the full record for ${name}` });
      return { name, endDate: lead.moveOutDate ?? null, keepUntil: lead.moveOutDate ? keepUntil(lead.moveOutDate) : null, exportedAt, exportedBy: user.name ?? "Administrator", ...bundle };
    }
    const id = ctx.db.normalizeId("users", args.id);
    const staff = id ? await ctx.db.get("users", id) : null;
    if (!staff || !canAccessLocation(user, staff.locationId)) return fail("NOT_FOUND", "Staff member not found");
    const name = staff.name ?? staff.email ?? "Staff";
    const bundle = await staffBundle(ctx, staff);
    await logAction(ctx, { action: "export", resourceType: "personnel_record", resourceId: staff._id, resourceLabel: name, description: `Exported the personnel file for ${name}` });
    return { name, endDate: staff.terminationDate ?? null, keepUntil: staff.terminationDate ? keepUntil(staff.terminationDate) : null, exportedAt, exportedBy: user.name ?? "Administrator", ...bundle };
  },
});
