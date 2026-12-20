import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { shiftIso, validateVisitTimes, visitState } from "./outsideVisitLogic";

const START = "2026-12-01T17:00:00.000Z";
const END = "2026-12-01T18:00:00.000Z";

describe("outside visit rules", () => {
  it("validates visit times", () => {
    expect(validateVisitTimes("nope", END)).toMatch(/valid/);
    expect(validateVisitTimes(END, START)).toMatch(/after/);
    expect(validateVisitTimes(START, "2026-12-02T08:00:00.000Z")).toMatch(/12 hours/);
    expect(validateVisitTimes(START, END)).toBeNull();
  });

  it("moves a pickup with the visit", () => {
    expect(shiftIso("2026-12-01T16:30:00.000Z", START, "2026-12-03T15:00:00.000Z")).toBe("2026-12-03T14:30:00.000Z");
  });

  it("asks for an outcome once a scheduled visit has ended", () => {
    expect(visitState("scheduled", END, "2026-12-01T12:00:00.000Z")).toBe("upcoming");
    expect(visitState("scheduled", END, "2026-12-01T19:00:00.000Z")).toBe("needs_outcome");
    expect(visitState("no_show", END, "2026-12-01T19:00:00.000Z")).toBe("no_show");
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const makeStaff = async (subject: string, loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role: "cna", locationId: loc }));
    return { identity, id: me!._id };
  };
  const aide = await makeStaff("aide", locationId);
  const outsider = await makeStaff("outsider", otherLocation);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Ada", lastName: "Lane", stage: "moved_in", locationId, createdBy: aide.id }),
  );
  return { aide, outsider, leadId, locationId };
}

const visit = { type: "dental" as const, providerName: "Dr. Smile", location: "12 Main St", startTime: START, endTime: END };

describe("outside visits", () => {
  it("books a visit with a ride 30 minutes before", async () => {
    const t = convexTest(schema, modules);
    const { aide, leadId, locationId } = await setup(t);
    const id = await aide.identity.mutation(api.outsideVisits.schedule, { leadId, ...visit, ride: { escortNeeded: false, wheelchairVan: true } });
    const ride = await t.run(async (ctx) => (await ctx.db.query("rides").collect())[0]);
    expect(ride).toMatchObject({ appointmentId: id, pickupTime: "2026-12-01T16:30:00.000Z", returnTime: END, destination: "12 Main St", purpose: "medical", wheelchairVan: true });
    const data = await aide.identity.query(api.outsideVisits.range, { locationId, start: "2026-11-29T00:00:00.000Z", end: "2027-01-05T00:00:00.000Z" });
    expect(data!.visits).toHaveLength(1);
    expect(data!.visits[0]).toMatchObject({ title: "Dental visit: Dr. Smile", residentName: "Ada Lane", ride: { status: "scheduled" } });
  });

  it("moves the ride when the visit is rescheduled", async () => {
    const t = convexTest(schema, modules);
    const { aide, leadId } = await setup(t);
    const id = await aide.identity.mutation(api.outsideVisits.schedule, { leadId, ...visit, ride: { escortNeeded: false, wheelchairVan: false } });
    const r = await aide.identity.mutation(api.outsideVisits.update, { id, ...visit, startTime: "2026-12-02T17:00:00.000Z", endTime: "2026-12-02T18:30:00.000Z" });
    expect(r.rideMoved).toBe(true);
    const ride = await t.run(async (ctx) => (await ctx.db.query("rides").collect())[0]);
    expect(ride.pickupTime).toBe("2026-12-02T16:30:00.000Z");
    expect(ride.returnTime).toBe("2026-12-02T18:30:00.000Z");
  });

  it("cancels the ride when the visit is cancelled, and keeps follow-ups only for completed visits", async () => {
    const t = convexTest(schema, modules);
    const { aide, leadId } = await setup(t);
    const id = await aide.identity.mutation(api.outsideVisits.schedule, { leadId, ...visit, ride: { escortNeeded: false, wheelchairVan: false } });
    await expect(aide.identity.mutation(api.outsideVisits.recordOutcome, { id, outcome: "cancelled", followUpOn: "2027-01-01" })).rejects.toThrow(/completed/);
    const r = await aide.identity.mutation(api.outsideVisits.recordOutcome, { id, outcome: "cancelled" });
    expect(r.rideCancelled).toBe(true);
    const ride = await t.run(async (ctx) => (await ctx.db.query("rides").collect())[0]);
    expect(ride.status).toBe("cancelled");
    await expect(aide.identity.mutation(api.outsideVisits.update, { id, ...visit })).rejects.toThrow(/upcoming/);
  });

  it("records a completed visit with a follow-up date", async () => {
    const t = convexTest(schema, modules);
    const { aide, leadId } = await setup(t);
    const id = await aide.identity.mutation(api.outsideVisits.schedule, { leadId, ...visit });
    await expect(aide.identity.mutation(api.outsideVisits.recordOutcome, { id, outcome: "completed", followUpOn: "2026-11-01" })).rejects.toThrow(/after/);
    await aide.identity.mutation(api.outsideVisits.recordOutcome, { id, outcome: "completed", visitSummary: "Two cavities", followUpOn: "2027-03-01" });
    const list = await aide.identity.query(api.outsideVisits.forResident, { leadId });
    expect(list![0]).toMatchObject({ status: "completed", visitSummary: "Two cavities", followUpOn: "2027-03-01", outcomeByName: "aide" });
  });

  it("blocks staff at another community", async () => {
    const t = convexTest(schema, modules);
    const { outsider, leadId } = await setup(t);
    await expect(outsider.identity.mutation(api.outsideVisits.schedule, { leadId, ...visit })).rejects.toThrow(/another community|isn't in your community/);
    expect(await outsider.identity.query(api.outsideVisits.forResident, { leadId })).toBeNull();
  });
});
