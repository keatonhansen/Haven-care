import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import { canFileStaff, canRecordTraining, canUseInbox } from "./scanRoles.ts";
import { can } from "./permissionGuard.ts";
import { TRAINING_TARGET } from "./trainingScanLogic.ts";
import { communityAddress, isEmailAddress, randomToken, safeEqual } from "./scanIntakeLogic.ts";


const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const siteUrl = () => process.env.CONVEX_SITE_URL ?? "";
const webhookUrl = (key: string) => `${siteUrl()}/scan-intake?key=${key}`;

async function getSettings(ctx: QueryCtx | MutationCtx) {
  return await ctx.db.query("scan_intake_settings").first();
}

async function requireSetupUser(ctx: MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Not authenticated");
  if (!(await can(ctx, user, "scan_inbox", "manage"))) return fail("FORBIDDEN", "Only administrators can connect the printer and fax");
  return user;
}

async function mailboxFor(ctx: QueryCtx | MutationCtx, locationId: Id<"locations">) {
  return await ctx.db.query("scan_intake_mailboxes").withIndex("by_location", (q) => q.eq("locationId", locationId)).first();
}

// ── Setup ─────────────────────────────────────────────────────────────────────

/** Connection status, the link to paste into Postmark, and this community's address. */
export const status = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canUseInbox(ctx, user))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    const [settings, mailbox] = await Promise.all([getSettings(ctx), locationId ? mailboxFor(ctx, locationId) : null]);
    const canSetUp = await can(ctx, user, "scan_inbox", "manage");
    const inbound = settings?.inboundAddress ?? null;
    return {
      canSetUp,
      started: !!settings,
      // The webhook key is a password; only admins see it
      webhookUrl: canSetUp && settings ? webhookUrl(settings.webhookKey) : null,
      inboundAddress: inbound,
      address: inbound && mailbox ? communityAddress(inbound, mailbox.token) : null,
      hasMailbox: !!mailbox,
      lastReceivedAt: settings?.lastReceivedAt ?? null,
    };
  },
});

/** Creates the secret webhook link (once) and this community's code. */
export const start = mutation({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await requireSetupUser(ctx);
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return fail("FORBIDDEN", "Pick a community first");
    if (!(await getSettings(ctx))) {
      await ctx.db.insert("scan_intake_settings", { webhookKey: randomToken(40), updatedByName: user.name ?? "Staff" });
    }
    if (!(await mailboxFor(ctx, locationId))) {
      await ctx.db.insert("scan_intake_mailboxes", { locationId, token: randomToken(10).toLowerCase() });
    }
    return null;
  },
});

export const saveInboundAddress = mutation({
  args: { address: v.string() },
  handler: async (ctx, args) => {
    const user = await requireSetupUser(ctx);
    const address = args.address.trim().toLowerCase();
    if (!isEmailAddress(address)) return fail("BAD_REQUEST", "Paste the inbound address from Postmark, like abc123@inbound.postmarkapp.com");
    const settings = await getSettings(ctx);
    if (!settings) return fail("BAD_REQUEST", "Start the setup first");
    await ctx.db.patch("scan_intake_settings", settings._id, { inboundAddress: address, updatedByName: user.name ?? "Staff" });
    await logAction(ctx, { action: "scan_intake.address", resourceType: "settings", description: `Set the printer and fax inbound address to ${address}` });
    return null;
  },
});

/** Makes a new webhook link. The old one stops working, so Postmark must get the new one. */
export const resetWebhookKey = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireSetupUser(ctx);
    const settings = await getSettings(ctx);
    if (!settings) return fail("BAD_REQUEST", "Start the setup first");
    await ctx.db.patch("scan_intake_settings", settings._id, { webhookKey: randomToken(40), updatedByName: user.name ?? "Staff" });
    await logAction(ctx, { action: "scan_intake.reset_key", resourceType: "settings", description: "Made a new printer and fax webhook link" });
    return null;
  },
});

/** Gives a community a new address, for when the old one is getting junk mail. */
export const resetMailbox = mutation({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await requireSetupUser(ctx);
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return fail("FORBIDDEN", "Pick a community first");
    const mailbox = await mailboxFor(ctx, locationId);
    const token = randomToken(10).toLowerCase();
    if (mailbox) await ctx.db.patch("scan_intake_mailboxes", mailbox._id, { token });
    else await ctx.db.insert("scan_intake_mailboxes", { locationId, token });
    return null;
  },
});

// ── Records ───────────────────────────────────────────────────────────────────

