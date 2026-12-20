import { addDays } from "./timeClockLogic.ts";

export const MENU_RULE = "R432-270-21";
export const CYCLE_WEEKS = 3;
export const CYCLE_DAYS = CYCLE_WEEKS * 7;
/** Used until a dietitian approval sets the cycle start. A Sunday. */
export const DEFAULT_CYCLE_START = "2026-01-04";
export const SUBSTITUTION_RETENTION_DAYS = 90;
export const CONSULT_MONTHS = 3;
export const CONSULT_WARN_DAYS = 14;

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);

export const isSunday = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).getUTCDay() === 0;

/** Position in the 21-day cycle (0 = week 1 Sunday). Index % 7 is the weekday because cycles start on Sunday. */
export function cycleDay(date: string, cycleStart: string): number {
  const diff = dayNumber(date) - dayNumber(cycleStart);
  return ((diff % CYCLE_DAYS) + CYCLE_DAYS) % CYCLE_DAYS;
}
export const cycleWeekOf = (day: number) => Math.floor(day / 7) + 1;

const NOT_THERAPEUTIC = /^(regular|none|n\/?a|no restrictions?|normal|general|nka)\.?$/i;
/** Anything other than a regular diet counts as therapeutic (diabetic, low sodium, pureed, etc.). */
export function isTherapeuticDiet(diet: string | undefined): boolean {
  const d = diet?.trim();
  return !!d && !NOT_THERAPEUTIC.test(d);
}

export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export type ConsultStatus = "current" | "due_soon" | "overdue" | "never";
export function consultStatus(lastConsult: string | null, today: string): { status: ConsultStatus; dueDate: string | null } {
  if (!lastConsult) return { status: "never", dueDate: null };
  const dueDate = addMonths(lastConsult, CONSULT_MONTHS);
  if (dueDate < today) return { status: "overdue", dueDate };
  if (dueDate <= addDays(today, CONSULT_WARN_DAYS)) return { status: "due_soon", dueDate };
  return { status: "current", dueDate };
}

/** An approval only covers the menu as it stood when the dietitian signed. */
export function approvalStale(approvedAt: string | null, lastEditAt: string | null): boolean {
  if (!approvedAt) return true;
  return lastEditAt !== null && lastEditAt > approvedAt;
}
