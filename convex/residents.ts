import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  breakGlassRecipients, fail, hasLoggedView, logView, maskResident, recordAccess, requireCap,
  requireRecordAccess, requireSession, sameCommunity, can, touch, writeAudit,
} from "./lib/core";
import { BREAK_GLASS_MS, MASKED_FIELDS, MIN_BREAK_GLASS_REASON } from "./lib/config";

const vContact = v.object({ name: v.string(), relation: v.string(), phone: v.string() });
const vResidentFields = {
  firstName: v.string(),
  lastName: v.string(),
  preferredName: v.optional(v.string()),
  room: v.string(),
  status: v.union(v.literal("active"), v.literal("hospital"), v.literal("discharged")),
  dateOfBirth: v.string(),
  ssn: v.optional(v.string()),
  diagnoses: v.array(v.string()),
  allergies: v.array(v.string()),
  nkda: v.boolean(),
  codeStatus: v.union(v.literal("full_code"), v.literal("dnr")),
  physician: v.optional(v.string()),
  photoUrl: v.optional(v.string()),
  emergencyContacts: v.array(vContact),
};

type ResidentInput = {
  firstName: string; lastName: string; preferredName?: string; room: string;
  status: "active" | "hospital" | "discharged"; dateOfBirth: string; ssn?: string;
  diagnoses: string[]; allergies: string[]; nkda: boolean; codeStatus: "full_code" | "dnr";
  physician?: string; photoUrl?: string; emergencyContacts: { name: string; relation: string; phone: string }[];
};

function clean(input: ResidentInput): ResidentInput {
  const trim = (s?: string) => (s === undefined ? undefined : s.trim() || undefined);
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const room = input.room.trim();
  if (!firstName || !lastName) fail("INVALID", "First and last name are required.");
  if (!room) fail("INVALID", "Room is required.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth) || isNaN(Date.parse(input.dateOfBirth)) || input.dateOfBirth > new Date().toISOString().slice(0, 10)) {
    fail("INVALID", "Date of birth must be a real past date (YYYY-MM-DD).");
  }
  const ssn = trim(input.ssn);
  if (ssn && !/^\d{3}-\d{2}-\d{4}$/.test(ssn)) fail("INVALID", "SSN must look like 123-45-6789.");
  // NKDA means "no known drug allergies". It is a flag, never an allergy.
  const allergies = input.allergies.map((a) => a.trim()).filter((a) => a && !/^nkda$/i.test(a) && !/^no known/i.test(a));
  const nkda = input.nkda || input.allergies.some((a) => /^nkda$/i.test(a.trim()));
  if (nkda && allergies.length) fail("INVALID", "A resident with allergies can't also be NKDA.");
  return {
    ...input, firstName, lastName, room, ssn,
    preferredName: trim(input.preferredName), physician: trim(input.physician), photoUrl: trim(input.photoUrl),
    diagnoses: input.diagnoses.map((d) => d.trim()).filter(Boolean),
    allergies, nkda,
    emergencyContacts: input.emergencyContacts.filter((c) => c.name.trim()),
  };
}

export const list = query({
  args: { sessionId: v.id("staffSessions"), search: v.optional(v.string()), status: v.optional(v.string()) },
  handler: async (ctx, { sessionId, search, status }) => {
    const { user } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "resident.list");
    const rows = user.role === "corporate"
      ? await ctx.db.query("residents").collect()
      : await ctx.db.query("residents").withIndex("by_community", (q) => q.eq("communityId", user.communityId!)).collect();
    const s = search?.trim().toLowerCase();
    const canOpen = await can(ctx, user, "resident.open");
    return rows
      .filter((r) => !status || r.status === status)
      .filter((r) => !s || `${r.firstName} ${r.lastName} ${r.preferredName ?? ""} ${r.room}`.toLowerCase().includes(s))
      .sort((a, b) => a.lastName.localeCompare(b.lastName))
      .map((r) => ({
        _id: r._id, firstName: r.firstName, lastName: r.lastName, preferredName: r.preferredName ?? null,
        room: r.room, status: r.status, photoUrl: r.photoUrl ?? null, canOpen: canOpen && sameCommunity(user, r),
      }));
  },
});

/** Opening (or printing) a record is a logged event. The record query refuses until this ran. */
export const open = mutation({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents"), purpose: v.optional(v.union(v.literal("view"), v.literal("print"))), section: v.optional(v.string()) },
  handler: async (ctx, { sessionId, residentId, purpose, section }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    const resident = await ctx.db.get(residentId);
    if (!resident) fail("NOT_FOUND", "Resident not found.");
    const access = await requireRecordAccess(ctx, user, resident, sessionId);
    if (purpose === "print") await writeAudit(ctx, { user, action: "print", session, resident, detail: section, flagged: access === "break_glass" });
    await logView(ctx, user, session, resident, section);
    await touch(ctx, session);
    return { access };
  },
});

