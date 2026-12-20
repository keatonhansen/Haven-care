import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { assignProblem, defaultDueDate, isDepartmentKind, pickMaintenanceDirector } from "./quickAssignLogic";

describe("quick assign rules", () => {
  it("needs a title, and a resident for tasks and care items", () => {
    expect(assignProblem({ kind: "task", title: " ", hasResident: true })).toMatch(/needs doing/);
    expect(assignProblem({ kind: "care", title: "Shower", hasResident: false })).toMatch(/resident/);
    expect(assignProblem({ kind: "tv_mount", title: "Mount TV", hasResident: false })).toBeNull();
    expect(assignProblem({ kind: "task", title: "Walk", hasResident: true, dueDate: "12/20" })).toMatch(/date/);
  });

  it("sets department due dates by priority", () => {
    expect(defaultDueDate("2026-12-30", "urgent")).toBe("2026-12-30");
    expect(defaultDueDate("2026-12-30", "normal")).toBe("2027-01-01");
    expect(defaultDueDate("2026-12-30", "low")).toBe("2027-01-04");
    expect(isDepartmentKind("laundry")).toBe(true);
    expect(isDepartmentKind("care")).toBe(false);
  });

  it("routes to the maintenance director, then any maintenance staff", () => {
    const tech = { _id: "1", role: "maintenance", title: "Technician" };
    const director = { _id: "2", role: "maintenance", title: "Maintenance Director" };
    const off = { _id: "3", role: "maintenance", title: "Director", isActive: false };
    expect(pickMaintenanceDirector([tech, director, off])).toBe(director);
    expect(pickMaintenanceDirector([off, tech])).toBe(tech);
    expect(pickMaintenanceDirector([{ _id: "4", role: "nursing", title: "Director of Nursing" }])).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const home = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const other = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "nursing" | "cna" | "maintenance", loc: Id<"locations">, title?: string) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc, title }));
    return { identity, userId: me!._id };
  };
  const nurse = await make("nurse", "nursing", home);
  const cna = await make("cna", "cna", home);
  await make("tech", "maintenance", home, "Technician");
  const director = await make("director", "maintenance", home, "Maintenance Director");
  const awayCna = await make("away", "cna", other);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", unitNumber: "12", locationId: home, createdBy: nurse.userId }),
  );
  const awayLead = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Bob", lastName: "Roe", stage: "moved_in", locationId: other, createdBy: nurse.userId }),
  );
  return { home, nurse, cna, director, awayCna, leadId, awayLead };
}

const base = { priority: "normal" as const, today: "2026-12-17" };

describe("quick assign", () => {
  it("turns a department request into a tracked work order for the Maintenance Director", async () => {
    const t = convexTest(schema, modules);
    const { nurse, director, leadId } = await setup(t);

    const res = await nurse.identity.mutation(api.quickAssign.create, { ...base, kind: "tv_mount", title: "Mount TV on wall", leadId });
    expect(res).toMatchObject({ type: "work_order", assigneeName: "director" });

    const order = await t.run((ctx) => ctx.db.get(res.id as Id<"work_orders">));
    expect(order).toMatchObject({ orderType: "tv_mount", status: "open", assignedTo: director.userId, dueDate: "2026-12-19", unitNumber: "12" });

    const alerts = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", director.userId)).collect());
    expect(alerts.some((a) => a.workOrderId === res.id)).toBe(true);
    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(logs.some((l) => l.action === "quick_assign.work_order" && l.leadId === leadId)).toBe(true);
  });

  it("creates a task for the picked staff member and tells them", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, leadId } = await setup(t);

    await expect(nurse.identity.mutation(api.quickAssign.create, { ...base, kind: "care", title: "Evening shower" })).rejects.toThrow(/resident/);
    const res = await nurse.identity.mutation(api.quickAssign.create, { ...base, kind: "care", title: "Evening shower", leadId, assignedTo: cna.userId });
    expect(res.type).toBe("task");

    const task = await t.run((ctx) => ctx.db.get(res.id as Id<"tasks">));
    expect(task).toMatchObject({ title: "Care: Evening shower", assignedTo: cna.userId, leadId, status: "todo" });
    const alerts = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", cna.userId)).collect());
    expect(alerts).toHaveLength(1);
  });

  it("blocks other communities' residents and staff", async () => {
    const t = convexTest(schema, modules);
    const { nurse, awayCna, leadId, awayLead } = await setup(t);
    await expect(nurse.identity.mutation(api.quickAssign.create, { ...base, kind: "task", title: "Walk", leadId: awayLead })).rejects.toThrow(/another community/);
    await expect(nurse.identity.mutation(api.quickAssign.create, { ...base, kind: "task", title: "Walk", leadId, assignedTo: awayCna.userId })).rejects.toThrow(/this community/);
  });

  it("lists on-shift staff first in the picker", async () => {
    const t = convexTest(schema, modules);
    const { home, nurse, cna } = await setup(t);
    await t.run((ctx) => ctx.db.insert("time_punches", {
      userId: cna.userId, locationId: home, workDate: "2026-12-17", clockInAt: "2026-12-17T14:00:00.000Z", breaks: [], source: "self",
    }));
    const opts = await nurse.identity.query(api.quickAssign.options, { today: "2026-12-17" });
    expect(opts!.staff[0]).toMatchObject({ id: cna.userId, onShift: true });
    expect(opts!.maintenanceDirector?.name).toBe("director");
    expect(opts!.residents.map((r) => r.label)).toEqual(["Jane Doe"]);
  });
});
