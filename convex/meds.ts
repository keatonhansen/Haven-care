import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  addDays, can, fail, hasLoggedView, localParts, localToUtc, requireCap, requireRecordAccess,
  requireSession, touch, writeAudit,
} from "./lib/core";
import { EARLY_LIMIT_MS, LATE_AFTER_MS, MISSED_AFTER_MS, PRN_FOLLOW_UP_MS, SHIFTS } from "./lib/config";
import type { Shift } from "./lib/config";
import { verifyPin } from "./lib/crypto";

const MIN_OVERRIDE_REASON = 10;

async function residentAndCommunity(ctx: QueryCtx, residentId: Id<"residents">) {
  const resident = await ctx.db.get(residentId);
  if (!resident) fail("NOT_FOUND", "Resident not found.");
  const community = await ctx.db.get(resident.communityId);
  if (!community) fail("NOT_FOUND", "Community not found.");
  return { resident, community };
}

/** Drug names that match a recorded allergy (case-insensitive, either way round). */
export function allergyMatches(drug: string, allergies: string[]) {
  const d = drug.toLowerCase().trim();
  const first = d.split(/\s+/)[0];
  return allergies.filter((a) => {
    const x = a.toLowerCase().trim();
    return x.length >= 3 && (d.includes(x) || (first.length >= 3 && x.includes(first)));
  });
}

function activeOn(o: Doc<"medOrders">, date: string) {
  return o.startDate <= date && (o.stopDate === undefined || date <= o.stopDate);
}

// ---------------- Orders ----------------

const vOrder = {
  drug: v.string(),
  strength: v.string(),
  dose: v.string(),
  route: v.string(),
  prn: v.boolean(),
  times: v.array(v.string()),
  prnIndication: v.optional(v.string()),
  startDate: v.string(),
  stopDate: v.optional(v.string()),
  prescriber: v.string(),
  instructions: v.optional(v.string()),
  controlled: v.boolean(),
};

export const createOrder = mutation({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents"), order: v.object(vOrder), allergyOverrideReason: v.optional(v.string()) },
  handler: async (ctx, { sessionId, residentId, order, allergyOverrideReason }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "orders.manage");
    const { resident } = await residentAndCommunity(ctx, residentId);
    if ((await requireRecordAccess(ctx, user, resident, sessionId)) !== "normal") fail("FORBIDDEN", "Break-glass access can't create orders.");

    const o = { ...order, drug: order.drug.trim(), strength: order.strength.trim(), dose: order.dose.trim(), route: order.route.trim(), prescriber: order.prescriber.trim() };
    for (const [k, label] of [["drug", "Drug"], ["strength", "Strength"], ["dose", "Dose"], ["route", "Route"], ["prescriber", "Prescriber"]] as const) {
      if (!o[k]) fail("INVALID", `${label} is required.`);
    }
    const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
    if (!isDate(o.startDate)) fail("INVALID", "Start date must be YYYY-MM-DD.");
    if (o.stopDate !== undefined && (!isDate(o.stopDate) || o.stopDate < o.startDate)) fail("INVALID", "Stop date must be on or after the start date.");
    const times = [...new Set(o.times.map((t) => t.trim()))].sort();
    if (o.prn) {
      if (times.length) fail("INVALID", "A PRN order has no scheduled times.");
      if (!o.prnIndication?.trim()) fail("INVALID", "A PRN order needs an indication (what it's for).");
    } else {
      if (!times.length) fail("INVALID", "Add at least one scheduled time, or mark the order PRN.");
      if (times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) fail("INVALID", "Times must be HH:MM (24-hour).");
    }

    const matches = allergyMatches(o.drug, resident.allergies);
    let overrideReason: string | undefined;
    if (matches.length) {
      overrideReason = allergyOverrideReason?.trim();
      if (!overrideReason) fail("ALLERGY", `Allergy warning: ${resident.firstName} is allergic to ${matches.join(", ")}. A nurse or admin must override with a reason.`);
      if (!["nurse", "admin", "corporate"].includes(user.role!)) fail("FORBIDDEN", "Only a nurse or admin can override an allergy warning.");
      if (overrideReason.length < MIN_OVERRIDE_REASON) fail("INVALID", `Give an override reason of at least ${MIN_OVERRIDE_REASON} characters.`);
    }

    const id = await ctx.db.insert("medOrders", {
      ...o, times, prnIndication: o.prn ? o.prnIndication!.trim() : undefined,
      instructions: o.instructions?.trim() || undefined,
      residentId, createdBy: user._id, createdAt: Date.now(), allergyOverrideReason: overrideReason,
    });
    const desc = `${o.drug} ${o.strength}, ${o.dose} ${o.route}, ${o.prn ? "PRN" : times.join(" ")}${o.controlled ? ", controlled" : ""}`;
    await writeAudit(ctx, { user, action: "med_order", session, resident, detail: `New order: ${desc}` });
    if (overrideReason) {
      await writeAudit(ctx, { user, action: "allergy_override", session, resident, flagged: true, detail: `${o.drug} vs allergy ${matches.join(", ")}. Reason: ${overrideReason}` });
    }
    await touch(ctx, session);
    return id;
  },
});

