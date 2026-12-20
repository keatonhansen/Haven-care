import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import {
  cleanAccounts, cleanCustomerId, invoiceLines, journalRows, paymentLine, quickbooksRows, resolveAccounts,
} from "./billingExportLogic";

const accounts = resolveAccounts({ room: "4000 Rent" });
const customer = { name: "Jane Doe", id: "C-12" };
const inv = { invoiceNumber: "INV-2026-001", periodStart: "2026-10-01", dueDate: "2026-10-05", roomCharge: 4100, careCharge: 700.5, extrasCharge: 37 };
const charges = [{ description: "Guest meal", category: "dining" as const, quantity: 1, unitPriceCents: 1200, amountCents: 1200 }];

describe("billing export logic", () => {
  it("splits an invoice into lines that add up to its total", () => {
    const lines = invoiceLines(inv, charges, customer, accounts);
    expect(lines.map((l) => [l.item, l.account, l.amountCents])).toEqual([
      ["Rent", "4000 Rent", 410000],
      ["Care level", "Care Services Income", 70050],
      ["Dining", "Ancillary Income", 1200],
      ["Other", "Ancillary Income", 2500], // extras total 37.00 vs 12.00 itemized
    ]);
    expect(lines.reduce((s, l) => s + l.amountCents, 0)).toBe(Math.round((4100 + 700.5 + 37) * 100));
  });

  it("journal entries balance for invoices and payments", () => {
    const sum = (rows: Record<string, string | number>[], col: string) => rows.reduce((s, r) => s + Math.round(Number(r[col] || 0) * 100), 0);
    const inv2 = invoiceLines({ ...inv, invoiceNumber: "INV-2", extrasCharge: undefined }, [], customer, accounts);
    const rows = journalRows("invoices", [...invoiceLines(inv, charges, customer, accounts), ...inv2], accounts);
    expect(sum(rows, "Debit")).toBe(sum(rows, "Credit"));
    expect(rows.filter((r) => r.Account === "Accounts Receivable")).toHaveLength(2);

    const pay = journalRows("payments", [paymentLine({ invoiceNumber: "INV-1", paidDate: "2026-10-03T10:00:00Z", amount: 99.99, online: true }, customer, accounts)], accounts);
    expect(pay).toHaveLength(2);
    expect(pay[0]).toMatchObject({ Date: "2026-10-03", Account: "Undeposited Funds", Debit: "99.99", Credit: "" });
    expect(pay[1]).toMatchObject({ Account: "Accounts Receivable", Debit: "", Credit: "99.99" });
  });

  it("QuickBooks rows use the customer ID when there is one", () => {
    const [row] = quickbooksRows(invoiceLines(inv, [], customer, accounts));
    expect(row).toMatchObject({ InvoiceNo: "INV-2026-001", Customer: "C-12", ItemAmount: "4100.00" });
    const [noId] = quickbooksRows(invoiceLines(inv, [], { name: "Jane Doe", id: "" }, accounts));
    expect(noId.Customer).toBe("Jane Doe");
  });

  it("validates account names and customer IDs", () => {
    expect(cleanAccounts({ room: " Rent Income ", care: " 4100 Care " })).toEqual({ ok: true, value: { care: "4100 Care" } });
    expect(cleanAccounts({ bogus: "x" }).ok).toBe(false);
    expect(cleanAccounts({ room: "x".repeat(61) }).ok).toBe(false);
    expect(cleanCustomerId(" 123 ")).toEqual({ ok: true, value: "123" });
    expect(cleanCustomerId("a,b").ok).toBe(false);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "billing" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const billing = await make("bill", "billing", a);
  const cna = await make("cna", "cna", a);
  const lead = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: a, createdBy: billing.id }));
  const otherLead = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Bo", lastName: "B", stage: "moved_in", locationId: b, createdBy: billing.id }));
  const base = { leadId: lead, periodStart: "2026-10-01", periodEnd: "2026-10-31", roomCharge: 4000, careCharge: 500, createdBy: billing.id };
  await t.run(async (ctx) => {
    await ctx.db.insert("invoices", { ...base, invoiceNumber: "INV-1", totalAmount: 4500, status: "paid", paidDate: "2026-10-04", paidAmount: 4500 });
    await ctx.db.insert("invoices", { ...base, invoiceNumber: "INV-2", totalAmount: 4500, status: "draft" });
    await ctx.db.insert("invoices", { ...base, invoiceNumber: "INV-3", periodStart: "2026-09-01", totalAmount: 4500, status: "sent" });
    await ctx.db.insert("invoices", { ...base, leadId: otherLead, invoiceNumber: "INV-4", totalAmount: 10, status: "sent" });
  });
  return { a, b, billing: billing.identity, cna: cna.identity, lead, otherLead };
}

describe("billing export access", () => {
  it("exports only sent or paid invoices in the month at the user's community, and logs it", async () => {
    const t = convexTest(schema, modules);
    const { billing, cna, lead, otherLead, b } = await setup(t);

    expect(await cna.query(api.billingExport.setup, {})).toBeNull();
    await expect(cna.mutation(api.billingExport.exportMonth, { month: "2026-10", kind: "invoices", format: "journal" })).rejects.toThrow(/permission/);
    await expect(billing.mutation(api.billingExport.exportMonth, { locationId: b, month: "2026-10", kind: "invoices", format: "journal" })).rejects.toThrow(/access/);

    const res = await billing.mutation(api.billingExport.exportMonth, { month: "2026-10", kind: "invoices", format: "quickbooks" });
    expect(res.count).toBe(1);
    expect(res.missingIds).toBe(1);
    expect(res.totalCents).toBe(450000);
    expect(res.fileName).toBe("st-george-invoices-2026-10-quickbooks.csv");

    await billing.mutation(api.billingExport.setCustomerId, { leadId: lead, externalId: "QB-7" });
    await expect(billing.mutation(api.billingExport.setCustomerId, { leadId: otherLead, externalId: "X" })).rejects.toThrow(/not found|isn't in your community/);
    const pays = await billing.mutation(api.billingExport.exportMonth, { month: "2026-10", kind: "payments", format: "quickbooks" });
    expect(pays.format).toBe("journal");
    expect(pays.count).toBe(1);
    expect(pays.missingIds).toBe(0);
    expect(pays.rows[0]).toMatchObject({ "Customer ID": "QB-7", Debit: "4500.00" });

    const empty = await billing.mutation(api.billingExport.exportMonth, { month: "2025-01", kind: "invoices", format: "journal" });
    expect(empty.count).toBe(0);

    const events = await t.run((ctx) => ctx.db.query("integration_events").collect());
    expect(events.map((e) => e.kind)).toEqual(["sync", "sync"]);
    const setup2 = await billing.query(api.billingExport.setup, {});
    expect(setup2!.residents[0].externalId).toBe("QB-7");
  });

  it("saves account names and returns them merged with the defaults", async () => {
    const t = convexTest(schema, modules);
    const { billing } = await setup(t);
    await billing.mutation(api.billingExport.saveSettings, { format: "journal", accounts: { room: "4000 Rent" } });
    const s = await billing.query(api.billingExport.setup, {});
    expect(s!.accounts.find((a) => a.key === "room")!.name).toBe("4000 Rent");
    expect(s!.accounts.find((a) => a.key === "care")!.name).toBe("Care Services Income");
    await expect(billing.mutation(api.billingExport.saveSettings, { format: "journal", accounts: { nope: "x" } })).rejects.toThrow(/Unknown/);
  });
});
