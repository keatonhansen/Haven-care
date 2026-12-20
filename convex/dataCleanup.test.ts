import { staffTest as convexTest } from "./staff.testkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const sg = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
  const boss = t.withIdentity({ subject: "boss", name: "Boss" });
  const nurse = t.withIdentity({ subject: "nurse", name: "Nina" });
  await boss.mutation(api.users.updateCurrentUser, {});
  await nurse.mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const bossId = users.find((u) => u.name === "Boss")!._id;
    await ctx.db.patch(bossId, { role: "corporate" });
    await ctx.db.patch(users.find((u) => u.name === "Nina")!._id, { role: "nursing", locationId: sg });
    const kaye = await ctx.db.insert("leads", { firstName: "Kaye", lastName: "Adams", stage: "moved_in", locationId: sg, createdBy: bossId });
    const tester = await ctx.db.insert("leads", {
      firstName: "Lois", lastName: "Carlson", stage: "moved_in", locationId: sg, createdBy: bossId, unitNumber: "A1",
      notes: "TEST RESIDENT RES-1090 (synthetic data).",
    });
    const orphanRoom = await ctx.db.insert("rooms", { roomNumber: "127", roomType: "studio", status: "occupied", notes: "Kaye Adams", locationId: sg });
    const emptyRoom = await ctx.db.insert("rooms", { roomNumber: "101", roomType: "studio", status: "occupied", locationId: sg });
    const testRoom = await ctx.db.insert("rooms", { roomNumber: "A1", roomType: "private", status: "occupied", currentLeadId: tester, locationId: sg });
    // A spread of chart records for the test resident, including nested ones
    const med = await ctx.db.insert("medications", {
      leadId: tester, name: "Aspirin", dose: "81mg", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"], isActive: true,
    });
    await ctx.db.insert("med_administrations", { medicationId: med, leadId: tester, date: "2026-10-01", timeWindow: "morning", status: "given" });
    await ctx.db.insert("documents", { leadId: tester, docType: "admission", status: "sent" });
    await ctx.db.insert("family_messages", { leadId: tester, senderType: "family", senderName: "Son", body: "Hi" });
    await ctx.db.insert("tasks", { title: "Follow up", status: "todo", priority: "normal", leadId: tester, createdBy: bossId });
    return { kaye, tester, orphanRoom, emptyRoom, testRoom };
  });
  return { t, boss, nurse, ...ids };
}

describe("data cleanup", () => {
  afterEach(() => vi.useRealTimers());

  it("flags unlinked apartments and suggests the resident named in the notes", async () => {
    const { boss, kaye, orphanRoom } = await setup();
    const issues = (await boss.query(api.dataHealth.listIssues, { today: "2026-10-26" }))!;
    const room = issues.find((i) => i.id === `room_no_resident:${orphanRoom}`);
    expect(room?.suggestion?.leadId).toBe(kaye);
    expect(issues.some((i) => i.id === `resident_no_room:${kaye}`)).toBe(true);
    expect(issues.filter((i) => i.kind === "room_no_resident")).toHaveLength(2);
  });

  it("links a resident and marks an empty apartment vacant", async () => {
    const { t, nurse, boss, kaye, orphanRoom, emptyRoom } = await setup();
    await nurse.mutation(api.dataCleanup.linkResident, { roomId: orphanRoom, leadId: kaye });
    await nurse.mutation(api.dataCleanup.markVacant, { roomId: emptyRoom });
    const [room, empty, lead] = await t.run(async (ctx) => [await ctx.db.get(orphanRoom), await ctx.db.get(emptyRoom), await ctx.db.get(kaye)] as const);
    expect(room?.currentLeadId).toBe(kaye);
    expect(room?.notes).toBeUndefined();
    expect(lead?.unitNumber).toBe("127");
    expect(empty?.status).toBe("available");
    const issues = (await boss.query(api.dataHealth.listIssues, { today: "2026-10-26" }))!;
    expect(issues.some((i) => i.kind === "room_no_resident" || i.kind === "resident_no_room")).toBe(false);
  });

  it("won't link a resident who already has an apartment", async () => {
    const { nurse, tester, orphanRoom } = await setup();
    await expect(nurse.mutation(api.dataCleanup.linkResident, { roomId: orphanRoom, leadId: tester })).rejects.toThrow(/already in Apt A1/);
  });

  it("only lets administrators remove residents, and only with DELETE typed", async () => {
    const { nurse, boss, tester } = await setup();
    await expect(nurse.mutation(api.dataCleanup.removeResidents, { leadIds: [tester], confirmText: "DELETE" })).rejects.toThrow();
    await expect(boss.mutation(api.dataCleanup.removeResidents, { leadIds: [tester], confirmText: "yes" })).rejects.toThrow();
  });

  it("removes a test resident with every record and frees their apartment", async () => {
    vi.useFakeTimers();
    const { t, boss, tester, kaye, testRoom } = await setup();
    const options = await boss.query(api.dataCleanup.cleanupOptions, {});
    expect(options?.testCandidates.map((c) => c._id)).toEqual([tester]);

    expect(await boss.mutation(api.dataCleanup.removeResidents, { leadIds: [tester], confirmText: "delete" })).toBe(1);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const left = await t.run(async (ctx) => ({
      lead: await ctx.db.get(tester),
      kaye: await ctx.db.get(kaye),
      room: await ctx.db.get(testRoom),
      meds: (await ctx.db.query("medications").collect()).length,
      admins: (await ctx.db.query("med_administrations").collect()).length,
      docs: (await ctx.db.query("documents").collect()).length,
      family: (await ctx.db.query("family_messages").collect()).length,
      tasks: (await ctx.db.query("tasks").collect()).length,
      queue: (await ctx.db.query("resident_removals").collect()).length,
      audit: (await ctx.db.query("audit_logs").collect()).length,
    }));
    expect(left.lead).toBeNull();
    expect(left.kaye).not.toBeNull();
    expect(left.room?.status).toBe("available");
    expect(left.room?.currentLeadId).toBeUndefined();
    expect([left.meds, left.admins, left.docs, left.family, left.tasks, left.queue]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(left.audit).toBeGreaterThan(0);
  });
});