export const stopOrder = mutation({
  args: { sessionId: v.id("staffSessions"), orderId: v.id("medOrders") },
  handler: async (ctx, { sessionId, orderId }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "orders.manage");
    const order = await ctx.db.get(orderId);
    if (!order) fail("NOT_FOUND", "Order not found.");
    const { resident, community } = await residentAndCommunity(ctx, order.residentId);
    if ((await requireRecordAccess(ctx, user, resident, sessionId)) !== "normal") fail("FORBIDDEN", "Break-glass access can't stop orders.");
    if (order.stoppedAt) fail("ALREADY_STOPPED", "This order is already stopped.");
    const now = Date.now();
    const today = localParts(now, community.timezone).date;
    await ctx.db.patch(orderId, { stoppedAt: now, stoppedBy: user._id, stopDate: order.stopDate && order.stopDate < today ? order.stopDate : today });
    await writeAudit(ctx, { user, action: "med_order_stop", session, resident, detail: `Stopped: ${order.drug} ${order.strength}` });
    await touch(ctx, session);
  },
});

/** All orders for one resident (record must have been opened this session). */
export const listOrders = query({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents") },
  handler: async (ctx, { sessionId, residentId }) => {
    const { user } = await requireSession(ctx, sessionId);
    const { resident } = await residentAndCommunity(ctx, residentId);
    await requireRecordAccess(ctx, user, resident, sessionId);
    if (!(await hasLoggedView(ctx, sessionId, residentId))) fail("NOT_OPENED", "Open the record first.");
    const orders = await ctx.db.query("medOrders").withIndex("by_resident", (q) => q.eq("residentId", residentId)).collect();
    return orders.sort((a, b) => Number(!!a.stoppedAt) - Number(!!b.stoppedAt) || a.drug.localeCompare(b.drug));
  },
});

// ---------------- Med pass ----------------

export type DoseStatus = "due" | "late" | "missed" | "given" | "refused" | "held";

function shiftSlots(date: string, shift: Shift) {
  // Night runs 22:00 on `date` to 06:00 the next day.
  const s = SHIFTS[shift];
  return (time: string) => {
    if (shift !== "night") return time >= s.start && time < s.end ? date : null;
    if (time >= s.start) return date;
    if (time < s.end) return addDays(date, 1);
    return null;
  };
}

/**
 * The med pass for one shift: every scheduled dose per resident with its status,
 * plus PRN orders and PRN follow-ups still open. Statuses are worked out on the server clock.
 */
