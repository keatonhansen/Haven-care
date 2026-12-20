import { v } from "convex/values";
import type { Infer } from "convex/values";

/** Visits a resident makes to providers outside the community. */
export const OUTSIDE_VISIT_TYPES = ["doctor", "specialist", "dental", "vision", "hearing"] as const;
export type OutsideVisitType = (typeof OUTSIDE_VISIT_TYPES)[number];

export const OUTSIDE_VISIT_LABELS: Record<OutsideVisitType, string> = {
  doctor: "Doctor",
  specialist: "Specialist",
  dental: "Dental",
  vision: "Eye",
  hearing: "Hearing",
};

export const outsideVisitTypeValidator = v.union(
  v.literal("doctor"),
  v.literal("specialist"),
  v.literal("dental"),
  v.literal("vision"),
  v.literal("hearing"),
);

/** Every appointment type: the original sales/community ones plus outside visits. */
export const appointmentTypeValidator = v.union(
  v.literal("tour"),
  v.literal("assessment"),
  v.literal("move_in"),
  v.literal("family_meeting"),
  v.literal("other"),
  outsideVisitTypeValidator,
);
export type AppointmentType = Infer<typeof appointmentTypeValidator>;

export const visitOutcomeValidator = v.union(v.literal("completed"), v.literal("cancelled"), v.literal("no_show"));
export type VisitOutcome = Infer<typeof visitOutcomeValidator>;

export const isOutsideVisit = (type: string): type is OutsideVisitType =>
  (OUTSIDE_VISIT_TYPES as readonly string[]).includes(type);

export const LIMITS = { text: 120, phone: 40, notes: 1000, summary: 2000 } as const;
const MAX_VISIT_HOURS = 12;

/** Problems with a visit's times, or null when fine. */
export function validateVisitTimes(startTime: string, endTime: string): string | null {
  const start = Date.parse(startTime);
  const end = Date.parse(endTime);
  if (Number.isNaN(start) || Number.isNaN(end)) return "Pick a valid date and time";
  if (end <= start) return "End time must be after the start time";
  if (end - start > MAX_VISIT_HOURS * 3_600_000) return `A visit can't be longer than ${MAX_VISIT_HOURS} hours`;
  return null;
}

/** Keeps a ride's pickup the same distance before the visit when the visit moves. */
export function shiftIso(time: string, oldStart: string, newStart: string): string {
  return new Date(Date.parse(time) + (Date.parse(newStart) - Date.parse(oldStart))).toISOString();
}

export type VisitState = "upcoming" | "needs_outcome" | "completed" | "cancelled" | "no_show";

/** A scheduled visit that has ended still needs staff to record how it went. */
export function visitState(status: VisitOutcome | "scheduled", endTime: string, nowIso: string): VisitState {
  if (status !== "scheduled") return status;
  return endTime < nowIso ? "needs_outcome" : "upcoming";
}

export function defaultTitle(type: OutsideVisitType, providerName: string | undefined): string {
  const label = `${OUTSIDE_VISIT_LABELS[type]} visit`;
  return providerName ? `${label}: ${providerName}` : label;
}
