// Pure rules for resident council meetings and the concerns raised in them.
// Shared by the backend and the browser so both judge "overdue" the same way.

export const COUNCIL_MANAGER_ROLES = new Set(["corporate", "admin", "activities", "front_desk", "nursing", "clinical"]);

export const CONCERN_CATEGORIES = [
  "care", "staff", "dining", "housekeeping", "billing", "rights", "safety", "activities", "other",
] as const;
export type ConcernCategory = (typeof CONCERN_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ConcernCategory, string> = {
  care: "Care", staff: "Staff", dining: "Dining", housekeeping: "Housekeeping", billing: "Billing",
  rights: "Resident rights", safety: "Safety", activities: "Activities", other: "Other",
};

export type ConcernStatus = "open" | "in_progress" | "resolved";
export const STATUS_LABELS: Record<ConcernStatus, string> = { open: "Open", in_progress: "In progress", resolved: "Resolved" };

export const LIMITS = {
  place: 100, agenda: 2000, otherAttendees: 500, minutes: 10000, concern: 1000, raisedBy: 100, response: 2000,
} as const;

/** Upper bounds on what one query loads. */
export const MAX_OPEN_CONCERNS = 300;
export const MAX_CONCERNS_PER_MEETING = 100;
export const MAX_UPCOMING = 12;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export function validateMeeting(m: { meetingDate: string; startTime?: string; place?: string; agenda?: string }): string | null {
  if (!isDay(m.meetingDate)) return "Pick the meeting date";
  if (m.startTime && !TIME.test(m.startTime)) return "Enter a valid start time";
  if ((m.place?.length ?? 0) > LIMITS.place) return `Keep the location under ${LIMITS.place} characters`;
  if ((m.agenda?.length ?? 0) > LIMITS.agenda) return `Keep the agenda under ${LIMITS.agenda} characters`;
  return null;
}

export function validateMinutes(m: { meetingDate: string; today: string; attendeeCount: number; minutes?: string; otherAttendees?: string }): string | null {
  if (m.meetingDate > m.today) return "Minutes can be recorded on or after the meeting date";
  if (m.attendeeCount === 0 && !m.otherAttendees?.trim()) return "Record at least one attendee";
  if ((m.minutes?.length ?? 0) > LIMITS.minutes) return `Keep the minutes under ${LIMITS.minutes} characters`;
  if ((m.otherAttendees?.length ?? 0) > LIMITS.otherAttendees) return `Keep other attendees under ${LIMITS.otherAttendees} characters`;
  return null;
}

export function validateConcern(c: { concern: string; category: string; raisedByName?: string; dueDate?: string }): string | null {
  const text = c.concern.trim();
  if (!text) return "Describe the concern";
  if (text.length > LIMITS.concern) return `Keep the concern under ${LIMITS.concern} characters`;
  if (!(CONCERN_CATEGORIES as readonly string[]).includes(c.category)) return "Pick a category";
  if ((c.raisedByName?.length ?? 0) > LIMITS.raisedBy) return `Keep the name under ${LIMITS.raisedBy} characters`;
  if (c.dueDate && !isDay(c.dueDate)) return "Pick a valid due date";
  return null;
}

/** Resolving needs a written answer back to the council; other moves can add one optionally. */
export function validateResponse(r: { status: ConcernStatus; response?: string }): string | null {
  const text = r.response?.trim() ?? "";
  if (r.status === "resolved" && !text) return "Write the follow-up response for the council";
  if (text.length > LIMITS.response) return `Keep the response under ${LIMITS.response} characters`;
  return null;
}

export function isConcernOverdue(c: { status: ConcernStatus; dueDate?: string }, today: string): boolean {
  return c.status !== "resolved" && !!c.dueDate && c.dueDate < today;
}

/** Unresolved concerns from earlier meetings are old business for this one, oldest first. */
export function carryForward<T extends { status: ConcernStatus; meetingDate: string; meetingId: string }>(
  concerns: T[], meeting: { _id: string; meetingDate: string },
): T[] {
  return concerns
    .filter((c) => c.status !== "resolved" && c.meetingId !== meeting._id && c.meetingDate <= meeting.meetingDate)
    .sort((a, b) => a.meetingDate.localeCompare(b.meetingDate));
}

/** Grievances have no "activities" category, so those file as "other". */
export function grievanceCategory(c: ConcernCategory): Exclude<ConcernCategory, "activities"> {
  return c === "activities" ? "other" : c;
}
