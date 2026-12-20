import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { computeCertStatus } from "./staffCompliance.ts";
import { DOCUMENT_TYPES, isRequiredFor } from "./documentTypes.ts";
import { INBOX_ROLES, STAFF_FILE_ROLES, canFileStaff, canUseInbox } from "./scanRoles.ts";
import { targetByKey, type FilingTarget } from "./scanInboxLogic.ts";
import { alertText, missingReason, pickAwaited, type OnFile } from "./scanAlertsLogic.ts";
import { normalizeDate } from "./chartImportLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const MAX_LIST = 100;
const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

// ── Shared helpers (used when a scan is read, filed or removed) ──────────────

/** What is on file today in the spot this target would fill. */
async function onFileFor(ctx: QueryCtx, target: FilingTarget, userId?: Id<"users">, lead?: Doc<"leads">): Promise<OnFile | null> {
  if (target.kind === "cert" && userId) {
    if (target.type === "other") return null; // "Other" holds many unrelated certificates
    const cert = await ctx.db.query("staff_certifications")
      .withIndex("by_user_and_type", (q) => q.eq("userId", userId).eq("type", target.type)).first();
    // A card with a copy but no expiration (e.g. a background check) counts as current
    const status = !cert ? null : cert.storageId && !cert.expiryDate ? "current" : computeCertStatus(cert.expiryDate);
    return { kind: "cert", status };
  }
  if (target.kind === "staff_file" && userId) {
    if (target.type === "other_personnel") return null;
    const docs = await ctx.db.query("staff_documents").withIndex("by_user", (q) => q.eq("userId", userId)).take(100);
    return { kind: "staff_file", count: docs.filter((d) => d.kind === target.type).length };
  }
  if (target.kind === "resident_doc" && lead) {
    const type = DOCUMENT_TYPES.find((d) => d.key === target.type);
    if (!type) return null;
    const doc = await ctx.db.query("documents")
      .withIndex("by_lead_and_type", (q) => q.eq("leadId", lead._id).eq("docType", target.type)).unique();
    return { kind: "resident_doc", required: isRequiredFor(type, lead.careLevel), status: doc?.status ?? null, hasFile: !!doc?.storageId };
  }
  return null;
}

async function waitingFor(ctx: QueryCtx, personKind: "staff" | "resident", personId: Id<"users"> | Id<"leads">) {
  return personKind === "staff"
    ? ctx.db.query("awaited_documents").withIndex("by_user_and_status", (q) => q.eq("userId", personId as Id<"users">).eq("status", "waiting")).take(50)
    : ctx.db.query("awaited_documents").withIndex("by_lead_and_status", (q) => q.eq("leadId", personId as Id<"leads">).eq("status", "waiting")).take(50);
}

/** Staff at the community who handle this kind of paperwork, plus whoever asked for it. */
async function recipientsFor(ctx: MutationCtx, locationId: Id<"locations">, personKind: "staff" | "resident", requester?: Id<"users">) {
  const roles = personKind === "staff" ? STAFF_FILE_ROLES : INBOX_ROLES;
  const fits = (u: Doc<"users"> | null): u is Doc<"users"> => !!u && u.isActive !== false && !!u.role && roles.has(u.role);
  const users = (await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(1000)).filter(fits);
  if (requester && !users.some((u) => u._id === requester)) {
    const u = await ctx.db.get("users", requester);
    if (fits(u)) users.push(u);
  }
  // Respect each person's "Incomplete documents" alert setting
  const prefs = await Promise.all(users.map((u) =>
    ctx.db.query("notification_preferences").withIndex("by_user", (q) => q.eq("userId", u._id)).unique()));
  return users.filter((_, i) => prefs[i]?.documentAlerts !== false);
}

