import { v } from "convex/values";
import { CATEGORY_KEYS, CHARGE_CATEGORIES, type ChargeCategory } from "./chargeLogic";

// Monthly hand-off of invoices and payments to outside accounting software.
// Works with any package that imports spreadsheets (QuickBooks, Yardi, Sage...),
// so it also serves as the fallback when a vendor has no live connection.

export type AccountDef = { key: string; label: string; fallback: string };

export const ACCOUNT_DEFS: AccountDef[] = [
  { key: "room", label: "Rent", fallback: "Rent Income" },
  { key: "care", label: "Care level", fallback: "Care Services Income" },
  { key: "other", label: "Other monthly charges", fallback: "Other Resident Income" },
  ...CATEGORY_KEYS.map((c) => ({ key: `extras_${c}`, label: `Extras: ${CHARGE_CATEGORIES[c]}`, fallback: "Ancillary Income" })),
  { key: "receivable", label: "Resident balances owed", fallback: "Accounts Receivable" },
  { key: "payments", label: "Payments deposited to", fallback: "Undeposited Funds" },
];
const ACCOUNT_KEYS = new Set(ACCOUNT_DEFS.map((a) => a.key));

export const MAX_ACCOUNT_LENGTH = 60;
export const MAX_CUSTOMER_ID_LENGTH = 40;

export const exportKindValidator = v.union(v.literal("invoices"), v.literal("payments"));
export const exportFormatValidator = v.union(v.literal("quickbooks"), v.literal("journal"));
export type ExportKind = "invoices" | "payments";
export type ExportFormat = "quickbooks" | "journal";

export const FORMAT_LABELS: Record<ExportFormat, string> = {
  quickbooks: "QuickBooks invoice import",
  journal: "Journal entries (any accounting software)",
};

/** Saved names merged over the defaults, so every key always has an account. */
export function resolveAccounts(saved: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(ACCOUNT_DEFS.map((a) => [a.key, saved?.[a.key] || a.fallback]));
}

/** Trims names, drops blanks and defaults (stored only when changed), rejects unknown keys and long names. */
export function cleanAccounts(input: Record<string, string>): { ok: true; value: Record<string, string> } | { ok: false; message: string } {
  const value: Record<string, string> = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!ACCOUNT_KEYS.has(key)) return { ok: false, message: "Unknown account" };
    const name = raw.trim();
    if (name.length > MAX_ACCOUNT_LENGTH) return { ok: false, message: `Keep account names under ${MAX_ACCOUNT_LENGTH} characters` };
    const def = ACCOUNT_DEFS.find((a) => a.key === key)!;
    if (name && name !== def.fallback) value[key] = name;
  }
  return { ok: true, value };
}

