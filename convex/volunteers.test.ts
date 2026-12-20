import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { checkState, hoursText, validateCheck, validateHours, validateSignup } from "./volunteersLogic";

const TODAY = "2026-11-11";

describe("volunteer rules", () => {
  it("works out the background check state from its expiry", () => {
    expect(checkState("cleared", "2027-06-01", TODAY)).toBe("cleared");
    expect(checkState("cleared", "2026-11-30", TODAY)).toBe("expiring");
    expect(checkState("cleared", "2026-11-10", TODAY)).toBe("expired");
    expect(checkState("cleared", undefined, TODAY)).toBe("cleared");
    expect(checkState("pending", "2020-01-01", TODAY)).toBe("pending");
  });

  it("validates checks, hours and sign-ups", () => {
    expect(validateCheck({ status: "cleared" })).toMatch(/date the check cleared/);
    expect(validateCheck({ status: "cleared", clearedOn: "2026-11-01", expiresOn: "2026-10-01" })).toMatch(/after/);
    expect(validateCheck({ status: "cleared", clearedOn: "2026-11-01", expiresOn: "2027-11-01" })).toBeNull();
    expect(validateCheck({ status: "bogus" })).toMatch(/Unknown/);
    expect(validateHours({ day: "2026-11-12", minutes: 60 }, TODAY)).toMatch(/future/);
    expect(validateHours({ day: TODAY, minutes: 2 }, TODAY)).toMatch(/5 minutes/);
    expect(validateHours({ day: TODAY, minutes: 13 * 60 }, TODAY)).toMatch(/12 hours/);
    expect(validateHours({ day: TODAY, minutes: 90 }, TODAY)).toBeNull();
    expect(validateSignup({ name: "Ann", interests: [] })).toMatch(/email/);
    expect(validateSignup({ name: "Ann", email: "bad", interests: [] })).toMatch(/valid email/);
    expect(validateSignup({ name: "Ann", email: "a@b.co", interests: ["juggling"] })).toMatch(/interest/);
    expect(hoursText(150)).toBe("2h 30m");
    expect(hoursText(45)).toBe("45m");
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "activities" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, userId: me!._id };
  };
  const lead = await make("lead", "activities", locationId);
  const aide = await make("aide", "cna", locationId);
  const outsider = await make("out", "activities", otherLocation);
  return { locationId, lead, aide, outsider };
}

describe("volunteers", () => {
  it("takes website sign-ups, notifies staff and merges repeats", async () => {
    const t = convexTest(schema, modules);
    const { locationId, lead } = await setup(t);
    const form = { slug: "a", name: "Ann Lee", email: "Ann@Example.com", interests: ["music"] };
    await t.mutation(api.volunteers.signup, form);
    await t.mutation(api.volunteers.signup, { ...form, availability: "Tuesdays" });
    // Bots that fill the hidden field are quietly ignored
    await t.mutation(api.volunteers.signup, { ...form, email: "bot@x.co", website: "spam" });
    const vols = await t.run((ctx) => ctx.db.query("volunteers").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "applied")).collect());
    expect(vols).toHaveLength(1);
    expect(vols[0]).toMatchObject({ email: "ann@example.com", availability: "Tuesdays", source: "website" });
    const notes = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", lead.userId)).collect());
    expect(notes).toHaveLength(1);
    await expect(t.mutation(api.volunteers.signup, { ...form, slug: "nope" })).rejects.toThrow(/couldn't find/);
  });

  it("requires a current cleared check to activate, and keeps hour totals in step", async () => {
    const t = convexTest(schema, modules);
    const { locationId, lead, aide, outsider } = await setup(t);
    const id = await lead.identity.mutation(api.volunteers.create, { locationId, name: "Bob", interests: [] });
    await expect(aide.identity.mutation(api.volunteers.create, { locationId, name: "X", interests: [] })).rejects.toThrow(/Only activities/);
    await expect(outsider.identity.mutation(api.volunteers.setStatus, { id, status: "active", today: TODAY })).rejects.toThrow();

    await expect(lead.identity.mutation(api.volunteers.setStatus, { id, status: "active", today: TODAY })).rejects.toThrow(/background check/);
    await expect(aide.identity.mutation(api.volunteers.logHours, { id, day: TODAY, minutes: 60, today: TODAY })).rejects.toThrow(/active volunteer/);
    // An expired check doesn't count
    await lead.identity.mutation(api.volunteers.updateCheck, { id, status: "cleared", clearedOn: "2024-01-01", expiresOn: "2025-01-01" });
    await expect(lead.identity.mutation(api.volunteers.setStatus, { id, status: "active", today: TODAY })).rejects.toThrow(/background check/);
    await lead.identity.mutation(api.volunteers.updateCheck, { id, status: "cleared", clearedOn: "2026-11-01", expiresOn: "2027-11-01" });
    await lead.identity.mutation(api.volunteers.setStatus, { id, status: "active", today: TODAY });

    // Any staff member can log hours
    await aide.identity.mutation(api.volunteers.logHours, { id, day: "2026-11-09", minutes: 90, activity: "Bingo", today: TODAY });
    await aide.identity.mutation(api.volunteers.logHours, { id, day: TODAY, minutes: 30, today: TODAY });
    let detail = await aide.identity.query(api.volunteers.detail, { id, today: TODAY });
    expect(detail?.volunteer).toMatchObject({ totalMinutes: 120, lastVisitOn: TODAY });
    expect(await outsider.identity.query(api.volunteers.detail, { id, today: TODAY })).toBeNull();
    expect(await aide.identity.query(api.volunteers.detail, { id: "not-an-id", today: TODAY })).toBeNull();

    const list = await aide.identity.query(api.volunteers.list, { locationId, today: TODAY, monthStart: "2026-11-01" });
    expect(list).toMatchObject({ monthMinutes: 120, needsCheck: 0, canManage: false });

    await expect(aide.identity.mutation(api.volunteers.removeHours, { hoursId: detail!.hours[0]._id })).rejects.toThrow(/Only activities/);
    await lead.identity.mutation(api.volunteers.removeHours, { hoursId: detail!.hours[0]._id });
    detail = await aide.identity.query(api.volunteers.detail, { id, today: TODAY });
    expect(detail?.volunteer).toMatchObject({ totalMinutes: 90, lastVisitOn: "2026-11-09" });

    // History is kept: someone with hours can't be deleted, and a failed check makes them inactive
    await expect(lead.identity.mutation(api.volunteers.remove, { id })).rejects.toThrow(/inactive instead/);
    await lead.identity.mutation(api.volunteers.updateCheck, { id, status: "failed" });
    detail = await aide.identity.query(api.volunteers.detail, { id, today: TODAY });
    expect(detail?.volunteer.status).toBe("inactive");
  });
});
