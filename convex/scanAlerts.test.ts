import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";
import { missingReason, pickAwaited } from "./scanAlertsLogic";

describe("matching rules", () => {
  it("picks the awaited document of the same type, or the only one when the type is unknown", () => {
    const waiting = [
      { _id: "a", target: "cert:tb_test", status: "waiting" },
      { _id: "b", target: "staff_file:i9", status: "waiting" },
    ];
    expect(pickAwaited(waiting, "staff_file:i9")?._id).toBe("b");
    expect(pickAwaited(waiting, "cert:cpr_first_aid")).toBeNull();
    expect(pickAwaited(waiting, undefined)).toBeNull();
    expect(pickAwaited([waiting[0]], undefined)?._id).toBe("a");
  });
  it("only calls a document missing when the record actually lacks it", () => {
    expect(missingReason({ kind: "cert", status: null })).toMatch(/None/);
    expect(missingReason({ kind: "cert", status: "expired" })).toMatch(/expired/);
    expect(missingReason({ kind: "cert", status: "current" })).toBeNull();
    expect(missingReason({ kind: "staff_file", count: 1 })).toBeNull();
    expect(missingReason({ kind: "resident_doc", required: true, status: "sent", hasFile: false })).toMatch(/missing/);
    expect(missingReason({ kind: "resident_doc", required: false, status: null, hasFile: false })).toBeNull();
    expect(missingReason({ kind: "resident_doc", required: true, status: "na", hasFile: false })).toBeNull();
    expect(missingReason({ kind: "resident_doc", required: true, status: "received", hasFile: true })).toBeNull();
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "Lehi", slug: "lehi" }));
  const asUser = async (subject: string, name: string, role: "admin" | "cna" | "front_desk") => {
    const who = t.withIdentity({ subject, name });
    await who.mutation(api.users.updateCurrentUser, {});
    const me = await who.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch("users", me!._id, { role, locationId, name }));
    return { who, id: me!._id };
  };
  const admin = await asUser("admin", "Ann Admin", "admin");
  const cna = await asUser("cna", "Jane Doe", "cna");
  const desk = await asUser("desk", "Dee Desk", "front_desk");
  const leadId = await t.run((ctx) => ctx.db.insert("leads", {
    firstName: "Earl", lastName: "Grey", stage: "moved_in", createdBy: admin.id, locationId,
  }));
  const addScan = async (raw: object, source: "fax" | "app" = "fax") => {
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"], { type: "application/pdf" })));
    const id = await t.run((ctx) => ctx.db.insert("scan_inbox", {
      locationId, storageId, fileName: "fax.pdf", mimeType: "application/pdf", status: "reading", source,
      uploadedByName: "Fax", uploadedAt: new Date().toISOString(), startedAt: new Date().toISOString(),
    }));
    await t.mutation(internal.scanInbox.saveResult, { id, result: { ok: true, raw: JSON.stringify(raw) } });
    return id;
  };
  const notificationsFor = (userId: Id<"users">) =>
    t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", userId)).collect());
  return { t, locationId, admin, cna, desk, leadId, addScan, notificationsFor };
}

describe("missing document alerts", () => {
  it("alerts when an awaited physician paperwork fax arrives, and closes it once filed", async () => {
    const { t, locationId, admin, desk, leadId, addScan, notificationsFor } = await setup();
    await desk.who.mutation(api.scanAlerts.addAwaited, {
      locationId, personKind: "resident", leadId, target: "resident_doc:physician_paperwork", fromWhom: "Dr. Patel",
    });
    await expect(desk.who.mutation(api.scanAlerts.addAwaited, {
      locationId, personKind: "resident", leadId, target: "resident_doc:physician_paperwork",
    })).rejects.toThrow(/Already waiting/);

    const scanId = await addScan({ personKind: "resident", personName: "Earl Grey", target: "resident_doc:physician_paperwork" });
    const alerts = await desk.who.query(api.scanAlerts.listOpen, {});
    expect(alerts).toHaveLength(1);
    expect(alerts?.[0]).toMatchObject({ kind: "awaited", personName: "Earl Grey", detail: "From Dr. Patel" });
    expect((await desk.who.query(api.scanAlerts.listAwaited, {}))?.[0].status).toBe("arrived");
    const notes = await notificationsFor(desk.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: "scan_arrived", leadId });
    expect(notes[0].body).toMatch(/Dr\. Patel.*fax/);

    await admin.who.mutation(api.scanInbox.file, { id: scanId, target: "resident_doc:physician_paperwork", leadId });
    expect(await desk.who.query(api.scanAlerts.listOpen, {})).toHaveLength(0);
    expect(await desk.who.query(api.scanAlerts.listAwaited, {})).toHaveLength(0);
    const doc = await t.run((ctx) => ctx.db.query("awaited_documents").first());
    expect(doc?.status).toBe("received");
  });

  it("alerts on a missing staff certification but only tells staff who manage personnel", async () => {
    const { admin, cna, desk, addScan, notificationsFor } = await setup();
    await addScan({ personKind: "staff", personName: "Jane Doe", target: "cert:tb_test" });
    expect(await admin.who.query(api.scanAlerts.listOpen, {})).toMatchObject([{ kind: "missing", label: "TB test", detail: "None on file" }]);
    expect(await desk.who.query(api.scanAlerts.listOpen, {})).toEqual([]);
    expect(await notificationsFor(admin.id)).toHaveLength(1);
    expect(await notificationsFor(desk.id)).toHaveLength(0);
    expect(await notificationsFor(cna.id)).toHaveLength(0);
  });

  it("stays quiet when the record already has a current copy", async () => {
    const { t, admin, cna, addScan } = await setup();
    await t.run((ctx) => ctx.db.insert("staff_certifications", {
      userId: cna.id, type: "tb_test", expiryDate: "2099-01-01", status: "current", updatedBy: admin.id,
    }));
    await addScan({ personKind: "staff", personName: "Jane Doe", target: "cert:tb_test" });
    expect(await admin.who.query(api.scanAlerts.listOpen, {})).toEqual([]);
  });

  it("puts an awaited document back to waiting when the matching scan is removed", async () => {
    const { locationId, admin, cna, addScan } = await setup();
    await admin.who.mutation(api.scanAlerts.addAwaited, { locationId, personKind: "staff", userId: cna.id, target: "cert:tb_test" });
    const scanId = await addScan({ personKind: "staff", personName: "Jane Doe", target: "cert:tb_test" });
    expect((await admin.who.query(api.scanAlerts.listAwaited, {}))?.[0].status).toBe("arrived");
    await admin.who.mutation(api.scanInbox.dismiss, { id: scanId });
    expect((await admin.who.query(api.scanAlerts.listAwaited, {}))?.[0].status).toBe("waiting");
    expect(await admin.who.query(api.scanAlerts.listOpen, {})).toEqual([]);
  });

  it("blocks front desk from tracking staff paperwork", async () => {
    const { locationId, desk, cna } = await setup();
    await expect(desk.who.mutation(api.scanAlerts.addAwaited, {
      locationId, personKind: "staff", userId: cna.id, target: "cert:tb_test",
    })).rejects.toThrow(/Only administrators/);
  });
});
