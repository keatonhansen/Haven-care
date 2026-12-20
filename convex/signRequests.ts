import { stableToken } from "./authIdentity";
import { internalMutation } from "./_generated/server";
import { mutation, query, publicMutation, publicQuery } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", stableToken(identity)),
    )
    .unique();
}

// Generate a UUID-like token without crypto module
function generateToken(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let token = "";
  for (let i = 0; i < 32; i++) {
    token += chars[Math.floor(Math.random() * chars.length)];
    if (i === 7 || i === 11 || i === 15 || i === 19) token += "-";
  }
  return token;
}

export const create = mutation({
  args: {
    leadId: v.id("leads"),
    docType: v.string(),
    docLabel: v.string(),
    recipientName: v.string(),
    recipientEmail: v.string(),
    residentName: v.string(),
    senderEmail: v.string(),
  },
  handler: async (ctx, args): Promise<string> => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const token = generateToken();

    const requestId = await ctx.db.insert("sign_requests", {
      leadId: args.leadId,
      docType: args.docType,
      docLabel: args.docLabel,
      token,
      recipientName: args.recipientName,
      recipientEmail: args.recipientEmail,
      residentName: args.residentName,
      senderEmail: args.senderEmail,
      status: "pending",
      createdBy: user._id,
    });

    // Update document status to "sent"
    const existingDoc = await ctx.db
      .query("documents")
      .withIndex("by_lead_and_type", (q) =>
        q.eq("leadId", args.leadId).eq("docType", args.docType),
      )
      .unique();

    const now = new Date().toISOString();
    if (existingDoc) {
      await ctx.db.patch(existingDoc._id, {
        status: "sent",
        sentAt: now,
        updatedBy: user._id,
      });
    } else {
      await ctx.db.insert("documents", {
        leadId: args.leadId,
        docType: args.docType,
        status: "sent",
        sentAt: now,
        updatedBy: user._id,
      });
    }

    // Schedule the email
    await ctx.scheduler.runAfter(0, internal.email.sendSignatureRequest, {
      requestId,
      token,
      recipientName: args.recipientName,
      recipientEmail: args.recipientEmail,
      residentName: args.residentName,
      docLabel: args.docLabel,
      senderEmail: args.senderEmail,
    });

    return token;
  },
});

// Public query — no auth required (for the signing page)
export const getByToken = publicQuery({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    return ctx.db
      .query("sign_requests")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
  },
});

export const listForLead = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    return ctx.db
      .query("sign_requests")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();
  },
});

// Called from the public signing page (no auth)
export const submitSignature = publicMutation({
  args: {
    token: v.string(),
    signatureStorageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const request = await ctx.db
      .query("sign_requests")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();

    if (!request) throw new ConvexError({ message: "Request not found", code: "NOT_FOUND" });
    if (request.status === "signed")
      throw new ConvexError({ message: "Already signed", code: "CONFLICT" });

    const now = new Date().toISOString();
    await ctx.db.patch(request._id, {
      status: "signed",
      signedAt: now,
      signatureStorageId: args.signatureStorageId,
    });

    // Update document record to "signed"
    const existingDoc = await ctx.db
      .query("documents")
      .withIndex("by_lead_and_type", (q) =>
        q.eq("leadId", request.leadId).eq("docType", request.docType),
      )
      .unique();

    if (existingDoc) {
      await ctx.db.patch(existingDoc._id, {
        status: "signed",
        signedAt: now,
      });
    }
  },
});

// For the signing page to upload the signature image — validated by token, not auth
export const generateUploadUrl = publicMutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    // Validate the token corresponds to a pending sign request
    const request = await ctx.db
      .query("sign_requests")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!request) throw new ConvexError({ message: "Invalid signing token", code: "FORBIDDEN" });
    if (request.status !== "pending")
      throw new ConvexError({ message: "This request is no longer pending", code: "CONFLICT" });
    return ctx.storage.generateUploadUrl();
  },
});
