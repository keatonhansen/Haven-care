// Server-side medication safety rules shared by every path that creates an order or charts a dose:
//  - an order whose drug matches a resident allergy is blocked unless a nurse or administrator overrides it with a reason
//  - a given dose of a controlled substance needs a second eMAR-trained staff member to witness it with their own PIN
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { allergyMatches } from "./allergyLogic.ts";
import { logAction } from "./auditLog.ts";
import { can } from "./permissionGuard.ts";
import { inScope } from "./residentAccess.ts";
import { hashPin, MAX_PIN_ATTEMPTS, pinCheckResult } from "./securityLogic.ts";

/** Roles that may order a drug the resident is listed as allergic to (with a reason). */
export const ALLERGY_OVERRIDE_ROLES = new Set(["nursing", "clinical", "admin", "corporate"]);
export const MIN_OVERRIDE_REASON = 10;

/**
 * Throws ALLERGY_MATCH unless the drug matches none of the resident's allergies, or a nurse/admin gave an
 * override reason. An override is logged at high priority with the matched allergies.
 */
export async function checkAllergy(
  ctx: MutationCtx,
  user: Doc<"users">,
  lead: Doc<"leads">,
  medName: string,
  overrideReason: string | undefined,
  resourceId?: string,
): Promise<string | null> {
  const hits = allergyMatches(medName, lead.allergies);
  if (hits.length === 0) return null;
  const listed = hits.map((h) => (h.why === "same drug" ? h.allergy : `${h.allergy} (${h.why})`)).join(", ");
  const reason = overrideReason?.trim() ?? "";
  if (!reason) {
    throw new ConvexError({
      code: "ALLERGY_MATCH",
      message: `${lead.firstName} ${lead.lastName} is listed as allergic to ${listed}. A nurse or administrator must override with a reason to add ${medName}.`,
      allergies: hits.map((h) => h.allergy),
    });
  }
  if (!user.role || !ALLERGY_OVERRIDE_ROLES.has(user.role)) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Only a nurse or administrator can override an allergy warning." });
  }
  if (reason.length < MIN_OVERRIDE_REASON) {
    throw new ConvexError({ code: "BAD_REQUEST", message: `Explain the override in at least ${MIN_OVERRIDE_REASON} characters.` });
  }
  await logAction(ctx, {
    action: "medication.allergy_override", resourceType: "medication", resourceId: resourceId ?? lead._id,
    resourceLabel: medName,
    description: `${user.name ?? "Staff"} overrode the allergy warning (${listed}) to order ${medName}: ${reason.slice(0, 500)}`,
    after: { medication: medName, allergies: hits.map((h) => h.allergy), reason: reason.slice(0, 500) },
    leadId: lead._id, priority: "high",
  });
  return reason.slice(0, 500);
}

type Ctx = QueryCtx | MutationCtx;

/** Why this person can't witness a dose for this resident, or null if they can. */
export async function witnessProblem(ctx: Ctx, giver: Doc<"users">, witness: Doc<"users"> | null, lead: Doc<"leads">): Promise<string | null> {
  if (!witness) return "Pick a witness.";
  if (witness._id === giver._id) return "The witness must be a different person from the one giving the dose.";
  if (!witness.role || witness.isActive === false) return "That witness's account is not active.";
  if (!inScope(witness, lead)) return "The witness must work in this resident's community.";
  if (!(await can(ctx, witness, "pharmacy_orders", "edit"))) return "The witness must be a nurse or med tech who can chart medications.";
  return null;
}

/** Staff who could witness a controlled dose for this resident right now (they still enter their own PIN). */
export async function witnessCandidates(ctx: Ctx, giver: Doc<"users">, lead: Doc<"leads">) {
  const staff = await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", lead.locationId)).collect();
  const out: { _id: Id<"users">; name: string; hasPin: boolean }[] = [];
  for (const u of staff) {
    if (await witnessProblem(ctx, giver, u, lead)) continue;
    const pin = await ctx.db.query("staff_pins").withIndex("by_user", (q) => q.eq("userId", u._id)).unique();
    out.push({ _id: u._id, name: u.name ?? u.email ?? "Staff", hasPin: !!pin && pin.failedAttempts < MAX_PIN_ATTEMPTS });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export type WitnessResult = { ok: true; witness: Doc<"users"> } | { ok: false; message: string; attemptsLeft?: number; lockedOut?: boolean };

/**
 * Checks the witness and their PIN. A wrong PIN is counted against the witness's own PIN (the same 5-try lockout
 * as the station unlock) and returned, not thrown, so the count is kept when the dose is not recorded.
 * Ineligible witnesses throw.
 */
export async function verifyWitness(
  ctx: MutationCtx,
  giver: Doc<"users">,
  lead: Doc<"leads">,
  witnessId: Id<"users"> | undefined,
  pin: string | undefined,
): Promise<WitnessResult> {
  const witness = witnessId ? await ctx.db.get(witnessId) : null;
  const problem = await witnessProblem(ctx, giver, witness, lead);
  if (problem) throw new ConvexError({ code: "WITNESS_REQUIRED", message: `Controlled substance: ${problem}` });
  const row = await ctx.db.query("staff_pins").withIndex("by_user", (q) => q.eq("userId", witness!._id)).unique();
  if (!row) {
    throw new ConvexError({ code: "WITNESS_REQUIRED", message: `${witness!.name ?? "The witness"} needs to set a station PIN before they can witness doses.` });
  }
  const matched = !!pin && /^\d{4}$/.test(pin) && (await hashPin(pin, row.salt)) === row.pinHash;
  const result = pinCheckResult(matched, row.failedAttempts);
  if (result.ok) {
    if (row.failedAttempts > 0) await ctx.db.patch(row._id, { failedAttempts: 0 });
    return { ok: true, witness: witness! };
  }
  await ctx.db.patch(row._id, { failedAttempts: row.failedAttempts + 1 });
  if (result.lockedOut && row.failedAttempts + 1 === MAX_PIN_ATTEMPTS) {
    await logAction(ctx, {
      action: "security.pin_lockout", resourceType: "user", resourceId: witness!._id, resourceLabel: witness!.name ?? witness!.email,
      description: `Witness PIN locked after too many wrong tries for ${witness!.name ?? "staff"}`, priority: "high",
    });
  }
  return {
    ok: false,
    message: result.lockedOut
      ? `${witness!.name ?? "The witness"}'s PIN is locked after too many wrong tries. They need to sign in and set a new one.`
      : `Wrong witness PIN. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? "try" : "tries"} left.`,
    attemptsLeft: result.attemptsLeft,
    lockedOut: result.lockedOut,
  };
}
