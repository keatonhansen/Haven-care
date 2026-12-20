import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { canAccessLocation, getCurrentUser } from "./locationScope";
import { logAction } from "./auditLog";
import { requireEditor, canEditBoard } from "./rooms";
import { draftOfferEmail, isEmail } from "./waitlistEmailLogic";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};
const fullName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`.trim();

export type OfferRecipient = { key: "prospect" | "family"; name: string; email: string; label: string };

/** Who can receive the email: the prospect, their family contact, or both, if they have an email. */
function recipients(lead: Doc<"leads">): OfferRecipient[] {
  const out: OfferRecipient[] = [];
  if (isEmail(lead.email)) out.push({ key: "prospect", name: fullName(lead), email: lead.email.trim(), label: fullName(lead) });
  if (isEmail(lead.poaEmail) && lead.poaEmail.trim().toLowerCase() !== lead.email?.trim().toLowerCase()) {
    const name = lead.poaName?.trim() || "Family contact";
    out.push({ key: "family", name, email: lead.poaEmail.trim(), label: lead.poaRelationship ? `${name} (${lead.poaRelationship})` : name });
  }
  return out;
}

async function loadOffer(ctx: QueryCtx, user: Doc<"users">, id: Id<"waitlist_entries">) {
  const entry = await ctx.db.get(id);
  if (!entry || !canAccessLocation(user, entry.locationId)) return fail("NOT_FOUND", "Waitlist entry not found");
  if (entry.status !== "offered" || !entry.offeredRoomId) return fail("BAD_REQUEST", "There's no open offer to email about");
  const [lead, room, location] = await Promise.all([ctx.db.get(entry.leadId), ctx.db.get(entry.offeredRoomId), ctx.db.get(entry.locationId)]);
  if (!lead || !room) return fail("NOT_FOUND", "The offer is missing its prospect or apartment");
  return { entry, lead, room, communityName: location ? `The Abbington ${location.name}` : "The Abbington" };
}

/** A ready-to-edit email for an open offer, plus who it can go to. */
export const offerEmailDraft = query({
  args: { id: v.id("waitlist_entries") },
  handler: async (ctx, { id }) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await canEditBoard(ctx, user))) return null;
    const { entry, lead, room, communityName } = await loadOffer(ctx, user, id);
    const options = recipients(lead);
    const sender = await ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "sender_email")).unique();
    const prospectName = lead.preferredName ? `${lead.preferredName} ${lead.lastName}` : fullName(lead);
    // The greeting and wording change when writing to family instead of the prospect
    const draftFor = (r: OfferRecipient) =>
      draftOfferEmail({
        recipientName: r.name, prospectName, toFamily: r.key === "family",
        roomNumber: room.roomNumber, roomType: room.roomType, wing: room.wing,
        holdUntil: room.holdLeadId === lead._id ? room.holdUntil : undefined,
        communityName, staffName: user.name ?? "The Abbington team", staffPhone: user.phone,
      });
    return {
      prospectName: fullName(lead),
      roomNumber: room.roomNumber,
      communityName,
      recipients: options.map((r) => ({ ...r, draft: draftFor(r) })),
      senderReady: isEmail(sender?.value),
      lastSentAt: entry.offerEmailSentAt ?? null,
      lastSentTo: entry.offerEmailTo ?? null,
    };
  },
});

const MAX_BODY = 5000;

/** Sends the email staff reviewed. Nothing goes out without someone pressing Send. */
export const sendOfferEmail = mutation({
  args: {
    id: v.id("waitlist_entries"),
    to: v.array(v.union(v.literal("prospect"), v.literal("family"))),
    subject: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireEditor(ctx);
    const { entry, lead, communityName } = await loadOffer(ctx, user, args.id);
    const subject = args.subject.trim();
    const body = args.body.trim();
    if (!subject) fail("BAD_REQUEST", "Add a subject");
    if (!body) fail("BAD_REQUEST", "The message is empty");
    if (subject.length > 200 || body.length > MAX_BODY) fail("BAD_REQUEST", "The message is too long");
    const chosen = recipients(lead).filter((r) => args.to.includes(r.key));
    if (chosen.length === 0) fail("BAD_REQUEST", "Pick who to send it to");
    const sender = await ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "sender_email")).unique();
    if (!isEmail(sender?.value)) fail("BAD_REQUEST", "Set a sender email in Settings first");

    for (const r of chosen) {
      await ctx.scheduler.runAfter(0, internal.email.sendWaitlistOffer, {
        from: sender!.value.trim(), to: r.email, replyTo: isEmail(user.email) ? user.email : undefined,
        subject, body, communityName,
      });
    }
    const toLabel = chosen.map((r) => `${r.name} <${r.email}>`).join(", ");
    await ctx.db.patch(entry._id, { offerEmailSentAt: new Date().toISOString(), offerEmailTo: chosen.map((r) => r.name).join(", ") });
    await ctx.db.insert("activities", { leadId: lead._id, userId: user._id, type: "email", content: `Emailed apartment offer to ${toLabel}\n\nSubject: ${subject}\n\n${body}` });
    await logAction(ctx, { action: "update", resourceType: "waitlist", resourceId: entry._id, resourceLabel: fullName(lead), leadId: lead._id, description: `Sent apartment offer email to ${toLabel}` });
    return chosen.length;
  },
});