async function notify(
  ctx: MutationCtx,
  a: { locationId: Id<"locations">; personKind: "staff" | "resident"; requester?: Id<"users">; leadId?: Id<"leads">; title: string; body: string },
) {
  const people = await recipientsFor(ctx, a.locationId, a.personKind, a.requester);
  for (const u of people) {
    await ctx.db.insert("notifications", { userId: u._id, type: "scan_arrived", title: a.title, body: a.body, leadId: a.leadId });
  }
  const emails = people.map((u) => u.email).filter((e): e is string => !!e);
  if (emails.length === 0) return;
  const sender = await ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "sender_email")).unique();
  if (!sender?.value) return;
  await ctx.scheduler.runAfter(0, internal.email.sendScanAlert, { to: emails, senderEmail: sender.value, title: a.title, body: a.body });
}

/**
 * Called once a scan has been read. Raises an alert when it matches a document
 * someone is waiting for, or fills a gap on the person's record.
 */
export async function checkScanAlert(ctx: MutationCtx, scanId: Id<"scan_inbox">) {
  const row = await ctx.db.get("scan_inbox", scanId);
  if (!row || row.status !== "ready") return;
  const already = await ctx.db.query("scan_alerts").withIndex("by_scan", (q) => q.eq("scanId", scanId)).first();
  if (already) return;
  const personKind = row.suggestion?.personKind;
  const personId = personKind === "staff" ? row.matchedUserId : personKind === "resident" ? row.matchedLeadId : undefined;
  if (!personKind || !personId) return;

  const lead = personKind === "resident" ? await ctx.db.get("leads", personId as Id<"leads">) : null;
  const staff = personKind === "staff" ? await ctx.db.get("users", personId as Id<"users">) : null;
  const personName = lead ? residentName(lead) : staff?.name ?? "";
  if (!personName) return;
  const now = new Date().toISOString();
  const source = row.source ?? "app";

  const awaited = pickAwaited(await waitingFor(ctx, personKind, personId), row.suggestion?.target);
  if (awaited) {
    await ctx.db.patch("awaited_documents", awaited._id, { status: "arrived", scanId, arrivedAt: now });
    await ctx.db.insert("scan_alerts", {
      locationId: row.locationId, scanId, kind: "awaited", awaitedId: awaited._id, personKind, personName,
      label: awaited.label, detail: awaited.fromWhom ? `From ${awaited.fromWhom}` : undefined, status: "open", createdAt: now,
    });
    const text = alertText({ kind: "awaited", label: awaited.label, personName, fromWhom: awaited.fromWhom, source });
    await notify(ctx, { locationId: row.locationId, personKind, requester: awaited.requestedBy, leadId: lead?._id, ...text });
    return;
  }

  const target = targetByKey(row.suggestion?.target);
  if (!target || target.person !== personKind) return;
  const onFile = await onFileFor(ctx, target, staff?._id, lead ?? undefined);
  const reason = onFile && missingReason(onFile);
  if (!reason) return;
  await ctx.db.insert("scan_alerts", {
    locationId: row.locationId, scanId, kind: "missing", personKind, personName, label: target.label, detail: reason, status: "open", createdAt: now,
  });
  const text = alertText({ kind: "missing", label: target.label, personName, detail: reason, source });
  await notify(ctx, { locationId: row.locationId, personKind, leadId: lead?._id, ...text });
}

async function closeAlertsFor(ctx: MutationCtx, scanId: Id<"scan_inbox">) {
  const alerts = await ctx.db.query("scan_alerts").withIndex("by_scan", (q) => q.eq("scanId", scanId)).take(20);
  for (const a of alerts) if (a.status === "open") await ctx.db.patch("scan_alerts", a._id, { status: "closed" });
  return alerts;
}

