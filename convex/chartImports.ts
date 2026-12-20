import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { mutation, query } from "./residentServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { canAccessLocation, getCurrentUser } from "./locationScope";
import { can } from "./permissionGuard";
import { logAction } from "./auditLog";
import { queueCosign } from "./medOversight";
import { checkAllergy } from "./medRules";
import { routeValidator } from "./physicianOrders";
import { needsCosign } from "./medOversightLogic";
import {
  IMPORT_MIME_TYPES, MAX_IMPORT_BYTES, PROFILE_KEYS, STALE_MS, diffProfile, extractionValidator, medEntryProblem, normalizeDirective,
  validateApply, vitalRecordedAt, type ProfileKey,
} from "./chartImportLogic";

async function requireImporter(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
  if (!(await can(ctx, user, "chart_imports", "edit"))) {
    throw new ConvexError({ message: "Your role can't import documents into the chart", code: "FORBIDDEN" });
  }
  const lead = await ctx.db.get(leadId);
  if (!lead) throw new ConvexError({ message: "Resident not found", code: "NOT_FOUND" });
  if (!canAccessLocation(user, lead.locationId)) {
    throw new ConvexError({ message: "Not authorized for this community", code: "FORBIDDEN" });
  }
  return { user, lead };
}

function currentProfile(lead: Doc<"leads">): Partial<Record<ProfileKey, string>> {
  const out: Partial<Record<ProfileKey, string>> = {};
  for (const key of PROFILE_KEYS) {
    const value = lead[key];
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

export const generateUploadUrl = mutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireImporter(ctx, args.leadId);
    return ctx.storage.generateUploadUrl();
  },
});

export const start = mutation({
  args: { leadId: v.id("leads"), storageId: v.id("_storage"), fileName: v.string() },
  handler: async (ctx, args): Promise<Id<"chart_imports">> => {
    const { user, lead } = await requireImporter(ctx, args.leadId);
    const meta = await ctx.db.system.get(args.storageId);
    if (!meta) throw new ConvexError({ message: "Upload not found", code: "NOT_FOUND" });
    const mimeType = meta.contentType ?? "";
    if (!(IMPORT_MIME_TYPES as readonly string[]).includes(mimeType)) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError({ message: "Upload a PDF or a photo (JPG, PNG or WEBP)", code: "BAD_REQUEST" });
    }
    if (meta.size > MAX_IMPORT_BYTES) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError({ message: "File is larger than 5 MB. Split it or scan at a lower resolution.", code: "BAD_REQUEST" });
    }
    const now = new Date().toISOString();
    const id = await ctx.db.insert("chart_imports", {
      leadId: args.leadId, locationId: lead.locationId, storageId: args.storageId,
      fileName: args.fileName.slice(0, 200) || "document", mimeType, status: "reading",
      uploadedBy: user._id, uploadedByName: user.name ?? "Staff", uploadedAt: now, startedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.chartImportsAI.read, { importId: id });
    return id;
  },
});

export const retry = mutation({
  args: { id: v.id("chart_imports") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError({ message: "Import not found", code: "NOT_FOUND" });
    await requireImporter(ctx, row.leadId);
    if (row.status !== "failed" && !(row.status === "reading" && isStale(row))) {
      throw new ConvexError({ message: "This document isn't stuck", code: "BAD_REQUEST" });
    }
    await ctx.db.patch(args.id, { status: "reading", error: undefined, startedAt: new Date().toISOString() });
    await ctx.scheduler.runAfter(0, internal.chartImportsAI.read, { importId: args.id });
  },
});

function isStale(row: Doc<"chart_imports">) {
  return Date.now() - new Date(row.startedAt).getTime() > STALE_MS;
}

export const listForResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || !(await can(ctx, user, "chart_imports", "edit"))) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    const rows = await ctx.db
      .query("chart_imports")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .take(30);
    const current = currentProfile(lead);
    // Active med names let the review flag medications already on the eMAR
    const activeMeds = await ctx.db
      .query("medications")
      .withIndex("by_lead_and_active", (q) => q.eq("leadId", args.leadId).eq("isActive", true))
      .take(200);
    const activeMedNames = activeMeds.map((m) => m.name.toLowerCase().trim());
    const canChartClinical = await can(ctx, user, "chart_imports", "manage");
    const cosignNeeded = needsCosign(user.role);
    return Promise.all(rows.map(async (r) => {
      const stale = r.status === "reading" && isStale(r);
      return {
        _id: r._id,
        fileName: r.fileName,
        mimeType: r.mimeType,
        status: stale ? ("failed" as const) : r.status,
        error: stale ? "Reading took too long" : r.error,
        uploadedByName: r.uploadedByName,
        uploadedAt: r.uploadedAt,
        appliedByName: r.appliedByName,
        appliedAt: r.appliedAt,
        appliedFields: r.appliedFields ?? [],
        chartedMeds: r.chartedMeds ?? 0,
        chartedVitals: r.chartedVitals ?? 0,
        chartedNote: !!r.chartedNoteId,
        activeMedNames,
        canChartClinical,
        needsCosign: cosignNeeded,
        extracted: r.extracted ?? null,
        diff: r.extracted && r.status === "ready" ? diffProfile(current, r.extracted.profile) : [],
        fileUrl: await ctx.storage.getUrl(r.storageId),
      };
    }));
  },
});

