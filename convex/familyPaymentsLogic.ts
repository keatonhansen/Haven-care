// Pure rules for family online statement payments.
// Checkout only takes catalog variants, so an exact balance is built from a $1 variant
// and a 1¢ variant: $1,234.56 = 1,234 × $1 + 56 × 1¢.

export const DOLLAR_VARIANT = "var_account_payment_dollar";
export const CENT_VARIANT = "var_account_payment_cent";

/** Smallest online payment we accept (card processors reject tiny charges). */
export const MIN_ONLINE_CENTS = 100;
/** Guard against typos on an invoice turning into an enormous card charge. */
export const MAX_ONLINE_CENTS = 5_000_000; // $50,000

/** Statuses a family can see. Drafts are still being prepared and voids are cancelled. */
export const FAMILY_VISIBLE = ["sent", "overdue", "paid"] as const;
export const PAYABLE = new Set<string>(["sent", "overdue"]);

/** Stop checking a payment that is still unsettled after this long (failed bank debits stay "complete, unpaid" forever). */
export const PENDING_DEADLINE_MS = 14 * 24 * 60 * 60 * 1000;
/** Re-check delays after checkout opens: quickly at first, then twice a day. */
const CHECK_DELAYS_MS = [10, 30, 120, 360].map((m) => m * 60 * 1000);
const LATE_DELAY_MS = 12 * 60 * 60 * 1000;

export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

export function lineItemsFor(amountCents: number): { variant_id: string; quantity: number }[] {
  if (!Number.isInteger(amountCents) || amountCents < MIN_ONLINE_CENTS) {
    throw new Error("Amount is below the online payment minimum");
  }
  const dollars = Math.floor(amountCents / 100);
  const cents = amountCents % 100;
  const items = [{ variant_id: DOLLAR_VARIANT, quantity: dollars }];
  if (cents > 0) items.push({ variant_id: CENT_VARIANT, quantity: cents });
  return items;
}

/** Why an invoice can't be paid online, or null when it can. */
export function payBlocker(invoice: { status: string; totalAmount: number }): string | null {
  if (!PAYABLE.has(invoice.status)) {
    return invoice.status === "paid" ? "This statement is already paid." : "This statement isn't ready to pay yet.";
  }
  const cents = toCents(invoice.totalAmount);
  if (cents < MIN_ONLINE_CENTS) return "Balances under $1.00 can't be paid online. Please contact the business office.";
  if (cents > MAX_ONLINE_CENTS) return "This balance is too large to pay online. Please contact the business office.";
  return null;
}

export type SessionState = {
  status: "open" | "complete" | "expired" | null;
  payment_status: "paid" | "unpaid" | "no_payment_required";
};

export type PaymentOutcome = "paid" | "expired" | "failed" | "pending";

export function paymentOutcome(session: SessionState, createdAtMs: number, nowMs: number): PaymentOutcome {
  const settled = session.payment_status === "paid" || session.payment_status === "no_payment_required";
  if (session.status === "complete" && settled) return "paid";
  if (session.status === "expired") return "expired";
  if (nowMs - createdAtMs > PENDING_DEADLINE_MS) return "failed";
  return "pending";
}

/** Delay before the next check, or null to stop checking. */
export function nextCheckDelay(checksDone: number, createdAtMs: number, nowMs: number): number | null {
  const delay = CHECK_DELAYS_MS[checksDone] ?? LATE_DELAY_MS;
  return nowMs + delay - createdAtMs > PENDING_DEADLINE_MS + LATE_DELAY_MS ? null : delay;
}