export const medPass = query({
  args: { sessionId: v.id("staffSessions"), date: v.string(), shift: v.union(v.literal("day"), v.literal("evening"), v.literal("night")), communityId: v.optional(v.id("communities")) },
  handler: async (ctx, { sessionId, date, shift, communityId }) => {
    const { user } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "emar.use");
    const cid = user.role === "corporate" ? communityId ?? user.communityId : user.communityId;
    if (!cid) fail("INVALID", "Pick a community.");
    const community = await ctx.db.get(cid);
    if (!community) fail("NOT_FOUND", "Community not found.");
    const now = Date.now();
    const slotDate = shiftSlots(date, shift);
    const residents = (await ctx.db.query("residents").withIndex("by_community", (q) => q.eq("communityId", cid)).collect())
      .filter((r) => r.status === "active")
      .sort((a, b) => a.room.localeCompare(b.room, undefined, { numeric: true }));

    const userNames = new Map<string, string>();
    const nameOf = async (id: Id<"users">) => {
      if (!userNames.has(id)) userNames.set(id, (await ctx.db.get(id))?.name ?? "Unknown");
      return userNames.get(id)!;
    };

    const rows = [];
    for (const r of residents) {
      const orders = await ctx.db.query("medOrders").withIndex("by_resident", (q) => q.eq("residentId", r._id)).collect();
      const doses = [];
      const prn = [];
      for (const o of orders) {
        if (o.prn) {
          if (!activeOn(o, localParts(now, community.timezone).date) || o.stoppedAt) continue;
          prn.push({ orderId: o._id, drug: o.drug, strength: o.strength, dose: o.dose, route: o.route, indication: o.prnIndication ?? "", controlled: o.controlled });
          continue;
        }
        for (const time of o.times) {
          const d = slotDate(time);
          if (!d || !activeOn(o, d)) continue;
          const slot = `${d} ${time}`;
          const dueAt = localToUtc(d, time, community.timezone);
          if (o.stoppedAt && o.stoppedAt <= dueAt) continue;
          const admin = await ctx.db.query("medAdmins").withIndex("by_order_and_slot", (q) => q.eq("orderId", o._id).eq("slot", slot)).first();
          let status: DoseStatus;
          if (admin) status = admin.status;
          else if (now >= dueAt + MISSED_AFTER_MS) status = "missed";
          else if (now > dueAt + LATE_AFTER_MS) status = "late";
          else status = "due";
          doses.push({
            orderId: o._id, slot, time, dueAt, status, drug: o.drug, strength: o.strength, dose: o.dose, route: o.route,
            controlled: o.controlled, instructions: o.instructions ?? null,
            canRecordNow: !admin && now >= dueAt - EARLY_LIMIT_MS,
            recorded: admin ? { at: admin.at, by: await nameOf(admin.byUserId), reason: admin.reason ?? null, witness: admin.witnessUserId ? await nameOf(admin.witnessUserId) : null } : null,
          });
        }
      }
      // PRN doses given in the last 24 h whose follow-up is still open.
      const recent = await ctx.db.query("medAdmins").withIndex("by_resident_and_at", (q) => q.eq("residentId", r._id).gte("at", now - 24 * 3600_000)).collect();
      const followUps = [];
      for (const a of recent) {
        if (a.slot !== undefined || a.status !== "given" || a.followUpNote) continue;
        const o = await ctx.db.get(a.orderId);
        followUps.push({ adminId: a._id, drug: o?.drug ?? "?", givenAt: a.at, dueBy: a.at + PRN_FOLLOW_UP_MS, overdue: now > a.at + PRN_FOLLOW_UP_MS });
      }
      if (!doses.length && !prn.length && !followUps.length) continue;
      doses.sort((a, b) => a.dueAt - b.dueAt || a.drug.localeCompare(b.drug));
      rows.push({
        residentId: r._id, name: `${r.lastName}, ${r.preferredName ?? r.firstName}`, room: r.room,
        allergies: r.allergies, nkda: r.nkda, doses, prn, followUps,
      });
    }
    const all = rows.flatMap((r) => r.doses);
    const count = (s: DoseStatus) => all.filter((d) => d.status === s).length;
    return {
      community: community.name, timezone: community.timezone, date, shift, now,
      totals: { doses: all.length, due: count("due"), late: count("late"), missed: count("missed"), given: count("given"), refused: count("refused"), held: count("held"), followUpsOverdue: rows.flatMap((r) => r.followUps).filter((f) => f.overdue).length },
      rows,
    };
  },
});

// ---------------- Recording ----------------

/** A controlled-substance witness: another active staff member with eMAR permission, who enters their own PIN. */
async function checkWitness(ctx: QueryCtx, user: Doc<"users">, resident: Doc<"residents">, witnessUserId: Id<"users"> | undefined, witnessPin: string | undefined) {
  if (!witnessUserId || !witnessPin) fail("WITNESS_REQUIRED", "This is a controlled substance. A second staff member must witness it with their PIN.");
  if (witnessUserId === user._id) fail("WITNESS_INVALID", "The witness must be someone else.");
  const w = await ctx.db.get(witnessUserId);
  if (!w || !w.active || !(await can(ctx, w, "emar.use"))) fail("WITNESS_INVALID", "The witness must be active staff with eMAR permission.");
  if (w.role !== "corporate" && w.communityId !== resident.communityId) fail("WITNESS_INVALID", "The witness must work in this community.");
  const pin = await ctx.db.query("pins").withIndex("by_user", (q) => q.eq("userId", w._id)).unique();
  if (!pin || !(await verifyPin(witnessPin, pin.salt, pin.hash))) fail("WITNESS_PIN", "Witness PIN didn't match.");
  return w;
}

const vStatus = v.union(v.literal("given"), v.literal("refused"), v.literal("held"));

