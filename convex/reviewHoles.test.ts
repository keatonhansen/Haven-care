/**
 * Tests for the authorization holes found in the review of the Hercules code export
 * (bakeoff/HERCULES-EXPORT-REVIEW.md): medications, documents and recordings used to check
 * only that the caller was signed in, and new sign-ins got the "sales" role by default.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

type Role = "corporate" | "admin" | "nursing" | "med_tech" | "cna" | "sales" | "maintenance";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const locA = await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true });
    const locB = await ctx.db.insert("locations", { name: "B", slug: "b", isActive: true });
    const creator = await ctx.db.insert("users", { tokenIdentifier: "seed" });
    const leadA = await ctx.db.insert("leads", {
      firstName: "Ruth", lastName: "Hale", stage: "moved_in", locationId: locA, createdBy: creator,
      dateOfBirth: "1931-04-02", diagnoses: "CHF",
    });
    const leadA2 = await ctx.db.insert("leads", { firstName: "Ann", lastName: "Poe", stage: "moved_in", locationId: locA, createdBy: creator });
    const leadB = await ctx.db.insert("leads", {
      firstName: "Bo", lastName: "Lee", stage: "moved_in", locationId: locB, createdBy: creator,
      dateOfBirth: "1940-01-01", diagnoses: "COPD",
    });
    const med = (leadId: Id<"leads">, name: string) => ctx.db.insert("medications", {
      leadId, name, dose: "10 mg", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"], isActive: true,
    });
    const medA = await med(leadA, "Lisinopril");
    const medA2 = await med(leadA2, "Metformin");
    const medB = await med(leadB, "Warfarin");
    return { locA, locB, leadA, leadA2, leadB, medA, medA2, medB };
  });

  /** A signed-in person with a role (or none), at a community, with an unlocked MFA-verified session unless `session: false`. */
  const as = async (subject: string, role: Role | null, locationId: Id<"locations"> = ids.locA, opts: { session?: boolean } = {}) => {
    const who = t.withIdentity({ subject, name: subject });
    await who.mutation(api.users.updateCurrentUser, {});
    const userId = await t.run(async (ctx) => {
      const u = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", `https://convex.test|${subject}`)).unique();
      await ctx.db.patch(u!._id, { ...(role ? { role } : {}), locationId });
      if (opts.session !== false) {
        const now = Date.now();
        await ctx.db.insert("staff_sessions", { userId: u!._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now });
      }
      return u!._id;
    });
    return Object.assign(who, { userId });
  };
  return { t, as, ...ids };
}

const dose = (medicationId: Id<"medications">, leadId: Id<"leads">) => ({
  medicationId, leadId, date: "2026-12-20", timeWindow: "morning", status: "given" as const,
});

describe("default role for new sign-ins", () => {
  it("a new sign-in gets no role", async () => {
    const t = convexTest(schema, modules);
    const who = t.withIdentity({ subject: "newbie", name: "New Person" });
    await who.mutation(api.users.updateCurrentUser, {});
    const me = await who.query(api.users.getCurrentUser, {});
    expect(me).not.toBeNull();
    expect(me!.role).toBeUndefined();
  });

  it("signing in again does not hand out a role either", async () => {
    const t = convexTest(schema, modules);
    const who = t.withIdentity({ subject: "newbie", name: "New Person" });
    await who.mutation(api.users.updateCurrentUser, {});
    await who.mutation(api.users.updateCurrentUser, {});
    expect((await who.query(api.users.getCurrentUser, {}))!.role).toBeUndefined();
  });

  it("an account without a role cannot start a staff session", async () => {
    const t = convexTest(schema, modules);
    const who = t.withIdentity({ subject: "newbie", name: "New Person" });
    await who.mutation(api.users.updateCurrentUser, {});
    await expect(who.mutation(api.staffSessions.start, {})).rejects.toThrow(/assigned your role/);
  });

  it("an account without a role sees no medications and cannot add one, even with a session row", async () => {
    const { as, leadA } = await setup();
    const nobody = await as("nobody", null);
    expect(await nobody.query(api.medications.listByResident, { leadId: leadA })).toEqual([]);
    expect(await nobody.query(api.medications.getMedPassAllResidents, { date: "2026-12-20" })).toEqual([]);
    await expect(nobody.mutation(api.medications.addMedication, {
      leadId: leadA, name: "X", dose: "1", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"],
    })).rejects.toThrow(/assigned your role/);
  });
});