/** After filing: the awaited document for that person and type is now received. */
export async function markAwaitedFiled(
  ctx: MutationCtx, scanId: Id<"scan_inbox">, target: string, filed: { userId?: Id<"users">; leadId?: Id<"leads"> },
) {
  const alerts = await closeAlertsFor(ctx, scanId);
  const now = new Date().toISOString();
  const personId = filed.userId ?? filed.leadId;
  // A scan that was linked to an awaited document but filed elsewhere puts it back to waiting
  for (const a of alerts) {
    if (!a.awaitedId) continue;
    const doc = await ctx.db.get("awaited_documents", a.awaitedId);
    if (!doc || doc.status !== "arrived" || doc.scanId !== scanId) continue;
    const same = doc.target === target && (doc.userId ?? doc.leadId) === personId;
    await ctx.db.patch("awaited_documents", doc._id, same
      ? { status: "received", closedAt: now }
      : { status: "waiting", scanId: undefined, arrivedAt: undefined });
  }
  if (!personId) return;
  const kind = filed.userId ? "staff" : "resident";
  const open = await waitingFor(ctx, kind, personId);
  for (const doc of open.filter((d) => d.target === target)) {
    await ctx.db.patch("awaited_documents", doc._id, { status: "received", scanId, closedAt: now });
  }
}

/** After a scan is removed without filing: anything it was matched to goes back to waiting. */
export async function releaseAwaited(ctx: MutationCtx, scanId: Id<"scan_inbox">) {
  const alerts = await closeAlertsFor(ctx, scanId);
  for (const a of alerts) {
    if (!a.awaitedId) continue;
    const doc = await ctx.db.get("awaited_documents", a.awaitedId);
    if (doc?.status === "arrived" && doc.scanId === scanId) {
      await ctx.db.patch("awaited_documents", doc._id, { status: "waiting", scanId: undefined, arrivedAt: undefined });
    }
  }
}

// ── Access ────────────────────────────────────────────────────────────────────

async function inboxUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  return user && (await canUseInbox(ctx, user)) ? user : null;
}

async function requireInboxUser(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Not authenticated");
  if (!(await canUseInbox(ctx, user))) return fail("FORBIDDEN", "Your role can't use the scan inbox");
  return user;
}

async function requireAt(ctx: MutationCtx, user: Doc<"users">, locationId: Id<"locations">) {
  const id = await resolveLocation(ctx, user, locationId);
  if (!id) return fail("FORBIDDEN", "Not authorized for this community");
  return id;
}

// ── Alerts ────────────────────────────────────────────────────────────────────

/** Open arrival alerts at a community, for the Scan Inbox banner and the dashboard. */
export const listOpen = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await inboxUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const staffOk = await canFileStaff(ctx, user);
    const alerts = await ctx.db.query("scan_alerts")
      .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "open")).order("desc").take(50);
    return alerts
      .filter((a) => staffOk || a.personKind === "resident")
      .map((a) => ({
        _id: a._id, scanId: a.scanId, kind: a.kind, personKind: a.personKind, personName: a.personName,
        label: a.label, detail: a.detail ?? null, createdAt: a.createdAt,
      }));
  },
});

export const dismissAlert = mutation({
  args: { id: v.id("scan_alerts") },
  handler: async (ctx, args) => {
    const user = await requireInboxUser(ctx);
    const alert = await ctx.db.get("scan_alerts", args.id);
    if (!alert) return null;
    await requireAt(ctx, user, alert.locationId);
    if (alert.personKind === "staff" && !(await canFileStaff(ctx, user))) return fail("FORBIDDEN", "Only administrators, nursing and scheduling handle staff paperwork");
    await ctx.db.patch("scan_alerts", alert._id, { status: "closed" });
    return null;
  },
});

// ── Waiting to receive ────────────────────────────────────────────────────────

export const listAwaited = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await inboxUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const staffOk = await canFileStaff(ctx, user);
    const byStatus = (status: "waiting" | "arrived") => ctx.db.query("awaited_documents")
      .withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", status)).take(MAX_LIST);
    const [arrived, waiting] = await Promise.all([byStatus("arrived"), byStatus("waiting")]);
    return [...arrived, ...waiting]
      .filter((d) => staffOk || d.personKind === "resident")
      .map((d) => ({
        _id: d._id, personKind: d.personKind, personName: d.personName, target: d.target, label: d.label,
        fromWhom: d.fromWhom ?? null, dueDate: d.dueDate ?? null, notes: d.notes ?? null, status: d.status,
        requestedByName: d.requestedByName, requestedAt: d.requestedAt, arrivedAt: d.arrivedAt ?? null,
      }));
  },
});

