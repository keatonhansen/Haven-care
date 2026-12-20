import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser, resolveLocation } from "./locationScope";
import { logAction } from "./auditLog";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";
import { available, money, needsWitness, quarterRange, statement, withRunningBalance } from "./trustLogic";
import { can } from "./permissionGuard.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};
const canManage = (ctx: QueryCtx | MutationCtx, u: Doc<"users">) => can(ctx, u, "trust_accounts", "edit");
const canVoid = (ctx: QueryCtx | MutationCtx, u: Doc<"users">) => can(ctx, u, "trust_accounts", "manage");
const nameOf = (u: Doc<"users">) => u.name ?? u.email ?? "Staff";
const residentName = (l: Doc<"leads">) => `${l.firstName} ${l.lastName}`;
const todayUtc = () => new Date().toISOString().slice(0, 10);

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Sign in first");
  return user;
}

async function accessibleLead(ctx: QueryCtx | MutationCtx, user: Doc<"users">, leadId: Id<"leads">) {
  const lead = await ctx.db.get(leadId);
  if (!lead) return fail("NOT_FOUND", "Resident not found");
  if (!lead.locationId || !canAccessLocation(user, lead.locationId)) return fail("FORBIDDEN", "You don't have access to this resident");
  return { lead, locationId: lead.locationId };
}

async function accountFor(ctx: QueryCtx | MutationCtx, leadId: Id<"leads">) {
  return ctx.db.query("trust_accounts").withIndex("by_lead", (q) => q.eq("leadId", leadId)).unique();
}

async function pendingWithdrawals(ctx: QueryCtx | MutationCtx, account: Doc<"trust_accounts">) {
  if (account.pendingCount === 0) return [];
  const rows = await ctx.db.query("trust_transactions").withIndex("by_location_and_status", (q) => q.eq("locationId", account.locationId).eq("status", "pending")).collect();
  return rows.filter((r) => r.accountId === account._id);
}

/** One resident's ledger, oldest first with a running balance. */
export const forResident = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, { leadId }) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get(leadId);
    if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return null;
    if (!(await isFeatureOn(ctx, lead.locationId, "trust_accounts"))) return null;
    const account = await accountFor(ctx, leadId);
    const perms = { canManage: await canManage(ctx, user), canVoid: await canVoid(ctx, user), myId: user._id };
    if (!account) return { account: null, rows: [], available: 0, ...perms };
    const txns = await ctx.db.query("trust_transactions").withIndex("by_account_and_date", (q) => q.eq("accountId", account._id)).collect();
    const rows = await Promise.all(
      withRunningBalance(txns).reverse().map(async (t) => ({
        ...t,
        receiptUrl: t.receiptStorageId ? await ctx.storage.getUrl(t.receiptStorageId) : null,
      })),
    );
    return { account, rows, available: available(account.balanceCents, txns), ...perms };
  },
});

