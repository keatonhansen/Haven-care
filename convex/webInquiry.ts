import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { internal } from "./_generated/api";
import { logAction } from "./auditLog.ts";
import {
  BOOKING_DAYS, MAX_PER_COMMUNITY_PER_HOUR, MAX_PER_EMAIL_PER_DAY, TOUR_MINUTES,
  communityTimeZone, confirmationEmail, dayInZone, formatTourTime, isOfferedSlot,
  splitName, staffAlert, tourSlots, validateInquiry,
} from "./webInquiryLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

const HOUR = 3_600_000;
/** Who hears about website inquiries at a community */
const ALERT_ROLES = new Set(["sales", "admin", "marketing"]);

async function communityBySlug(ctx: QueryCtx, slug: string) {
  const loc = await ctx.db.query("locations").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
  return loc && loc.isActive !== false ? loc : null;
}

/** Tour times already booked at this community over the booking window */
async function takenStarts(ctx: QueryCtx, locationId: Id<"locations">, nowMs: number) {
  const appts = await ctx.db.query("appointments")
    .withIndex("by_start", (q) => q.gte("startTime", new Date(nowMs).toISOString())
      .lt("startTime", new Date(nowMs + (BOOKING_DAYS + 2) * 24 * HOUR).toISOString()))
    .take(1000);
  const taken = new Set<string>();
  for (const a of appts) {
    if (a.type !== "tour" || a.status !== "scheduled") continue;
    // Tours staff added by hand carry no community, so use the lead's
    const at = a.locationId ?? (a.leadId ? (await ctx.db.get("leads", a.leadId))?.locationId : undefined);
    if (at === locationId) taken.add(a.startTime);
  }
  return taken;
}

/** Active staff at the community who should hear about the inquiry */
async function salesTeam(ctx: QueryCtx, locationId: Id<"locations">) {
  const users = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(500);
  return users.filter((u) => u.isActive !== false && !!u.role && ALERT_ROLES.has(u.role));
}

/** The staff member the lead is filed under: a salesperson, else an administrator, else corporate. */
async function leadOwner(ctx: QueryCtx, team: Doc<"users">[]): Promise<Doc<"users"> | null> {
  const owner = team.find((u) => u.role === "sales") ?? team.find((u) => u.role === "admin") ?? team[0];
  if (owner) return owner;
  const all = await ctx.db.query("users").take(500);
  return all.find((u) => u.role === "corporate" && u.isActive !== false) ?? null;
}

// ── Public queries (no sign-in) ──────────────────────────────────────────────

