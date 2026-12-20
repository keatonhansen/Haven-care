import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { fail, isDay, latestLoggableDay } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import {
  KITCHEN_TYPES, RESULT_LABELS, checkInspection, dueState, kitchenTypeValidator, nextDueFor, resultValidator, typeDef,
} from "./kitchenInspectionLogic.ts";

const HISTORY = 40;
const EDIT_MESSAGE = "Only dining, maintenance and administrators can record kitchen inspections";
const clip = (s: string | undefined, max = 1000) => (s?.trim() ? s.trim().slice(0, max) : undefined);

async function scope(ctx: QueryCtx | MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  return { user, locationId: await resolveLocation(ctx, user, requested) };
}

async function editable(ctx: MutationCtx, user: Doc<"users"> | null) {
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  if (!(await can(ctx, user, "kitchen_inspections", "edit"))) return fail("FORBIDDEN", EDIT_MESSAGE);
  return user;
}

/** Each inspection type with its latest record and when the next one is due, plus recent history. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")), today: v.string() },
  handler: async (ctx, args) => {
    const s = await scope(ctx, args.locationId);
    if (!s) return null;
    const [canView, canEdit] = await Promise.all([
      can(ctx, s.user, "kitchen_inspections", "view"), can(ctx, s.user, "kitchen_inspections", "edit"),
    ]);
    if (!canView || !s.locationId) return { locationId: s.locationId, canView, canEdit, types: [], history: [], openFindings: [] };
    const locationId = s.locationId;
    const latest = await Promise.all(KITCHEN_TYPES.map((t) => ctx.db
      .query("kitchen_inspections")
      .withIndex("by_location_and_type_and_date", (q) => q.eq("locationId", locationId).eq("type", t.key))
      .order("desc")
      .first()));
    const [history, withOpen] = await Promise.all([
      ctx.db.query("kitchen_inspections").withIndex("by_location_and_date", (q) => q.eq("locationId", locationId)).order("desc").take(HISTORY),
      ctx.db.query("kitchen_inspections").withIndex("by_location_and_open", (q) => q.eq("locationId", locationId).gt("openFindings", 0)).take(50),
    ]);
    const certUrls = await Promise.all(history.map((h) => (h.certificateStorageId ? ctx.storage.getUrl(h.certificateStorageId) : null)));
    return {
      locationId, canView, canEdit,
      types: KITCHEN_TYPES.map((t, i) => {
        const last = latest[i];
        return {
          key: t.key, label: t.label, hint: t.hint, days: t.days,
          lastDate: last?.date ?? null, lastResult: last?.result ?? null, nextDue: last?.nextDue ?? null,
          state: dueState(last?.nextDue ?? null, args.today),
        };
      }),
      history: history.map((h, i) => ({
        _id: h._id, type: h.type, label: typeDef(h.type).label, date: h.date, result: h.result, inspector: h.inspector ?? null,
        score: h.score ?? null, notes: h.notes ?? null, recordedByName: h.recordedByName, openFindings: h.openFindings,
        findingCount: h.findings.length, certificateUrl: certUrls[i], certificateName: h.certificateName ?? null,
      })),
      openFindings: withOpen.flatMap((h) => h.findings
        .map((f, index) => ({ ...f, index }))
        .filter((f) => !f.correctedOn)
        .map((f) => ({ inspectionId: h._id, index: f.index, text: f.text, critical: f.critical, date: h.date, label: typeDef(h.type).label })))
        .sort((a, b) => Number(b.critical) - Number(a.critical) || a.date.localeCompare(b.date)),
    };
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await editable(ctx, await getCurrentUser(ctx));
    return await ctx.storage.generateUploadUrl();
  },
});

export const record = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    type: kitchenTypeValidator,
    date: v.string(),
    result: resultValidator,
    inspector: v.optional(v.string()),
    score: v.optional(v.number()),
    notes: v.optional(v.string()),
    nextDue: v.optional(v.string()),
    findings: v.array(v.object({ text: v.string(), critical: v.boolean() })),
    certificateStorageId: v.optional(v.id("_storage")),
    certificateName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const s = await scope(ctx, args.locationId);
    const user = await editable(ctx, s?.user ?? null);
    if (!s?.locationId) return fail("FORBIDDEN", "Pick a community you have access to");
    if (!isDay(args.date) || args.date > latestLoggableDay()) fail("BAD_REQUEST", "Enter the inspection date (not in the future)");
    if (args.nextDue && !isDay(args.nextDue)) fail("BAD_REQUEST", "Invalid next due date");
    const problem = checkInspection(args);
    if (problem) fail("BAD_REQUEST", problem);
    const findings = args.findings.map((f) => ({ text: f.text.trim().slice(0, 500), critical: f.critical }));
    const id = await ctx.db.insert("kitchen_inspections", {
      locationId: s.locationId, type: args.type, date: args.date, result: args.result,
      nextDue: nextDueFor(args.type, args.date, args.nextDue),
      inspector: clip(args.inspector, 120), score: args.score, notes: clip(args.notes),
      certificateStorageId: args.certificateStorageId, certificateName: clip(args.certificateName, 200),
      findings, openFindings: findings.length,
      recordedById: user._id, recordedByName: user.name ?? "Staff", recordedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "create", resourceType: "kitchen_inspection", resourceId: id, resourceLabel: `${typeDef(args.type).label} ${args.date}`,
      description: `Recorded ${typeDef(args.type).label.toLowerCase()}: ${RESULT_LABELS[args.result]}${findings.length ? `, ${findings.length} finding${findings.length === 1 ? "" : "s"}` : ""}`,
    });
    return id;
  },
});

/** Marks one finding corrected, with what was done. */
export const correctFinding = mutation({
  args: { id: v.id("kitchen_inspections"), index: v.number(), note: v.string(), date: v.string() },
  handler: async (ctx, args) => {
    const user = await editable(ctx, await getCurrentUser(ctx));
    const row = await ctx.db.get("kitchen_inspections", args.id);
    if (!row || !(await resolveLocation(ctx, user, row.locationId))) return fail("NOT_FOUND", "Inspection not found");
    const finding = row.findings[args.index];
    if (!finding) return fail("NOT_FOUND", "Finding not found");
    if (finding.correctedOn) return null;
    const note = clip(args.note, 500);
    if (!note) fail("BAD_REQUEST", "Say how it was corrected");
    if (!isDay(args.date) || args.date > latestLoggableDay() || args.date < row.date) fail("BAD_REQUEST", "Enter when it was corrected");
    const findings = row.findings.map((f, i) => (i === args.index ? { ...f, correctedOn: args.date, correctedNote: note, correctedByName: user.name ?? "Staff" } : f));
    await ctx.db.patch("kitchen_inspections", row._id, { findings, openFindings: findings.filter((f) => !f.correctedOn).length });
    return null;
  },
});
