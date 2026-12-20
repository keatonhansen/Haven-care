import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { mutation, query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { CERT_LABELS, computeCertStatus } from "./staffCompliance.ts";
import { canFileStaff, canRecordTraining, canRecordVaccines, canUseInbox } from "./scanRoles.ts";
import { checkScanAlert, markAwaitedFiled, releaseAwaited } from "./scanAlerts.ts";
import { TRAINING_TARGET, normalizeTraining } from "./trainingScanLogic.ts";
import { VACCINE_TARGET, normalizeVaccines } from "./residentVaccineLogic.ts";
import {
  MAX_SCAN_BYTES, SCAN_MIME_TYPES, STALE_MS, STAFF_FILE_KINDS, filingDatesProblem, matchPerson, normalizeSuggestion,
  targetByKey, type StaffFileKind,
} from "./scanInboxLogic.ts";

export { INBOX_ROLES, canFileStaff, canUseInbox } from "./scanRoles.ts";

const MAX_OPEN = 100;
const MAX_PEOPLE = 1000;

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

async function requireInboxUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Not authenticated");
  if (!(await canUseInbox(ctx, user))) return fail("FORBIDDEN", "Your role can't use the scan inbox");
  return user;
}

async function requireLocationFor(ctx: QueryCtx | MutationCtx, user: Doc<"users">, requested?: Id<"locations">) {
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) return fail("FORBIDDEN", "Pick a community first");
  return locationId;
}

async function requireRow(ctx: MutationCtx, id: Id<"scan_inbox">) {
  const user = await requireInboxUser(ctx);
  const row = await ctx.db.get("scan_inbox", id);
  if (!row) return fail("NOT_FOUND", "That document is no longer in the inbox");
  await requireLocationFor(ctx, user, row.locationId);
  return { user, row };
}

