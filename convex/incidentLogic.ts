// Pure helpers for incident investigations and fall trends (shared by queries and tests).

export const ROOT_CAUSE_CATEGORIES = {
  environment: "Environment (floor, lighting, clutter)",
  resident_condition: "Resident condition or change",
  medication: "Medication related",
  equipment: "Equipment (walker, bed, call light)",
  staffing: "Staffing or response time",
  supervision: "Supervision or care plan gap",
  behavior: "Resident behavior or choice",
  other: "Other",
} as const;

export type InvestigationInput = {
  rootCause?: string;
  familyNotifiedAt?: string;
  physicianNotifiedAt?: string;
  signedOffAt?: string;
  leadId?: string;
};

export type ActionInput = { done: boolean; dueDate?: string };

export type InvestigationStep = "notifications" | "root_cause" | "actions" | "sign_off";

/** Which follow-up steps are finished. Facility-wide incidents have no family/physician to call. */
export function investigationSteps(incident: InvestigationInput, actions: ActionInput[]) {
  const notificationsDone = !incident.leadId || (!!incident.familyNotifiedAt && !!incident.physicianNotifiedAt);
  const steps: Record<InvestigationStep, boolean> = {
    notifications: notificationsDone,
    root_cause: !!incident.rootCause?.trim(),
    actions: actions.length > 0 && actions.every((a) => a.done),
    sign_off: !!incident.signedOffAt,
  };
  const completed = Object.values(steps).filter(Boolean).length;
  return { steps, completed, total: 4 };
}

/** What still blocks a director sign-off, in plain words. Empty means ready. */
export function signOffBlockers(incident: InvestigationInput, actions: ActionInput[]): string[] {
  const { steps } = investigationSteps(incident, actions);
  const blockers: string[] = [];
  if (!steps.notifications) blockers.push("Record family and physician notification");
  if (!steps.root_cause) blockers.push("Write the root cause");
  if (actions.length === 0) blockers.push("Add at least one corrective action");
  else if (!steps.actions) blockers.push("Finish all corrective actions");
  return blockers;
}

export function overdueActionCount(actions: ActionInput[], today: string): number {
  return actions.filter((a) => !a.done && !!a.dueDate && a.dueDate < today).length;
}

// ---- Status counts (one definition for the dashboard and the Incidents page) ----

/** Status filter value meaning "open or under review" (everything not closed). */
export const UNRESOLVED = "unresolved";

export type IncidentStatusCounts = { open: number; underReview: number };

export const EMPTY_INCIDENT_COUNTS: IncidentStatusCounts = { open: 0, underReview: 0 };

/** Open and under-review totals, the same numbers the Incidents page shows. Closed ones are ignored. */
export function countIncidentStatuses(incidents: { status: string }[]): IncidentStatusCounts {
  const counts = { ...EMPTY_INCIDENT_COUNTS };
  for (const i of incidents) {
    if (i.status === "open") counts.open++;
    else if (i.status === "under_review") counts.underReview++;
  }
  return counts;
}

// ---- Fall trends ----

export type FallInput = {
  leadId?: string;
  residentName?: string;
  incidentDate: string;   // YYYY-MM-DD
  incidentTime?: string;  // HH:MM
  location?: string;      // free-text place, e.g. "Room 102"
  injuryOccurred?: boolean;
};

export const TIME_BLOCKS = [
  { key: "night", label: "Night", range: "12a – 6a", from: 0 },
  { key: "morning", label: "Morning", range: "6a – 12p", from: 6 },
  { key: "afternoon", label: "Afternoon", range: "12p – 6p", from: 12 },
  { key: "evening", label: "Evening", range: "6p – 12a", from: 18 },
] as const;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function hourOf(time?: string): number | null {
  if (!time) return null;
  const h = Number(time.split(":")[0]);
  return Number.isInteger(h) && h >= 0 && h < 24 ? h : null;
}

/** Normalize free-text places so "Room 102" and "room 102 " group together. */
export function normalizePlace(place?: string): string | null {
  const trimmed = place?.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

function topCounts(counts: Map<string, number>, limit: number) {
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

export function summarizeFalls(falls: FallInput[]) {
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  const byBlock = TIME_BLOCKS.map((b) => ({ key: b.key, label: b.label, range: b.range, count: 0 }));
  const byWeekday = WEEKDAYS.map((day) => ({ day, count: 0 }));
  const residents = new Map<string, { leadId?: string; name: string; count: number; injuries: number }>();
  const places = new Map<string, number>();
  let unknownTime = 0;
  let injuries = 0;

  for (const f of falls) {
    if (f.injuryOccurred) injuries++;
    const hour = hourOf(f.incidentTime);
    if (hour === null) {
      unknownTime++;
    } else {
      byHour[hour].count++;
      // Each block spans 6 hours
      const blockIdx = Math.floor(hour / 6);
      byBlock[blockIdx].count++;
    }
    // Parse as a calendar day, not a UTC instant, so the weekday doesn't shift
    const [y, m, d] = f.incidentDate.split("-").map(Number);
    if (y && m && d) byWeekday[new Date(y, m - 1, d).getDay()].count++;

    const residentKey = f.leadId ?? f.residentName?.trim();
    if (residentKey) {
      const r = residents.get(residentKey) ?? { leadId: f.leadId, name: f.residentName?.trim() || "Unnamed resident", count: 0, injuries: 0 };
      r.count++;
      if (f.injuryOccurred) r.injuries++;
      residents.set(residentKey, r);
    }
    const place = normalizePlace(f.location);
    if (place) places.set(place, (places.get(place) ?? 0) + 1);
  }

  return {
    total: falls.length,
    injuries,
    unknownTime,
    byHour,
    byBlock,
    byWeekday,
    topResidents: [...residents.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8),
    topPlaces: topCounts(places, 6),
  };
}

export const REPEAT_FALL_THRESHOLD = 2;
export const REPEAT_FALL_WINDOW_DAYS = 90;

/** Count falls per resident; residents at or above the threshold are repeat fallers. */
export function repeatFallers(falls: { leadId?: string }[], threshold = REPEAT_FALL_THRESHOLD): Map<string, number> {
  const counts = new Map<string, number>();
  for (const f of falls) {
    if (f.leadId) counts.set(f.leadId, (counts.get(f.leadId) ?? 0) + 1);
  }
  return new Map([...counts].filter(([, n]) => n >= threshold));
}

export function daysAgo(days: number, now = new Date()): string {
  const d = new Date(now.getTime() - days * 86400000);
  return d.toISOString().slice(0, 10);
}
