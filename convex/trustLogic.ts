// Pure rules for resident trust (personal funds) accounts. Money is in cents.

export type TrustKind = "deposit" | "withdrawal";
export type TrustStatus = "posted" | "pending" | "voided";
export type TrustMethod = "cash" | "check" | "other";
type Txn = { date: string; kind: TrustKind; amountCents: number; status: TrustStatus; _creationTime: number };

/** Roles allowed to handle resident funds. */
export const TRUST_ROLES = ["corporate", "admin", "billing", "front_desk"] as const;
export const VOID_ROLES = ["corporate", "admin"] as const;

/** Cash leaving the safe needs a second staff signature before it counts. */
export const needsWitness = (kind: TrustKind, method: TrustMethod) => kind === "withdrawal" && method === "cash";

export const signed = (t: Pick<Txn, "kind" | "amountCents">) => (t.kind === "deposit" ? t.amountCents : -t.amountCents);

/** Posted balance; pending and voided entries don't count. */
export function balanceOf(txns: Pick<Txn, "kind" | "amountCents" | "status">[]): number {
  return txns.reduce((sum, t) => (t.status === "posted" ? sum + signed(t) : sum), 0);
}

/** What can still be withdrawn: the balance less withdrawals already waiting for sign-off. */
export function available(balanceCents: number, pending: Pick<Txn, "kind" | "amountCents" | "status">[]): number {
  return balanceCents - pending.reduce((s, t) => (t.status === "pending" && t.kind === "withdrawal" ? s + t.amountCents : s), 0);
}

/** Parses "12.34" to 1234 cents; null when not a positive amount with at most 2 decimals. */
export function parseCents(text: string): number | null {
  const m = /^\s*\$?(\d{1,7})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

const sortTxns = <T extends Txn>(txns: T[]) =>
  [...txns].sort((a, b) => a.date.localeCompare(b.date) || a._creationTime - b._creationTime);

/** Oldest first, with the posted balance after each row (unchanged on pending or voided rows). */
export function withRunningBalance<T extends Txn>(txns: T[]): (T & { balanceAfter: number })[] {
  let bal = 0;
  return sortTxns(txns).map((t) => {
    if (t.status === "posted") bal += signed(t);
    return { ...t, balanceAfter: bal };
  });
}

export function quarterRange(year: number, quarter: number): { start: string; end: string } {
  const m = (quarter - 1) * 3 + 1;
  const endMonth = m + 2;
  const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return { start: `${year}-${pad(m)}-01`, end: `${year}-${pad(endMonth)}-${pad(lastDay)}` };
}

/** Quarterly statement: opening balance, posted activity in range, closing balance. */
export function statement<T extends Txn>(txns: T[], start: string, end: string) {
  const posted = sortTxns(txns.filter((t) => t.status === "posted"));
  const opening = balanceOf(posted.filter((t) => t.date < start));
  let bal = opening;
  let deposits = 0;
  let withdrawals = 0;
  const rows = posted
    .filter((t) => t.date >= start && t.date <= end)
    .map((t) => {
      bal += signed(t);
      if (t.kind === "deposit") deposits += t.amountCents;
      else withdrawals += t.amountCents;
      return { ...t, balanceAfter: bal };
    });
  return { opening, rows, deposits, withdrawals, closing: bal };
}

export const money = (cents: number) =>
  `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