/** Writes what staff checked into the chart: profile fields, medications, vitals and a clinical note. */
export const apply = mutation({
  args: {
    id: v.id("chart_imports"),
    values: v.record(v.string(), v.string()),
    meds: v.optional(v.array(v.object({
      name: v.string(), dose: v.string(), route: routeValidator, frequency: v.string(),
      type: v.union(v.literal("scheduled"), v.literal("prn")), timeWindows: v.array(v.string()),
      instructions: v.optional(v.string()), prescriber: v.optional(v.string()),
    }))),
    // Staff confirm a signed physician order is on file before any medication is charted
    signedOrderConfirmed: v.optional(v.boolean()),
    // Rule 2.6: one reason (nurse/admin only) covering every checked medication that matches a resident allergy
    allergyOverrideReason: v.optional(v.string()),
    vitalIndexes: v.optional(v.array(v.number())),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError({ message: "Import not found", code: "NOT_FOUND" });
    const { user, lead } = await requireImporter(ctx, row.leadId);
    if (row.status !== "ready" || !row.extracted) throw new ConvexError({ message: "This document was already handled", code: "CONFLICT" });
    let patch: Partial<Record<ProfileKey, string>>;
    try {
      patch = validateApply(args.values);
    } catch (err) {
      throw new ConvexError({ message: err instanceof Error ? err.message : "Invalid value", code: "BAD_REQUEST" });
    }
    const keys = Object.keys(patch) as ProfileKey[];
    const meds = args.meds ?? [];
    const vitalIdx = [...new Set(args.vitalIndexes ?? [])];
    const note = args.note?.trim().slice(0, 8000) ?? "";
    if (keys.length + meds.length + vitalIdx.length === 0 && !note) {
      throw new ConvexError({ message: "Check at least one item to chart", code: "BAD_REQUEST" });
    }
    const clinical = await can(ctx, user, "chart_imports", "manage");
    if ((meds.length || vitalIdx.length || note) && !clinical) {
      throw new ConvexError({ message: "Only nurses and med techs can chart medications, vitals or notes", code: "FORBIDDEN" });
    }
    if (meds.length && args.signedOrderConfirmed !== true) {
      throw new ConvexError({ message: "Confirm there is a signed physician order before adding medications", code: "BAD_REQUEST" });
    }
    for (const m of meds) {
      const problem = medEntryProblem(m);
      if (problem) throw new ConvexError({ message: problem, code: "BAD_REQUEST" });
    }
    const vitals = vitalIdx.map((i) => {
      const vital = row.extracted?.vitals[i];
      if (!vital) throw new ConvexError({ message: "That vitals reading isn't in this document", code: "BAD_REQUEST" });
      return vital;
    });

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const who = user.name ?? "Staff";
    const label = `${lead.firstName} ${lead.lastName}`;

    if (keys.length) {
      const before = currentProfile(lead);
      const { advanceDirective, ...textFields } = patch;
      const directive = advanceDirective ? normalizeDirective(advanceDirective) : undefined;
      await ctx.db.patch(lead._id, { ...textFields, ...(directive ? { advanceDirective: directive } : {}) });
      await logAction(ctx, {
        action: "chart_import.apply", resourceType: "lead", resourceId: lead._id, resourceLabel: label,
        description: `Charted ${keys.length} field${keys.length === 1 ? "" : "s"} from "${row.fileName}"`,
        before: Object.fromEntries(keys.map((k) => [k, before[k] ?? null])), after: patch, leadId: lead._id,
      });
    }

    // Allergies charted from this same document count too, so re-read the resident after the profile patch
    const allergyLead = meds.length ? (await ctx.db.get(lead._id)) ?? lead : lead;
    for (const m of meds) {
      await checkAllergy(ctx, user, allergyLead, m.name.trim(), args.allergyOverrideReason);
      const fields = {
        name: m.name.trim().slice(0, 200), dose: m.dose.trim().slice(0, 100), route: m.route,
        frequency: m.frequency.trim().slice(0, 200), type: m.type,
        timeWindows: m.type === "scheduled" ? m.timeWindows : [],
        instructions: m.instructions?.trim().slice(0, 1000) || undefined,
        prescriber: m.prescriber?.trim().slice(0, 200) || undefined,
      };
      const medId = await ctx.db.insert("medications", {
        leadId: lead._id, ...fields, startDate: today, isActive: true, sourceImportId: row._id,
      });
      // Non-nurse entries wait on the 72-hour nurse co-sign queue, same as manual entry
      await queueCosign(ctx, user, { _id: medId, leadId: lead._id, name: fields.name, dose: fields.dose }, "added",
        `From "${row.fileName}" (signed order confirmed by ${who}): ${fields.name} ${fields.dose}, ${fields.route}, ${fields.frequency}`);
    }
    if (meds.length) {
      await logAction(ctx, {
        action: "chart_import.medications", resourceType: "lead", resourceId: lead._id, resourceLabel: label,
        description: `Added ${meds.length} medication${meds.length === 1 ? "" : "s"} from "${row.fileName}" after confirming a signed order`,
        after: { medications: meds.map((m) => `${m.name} ${m.dose}`) }, leadId: lead._id,
      });
    }

    for (const vital of vitals) {
      const { date, ...measures } = vital;
      await ctx.db.insert("vitals", {
        leadId: lead._id, recordedAt: vitalRecordedAt(date ?? row.extracted.documentDate, today),
        recordedBy: user._id, recordedByName: who, ...measures,
        notes: `From "${row.fileName}"`.slice(0, 300), sourceImportId: row._id,
      });
    }

    let noteId: Id<"clinical_notes"> | undefined;
    if (note) {
      const day = row.extracted.documentDate ?? today;
      noteId = await ctx.db.insert("clinical_notes", {
        leadId: lead._id, sourceImportId: row._id, sourceFileName: row.fileName,
        aiGeneratedNote: row.extracted.clinicalSummary ?? note, finalNote: note,
        dataRangeStart: day, dataRangeEnd: day,
        includedAssessments: false, includedIncidents: false, includedActivities: false,
        savedBy: user._id, savedAt: now, generatedBy: user._id,
      });
    }
    if (vitals.length || note) {
      await logAction(ctx, {
        action: "chart_import.clinical", resourceType: "lead", resourceId: lead._id, resourceLabel: label,
        description: `Charted ${[vitals.length && `${vitals.length} vitals reading${vitals.length === 1 ? "" : "s"}`, note && "a clinical note"].filter(Boolean).join(" and ")} from "${row.fileName}"`,
        leadId: lead._id,
      });
    }

    await ctx.db.patch(row._id, {
      status: "applied", appliedBy: user._id, appliedByName: who, appliedAt: now, appliedFields: keys,
      chartedMeds: meds.length, chartedVitals: vitals.length, chartedNoteId: noteId,
    });
    return keys.length + meds.length + vitals.length + (note ? 1 : 0);
  },
});

