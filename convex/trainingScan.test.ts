import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";
import { normalizeTraining, trainingProblem } from "./trainingScanLogic";

describe("reading a training sheet", () => {
  it("keeps only real subjects for the kind, valid hours, and one entry per name", () => {
    const t = normalizeTraining({
      kind: "inservice", title: " Fall  prevention ", date: "3/4/2026", hours: "1.5", trainerName: "Nina Nurse",
      topics: ["first_aid", "made_up", "first_aid"], competencies: ["safety"], attendees: ["Jane Doe", "jane doe", "", "Mark Lee"],
    });
    expect(t).toMatchObject({ kind: "inservice", title: "Fall prevention", date: "2026-03-04", hours: 1.5, topics: ["first_aid"], competencies: [] });
    expect(t.names).toEqual(["Jane Doe", "Mark Lee"]);
    expect(normalizeTraining({ kind: "party", hours: 99 })).toMatchObject({ kind: undefined, hours: undefined, names: [] });
  });

  it("explains what's missing before a record can be saved", () => {
    const base = { kind: "inservice" as const, title: "Fire drill", date: "2026-03-04", trainerName: "Nina", itemCount: 1, attendeeCount: 3 };
    expect(trainingProblem(base)).toBeNull();
    expect(trainingProblem({ ...base, date: "2026-02-30" })).toMatch(/date/);
    expect(trainingProblem({ ...base, itemCount: 0 })).toMatch(/covered/);
    expect(trainingProblem({ ...base, attendeeCount: 0 })).toMatch(/at least one/);
    expect(trainingProblem({ ...base, kind: "one_on_one" })).toMatch(/hours/);
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "Lehi", slug: "lehi" }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "Murray", slug: "murray" }));
  const asUser = async (subject: string, name: string, role: "admin" | "cna" | "front_desk" | "clinical", loc: Id<"locations"> = locationId) => {
    const who = t.withIdentity({ subject, name });
    await who.mutation(api.users.updateCurrentUser, {});
    const me = await who.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch("users", me!._id, { role, locationId: loc, name }));
    return { who, id: me!._id };
  };
  const admin = await asUser("admin", "Ann Admin", "admin");
  const jane = await asUser("jane", "Jane Doe", "cna");
  const mark = await asUser("mark", "Mark Lee", "cna");
  const desk = await asUser("desk", "Dee Desk", "front_desk");
  const away = await asUser("away", "Ali Away", "cna", otherLocation);
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"], { type: "application/pdf" })));
  const id = await t.run((ctx) => ctx.db.insert("scan_inbox", {
    locationId, storageId, fileName: "sign-in.pdf", mimeType: "application/pdf", status: "reading",
    uploadedBy: admin.id, uploadedByName: "Ann Admin", uploadedAt: new Date().toISOString(), startedAt: new Date().toISOString(),
  }));
  await t.mutation(internal.scanInbox.saveResult, {
    id,
    result: {
      ok: true,
      raw: JSON.stringify({
        target: "training:sheet", personKind: "staff",
        training: { kind: "inservice", title: "Fall prevention", date: "2026-03-04", trainerName: "Nina Nurse", topics: ["accident_prevention"], attendees: ["DOE, JANE", "Mark Lee", "Someone Else"] },
      }),
    },
  });
  const record = {
    id, kind: "inservice" as const, title: "Fall prevention", date: "2026-03-04", trainerName: "Nina Nurse",
    topics: ["accident_prevention"], competencies: [], orientationItems: [], supervisorSign: true,
  };
  return { t, id, storageId, admin, jane, mark, desk, away, record };
}

describe("recording training from a scan", () => {
  it("matches each name on the sheet to staff and skips names it can't place", async () => {
    const { t, id, jane, mark } = await setup();
    const row = await t.run((ctx) => ctx.db.get("scan_inbox", id));
    expect(row?.status).toBe("ready");
    expect(row?.training?.attendees).toEqual([
      { written: "DOE, JANE", userId: jane.id },
      { written: "Mark Lee", userId: mark.id },
      { written: "Someone Else" },
    ]);
  });

  it("records one session with a line for every confirmed person and keeps the scan with it", async () => {
    const { t, id, storageId, admin, jane, mark, record } = await setup();
    const res = await admin.who.mutation(api.trainingScan.recordFromScan, { ...record, attendeeIds: [jane.id, mark.id, jane.id] });
    expect(res.attendees).toBe(2);
    const sessions = await t.run((ctx) => ctx.db.query("training_sessions").collect());
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ storageId, fileName: "sign-in.pdf", topics: ["accident_prevention"] });
    const lines = await t.run((ctx) => ctx.db.query("training_attendees").collect());
    expect(lines.map((l) => l.userId).sort()).toEqual([jane.id, mark.id].sort());
    expect(lines.every((l) => l.supervisorSignedAt)).toBe(true);
    const row = await t.run((ctx) => ctx.db.get("scan_inbox", id));
    expect(row).toMatchObject({ status: "filed", filedTarget: "training:sheet", filedSessionId: sessions[0]._id });
    await expect(admin.who.mutation(api.trainingScan.recordFromScan, { ...record, attendeeIds: [jane.id] })).rejects.toThrow(/Already recorded/);
  });

  it("only lets training managers record it, and only for staff at that community", async () => {
    const { desk, admin, jane, away, record } = await setup();
    await expect(desk.who.mutation(api.trainingScan.recordFromScan, { ...record, attendeeIds: [jane.id] })).rejects.toThrow(/record training/);
    await expect(admin.who.mutation(api.trainingScan.recordFromScan, { ...record, attendeeIds: [away.id] })).rejects.toThrow(/another community/);
    await expect(admin.who.mutation(api.trainingScan.recordFromScan, { ...record, attendeeIds: [] })).rejects.toThrow(/at least one/);
  });

  it("won't file a training sheet into one person's record", async () => {
    const { id, admin, jane } = await setup();
    await expect(admin.who.mutation(api.scanInbox.file, { id, target: "training:sheet", userId: jane.id })).rejects.toThrow(/Record training/);
  });

  it("shows the sheet to clinical managers but keeps other staff paperwork hidden from them", async () => {
    const { t, id } = await setup();
    const clin = t.withIdentity({ subject: "clin", name: "Cal Clinical" });
    await clin.mutation(api.users.updateCurrentUser, {});
    const me = await clin.query(api.users.getCurrentUser, {});
    const locationId = (await t.run((ctx) => ctx.db.get("scan_inbox", id)))!.locationId;
    await t.run((ctx) => ctx.db.patch("users", me!._id, { role: "clinical", locationId, name: "Cal Clinical" }));
    const list = await clin.query(api.scanInbox.list, {});
    const row = list?.rows.find((r) => r._id === id);
    expect(list?.canRecordTraining).toBe(true);
    expect(row?.restricted).toBe(false);
    expect(row?.training?.attendees).toHaveLength(3);
  });
});
