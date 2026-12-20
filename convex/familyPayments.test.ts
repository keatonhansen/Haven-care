import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const locationId = await ctx.db.insert("locations", { name: "A", slug: "a", isActive: true });
    const creator = await ctx.db.insert("users", { tokenIdentifier: "seed" });
    const leadId = await ctx.db.insert("leads", { firstName: "Ruth", lastName: "Hale", stage: "moved_in", locationId, createdBy: creator });
    const base = { leadId, periodStart: "2026-11-01", periodEnd: "2026-11-30", roomCharge: 3000, careCharge: 1200.5, createdBy: creator };
    const sent = await ctx.db.insert("invoices", { ...base, invoiceNumber: "INV-1", totalAmount: 4200.5, status: "sent" });
    const draft = await ctx.db.insert("invoices", { ...base, invoiceNumber: "INV-2", totalAmount: 100, status: "draft" });
    const payer = await ctx.db.insert("family_access", {
      leadId, inviteEmail: "sue@example.com", name: "Sue Hale", accessLevel: "view", active: true, billingAccess: true, createdBy: creator,
    });
    const viewer = await ctx.db.insert("family_access", {
      leadId, inviteEmail: "tom@example.com", name: "Tom Hale", accessLevel: "view", active: true, createdBy: creator,
    });
    return { locationId, leadId, sent, draft, payer, viewer };
  });
  const sue = t.withIdentity({ subject: "sue", email: "sue@example.com" });
  const tom = t.withIdentity({ subject: "tom", email: "tom@example.com" });
  return { t, sue, tom, ...ids };
}

describe("family online payments", () => {
  it("shows statements only to billing-enabled family and hides drafts", async () => {
    const { sue, tom, leadId } = await setup();
    expect(await tom.query(api.familyPayments.statement, { leadId })).toBeNull();
    expect(await tom.query(api.familyPayments.hasBillingAccess, { leadId })).toBe(false);
    const s = await sue.query(api.familyPayments.statement, { leadId });
    expect(s?.invoices.map((i) => i.invoiceNumber)).toEqual(["INV-1"]);
    expect(s?.balanceCents).toBe(420050);
  });

  it("refuses checkout for family without billing access or a closed statement", async () => {
    const { sue, tom, sent, draft } = await setup();
    await expect(tom.query(internal.familyPayments.checkoutContext, { invoiceId: sent })).rejects.toThrow(/billing access/);
    await expect(sue.query(internal.familyPayments.checkoutContext, { invoiceId: draft })).rejects.toThrow(/isn't ready/);
    const ctx = await sue.query(internal.familyPayments.checkoutContext, { invoiceId: sent });
    expect(ctx.amountCents).toBe(420050);
  });

  it("marks the invoice paid once, and blocks a second checkout while one is in progress", async () => {
    const { t, sue, sent, payer, leadId } = await setup();
    const paymentId = await sue.mutation(internal.familyPayments.recordPending, {
      invoiceId: sent, accessId: payer, checkoutSessionId: "cs_1", customerId: "cus_1",
    });
    await expect(sue.query(internal.familyPayments.checkoutContext, { invoiceId: sent })).rejects.toThrow(/already in progress/);

    await t.mutation(internal.familyPayments.settle, { paymentId, outcome: "paid" });
    await t.mutation(internal.familyPayments.settle, { paymentId, outcome: "paid" });
    const inv = await t.run((ctx) => ctx.db.get(sent));
    expect(inv).toMatchObject({ status: "paid", paidAmount: 4200.5, paidOnline: true });
    const logs = await t.run((ctx) => ctx.db.query("audit_logs").take(10));
    expect(logs.filter((l) => l.action === "payment")).toHaveLength(1);

    const s = await sue.query(api.familyPayments.statement, { leadId });
    expect(s?.balanceCents).toBe(0);
    expect(s?.payments).toHaveLength(1);
  });

  it("flags money that arrives after billing already closed the statement", async () => {
    const { t, sue, sent, payer } = await setup();
    const paymentId = await sue.mutation(internal.familyPayments.recordPending, {
      invoiceId: sent, accessId: payer, checkoutSessionId: "cs_2", customerId: "cus_1",
    });
    await t.run((ctx) => ctx.db.patch(sent, { status: "void" }));
    await t.mutation(internal.familyPayments.settle, { paymentId, outcome: "paid" });
    expect((await t.run((ctx) => ctx.db.get(sent)))?.status).toBe("void");
    expect((await t.run((ctx) => ctx.db.get(paymentId)))?.appliedToInvoice).toBe(false);
  });

  it("only billing staff can turn on billing access", async () => {
    const { t, viewer } = await setup();
    const asRole = async (role: "cna" | "billing") => {
      const u = t.withIdentity({ subject: role, name: role });
      await u.mutation(api.users.updateCurrentUser, {});
      await t.run(async (ctx) => {
        const row = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", `https://convex.test|${role}`)).unique();
        await ctx.db.patch(row!._id, { role });
      });
      return u;
    };
    const cna = await asRole("cna");
    await expect(cna.mutation(api.familyPortal.updateFamilyMember, { id: viewer, billingAccess: true })).rejects.toThrow(/billing office/);
    await cna.mutation(api.familyPortal.updateFamilyMember, { id: viewer, name: "Tommy", billingAccess: false });
    const billing = await asRole("billing");
    await billing.mutation(api.familyPortal.updateFamilyMember, { id: viewer, billingAccess: true });
    expect((await t.run((ctx) => ctx.db.get(viewer)))?.billingAccess).toBe(true);
  });
});