export const communities = query({
  args: {},
  handler: async (ctx) => {
    const locs = await ctx.db.query("locations").take(50);
    return locs
      .filter((l) => l.isActive !== false)
      .map((l) => ({ slug: l.slug, name: l.name, address: l.address ?? null, phone: l.phone ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const tourTimes = query({
  args: { slug: v.string(), nowMs: v.number() },
  handler: async (ctx, args) => {
    const loc = await communityBySlug(ctx, args.slug);
    if (!loc) return null;
    // The client passes a rounded "now" so the query stays cached; never trust it for booking
    const tz = communityTimeZone(loc.slug);
    return { timeZone: tz, days: tourSlots(args.nowMs, tz, await takenStarts(ctx, loc._id, args.nowMs)) };
  },
});

// ── Public submission ────────────────────────────────────────────────────────

async function checkLimits(ctx: MutationCtx, email: string, locationId: Id<"locations">, nowMs: number) {
  const dayAgo = new Date(nowMs - 24 * HOUR).toISOString();
  const byEmail = await ctx.db.query("web_inquiries")
    .withIndex("by_email_and_created", (q) => q.eq("email", email).gte("createdAt", dayAgo)).take(MAX_PER_EMAIL_PER_DAY);
  if (byEmail.length >= MAX_PER_EMAIL_PER_DAY) fail("BAD_REQUEST", "We've already received several requests from this email today. Please call us instead.");
  const hourAgo = new Date(nowMs - HOUR).toISOString();
  const byCommunity = await ctx.db.query("web_inquiries")
    .withIndex("by_location_and_created", (q) => q.eq("locationId", locationId).gte("createdAt", hourAgo)).take(MAX_PER_COMMUNITY_PER_HOUR);
  if (byCommunity.length >= MAX_PER_COMMUNITY_PER_HOUR) fail("BAD_REQUEST", "We're getting a lot of requests right now. Please try again in a little while or give us a call.");
}

/** A recent open lead from the same email at this community, so a question then a tour stays one lead */
async function recentLead(ctx: MutationCtx, email: string, locationId: Id<"locations">) {
  const prior = await ctx.db.query("web_inquiries")
    .withIndex("by_email_and_created", (q) => q.eq("email", email)).order("desc").take(10);
  for (const p of prior) {
    if (p.locationId !== locationId) continue;
    const lead = await ctx.db.get("leads", p.leadId);
    if (lead && !lead.lostAt && (lead.stage === "inquiry" || lead.stage === "tour")) return lead;
  }
  return null;
}

export const submit = mutation({
  args: {
    slug: v.string(),
    kind: v.union(v.literal("question"), v.literal("tour")),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    relationship: v.union(v.literal("self"), v.literal("family")),
    residentName: v.optional(v.string()),
    careLevel: v.optional(v.string()),
    message: v.optional(v.string()),
    tourStart: v.optional(v.string()),
    // Hidden field real visitors never fill in; bots usually do
    website: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loc = await communityBySlug(ctx, args.slug);
    if (!loc) return fail("NOT_FOUND", "We couldn't find that community");
    const problem = validateInquiry(args);
    if (problem) return fail("BAD_REQUEST", problem);
    const nowMs = Date.now();
    const tz = communityTimeZone(loc.slug);
    const tourLabel = args.kind === "tour" && args.tourStart ? formatTourTime(args.tourStart, tz) : undefined;
    // Pretend a bot submission worked so it doesn't retry
    if (args.website?.trim()) return { kind: args.kind, tourLabel: tourLabel ?? null };

    const email = args.email.trim().toLowerCase();
    await checkLimits(ctx, email, loc._id, nowMs);

    if (args.kind === "tour") {
      const start = args.tourStart!;
      if (!isOfferedSlot(start, nowMs, tz)) return fail("BAD_REQUEST", "That tour time isn't available anymore. Please pick another.");
      if ((await takenStarts(ctx, loc._id, nowMs)).has(start)) return fail("CONFLICT", "Someone just booked that time. Please pick another.");
    }

    const team = await salesTeam(ctx, loc._id);
    const owner = await leadOwner(ctx, team);
    if (!owner) return fail("BAD_REQUEST", "Online requests aren't set up for this community yet. Please give us a call.");

    const inquirer = args.name.trim();
    const phone = args.phone?.trim() || undefined;
    const forFamily = args.relationship === "family";
    const leadName = forFamily ? args.residentName!.trim() : inquirer;
    const message = args.message?.trim() || undefined;
    const followUp = args.kind === "tour" ? dayInZone(Date.parse(args.tourStart!), tz) : dayInZone(nowMs, tz);

    const existing = await recentLead(ctx, email, loc._id);
    let leadId: Id<"leads">;
    if (existing) {
      leadId = existing._id;
      await ctx.db.patch("leads", leadId, {
        ...(args.kind === "tour" && existing.stage === "inquiry" && { stage: "tour" as const }),
        nextFollowUpDate: followUp,
      });
    } else {
      const contact = forFamily
        ? { poaName: inquirer, poaEmail: email, poaPhone: phone, poaRelationship: "Family member" }
        : { email, phone };
      leadId = await ctx.db.insert("leads", {
        ...splitName(leadName),
        ...contact,
        stage: args.kind === "tour" ? "tour" : "inquiry",
        source: "website",
        careLevel: args.careLevel && args.careLevel !== "Not sure yet" ? args.careLevel : undefined,
        notes: message ? `From the website: ${message}` : undefined,
        assignedTo: owner.role === "sales" ? owner._id : undefined,
        createdBy: owner._id,
        locationId: loc._id,
        nextFollowUpDate: followUp,
      });
    }

    await ctx.db.insert("activities", {
      leadId, userId: owner._id, type: "note",
      content: [`Website ${args.kind === "tour" ? "tour request" : "question"} from ${inquirer} (${email}${phone ? `, ${phone}` : ""})`, message].filter(Boolean).join("\n\n"),
    });

    let appointmentId: Id<"appointments"> | undefined;
    if (args.kind === "tour") {
      const start = args.tourStart!;
      appointmentId = await ctx.db.insert("appointments", {
        leadId, title: `Tour: ${leadName}`, type: "tour", startTime: start,
        endTime: new Date(Date.parse(start) + TOUR_MINUTES * 60_000).toISOString(),
        location: loc.name, notes: `Booked online by ${inquirer}${forFamily ? ` for ${leadName}` : ""}.${message ? ` ${message}` : ""}`,
        assignedTo: owner.role === "sales" ? owner._id : undefined, status: "scheduled", createdBy: owner._id,
        locationId: loc._id, bookedOnline: true,
      });
      await ctx.db.insert("activities", { leadId, userId: owner._id, type: "tour", content: `Tour booked online for ${tourLabel}` });
    }

    await ctx.db.insert("web_inquiries", { locationId: loc._id, kind: args.kind, email, leadId, appointmentId, createdAt: new Date(nowMs).toISOString() });
    await logAction(ctx, {
      action: args.kind === "tour" ? "lead.web_tour" : "lead.web_inquiry", resourceType: "lead", resourceId: leadId, resourceLabel: leadName,
      description: args.kind === "tour" ? `Website tour booked for ${tourLabel}` : "Website question received", leadId,
    });

    const alert = staffAlert({ kind: args.kind, leadName, inquirerName: inquirer, tourLabel, communityName: loc.name });
    const recipients = team.length > 0 ? team : [owner];
    for (const u of recipients) {
      await ctx.db.insert("notifications", { userId: u._id, type: "web_inquiry", title: alert.title, body: alert.body, leadId });
    }

    const sender = await ctx.db.query("app_settings").withIndex("by_key", (q) => q.eq("key", "sender_email")).unique();
    if (sender?.value) {
      const staffEmails = recipients.map((u) => u.email).filter((e): e is string => !!e);
      const family = confirmationEmail({ inquirerName: inquirer, communityName: loc.name, communityPhone: loc.phone, tourLabel, address: loc.address });
      await ctx.scheduler.runAfter(0, internal.email.sendWebInquiryEmails, {
        from: sender.value, communityName: loc.name, replyTo: staffEmails[0],
        family: { to: email, ...family },
        staff: { to: staffEmails, subject: alert.title, body: alert.body, leadPath: `/leads/${leadId}` },
      });
    }
    return { kind: args.kind, tourLabel: tourLabel ?? null };
  },
});
