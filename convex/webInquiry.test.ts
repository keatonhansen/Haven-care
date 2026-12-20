import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import {
  communityTimeZone, formatTourTime, splitName, tourSlots, validateInquiry, zonedToUtcIso,
} from "./webInquiryLogic";

describe("website tour rules", () => {
  it("converts community wall-clock times to UTC across daylight saving", () => {
    expect(zonedToUtcIso("2026-07-15", "10:00", "America/Denver")).toBe("2026-07-15T16:00:00.000Z");
    expect(zonedToUtcIso("2026-12-15", "10:00", "America/Denver")).toBe("2026-12-15T17:00:00.000Z");
    // Arizona stays on standard time all year
    expect(zonedToUtcIso("2026-07-15", "10:00", communityTimeZone("gilbert"))).toBe("2026-07-15T17:00:00.000Z");
    expect(formatTourTime("2026-07-15T16:00:00.000Z", "America/Denver")).toBe("Wednesday, July 15 at 10:00 AM");
  });

  it("offers two weeks of times, skipping Sundays, booked times and anything too soon", () => {
    // Saturday 2026-11-14, 8 PM in Denver
    const now = Date.parse("2026-11-15T03:00:00.000Z");
    const days = tourSlots(now, "America/Denver", new Set(["2026-11-16T17:00:00.000Z"]));
    expect(days[0].day).toBe("2026-11-16"); // Sunday the 15th is skipped
    expect(days.some((d) => d.day === "2026-11-22")).toBe(false);
    expect(days[0].slots.map((s) => s.time)).toEqual(["11:00", "13:00", "14:00", "15:00"]);
    // Sunday 10:30 PM: Monday 10 AM is under 12 hours away, so the first time is 11 AM
    const close = tourSlots(Date.parse("2026-11-16T05:30:00.000Z"), "America/Denver", new Set());
    expect(close[0].day).toBe("2026-11-16");
    expect(close[0].slots[0].time).toBe("11:00");
  });

  it("validates the form", () => {
    const base = { kind: "question" as const, name: "Jane Smith", email: "jane@example.com", relationship: "self" as const, message: "Hi" };
    expect(validateInquiry(base)).toBeNull();
    expect(validateInquiry({ ...base, email: "nope" })).toMatch(/email/);
    expect(validateInquiry({ ...base, message: " " })).toMatch(/question/);
    expect(validateInquiry({ ...base, relationship: "family" })).toMatch(/moving in/);
    expect(validateInquiry({ ...base, kind: "tour", message: undefined })).toMatch(/tour time/);
    expect(validateInquiry({ ...base, phone: "12" })).toMatch(/phone/);
    expect(validateInquiry({ ...base, careLevel: "Spa" })).toMatch(/care/);
    expect(splitName("  Mary Ann  Lee ")).toEqual({ firstName: "Mary", lastName: "Ann Lee" });
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "st_george", isActive: true, address: "782 S 1450 E" }));
  const sales = t.withIdentity({ subject: "rep", name: "Rep", email: "rep@example.com" });
  await sales.mutation(api.users.updateCurrentUser, {});
  const me = await sales.query(api.users.getCurrentUser, {});
  await t.run((ctx) => ctx.db.patch(me!._id, { role: "sales", locationId }));
  return { locationId, repId: me!._id };
}

describe("website inquiry submission", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-11T18:00:00.000Z")); });
  afterEach(() => { vi.useRealTimers(); });

  it("books a tour as a website lead, blocks double-booking and alerts sales", async () => {
    const t = convexTest(schema, modules);
    const { repId } = await setup(t);
    const times = await t.query(api.webInquiry.tourTimes, { slug: "st_george", nowMs: Date.now() });
    const start = times!.days[0].slots[0].start;
    const res = await t.mutation(api.webInquiry.submit, {
      slug: "st_george", kind: "tour", name: "Jane Smith", email: "Jane@Example.com", relationship: "family",
      residentName: "Robert Smith", careLevel: "Memory Care", tourStart: start,
    });
    expect(res.tourLabel).toMatch(/AM|PM/);
    const lead = await t.run(async (ctx) => (await ctx.db.query("leads").collect())[0]);
    expect(lead).toMatchObject({ firstName: "Robert", lastName: "Smith", stage: "tour", source: "website", poaEmail: "jane@example.com", assignedTo: repId });
    const appt = await t.run(async (ctx) => (await ctx.db.query("appointments").collect())[0]);
    expect(appt).toMatchObject({ type: "tour", startTime: start, leadId: lead._id, bookedOnline: true });
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notes).toHaveLength(1);

    const after = await t.query(api.webInquiry.tourTimes, { slug: "st_george", nowMs: Date.now() });
    expect(after!.days.flatMap((d) => d.slots).some((s) => s.start === start)).toBe(false);
    await expect(t.mutation(api.webInquiry.submit, {
      slug: "st_george", kind: "tour", name: "Ann Lee", email: "ann@example.com", relationship: "self", tourStart: start,
    })).rejects.toThrow(/booked/);
  });

  it("keeps a question and later tour as one lead, ignores bots and rate-limits by email", async () => {
    const t = convexTest(schema, modules);
    await setup(t);
    const q = { slug: "st_george", kind: "question" as const, name: "Ann Lee", email: "ann@example.com", relationship: "self" as const, message: "Pets?" };
    await t.mutation(api.webInquiry.submit, q);
    const times = await t.query(api.webInquiry.tourTimes, { slug: "st_george", nowMs: Date.now() });
    await t.mutation(api.webInquiry.submit, { ...q, kind: "tour", message: undefined, tourStart: times!.days[1].slots[0].start });
    const leads = await t.run((ctx) => ctx.db.query("leads").collect());
    expect(leads).toHaveLength(1);
    expect(leads[0].stage).toBe("tour");

    await t.mutation(api.webInquiry.submit, { ...q, email: "bot@example.com", website: "spam.biz" });
    expect(await t.run((ctx) => ctx.db.query("leads").collect())).toHaveLength(1);

    await t.mutation(api.webInquiry.submit, q);
    await expect(t.mutation(api.webInquiry.submit, q)).rejects.toThrow(/call us/);
  });

  it("rejects times that aren't offered and unknown communities", async () => {
    const t = convexTest(schema, modules);
    await setup(t);
    await expect(t.mutation(api.webInquiry.submit, {
      slug: "st_george", kind: "tour", name: "Ann", email: "a@example.com", relationship: "self", tourStart: "2026-11-11T19:00:00.000Z",
    })).rejects.toThrow(/available/);
    await expect(t.mutation(api.webInquiry.submit, {
      slug: "nowhere", kind: "question", name: "Ann", email: "a@example.com", relationship: "self", message: "Hi",
    })).rejects.toThrow(/community/);
  });
});