describe("medications: community scope", () => {
  it("a nurse at another community cannot read a resident's medications or MAR", async () => {
    const { as, leadB } = await setup();
    const nurse = await as("nurseA", "nursing");
    expect(await nurse.query(api.medications.listByResident, { leadId: leadB })).toEqual([]);
    expect(await nurse.query(api.medications.getMedPassForDate, { leadId: leadB, date: "2026-12-20" })).toEqual([]);
    expect(await nurse.query(api.medications.getMedHistory, { leadId: leadB })).toEqual([]);
  });

  it("the med pass and its dashboard counts cover only the caller's community", async () => {
    const { as, leadA, leadA2, leadB } = await setup();
    const nurse = await as("nurseA", "nursing");
    const pass = await nurse.query(api.medications.getMedPassAllResidents, { date: "2026-12-20", tzOffsetMinutes: 0 });
    expect(pass.map((r) => r.leadId).sort()).toEqual([leadA, leadA2].sort());
    expect(pass.map((r) => r.leadId)).not.toContain(leadB);
    const summary = await nurse.query(api.medications.getDailyPassSummary, { date: "2026-12-20", tzOffsetMinutes: 0 });
    expect(summary.totalDue).toBe(2);
  });

  it("corporate still sees every community on the med pass", async () => {
    const { as, leadB } = await setup();
    const corp = await as("corp", "corporate");
    const pass = await corp.query(api.medications.getMedPassAllResidents, { date: "2026-12-20" });
    expect(pass.map((r) => r.leadId)).toContain(leadB);
    expect(pass).toHaveLength(3);
  });

  it("a nurse at another community cannot add, change, delete or chart a resident's medications", async () => {
    const { t, as, leadB, medB } = await setup();
    const nurse = await as("nurseA", "nursing");
    await expect(nurse.mutation(api.medications.addMedication, {
      leadId: leadB, name: "X", dose: "1", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"],
    })).rejects.toThrow(/Resident not found/);
    await expect(nurse.mutation(api.medications.updateMedication, { id: medB, dose: "500 mg" })).rejects.toThrow(/Resident not found/);
    await expect(nurse.mutation(api.medications.deleteMedication, { id: medB })).rejects.toThrow(/Resident not found/);
    await expect(nurse.mutation(api.medications.recordAdministration, dose(medB, leadB))).rejects.toThrow(/Resident not found/);
    await expect(nurse.mutation(api.medications.undoAdministration, { medicationId: medB, leadId: leadB, date: "2026-12-20", timeWindow: "morning" }))
      .rejects.toThrow(/Resident not found/);
    const med = await t.run((ctx) => ctx.db.get(medB));
    expect(med?.dose).toBe("10 mg");
    expect(await t.run((ctx) => ctx.db.query("med_administrations").collect())).toHaveLength(0);
  });

  it("maintenance in the same community cannot see medications", async () => {
    const { as, leadA } = await setup();
    const fixer = await as("fixer", "maintenance");
    expect(await fixer.query(api.medications.listByResident, { leadId: leadA })).toEqual([]);
    expect(await fixer.query(api.medications.getMedPassAllResidents, { date: "2026-12-20" })).toEqual([]);
  });

  it("break-glass lets an out-of-community nurse read that one resident's medications", async () => {
    const { t, as, leadB, locB } = await setup();
    const nurse = await as("nurseA", "nursing");
    await t.run((ctx) => ctx.db.insert("break_glass_grants", {
      userId: nurse.userId, userName: "nurseA", leadId: leadB, locationId: locB, reason: "Covering an emergency at B tonight",
      grantedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    }));
    expect(await nurse.query(api.medications.listByResident, { leadId: leadB })).toHaveLength(1);
  });

  it("an expired break-glass grant no longer opens the resident", async () => {
    const { t, as, leadB, locB } = await setup();
    const nurse = await as("nurseA", "nursing");
    await t.run((ctx) => ctx.db.insert("break_glass_grants", {
      userId: nurse.userId, userName: "nurseA", leadId: leadB, locationId: locB, reason: "Covering an emergency at B tonight",
      grantedAt: new Date(Date.now() - 7_200_000).toISOString(), expiresAt: new Date(Date.now() - 3_600_000).toISOString(),
    }));
    expect(await nurse.query(api.medications.listByResident, { leadId: leadB })).toEqual([]);
  });
});

