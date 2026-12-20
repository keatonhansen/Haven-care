import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { logAction } from "./auditLog.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier),
    )
    .unique();
}

const statusValidator = v.union(
  v.literal("not_started"),
  v.literal("sent"),
  v.literal("signed"),
  v.literal("received"),
  v.literal("na"),
);

// Payment doc types that trigger accountant notifications
const PAYMENT_DOC_TYPES = new Set([
  "initial_payment",
  "one_time_payment",
  "recurring_payment",
]);

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    return ctx.db
      .query("documents")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
  },
});

export const upsert = mutation({
  args: {
    leadId: v.id("leads"),
    docType: v.string(),
    status: statusValidator,
    notes: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const existing = await ctx.db
      .query("documents")
      .withIndex("by_lead_and_type", (q) =>
        q.eq("leadId", args.leadId).eq("docType", args.docType),
      )
      .unique();

    const now = new Date().toISOString();
    const sentAt =
      args.status === "sent" && (!existing || existing.status !== "sent")
        ? now
        : existing?.sentAt;
    const signedAt =
      args.status === "signed" && (!existing || existing.status !== "signed")
        ? now
        : existing?.signedAt;

    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        notes: args.notes ?? existing.notes,
        storageId: args.storageId ?? existing.storageId,
        fileName: args.fileName ?? existing.fileName,
        sentAt,
        signedAt,
        updatedBy: user._id,
      });
    } else {
      await ctx.db.insert("documents", {
        leadId: args.leadId,
        docType: args.docType,
        status: args.status,
        notes: args.notes,
        storageId: args.storageId,
        fileName: args.fileName,
        sentAt,
        signedAt,
        updatedBy: user._id,
      });
    }

    // Auto-notify accountant when a payment doc is signed or received
    const prevStatus = existing?.status;
    const isNewlyComplete =
      (args.status === "signed" || args.status === "received") &&
      prevStatus !== "signed" && prevStatus !== "received";

    if (PAYMENT_DOC_TYPES.has(args.docType) && isNewlyComplete) {
      // Fetch lead, accountant email, and sender email to schedule notification
      const [lead, accountantEmail, senderEmail] = await Promise.all([
        ctx.db.get(args.leadId),
        ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "accountant_email")).unique(),
        ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "sender_email")).unique(),
      ]);

      if (lead && accountantEmail?.value && senderEmail?.value) {
        // Import doc label from a small lookup
        const DOC_LABELS: Record<string, string> = {
          initial_payment: "Initial Payment",
          one_time_payment: "One Time Payment",
          recurring_payment: "Recurring Payment Authorization",
        };

        await ctx.scheduler.runAfter(0, internal.email.sendPaymentNotification, {
          accountantEmail: accountantEmail.value,
          senderEmail: senderEmail.value,
          residentName: `${lead.firstName} ${lead.lastName}`,
          residentUnit: lead.unitNumber,
          docLabel: DOC_LABELS[args.docType] ?? args.docType,
          docStatus: args.status,
          updatedAt: new Date(now).toLocaleString("en-US", {
            month: "long", day: "numeric", year: "numeric",
            hour: "numeric", minute: "2-digit", timeZoneName: "short",
          }),
        });
      }
    }

    // Audit log the document status change
    const lead = await ctx.db.get(args.leadId);
    const oldStatus = existing?.status ?? "not_started";
    if (oldStatus !== args.status) {
      await logAction(ctx, {
        action: "document.status_changed",
        resourceType: "document",
        resourceId: existing?._id ?? args.docType,
        resourceLabel: args.docType.replace(/_/g, " "),
        description: `Document "${args.docType.replace(/_/g, " ")}" status changed from "${oldStatus}" to "${args.status}"${lead ? ` for ${lead.firstName} ${lead.lastName}` : ""}`,
        before: { status: oldStatus },
        after: { status: args.status },
        leadId: args.leadId,
      });
    }

    return existing?._id ?? args.leadId;
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.storage.generateUploadUrl();
  },
});

export const getFileUrl = query({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    return ctx.storage.getUrl(args.storageId);
  },
});

// Returns document completion summary for all leads (for bulk overview page)
export const overviewAllLeads = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];

    const leads = await ctx.db.query("leads").collect();
    const results = await Promise.all(
      leads.map(async (lead) => {
        const docs = await ctx.db
          .query("documents")
          .withIndex("by_lead", (q) => q.eq("leadId", lead._id))
          .collect();
        return { lead, docs };
      }),
    );
    return results;
  },
});