export const dismiss = mutation({
  args: { id: v.id("chart_imports") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError({ message: "Import not found", code: "NOT_FOUND" });
    await requireImporter(ctx, row.leadId);
    if (row.status === "applied") throw new ConvexError({ message: "Already charted", code: "CONFLICT" });
    await ctx.db.patch(row._id, { status: "dismissed" });
  },
});

// ─── Internal (used by the reading action) ────────────────────────────────────

export const getForReading = internalQuery({
  args: { importId: v.id("chart_imports") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.importId);
    if (!row || row.status !== "reading") return null;
    const lead = await ctx.db.get(row.leadId);
    return { storageId: row.storageId, mimeType: row.mimeType, fileName: row.fileName, residentName: lead ? `${lead.firstName} ${lead.lastName}` : "" };
  },
});

export const saveResult = internalMutation({
  args: {
    importId: v.id("chart_imports"),
    result: v.union(v.object({ ok: v.literal(true), extracted: extractionValidator }), v.object({ ok: v.literal(false), error: v.string() })),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.importId);
    if (!row || row.status !== "reading") return;
    if (args.result.ok) await ctx.db.patch(row._id, { status: "ready", extracted: args.result.extracted, error: undefined });
    else await ctx.db.patch(row._id, { status: "failed", error: args.result.error.slice(0, 500) });
  },
});