describe("medications: who may write", () => {
  it("nurses and med techs in the community can chart", async () => {
    const { t, as, leadA, medA } = await setup();
    const tech = await as("tech", "med_tech");
    await tech.mutation(api.medications.recordAdministration, dose(medA, leadA));
    expect(await t.run((ctx) => ctx.db.query("med_administrations").collect())).toHaveLength(1);
  });

  it("sales and CNAs can read but not add, change, delete or chart medications", async () => {
    const { as, leadA, medA } = await setup();
    for (const role of ["sales", "cna"] as const) {
      const who = await as(`x-${role}`, role);
      expect(await who.query(api.medications.listByResident, { leadId: leadA })).toHaveLength(1);
      await expect(who.mutation(api.medications.addMedication, {
        leadId: leadA, name: "X", dose: "1", route: "oral", frequency: "daily", type: "scheduled", timeWindows: ["morning"],
      })).rejects.toThrow(/nurses and med techs/);
      await expect(who.mutation(api.medications.updateMedication, { id: medA, dose: "40 mg" })).rejects.toThrow(/nurses and med techs/);
      await expect(who.mutation(api.medications.deleteMedication, { id: medA })).rejects.toThrow(/nurses and med techs/);
      await expect(who.mutation(api.medications.recordAdministration, dose(medA, leadA))).rejects.toThrow(/nurses and med techs/);
      await expect(who.mutation(api.medications.undoAdministration, { medicationId: medA, leadId: leadA, date: "2026-12-20", timeWindow: "morning" }))
        .rejects.toThrow(/nurses and med techs/);
    }
  });

  it("a personal override still works: a CNA given Pharmacy Orders edit can chart", async () => {
    const { t, as, leadA, medA, locA } = await setup();
    const cna = await as("cna", "cna");
    await t.run((ctx) => ctx.db.insert("staff_permissions", {
      userId: cna.userId, locationId: locA, area: "pharmacy_orders", level: "edit",
      updatedAt: new Date().toISOString(), updatedByName: "Admin",
    }));
    await cna.mutation(api.medications.recordAdministration, dose(medA, leadA));
    expect(await t.run((ctx) => ctx.db.query("med_administrations").collect())).toHaveLength(1);
  });

  it("a locked or missing session cannot chart, and reads come back empty", async () => {
    const { as, leadA, medA } = await setup();
    const nurse = await as("nurseA", "nursing", undefined, { session: false });
    expect(await nurse.query(api.medications.listByResident, { leadId: leadA })).toEqual([]);
    await expect(nurse.mutation(api.medications.recordAdministration, dose(medA, leadA))).rejects.toThrow(/Unlock the screen/);
  });
});

describe("medications: the dose must belong to the resident", () => {
  it("refuses to chart resident A2's medication under resident A", async () => {
    const { t, as, leadA, medA2 } = await setup();
    const nurse = await as("nurseA", "nursing");
    await expect(nurse.mutation(api.medications.recordAdministration, dose(medA2, leadA))).rejects.toThrow(/different resident/);
    await expect(nurse.mutation(api.medications.undoAdministration, { medicationId: medA2, leadId: leadA, date: "2026-12-20", timeWindow: "morning" }))
      .rejects.toThrow(/different resident/);
    expect(await t.run((ctx) => ctx.db.query("med_administrations").collect())).toHaveLength(0);
  });

  it("refuses to use an in-community resident to chart another community's medication", async () => {
    const { as, leadA, medB } = await setup();
    const nurse = await as("nurseA", "nursing");
    await expect(nurse.mutation(api.medications.recordAdministration, dose(medB, leadA))).rejects.toThrow(/different resident/);
  });
});

describe("medications: delete", () => {
  it("an order with charted doses cannot be hard-deleted; discontinue it instead", async () => {
    const { t, as, leadA, medA } = await setup();
    const nurse = await as("nurseA", "nursing");
    await nurse.mutation(api.medications.recordAdministration, dose(medA, leadA));
    await expect(nurse.mutation(api.medications.deleteMedication, { id: medA })).rejects.toThrow(/Discontinue it/);
    expect(await t.run((ctx) => ctx.db.get(medA))).not.toBeNull();
    await nurse.mutation(api.medications.updateMedication, { id: medA, isActive: false });
    expect((await t.run((ctx) => ctx.db.get(medA)))!.isActive).toBe(false);
  });

  it("an order entered by mistake, never charted, can still be deleted", async () => {
    const { t, as, medA } = await setup();
    const nurse = await as("nurseA", "nursing");
    await nurse.mutation(api.medications.deleteMedication, { id: medA });
    expect(await t.run((ctx) => ctx.db.get(medA))).toBeNull();
  });
});

