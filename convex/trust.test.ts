import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
  const otherId = await t.run((ctx) => ctx.db.insert("locations", { name: "Lehi", slug: "lehi", isActive: true }));
  const ann = t.withIdentity({ subject: "ann", name: "Ann" });
  const bob = t.withIdentity({ subject: "bob", name: "Bob" });
  const cna = t.withIdentity({ subject: "cna", name: "Cara" });
  await ann.mutation(api.users.updateCurrentUser, {});
  await bob.mutation(api.users.updateCurrentUser, {});
  await cna.mutation(api.users.updateCurrentUser, {});
  const { leadId, otherLead } = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const roles = { Ann: "admin", Bob: "front_desk", Cara: "cna" } as const;
    for (const u of users) await ctx.db.patch(u._id, { role: roles[u.name as keyof typeof roles], locationId });
    const createdBy = users[0]._id;
    return {
      leadId: await ctx.db.insert("leads", { firstName: "Lorraine", lastName: "Carlson", stage: "moved_in", locationId, createdBy }),
      otherLead: await ctx.db.insert("leads", { firstName: "Other", lastName: "Resident", stage: "moved_in", locationId: otherId, createdBy }),
    };
  });
  return { t, ann, bob, cna, leadId, otherLead };
}

const day = "2026-01-15";
const base = { date: day, description: "Spending money" };

describe("trust accounts", () => {
  it("posts deposits, holds cash withdrawals for a second signer", async () => {
    const { ann, bob, leadId } = await setup();
    await expect(ann.mutation(api.trust.record, { ...base, leadId, kind: "withdrawal", method: "check", amountCents: 100 })).rejects.toThrow(/no funds/);
    await ann.mutation(api.trust.record, { ...base, leadId, kind: "deposit", method: "check", amountCents: 10000 });
    expect(await ann.mutation(api.trust.record, { ...base, leadId, kind: "withdrawal", method: "cash", amountCents: 4000 })).toEqual({ pending: true });
    // Pending cash is held back from what's available
    await expect(ann.mutation(api.trust.record, { ...base, leadId, kind: "withdrawal", method: "check", amountCents: 7000 })).rejects.toThrow(/\$60\.00/);

    let ledger = await ann.query(api.trust.forResident, { leadId });
    expect(ledger?.account?.balanceCents).toBe(10000);
    const pending = ledger!.rows.find((r) => r.status === "pending")!;
    await expect(ann.mutation(api.trust.cosign, { txnId: pending._id })).rejects.toThrow(/different staff/);
    await bob.mutation(api.trust.cosign, { txnId: pending._id });

    ledger = await ann.query(api.trust.forResident, { leadId });
    expect(ledger?.account).toMatchObject({ balanceCents: 6000, pendingCount: 0 });
    expect(ledger?.rows[0]).toMatchObject({ status: "posted", witnessName: "Bob", balanceAfter: 6000 });
  });

  it("voids keep the entry and reverse the balance; only admins can void", async () => {
    const { ann, bob, leadId } = await setup();
    await ann.mutation(api.trust.record, { ...base, leadId, kind: "deposit", method: "cash", amountCents: 5000 });
    await ann.mutation(api.trust.record, { ...base, leadId, kind: "withdrawal", method: "check", amountCents: 2000 });
    const rows = (await ann.query(api.trust.forResident, { leadId }))!.rows;
    const deposit = rows.find((r) => r.kind === "deposit")!;
    const withdrawal = rows.find((r) => r.kind === "withdrawal")!;
    await expect(bob.mutation(api.trust.voidTxn, { txnId: withdrawal._id, reason: "oops" })).rejects.toThrow(/administrator/);
    await expect(ann.mutation(api.trust.voidTxn, { txnId: deposit._id, reason: "dup" })).rejects.toThrow(/negative/);
    await ann.mutation(api.trust.voidTxn, { txnId: withdrawal._id, reason: "Entered twice" });
    const after = await ann.query(api.trust.forResident, { leadId });
    expect(after?.account?.balanceCents).toBe(5000);
    expect(after?.rows).toHaveLength(2);
  });

  it("limits who handles funds and where", async () => {
    const { cna, ann, otherLead, leadId } = await setup();
    await expect(cna.mutation(api.trust.record, { ...base, leadId, kind: "deposit", method: "cash", amountCents: 100 })).rejects.toThrow(/Only/);
    await expect(ann.mutation(api.trust.record, { ...base, leadId: otherLead, kind: "deposit", method: "cash", amountCents: 100 })).rejects.toThrow(/access/);
    await expect(ann.mutation(api.trust.record, { ...base, leadId, kind: "deposit", method: "cash", amountCents: 100, date: "2999-01-01" })).rejects.toThrow(/future/);
  });

  it("builds a quarterly statement", async () => {
    const { ann, leadId } = await setup();
    await ann.mutation(api.trust.record, { ...base, leadId, date: "2025-12-01", kind: "deposit", method: "check", amountCents: 3000 });
    await ann.mutation(api.trust.record, { ...base, leadId, date: "2026-02-01", kind: "withdrawal", method: "other", amountCents: 1000 });
    const s = await ann.query(api.trust.quarterStatement, { leadId, year: 2026, quarter: 1 });
    expect(s).toMatchObject({ opening: 3000, withdrawals: 1000, closing: 2000, residentName: "Lorraine Carlson" });
    const overview = await ann.query(api.trust.overview, {});
    expect(overview?.totalCents).toBe(2000);
  });
});