export const get = query({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents") },
  handler: async (ctx, { sessionId, residentId }) => {
    const { user } = await requireSession(ctx, sessionId);
    const resident = await ctx.db.get(residentId);
    if (!resident) fail("NOT_FOUND", "Resident not found.");
    const access = await requireRecordAccess(ctx, user, resident, sessionId);
    if (!(await hasLoggedView(ctx, sessionId, residentId))) fail("NOT_OPENED", "Open the record first.");
    const grant = access === "break_glass"
      ? await ctx.db.query("breakGlass").withIndex("by_user_and_resident", (q) => q.eq("userId", user._id).eq("residentId", residentId)).order("desc").first()
      : null;
    return {
      resident: maskResident(resident),
      access,
      breakGlassExpiresAt: grant?.expiresAt ?? null,
      canEdit: access === "normal" && (await can(ctx, user, "resident.edit")),
    };
  },
});

/** Unmask one field. Each reveal is its own audit row. */
export const reveal = mutation({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents"), field: v.union(...MASKED_FIELDS.map((f) => v.literal(f))) },
  handler: async (ctx, { sessionId, residentId, field }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    const resident = await ctx.db.get(residentId);
    if (!resident) fail("NOT_FOUND", "Resident not found.");
    const access = await requireRecordAccess(ctx, user, resident, sessionId);
    await writeAudit(ctx, { user, action: "reveal", session, resident, detail: field, flagged: access === "break_glass" });
    await touch(ctx, session);
    return { value: resident[field] ?? null };
  },
});

export const breakGlass = mutation({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents"), reason: v.string() },
  handler: async (ctx, { sessionId, residentId, reason }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    const resident = await ctx.db.get(residentId);
    if (!resident) fail("NOT_FOUND", "Resident not found.");
    const r = reason.trim();
    if (r.length < MIN_BREAK_GLASS_REASON) fail("INVALID", `Give a reason of at least ${MIN_BREAK_GLASS_REASON} characters.`);
    if ((await recordAccess(ctx, user, resident, sessionId)) === "normal") fail("NOT_NEEDED", "You already have access to this record.");
    const now = Date.now();
    await ctx.db.insert("breakGlass", { userId: user._id, residentId, sessionId, reason: r, grantedAt: now, expiresAt: now + BREAK_GLASS_MS });
    await writeAudit(ctx, { user, action: "break_glass", session, resident, detail: r, flagged: true });
    const name = `${resident.firstName} ${resident.lastName}`;
    for (const to of await breakGlassRecipients(ctx, resident.communityId)) {
      if (to._id === user._id) continue;
      await ctx.db.insert("notifications", {
        userId: to._id, kind: "break_glass", residentId, at: now,
        text: `${user.name} (${user.role}) used break-glass to open ${name}'s record. Reason: "${r}"`,
      });
    }
    await touch(ctx, session);
    return { expiresAt: now + BREAK_GLASS_MS };
  },
});

export const create = mutation({
  args: { sessionId: v.id("staffSessions"), communityId: v.optional(v.id("communities")), data: v.object(vResidentFields) },
  handler: async (ctx, { sessionId, communityId, data }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "resident.edit");
    const community = user.role === "corporate" ? communityId ?? user.communityId : user.communityId;
    if (!community) fail("INVALID", "Pick a community.");
    const c = clean(data);
    const id = await ctx.db.insert("residents", { ...c, communityId: community });
    const resident = (await ctx.db.get(id))!;
    await writeAudit(ctx, { user, action: "create", session, resident, detail: "Resident created" });
    await logView(ctx, user, session, resident);
    return id;
  },
});

function describe(field: string, value: unknown) {
  if (field === "ssn" && typeof value === "string") return "***-**-" + value.slice(-4);
  return JSON.stringify(value ?? null);
}

/**
 * Edit a resident. The form never holds the masked fields unless the user revealed them,
 * so dateOfBirth, diagnoses and ssn are optional here: left out means "keep as is"
 * (ssn "" clears it).
 */
export const update = mutation({
  args: {
    sessionId: v.id("staffSessions"),
    residentId: v.id("residents"),
    data: v.object({
      ...vResidentFields,
      dateOfBirth: v.optional(v.string()),
      diagnoses: v.optional(v.array(v.string())),
    }),
  },
  handler: async (ctx, { sessionId, residentId, data }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    const resident = await ctx.db.get(residentId);
    if (!resident) fail("NOT_FOUND", "Resident not found.");
    if (!sameCommunity(user, resident)) fail("FORBIDDEN", "That resident is in another community.");
    await requireCap(ctx, user, "resident.edit");
    const c = clean({
      ...data,
      dateOfBirth: data.dateOfBirth ?? resident.dateOfBirth,
      diagnoses: data.diagnoses ?? resident.diagnoses,
      ssn: data.ssn === undefined ? resident.ssn : data.ssn,
    });
    const changes: string[] = [];
    for (const k of Object.keys(vResidentFields) as (keyof ResidentInput)[]) {
      const before = (resident as Doc<"residents">)[k as keyof Doc<"residents">];
      if (JSON.stringify(before ?? null) !== JSON.stringify(c[k] ?? null)) changes.push(`${k}: ${describe(k, before)} -> ${describe(k, c[k])}`);
    }
    if (!changes.length) return { changed: 0 };
    await ctx.db.replace(residentId, { ...c, communityId: resident.communityId });
    await writeAudit(ctx, { user, action: "edit", session, resident, detail: changes.join("; ") });
    await touch(ctx, session);
    return { changed: changes.length };
  },
});