/** Every account at a community plus withdrawals waiting for a second signature. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    if (!(await isFeatureOn(ctx, locationId, "trust_accounts"))) return null;
    const [accounts, pending] = await Promise.all([
      ctx.db.query("trust_accounts").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect(),
      ctx.db.query("trust_transactions").withIndex("by_location_and_status", (q) => q.eq("locationId", locationId).eq("status", "pending")).collect(),
    ]);
    const leads = new Map<Id<"leads">, Doc<"leads"> | null>();
    for (const id of new Set([...accounts.map((a) => a.leadId), ...pending.map((p) => p.leadId)])) leads.set(id, await ctx.db.get(id));
    const label = (id: Id<"leads">) => {
      const l = leads.get(id);
      return { name: l ? residentName(l) : "Unknown resident", room: l?.unitNumber ?? null, stage: l?.stage ?? null };
    };
    return {
      locationId,
      canManage: await canManage(ctx, user),
      myId: user._id,
      totalCents: accounts.reduce((s, a) => s + a.balanceCents, 0),
      accounts: accounts.map((a) => ({ ...a, ...label(a.leadId) })).sort((a, b) => a.name.localeCompare(b.name)),
      pending: pending.map((p) => ({ ...p, ...label(p.leadId) })).sort((a, b) => a.date.localeCompare(b.date)),
    };
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (!(await canManage(ctx, user))) fail("FORBIDDEN", "Only administrators, billing and front desk handle resident funds");
    await requireFeature(ctx, user.locationId, "trust_accounts");
    return ctx.storage.generateUploadUrl();
  },
});

export const record = mutation({
  args: {
    leadId: v.id("leads"),
    date: v.string(),
    kind: v.union(v.literal("deposit"), v.literal("withdrawal")),
    method: v.union(v.literal("cash"), v.literal("check"), v.literal("other")),
    amountCents: v.number(),
    description: v.string(),
    receiptStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!(await canManage(ctx, user))) fail("FORBIDDEN", "Only administrators, billing and front desk handle resident funds");
    const { lead, locationId } = await accessibleLead(ctx, user, args.leadId);
    await requireFeature(ctx, locationId, "trust_accounts");
    if (!Number.isInteger(args.amountCents) || args.amountCents <= 0) fail("BAD_REQUEST", "Enter an amount greater than $0");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date) || args.date > todayUtc()) fail("BAD_REQUEST", "Pick a date that isn't in the future");
    const description = args.description.trim();
    if (!description) fail("BAD_REQUEST", "Add a description");

    let account = await accountFor(ctx, args.leadId);
    if (!account) {
      if (args.kind === "withdrawal") fail("BAD_REQUEST", "There are no funds on file yet");
      const id = await ctx.db.insert("trust_accounts", { leadId: args.leadId, locationId, balanceCents: 0, pendingCount: 0, openedOn: args.date });
      account = (await ctx.db.get(id))!;
    }
    if (args.kind === "withdrawal") {
      const free = available(account.balanceCents, await pendingWithdrawals(ctx, account));
      if (args.amountCents > free) fail("BAD_REQUEST", `Only ${money(free)} is available`);
    }

    const pending = needsWitness(args.kind, args.method);
    const id = await ctx.db.insert("trust_transactions", {
      accountId: account._id, leadId: args.leadId, locationId, date: args.date, kind: args.kind, method: args.method,
      amountCents: args.amountCents, description, receiptStorageId: args.receiptStorageId,
      status: pending ? "pending" : "posted", recordedBy: user._id, recordedByName: nameOf(user),
    });
    await ctx.db.patch(account._id, pending
      ? { pendingCount: account.pendingCount + 1 }
      : { balanceCents: account.balanceCents + (args.kind === "deposit" ? args.amountCents : -args.amountCents), lastActivityOn: args.date });
    await logAction(ctx, {
      action: "create", resourceType: "trust_transaction", resourceId: id, resourceLabel: residentName(lead), leadId: args.leadId,
      description: `${args.kind === "deposit" ? "Deposited" : "Withdrew"} ${money(args.amountCents)} (${args.method})${pending ? ", waiting for a second signature" : ""}`,
    });
    return { pending };
  },
});

/** A second staff member confirms a cash withdrawal, which then posts. */
export const cosign = mutation({
  args: { txnId: v.id("trust_transactions") },
  handler: async (ctx, { txnId }) => {
    const user = await requireUser(ctx);
    if (!(await canManage(ctx, user))) fail("FORBIDDEN", "Only administrators, billing and front desk can co-sign");
    const txn = await ctx.db.get(txnId);
    if (!txn) return fail("NOT_FOUND", "Entry not found");
    if (!canAccessLocation(user, txn.locationId)) fail("FORBIDDEN", "You don't have access to this community");
    await requireFeature(ctx, txn.locationId, "trust_accounts");
    if (txn.status !== "pending") fail("CONFLICT", "This entry was already signed or voided");
    if (txn.recordedBy === user._id) fail("FORBIDDEN", "A different staff member must co-sign");
    const account = (await ctx.db.get(txn.accountId))!;
    if (txn.amountCents > account.balanceCents) fail("BAD_REQUEST", `Only ${money(account.balanceCents)} is on file`);
    await ctx.db.patch(txnId, { status: "posted", witnessId: user._id, witnessName: nameOf(user), witnessedAt: new Date().toISOString() });
    await ctx.db.patch(account._id, {
      balanceCents: account.balanceCents - txn.amountCents,
      pendingCount: Math.max(0, account.pendingCount - 1),
      lastActivityOn: txn.date > (account.lastActivityOn ?? "") ? txn.date : account.lastActivityOn,
    });
    await logAction(ctx, {
      action: "update", resourceType: "trust_transaction", resourceId: txnId, leadId: txn.leadId,
      description: `Co-signed cash withdrawal of ${money(txn.amountCents)}`,
    });
    return null;
  },
});

/** Entries are never deleted; a void keeps the row with a reason and reverses its effect. */
export const voidTxn = mutation({
  args: { txnId: v.id("trust_transactions"), reason: v.string() },
  handler: async (ctx, { txnId, reason }) => {
    const user = await requireUser(ctx);
    if (!(await canVoid(ctx, user))) fail("FORBIDDEN", "Only an administrator can void an entry");
    const txn = await ctx.db.get(txnId);
    if (!txn) return fail("NOT_FOUND", "Entry not found");
    if (!canAccessLocation(user, txn.locationId)) fail("FORBIDDEN", "You don't have access to this community");
    await requireFeature(ctx, txn.locationId, "trust_accounts");
    if (txn.status === "voided") fail("CONFLICT", "Already voided");
    const why = reason.trim();
    if (!why) fail("BAD_REQUEST", "Give a reason for voiding");
    const account = (await ctx.db.get(txn.accountId))!;
    if (txn.status === "posted") {
      const next = account.balanceCents - (txn.kind === "deposit" ? txn.amountCents : -txn.amountCents);
      if (next < 0) fail("BAD_REQUEST", "Voiding this deposit would leave a negative balance. Void the later withdrawals first.");
      await ctx.db.patch(account._id, { balanceCents: next });
    } else {
      await ctx.db.patch(account._id, { pendingCount: Math.max(0, account.pendingCount - 1) });
    }
    await ctx.db.patch(txnId, { status: "voided", voidReason: why, voidedByName: nameOf(user) });
    await logAction(ctx, {
      action: "delete", resourceType: "trust_transaction", resourceId: txnId, leadId: txn.leadId,
      description: `Voided ${txn.kind} of ${money(txn.amountCents)}: ${why}`,
    });
    return null;
  },
});

/** Data for a printed quarterly statement. */
export const quarterStatement = query({
  args: { leadId: v.id("leads"), year: v.number(), quarter: v.number() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const lead = await ctx.db.get(args.leadId);
    if (!lead?.locationId || !canAccessLocation(user, lead.locationId)) return null;
    if (![1, 2, 3, 4].includes(args.quarter)) return null;
    if (!(await isFeatureOn(ctx, lead.locationId, "trust_accounts"))) return null;
    const account = await accountFor(ctx, args.leadId);
    const location = await ctx.db.get(lead.locationId);
    const { start, end } = quarterRange(args.year, args.quarter);
    const txns = account ? await ctx.db.query("trust_transactions").withIndex("by_account_and_date", (q) => q.eq("accountId", account._id).lte("date", end)).collect() : [];
    return {
      residentName: residentName(lead), room: lead.unitNumber ?? null, poaName: lead.poaName ?? null,
      locationName: location?.name ?? "", start, end, ...statement(txns, start, end),
    };
  },
});