export const recordDose = mutation({
  args: {
    sessionId: v.id("staffSessions"),
    orderId: v.id("medOrders"),
    slot: v.string(),
    status: vStatus,
    reason: v.optional(v.string()),
    witnessUserId: v.optional(v.id("users")),
    witnessPin: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const { user, session } = await requireSession(ctx, a.sessionId);
    await requireCap(ctx, user, "emar.use");
    const order = await ctx.db.get(a.orderId);
    if (!order) fail("NOT_FOUND", "Order not found.");
    const { resident, community } = await residentAndCommunity(ctx, order.residentId);
    const access = await requireRecordAccess(ctx, user, resident, a.sessionId);
    if (order.prn) fail("INVALID", "Use the PRN button for as-needed doses.");
    if (order.stoppedAt) fail("ORDER_STOPPED", "This order was stopped. You can't record a dose for it.");

    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(a.slot);
    if (!m || !order.times.includes(m[2]) || !activeOn(order, m[1])) fail("INVALID", "That dose isn't on this order's schedule.");
    const now = Date.now();
    const dueAt = localToUtc(m[1], m[2], community.timezone);
    if (now < dueAt - EARLY_LIMIT_MS) fail("TOO_EARLY", "That dose isn't due yet. You can record it up to 60 minutes early.");
    const dup = await ctx.db.query("medAdmins").withIndex("by_order_and_slot", (q) => q.eq("orderId", order._id).eq("slot", a.slot)).first();
    if (dup) fail("ALREADY_RECORDED", "This dose has already been recorded.");

    const reason = a.reason?.trim() || undefined;
    if (a.status !== "given" && !reason) fail("INVALID", `Give a reason the dose was ${a.status}.`);
    let witness: Doc<"users"> | undefined;
    if (order.controlled && a.status === "given") witness = await checkWitness(ctx, user, resident, a.witnessUserId, a.witnessPin);

    await ctx.db.insert("medAdmins", {
      orderId: order._id, residentId: resident._id, slot: a.slot, status: a.status, reason, at: now, byUserId: user._id, witnessUserId: witness?._id,
    });
    await writeAudit(ctx, {
      user, action: "med_admin", session, resident, flagged: access === "break_glass",
      detail: `${order.drug} ${order.strength} ${a.slot}: ${a.status}${reason ? ` (${reason})` : ""}${witness ? `, witness ${witness.name}` : ""}`,
    });
    await touch(ctx, session);
  },
});

export const recordPrn = mutation({
  args: { sessionId: v.id("staffSessions"), orderId: v.id("medOrders"), prnReason: v.string(), witnessUserId: v.optional(v.id("users")), witnessPin: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const { user, session } = await requireSession(ctx, a.sessionId);
    await requireCap(ctx, user, "emar.use");
    const order = await ctx.db.get(a.orderId);
    if (!order) fail("NOT_FOUND", "Order not found.");
    const { resident, community } = await residentAndCommunity(ctx, order.residentId);
    const access = await requireRecordAccess(ctx, user, resident, a.sessionId);
    if (!order.prn) fail("INVALID", "This isn't a PRN order.");
    if (order.stoppedAt || !activeOn(order, localParts(Date.now(), community.timezone).date)) fail("ORDER_STOPPED", "This order isn't active.");
    const prnReason = a.prnReason.trim();
    if (prnReason.length < 3) fail("INVALID", "Say why the PRN dose is being given.");
    const witness = order.controlled ? await checkWitness(ctx, user, resident, a.witnessUserId, a.witnessPin) : undefined;
    const now = Date.now();
    const id = await ctx.db.insert("medAdmins", {
      orderId: order._id, residentId: resident._id, status: "given", at: now, byUserId: user._id, witnessUserId: witness?._id, prnReason,
    });
    await writeAudit(ctx, {
      user, action: "med_admin", session, resident, flagged: access === "break_glass",
      detail: `PRN ${order.drug} ${order.strength}: given for "${prnReason}"${witness ? `, witness ${witness.name}` : ""}. Follow-up due in 60 min.`,
    });
    await touch(ctx, session);
    return { adminId: id, followUpDueBy: now + PRN_FOLLOW_UP_MS };
  },
});

export const recordPrnFollowUp = mutation({
  args: { sessionId: v.id("staffSessions"), adminId: v.id("medAdmins"), note: v.string() },
  handler: async (ctx, { sessionId, adminId, note }) => {
    const { user, session } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "emar.use");
    const admin = await ctx.db.get(adminId);
    if (!admin || admin.slot !== undefined) fail("NOT_FOUND", "PRN dose not found.");
    const { resident } = await residentAndCommunity(ctx, admin.residentId);
    await requireRecordAccess(ctx, user, resident, sessionId);
    if (admin.followUpNote) fail("ALREADY_RECORDED", "Follow-up already recorded.");
    const n = note.trim();
    if (n.length < 3) fail("INVALID", "Describe how well the dose worked.");
    const now = Date.now();
    await ctx.db.patch(adminId, { followUpNote: n, followUpAt: now });
    const late = now > admin.at + 60 * 60_000;
    await writeAudit(ctx, { user, action: "prn_follow_up", session, resident, flagged: late, detail: `${late ? "LATE " : ""}follow-up: ${n}` });
    await touch(ctx, session);
  },
});