/** Every scan and fax received at a community, newest first, with where each one went. */
export const records = query({
  args: {
    locationId: v.optional(v.id("locations")),
    source: v.optional(v.union(v.literal("app"), v.literal("scan"), v.literal("fax"))),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const empty = { page: [], isDone: true, continueCursor: "" };
    const user = await getCurrentUser(ctx);
    if (!user || !(await canUseInbox(ctx, user))) return empty;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return empty;
    const staffFiling = await canFileStaff(ctx, user);
    const training = await canRecordTraining(ctx, user);
    const source = args.source;
    const base = ctx.db.query("scan_inbox")
      .withIndex("by_location_and_uploaded_at", (q) => q.eq("locationId", locationId))
      .order("desc");
    // Older in-app uploads have no source saved, so "app" also matches unset
    const filtered = !source ? base
      : source === "app" ? base.filter((q) => q.or(q.eq(q.field("source"), "app"), q.eq(q.field("source"), undefined)))
      : base.filter((q) => q.eq(q.field("source"), source));
    const result = await filtered.paginate(args.paginationOpts);
    return {
      ...result,
      page: await Promise.all(result.page.map(async (r: Doc<"scan_inbox">) => {
        // Staff paperwork is listed but not opened by roles that can't see personnel files
        const hidden = r.filedUserId ? !staffFiling : r.suggestion?.personKind === "staff" && !(staffFiling || (r.suggestion.target === TRAINING_TARGET && training));
        return {
          _id: r._id,
          fileName: r.fileName,
          source: r.source ?? "app",
          sender: r.sender ?? r.uploadedByName,
          subject: r.subject ?? null,
          receivedAt: r.uploadedAt,
          status: r.status,
          documentKind: hidden ? null : r.suggestion?.documentKind ?? null,
          filedTarget: r.filedTarget ?? null,
          filedPersonName: hidden ? null : r.filedPersonName ?? null,
          filedByName: r.filedByName ?? null,
          filedLeadId: r.filedLeadId ?? null,
          restricted: hidden,
          fileUrl: hidden ? null : await ctx.storage.getUrl(r.storageId),
        };
      })),
    };
  },
});

/** Recent emails that brought nothing usable (no attachment, unreadable fax), so nothing goes missing quietly. */
export const problems = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canUseInbox(ctx, user))) return [];
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    const recent = await ctx.db.query("scan_intake_messages")
      .withIndex("by_location_and_received_at", (q) => q.eq("locationId", locationId))
      .order("desc")
      .take(30);
    return recent.filter((m) => m.problem).slice(0, 10).map((m) => ({
      _id: m._id, sender: m.sender, subject: m.subject, receivedAt: m.receivedAt, problem: m.problem ?? "",
    }));
  },
});

// ── Receiving (called by the webhook in http.ts) ──────────────────────────────

/** Checks the webhook key, finds the community and spots repeat deliveries before any file is stored. */
export const checkDelivery = internalQuery({
  args: { key: v.string(), mailboxHash: v.string(), messageId: v.string() },
  handler: async (ctx, args): Promise<{ ok: false } | { ok: true; duplicate: boolean; locationId: Id<"locations"> | null }> => {
    const settings = await getSettings(ctx);
    if (!settings || !safeEqual(args.key, settings.webhookKey)) return { ok: false };
    const duplicate = !!args.messageId && !!(await ctx.db.query("scan_intake_messages")
      .withIndex("by_message_id", (q) => q.eq("messageId", args.messageId)).first());
    const mailbox = args.mailboxHash
      ? await ctx.db.query("scan_intake_mailboxes").withIndex("by_token", (q) => q.eq("token", args.mailboxHash)).first()
      : null;
    return { ok: true, duplicate, locationId: mailbox?.locationId ?? null };
  },
});

const receivedFile = v.object({
  storageId: v.id("_storage"),
  fileName: v.string(),
  mimeType: v.string(),
  problem: v.optional(v.string()),
});

export const receive = internalMutation({
  args: {
    messageId: v.string(),
    locationId: v.union(v.id("locations"), v.null()),
    source: v.union(v.literal("scan"), v.literal("fax")),
    sender: v.string(),
    subject: v.string(),
    files: v.array(receivedFile),
    problem: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<number> => {
    const now = new Date().toISOString();
    const discard = async () => {
      for (const f of args.files) await ctx.storage.delete(f.storageId);
    };
    // Postmark retries until it hears back, so the same email can arrive twice
    if (args.messageId && (await ctx.db.query("scan_intake_messages").withIndex("by_message_id", (q) => q.eq("messageId", args.messageId)).first())) {
      await discard();
      return 0;
    }
    const settings = await getSettings(ctx);
    if (settings) await ctx.db.patch("scan_intake_settings", settings._id, { lastReceivedAt: now });

    const problem = !args.locationId
      ? "Sent to an address without a community code"
      : args.files.length === 0 ? args.problem ?? "No document was attached" : undefined;
    await ctx.db.insert("scan_intake_messages", {
      messageId: args.messageId, locationId: args.locationId ?? undefined, sender: args.sender, subject: args.subject,
      receivedAt: now, documentCount: args.locationId ? args.files.length : 0, problem,
    });
    if (!args.locationId) {
      await discard();
      return 0;
    }
    const sender = args.sender || (args.source === "fax" ? "Fax" : "Printer");
    for (const f of args.files) {
      const id = await ctx.db.insert("scan_inbox", {
        locationId: args.locationId, storageId: f.storageId, fileName: f.fileName, mimeType: f.mimeType,
        status: f.problem ? "failed" : "reading", error: f.problem,
        uploadedByName: args.source === "fax" ? "Fax" : "Printer scan", uploadedAt: now, startedAt: now,
        source: args.source, sender, subject: args.subject || undefined,
      });
      if (!f.problem) await ctx.scheduler.runAfter(0, internal.scanInboxAI.read, { id });
    }
    return args.files.length;
  },
});