export const addAwaited = mutation({
  args: {
    locationId: v.id("locations"),
    personKind: v.union(v.literal("staff"), v.literal("resident")),
    userId: v.optional(v.id("users")),
    leadId: v.optional(v.id("leads")),
    target: v.string(),
    fromWhom: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireInboxUser(ctx);
    const locationId = await requireAt(ctx, user, args.locationId);
    const target = targetByKey(args.target);
    if (!target || target.person !== args.personKind || target.kind === "training") return fail("BAD_REQUEST", "Pick what document you're waiting for");
    const dueDate = args.dueDate?.trim() || undefined;
    if (dueDate && normalizeDate(dueDate) !== dueDate) return fail("BAD_REQUEST", "The expected date isn't a real date");

    let person: { userId?: Id<"users">; leadId?: Id<"leads">; personName: string };
    if (args.personKind === "staff") {
      if (!(await canFileStaff(ctx, user))) return fail("FORBIDDEN", "Only administrators, nursing and scheduling handle staff paperwork");
      if (!args.userId) return fail("BAD_REQUEST", "Pick the staff member");
      const staff = await ctx.db.get("users", args.userId);
      if (!staff || staff.locationId !== locationId) return fail("BAD_REQUEST", "That staff member isn't at this community");
      person = { userId: staff._id, personName: staff.name ?? "Staff" };
    } else {
      if (!args.leadId) return fail("BAD_REQUEST", "Pick the resident");
      const lead = await ctx.db.get("leads", args.leadId);
      if (!lead || lead.locationId !== locationId) return fail("BAD_REQUEST", "That resident isn't at this community");
      person = { leadId: lead._id, personName: residentName(lead) };
    }
    const personId = person.userId ?? person.leadId!;
    const dupe = (await waitingFor(ctx, args.personKind, personId)).find((d) => d.target === target.key);
    if (dupe) return fail("CONFLICT", `Already waiting for ${target.label.toLowerCase()} for ${person.personName}`);

    const id = await ctx.db.insert("awaited_documents", {
      locationId, personKind: args.personKind, ...person, target: target.key, label: target.label,
      fromWhom: args.fromWhom?.trim().slice(0, 120) || undefined, dueDate, notes: args.notes?.trim().slice(0, 500) || undefined,
      status: "waiting", requestedBy: user._id, requestedByName: user.name ?? "Staff", requestedAt: new Date().toISOString(),
    });
    await logAction(ctx, {
      action: "awaited_document.add", resourceType: args.personKind === "staff" ? "user" : "document", resourceId: personId,
      resourceLabel: `${person.personName} · ${target.label}`, description: `Marked ${target.label} for ${person.personName} as waiting to receive`,
      leadId: person.leadId,
    });
    return id;
  },
});

export const cancelAwaited = mutation({
  args: { id: v.id("awaited_documents") },
  handler: async (ctx, args) => {
    const user = await requireInboxUser(ctx);
    const doc = await ctx.db.get("awaited_documents", args.id);
    if (!doc) return null;
    await requireAt(ctx, user, doc.locationId);
    if (doc.personKind === "staff" && !(await canFileStaff(ctx, user))) return fail("FORBIDDEN", "Only administrators, nursing and scheduling handle staff paperwork");
    await ctx.db.patch("awaited_documents", doc._id, { status: "cancelled", closedAt: new Date().toISOString() });
    if (doc.scanId) {
      const alerts = await ctx.db.query("scan_alerts").withIndex("by_scan", (q) => q.eq("scanId", doc.scanId!)).take(20);
      for (const a of alerts) if (a.awaitedId === doc._id && a.status === "open") await ctx.db.patch("scan_alerts", a._id, { status: "closed" });
    }
    return null;
  },
});
