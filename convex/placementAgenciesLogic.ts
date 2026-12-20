import { v } from "convex/values";

// Pure rules for placement agencies, shared by the server and the pages.

export const FEE_TYPES = ["percent_of_rent", "flat", "none"] as const;
export type FeeType = (typeof FEE_TYPES)[number];
export const feeTypeValidator = v.union(v.literal("percent_of_rent"), v.literal("flat"), v.literal("none"));
export const FEE_TYPE_LABELS: Record<FeeType, string> = {
  percent_of_rent: "Percent of first month's rent",
  flat: "Flat fee",
  none: "No fee",
};

export const NAME_MAX = 120;
export const TEXT_MAX = 500;
export const PERCENT_MAX = 300;
export const FLAT_MAX_CENTS = 10_000_000; // $100,000

export type FeeTerms = { feeType: FeeType; feePercent?: number; feeFlatCents?: number };

const usd = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 ? 2 : 0 });

/** "100% of first month's rent", "$3,500 per move-in" or "No fee". */
export function feeTermsLabel(t: FeeTerms): string {
  if (t.feeType === "percent_of_rent") return `${t.feePercent ?? 0}% of first month's rent`;
  if (t.feeType === "flat") return `${usd(t.feeFlatCents ?? 0)} per move-in`;
  return "No fee";
}

/** The problem with an agency's details, or null when they are fine. */
export function agencyProblem(a: { name: string; email?: string } & FeeTerms): string | null {
  if (!a.name.trim()) return "Agency name is required";
  if (a.name.trim().length > NAME_MAX) return `Agency name must be ${NAME_MAX} characters or less`;
  if (a.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email.trim())) return "Enter a valid email";
  if (a.feeType === "percent_of_rent") {
    const p = a.feePercent;
    if (p === undefined || !Number.isFinite(p) || p <= 0 || p > PERCENT_MAX) return `Fee percent must be between 1 and ${PERCENT_MAX}`;
  }
  if (a.feeType === "flat") {
    const c = a.feeFlatCents;
    if (c === undefined || !Number.isInteger(c) || c <= 0 || c > FLAT_MAX_CENTS) return "Enter a flat fee greater than $0";
  }
  return null;
}

/** Only the fee field that matches the fee type is kept. */
export function cleanFee(t: FeeTerms): FeeTerms {
  if (t.feeType === "percent_of_rent") return { feeType: t.feeType, feePercent: t.feePercent };
  if (t.feeType === "flat") return { feeType: t.feeType, feeFlatCents: t.feeFlatCents };
  return { feeType: "none" };
}

type Referral = { stage: string; lostAt?: string; agencyFeePaidOn?: string };

export const isMoveIn = (r: Referral) => r.stage === "moved_in" || r.stage === "moved_out";
/** A move-in owes a fee when the agency charges one and it hasn't been marked paid. */
export const feeOwed = (r: Referral, t: FeeTerms) => isMoveIn(r) && t.feeType !== "none" && !r.agencyFeePaidOn;

export type AgencyStats = {
  referrals: number;
  active: number;
  moveIns: number;
  lost: number;
  conversionRate: number;
  feesOwed: number;
  /** Known only for flat fees; percent fees depend on the rent */
  feesOwedCents: number | null;
};

export function agencyStats(referrals: Referral[], terms: FeeTerms): AgencyStats {
  const moveIns = referrals.filter(isMoveIn).length;
  const lost = referrals.filter((r) => !isMoveIn(r) && r.lostAt).length;
  const feesOwed = referrals.filter((r) => feeOwed(r, terms)).length;
  return {
    referrals: referrals.length,
    active: referrals.length - moveIns - lost,
    moveIns,
    lost,
    conversionRate: referrals.length ? Math.round((moveIns / referrals.length) * 100) : 0,
    feesOwed,
    feesOwedCents: terms.feeType === "flat" ? feesOwed * (terms.feeFlatCents ?? 0) : terms.feeType === "none" ? 0 : null,
  };
}
