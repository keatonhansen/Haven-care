// Utah R432-270-7(1)(e): when the administrator is away, a qualified person is designated in
// writing to be in charge. One designation per community at a time.

export const MAX_DAYS = 120;

export type Designation = { startDate: string; endDate: string; revokedAt?: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Why a new designation can't be saved, or null. */
export function checkDesignation(d: { startDate: string; endDate: string }, today: string): string | null {
  if (!DAY.test(d.startDate) || !DAY.test(d.endDate)) return "Enter a start and end date";
  if (d.endDate < d.startDate) return "The end date is before the start date";
  if (d.endDate < today) return "That absence is already over";
  if (daysBetween(d.startDate, d.endDate) + 1 > MAX_DAYS) return `Designations can cover up to ${MAX_DAYS} days`;
  return null;
}

/** Live designations whose dates overlap. */
export const overlaps = (a: Designation, b: { startDate: string; endDate: string }) =>
  !a.revokedAt && a.startDate <= b.endDate && b.startDate <= a.endDate;

export type DesignationState = "active" | "upcoming" | "ended" | "revoked";
export function stateOf(d: Designation, today: string): DesignationState {
  if (d.revokedAt) return "revoked";
  if (d.endDate < today) return "ended";
  if (d.startDate > today) return "upcoming";
  return "active";
}
