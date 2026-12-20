import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { carryForward, grievanceCategory, isConcernOverdue, validateConcern, validateMinutes, validateResponse } from "./councilLogic";

describe("council rules", () => {
  it("validates concerns, minutes and responses", () => {
    expect(validateConcern({ concern: " ", category: "care" })).toMatch(/Describe/);
    expect(validateConcern({ concern: "Cold food", category: "nope" })).toMatch(/category/);
    expect(validateConcern({ concern: "Cold food", category: "dining", dueDate: "11/20" })).toMatch(/due date/);
    expect(validateConcern({ concern: "Cold food", category: "dining", dueDate: "2026-11-20" })).toBeNull();
    expect(validateMinutes({ meetingDate: "2026-11-12", today: "2026-11-11", attendeeCount: 3 })).toMatch(/on or after/);
    expect(validateMinutes({ meetingDate: "2026-11-11", today: "2026-11-11", attendeeCount: 0 })).toMatch(/attendee/);
    expect(validateMinutes({ meetingDate: "2026-11-11", today: "2026-11-11", attendeeCount: 0, otherAttendees: "Director" })).toBeNull();
    expect(validateResponse({ status: "resolved" })).toMatch(/response/);
    expect(validateResponse({ status: "in_progress" })).toBeNull();
  });

  it("flags overdue and carries unresolved concerns forward", () => {
    expect(isConcernOverdue({ status: "open", dueDate: "2026-11-10" }, "2026-11-11")).toBe(true);
    expect(isConcernOverdue({ status: "resolved", dueDate: "2026-11-10" }, "2026-11-11")).toBe(false);
    expect(isConcernOverdue({ status: "open" }, "2026-11-11")).toBe(false);
    const rows = [
      { meetingId: "m2", meetingDate: "2026-10-01", status: "open" as const },
      { meetingId: "m1", meetingDate: "2026-09-01", status: "in_progress" as const },
      { meetingId: "m1", meetingDate: "2026-09-01", status: "resolved" as const },
      { meetingId: "m3", meetingDate: "2026-11-01", status: "open" as const },
      { meetingId: "m4", meetingDate: "2026-12-01", status: "open" as const },
    ];
    expect(carryForward(rows, { _id: "m3", meetingDate: "2026-11-01" }).map((r) => r.meetingId)).toEqual(["m1", "m2"]);
    expect(grievanceCategory("activities")).toBe("other");
    expect(grievanceCategory("dining")).toBe("dining");
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "admin" | "cna" | "activities", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const admin = await make("admin", "admin", locationId);
  const aide = await make("aide", "cna", locationId);
  const director = await make("dir", "activities", locationId);
  const outsider = await make("out", "admin", otherLocation);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId, createdBy: admin.id }));
  return { locationId, admin, aide, director, outsider, leadId };
}

describe("council meetings", () => {
  it("schedules, records minutes, and carries open concerns forward", async () => {
    const t = convexTest(schema, modules);
    const { locationId, admin, aide, director, outsider, leadId } = await setup(t);

    await expect(aide.identity.mutation(api.council.schedule, { locationId, meetingDate: "2026-10-01" })).rejects.toThrow(/role/);
    const first = await director.identity.mutation(api.council.schedule, { locationId, meetingDate: "2026-10-01", startTime: "14:00" });
    const c1 = await director.identity.mutation(api.council.addConcern, {
      meetingId: first, concern: "Dinner is served cold", category: "dining", raisedByName: "Jane Doe", ownerId: aide.id, dueDate: "2026-10-15",
    });
    await director.identity.mutation(api.council.addConcern, { meetingId: first, concern: "More outings", category: "activities" });
    await expect(director.identity.mutation(api.council.addConcern, { meetingId: first, concern: "x", category: "care", ownerId: outsider.id }))
      .rejects.toThrow(/staff member/);
    await expect(director.identity.mutation(api.council.recordMinutes, { id: first, today: "2026-09-30", attendeeLeadIds: [leadId] }))
      .rejects.toThrow(/on or after/);
    await director.identity.mutation(api.council.recordMinutes, { id: first, today: "2026-10-01", attendeeLeadIds: [leadId], minutes: "Discussed meals." });

    // The owner (a CNA) can answer but not reassign.
    await expect(aide.identity.mutation(api.council.updateConcern, { id: c1, status: "resolved", ownerId: aide.id, dueDate: "2026-10-15" }))
      .rejects.toThrow(/response/);
    await expect(aide.identity.mutation(api.council.updateConcern, { id: c1, status: "in_progress", ownerId: admin.id, dueDate: "2026-10-15" }))
      .rejects.toThrow(/owner or due date/);
    await aide.identity.mutation(api.council.updateConcern, { id: c1, status: "resolved", ownerId: aide.id, dueDate: "2026-10-15", response: "Plates now warmed." });

    const second = await director.identity.mutation(api.council.schedule, { locationId, meetingDate: "2026-11-05" });
    const view = await director.identity.query(api.council.meeting, { id: second });
    expect(view!.oldBusiness.map((c) => c.concern)).toEqual(["More outings"]);
    expect(await outsider.identity.query(api.council.meeting, { id: second })).toBeNull();
    expect(await director.identity.query(api.council.meeting, { id: "bogus" })).toBeNull();

    const board = await aide.identity.query(api.council.board, { locationId });
    expect(board!.openConcerns).toHaveLength(1);
    expect(board!.canManage).toBe(false);
  });

  it("turns a concern into a grievance and a task once each", async () => {
    const t = convexTest(schema, modules);
    const { locationId, admin, aide } = await setup(t);
    const meetingId = await admin.identity.mutation(api.council.schedule, { locationId, meetingDate: "2026-11-01" });
    const id = await admin.identity.mutation(api.council.addConcern, {
      meetingId, concern: "Call lights slow at night", category: "activities", ownerId: aide.id, dueDate: "2026-11-20",
    });
    const grievanceId = await admin.identity.mutation(api.council.toGrievance, { id });
    await expect(admin.identity.mutation(api.council.toGrievance, { id })).rejects.toThrow(/already/);
    const taskId = await admin.identity.mutation(api.council.toTask, { id });
    await expect(aide.identity.mutation(api.council.toTask, { id })).rejects.toThrow(/role/);
    const [g, task] = await t.run(async (ctx) => [await ctx.db.get(grievanceId), await ctx.db.get(taskId)] as const);
    expect(g!.category).toBe("other");
    expect(g!.receivedDate).toBe("2026-11-01");
    expect(task!.assignedTo).toBe(aide.id);
    expect(task!.dueDate).toBe("2026-11-20");

    await expect(aide.identity.mutation(api.council.remove, { id: meetingId })).rejects.toThrow();
    await admin.identity.mutation(api.council.remove, { id: meetingId });
    const left = await t.run((ctx) => ctx.db.query("council_concerns").collect());
    expect(left).toHaveLength(0);
  });
});