/** Active staff and residents at a community, as the choices for filing. */
async function peopleAt(ctx: QueryCtx | MutationCtx, locationId: Id<"locations">) {
  const [users, leads] = await Promise.all([
    ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_PEOPLE),
    ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(MAX_PEOPLE),
  ]);
  const staff = users
    .filter((u) => u.isActive !== false && u.name)
    .map((u) => ({ _id: u._id, name: u.name ?? "", role: u.role ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const residents = leads
    .filter((l) => !l.lostAt && l.stage !== "moved_out")
    .map((l) => ({ _id: l._id, name: residentName(l), stage: l.stage, unit: l.unitNumber ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { staff, residents };
}

export const isStale = (row: Doc<"scan_inbox">) => row.status === "reading" && Date.now() - new Date(row.startedAt).getTime() > STALE_MS;

// ── Adding documents ──────────────────────────────────────────────────────────

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireInboxUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const add = mutation({
  args: { locationId: v.optional(v.id("locations")), storageId: v.id("_storage"), fileName: v.string() },
  handler: async (ctx, args): Promise<Id<"scan_inbox">> => {
    const user = await requireInboxUser(ctx);
    const locationId = await requireLocationFor(ctx, user, args.locationId);
    const meta = await ctx.db.system.get(args.storageId);
    if (!meta) return fail("NOT_FOUND", "Upload not found");
    const mimeType = meta.contentType ?? "";
    if (!(SCAN_MIME_TYPES as readonly string[]).includes(mimeType)) {
      await ctx.storage.delete(args.storageId);
      return fail("BAD_REQUEST", "Add a PDF or a photo (JPG, PNG or WEBP)");
    }
    if (meta.size > MAX_SCAN_BYTES) {
      await ctx.storage.delete(args.storageId);
      return fail("BAD_REQUEST", "File is larger than 5 MB. Split it or scan fewer pages at a time.");
    }
    const now = new Date().toISOString();
    const id = await ctx.db.insert("scan_inbox", {
      locationId, storageId: args.storageId, fileName: args.fileName.trim().slice(0, 200) || "Scan.pdf", mimeType,
      status: "reading", uploadedBy: user._id, uploadedByName: user.name ?? "Staff", uploadedAt: now, startedAt: now, source: "app",
    });
    await ctx.scheduler.runAfter(0, internal.scanInboxAI.read, { id });
    return id;
  },
});

export const retry = mutation({
  args: { id: v.id("scan_inbox") },
  handler: async (ctx, args) => {
    const { row } = await requireRow(ctx, args.id);
    if (row.status !== "failed" && !isStale(row)) return fail("BAD_REQUEST", "This document isn't stuck");
    await ctx.db.patch("scan_inbox", row._id, { status: "reading", error: undefined, startedAt: new Date().toISOString() });
    await ctx.scheduler.runAfter(0, internal.scanInboxAI.read, { id: row._id });
    return null;
  },
});

/** Removes a document from the inbox and deletes the uploaded file. */
export const dismiss = mutation({
  args: { id: v.id("scan_inbox") },
  handler: async (ctx, args) => {
    const { row } = await requireRow(ctx, args.id);
    if (row.status === "filed") return fail("CONFLICT", "Already filed");
    await releaseAwaited(ctx, row._id);
    await ctx.db.delete("scan_inbox", row._id);
    await ctx.storage.delete(row.storageId);
    return null;
  },
});

// ── Reviewing ─────────────────────────────────────────────────────────────────

export const list = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canUseInbox(ctx, user))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, rows: [], filed: [], staff: [], residents: [], canFileStaff: false, canRecordTraining: false, canRecordVaccines: false };
    const byStatus = (status: Doc<"scan_inbox">["status"], n: number) =>
      ctx.db.query("scan_inbox").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", status)).order("desc").take(n);
    const [reading, ready, failed, filed, people] = await Promise.all([
      byStatus("reading", MAX_OPEN), byStatus("ready", MAX_OPEN), byStatus("failed", MAX_OPEN), byStatus("filed", 30), peopleAt(ctx, locationId),
    ]);
    const staffFiling = await canFileStaff(ctx, user);
    const training = await canRecordTraining(ctx, user);
    const canVaccines = await canRecordVaccines(ctx, user);
    const open = [...reading, ...ready, ...failed].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    return {
      locationId,
      canFileStaff: staffFiling,
      canRecordTraining: training,
      canRecordVaccines: canVaccines,
      // Training managers need the staff list to match sign-in sheet names
      staff: staffFiling || training ? people.staff : [],
      residents: people.residents,
      rows: await Promise.all(open.map(async (r) => {
        const stale = isStale(r);
        const isTraining = r.suggestion?.target === TRAINING_TARGET;
        // Staff paperwork stays hidden from roles that can't file it
        const hidden = r.suggestion?.personKind === "staff" && !(staffFiling || (isTraining && training));
        return {
          _id: r._id,
          fileName: r.fileName,
          mimeType: r.mimeType,
          status: stale ? ("failed" as const) : r.status,
          error: stale ? "Reading took too long" : r.error ?? null,
          uploadedByName: r.uploadedByName,
          uploadedAt: r.uploadedAt,
          source: r.source ?? "app",
          sender: r.sender ?? null,
          suggestion: r.suggestion ?? null,
          matchedUserId: staffFiling ? r.matchedUserId ?? null : null,
          matchedLeadId: r.matchedLeadId ?? null,
          training: hidden ? null : r.training ?? null,
          vaccines: r.vaccines ?? null,
          restricted: hidden,
          fileUrl: hidden ? null : await ctx.storage.getUrl(r.storageId),
        };
      })),
      filed: filed.map((r) => ({
        _id: r._id, fileName: r.fileName, filedAt: r.filedAt ?? r.uploadedAt, filedByName: r.filedByName ?? "",
        filedTarget: r.filedTarget ?? "", filedPersonName: r.filedPersonName ?? "",
        filedUserId: r.filedUserId ?? null, filedLeadId: r.filedLeadId ?? null,
      })).filter((r) => staffFiling || !r.filedUserId),
    };
  },
});

