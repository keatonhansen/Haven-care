import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function storeBlob(t: ReturnType<typeof convexTest>, text: string) {
  return t.run((ctx) => ctx.storage.store(new Blob([text], { type: "application/pdf" })));
}

describe("certification scans", () => {
  it("keeps one scan per certification and removes old files", async () => {
    const t = convexTest(schema, modules);
    const admin = t.withIdentity({ subject: "admin", name: "Ann Admin" });
    await admin.mutation(api.users.updateCurrentUser, {});
    const me = await admin.query(api.users.getCurrentUser, {});
    const userId = me!._id;

    const first = await storeBlob(t, "page one");
    await expect(
      admin.mutation(api.staffCompliance.upsertCertification, { userId, type: "cpr_first_aid", storageId: first }),
    ).rejects.toThrow(/needs a name/);

    const certId = await admin.mutation(api.staffCompliance.upsertCertification, {
      userId, type: "cpr_first_aid", expiryDate: "2030-01-01", storageId: first, fileName: "CPR card.pdf",
    });
    expect(await t.run((ctx) => ctx.db.get("staff_certifications", certId))).toMatchObject({ storageId: first, fileName: "CPR card.pdf" });

    // Editing without a new scan keeps the file on record
    await admin.mutation(api.staffCompliance.upsertCertification, { userId, type: "cpr_first_aid", certNumber: "123", existingId: certId });
    expect((await t.run((ctx) => ctx.db.get("staff_certifications", certId)))?.storageId).toBe(first);

    // A rescan replaces the file and deletes the old one
    const second = await storeBlob(t, "rescan");
    await admin.mutation(api.staffCompliance.upsertCertification, {
      userId, type: "cpr_first_aid", storageId: second, fileName: "CPR card 2.pdf", existingId: certId,
    });
    expect((await t.run((ctx) => ctx.db.get("staff_certifications", certId)))?.storageId).toBe(second);
    expect(await t.run((ctx) => ctx.storage.getUrl(first))).toBeNull();

    // Removing the certification removes its scan
    await admin.mutation(api.staffCompliance.deleteCertification, { id: certId });
    expect(await t.run((ctx) => ctx.storage.getUrl(second))).toBeNull();
  });
});
