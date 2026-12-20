import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";
import { filingDatesProblem, matchPerson, nameScore, normalizeSuggestion } from "./scanInboxLogic";

describe("name matching", () => {
  it("matches the same person written different ways", () => {
    expect(nameScore("Doe, Jane A.", "Jane Doe")).toBeGreaterThanOrEqual(0.95);
    expect(nameScore("JANE DOE RN", "Jane Doe")).toBe(1);
    expect(nameScore("J. Doe", "Jane Doe")).toBeGreaterThanOrEqual(0.75);
    expect(nameScore("Kate Smith", "Katherine Smith")).toBeGreaterThanOrEqual(0.75);
    expect(nameScore("John Doe", "Jane Doe")).toBeLessThan(0.75);
  });
  it("refuses a match when two people fit equally", () => {
    const people = [{ name: "Jane Doe" }, { name: "Jill Doe" }, { name: "Mark Lee" }];
    expect(matchPerson("Mark Lee", people)?.name).toBe("Mark Lee");
    expect(matchPerson("J. Doe", people)).toBeNull();
    expect(matchPerson("Nobody Here", people)).toBeNull();
  });
});

describe("suggestion cleanup", () => {
  it("drops a target meant for the other kind of person", () => {
    expect(normalizeSuggestion({ personKind: "resident", target: "cert:tb_test" }).target).toBeUndefined();
    expect(normalizeSuggestion({ target: "cert:tb_test" })).toMatchObject({ personKind: "staff", target: "cert:tb_test" });
    expect(normalizeSuggestion({ target: "made_up" }).target).toBeUndefined();
    expect(normalizeSuggestion({ expiryDate: "3/1/2027" }).expiryDate).toBe("2027-03-01");
  });
  it("checks filing dates", () => {
    expect(filingDatesProblem("2026-01-01", "2025-01-01")).toMatch(/before/);
    expect(filingDatesProblem("2026-02-30")).toMatch(/real date/);
    expect(filingDatesProblem("2026-01-01", "2028-01-01")).toBeNull();
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "Lehi", slug: "lehi" }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "Murray", slug: "murray" }));
  const asUser = async (subject: string, name: string, role: "admin" | "cna" | "front_desk", loc: Id<"locations"> = locationId) => {
    const who = t.withIdentity({ subject, name });
    await who.mutation(api.users.updateCurrentUser, {});
    const me = await who.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch("users", me!._id, { role, locationId: loc, name }));
    return { who, id: me!._id };
  };
  const admin = await asUser("admin", "Ann Admin", "admin");
  const cna = await asUser("cna", "Jane Doe", "cna");
  const desk = await asUser("desk", "Dee Desk", "front_desk");
  const leadId = await t.run((ctx) => ctx.db.insert("leads", {
    firstName: "Earl", lastName: "Grey", stage: "moved_in", createdBy: admin.id, locationId,
  }));
  const addScan = async (raw: object) => {
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"], { type: "application/pdf" })));
    const id = await t.run((ctx) => ctx.db.insert("scan_inbox", {
      locationId, storageId, fileName: "scan.pdf", mimeType: "application/pdf", status: "reading",
      uploadedBy: admin.id, uploadedByName: "Ann Admin", uploadedAt: new Date().toISOString(), startedAt: new Date().toISOString(),
    }));
    await t.mutation(internal.scanInbox.saveResult, { id, result: { ok: true, raw: JSON.stringify(raw) } });
    return { id, storageId };
  };
  return { t, locationId, otherLocation, admin, cna, desk, leadId, addScan };
}

describe("scan inbox filing", () => {
  it("matches a CPR card to the staff member and files it as a certification", async () => {
    const { t, admin, cna, addScan } = await setup();
    const { id, storageId } = await addScan({ personKind: "staff", personName: "DOE, JANE", target: "cert:cpr_first_aid", expiryDate: "2028-05-01" });
    const row = await t.run((ctx) => ctx.db.get("scan_inbox", id));
    expect(row).toMatchObject({ status: "ready", matchedUserId: cna.id });

    await admin.who.mutation(api.scanInbox.file, { id, target: "cert:cpr_first_aid", userId: cna.id, expiryDate: "2028-05-01" });
    const certs = await t.run((ctx) => ctx.db.query("staff_certifications").collect());
    expect(certs).toHaveLength(1);
    expect(certs[0]).toMatchObject({ userId: cna.id, type: "cpr_first_aid", storageId, expiryDate: "2028-05-01", status: "current" });
    await expect(admin.who.mutation(api.scanInbox.file, { id, target: "cert:cpr_first_aid", userId: cna.id })).rejects.toThrow(/Already filed/);
  });

  it("files resident paperwork as received and replaces an older copy", async () => {
    const { t, admin, leadId, addScan } = await setup();
    const old = await t.run((ctx) => ctx.storage.store(new Blob(["old"])));
    await t.run((ctx) => ctx.db.insert("documents", { leadId, docType: "consent_to_photograph", status: "sent", storageId: old, fileName: "old.pdf" }));
    const { id, storageId } = await addScan({ personKind: "resident", personName: "Earl Grey", target: "resident_doc:consent_to_photograph" });
    expect((await t.run((ctx) => ctx.db.get("scan_inbox", id)))?.matchedLeadId).toBe(leadId);

    await admin.who.mutation(api.scanInbox.file, { id, target: "resident_doc:consent_to_photograph", leadId });
    const doc = await t.run((ctx) => ctx.db.query("documents").collect());
    expect(doc[0]).toMatchObject({ status: "received", storageId });
    expect(await t.run((ctx) => ctx.storage.getUrl(old))).toBeNull();
  });

  it("keeps staff paperwork away from roles that don't manage staff", async () => {
    const { t, desk, cna, otherLocation, admin, addScan } = await setup();
    const { id } = await addScan({ personKind: "staff", personName: "Jane Doe", target: "staff_file:i9" });
    const view = await desk.who.query(api.scanInbox.list, {});
    expect(view?.staff).toEqual([]);
    expect(view?.rows[0]).toMatchObject({ restricted: true, fileUrl: null, matchedUserId: null });
    await expect(desk.who.mutation(api.scanInbox.file, { id, target: "staff_file:i9", userId: cna.id })).rejects.toThrow(/Only administrators/);

    // A staff member at another community can't receive this community's paperwork
    const elsewhere = await t.run((ctx) => ctx.db.insert("users", { tokenIdentifier: "x", name: "Far Away", locationId: otherLocation }));
    await expect(admin.who.mutation(api.scanInbox.file, { id, target: "staff_file:i9", userId: elsewhere })).rejects.toThrow(/different community/);

    await admin.who.mutation(api.scanInbox.file, { id, target: "staff_file:i9", userId: cna.id, issuedDate: "2026-11-01" });
    const files = await admin.who.query(api.scanInbox.listStaffDocuments, {});
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ userId: cna.id, label: "I-9 employment eligibility", documentDate: "2026-11-01" });
    expect(await cna.who.query(api.scanInbox.list, {})).toBeNull();
  });

  it("rejects a resident document filed to a staff member", async () => {
    const { admin, cna, addScan } = await setup();
    const { id } = await addScan({});
    await expect(admin.who.mutation(api.scanInbox.file, { id, target: "resident_doc:reservation", userId: cna.id })).rejects.toThrow(/Pick the resident/);
  });
});