/** What is already on file in the chosen spot, so staff know a scan will replace it. */
export const onFile = query({
  args: { target: v.string(), userId: v.optional(v.id("users")), leadId: v.optional(v.id("leads")) },
  handler: async (ctx, args): Promise<{ fileName: string | null; replaces: boolean } | null> => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canUseInbox(ctx, user))) return null;
    const target = targetByKey(args.target);
    if (!target) return null;
    if (target.kind === "cert" && args.userId) {
      const cert = await ctx.db.query("staff_certifications")
        .withIndex("by_user_and_type", (q) => q.eq("userId", args.userId!).eq("type", target.type)).first();
      return cert ? { fileName: cert.fileName ?? null, replaces: true } : null;
    }
    if (target.kind === "resident_doc" && args.leadId) {
      const doc = await ctx.db.query("documents")
        .withIndex("by_lead_and_type", (q) => q.eq("leadId", args.leadId!).eq("docType", target.type)).unique();
      return doc?.storageId ? { fileName: doc.fileName ?? null, replaces: true } : null;
    }
    return null;
  },
});

// ── Filing ────────────────────────────────────────────────────────────────────

export const file = mutation({
  args: {
    id: v.id("scan_inbox"),
    target: v.string(),
    userId: v.optional(v.id("users")),
    leadId: v.optional(v.id("leads")),
    issuedDate: v.optional(v.string()),
    expiryDate: v.optional(v.string()),
    certNumber: v.optional(v.string()),
    issuingBody: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ personName: string; label: string }> => {
    const { user, row } = await requireRow(ctx, args.id);
    if (row.status === "filed") return fail("CONFLICT", "Already filed");
    if (row.status === "reading" && !isStale(row)) return fail("BAD_REQUEST", "Still reading this document. Try again in a moment.");
    const target = targetByKey(args.target);
    if (!target) return fail("BAD_REQUEST", "Pick where to file this document");
    if (target.kind === "training") return fail("BAD_REQUEST", "Record training sheets with Record training");
    if (target.kind === "vaccine") return fail("BAD_REQUEST", "Record vaccine cards with Review and record");
    const issuedDate = args.issuedDate?.trim() || undefined;
    const expiryDate = args.expiryDate?.trim() || undefined;
    const dateProblem = filingDatesProblem(issuedDate, expiryDate);
    if (dateProblem) return fail("BAD_REQUEST", dateProblem);
    const notes = args.notes?.trim().slice(0, 1000) || undefined;
    const now = new Date().toISOString();
    const who = user.name ?? "Staff";
    const fileName = row.fileName;
    let personName = "";
    let filed: { filedUserId?: Id<"users">; filedLeadId?: Id<"leads"> } = {};

    if (target.person === "staff") {
      if (!(await canFileStaff(ctx, user))) return fail("FORBIDDEN", "Only administrators, nursing and scheduling can file staff paperwork");
      if (!args.userId) return fail("BAD_REQUEST", "Pick the staff member");
      const staff = await ctx.db.get("users", args.userId);
      if (!staff) return fail("NOT_FOUND", "Staff member not found");
      if (staff.locationId !== row.locationId) return fail("BAD_REQUEST", "That staff member works at a different community");
      personName = staff.name ?? "Staff";
      filed = { filedUserId: staff._id };

      if (target.kind === "cert") {
        const fields = {
          issuedDate, expiryDate, status: computeCertStatus(expiryDate), storageId: row.storageId, fileName, updatedBy: user._id,
          ...(args.certNumber?.trim() ? { certNumber: args.certNumber.trim().slice(0, 60) } : {}),
          ...(args.issuingBody?.trim() ? { issuingBody: args.issuingBody.trim().slice(0, 120) } : {}),
          ...(notes ? { notes } : {}),
        };
        const existing = await ctx.db.query("staff_certifications")
          .withIndex("by_user_and_type", (q) => q.eq("userId", staff._id).eq("type", target.type)).first();
        // "Other" can hold many different certificates, so it always adds a new one
        if (existing && target.type !== "other") {
          await ctx.db.patch("staff_certifications", existing._id, fields);
          if (existing.storageId && existing.storageId !== row.storageId) await ctx.storage.delete(existing.storageId);
        } else {
          await ctx.db.insert("staff_certifications", { userId: staff._id, type: target.type, ...fields });
        }
      } else {
        await ctx.db.insert("staff_documents", {
          userId: staff._id, kind: target.type, storageId: row.storageId, fileName,
          documentDate: issuedDate, notes, addedByName: who, addedAt: now,
        });
      }
    } else {
      if (!args.leadId) return fail("BAD_REQUEST", "Pick the resident");
      const lead = await ctx.db.get("leads", args.leadId);
      if (!lead) return fail("NOT_FOUND", "Resident not found");
      if (lead.locationId !== row.locationId) return fail("BAD_REQUEST", "That resident is at a different community");
      personName = residentName(lead);
      filed = { filedLeadId: lead._id };
      const existing = await ctx.db.query("documents")
        .withIndex("by_lead_and_type", (q) => q.eq("leadId", lead._id).eq("docType", target.type)).unique();
      if (existing) {
        // A signed copy stays signed; anything else is now in hand
        const status = existing.status === "signed" ? "signed" : "received";
        await ctx.db.patch("documents", existing._id, {
          status, storageId: row.storageId, fileName, updatedBy: user._id, ...(notes ? { notes } : {}),
        });
        if (existing.storageId && existing.storageId !== row.storageId) await ctx.storage.delete(existing.storageId);
      } else {
        await ctx.db.insert("documents", {
          leadId: lead._id, docType: target.type, status: "received", storageId: row.storageId, fileName, notes, updatedBy: user._id,
        });
      }
    }

    await ctx.db.patch("scan_inbox", row._id, {
      status: "filed", filedByName: who, filedAt: now, filedTarget: target.key, filedPersonName: personName, ...filed,
    });
    await markAwaitedFiled(ctx, row._id, target.key, { userId: filed.filedUserId, leadId: filed.filedLeadId });
    const label = target.kind === "cert" ? CERT_LABELS[target.type] ?? target.label : target.label;
    await logAction(ctx, {
      action: "scan.file", resourceType: target.person === "staff" ? "user" : "document",
      resourceId: filed.filedUserId ?? filed.filedLeadId, resourceLabel: `${personName} · ${label}`,
      description: `Filed scanned "${fileName}" as ${label} for ${personName}`,
      after: { issuedDate: issuedDate ?? null, expiryDate: expiryDate ?? null },
      leadId: filed.filedLeadId,
    });
    return { personName, label };
  },
});