export function isMonth(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

/** Dates may be days or full ISO instants; both start with YYYY-MM. */
export const inMonth = (date: string | undefined, month: string) => !!date && date.startsWith(`${month}-`);

export const toCents = (dollars: number) => Math.round(dollars * 100);

export type InvoiceInput = {
  invoiceNumber: string;
  periodStart: string;
  dueDate?: string;
  roomCharge: number;
  careCharge: number;
  otherCharge?: number;
  otherLabel?: string;
  extrasCharge?: number;
};
export type ChargeInput = { description: string; category: ChargeCategory; quantity: number; unitPriceCents: number; amountCents: number };
export type Customer = { name: string; id: string };

export type ExportLine = {
  ref: string;
  date: string;
  dueDate: string;
  customer: Customer;
  item: string;
  description: string;
  account: string;
  quantity: number;
  rateCents: number;
  amountCents: number;
};

/** One line per charge on an invoice, each tagged with the account it posts to. */
export function invoiceLines(inv: InvoiceInput, charges: ChargeInput[], customer: Customer, accounts: Record<string, string>): ExportLine[] {
  const base = { ref: inv.invoiceNumber, date: inv.periodStart.slice(0, 10), dueDate: inv.dueDate?.slice(0, 10) ?? "", customer };
  const flat = (item: string, description: string, key: string, cents: number): ExportLine => ({
    ...base, item, description, account: accounts[key], quantity: 1, rateCents: cents, amountCents: cents,
  });
  const lines: ExportLine[] = [];
  const room = toCents(inv.roomCharge);
  const care = toCents(inv.careCharge);
  const other = toCents(inv.otherCharge ?? 0);
  if (room) lines.push(flat("Rent", "Monthly rent", "room", room));
  if (care) lines.push(flat("Care level", "Monthly care level", "care", care));
  if (other) lines.push(flat(inv.otherLabel || "Other charges", inv.otherLabel || "Other monthly charges", "other", other));
  for (const c of charges) {
    lines.push({
      ...base, item: CHARGE_CATEGORIES[c.category], description: c.description, account: accounts[`extras_${c.category}`],
      quantity: c.quantity, rateCents: c.unitPriceCents, amountCents: c.amountCents,
    });
  }
  // Keep the export matching the invoice total even if an itemized charge was removed later
  const extras = toCents(inv.extrasCharge ?? 0);
  const gap = extras - charges.reduce((s, c) => s + c.amountCents, 0);
  if (gap) lines.push(flat("Other", "Extras adjustment", "extras_other", gap));
  return lines;
}

export type PaymentInput = { invoiceNumber: string; paidDate: string; amount: number; online: boolean };

export function paymentLine(p: PaymentInput, customer: Customer, accounts: Record<string, string>): ExportLine {
  const cents = toCents(p.amount);
  return {
    ref: p.invoiceNumber, date: p.paidDate.slice(0, 10), dueDate: "", customer,
    item: "Payment", description: p.online ? "Online payment by family" : "Payment received",
    account: accounts.payments, quantity: 1, rateCents: cents, amountCents: cents,
  };
}

const money = (cents: number) => (cents / 100).toFixed(2);

export type CsvRow = Record<string, string | number>;

/** QuickBooks Online's invoice import columns. */
export const QUICKBOOKS_COLUMNS = [
  "InvoiceNo", "Customer", "InvoiceDate", "DueDate", "Item(Product/Service)", "ItemDescription", "ItemQuantity", "ItemRate", "ItemAmount",
] as const;
export const JOURNAL_COLUMNS = ["Date", "Reference", "Customer", "Customer ID", "Account", "Description", "Debit", "Credit"] as const;

export function quickbooksRows(lines: ExportLine[]): CsvRow[] {
  return lines.map((l) => ({
    InvoiceNo: l.ref,
    Customer: l.customer.id || l.customer.name,
    InvoiceDate: l.date,
    DueDate: l.dueDate,
    "Item(Product/Service)": l.item,
    ItemDescription: l.description,
    ItemQuantity: l.quantity,
    ItemRate: money(l.rateCents),
    ItemAmount: money(l.amountCents),
  }));
}

/**
 * Balanced double-entry rows. Invoices credit income and debit the receivable once per invoice;
 * payments debit the deposit account and credit the receivable.
 */
export function journalRows(kind: ExportKind, lines: ExportLine[], accounts: Record<string, string>): CsvRow[] {
  const row = (l: ExportLine, account: string, description: string, debit: number, credit: number): CsvRow => ({
    Date: l.date, Reference: l.ref, Customer: l.customer.name, "Customer ID": l.customer.id, Account: account,
    Description: description, Debit: debit ? money(debit) : "", Credit: credit ? money(credit) : "",
  });
  if (kind === "payments") {
    return lines.flatMap((l) => [
      row(l, l.account, l.description, l.amountCents, 0),
      row(l, accounts.receivable, l.description, 0, l.amountCents),
    ]);
  }
  const out: CsvRow[] = [];
  const byRef = new Map<string, ExportLine[]>();
  for (const l of lines) byRef.set(l.ref, [...(byRef.get(l.ref) ?? []), l]);
  for (const group of byRef.values()) {
    const total = group.reduce((s, l) => s + l.amountCents, 0);
    out.push(row(group[0], accounts.receivable, `Invoice ${group[0].ref}`, total, 0));
    for (const l of group) out.push(row(l, l.account, l.description, 0, l.amountCents));
  }
  return out;
}

export function exportFileName(locationName: string, month: string, kind: ExportKind, format: ExportFormat): string {
  const slug = locationName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "community";
  return `${slug}-${kind}-${month}${format === "quickbooks" && kind === "invoices" ? "-quickbooks" : ""}.csv`;
}

/** Customer IDs from the other system: trimmed, short, no line breaks. Empty means remove. */
export function cleanCustomerId(raw: string): { ok: true; value: string } | { ok: false; message: string } {
  const value = raw.trim();
  if (value.length > MAX_CUSTOMER_ID_LENGTH) return { ok: false, message: `Keep IDs under ${MAX_CUSTOMER_ID_LENGTH} characters` };
  if (/[\r\n,]/.test(value)) return { ok: false, message: "IDs can't contain commas or line breaks" };
  return { ok: true, value };
}