describe("documents", () => {
  it("staff at another community cannot list or change a resident's documents", async () => {
    const { t, as, leadB } = await setup();
    await t.run((ctx) => ctx.db.insert("documents", { leadId: leadB, docType: "admission_agreement", status: "signed" }));
    const sales = await as("salesA", "sales");
    expect(await sales.query(api.documents.listForLead, { leadId: leadB })).toEqual([]);
    await expect(sales.mutation(api.documents.upsert, { leadId: leadB, docType: "admission_agreement", status: "na" })).rejects.toThrow(/Resident not found/);
    const doc = await t.run((ctx) => ctx.db.query("documents").first());
    expect(doc?.status).toBe("signed");
  });

  it("staff in the community can list and update documents", async () => {
    const { as, leadA } = await setup();
    const sales = await as("salesA", "sales");
    await sales.mutation(api.documents.upsert, { leadId: leadA, docType: "admission_agreement", status: "sent" });
    expect(await sales.query(api.documents.listForLead, { leadId: leadA })).toHaveLength(1);
  });

  it("the documents overview covers only the caller's community and masks DOB and diagnoses", async () => {
    const { as, leadA, leadB } = await setup();
    const sales = await as("salesA", "sales");
    const rows = await sales.query(api.documents.overviewAllLeads, {});
    const ids = rows.map((r) => r.lead._id);
    expect(ids).toContain(leadA);
    expect(ids).not.toContain(leadB);
    const ruth = rows.find((r) => r.lead._id === leadA)!.lead;
    expect(ruth.dateOfBirth).toBeUndefined();
    expect(ruth.diagnoses).toBeUndefined();
  });

  it("an account without a role cannot get file links or upload URLs", async () => {
    const { t, as } = await setup();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF"], { type: "application/pdf" })));
    const nobody = await as("nobody", null);
    await expect(nobody.query(api.documents.getFileUrl, { storageId })).rejects.toThrow(/assigned your role/);
    await expect(nobody.mutation(api.documents.generateUploadUrl, {})).rejects.toThrow(/assigned your role/);
  });
});

describe("recordings", () => {
  async function withRecording() {
    const s = await setup();
    const storageId = await s.t.run((ctx) => ctx.storage.store(new Blob(["audio"], { type: "audio/webm" })));
    const recId = await s.t.run(async (ctx) => {
      const author = await ctx.db.insert("users", { tokenIdentifier: "author", name: "Author" });
      return ctx.db.insert("recordings", { leadId: s.leadB, label: "Assessment", storageId, fileName: "a.webm", transcript: "private", createdBy: author });
    });
    return { ...s, storageId, recId };
  }

  it("staff at another community cannot list, add, delete or transcribe a resident's recordings", async () => {
    const { t, as, leadB, storageId, recId } = await withRecording();
    const nurse = await as("nurseA", "nursing");
    expect(await nurse.query(api.recordings.listForLead, { leadId: leadB })).toEqual([]);
    await expect(nurse.mutation(api.recordings.create, { leadId: leadB, label: "x", storageId, fileName: "b.webm" })).rejects.toThrow(/Resident not found/);
    await expect(nurse.mutation(api.recordings.remove, { id: recId })).rejects.toThrow(/Resident not found/);
    expect(await nurse.query(internal.recordings.getForCaller, { id: recId })).toBeNull();
    expect(await t.run((ctx) => ctx.db.get(recId))).not.toBeNull();
  });

  it("staff in the resident's community can list and transcribe recordings", async () => {
    const { as, leadB, recId, locB } = await withRecording();
    const nurse = await as("nurseB", "nursing", locB);
    expect(await nurse.query(api.recordings.listForLead, { leadId: leadB })).toHaveLength(1);
    expect((await nurse.query(internal.recordings.getForCaller, { id: recId }))?._id).toBe(recId);
  });
});