// ── Personnel files ───────────────────────────────────────────────────────────

/** Onboarding and personnel papers for every staff member at a community. */
export const listStaffDocuments = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canFileStaff(ctx, user))) return [];
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const { staff } = await peopleAt(ctx, locationId);
    const rows = await Promise.all(staff.slice(0, 300).map((s) =>
      ctx.db.query("staff_documents").withIndex("by_user", (q) => q.eq("userId", s._id)).take(50)));
    return Promise.all(rows.flat().map(async (d) => ({
      _id: d._id, userId: d.userId, kind: d.kind, label: STAFF_FILE_KINDS[d.kind as StaffFileKind] ?? d.kind,
      fileName: d.fileName, documentDate: d.documentDate ?? null, addedByName: d.addedByName, addedAt: d.addedAt,
      url: await ctx.storage.getUrl(d.storageId),
    })));
  },
});

export const removeStaffDocument = mutation({
  args: { id: v.id("staff_documents") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Not authenticated");
    if (!(await canFileStaff(ctx, user))) return fail("FORBIDDEN", "Only administrators, nursing and scheduling can change personnel files");
    const doc = await ctx.db.get("staff_documents", args.id);
    if (!doc) return null;
    const staff = await ctx.db.get("users", doc.userId);
    if (user.role !== "corporate" && staff?.locationId !== user.locationId) return fail("FORBIDDEN", "Not authorized for this community");
    await ctx.db.delete("staff_documents", doc._id);
    await ctx.storage.delete(doc.storageId);
    const label = STAFF_FILE_KINDS[doc.kind as StaffFileKind] ?? doc.kind;
    await logAction(ctx, {
      action: "staff_document.delete", resourceType: "user", resourceId: doc.userId, resourceLabel: `${staff?.name ?? "Staff"} · ${label}`,
      description: `Removed ${label} "${doc.fileName}" from ${staff?.name ?? "staff"}'s personnel file`,
    });
    return null;
  },
});

