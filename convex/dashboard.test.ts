import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { recordFamilyMessage } from "./familyThreads.ts";

const today = new Date().toISOString().slice(0, 10);

async function setup() {
  const t = convexTest(schema, modules);
  const [sg, lehi] = await t.run(async (ctx) => [
    await ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }),
    await ctx.db.insert("locations", { name: "Lehi", slug: "lehi", isActive: true }),
  ]);
  const boss = t.withIdentity({ subject: "boss", name: "Boss" });
  const nurse = t.withIdentity({ subject: "nurse", name: "Nina" });
  await boss.mutation(api.users.updateCurrentUser, {});
  await nurse.mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const bossId = users.find((u) => u.name === "Boss")!._id;
    const nurseId = users.find((u) => u.name === "Nina")!._id;
    await ctx.db.patch(bossId, { role: "corporate" });
    await ctx.db.patch(nurseId, { role: "nursing", locationId: sg });
    const lead = (firstName: string, stage: "moved_in" | "tour", locationId: typeof sg) =>
      ctx.db.insert("leads", { firstName, lastName: "Test", stage, locationId, createdBy: bossId });
    const ann = await lead("Ann", "moved_in", sg);
    const bob = await lead("Bob", "moved_in", lehi);
    await lead("Cy", "tour", sg);
    await ctx.db.insert("rooms", { roomNumber: "101", roomType: "private", status: "occupied", locationId: sg });
    await ctx.db.insert("rooms", { roomNumber: "102", roomType: "private", status: "available", locationId: sg });
    await ctx.db.insert("rooms", { roomNumber: "201", roomType: "private", status: "occupied", locationId: lehi });
    // Two scheduled doses for Ann, one already given; Bob's dose belongs to Lehi
    const annMed = await ctx.db.insert("medications", {
      leadId: ann, name: "Lisinopril", dose: "10mg", route: "oral", frequency: "BID", type: "scheduled",
      timeWindows: ["morning", "evening"], isActive: true,
    });
    await ctx.db.insert("medications", {
      leadId: ann, name: "Tylenol", dose: "500mg", route: "oral", frequency: "PRN", type: "prn", timeWindows: ["morning"], isActive: true,
    });
    await ctx.db.insert("medications", {
      leadId: bob, name: "Metformin", dose: "500mg", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"], isActive: true,
    });
    await ctx.db.insert("med_administrations", { medicationId: annMed, leadId: ann, date: today, timeWindow: "morning", status: "given" });
    // Open work orders: one for Ann, one facility-wide in Lehi, one finished
    await ctx.db.insert("work_orders", { leadId: ann, locationId: sg, orderType: "general", priority: "urgent", status: "open", description: "Sink", createdBy: bossId });
    await ctx.db.insert("work_orders", { locationId: lehi, orderType: "hvac", priority: "normal", status: "open", description: "AC", createdBy: bossId });
    await ctx.db.insert("work_orders", { leadId: ann, locationId: sg, orderType: "general", priority: "normal", status: "completed", description: "Done", createdBy: bossId });
    await ctx.db.insert("tasks", { title: "Overdue", status: "todo", priority: "urgent", dueDate: "2020-01-01", leadId: ann, createdBy: bossId });
    await ctx.db.insert("tasks", { title: "Finished", status: "done", priority: "urgent", dueDate: "2020-01-01", createdBy: bossId });
    await ctx.db.insert("documents", { leadId: ann, docType: "admission", status: "sent" });
    for (const [leadId, senderName, body] of [[ann, "Daughter", "Hi"], [bob, "Son", "Hello"]] as const) {
      const id = await ctx.db.insert("family_messages", { leadId, senderType: "family", senderName, body });
      await recordFamilyMessage(ctx, (await ctx.db.get(id))!);
    }
    return { ann, nurseId };
  });
  return { t, boss, nurse, ...ids };
}

describe("dashboard summary", () => {
  it("counts every community for corporate", async () => {
    const { boss } = await setup();
    const s = await boss.query(api.dashboard.getSummary, {});
    expect(s.currentResidents).toBe(2);
    expect(s.totalRooms).toBe(3);
    expect(s.stageCounts).toMatchObject({ moved_in: 2, tour: 1 });
    expect(s.activeLeads).toBe(1);
    expect(s.medPass.morning).toEqual({ scheduled: 2, done: 1, given: 1 });
    expect(s.medPass.evening).toEqual({ scheduled: 1, done: 0, given: 0 });
    expect(s.openWorkOrders).toBe(2);
    expect(s.urgentWorkOrders).toBe(1);
    expect(s.activeTasks).toBe(1);
    expect(s.overdueTasks).toBe(1);
    expect(s.pendingDocSignatures).toBe(1);
    expect(s.unreadFamilyMessages).toBe(2);
  });

  it("limits location staff to their own community", async () => {
    const { nurse } = await setup();
    const s = await nurse.query(api.dashboard.getSummary, {});
    expect(s.currentResidents).toBe(1);
    expect(s.totalRooms).toBe(2);
    expect(s.occupancyRate).toBe(50);
    expect(s.medPass.morning).toEqual({ scheduled: 1, done: 1, given: 1 });
    expect(s.medPass.evening.scheduled).toBe(1);
    expect(s.openWorkOrders).toBe(1);
    expect(s.unreadFamilyMessages).toBe(1);
  });

  it("lets corporate narrow to one community and remembers it", async () => {
    const { t, boss, nurse } = await setup();
    const sg = await t.run(async (ctx) => (await ctx.db.query("locations").collect()).find((l) => l.slug === "sg")!._id);
    const s = await boss.query(api.dashboard.getSummary, { locationId: sg });
    expect(s.currentResidents).toBe(1);
    expect(s.totalRooms).toBe(2);

    await boss.mutation(api.users.setHomeLocation, { locationId: sg });
    expect((await boss.query(api.users.getCurrentUser, {}))?.homeLocationId).toBe(sg);
    await boss.mutation(api.users.setHomeLocation, {});
    expect((await boss.query(api.users.getCurrentUser, {}))?.homeLocationId).toBeUndefined();
    // Location staff can't pick another community
    await expect(nurse.mutation(api.users.setHomeLocation, { locationId: sg })).rejects.toThrow();
  });

  it("shows nothing when location staff ask for another community", async () => {
    const { t, nurse } = await setup();
    const lehi = await t.run(async (ctx) => (await ctx.db.query("locations").collect()).find((l) => l.slug === "lehi")!._id);
    const s = await nurse.query(api.dashboard.getSummary, { locationId: lehi });
    expect(s.currentResidents).toBe(0);
    expect(s.totalRooms).toBe(0);
    // Their own community still works
    const own = await nurse.query(api.dashboard.getSummary, {});
    expect(own.currentResidents).toBe(1);
  });

  it("stops counting family messages once read", async () => {
    const { t, nurse, ann, nurseId } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("family_message_reads", { leadId: ann, readerType: "staff", readerId: nurseId, lastReadAt: new Date(Date.now() + 1000).toISOString() }),
    );
    const s = await nurse.query(api.dashboard.getSummary, {});
    expect(s.unreadFamilyMessages).toBe(0);
  });
});