/** Staff who can witness a controlled dose in this community (names only). */
export const witnesses = query({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents") },
  handler: async (ctx, { sessionId, residentId }) => {
    const { user } = await requireSession(ctx, sessionId);
    await requireCap(ctx, user, "emar.use");
    const { resident } = await residentAndCommunity(ctx, residentId);
    const staff = await ctx.db.query("users").withIndex("by_community", (q) => q.eq("communityId", resident.communityId)).collect();
    const out = [];
    for (const s of staff) if (s._id !== user._id && s.active && (await can(ctx, s, "emar.use"))) out.push({ _id: s._id, name: s.name, role: s.role });
    return out;
  },
});

// ---------------- Monthly MAR ----------------

/** Days x doses grid for one resident and month ("YYYY-MM"). Open (or print) the record first. */
export const monthlyMar = query({
  args: { sessionId: v.id("staffSessions"), residentId: v.id("residents"), month: v.string() },
  handler: async (ctx, { sessionId, residentId, month }) => {
    const { user } = await requireSession(ctx, sessionId);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail("INVALID", "Month must be YYYY-MM.");
    const { resident, community } = await residentAndCommunity(ctx, residentId);
    await requireRecordAccess(ctx, user, resident, sessionId);
    if (!(await hasLoggedView(ctx, sessionId, residentId))) fail("NOT_OPENED", "Open the record first.");
    const [y, mo] = month.split("-").map(Number);
    const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const first = `${month}-01`;
    const last = `${month}-${String(days).padStart(2, "0")}`;
    const now = Date.now();
    const orders = (await ctx.db.query("medOrders").withIndex("by_resident", (q) => q.eq("residentId", residentId)).collect())
      .filter((o) => o.startDate <= last && (o.stopDate === undefined || o.stopDate >= first));
    const initials = new Map<string, string>();
    const init = async (id: Id<"users">) => {
      if (!initials.has(id)) initials.set(id, ((await ctx.db.get(id))?.name ?? "?").split(/\s+/).map((p) => p[0]).join("").toUpperCase());
      return initials.get(id)!;
    };
    const lines = [];
    for (const o of orders) {
      const admins = await ctx.db.query("medAdmins").withIndex("by_order_and_slot", (q) => q.eq("orderId", o._id)).collect();
      const label = `${o.drug} ${o.strength} ${o.dose} ${o.route}`;
      if (o.prn) {
        const cells: Record<string, string[]> = {};
        for (const a of admins) {
          const d = localParts(a.at, community.timezone);
          if (!d.date.startsWith(month)) continue;
          (cells[d.date.slice(8)] ??= []).push(`${d.time} ${await init(a.byUserId)}${a.followUpNote ? "" : " (no f/u)"}`);
        }
        lines.push({ orderId: o._id, label, time: "PRN", controlled: o.controlled, cells });
        continue;
      }
      for (const time of o.times) {
        const cells: Record<string, string> = {};
        for (let day = 1; day <= days; day++) {
          const date = `${month}-${String(day).padStart(2, "0")}`;
          if (!activeOn(o, date)) { cells[String(day).padStart(2, "0")] = ""; continue; }
          const slot = `${date} ${time}`;
          const due = localToUtc(date, time, community.timezone);
          if (o.stoppedAt && o.stoppedAt <= due) { cells[String(day).padStart(2, "0")] = "DC"; continue; }
          const a = admins.find((x) => x.slot === slot);
          cells[String(day).padStart(2, "0")] = a
            ? a.status === "given" ? await init(a.byUserId) : a.status === "refused" ? "R" : "H"
            : now >= due + MISSED_AFTER_MS ? "M" : "";
        }
        lines.push({ orderId: o._id, label, time, controlled: o.controlled, cells });
      }
    }
    return {
      resident: { name: `${resident.lastName}, ${resident.firstName}`, room: resident.room, allergies: resident.allergies, nkda: resident.nkda, physician: resident.physician ?? null },
      community: community.name, month, days, lines,
      legend: { initials: "given (staff initials)", R: "refused", H: "held", M: "missed", DC: "discontinued", blank: "not due / not yet" },
    };
  },
});