// ── Internal (used by the reading action) ─────────────────────────────────────

export const getForReading = internalQuery({
  args: { id: v.id("scan_inbox") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("scan_inbox", args.id);
    if (!row || row.status !== "reading") return null;
    const people = await peopleAt(ctx, row.locationId);
    return {
      storageId: row.storageId, mimeType: row.mimeType, fileName: row.fileName,
      staffNames: people.staff.map((s) => s.name), residentNames: people.residents.map((r) => r.name),
    };
  },
});

export const saveResult = internalMutation({
  args: {
    id: v.id("scan_inbox"),
    result: v.union(v.object({ ok: v.literal(true), raw: v.string() }), v.object({ ok: v.literal(false), error: v.string() })),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("scan_inbox", args.id);
    if (!row || row.status !== "reading") return null;
    if (!args.result.ok) {
      await ctx.db.patch("scan_inbox", row._id, { status: "failed", error: args.result.error.slice(0, 500) });
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(args.result.raw);
    } catch {
      await ctx.db.patch("scan_inbox", row._id, { status: "failed", error: "The reader returned an unreadable answer. Try again." });
      return null;
    }
    const suggestion = normalizeSuggestion(parsed);
    const people = await peopleAt(ctx, row.locationId);
    if (suggestion.target === TRAINING_TARGET) {
      // A sign-in sheet names many staff, so each name is matched on its own
      const src = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).training : undefined;
      const { names, ...found } = normalizeTraining(src);
      await ctx.db.patch("scan_inbox", row._id, {
        status: "ready", error: undefined,
        suggestion: { ...suggestion, personKind: "staff" },
        training: { ...found, attendees: names.map((written) => ({ written, userId: matchPerson(written, people.staff)?._id })) },
      });
      return null;
    }
    if (suggestion.target === VACCINE_TARGET) {
      // A vaccine card can list several doses; each is confirmed before it's saved
      const src = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).vaccines : undefined;
      await ctx.db.patch("scan_inbox", row._id, {
        status: "ready", error: undefined,
        suggestion: { ...suggestion, personKind: "resident" },
        matchedLeadId: matchPerson(suggestion.personName, people.residents)?._id,
        vaccines: normalizeVaccines(src),
      });
      await checkScanAlert(ctx, row._id);
      return null;
    }
    const staffMatch = suggestion.personKind !== "resident" ? matchPerson(suggestion.personName, people.staff) : null;
    const residentMatch = suggestion.personKind !== "staff" ? matchPerson(suggestion.personName, people.residents) : null;
    // When the reader wasn't sure who the paper is about, a name match settles it
    const personKind = suggestion.personKind ?? (staffMatch && !residentMatch ? "staff" : residentMatch && !staffMatch ? "resident" : undefined);
    await ctx.db.patch("scan_inbox", row._id, {
      status: "ready", error: undefined,
      suggestion: { ...suggestion, personKind },
      matchedUserId: personKind === "staff" ? staffMatch?._id : undefined,
      matchedLeadId: personKind === "resident" ? residentMatch?._id : undefined,
    });
    await checkScanAlert(ctx, row._id);
    return null;
  },
});
