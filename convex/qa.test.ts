import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

type Role = "admin" | "nursing" | "front_desk" | "cna";

async function setup(role: Role = "admin") {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const staff = t.withIdentity({ subject: "staff", name: "Ann Admin" });
  await staff.mutation(api.users.updateCurrentUser, {});
  const userId = await t.run(async (ctx) => {
    const user = (await ctx.db.query("users").first())!;
    await ctx.db.patch(user._id, { role, locationId });
    return user._id;
  });
  return { t, staff, locationId, userId };
}

const incident = (date: string, type: "fall" | "medication_error" = "medication_error") => ({
  incidentType: type, severity: "low" as const, status: "open" as const, incidentDate: date, description: "x",
});

describe("quarterly incident review", () => {
  it("includes only the quarter's incidents and lets the administrator sign once", async () => {
    const { t, staff, locationId, userId } = await setup();
    await t.run(async (ctx) => {
      for (const d of ["2026-07-02", "2026-09-30", "2026-10-01"]) await ctx.db.insert("incidents", { ...incident(d), locationId, createdBy: userId });
    });
    const detail = await staff.query(api.qa.quarterDetail, { quarter: "2026-Q3" });
    expect(detail?.summary).toMatchObject({ total: 2, medicationErrors: 2 });
    await staff.mutation(api.qa.signReview, { quarter: "2026-Q3", findings: "Two late passes", correctiveActions: "Retrained" });
    const [review] = await t.run((ctx) => ctx.db.query("incident_reviews").collect());
    expect(review).toMatchObject({ quarter: "2026-Q3", totalIncidents: 2, medicationErrors: 2, signedByName: "Ann Admin" });
    await expect(staff.mutation(api.qa.signReview, { quarter: "2026-Q3", findings: "a", correctiveActions: "b" })).rejects.toThrow(/already signed/);
  });

  it("requires corrective actions and the administrator role", async () => {
    const admin = await setup();
    await expect(admin.staff.mutation(api.qa.signReview, { quarter: "2026-Q3", findings: "ok", correctiveActions: " " })).rejects.toThrow(/corrective actions/);
    const nurse = await setup("nursing");
    await expect(nurse.staff.mutation(api.qa.signReview, { quarter: "2026-Q3", findings: "ok", correctiveActions: "ok" })).rejects.toThrow(/administrator/);
  });
});

describe("QA committee meetings", () => {
  it("files the meeting under its quarter and requires a health care professional", async () => {
    const { t, staff } = await setup("nursing");
    const base = { meetingDate: "2026-08-14", administratorName: "Ann", healthProfessionalName: "Rita", topics: "Falls" };
    await expect(staff.mutation(api.qa.recordMeeting, { ...base, healthProfessionalName: "" })).rejects.toThrow(/health care professional/);
    await staff.mutation(api.qa.recordMeeting, base);
    const [m] = await t.run((ctx) => ctx.db.query("qa_meetings").collect());
    expect(m.quarter).toBe("2026-Q3");
  });
});

describe("grievances", () => {
  it("lets front desk log one, but resolving needs leadership and a resolution", async () => {
    const desk = await setup("front_desk");
    const id = await desk.staff.mutation(api.grievances.create, {
      filedByName: "Sue Daughter", filedByRelation: "family", receivedDate: "2026-10-20", category: "dining", description: "Cold meals",
    });
    await expect(desk.staff.mutation(api.grievances.updateStatus, { id, status: "resolved", resolution: "Fixed" })).rejects.toThrow(/leadership/);
    await desk.t.run(async (ctx) => {
      const u = (await ctx.db.query("users").first())!;
      await ctx.db.patch(u._id, { role: "admin" });
    });
    await expect(desk.staff.mutation(api.grievances.updateStatus, { id, status: "resolved" })).rejects.toThrow(/how the grievance was resolved/);
    await desk.staff.mutation(api.grievances.updateStatus, { id, status: "resolved", resolution: "Added tray warmers" });
    const [g] = (await desk.staff.query(api.grievances.list, {}))!;
    expect(g).toMatchObject({ status: "resolved", resolution: "Added tray warmers", overdue: false });
  });
});
